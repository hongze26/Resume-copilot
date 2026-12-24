// 手填记忆只回读主动选择的一栏。问题报告只使用控件类型与固定状态码。
import { newRecordId } from '../../core/profile/empty';
import { isQuietSkip } from '../../core/plan/plan';
import type { FieldDescriptor, PlanItem, SkipReason } from '../../core/plan/types';
import { privateField } from '../../core/plan/protected';
import { norm } from '../../core/normalize/text';
import { confirmDialog, copyToClipboard, h, toast } from '../shared/ui';
import { loadCustomAdapters, loadProfile, saveFieldMapping } from '../shared/storage';
import { currentDef, isGenericFlow, state, working, type FormPlan } from './state';
import { mapField } from './custom-ui';
import { readFields } from './flow';
import { render } from './render';

async function remember(fp: FormPlan, it: PlanItem) {
  const field = state.fields.find((f) => f.key === it.fieldKey);
  const section = state.sections.find((s) => s.key === fp.sectionKey);
  if (!field || !section || working() || privateField(field)) return;
  const revision = state.pageRevision;
  state.busy = true;
  render();
  try {
    const value = (await readFields([field.key]))[field.key]?.trim();
    if (!value) return toast('请先在网页填好这一栏，再点记住', 'warn');
    if (/\d{17}[\dXx]/.test(value)) return toast('证件号码请本人保管', 'warn');
    const host = new URL(state.url).host;
    const label = field.label.trim();
    const old = state.profile?.custom?.find((c) => norm(c.label) === norm(label));
    if (old?.sensitivity === 'high') return toast('请在档案管理中核对敏感字段', 'warn');
    const ok = await confirmDialog('记住我填的', `将“${label}”保存为本机自定义字段，供 ${host} 使用。其他网站同名项会提示核对。\n${old ? '替换原值：' + old.value + '\n' : ''}网页值：${value}`, '确认记住');
    if (!ok || revision !== state.pageRevision) return;
    if (await store([{ field, title: section.title, value }], revision)) toast('已记在本机，重新扫描后生效', 'ok');
  } catch (error) {
    toast(error instanceof Error ? error.message : '未能记住这一项', 'error');
  } finally {
    state.busy = false;
    render();
  }
}

interface Memory {
  field: FieldDescriptor;
  title: string;
  value: string;
}

/** 存进档案的自定义字段，并记下本站的对应关系。每一项的内容都已由本人在弹窗里确认，所以不影响“已核对”。 */
async function store(list: Memory[], revision: number): Promise<boolean> {
  const host = new URL(state.url).host;
  const [profile, loaded] = await Promise.all([loadProfile(), loadCustomAdapters()]);
  if (!profile || revision !== state.pageRevision) return false;
  let defs = loaded;
  const adapter = currentDef();
  let adapterId = adapter?.hosts.includes(host) ? adapter.id : undefined;
  const custom = profile.custom ??= [];
  for (const { field, title, value } of list) {
    const label = field.label.trim();
    let entry = custom.find((c) => norm(c.label) === norm(label));
    if (entry) entry.value = value;
    else custom.push(entry = { id: newRecordId('hand'), label, value, sensitivity: 'medium' });
    const def = mapField(defs, adapterId, host, title, 'single', field, 'custom.' + entry.id);
    adapterId = def.id;
    defs = [def, ...defs.filter((d) => d.id !== def.id)];
  }
  const now = new Date().toISOString();
  profile.meta.updatedAt = now;
  if (profile.meta.reviewedAt) profile.meta.reviewedAt = now;
  await saveFieldMapping(profile, defs);
  return true;
}

/** 这一栏能不能记：通用流程、单项区块、同名只有一个，且不是证件号、手机号这类只能本人填的。 */
function memorable(fp: FormPlan, item: PlanItem, reason?: SkipReason): FieldDescriptor | undefined {
  const f = state.fields.find((field) => field.key === item.fieldKey);
  return isGenericFlow() && f?.label.trim() && !f.disabled && !f.manualNote && !privateField(f) &&
    fp.items.filter((it) => it.label === f.label).length === 1 &&
    !fp.record && item.sensitivity !== 'high' && reason !== 'manual' &&
    ['text', 'textarea', 'number', 'native-select', 'select', 'radio', 'radio-button'].includes(f.kind) ? f : undefined;
}

/** 工具没填上、可以记住的栏目。 */
function memorableFields(): Array<{ field: FieldDescriptor; title: string }> {
  const out: Array<{ field: FieldDescriptor; title: string }> = [];
  for (const fp of state.plans.values()) {
    const title = state.sections.find((s) => s.key === fp.sectionKey)?.title;
    if (!title) continue;
    for (const it of fp.items) {
      const r = fp.results?.find((x) => x.fieldKey === it.fieldKey);
      if (r ? r.status === 'ok' || r.reason === 'has-value' : it.level === 'high' || it.level === 'medium' || isQuietSkip(it)) continue;
      const field = memorable(fp, it, r?.reason ?? it.skipReason);
      if (field) out.push({ field, title });
    }
  }
  return out;
}

