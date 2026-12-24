// 执行器：逐项写入、核验、记录撤销日志。执行期间拦截任何表单提交。
import type { ExecItem, ExecResult } from '../core/plan/types';
import { norm } from '../core/normalize/text';
import { ForbiddenActionError, isVisible, setNativeValue, settle } from './dom';
import { clearControl, closeCategoryModal, closeDropdownOf, drive, isGenericControl, snapshot } from './drivers';
import { readableDocuments, registry, relocate } from './scan';
import type { SiteDom } from './site';
import { markActive } from './overlay';

interface UndoEntry {
  key: string;
  label: string;
  kind: string;
  el: Element;
  before: string;
  previousOption?: string | null;
  after: string;
}

const undoLogs = new Map<string, UndoEntry[]>();
let lastRunId: string | undefined;
let submitBlocked = 0;

/** 执行期间的提交拦截：document 捕获阶段先于 React 根节点的监听器。 */
function blockSubmit(e: Event) {
  e.preventDefault();
  e.stopImmediatePropagation();
  submitBlocked++;
}

function blockEnter(e: KeyboardEvent) {
  if (e.key === 'Enter' && e.isTrusted === false) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
}

export function protectForms() {
  const windows = readableDocuments().map((d) => d.defaultView!).filter(Boolean);
  for (const win of windows) {
    win.addEventListener('submit', blockSubmit, true);
    win.addEventListener('keydown', blockEnter, true);
  }
  return () => {
    for (const win of windows) {
      win.removeEventListener('submit', blockSubmit, true);
      win.removeEventListener('keydown', blockEnter, true);
    }
  };
}

export function getSubmitBlockedCount(): number {
  return submitBlocked;
}

export async function execute(runId: string, items: ExecItem[], onProgress?: (done: number, total: number, label: string) => void, site?: SiteDom): Promise<ExecResult[]> {
  const results: ExecResult[] = [];
  const log: UndoEntry[] = [];
  for (const [id, entries] of undoLogs) if (entries.every((e) => !e.el.isConnected)) undoLogs.delete(id);
  undoLogs.set(runId, log);
  lastRunId = runId;
  const release = protectForms();
  try {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress?.(i, items.length, it.label);
      // 前一项让网站重画了表单（如选“至今”）：按字段名找回新的控件
      if (site && registry.get(it.fieldKey) && !registry.get(it.fieldKey)!.el.isConnected) {
        await settle(150);
        relocate(site, it.fieldKey);
      }
      const reg = registry.get(it.fieldKey);
      if (!reg || !isVisible(reg.el) || reg.label !== it.label || reg.el.closest('[inert], [aria-disabled=true], fieldset:disabled') || reg.el.matches(':disabled')) {
        results.push({ fieldKey: it.fieldKey, label: it.label, status: 'failed', reason: 'unrecognized', detail: '网页把这一块重新刷新了，工具没找到这一栏；点“重新扫描”再试' });
        continue;
      }
      const el = reg.el;
      const kind = it.kind;
      const before = snapshot(el, kind);
      const select = kind === 'native-select' ? el as HTMLSelectElement : undefined;
      const previousOption = select ? select.options[select.selectedIndex]?.value ?? null : undefined;
      if (it.expectedBefore !== undefined ? before !== it.expectedBefore : before.trim() !== '') {
        // 网站已自动带出同样的值（如选了境外院校后“是否有海外学习经历”自动为“有”）：视为完成，依赖字段不算失败
        const want = it.value.t === 'text' || it.value.t === 'option' || it.value.t === 'radio' ? [it.value.text, ...(('accept' in it.value && it.value.accept) || [])] : [];
        if (want.some((w) => norm(w) === norm(before))) {
          results.push({ fieldKey: it.fieldKey, label: it.label, status: 'ok', detail: '页面已是这个值' });
          continue;
        }
        results.push({ fieldKey: it.fieldKey, label: it.label, status: 'skipped', reason: 'has-value' });
        continue;
      }
      const clearMark = markActive(el);
      try {
        (el as HTMLElement).scrollIntoView?.({ block: 'center', behavior: 'instant' as ScrollBehavior });
        const r = await drive(el, kind, it.value);
        await settle(60);
        const current = site ? relocate(site, it.fieldKey) : el;
        const after = current ? snapshot(current, kind) : '';
        if (!current || (current !== el && after !== snapshot(el, kind))) {
          results.push({ fieldKey: it.fieldKey, label: it.label, status: 'failed', reason: 'verify-failed', detail: '网页刷新后内容不一致，请核对并重新扫描' });
          continue;
        }
        const undoable = after !== before;
        if (undoable) log.push({ key: it.fieldKey, label: it.label, kind, el: current, before, previousOption, after });
        results.push({ fieldKey: it.fieldKey, label: it.label, status: r.ok ? 'ok' : 'failed', reason: r.reason, detail: r.detail, candidates: r.candidates, undoable });
      } catch (e) {
        if (kind === 'select' || kind === 'remote-select' || isGenericControl(el)) await closeDropdownOf(el).catch(() => undefined);
        if (it.value.t === 'popup-pick') await closeCategoryModal().catch(() => undefined);
        const forbidden = e instanceof ForbiddenActionError;
        results.push({ fieldKey: it.fieldKey, label: it.label, status: 'failed', reason: forbidden ? 'aborted' : 'verify-failed', detail: forbidden ? (e as Error).message : '填写时出错了' });
        if (forbidden) {
          for (const next of items.slice(i + 1)) results.push({ fieldKey: next.fieldKey, label: next.label, status: 'skipped', reason: 'aborted' });
          break;
        }
      } finally {
        clearMark();
      }
    }
    // 某一项触发整块重画后，前面已写入的控件也会被替换。
    if (site) for (const entry of log) {
      if (entry.el.isConnected) continue;
      const live = relocate(site, entry.key);
      if (live && snapshot(live, entry.kind) === entry.after) entry.el = live;
      else {
        const result = results.find((r) => r.fieldKey === entry.key);
        if (result?.status === 'ok') Object.assign(result, { status: 'failed', reason: 'verify-failed', undoable: false });
      }
    }
  } finally {
    if (!log.length) undoLogs.delete(runId);
    release();
  }
  onProgress?.(items.length, items.length, '');
  return results;
}

