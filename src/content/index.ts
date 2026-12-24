// Content Script 入口：只读取页面结构、执行已确认的写入。完整档案从不进入这里。
import { isRequest, MSG_VERSION, type PageEvent, type Request, type Response, type SectionInfoMsg } from '../core/messages';
import { diagnose } from './diag';
import { execute, protectForms, undo } from './exec';
import { snapshot } from './drivers';
import { norm } from '../core/normalize/text';
import { sanitizeHints } from '../core/platform-hints';
import { platformInfo, setCustomHints } from './platform';
import { isVisible, text } from './dom';
import { probe } from './probe';
import { describeFormWithValues, fileSlot, frameStats, labelOf, registry, relocate, scan } from './scan';
import { flash } from './overlay';
import { hasInlineGroups, resumeSectionTitles, siteDomFor, type SiteDom } from './site';

declare const __VERSION__: string;

const FLAG = '__resumeCopilotContent__';
const w = window as unknown as Record<string, unknown>;

if (!w[FLAG]) {
  w[FLAG] = true;
  const documentId = crypto.randomUUID?.() ?? String(performance.timeOrigin);
  let currentSite: SiteDom = siteDomFor('generic');

  const sectionsInfo = (site: SiteDom): SectionInfoMsg[] => site.findSections().map((s) => site.info(s));

  // 页面变化通知（节流）：区块展开或保存后，侧边栏据此更新“填写下一条”
  let lastSig = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      const info = sectionsInfo(currentSite);
      const sig = JSON.stringify(info.map((i) => [i.key, i.openForms, i.recordCount, i.openFormEmpty, i.hasAdd, i.hasEdit]));
      if (sig !== lastSig) {
        lastSig = sig;
        const ev: PageEvent = { type: 'rc/event', version: 1, kind: 'sections-changed', sections: info };
        chrome.runtime.sendMessage(ev).catch(() => undefined);
      }
    }, 300);
  });
  // 弹窗关闭常常只是改 style/class（Element 的 display:none），也要监听属性变化
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });

  // 侧边栏跟随：网页滚动时告诉侧边栏当前看到的是哪个区块（只有区块键，没有内容）
  let lastInView = '';
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;
  const reportInView = () => {
    scrollTimer = undefined;
    if (document.visibilityState !== 'visible') return;
    const secs = currentSite.findSections().filter((x) => isVisible(x.el));
    // 视口上方 1/3 处所在的区块
    const probeY = window.innerHeight / 3;
    let pick = secs[0];
    for (const x of secs) {
      const r = x.el.getBoundingClientRect();
      if (r.top <= probeY) pick = x;
      if (r.top <= probeY && r.bottom > probeY) { pick = x; break; }
    }
    if (!pick || pick.key === lastInView) return;
    lastInView = pick.key;
    const ev: PageEvent = { type: 'rc/event', version: 1, kind: 'section-in-view', key: pick.key };
    chrome.runtime.sendMessage(ev).catch(() => undefined);
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!scrollTimer) scrollTimer = setTimeout(reportInView, 250);
    },
    { capture: true, passive: true },
  );

  // 用户点页面上的“保存”时：读出这份表单当前显示的内容，交给侧边栏询问是否存回档案。
  // 只读取，不阻止、不改变网站的保存流程。
  document.addEventListener(
    'click',
    (e) => {
      try {
        if (!e.isTrusted || currentSite.id === 'generic') return;
        const t = e.target instanceof Element ? e.target.closest('button, [role="button"], a') : null;
        if (!t || !(currentSite.isSaveButton ? currentSite.isSaveButton(t) : /^(保存|确定|完成)$/.test(norm(text(t))))) return;
        const section = currentSite.sectionOf(t);
        if (!section) return;
        const forms = currentSite.openForms(section);
        const form = forms.find((f) => f.contains(t)) ?? t.closest('form');
        if (!form) return;
        const formIndex = Math.max(0, forms.indexOf(form));
        const fields = describeFormWithValues(currentSite, section, form, formIndex, snapshot);
        const values = fields.map((f) => ({ key: f.key, label: f.label, id: f.id, kind: f.kind, formIndex, text: f.text, section: f.section, sectionKey: f.sectionKey, placeholder: f.placeholder, options: f.options, disabled: f.disabled }));
        const ev: PageEvent = { type: 'rc/event', version: 1, kind: 'form-saving', sectionKey: section.key, formIndex, values };
        chrome.runtime.sendMessage(ev).catch(() => undefined);
      } catch {
        /* 读取失败不影响网站自身的保存 */
      }
    },
    true,
  );

  async function handle(req: Request): Promise<Response> {
    switch (req.type) {
      case 'rc/ping':
        return { ok: true, type: 'rc/ping', version: MSG_VERSION, documentId };
      case 'rc/scan': {
        setCustomHints(sanitizeHints(req.hints));
        currentSite = siteDomFor(req.adapterId);
        const fields = scan(currentSite, { sectionKey: req.sectionKey });
        const generic = currentSite.id === 'generic';
        return {
          ok: true,
          type: 'rc/scan',
          fields,
          sections: sectionsInfo(currentSite),
          url: location.href,
          frames: frameStats(),
          pageSections: generic ? resumeSectionTitles() : undefined,
          platform: generic ? platformInfo() : undefined,
          inlineGroups: generic ? hasInlineGroups() : undefined,
        };
      }
      case 'rc/attach': {
        const reg = registry.get(req.key);
        const input = reg?.el as HTMLInputElement | undefined;
        const slot = input && fileSlot(input, labelOf(input, input));
        if (!input || !slot || reg?.kind !== 'upload' || reg.label !== labelOf(input, input) ||
            !(slot === 'resume' ? req.mime === 'application/pdf' : /^image\/(png|jpeg)$/.test(req.mime))) {
          return { ok: false, error: '文件框已变化，请重新扫描' };
        }
        const accept = input.accept.toLowerCase().split(',').map((s) => s.trim());
        if (input.accept && !accept.some((a) => a === req.mime || (a === 'image/*' && slot === 'portrait') || (a.startsWith('.') && req.name.toLowerCase().endsWith(a)))) {
          return { ok: false, error: '网站不接受这个文件格式' };
        }
        const transfer = new DataTransfer();
        const bytes = Uint8Array.from(atob(req.data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], req.name, { type: req.mime }));
        const release = protectForms();
        try {
          input.files = transfer.files;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        } finally { release(); }
        return { ok: true, type: req.type };
      }
      case 'rc/read-fields': {
        const values: Record<string, string> = {};
        for (const key of req.keys) {
          const el = relocate(currentSite, key);
          const field = registry.get(key);
          if (req.presence) {
            if (!el || !field) continue;
            const file = el.matches('input[type=file]') ? el as HTMLInputElement : undefined;
            const now = file ? file.files?.length : snapshot(el, field.kind).trim();
            values[key] = now && now !== 'false' ? '1' : '';
          } else if (el && field && !el.matches('input[type=password],input[type=hidden],input[type=file]')) values[key] = snapshot(el, field.kind);
        }
        return { ok: true, type: req.type, values };
      }
      case 'rc/probe':
        return { ok: true, type: 'rc/probe', probes: await probe(req.keys) };
      case 'rc/exec': {
        const results = await execute(req.runId, req.items, (done, total, label) => {
          const ev: PageEvent = { type: 'rc/event', version: 1, kind: 'progress', runId: req.runId, done, total, label };
          chrome.runtime.sendMessage(ev).catch(() => undefined);
        }, currentSite);
        return { ok: true, type: 'rc/exec', results };
      }
      case 'rc/undo':
        return { ok: true, type: 'rc/undo', results: await undo(req.runId) };
      case 'rc/saved-records': {
        const site = siteDomFor(req.adapterId);
        const s = site.findSections().find((x) => x.key === req.sectionKey);
        return { ok: true, type: 'rc/saved-records', texts: s ? site.readSavedRecords(s) : [] };
      }
      case 'rc/open-form': {
        const site = siteDomFor(req.adapterId);
        const s = site.findSections().find((x) => x.key === req.sectionKey);
        if (!s) return { ok: true, type: 'rc/open-form', status: 'no-button' };
        const r = await site.openForm(s);
        return { ok: true, type: 'rc/open-form', status: r.status };
      }
      case 'rc/scroll-to': {
        const site = siteDomFor(req.adapterId);
        const s = site.findSections().find((x) => x.key === req.sectionKey);
        s?.el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        lastInView = req.sectionKey;
        return { ok: true, type: 'rc/scroll-to' };
      }
      case 'rc/locate': {
        let el: Element | null | undefined = relocate(currentSite, req.fieldKey);
        if (!el?.isConnected) return { ok: true, type: 'rc/locate', found: false };
        // 隐藏的输入框（单选、被组件盖住的 input）：往上找第一个看得见的外框
        for (let i = 0; el && i < 6; i++) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) break;
          el = el.parentElement;
        }
        if (!el) return { ok: true, type: 'rc/locate', found: false };
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        flash(el);
        if (req.focus && el.matches('input:not([type]), input[type=text], input[type=email], input[type=tel], input[type=number], textarea') && !(el as HTMLInputElement).readOnly) (el as HTMLElement).focus({ preventScroll: true });
        return { ok: true, type: 'rc/locate', found: true };
      }
      case 'rc/diagnose': {
        const site = siteDomFor(req.adapterId);
        const report = await diagnose(site, req.adapterId, typeof __VERSION__ === 'string' ? __VERSION__ : 'dev');
        return { ok: true, type: 'rc/diagnose', report };
      }
    }
  }

  let active = false;
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // 只接受本扩展自身发来的消息
    if (sender.id !== chrome.runtime.id) return false;
    if (!isRequest(msg)) return false;
    const exclusive = !['rc/ping', 'rc/scroll-to', 'rc/locate', 'rc/saved-records'].includes(msg.type);
    if (exclusive && active) {
      sendResponse({ ok: false, error: '上一项操作尚未完成，请稍后再试' });
      return false;
    }
    if (exclusive) active = true;
    handle(msg)
      .finally(() => { if (exclusive) active = false; })
      .then(sendResponse)
      .catch((e: unknown) => sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) } satisfies Response));
    return true;
  });
}
