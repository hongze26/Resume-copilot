// 导出时可选口令，打开加密备份时必须提供口令。
import { h } from '../shared/ui';

export function backupPassword(opening: boolean): Promise<string | undefined> {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'dialog' });
    const form = h('form', {});
    const password = h('input', { type: 'password', required: opening, autocomplete: opening ? 'current-password' : 'new-password', 'aria-label': '备份口令' });
    const repeat = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': '再次输入口令' });
    const done = (value?: string) => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    form.append(
      h('h3', {}, opening ? '打开加密备份' : '导出备份'),
      h('p', {}, opening ? '输入导出时设置的口令。解密后可预览变更。' : '包含档案、定制适配器、设置和已记住的选项。留空导出明文 JSON。设置口令后文件会加密，忘记口令无法找回。'),
      h('label', { class: 'ai-field' }, opening ? '备份口令' : '备份口令（可选）', password),
      ...opening ? [] : [h('label', { class: 'ai-field' }, '再次输入口令', repeat)],
      h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => done() }, '取消'),
        h('button', { class: 'btn btn-primary', type: 'submit' }, opening ? '解密' : '导出备份')),
    );
    form.oninput = () => repeat.setCustomValidity('');
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!opening && password.value !== repeat.value) {
        repeat.setCustomValidity('两次口令不一致');
        repeat.reportValidity();
        return;
      }
      done(password.value);
    };
    dialog.oncancel = () => done();
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
  });
}
