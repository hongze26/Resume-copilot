// 扫描 → 计划 → 填写 → 撤销 的流程（内置适配器与通用页面共用）。
import { ADAPTERS } from '../../adapters/registry';
import { MSG_VERSION, type Response } from '../../core/messages';
import { privateField } from '../../core/plan/protected';
import { buildPlan } from '../../core/plan/plan';
import type { ExecItem, ExecResult, FieldDescriptor, FillValue, PlanItem } from '../../core/plan/types';
import { toast } from '../shared/ui';
import { state, working, pickAdapter, domId, applySections, splitGroupId, currentDef, inlineGroups, isGenericFlow, type Choice, type FormPlan } from './state';
import { anchorOf, setPendingFocus } from './scroll';
import { send, ensureContent } from './bridge';
import { sectionCollection, boundRecord, orderedRecords } from './records';
import type { PickRequest } from '../../core/ai-pick';
import { restoreOptions, schoolOption } from './option-memory';
import { render } from './render';
import { refreshPending } from './pending';

// ---------------- 扫描与计划 ----------------

export function planFor(sectionKey: string, formIndex: number, fields: FieldDescriptor[]): FormPlan {
  const col = sectionCollection(sectionKey);
  const inline = inlineGroups();
  const record = col ? (inline ? orderedRecords(col)[formIndex] : boundRecord(sectionKey)) : undefined;
  const items =
    col && !record
      ? []
      : buildPlan(fields, {
          profile: state.profile!,
          adapter: state.adapter,
          collection: col ?? 'single',
          record,
          currentValues: state.currentValues,
        });
  const choices = new Map<string, Choice>();
  // “高”默认勾选；“中”大致相同也先填上（选第一个候选、日期按 1 日补齐），本人之后在网页上核对。
  // 自我评价等长文本有多段可选时不替本人挑。
  for (const it of items) {
    const pick = it.value ?? (it.level === 'medium' && it.needsDetail !== 'option' && it.candidates?.length && (!it.longtext || it.candidates.length === 1) ? it.candidates[0].value : undefined);
    choices.set(it.fieldKey, { checked: !it.conflict && (it.level === 'high' || it.level === 'medium') && !!pick, value: pick });
  }
  if (record && !inline) state.activeRecord.set(sectionKey, record.id);
  return { id: `${sectionKey}:${formIndex}`, sectionKey, formIndex, record, items, choices, state: 'preview', runIds: [] };
}

export function groupFields(fields: FieldDescriptor[]): Map<string, FieldDescriptor[]> {
  const m = new Map<string, FieldDescriptor[]>();
  for (const f of fields) {
    const id = `${f.sectionKey}:${f.formIndex}`;
    if (!m.has(id)) m.set(id, []);
    m.get(id)!.push(f);
  }
  return m;
}

/** 预计划 → 探测已匹配的下拉/日期 → 合并 → 正式计划。 */
export async function probeAndMerge(fields: FieldDescriptor[], plannedItems: PlanItem[]): Promise<FieldDescriptor[]> {
  const keys = plannedItems
    .filter((it) => state.settings?.aiEnumPick || !fields.find((f) => f.key === it.fieldKey)?.passiveSelect)
    .filter((it) => it.path && (it.level === 'high' || it.level === 'medium') && (it.kind === 'select' || it.kind === 'date' || it.kind === 'date-range'))
    .map((it) => it.fieldKey);
  if (keys.length === 0) return fields;
  const r = await send<Extract<Response, { type: 'rc/probe' }>>({ type: 'rc/probe', version: MSG_VERSION, keys });
  const pm = new Map(r.probes.map((p) => [p.key, p]));
  return fields.map((f) => {
    const p = pm.get(f.key);
    if (!p) return f;
    return {
      ...f,
      options: p.options && p.options.length ? p.options : f.options,
      optionsPartial: p.options && p.options.length ? p.optionsPartial : f.optionsPartial,
      datePrecision: p.datePrecision ?? f.datePrecision,
      hasPresentOption: p.hasPresentOption ?? f.hasPresentOption,
    };
  });
}

