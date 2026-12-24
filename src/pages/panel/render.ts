// 侧边栏界面：站点信息、档案状态、区块与计划、结果、适配器栏、设置。每次 render() 整体重绘。
import { uploadChoices } from './attachments';
import { saveProgress } from './session';
import { pendingBar } from './pending';
import { problemTools, rememberBar } from './field-actions';
import { ADAPTERS } from '../../adapters/registry';
import type { CustomAdapterDef } from '../../adapters/custom';
import { deleteAdapter, editFieldMapping, openReview, renameAdapter, startGenerate } from './custom-ui';
import type { FieldDescriptor } from '../../core/plan/types';
import { MSG_VERSION, type Response, type SectionInfoMsg } from '../../core/messages';
import { displayDate, parseDate, type DateParts } from '../../core/normalize/date';
import { groupForReview, isQuietSkip, summarize } from '../../core/plan/plan';
import { SKIP_REASON_ZH, type ExecResult, type FillValue, type Level, type PlanItem } from '../../core/plan/types';
import type { RecordCollection } from '../../core/profile/types';
import { validateProfile } from '../../core/profile/validate';
import { saveSettings } from '../shared/storage';
import { clear, copyToClipboard, downloadText, h, toast } from '../shared/ui';
import { LEVEL_ZH, COLLECTION_ZH } from './labels';
import { state, customDefs, setCustomDefs, adapterOverride, pickAdapter, isCustom, currentDef, isGenericFlow, inlineGroups, domId, applySections, working, resetPageState, type Choice, type FormPlan } from './state';
import { pickCandidates } from '../../core/ai-pick';
import { startAiPick } from './ai-pick-ui';
import { app, withAnchor } from './scroll';
import { send, ensureContent } from './bridge';
import { sectionCollection, orderedRecords, recordTitle, recordStatus, boundRecord } from './records';
import { pagePlans, executePage, execItemsFrom, doScan, planFor, probeAndMerge, executePlan, fillAdditional, undoPlan, retryWithCandidate, openForm, addForms, quickFill, canQuickFill, applyPicks } from './flow';
import { restoreOptions, schoolOption } from './option-memory';
import { requestTabAccess, resumePendingActivation } from './tabs';

// ---------------- 渲染 ----------------

export function badge(level: Level) {
  return h('span', { class: `badge badge-${level}` }, LEVEL_ZH[level]);
}

export function valueDisplay(v: FillValue | undefined, fallback?: string): string {
  if (!v) return fallback ?? '';
  switch (v.t) {
    case 'text':
      return v.text.length > 60 ? v.text.slice(0, 60) + '…' : v.text;
    case 'option':
    case 'radio':
      return v.text;
    case 'remote-option':
      return v.query;
    case 'cascade':
      return v.path.join(' / ');
    case 'cascade-multi':
      return v.paths.map((p) => p.join(' / ')).join('、');
    case 'date':
      return displayDate(v.date);
    case 'date-range':
      return `${displayDate(v.start)} – ${displayDate(v.end)}`;
    case 'checkbox':
      return v.checked ? '勾选' : '不勾选';
    case 'popup-pick':
      return v.path ? v.path.join(' / ') : fallback ?? v.names[0];
  }
}