function chooseMemories(list: Memory[], host: string): Promise<Memory[]> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog' });
    const boxes = list.map((m) => ({ m, cb: h('input', { type: 'checkbox', checked: true }) }));
    const done = (value: Memory[]) => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.append(
      h('h3', {}, '记住我手填的'),
      h('p', { class: 'small' }, `勾选的内容存进本机档案的自定义字段，下次在 ${host} 自动填；其他网站遇到同名栏目会提示核对。只适合这次的内容（如应聘理由）请取消勾选。`),
      h('ul', { class: 'remember-list' }, ...boxes.map(({ m, cb }) => {
        const old = state.profile?.custom?.find((c) => norm(c.label) === norm(m.field.label));
        return h('li', {}, h('label', {}, cb, h('span', {}, h('strong', {}, m.field.label.trim()), `：${m.value.length > 80 ? m.value.slice(0, 80) + '…' : m.value}`, old ? h('span', { class: 'small muted' }, `（替换原值：${old.value.slice(0, 40)}）`) : null)));
      })),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn', onclick: () => done([]) }, '取消'),
        h('button', { class: 'btn btn-primary', onclick: () => done(boxes.filter((b) => b.cb.checked).map((b) => b.m)) }, '记住勾选的')),
    );
    dialog.oncancel = () => done([]);
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function rememberAll(): Promise<void> {
  if (working()) return;
  const revision = state.pageRevision;
  state.busy = true;
  render();
  try {
    const fields = memorableFields();
    const values = await readFields(fields.map((x) => x.field.key));
    const list = fields.map((x) => ({ ...x, value: values[x.field.key]?.trim() ?? '' })).filter(({ field, value }) => {
      const old = state.profile?.custom?.find((c) => norm(c.label) === norm(field.label));
      return value && !/\d{17}[\dXx]/.test(value) && old?.sensitivity !== 'high' && old?.value !== value;
    });
    if (!list.length) return toast('没有找到你手填的新内容。先在网页上填好，再点这里', 'warn', 5000);
    const picked = await chooseMemories(list, new URL(state.url).host);
    if (!picked.length || revision !== state.pageRevision) return;
    if (await store(picked, revision)) toast(`已记住 ${picked.length} 项，下次自动填`, 'ok', 5000);
  } catch (error) {
    toast(error instanceof Error ? error.message : '未能记住', 'error');
  } finally {
    state.busy = false;
    render();
  }
}

export function rememberBar(): HTMLElement | null {
  const n = memorableFields().length;
  if (!n) return null;
  return h('section', { class: 'card', 'data-testid': 'remember-all' },
    h('div', { class: 'small' }, '工具没填的栏目，你在网页上填好后可以一次记住，下次就不用再填。'),
    h('button', { class: 'btn', style: 'margin-top:6px', disabled: working(), onclick: () => void rememberAll() }, '记住我手填的内容'));
}

export function problemTools(fp: FormPlan, item: PlanItem, reason?: SkipReason) {
  const f = state.fields.find((field) => field.key === item.fieldKey);
  const tools = h('div', { class: 'field-tools' });
  if (memorable(fp, item, reason)) {
    tools.append(h('button', { class: 'btn btn-small', disabled: working(), onclick: () => void remember(fp, item) }, '记住我填的'));
  }
  const report = JSON.stringify({
    version: chrome.runtime.getManifest().version,
    mode: isGenericFlow() ? 'generic' : state.adapter?.id,
    control: item.kind, reason: reason ?? 'unrecognized', level: item.level,
    required: f?.required, readonly: f?.readonly, disabled: f?.disabled, options: f?.options?.length,
    datePrecision: f?.datePrecision, repeated: !!fp.record,
  }, null, 2);
  const copy = h('button', { class: 'btn btn-small', onclick: async () => {
    const copied = await copyToClipboard(report);
    toast(copied ? '已复制控件结构，不含网址、标签或填写内容' : '复制失败，可打开问题模板手动复制', copied ? 'ok' : 'warn');
  } }, '复制问题诊断');
  const issue = new URL('https://github.com/hongze26/Resume-copilot/issues/new');
  issue.searchParams.set('title', `填写问题 · ${item.kind}`);
  issue.searchParams.set('body', `复现步骤（请勿粘贴个人资料）\n\n预期行为\n\n实际行为\n\n控件诊断\n\n${report}`);
  tools.append(copy, h('a', { href: issue.href, rel: 'noreferrer', target: '_blank', class: 'small' }, '报告问题'));
  return tools;
}
