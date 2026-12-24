// 在网站解析简历前单独选择文件。只在明确确认后将该文件发给页面。
import { attachment, fileLabel } from '../shared/attachments';
import { confirmDialog, h, toast } from '../shared/ui';
import { state, resetPageState, working } from './state';
import { send } from './bridge';
import { render } from './render';

export function uploadChoices() {
  const box = h('div', { class: 'uploads' });
  for (const f of state.fields) {
    const slot = f.fileSlot;
    if (!slot || f.disabled) continue;
    void attachment(slot).then((file) => {
      if (!file || !box.isConnected) return;
      const check = h('input', { type: 'checkbox', disabled: working() });
      const button = h('button', { class: 'btn btn-small', disabled: true }, '填入文件框');
      check.onchange = () => { button.disabled = !check.checked; };
      button.onclick = async () => {
        if (working() || !check.checked) return;
        const revision = state.pageRevision;
        state.busy = true;
        render();
        try {
          if (!await confirmDialog('确认交给网站？', `${new URL(state.url).host} 可能立即上传 ${fileLabel(file)}。请核对文件用途，不能上传身份证等证件扫描件。`, '确认填入')) return;
          const bytes = new Uint8Array(await file.arrayBuffer());
          let raw = '';
          for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
          if (revision !== state.pageRevision) return;
          await send({ type: 'rc/attach', version: 1, key: f.key, name: file.name, mime: file.type, data: btoa(raw) });
          resetPageState('已交给网页，请核对上传结果。等解析完成后再扫描填写。');
        } catch (e) {
          toast(e instanceof Error ? e.message : '文件没有填入', 'error');
        } finally {
          state.busy = false;
          render();
        }
      };
      box.append(h('div', { class: 'banner banner-warn' },
        h('label', {}, check, ` ${f.label} · ${fileLabel(file)} `), button,
        h('div', { class: 'small' }, '网站可能自动解析并覆盖已填内容，请先上传，再扫描。')));
    }).catch(() => toast('附件无法读取，请手动上传', 'warn'));
  }
  return box;
}
