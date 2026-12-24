// 内置练习使用虚构档案，复用扫描、匹配、写入和撤销。
import sample from '../../../schema/sample-profile.json';
import type { Profile } from '../../core/profile/types';
import { buildPlan } from '../../core/plan/plan';
import { siteDomFor } from '../../content/site';
import { scan } from '../../content/scan';
import { execute, undo } from '../../content/exec';
import { h } from '../shared/ui';

const site = siteDomFor('generic');
const fields = scan(site);
const plan = buildPlan(fields, { profile: sample as Profile });
const preview = document.getElementById('preview')!;
const fill = document.querySelector<HTMLButtonElement>('#try')!;
const back = document.querySelector<HTMLButtonElement>('#undo')!;
const status = document.querySelector('[role=status]')!;
const choices = plan.flatMap((item) => {
  const value = item.value ?? item.candidates?.[0]?.value;
  if (!value || value.t !== 'text') return [];
  const check = h('input', { type: 'checkbox', checked: true });
  preview.append(h('label', {}, h('span', {}, check, ` ${item.label} · ${value.text}`)));
  return [{ item, value, check }];
});
fill.onclick = async () => {
  const items = choices.filter((c) => c.check.checked).map(({ item, value }) => ({
    fieldKey: item.fieldKey, label: item.label, kind: item.kind, value,
  }));
  if (!items.length) { status.textContent = '请先勾选至少一项'; return; }
  fill.disabled = true;
  const results = await execute('practice', items, undefined, site);
  status.textContent = `试填完成，已填 ${results.filter((r) => r.status === 'ok').length} 项。真实网申时按 Alt+Shift+F 打开侧栏，核对后自行保存。`;
  back.disabled = false;
};
back.onclick = async () => {
  back.disabled = true;
  await undo('practice');
  status.textContent = '已撤销，手动修改过的内容已保留。';
  fill.disabled = false;
};
