// 给正在填写的字段画框，填完一项立即移除；“定位”时短暂闪一下。不留常驻的框。
export function markActive(el: Element, color = '#2563eb'): () => void {
  const host = document.createElement('div');
  host.setAttribute('data-rc-overlay', '');
  host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none;';
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;border:2px solid ${color};border-radius:6px;box-sizing:border-box;`;
  host.attachShadow({ mode: 'closed' }).appendChild(box);
  document.documentElement.appendChild(host);

  const position = () => {
    const r = el.getBoundingClientRect();
    let left = r.left + window.scrollX;
    let top = r.top + window.scrollY;
    // 同源内嵌框架中的元素：坐标加上框架自身的位置。
    let frameWindow: Window | null = el.ownerDocument.defaultView;
    while (frameWindow && frameWindow !== window && frameWindow.frameElement) {
      const frame = frameWindow.frameElement.getBoundingClientRect();
      left += frame.left;
      top += frame.top;
      frameWindow = frameWindow.parent;
    }
    box.style.left = `${left - 3}px`;
    box.style.top = `${top - 3}px`;
    box.style.width = `${r.width + 6}px`;
    box.style.height = `${r.height + 6}px`;
    box.hidden = r.width === 0 && r.height === 0;
  };
  position();
  window.addEventListener('scroll', position, true);
  window.addEventListener('resize', position);
  return () => {
    window.removeEventListener('scroll', position, true);
    window.removeEventListener('resize', position);
    host.remove();
  };
}

let clearFlash: (() => void) | undefined;
let flashTimer: ReturnType<typeof setTimeout> | undefined;

/** “定位”：橙色框闪 2 秒后自动消失；再定位别的字段时先去掉上一个。 */
export function flash(el: Element, ms = 2000): void {
  clearFlash?.();
  if (flashTimer) clearTimeout(flashTimer);
  const clear = markActive(el, '#ea580c');
  clearFlash = clear;
  flashTimer = setTimeout(() => {
    clear();
    if (clearFlash === clear) clearFlash = undefined;
  }, ms);
}
