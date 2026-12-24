// 扩展源下的本机文件，不进入资料 JSON 和浏览器会话快照。
export type Attachment = 'resume' | 'portrait';

export function attachment(key: Attachment, value?: File | null): Promise<File | undefined> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('attachments', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('files', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('files');
      const operation = value === undefined ? store.get(key) : value ? store.put(value, key) : store.delete(key);
      tx.oncomplete = () => resolve(value === undefined ? operation.result as File | undefined : value ?? undefined);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}

export function fileLabel(file: File) {
  return `${file.name}（${Math.ceil(file.size / 1024)} KB）`;
}