export function dayInput(fp: FormPlan, it: PlanItem, c: Choice, rerender: () => void) {
  const base = parseDate(it.display?.split(' – ')[0]?.replace(/年|月/g, '-').replace(/-$/, '') ?? '');
  const inp = h('input', { type: 'date', 'aria-label': `${it.label}：补充具体日期` }) as HTMLInputElement;
  if (base && base !== 'present' && base.m) {
    const mm = String(base.m).padStart(2, '0');
    inp.min = `${base.y}-${mm}-01`;
    inp.max = `${base.y}-${mm}-${new Date(base.y, base.m, 0).getDate()}`;
  }
  // 预先填上按 1 日补齐的日期（可改）
  if (c.value?.t === 'date' && c.value.date !== 'present' && c.value.date.d) {
    const d = c.value.date;
    inp.value = `${d.y}-${String(d.m ?? 1).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
  }
  inp.addEventListener('change', () => {
    const d = parseDate(inp.value);
    if (d && d !== 'present') {
      c.value = it.kind === 'date' ? { t: 'date', date: d as DateParts } : c.value;
      c.checked = !it.conflict && !!c.value;
    } else {
      c.value = undefined;
      c.checked = false;
    }
    rerender();
  });
  return inp;
}

async function adjustField(fp: FormPlan, field: FieldDescriptor): Promise<void> {
  if (working() || !state.profile || state.tabId === undefined) return;
  const owner = state;
  const revision = state.pageRevision;
  const url = state.url;
  const current = () => owner === state && revision === state.pageRevision && owner.url === url;
  const section = state.sections.find((s) => s.key === fp.sectionKey);
  if (!section) return;
  state.busy = true;
  render();
  try {
    const def = await editFieldMapping(safeHost(), currentDef()?.id, field, section.title,
      sectionCollection(fp.sectionKey) ?? 'single', state.profile.custom ?? [], current);
    if (!def || !current()) return;
    setCustomDefs([def, ...customDefs.filter((d) => d.id !== def.id)]);
    adapterOverride.set(state.tabId, def.id);
    state.adapter = pickAdapter(state.url, state.tabId);
    applySections(state.sections);
    for (const old of [...state.plans.values()]) {
      if (old.state !== 'preview' || old.sectionKey !== fp.sectionKey) continue;
      const fields = state.fields.filter((f) => f.sectionKey === old.sectionKey && f.formIndex === old.formIndex);
      const pre = planFor(old.sectionKey, old.formIndex, fields);
      const probed = await probeAndMerge(fields, pre.items.filter((it) => it.label === field.label));
      if (!current()) break;
      const next = planFor(old.sectionKey, old.formIndex, probed);
      await restoreOptions(state.url, [next]);
      for (const it of next.items) {
        const prior = old.items.find((p) => p.fieldKey === it.fieldKey);
        const choice = old.choices.get(it.fieldKey);
        if (it.label !== field.label && prior?.path === it.path && prior?.level === it.level && choice) next.choices.set(it.fieldKey, choice);
      }
      if (!current()) return;
      state.plans.set(old.id, next);
    }
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    owner.busy = false;
    render();
  }
}

/** 让网页滚到这一栏并闪一下框。 */
function locateField(fieldKey: string): void {
  send<Extract<Response, { type: 'rc/locate' }>>({ type: 'rc/locate', version: MSG_VERSION, adapterId: domId(), fieldKey })
    .then((r) => {
      if (!r.found) toast('网页上找不到这一栏了（可能已刷新或收起），请点“重新扫描”后再定位', 'warn', 5000);
    })
    .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error'));
}

const shortText = (s: string, n = 60) => (s.length > n ? s.slice(0, n) + '…' : s);

/** 本人要在网页上处理的栏目：显示档案里的值，给“复制”“定位”。 */
function fieldTools(it: PlanItem, opts: { copy: boolean; locate: boolean }, copyText = it.copyText): HTMLElement | null {
  const parts: HTMLElement[] = [];
  if (opts.copy && copyText) {
    const shown = copyText === it.copyText && it.copyLabel ? it.copyLabel : copyText;
    parts.push(
      h('span', { class: 'copy-value' }, `档案：${shortText(shown)}`),
      h('button', {
        class: 'btn btn-small',
        'aria-label': `复制“${it.label}”的档案值`,
        onclick: async () => {
          const ok = await copyToClipboard(copyText);
          toast(ok ? `已复制“${it.label}”，到网页上粘贴或对照着选` : '复制没成功，请对照上面的文字手动填写', ok ? 'ok' : 'error');
        },
      }, '复制'),
    );
  }
  if (opts.locate) parts.push(h('button', { class: 'btn btn-small', 'aria-label': `在网页上定位“${it.label}”`, onclick: () => locateField(it.fieldKey) }, '定位'));
  return parts.length ? h('div', { class: 'field-tools' }, ...parts) : null;
}

export function renderRow(fp: FormPlan | null, it: PlanItem, canExec: boolean, rerender: () => void): HTMLElement {
  const c = fp?.choices.get(it.fieldKey) ?? { checked: false };
  const actionable = !working() && canExec && (it.level === 'high' || it.level === 'medium') && fp?.state === 'preview';
  const cb = h('input', { type: 'checkbox', 'aria-label': `${it.conflict ? '改用档案值' : '填写'}“${it.label}”`, checked: c.checked, disabled: !actionable || (!c.value && it.level === 'medium') }) as HTMLInputElement;
  cb.addEventListener('change', () => {
    c.checked = cb.checked && !!c.value;
    rerender();
  });

  let valueEl: HTMLElement;
  if (it.level === 'high') {
    valueEl = h('div', { class: 'row-value' }, valueDisplay(it.value, it.display));
  } else if (it.level === 'medium') {
    if (it.needsDetail === 'day' && it.kind === 'date' && fp) {
      valueEl = h('div', { class: 'row-value' }, h('div', { class: 'small muted' }, `档案只写到 ${it.display ?? ''}，先按 1 日填；知道具体哪天可以改：`), dayInput(fp, it, c, rerender));
    } else if (it.candidates && it.candidates.length > 0) {
      const sel = h('select', { 'aria-label': `为“${it.label}”选择要填写的值`, disabled: !actionable }) as HTMLSelectElement;
      sel.append(h('option', { value: '' }, it.longtext ? '（不插入）' : '（请选择）'));
      it.candidates.forEach((cd, i) => sel.append(h('option', { value: String(i) }, cd.display)));
      const idx = it.candidates.findIndex((cd) => JSON.stringify(cd.value) === JSON.stringify(c.value));
      sel.value = idx >= 0 ? String(idx) : '';
      sel.addEventListener('change', () => {
        const cd = sel.value === '' ? undefined : it.candidates![Number(sel.value)];
        c.value = cd?.value;
        c.checked = !it.conflict && !!cd;
        rerender();
      });
      valueEl = h('div', { class: 'row-value' }, sel);
    } else {
      valueEl = h('div', { class: 'row-value muted' }, it.display ?? '请在页面上手动处理');
    }
  } else {
    valueEl = h('div', { class: 'row-value muted small' }, it.skipReason ? SKIP_REASON_ZH[it.skipReason] : '未识别');
  }
  // 要自己填的栏目：档案值 + 复制 + 定位；“中”的栏目：定位（填完到网页上核对）
  const tools = fp && it.level !== 'high' && !isQuietSkip(it) ? fieldTools(it, { copy: it.level !== 'medium', locate: true }) : null;

  const memoryKey = fp?.remembered?.get(it.fieldKey);
  if (memoryKey && actionable) valueEl.append(h('button', { class: 'btn btn-small', disabled: working(), onclick: async () => {
    await chrome.storage.local.remove(memoryKey);
    await doScan();
  } }, '忘记此选择'));

  const field = fp && state.fields.find((f) => f.key === it.fieldKey);
  const teachable = fp && fp.state === 'preview' && (isCustom() || state.adapter?.id === 'generic') &&
    field?.label && !['upload', 'checkbox', 'unknown'].includes(field.kind) && !field.disabled && !(field.readonly && ['text', 'number', 'textarea'].includes(field.kind)) && !field.manualNote && it.skipReason !== 'manual' &&
    fp.items.filter((p) => p.label === it.label).length === 1;
  const adjust = teachable ? h('button', { class: 'btn btn-small', disabled: working(), onclick: () => void adjustField(fp, field) }, '指定档案字段') : null;
  if (adjust && it.level === 'low') valueEl.append(adjust);

  return h(
    'div',
    { class: `row row-${it.level}`, 'data-field': it.fieldKey },
    actionable ? cb : h('span', {}),
    h('div', { class: 'row-label' }, it.label || '（无标签）'),
    badge(it.level),
    it.conflict ? h('div', { class: 'row-value conflict' },
      h('div', { class: 'small' }, '网页值：', it.conflict),
      h('strong', {}, '档案值：'), valueEl, h('strong', { class: 'replace-label' }, '勾选「改用档案值」才会覆盖')) : valueEl,
    tools,
    fp && fp.state === 'preview' && !isQuietSkip(it) && (it.level === 'low' || it.level === 'skip') ? problemTools(fp, it, it.skipReason) : null,
    it.reasons.length
      ? h('details', {}, h('summary', {}, '依据'), h('ul', { class: 'reasons' }, ...it.reasons.map((r) => h('li', {}, r))), it.level !== 'low' ? adjust : null)
      : null,
  );
}

export function renderResults(fp: FormPlan): HTMLElement {
  const res = [...(fp.results ?? [])];
  for (const it of fp.items) {
    if ((it.level === 'skip' || it.level === 'low') && !isQuietSkip(it) && !res.some((r) => r.fieldKey === it.fieldKey)) {
      res.push({ fieldKey: it.fieldKey, label: it.label, status: 'skipped', reason: it.skipReason });
    }
  }
  const ok = res.filter((r) => r.status === 'ok').length;
  const wrap = h('div', { class: 'exec-bar' });
  if (fp.stopped) wrap.append(h('div', { class: 'banner banner-error' }, fp.stopped));
  wrap.append(h('div', {}, h('strong', {}, `已填写 ${ok} 项`), res.length - ok ? `，${res.length - ok} 项未填写` : ''));
  if (fp.additional?.length) {
    const extra = h('fieldset', { class: 'additional-fields', disabled: working() }, h('legend', {}, '页面新增的字段'));
    const selected = new Set(fp.additional.filter((it) => fp.choices.get(it.fieldKey)?.checked !== false));
    const fill = h('button', { class: 'btn', disabled: !selected.size, onclick: () => void fillAdditional(fp, [...selected]) }, '填写勾选的新增字段');
    for (const it of fp.additional) {
      const cb = h('input', { type: 'checkbox', checked: selected.has(it) });
      cb.onchange = () => {
        fp.choices.set(it.fieldKey, { checked: cb.checked, value: it.value });
        if (cb.checked) selected.add(it);
        else selected.delete(it);
        fill.disabled = !selected.size;
      };
      extra.append(h('label', { class: 'row' }, cb, it.label, valueDisplay(it.value, it.display)));
    }
    extra.append(fill);
    wrap.append(extra);
  }
  const resultItem = (r: ExecResult) => {
    const why = r.reason ? SKIP_REASON_ZH[r.reason] : '';
    const li = h('li', { class: `result result-${r.status}` }, h('span', {}, r.label, r.status !== 'ok' ? ` — ${why}${r.detail ? `：${r.detail}` : ''}` : r.detail ? `（${r.detail}）` : ''));
    const item = fp.items.find((it) => it.fieldKey === r.fieldKey);
    if (r.status !== 'ok' && item && r.reason !== 'has-value') {
      const chosen = fp.choices.get(r.fieldKey)?.value;
      const tools = fieldTools(item, { copy: true, locate: true }, item.copyText ?? (chosen ? valueDisplay(chosen) : undefined));
      if (tools) li.append(tools);
    }
    if (item && r.status !== 'ok') li.append(problemTools(fp, item, r.reason));
    if (r.status === 'failed' && item?.sensitivity !== 'high' && r.candidates && r.candidates.length && state.adapter?.allowExecute) {
      const item = fp.items.find((it) => it.fieldKey === r.fieldKey);
      const remember = h('input', { type: 'checkbox' });
      if (item && schoolOption(state.url, item)) {
        li.append(h('label', { class: 'small' }, remember, '在本机记住下方选择，供这个网站下次使用'));
      }
      li.append(
        h(
          'div',
          { class: 'cands' },
          h('span', { class: 'small muted' }, '页面候选：'),
          ...r.candidates.slice(0, 8).map((cd) => h('button', { class: 'btn btn-small', disabled: working(), onclick: () => void retryWithCandidate(fp, r, cd, remember.checked) }, `改选“${cd}”`)),
        ),
      );
    }
    return li;
  };
  // 没填上的放前面、展开；填上的收起成一行，点开可看
  const results = h('div', { class: 'results' });
  const problems = res.filter((r) => r.status !== 'ok');
  if (problems.length) results.append(h('ul', { class: 'result-list' }, ...problems.map(resultItem)));
  const done = res.filter((r) => r.status === 'ok');
  // “中”的项是按接近的值填的：直接列出来核对，不用先去预览里找
  const check = done.filter((r) => fp.items.find((it) => it.fieldKey === r.fieldKey)?.level === 'medium');
  if (check.length) {
    results.append(h('div', { class: 'small check-title' }, `已填，请到网页上核对这 ${check.length} 项：`),
      h('ul', { class: 'result-list check-list' }, ...check.map((r) => {
        const it = fp.items.find((x) => x.fieldKey === r.fieldKey)!;
        const v = fp.choices.get(r.fieldKey)?.value;
        const li = h('li', { class: 'result result-ok' }, h('span', {}, `${r.label}：${v ? shortText(valueDisplay(v, it.display), 40) : ''}${r.detail ? `（${r.detail}）` : ''}`));
        const tools = fieldTools(it, { copy: false, locate: true });
        if (tools) li.append(tools);
        return li;
      })));
  }
  const oks = done.filter((r) => !check.includes(r));
  if (oks.length) results.append(foldGroup(fp, 'ok-results', `已填写的 ${oks.length} 项`, h('ul', { class: 'result-list' }, ...oks.map(resultItem))));
  wrap.append(results);
  const col = sectionCollection(fp.sectionKey);
  const save = state.sections.find((s) => s.key === fp.sectionKey)?.saveLabel || '保存';
  const missed = res.length - ok;
  wrap.append(
    h(
      'div',
      { class: 'banner banner-info' },
      `${missed ? `上面打 ✕ 的 ${missed} 项没填上，请在网页上自己补。` : ''}核对没问题后，点网页上这份表单下方的“${save}”按钮（工具不会替你点）。${col ? `点了“${save}”后，这里会自动换到下一条。` : ''}`,
    ),
  );
  wrap.append(
    h(
      'div',
      { class: 'scan-row' },
      fp.runIds.length ? h('button', { class: 'btn', disabled: working(), onclick: () => void undoPlan(fp) }, '撤销本次填写') : null,
      h('button', { class: 'btn', disabled: working(), onclick: () => void doScan() }, '重新扫描'),
    ),
  );
  return wrap;
}

/** 默认收起的一组；本人点开后，整体重绘时保持展开。 */
function foldGroup(fp: FormPlan, key: string, title: Node | string, body: HTMLElement): HTMLDetailsElement {
  const open = (fp.openGroups ??= new Set());
  const det = h('details', { class: `fold fold-${key}`, 'data-group': key }, h('summary', {}, title), body) as HTMLDetailsElement;
  det.open = open.has(key);
  det.addEventListener('toggle', () => (det.open ? open.add(key) : open.delete(key)));
  return det;
}

export function renderFormPlan(fp: FormPlan): HTMLElement {
  const box = h('div', { class: 'form-plan', 'data-plan': fp.id });
  const rerender = () => {
    const fresh = renderFormPlan(fp);
    box.replaceWith(fresh);
    saveProgress();
    updatePageButton();
  };
  if (fp.items.length === 0) {
    box.append(h('p', { class: 'muted small' }, '这份表单里没有可处理的字段。'));
    return box;
  }
  // 分组：要核对的、要自己填的展开；确定的、不用处理的收起成一行（点开可看、可取消勾选）
  const g = groupForReview(fp.items);
  const rowsOf = (items: PlanItem[]) => h('div', { class: 'rows' }, ...items.map((it) => renderRow(fp, it, !!state.adapter?.allowExecute, rerender)));
  const title = (level: Level | undefined, text: string) => h('span', { class: 'group-title' }, level ? badge(level) : null, level ? ' ' : null, text);
  if (g.review.length) {
    box.append(h('div', { class: 'row-group', 'data-group': 'review' }, h('div', { class: 'group-head' }, title('medium', `请核对 ${g.review.length} 项`)), rowsOf(g.review)));
  }
  if (g.sure.length) {
    const unchecked = fp.state === 'preview' ? g.sure.filter((it) => fp.choices.get(it.fieldKey)?.checked === false).length : 0;
    const note = fp.state !== 'preview' ? '' : unchecked ? `，其中 ${unchecked} 项已取消勾选` : '，默认勾选';
    box.append(foldGroup(fp, 'sure', title('high', `已确定 ${g.sure.length} 项${note}（点开查看）`), rowsOf(g.sure)));
  }
  if (g.todo.length) {
    box.append(h('div', { class: 'row-group', 'data-group': 'todo' }, h('div', { class: 'group-head' }, title(undefined, `工具不填，需要你在网页上处理 ${g.todo.length} 项`)), rowsOf(g.todo)));
  }
  if (g.quiet.length) {
    box.append(foldGroup(fp, 'quiet', title(undefined, `不用处理 ${g.quiet.length} 项（网站锁定、网页上已有内容等）`), rowsOf(g.quiet)));
  }
  if (fp.state === 'preview') {
    const n = [...fp.choices.values()].filter((c) => c.checked && c.value).length;
    box.append(
      h(
        'div',
        { class: 'exec-bar' },
        h('div', { class: 'target-note' }, `写入目标：${safeHost()}。网站可能自动保存你填写的内容。工具不会点击保存、提交或投递。`),
        // 一次只填一份表单：两份同时执行会互相抢下拉弹层
        h('button', { class: 'btn btn-primary', disabled: n === 0 || working(), onclick: () => void executePlan(fp) }, `填写选中的 ${n} 项`),
      ),
    );
  } else if (fp.state === 'running') {
    const p = fp.progress;
    box.append(
      h(
        'div',
        { class: 'exec-bar', 'data-progress': fp.id },
        h('div', { class: 'small muted' }, p ? `正在填写：${p.label}（${p.done}/${p.total}）` : '正在填写…'),
        h('div', { class: 'progress' }, h('div', { style: `width:${p && p.total ? Math.round((p.done / p.total) * 100) : 5}%` })),
      ),
    );
  } else {
    box.append(renderResults(fp));
  }
  return box;
}

export function renderProgressOnly() {
  for (const fp of state.plans.values()) {
    if (fp.state !== 'running') continue;
    const el = document.querySelector(`[data-progress="${CSS.escape(fp.id)}"]`);
    if (!el || !fp.progress) continue;
    const p = fp.progress;
    el.replaceChildren(
      h('div', { class: 'small muted' }, `正在填写：${p.label}（${p.done}/${p.total}）`),
      h('div', { class: 'progress' }, h('div', { style: `width:${p.total ? Math.round((p.done / p.total) * 100) : 5}%` })),
    );
  }
}

export function safeHost(): string {
  try {
    return new URL(state.url).host;
  } catch {
    return '当前网站';
  }
}

/** 同页多条经历：一次补齐缺的几份。 */
function addFormButtons(sectionKey: string, missing: number): HTMLElement {
  const quick = canQuickFill();
  return h('div', { class: 'scan-row' },
    quick ? h('button', { class: 'btn btn-primary', 'data-testid': 'inline-add-fill', disabled: working(), onclick: () => void addForms(sectionKey, missing, true) }, `补 ${missing} 份表单并填写`) : null,
    h('button', { class: 'btn', 'data-testid': 'inline-add', disabled: working(), onclick: () => void addForms(sectionKey, missing) }, `只补 ${missing} 份表单${quick ? '，先看预览' : ''}`));
}

/** 打开一条记录的表单：直接填好，或先看预览。 */
function openButtons(sectionKey: string, n: number, title: string): HTMLElement[] {
  const quick = canQuickFill();
  return [
    ...(quick ? [h('button', { class: 'btn btn-primary', 'data-testid': 'open-fill', disabled: working(), onclick: () => void openForm(sectionKey, true) }, `添加并填写第 ${n} 条：${title}`)] : []),
    h('button', { class: quick ? 'btn' : 'btn btn-primary', disabled: working(), onclick: () => void openForm(sectionKey) }, `添加并准备第 ${n} 条${quick ? '（先看预览）' : `：${title}`}`),
  ];
}

export function renderSection(sec: SectionInfoMsg): HTMLElement | null {
  const rule = state.adapter?.sections.find((s) => s.key === sec.key);
  if (!rule) return null;
  const card = h('section', { class: 'card section-card', 'data-section': sec.key, 'data-anchor': `sec:${sec.key}` });
  const head = h(
    'div',
    { class: 'section-head' },
    h(
      'h2',
      {
        class: 'section-title-link',
        title: '在网页上定位到这个区块',
        onclick: () => void send({ type: 'rc/scroll-to', version: MSG_VERSION, adapterId: domId(), sectionKey: sec.key }).catch(() => undefined),
      },
      sec.title,
    ),
  );
  card.append(head);
  if (rule.mode === 'manual') {
    head.append(h('span', { class: 'badge badge-skip' }, '需本人完成'));
    card.append(h('p', { class: 'small muted', style: 'margin:0' }, rule.manualNote ?? '请手动填写'));
    return card;
  }
  const plans = [...state.plans.values()].filter((p) => p.sectionKey === sec.key);
  const generic = isGenericFlow();
  // 通用页面上没有表单项的单项区块（页面大标题、说明文字）不显示；只读展示、有“编辑”按钮的除外
  if (generic && rule.mode !== 'repeat' && plans.length === 0 && !sec.hasEdit) return null;
  if (rule.mode === 'repeat') {
    const col = rule.collection as RecordCollection;
    const recs = orderedRecords(col);
    const onPage = recs.filter((r) => recordStatus(sec.key, col, r) !== 'pending').length;
    card.append(
      h(
        'div',
        { class: 'small muted' },
        generic
          ? `档案 ${recs.length} 条，其中 ${onPage} 条在页面上已能找到（按学校/单位等名称比对，仅供参考）`
          : `档案 ${recs.length} 条 → 页面已识别 ${sec.recordCount} 条已保存记录（识别结果仅供参考）→ 建议添加 ${recs.length - onPage} 条`,
      ),
    );
    const inline = generic && inlineGroups();
    const active = inline ? undefined : boundRecord(sec.key);
    const list = h('ul', { class: 'records' });
    recs.forEach((r, i) => {
      const st = recordStatus(sec.key, col, r);
      const isActive = active?.id === r.id;
      list.append(
        h(
          'li',
          {
            class: inline ? `record ${i < plans.length ? 'record-active' : ''}` : `record ${st !== 'pending' ? 'record-done' : ''} ${isActive ? 'record-active' : ''} ${generic ? 'record-pick' : ''}`,
            title: !inline ? '用这一条填写当前展开的表单' : undefined,
            onclick: !inline && !working()
              ? () => {
                  state.doneRecords.delete(r.id);
                  state.selectedRecord.set(sec.key, r.id);
                  state.activeRecord.set(sec.key, r.id);
                  void doScan();
                }
              : undefined,
          },
          h('span', {}, h('span', { class: 'record-title' }, `第 ${i + 1} 条：${recordTitle(col, r)}`)),
          h('span', { class: 'small muted' }, inline ? (i < plans.length ? `网页上第 ${i + 1} 份表单` : '网页上还没有对应的表单') : st === 'done' ? '本次已保存' : isActive ? '当前' : st === 'on-page' ? '页面中已存在' : '待填写'),
        ),
      );
    });
    if (recs.length === 0) list.append(h('li', { class: 'small muted' }, `档案中没有${COLLECTION_ZH[col] ?? ''}记录`));
    card.append(list);
    if (inline) {
      card.append(h('p', { class: 'small muted' }, '这个网站的多条经历排在同一页：网页上第 N 份表单对应档案第 N 条。'));
      if (recs.length > plans.length && sec.hasAdd) {
        card.append(addFormButtons(sec.key, recs.length - plans.length));
      }
    } else if (generic) {
      if (plans.length > 0) {
        if (recs.length > 1) card.append(h('p', { class: 'small muted' }, '点上面的某一条，可改用那一条填写当前展开的表单。'));
        // 网页上先只有一份、点“添加”再多一份的页面：不是弹窗、也没有已保存的记录时，可以一次补齐
        if (sec.hasAdd && sec.openForms === 0 && recs.length > plans.length && recs.every((r) => recordStatus(sec.key, col, r) === 'pending')) card.append(addFormButtons(sec.key, recs.length - plans.length));
      } else if (active && sec.hasAdd) {
        card.append(...openButtons(sec.key, recs.indexOf(active) + 1, recordTitle(col, active)));
      } else if (!active && recs.length > 0) {
        card.append(h('div', { class: 'banner banner-ok' }, '档案中的记录在页面上都已能找到。如需修改某一条，请在页面上点它的“编辑”，再点“重新扫描本页”。'));
      } else if (recs.length > 0) {
        card.append(h('p', { class: 'small muted' }, '请先在网页上点开这一栏的“添加/编辑”（弹窗或展开的表单），再点“重新扫描本页”。'));
      }
    } else if (plans.length === 0) {
      if (sec.openForms > 0 && !sec.openFormEmpty) {
        card.append(h('div', { class: 'banner banner-warn' }, '这个区块里有一份未保存的表单。请先在页面上保存或取消，再继续。'));
      } else if (active && state.adapter?.allowExecute) {
        if (sec.openForms > 0) card.append(h('button', { class: 'btn btn-primary', disabled: working(), onclick: () => void openForm(sec.key) }, `扫描并准备：${recordTitle(col, active)}`));
        else card.append(...openButtons(sec.key, recs.indexOf(active) + 1, recordTitle(col, active)));
      } else if (!active && recs.length > 0) {
        card.append(h('div', { class: 'banner banner-ok' }, '档案中的记录都已在页面中。'));
      }
    }
  } else if (plans.length === 0) {
    card.append(
      sec.openForms > 0
        ? h('p', { class: 'small muted' }, '表单已展开，点击上方“扫描本页”。')
        : h('button', { class: 'btn', disabled: working(), onclick: () => void openForm(sec.key) }, generic ? '点网页上的“编辑”并扫描' : '展开编辑表单并扫描'),
    );
  }
  for (const fp of plans) card.append(renderFormPlan(fp));
  return card;
}

/** 本人点开过的注意事项（重绘时保持展开） */
const notesOpen = new Set<string>();

/** 注意事项：第一条直接显示，其余收起成“还有 N 条注意事项”。 */
function notesBlock(id: string, notes: string[]): HTMLElement {
  const first = h('ul', { class: 'notes' }, h('li', {}, notes[0]));
  if (notes.length === 1) return first;
  const more = h('details', { class: 'notes-more' }, h('summary', {}, `还有 ${notes.length - 1} 条注意事项`), h('ul', { class: 'notes' }, ...notes.slice(1).map((n) => h('li', {}, n)))) as HTMLDetailsElement;
  more.open = notesOpen.has(id);
  more.addEventListener('toggle', () => (more.open ? notesOpen.add(id) : notesOpen.delete(id)));
  return h('div', { class: 'notes-block' }, first, more);
}

/** 通用页面的说明卡：识别方式、页面上的区块、跨域框架提示和置信度汇总。 */
export function renderGenericHeader(): HTMLElement {
  const card = h('section', { class: 'card', 'data-testid': 'generic-result', 'data-anchor': 'generic' });
  card.append(
    h(
      'div',
      { class: 'banner banner-info' },
      state.fallbackGeneric
        ? `${state.adapter?.name ?? ''}适配器没有在这个页面上找到它认识的简历区块（可能不是“申请简历”页，或网站改版），已改用通用识别。`
        : isCustom()
          ? `使用定制适配器“${state.adapter?.name ?? ''}”识别本页。`
          : '通用识别 · 高、中默认勾选，请核对。已有内容默认保留。',
    ),
  );
  if (state.platform?.notes.length) {
    card.append(h('div', { class: 'banner banner-info small', 'data-testid': 'platform-note' }, `识别到 ${state.platform.name} 的表单：`, notesBlock(`platform:${state.platform.name}`, state.platform.notes)));
  }
  if (state.pageSections.length) {
    card.append(h('div', { class: 'small', 'data-testid': 'page-sections' }, `页面上识别到的简历区块：${state.pageSections.join('、')}`));
  }
  if (state.frames?.crossOrigin) {
    card.append(
      h('div', { class: 'banner banner-warn small' }, `页面里有 ${state.frames.crossOrigin} 个来自其他网站的内嵌框架（有些企业招聘系统把表单放在这里），出于浏览器安全限制无法读取。如果要填的表单就在里面，可以在新标签页中单独打开该表单页面后再扫描。`),
    );
  }
  const items = [...state.plans.values()].flatMap((p) => p.items);
  const s = summarize(items);
  card.append(
    h(
      'div',
      { class: 'summary-line' },
      h('span', { class: 'badge badge-high' }, `高 ${s.high}`),
      h('span', { class: 'badge badge-medium' }, `中 ${s.medium}`),
      h('span', { class: 'badge badge-low' }, `低 ${s.low}`),
      h('span', { class: 'badge badge-skip' }, `跳过 ${s.skip}`),
    ),
  );
  if (items.length === 0) {
    card.append(
      h(
        'p',
        { class: 'muted' },
        state.sections.length
          ? '页面上没有展开的表单字段。经历类记录请点下方的“添加并准备”，或先在网页上点开“添加/编辑”，再点“重新扫描本页”。'
          : '没有找到表单字段。请确认打开的是填写简历的页面；如果表单需要先点“添加/编辑”才出现，请先点开再扫描。',
      ),
    );
  }
  return card;
}

export function renderDiag(): HTMLElement {
  const det = h('details', { class: 'card collapsible diag', 'data-anchor': 'diag' }) as HTMLDetailsElement;
  det.append(h('summary', {}, '扫描诊断（只读）'));
  det.append(
    h(
      'p',
      { class: 'small muted' },
      '生成一份页面结构报告：只有字段名称、控件类型、选项文字和日期面板结构，不包含你填写的任何内容。请先在页面上点开各区块的“添加/编辑”（不用填写），再点下面的按钮。报告生成后请你自己看一遍，确认没有个人信息再发给开发者。',
    ),
  );
  det.append(
    h(
      'button',
      {
        class: 'btn',
        disabled: working(),
        onclick: async () => {
          try {
            state.busy = true;
            render();
            await ensureContent();
            const r = await send<Extract<Response, { type: 'rc/diagnose' }>>({ type: 'rc/diagnose', version: MSG_VERSION, adapterId: domId() });
            state.diagReport = JSON.stringify(r.report, null, 2);
          } catch (e) {
            toast(e instanceof Error ? e.message : String(e), 'error');
          } finally {
            state.busy = false;
            render();
            (document.querySelector('details.diag') as HTMLDetailsElement | null)?.setAttribute('open', '');
          }
        },
      },
      '生成诊断报告',
    ),
  );
  if (state.diagReport) {
    det.open = true;
    det.append(h('textarea', { readonly: true, 'aria-label': '诊断报告内容', value: state.diagReport }));
    det.append(
      h(
        'button',
        { class: 'btn', onclick: () => downloadText(`diagnostic-${state.adapter?.id}-${new Date().toISOString().slice(0, 10)}.json`, state.diagReport) },
        '下载报告文件',
      ),
    );
  }
  return det;
}

function updatePageButton() {
  const button = document.querySelector<HTMLButtonElement>('#fill-page');
  if (!button) return;
  const count = pagePlans().reduce((n, fp) => n + execItemsFrom(fp, fp.items).length, 0);
  button.textContent = `整页填写 · 已选 ${count} 项`;
  button.disabled = !count || working();
}

export function render(): void {
  resumePendingActivation();
  withAnchor(renderInto);
  saveProgress();
}

export function renderInto(): void {
  clear(app);
  app.append(renderAdapterBar());
  const a = state.adapter;
  // 站点信息
  const site = h('section', { class: 'card' });
  site.append(
    h(
      'div',
      { class: 'site-line' },
      h('span', { class: 'site-name' }, a ? (a.id === 'generic' ? safeHost() || '当前页面' : `${a.name}（${safeHost()}）`) : '当前页面'),
      a && a.id !== 'generic' ? h('span', { class: 'small muted' }, `适配器 ${a.version} · 最近验证 ${a.verifiedAt}`) : null,
    ),
  );
  if (state.urlBlocked) {
    site.append(
      h(
        'div',
        { class: 'banner banner-warn', 'data-testid': 'url-blocked' },
        h('div', {}, '读取不到当前网页的地址，所以还不能判断是哪个招聘网站。'),
        h('div', { class: 'small' }, '原因：浏览器默认不让扩展读取标签页网址。请点下面的按钮授权（只授权一次，资料仍然只在本机）；或者在该网页上点一下工具栏里的“网申助手”图标。'),
        h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn btn-small btn-primary', onclick: () => void requestTabAccess() }, '允许读取当前网页地址')),
      ),
    );
  } else if (a?.notes.length) site.append(notesBlock(`site:${a.id}`, a.notes));
  app.append(site);

  // 档案状态
  if (!state.profile) {
    app.append(
      h(
        'div',
        { class: 'banner banner-warn' },
        '先打开档案管理。可以用虚构示例试填，或导入简历，核对后保存。',
        h('div', { style: 'margin-top:6px' }, h('button', { class: 'btn btn-small', onclick: openProfile }, '打开档案管理')),
      ),
    );
    return;
  }
  const issues = validateProfile(state.profile);
  if (issues.length) {
    app.append(h('div', { class: 'banner banner-error' }, `档案有 ${issues.length} 处格式问题，请在档案管理页修正后再使用。`));
    return;
  }
  if (!state.profile.meta.reviewedAt) {
    app.append(h('div', { class: 'banner banner-warn', 'data-testid': 'unreviewed' }, '档案尚未核对。请先在档案管理页逐项核对并点“我已核对”，再用于填写。'));
  } else {
    app.append(h('div', { class: 'small muted' }, `档案：已核对（${new Date(state.profile.meta.reviewedAt).toLocaleString('zh-CN')}）`));
  }
  if (state.backupDue) app.append(h('div', { class: 'small muted' }, '档案有新修改，已超过 30 天未导出。 ',
    h('button', { class: 'btn btn-small', onclick: openProfile }, '去备份')));
  const previousFill = state.lastUndo;
  if (previousFill?.runIds.length && ![...state.plans.values()].includes(previousFill)) {
    app.append(h('button', { class: 'btn', disabled: working(), onclick: () => void undoPlan(previousFill) }, '撤销上次填写'));
  }
  if (state.pageNote) app.append(h('div', { class: 'banner banner-info' }, state.pageNote));

  // 扫描
  const unsupportedPage = !/^https?:/.test(state.url);
  if (state.urlBlocked) {
    app.append(renderDiag());
    return;
  }
  app.append(
    h(
      'div',
      { class: 'scan-row' },
      h('button', { class: 'btn btn-primary', id: 'scan', disabled: working() || unsupportedPage, onclick: () => void doScan() }, state.busy ? '处理中…' : state.scanned ? '重新扫描本页' : '扫描本页'),
      h('button', { class: 'btn', id: 'quick-fill', disabled: working() || unsupportedPage || !canQuickFill(), title: canQuickFill() ? '扫描后直接填写默认勾选的栏目。不覆盖已有内容，不点保存，可以撤销' : '先在档案管理里核对档案', onclick: () => void quickFill() }, '扫描并填写'),
      unsupportedPage ? h('span', { class: 'small muted' }, '请先切换到招聘网站的申请页面') : null,
    ),
  );
  if (state.error) app.append(h('div', { class: 'banner banner-error' }, state.error));

  if (state.scanned) {
    const generic = isGenericFlow();
    if (generic) app.append(renderGenericHeader());
    if (state.fields.some((f) => f.fileSlot)) app.append(uploadChoices());
    // 可选：下拉的选项里找不到档案里的值时，请大模型从选项里挑（设置里打开；每次发送前确认）
    if (state.settings?.aiEnumPick) {
      const reqs = pickCandidates([...state.plans.values()].filter((p) => p.state === 'preview').flatMap((p) => p.items), state.fields);
      if (reqs.length) {
        app.append(
          h(
            'div',
            { class: 'banner banner-info small', 'data-testid': 'ai-pick-offer' },
            `有 ${reqs.length} 个下拉的选项里找不到档案里的值。`,
            h('button', { class: 'btn btn-small', style: 'margin-left:6px', disabled: working(), onclick: () => void startAiPick(reqs, (picks) => (toast(`大模型挑出 ${applyPicks(reqs, picks)} 项，已标为“中”，请核对`, 'ok', 5000), render())) }, '让大模型从选项里挑'),
          ),
        );
      }
    }
    const shown = state.sections.map(renderSection).filter((x): x is HTMLElement => !!x);
    if (shown.length === 0 && !generic) app.append(h('div', { class: 'banner banner-warn' }, '没有识别到简历区块。请确认打开的是“申请简历”页面。'));
    app.append(...shown);
    const remember = rememberBar();
    if (remember) app.append(remember);
    const pending = pendingBar();
    // 填过之后只剩没得选的区块时，不再留一个点不了的“整页填写”
    const showPage = pagePlans().some((p) => execItemsFrom(p, p.items).length) || (pagePlans().length > 0 && ![...state.plans.values()].some((p) => p.state === 'done'));
    if (showPage || pending) {
      app.append(h('div', { class: 'page-submit' },
        pending,
        showPage ? h('button', { id: 'fill-page', class: 'btn btn-primary', onclick: () => void executePage() }) : null));
      updatePageButton();
    }
  }
  app.append(renderDiag());
  app.append(renderSettings());
}

// ---------------- 适配器栏（定制适配器） ----------------

export function useAdapter(id: string): void {
  if (working() || state.tabId === undefined) return;
  adapterOverride.set(state.tabId, id);
  state.adapter = pickAdapter(state.url, state.tabId);
  resetPageState('');
  render();
}

export function onCustomSaved(def: CustomAdapterDef): void {
  if (!customDefs.some((d) => d.id === def.id)) setCustomDefs([...customDefs, def]);
  else setCustomDefs(customDefs.map((d) => (d.id === def.id ? def : d)));
  if (state.tabId !== undefined && def.hosts.some((h) => safeHost() === h)) adapterOverride.set(state.tabId, def.id);
  state.adapter = pickAdapter(state.url, state.tabId);
  resetPageState('已启用定制适配器，请点“扫描本页”。');
  render();
}

export async function generateCustom(): Promise<void> {
  if (!/^https?:/.test(state.url)) return;
  const scanFields = async () => {
    // 读取页面需要该网站的访问权限（在点击手势中申请）
    const origins = [`${new URL(state.url).protocol}//${new URL(state.url).host}/*`];
    if (!(await chrome.permissions.request({ origins }))) throw new Error('需要允许扩展访问这个网站后才能读取表单结构');
    try {
      await send({ type: 'rc/ping', version: MSG_VERSION });
    } catch {
      await chrome.scripting.executeScript({ target: { tabId: state.tabId!, frameIds: [0] }, files: ['content.js'] });
    }
    const r = await send<Extract<Response, { type: 'rc/scan' }>>({ type: 'rc/scan', version: MSG_VERSION, adapterId: 'generic' });
    return r.fields;
  };
  await startGenerate({ url: state.url, scan: scanFields, onSaved: onCustomSaved });
}

