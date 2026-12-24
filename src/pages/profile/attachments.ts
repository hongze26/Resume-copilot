// 常用附件仅保存在当前浏览器，每种一份。
import { attachment, fileLabel } from '../shared/attachments';
import { h, toast } from '../shared/ui';

export async function renderAttachments() {
  const box = document.getElementById('attachments')!;
  box.replaceChildren(h('summary', {}, '常用附件 · 仅存本机'),
    h('p', { class: 'small' }, '只放简历和本人证件照，每份不超过 5 MB。请勿放入证件扫描件。附件不随备份导出。'));
  for (const key of ['resume', 'portrait'] as const) {
    const file = await attachment(key);
    const title = key === 'resume' ? '简历 PDF' : '证件照 JPG / PNG';
    const accept = key === 'resume' ? 'application/pdf' : 'image/jpeg,image/png';
    const input = h('input', { type: 'file', accept, 'aria-label': title });
    const change = async (next: File | null) => {
      if (next && (!accept.split(',').includes(next.type) || !next.size || next.size > 5 * 1024 * 1024 ||
          /身份证|护照|户口|扫描件|通行证/.test(next.name))) {
        input.value = '';
        return toast('请检查文件用途、格式和大小，不能保存证件扫描件', 'warn');
      }
      await attachment(key, next);
      await renderAttachments();
    };
    input.onchange = () => {
      const selected = input.files?.[0];
      if (selected) void change(selected).catch(() => toast('文件保存失败，请检查本机存储空间', 'error'));
    };
    box.append(h('div', { class: 'ai-field' }, h('label', {}, title, input),
      file ? h('div', {}, fileLabel(file), ' ', h('button', { type: 'button', class: 'btn btn-small', onclick: () => void change(null) }, '移除附件')) : null));
  }
}