/** 撤销：只恢复“当前值仍等于本次写入值”的字段；用户之后改过的保留。 */
export async function undo(runId?: string): Promise<ExecResult[]> {
  const id = runId ?? lastRunId;
  const log = id ? undoLogs.get(id) : undefined;
  if (!log) return [];
  const results: ExecResult[] = [];
  const release = protectForms();
  try {
    for (const e of [...log].reverse()) {
      const base = { fieldKey: e.key, label: e.label };
      if (!isVisible(e.el)) {
        results.push({ ...base, status: 'skipped', reason: 'unrecognized', detail: '表单已保存或已关闭，无法撤销；如需删除请在页面上手动操作' });
        continue;
      }
      const cur = snapshot(e.el, e.kind);
      if (cur !== e.after) {
        results.push({ ...base, status: 'skipped', reason: 'has-value', detail: '你之后修改过，保留你的修改' });
        continue;
      }
      let ok = false;
      if (e.kind === 'native-select' && e.previousOption !== undefined) {
        const select = e.el as HTMLSelectElement;
        const index = Array.from(select.options).findIndex((o) => o.value === e.previousOption);
        if (e.previousOption === null || index >= 0) {
          select.selectedIndex = index;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
          await settle();
          ok = (select.options[select.selectedIndex]?.value ?? null) === e.previousOption;
        }
      } else if (e.before.trim() === '') {
        if (e.kind === 'text' || e.kind === 'textarea' || e.kind === 'number') {
          ok = (await drive(e.el, e.kind, { t: 'text', text: '' }).catch(() => ({ ok: false }))).ok || snapshot(e.el, e.kind) === '';
        } else {
          ok = await clearControl(e.el, e.kind);
        }
      } else if (e.kind === 'text' || e.kind === 'textarea' || e.kind === 'number') {
        ok = (await drive(e.el, e.kind, { t: 'text', text: e.before })).ok;
      } else if (e.kind === 'date' && e.el.matches('input[type=date], input[type=month], input[type=datetime-local]')) {
        const input = e.el as HTMLInputElement;
        setNativeValue(input, e.before);
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle();
        ok = input.value === e.before;
      } else if (e.kind === 'select' || e.kind === 'remote-select' || e.kind === 'radio-button' || e.kind === 'native-select' || e.kind === 'radio') {
        ok = (await drive(e.el, e.kind, { t: 'option', text: e.before, search: e.before })).ok;
      }
      if (ok && (!e.el.isConnected || snapshot(e.el, e.kind) !== e.before)) ok = false;
      results.push(ok ? { ...base, status: 'ok' } : { ...base, status: 'failed', reason: 'not-supported', detail: e.kind === 'radio-button' ? '单选项无法恢复为“未选择”，请手动处理' : '无法安全恢复，请手动处理' });
    }
  } finally {
    release();
  }
  undoLogs.delete(id!);
  return results;
}

export function hasUndo(runId?: string): boolean {
  const id = runId ?? lastRunId;
  return !!id && (undoLogs.get(id)?.length ?? 0) > 0;
}
