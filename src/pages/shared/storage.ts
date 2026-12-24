// chrome.storage.local 读写（不使用 storage.sync）。
import { validateProfile } from '../../core/profile/validate';
import type { Profile } from '../../core/profile/types';
import { mergeCustomDefs, type CustomAdapterDef } from '../../adapters/custom';
import { attachment } from './attachments';
import type { BackupExtras } from './backup';

const PROFILE_KEY = 'profile';
const SETTINGS_KEY = 'settings';
const CUSTOM_KEY = 'customAdapters';
export const SCHOOL_OPTION_PREFIX = 'schoolOption:';

export interface Settings {
  /** 在网页上点“保存”时询问是否把页面内容存回档案 */
  writebackPrompt: boolean;
  /** 侧边栏跟随网页滚动到对应区块 */
  followPage: boolean;
  /** 下拉的选项里找不到档案里的值时，允许（在逐次确认后）请大模型从选项里挑。默认关 */
  aiEnumPick: boolean;
}

export const DEFAULT_SETTINGS: Settings = { writebackPrompt: true, followPage: true, aiEnumPick: false };

export async function loadProfile(): Promise<Profile | null> {
  const r = await chrome.storage.local.get(PROFILE_KEY);
  return (r[PROFILE_KEY] as Profile | undefined) ?? null;
}

export async function saveFieldMapping(profile: Profile, adapters: CustomAdapterDef[]): Promise<void> {
  if (validateProfile(profile).length) throw new Error('保存前请在档案管理中修正格式问题');
  await chrome.storage.local.set({ [PROFILE_KEY]: profile, [CUSTOM_KEY]: adapters });
}

export async function saveProfile(p: Profile): Promise<void> {
  await chrome.storage.local.set({ [PROFILE_KEY]: p });
}

export async function restoreBackup(profile: Profile, extras: BackupExtras): Promise<void> {
  const values: Record<string, unknown> = { ...extras.schoolOptions, [PROFILE_KEY]: profile };
  if (extras.customAdapters.length) values[CUSTOM_KEY] = mergeCustomDefs(await loadCustomAdapters(), extras.customAdapters);
  if (Object.keys(extras.settings).length) values[SETTINGS_KEY] = { ...(await loadSettings()), ...extras.settings };
  await chrome.storage.local.set(values);
}

export async function loadSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...((r[SETTINGS_KEY] as Partial<Settings> | undefined) ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: s });
}

/** 删除全部本地数据（档案、设置、会话）。 */
export async function clearAll(): Promise<void> {
  await Promise.all([attachment('resume', null), attachment('portrait', null)]);
  await chrome.storage.local.clear();
  await chrome.storage.session?.clear().catch(() => undefined);
}

/** 只更新档案中的一部分（读最新 → 修改 → 写回），避免覆盖档案页同时做的修改。 */
export async function updateProfile(fn: (p: Profile) => Profile): Promise<Profile> {
  const cur = await loadProfile();
  if (!cur) throw new Error('还没有已保存的档案');
  const next = fn(cur);
  await saveProfile(next);
  return next;
}

export function onProfileChanged(cb: (p: Profile | null) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && PROFILE_KEY in changes) cb((changes[PROFILE_KEY].newValue as Profile | undefined) ?? null);
  });
}

// ---------------- 定制适配器 ----------------

export async function loadCustomAdapters(): Promise<CustomAdapterDef[]> {
  const r = await chrome.storage.local.get(CUSTOM_KEY);
  const v = r[CUSTOM_KEY];
  return Array.isArray(v) ? (v as CustomAdapterDef[]) : [];
}

export async function saveCustomAdapters(defs: CustomAdapterDef[]): Promise<void> {
  await chrome.storage.local.set({ [CUSTOM_KEY]: defs });
}

export function onCustomAdaptersChanged(cb: (defs: CustomAdapterDef[]) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && CUSTOM_KEY in changes) {
      const v = changes[CUSTOM_KEY].newValue;
      cb(Array.isArray(v) ? (v as CustomAdapterDef[]) : []);
    }
  });
}
