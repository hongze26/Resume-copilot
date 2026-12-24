// 备份文件的打包与拆包（纯函数）。
// 备份文件 = 档案本身（顶层结构不变，旧版本和其他工具仍能读）+ 一个附加键 BACKUP_EXTRA_KEY，
// 附加内容包括定制适配器、侧边栏设置和已记住的学校或专业选项。
import { sanitizeCustomDefs, type CustomAdapterDef } from '../../adapters/custom';
import type { Profile } from '../../core/profile/types';
import { DEFAULT_SETTINGS, SCHOOL_OPTION_PREFIX, type Settings } from './storage';

export const BACKUP_EXTRA_KEY = 'x-backup';

export interface BackupExtras {
  customAdapters: CustomAdapterDef[];
  settings: Partial<Settings>;
  schoolOptions: Record<string, string>;
}

function schoolOptionsFrom(input: unknown): Record<string, string> {
  const options: Record<string, string> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return options;
  for (const [key, label] of Object.entries(input)) {
    if (key.startsWith(SCHOOL_OPTION_PREFIX) && typeof label === 'string' && label) options[key] = label;
  }
  return options;
}

export function packBackup(profile: Profile, customAdapters: CustomAdapterDef[], settings: Settings, storage: Record<string, unknown>): Record<string, unknown> {
  return { ...profile, [BACKUP_EXTRA_KEY]: { formatVersion: 1, customAdapters, settings, schoolOptions: schoolOptionsFrom(storage) } };
}

/** 把导入的文件拆成“档案部分”（交给迁移与校验）和附加内容（校验后才使用）。 */
export function unpackBackup(obj: unknown): { profile: unknown; extras: BackupExtras } {
  const none: BackupExtras = { customAdapters: [], settings: {}, schoolOptions: {} };
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || !(BACKUP_EXTRA_KEY in obj)) return { profile: obj, extras: none };
  const { [BACKUP_EXTRA_KEY]: extra, ...profile } = obj as Record<string, unknown>;
  if (!extra || typeof extra !== 'object') return { profile, extras: none };
  const e = extra as Record<string, unknown>;
  const settings: Partial<Settings> = {};
  if (e.settings && typeof e.settings === 'object') {
    for (const k of Object.keys(DEFAULT_SETTINGS) as Array<keyof Settings>) {
      const v = (e.settings as Record<string, unknown>)[k];
      if (typeof v === 'boolean') settings[k] = v;
    }
  }
  return { profile, extras: { customAdapters: sanitizeCustomDefs(e.customAdapters), settings, schoolOptions: schoolOptionsFrom(e.schoolOptions) } };
}
