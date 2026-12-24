// 仅加密导出文件。盐、初始向量随文件保存，口令只用于本次操作。
const encoder = new TextEncoder();
const iterations = 600_000;
const format = 'resume-copilot/aes-gcm-v1';

function encode(bytes: Uint8Array) {
  let data = '';
  for (let i = 0; i < bytes.length; i += 8192) data += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(data);
}

const decode = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(data: unknown, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await derive(password, salt), encoder.encode(JSON.stringify(data)));
  return { format, iterations, salt: encode(salt), iv: encode(iv), data: encode(new Uint8Array(bytes)) };
}

export function encrypted(data: unknown): data is Awaited<ReturnType<typeof encryptBackup>> {
  return !!data && typeof data === 'object' && 'format' in data && data.format === format;
}

export async function decryptBackup(file: Awaited<ReturnType<typeof encryptBackup>>, password: string): Promise<unknown> {
  if (file.iterations !== iterations) throw new Error('备份参数不受支持或文件已损坏');
  try {
    const key = await derive(password, decode(file.salt));
    const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(file.iv) }, key, decode(file.data));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('口令不正确或备份文件已损坏，当前档案没有变化');
  }
}
