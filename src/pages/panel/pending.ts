// “下一个待填”：填完以后只看还空着的栏目，逐个带本人过去。只问网页“填没填”，不读内容。
import { MSG_VERSION, type Response } from '../../core/messages';
import { isQuietSkip } from '../../core/plan/plan';
import type { PlanItem } from '../../core/plan/types';
import { copyToClipboard, h, toast } from '../shared/ui';
import { send } from './bridge';
import { domId, state, working, type FormPlan } from './state';
import { render } from './render';

interface Pending {
  key: string;
  label: string;
  required: boolean;
  item?: PlanItem;
}

/** 工具没填上、可能要本人处理的栏目：必填的在前，其余按网页上的顺序。 */
function candidates(): Pending[] {
  const planned = new Map<string, { fp: FormPlan; it: PlanItem }>();
  for (const fp of state.plans.values()) for (const it of fp.items) planned.set(it.fieldKey, { fp, it });
  const out: Pending[] = [];
  for (const f of state.fields) {
    if (f.disabled || !f.visible || !f.label.trim()) continue;
    const p = planned.get(f.key);
    if (p && isQuietSkip(p.it)) continue;
    // 还没填的预览、已经填上的不算；不在计划里的（家庭成员、附件等本人填写的区块）只管必填的
    if (p && p.fp.state === 'done' && p.fp.results?.some((r) => r.fieldKey === f.key && r.status === 'ok')) continue;
    if (!p && !f.required) continue;
    out.push({ key: f.key, label: f.label.trim(), required: f.required, item: p?.it });
  }
  return [...out.filter((x) => x.required), ...out.filter((x) => !x.required)];
}

/** 重新问网页哪些还空着，更新底部的提示。 */
export async function refreshPending(): Promise<Pending[]> {
  const list = candidates();
  if (!list.length) {
    state.pending = { left: 0, required: 0 };
    return [];
  }
  const { values } = await send<Extract<Response, { type: 'rc/read-fields' }>>({ type: 'rc/read-fields', version: MSG_VERSION, keys: list.map((x) => x.key), presence: true });
  if (!Object.keys(values).length) throw new Error('网页上的栏目有变化，请重新扫描本页');
  // 读不到的（网页收起或换掉了）不算待填
  const empty = list.filter((x) => values[x.key] === '');
  state.pending = { ...state.pending, left: empty.length, required: empty.filter((x) => x.required).length };
  return empty;
}

export async function nextPending(): Promise<void> {
  if (working()) return;
  try {
    const empty = await refreshPending();
    if (!empty.length) {
      state.pending = { left: 0, required: 0 };
      toast('没有空着的栏目了。核对后请自己在网页上保存', 'ok', 5000);
      return;
    }
    // 从上一个往后找；上一个已经填好、不在名单里时，按原来的位置接着走
    const order = candidates().map((x) => x.key);
    const from = order.indexOf(state.pending?.key ?? '');
    const next = empty.find((x) => order.indexOf(x.key) > from) ?? empty[0];
    const r = await send<Extract<Response, { type: 'rc/locate' }>>({ type: 'rc/locate', version: MSG_VERSION, adapterId: domId(), fieldKey: next.key, focus: true });
    if (!r.found) toast('网页上找不到这一栏了，请重新扫描', 'warn');
    state.pending = { ...state.pending!, key: next.key, label: next.label, isRequired: next.required, copyText: next.item?.copyText, copyLabel: next.item?.copyLabel };
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    render();
  }
}

export function pendingBar(): HTMLElement | null {
  if (!candidates().length || state.pending?.left === 0) return null;
  const p = state.pending;
  const count = p ? `（还空 ${p.left} 项${p.required ? `，必填 ${p.required} 项` : ''}）` : '';
  return h('div', { class: 'pending-bar', 'data-testid': 'pending' },
    p?.key ? h('div', { class: 'small pending-now' }, `正在看：${p.label}${p.isRequired ? '（必填）' : ''}`,
      p.copyText ? h('button', { class: 'btn btn-small', onclick: async () => {
        const ok = await copyToClipboard(p.copyText!);
        toast(ok ? '已复制档案里的值' : '复制没成功', ok ? 'ok' : 'error');
      } }, `复制 ${(p.copyLabel ?? p.copyText).slice(0, 24)}`) : null) : null,
    h('button', { id: 'next-pending', class: 'btn', disabled: working(), onclick: () => void nextPending() }, `下一个待填${count}`));
}
