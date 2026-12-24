// 手填记忆只回读主动选择的一栏。问题报告只使用控件类型与固定状态码。
import { newRecordId } from '../../core/profile/empty';
import { type PlanItem, type SkipReason } from '../../core/plan/types';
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
    const [profile, defs] = await Promise.all([loadProfile(), loadCustomAdapters()]);
    if (!profile || revision !== state.pageRevision) return;
    const id = old?.id ?? newRecordId('hand');
    const custom = profile.custom ??= [];
    const existing = custom.find((c) => c.id === id);
    if (existing) existing.value = value;
    else custom.push({ id, label, value, sensitivity: 'medium' });
    profile.meta.updatedAt = new Date().toISOString();
    profile.meta.reviewedAt = null;
    const adapter = currentDef();
    const def = mapField(defs, adapter?.hosts.includes(host) ? adapter.id : undefined, host, section.title, 'single', field, 'custom.' + id);
    await saveFieldMapping(profile, [def, ...defs.filter((d) => d.id !== def.id)]);
    toast('已记在本机，重新扫描后生效', 'ok');
  } catch (error) {
    toast(error instanceof Error ? error.message : '未能记住这一项', 'error');
  } finally {
    state.busy = false;
    render();
  }
}

export function problemTools(fp: FormPlan, item: PlanItem, reason?: SkipReason) {
  const f = state.fields.find((field) => field.key === item.fieldKey);
  const tools = h('div', { class: 'field-tools' });
  if (isGenericFlow() && f?.label.trim() && !f.disabled && !f.manualNote && !privateField(f) &&
      fp.items.filter((it) => it.label === f.label).length === 1 &&
      !fp.record && item.sensitivity !== 'high' && reason !== 'manual' &&
      ['text', 'textarea', 'number', 'native-select', 'select', 'radio', 'radio-button'].includes(f.kind)) {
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