export function renderAdapterBar(): HTMLElement {
  const bar = h('section', { class: 'adapter-bar', 'data-testid': 'adapter-bar' });
  const httpPage = /^https?:/.test(state.url);
  const builtin = ADAPTERS.find((a) => a.matches(state.url));
  const chips = h('div', { class: 'chips' });
  const chip = (id: string, label: string, title: string, matched: boolean) =>
    h('button', { class: `chip${state.adapter?.id === id ? ' chip-active' : ''}${matched ? '' : ' chip-other'}`, title, disabled: working(), onclick: () => useAdapter(id) }, label);
  chips.append(builtin ? chip(builtin.id, builtin.name, `内置适配器：${builtin.name}`, true) : chip('generic', '通用识别', '没有专用适配器时使用：按字段名称识别，预览确认后填写', true));
  for (const d of customDefs) chips.append(chip(d.id, d.name, `定制适配器，用于 ${d.hosts.join('、')}`, d.hosts.includes(safeHost())));
  chips.append(h('button', { class: 'chip chip-add', disabled: !httpPage || working(), title: '读取当前页面的表单结构，生成这个网站专用的字段对应表（可按本机规则生成，也可用大模型）', onclick: () => void generateCustom() }, '＋ 生成定制适配器'));
  bar.append(chips);
  // 也可以输入招聘页面网址：在新标签页打开（需要登录的页面请先登录），打开后在那个页面上点“生成定制适配器”
  const urlInput = h('input', { type: 'url', placeholder: '招聘申请页网址（以 https 开头）', 'aria-label': '招聘页面网址' }) as HTMLInputElement;
  const openUrl = () => {
    let u: URL;
    try {
      u = new URL(urlInput.value.trim());
    } catch {
      toast('请输入完整网址（以 https:// 开头）', 'warn');
      return;
    }
    if (!/^https?:$/.test(u.protocol)) {
      toast('只支持 http/https 网址', 'warn');
      return;
    }
    void chrome.tabs.create({ url: u.href, active: true });
    toast('已在新标签页打开。页面加载（并登录、点开各区块）后，在那个页面上点“生成定制适配器”。', 'info', 7000);
  };
  bar.append(
    h(
      'details',
      { class: 'url-gen small' },
      h('summary', {}, '从网址生成'),
      h('div', { class: 'url-row' }, urlInput, h('button', { class: 'btn btn-small', onclick: openUrl }, '打开')),
    ),
  );
  const def = currentDef();
  if (def) {
    bar.append(
      h(
        'div',
        { class: 'chip-actions small' },
        h('span', { class: 'muted' }, `当前：${def.name}`),
        h('button', { class: 'link-btn', onclick: () => void openReview(def, [], onCustomSaved) }, '编辑对应关系'),
        h('button', { class: 'link-btn', onclick: () => renameAdapter(def, () => undefined) }, '重命名'),
        h('button', { class: 'link-btn link-danger', onclick: () => void deleteAdapter(def, () => undefined) }, '删除'),
      ),
    );
  }
  return bar;
}