export async function readFields(keys: string[]) {
  const response = await send<Extract<Response, { type: 'rc/read-fields' }>>({ type: 'rc/read-fields', version: MSG_VERSION, keys });
  return response.values;
}

async function compareFields(fields: FieldDescriptor[], items: PlanItem[]) {
  const keys = items.filter((it) => {
    if (it.skipReason !== 'has-value' || it.sensitivity === 'high') return false;
    const f = fields.find((f) => f.key === it.fieldKey);
    return f && !privateField(f) && !f.manualNote && !f.disabled &&
      (['native-select', 'select', 'remote-select', 'radio', 'radio-button'].includes(f.kind) ||
        (!f.readonly && ['text', 'textarea', 'number', 'date'].includes(f.kind)));
  }).map((it) => it.fieldKey);
  if (keys.length) Object.assign(state.currentValues, await readFields(keys));
}

export async function refreshSaved(): Promise<void> {
  for (const s of state.sections) {
    if (s.mode !== 'repeat') continue;
    const r = await send<Extract<Response, { type: 'rc/saved-records' }>>({ type: 'rc/saved-records', version: MSG_VERSION, adapterId: domId(), sectionKey: s.key });
    state.savedTexts.set(s.key, r.texts);
  }
}

export async function doScan(sectionKey?: string): Promise<void> {
  if (working()) return;
  state.busy = true;
  state.error = '';
  state.pageNote = '';
  state.pending = undefined;
  render();
  try {
    await ensureContent();
    const ping = await send<Extract<Response, { type: 'rc/ping' }>>({ type: 'rc/ping', version: MSG_VERSION });
    state.documentId = ping.documentId;
    // 刚保存的定制适配器（记住手填的内容时会新建）在这里生效，不必等下一次扫描
    state.adapter = pickAdapter(state.url, state.tabId);
    const builtin = ADAPTERS.find((a) => a.id === state.adapter!.id);
    state.fallbackGeneric = false;
    let r = await send<Extract<Response, { type: 'rc/scan' }>>({ type: 'rc/scan', version: MSG_VERSION, adapterId: domId(), sectionKey, hints: currentDef()?.hints });
    // 内置适配器在这个页面上找不到它认识的简历区块（改版、其他子页面）：改用通用识别
    if (builtin && !sectionKey && !r.sections.some((s) => builtin.sections.some((x) => x.key === s.key))) {
      state.fallbackGeneric = true;
      r = await send<Extract<Response, { type: 'rc/scan' }>>({ type: 'rc/scan', version: MSG_VERSION, adapterId: 'generic' });
    }
    state.frames = r.frames;
    state.platform = r.platform;
    state.inlinePage = r.inlineGroups === true;
    state.pageSections = r.pageSections ?? [];
    applySections(r.sections);
    await refreshSaved();
    // 扫描会重置页面上的控件登记表，所以全部计划重建
    state.plans.clear();
    state.currentValues = {};
    // 探测到的选项、日期精度合并进字段后一起保存（大模型挑选要看选项）
    const probed = new Map<string, FieldDescriptor>();
    for (const [id, fs] of groupFields(r.fields)) {
      const [sk, fi] = splitGroupId(id);
      if (!state.adapter!.sections.find((s) => s.key === sk && s.mode !== 'manual')) continue;
      const pre = planFor(sk, fi, fs);
      await compareFields(fs, pre.items);
      const merged = await probeAndMerge(fs, pre.items);
      for (const f of merged) probed.set(f.key, f);
      const fp = planFor(sk, fi, merged);
      state.plans.set(id, fp);
    }
    state.fields = r.fields.map((f) => probed.get(f.key) ?? f);
    await restoreOptions(state.url, [...state.plans.values()]);
    state.scanned = true;
  } catch (e) {
    state.error = e instanceof Error ? e.message : String(e);
  } finally {
    state.busy = false;
    render();
  }
}