export function renderSettings(): HTMLElement {
  const det = h('details', { class: 'card collapsible', 'data-anchor': 'settings' }) as HTMLDetailsElement;
  det.append(h('summary', {}, '设置'));
  const toggle = (key: 'writebackPrompt' | 'followPage' | 'aiEnumPick', label: string) => {
    const on = key === 'aiEnumPick' ? state.settings?.[key] === true : state.settings?.[key] !== false;
    const cb = h('input', { type: 'checkbox', checked: on, 'data-setting': key }) as HTMLInputElement;
    cb.addEventListener('change', async () => {
      if (!state.settings) return;
      state.settings = { ...state.settings, [key]: cb.checked };
      await saveSettings(state.settings);
      if (key === 'aiEnumPick') render();
    });
    return h('label', { class: 'setting-row small' }, cb, ' ', label);
  };
  det.append(toggle('writebackPrompt', '在网页上点“保存”时，询问是否把页面内容存回档案'), toggle('followPage', '侧边栏跟随网页滚动到对应区块'),
    toggle('aiEnumPick', '扫描时展开自研下拉，缺少匹配时可请大模型挑选（发送前确认）。可能触发必填提示，修改后请重新扫描。'),
  );
  return det;
}

export function openProfile() {
  void chrome.runtime.openOptionsPage();
}