// ---------------- 执行 ----------------

export function newRunId(): string {
  return `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function execItemsFrom(fp: FormPlan, items: PlanItem[]): ExecItem[] {
  const out: ExecItem[] = [];
  for (const it of items) {
    const c = fp.choices.get(it.fieldKey);
    if (!c?.checked || !c.value) continue;
    out.push({ fieldKey: it.fieldKey, label: it.label, kind: it.kind, value: c.value, dependency: it.dependency, expectedBefore: it.conflict });
  }
  return out;
}

export async function runExec(fp: FormPlan, items: ExecItem[]): Promise<ExecResult[]> {
  const runId = newRunId();
  fp.runIds.push(runId);
  const r = await send<Extract<Response, { type: 'rc/exec' }>>({ type: 'rc/exec', version: MSG_VERSION, runId, items });
  if (r.results.some((item) => item.undoable)) state.lastUndo = fp;
  return r.results;
}

export async function executePlan(fp: FormPlan): Promise<void> {
  if (working()) return;
  const revision = state.pageRevision;
  await executeOne(fp);
  if (revision !== state.pageRevision) return;
  await refreshPending().catch(() => undefined);
  render();
}

/** 重新扫描后控件换了新的键：计划、选择、结果一起换，之后的“定位”“改选”“下一个待填”才找得到。 */
function rekey(fp: FormPlan, from: string, to: string): void {
  if (from === to) return;
  const item = fp.items.find((x) => x.fieldKey === from);
  if (item) item.fieldKey = to;
  const choice = fp.choices.get(from);
  if (choice) {
    fp.choices.delete(from);
    fp.choices.set(to, choice);
  }
  for (const r of fp.results ?? []) if (r.fieldKey === from) r.fieldKey = to;
}

export function pagePlans(): FormPlan[] {
  if (!isGenericFlow() || state.sections.some((s) => s.openForms > 0)) return [];
  const plans = state.sections.flatMap((s) => [...state.plans.values()].filter((p) => p.sectionKey === s.key && p.items.length));
  if (plans.length < 2) return [];
  return plans.filter((fp) => fp.state === 'preview');
}

export async function executePage(plans = pagePlans()) {
  if (working()) return;
  const revision = state.pageRevision;
  const todo = plans.filter((p) => execItemsFrom(p, p.items).length);
  state.busy = true;
  try {
    for (const fp of todo) {
      if (revision !== state.pageRevision || state.plans.get(fp.id) !== fp) break;
      await executeOne(fp);
      if (fp.stopped || fp.results?.some((r) => r.reason === 'aborted')) break;
    }
    // 填完接着提示还空着哪些；问不到就不提示，不影响结果
    if (revision === state.pageRevision) await refreshPending().catch(() => undefined);
  } finally {
    state.busy = false;
    render();
  }
}

/** 能不能跳过预览直接填：档案必须本人核对过。 */
export const canQuickFill = () => !!state.profile?.meta.reviewedAt && !!state.adapter?.allowExecute;

/** 直接填写默认勾选的项（与预览里不改动直接点“填写”完全相同：不覆盖、不保存、可撤销）。 */
async function fillDefaults(plans: FormPlan[]): Promise<void> {
  const ready = plans.filter((p) => p.state === 'preview' && execItemsFrom(p, p.items).length);
  // 经历表单里已经写着和档案这一条不同的内容：多半是另一段经历，接着填会把两段混在一起，留给本人看预览
  const mixed = ready.filter((p) => p.record && p.items.some((it) => it.conflict));
  const todo = ready.filter((p) => !mixed.includes(p));
  if (mixed.length) {
    const titles = [...new Set(mixed.map((p) => state.sections.find((s) => s.key === p.sectionKey)?.title ?? p.sectionKey))].join('、');
    toast(`“${titles}”里已有和档案不同的内容，没有自动填，请看预览后再决定`, 'warn', 8000);
    if (!todo.length) return;
  }
  // 内置适配器先填学历再重新扫描，会让其他表单的计划作废：同时展开了几份时让本人选
  if (!isGenericFlow() && todo.length > 1) {
    toast('页面上同时展开了几份表单，请逐份核对后填写', 'warn', 5000);
    return;
  }
  if (!todo.length) {
    toast('没有可以自动填的栏目', 'warn');
    return;
  }
  await executePage(todo);
}

/** 扫描并填写：一次点击走完扫描和填写，填完再核对。 */
export async function quickFill(): Promise<void> {
  if (working() || !canQuickFill()) return;
  const owner = state;
  await doScan();
  if (owner !== state || state.error || !state.scanned) return;
  await fillDefaults([...state.plans.values()]);
}

async function executeOne(fp: FormPlan): Promise<void> {
  if (fp.state !== 'preview' || !state.adapter?.allowExecute) return;
  const chosen = execItemsFrom(fp, fp.items);
  if (chosen.length === 0) {
    toast('没有勾选任何字段', 'warn');
    return;
  }
  fp.state = 'running';
  fp.results = [];
  fp.additional = [];
  fp.stopped = undefined;
  setPendingFocus(anchorOf(`sec:${fp.sectionKey}`));
  render();
  try {
    // “先填学历、重新扫描、再填其余”只用于内置适配器（国聘、智联选了学历会多出条件字段）。
    // 通用流程不这样做：重新扫描会让其他区块的计划全部作废，本人得再扫一遍才能接着填；
    // 学历仍然排在最前面填，网站因此重画表单时由执行器按字段名找回控件。
    const split = !isGenericFlow();
    const deps = split ? chosen.filter((c) => c.dependency) : [];
    const rest = split ? chosen.filter((c) => !c.dependency) : chosen;
    let restItems = rest;
    if (deps.length > 0) {
      const r1 = await runExec(fp, deps);
      fp.results.push(...r1);
      if (r1.some((x) => x.status !== 'ok')) {
        fp.stopped = '决定字段集合的项（学历等）没有填写成功，为避免后续字段错位或混填，已停止。请手动处理后重新扫描。';
        return;
      }
      // 条件字段出现后重新扫描本区块，按档案路径对应到新的控件
      const confirmedByPath = new Map<string, ExecItem>();
      for (const c of rest) {
        const it = fp.items.find((x) => x.fieldKey === c.fieldKey);
        if (it?.path) confirmedByPath.set(it.path, c);
      }
      const oldPaths = new Set(fp.items.map((x) => x.path).filter(Boolean));
      const sr = await send<Extract<Response, { type: 'rc/scan' }>>({ type: 'rc/scan', version: MSG_VERSION, adapterId: domId(), sectionKey: fp.sectionKey, hints: currentDef()?.hints });
      const fs = sr.fields.filter((f) => f.sectionKey === fp.sectionKey && f.formIndex === fp.formIndex);
      const context = { profile: state.profile!, adapter: state.adapter, collection: sectionCollection(fp.sectionKey) ?? ('single' as const), record: fp.record, currentValues: state.currentValues };
      const pre = buildPlan(fs, context);
      await compareFields(fs, pre);
      const merged = await probeAndMerge(fs, pre);
      const plan2 = buildPlan(merged, context);
      restItems = [];
      for (const it of plan2) {
        if (!it.path) continue;
        const prev = confirmedByPath.get(it.path);
        if (prev && it.skipReason !== 'duplicate') {
          confirmedByPath.delete(it.path);
          if (prev.kind !== it.kind && it.level === 'high' && it.value) {
            fp.additional.push(it);
            continue;
          }
          if (it.conflict !== prev.expectedBefore || it.label !== prev.label || it.level === 'skip' || it.level === 'low' || prev.kind !== it.kind) {
            fp.results.push({ fieldKey: it.fieldKey, label: it.label, status: 'skipped', reason: it.skipReason ?? 'low-confidence' });
            continue;
          }
          rekey(fp, prev.fieldKey, it.fieldKey);
          restItems.push({ ...prev, fieldKey: it.fieldKey });
        } else if (!oldPaths.has(it.path) && it.level === 'high' && it.value && !it.longtext && !it.conflict) {
          fp.additional.push(it);
        }
      }
      for (const prev of confirmedByPath.values()) {
        fp.results.push({ fieldKey: prev.fieldKey, label: prev.label, status: 'skipped', reason: 'unrecognized' });
      }
      // 没参与填写的项（跳过的、已填好的学历等）按字段名换键；同名不止一个的不猜
      const current = new Set(merged.map((f) => f.key));
      const lost = new Set([...confirmedByPath.values()].map((c) => c.fieldKey));
      for (const it of [...fp.items]) {
        if (current.has(it.fieldKey) || lost.has(it.fieldKey)) continue;
        const same = merged.filter((f) => f.label === it.label && f.kind === it.kind);
        if (same.length === 1 && !fp.items.some((x) => x.fieldKey === same[0].key)) rekey(fp, it.fieldKey, same[0].key);
      }
      state.fields = merged;
      // 其他区块的计划因重新扫描而失效
      for (const [k, p] of state.plans) if (p !== fp && p.state === 'preview') state.plans.delete(k);
    }
    if (restItems.length > 0) {
      const r2 = await runExec(fp, restItems);
      fp.results.push(...r2);
    }
  } catch (e) {
    fp.stopped = e instanceof Error ? e.message : String(e);
  } finally {
    fp.state = 'done';
    fp.progress = undefined;
    render();
    setPendingFocus(undefined);
  }
}

export async function fillAdditional(fp: FormPlan, selected: PlanItem[]): Promise<void> {
  if (working() || !selected.length) return;
  state.busy = true;
  render();
  try {
    const results = await runExec(fp, selected.map((it) => ({
      fieldKey: it.fieldKey, label: it.label, kind: it.kind, value: it.value!,
    })));
    fp.results?.push(...results);
    fp.items.push(...selected);
    fp.additional = fp.additional?.filter((it) => !selected.includes(it));
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally { state.busy = false; render(); }
}

export async function undoPlan(fp: FormPlan): Promise<void> {
  if (working()) return;
  state.busy = true;
  render();
  try {
    const all: ExecResult[] = [];
    for (const id of [...fp.runIds].reverse()) {
      const r = await send<Extract<Response, { type: 'rc/undo' }>>({ type: 'rc/undo', version: MSG_VERSION, runId: id });
      all.push(...r.results);
      fp.runIds = fp.runIds.filter((run) => run !== id);
    }
    if (state.lastUndo === fp) state.lastUndo = undefined;
    const ok = all.filter((r) => r.status === 'ok').length;
    const kept = all.filter((r) => r.status !== 'ok');
    toast(`已撤销 ${ok} 项${kept.length ? `，${kept.map((r) => r.label).join('、')}需要手动核对` : ''}`, kept.length ? 'warn' : 'ok', 5000);
    fp.results = [...(fp.results ?? []), ...kept.map((k) => ({ ...k, label: `撤销：${k.label}` }))];
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    state.busy = false;
    render();
  }
}

export async function retryWithCandidate(fp: FormPlan, res: ExecResult, cand: string, remember = false): Promise<void> {
  if (working()) return;
  state.busy = true;
  render();
  try {
    const item = fp.items.find((x) => x.fieldKey === res.fieldKey);
    if (!item || item.sensitivity === 'high') return;
    const option = schoolOption(state.url, item);
    const segments = cand.split(' / ');
    let value: FillValue = { t: 'option', text: cand, search: cand };
    if (item.value?.t === 'popup-pick' && segments.length === 2) {
      value = { t: 'popup-pick', names: [segments[1]], path: [segments[0], segments[1]] };
    } else if (option || item.value?.t === 'remote-option') {
      const query = item.value?.t === 'remote-option' ? item.value.query : option!.query;
      value = { t: 'remote-option', query, accept: [cand] };
    } else if (item.kind === 'radio-button') {
      value = { t: 'radio', text: cand };
    }
    const [result] = await runExec(fp, [{ fieldKey: res.fieldKey, label: res.label, kind: item.kind, value, expectedBefore: item.conflict }]);
    if (!result) return;
    fp.results = (fp.results ?? []).map((x) => x.fieldKey === res.fieldKey ? result : x);
    if (remember && option && result.status === 'ok') await chrome.storage.local.set({ [option.key]: cand });
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    state.busy = false;
    render();
  }
}

/** 采纳大模型挑出的选项：这一项变成“中”，默认勾选，理由里写明来源。返回采纳的项数。 */
export function applyPicks(reqs: Array<PickRequest & { fieldKey: string }>, picks: Map<number, string>): number {
  let n = 0;
  for (const r of reqs) {
    const option = picks.get(r.i);
    if (!option) continue;
    for (const fp of state.plans.values()) {
      const it = fp.items.find((x) => x.fieldKey === r.fieldKey);
      if (!it || fp.state !== 'preview') continue;
      const value: FillValue = it.kind === 'radio' || it.kind === 'radio-button' ? { t: 'radio', text: option } : { t: 'option', text: option, search: option };
      it.level = 'medium';
      it.skipReason = undefined;
      it.candidates = [{ value, display: option }];
      it.reasons = [...it.reasons, `大模型从网页的选项里挑了“${option}”，请核对`];
      fp.choices.set(it.fieldKey, { checked: true, value });
      n++;
    }
  }
  return n;
}

/** 同页多条经历：一次补齐网页上缺的几份表单，只扫描一次；fill 时接着填这个区块。 */
export async function addForms(sectionKey: string, count: number, fill = false): Promise<void> {
  if (working()) return;
  const owner = state;
  state.busy = true;
  setPendingFocus(anchorOf(`sec:${sectionKey}`));
  render();
  let added = 0;
  try {
    await ensureContent();
    for (; added < Math.min(count, 20); added++) {
      const r = await send<Extract<Response, { type: 'rc/open-form' }>>({ type: 'rc/open-form', version: MSG_VERSION, adapterId: domId(), sectionKey });
      if (r.status !== 'opened') break;
    }
    if (added < count) toast(added ? `只补出 ${added} 份，还差 ${count - added} 份，网站可能限制了条数` : '没能点开“添加”，请在网页上手动添加后重新扫描', 'warn', 6000);
    state.busy = false;
    await doScan();
    if (fill && added && owner === state && !state.error && canQuickFill()) await fillDefaults([...state.plans.values()].filter((p) => p.sectionKey === sectionKey));
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    owner.busy = false;
    render();
    setPendingFocus(undefined);
  }
}

export async function openForm(sectionKey: string, fill = false): Promise<void> {
  if (working()) return;
  const owner = state;
  state.busy = true;
  setPendingFocus(anchorOf(`sec:${sectionKey}`));
  try {
    await ensureContent();
    const r = await send<Extract<Response, { type: 'rc/open-form' }>>({ type: 'rc/open-form', version: MSG_VERSION, adapterId: domId(), sectionKey });
    if (r.status === 'unsaved-form') {
      toast('这个区块里已有一份未保存的表单，请先在页面上保存或取消', 'warn', 6000);
    } else if (r.status === 'no-button') {
      toast('没有找到“添加/编辑”按钮，请在页面上手动展开后点“扫描本页”', 'warn', 6000);
    } else if (r.status === 'timeout') {
      toast('表单没有展开，请稍后重试', 'warn');
    }
    state.busy = false;
    await doScan();
    // 原本就展开着的表单可能写着别的内容，先看预览
    if (fill && r.status === 'opened' && owner === state && !state.error && canQuickFill()) await fillDefaults([...state.plans.values()].filter((p) => p.sectionKey === sectionKey));
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    state.busy = false;
    render();
    setPendingFocus(undefined);
  }
}

