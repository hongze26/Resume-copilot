// 进度只在本次浏览器会话有效，离开原文档后不复用字段键。
import { state, applySections, pickAdapter, currentDef, adapterOverride, working, type FormPlan } from './state';
import { send } from './bridge';
import type { Response } from '../../core/messages';

export const sessionKey = (tabId: number) => 'panel:' + tabId;

function pack(fp: FormPlan) {
  const { record, choices, remembered, openGroups, ...rest } = fp;
  return { ...rest, recordId: record?.id, choices: [...choices], remembered: [...remembered ?? []], openGroups: [...openGroups ?? []] };
}

function snapshot() {
  return {
    documentId: state.documentId, url: state.url, updatedAt: state.profile?.meta.updatedAt,
    adapterId: state.adapter?.id, adapterTime: currentDef()?.updatedAt, fallbackGeneric: state.fallbackGeneric,
    sections: state.sections, fields: state.fields, platform: state.platform, frames: state.frames,
    inlinePage: state.inlinePage, pageSections: state.pageSections, currentValues: state.currentValues,
    plans: [...state.plans.values()].map(pack), selectedRecord: [...state.selectedRecord],
    activeRecord: [...state.activeRecord], doneRecords: [...state.doneRecords],
    undo: state.lastUndo && pack(state.lastUndo),
  };
}

export function saveProgress() {
  if (!state.tabId || state.tabId < 0 || working()) return;
  const key = sessionKey(state.tabId);
  if (state.scanned && state.documentId) {
    void chrome.storage.session.set({ [key]: snapshot() }).catch(() => chrome.storage.session.remove(key));
  } else if (state.pageRevision) void chrome.storage.session.remove(key);
}

export async function restoreProgress() {
  const owner = state;
  if (!owner.tabId || owner.tabId < 0 || owner.scanned || !owner.profile) return;
  const key = sessionKey(owner.tabId);
  const saved = (await chrome.storage.session.get(key))[key] as ReturnType<typeof snapshot> | undefined;
  if (!saved || state !== owner || working() || owner.scanned) return;
  const ping = await send<Extract<Response, { type: 'rc/ping' }>>({ type: 'rc/ping', version: 1 }).catch(() => null);
  if (state !== owner || working() || owner.scanned) return;
  if (saved.documentId !== ping?.documentId || saved.url !== state.url || saved.updatedAt !== state.profile?.meta.updatedAt) {
    await chrome.storage.session.remove(key);
    return;
  }
  if (saved.adapterId) adapterOverride.set(owner.tabId, saved.adapterId);
  state.adapter = pickAdapter(state.url, owner.tabId);
  if (saved.adapterId !== state.adapter.id || saved.adapterTime !== currentDef()?.updatedAt) {
    adapterOverride.delete(owner.tabId);
    state.adapter = pickAdapter(state.url, owner.tabId);
    await chrome.storage.session.remove(key);
    return;
  }
  const { plans, activeRecord, selectedRecord, doneRecords, sections, undo, adapterId, adapterTime, updatedAt, ...page } = saved;
  Object.assign(state, page, { scanned: true, activeRecord: new Map(activeRecord), selectedRecord: new Map(selectedRecord), doneRecords: new Set(doneRecords) });
  applySections(sections);
  function unpack(p: ReturnType<typeof pack>): FormPlan {
    const section = state.adapter?.sections.find((s) => s.key === p.sectionKey);
    const col = section?.collection;
    const record = col && col !== 'single' ? state.profile?.[col]?.find((r) => r.id === p.recordId) as FormPlan['record'] : undefined;
    return { ...p, record, choices: new Map(p.choices), remembered: new Map(p.remembered), openGroups: new Set(p.openGroups) };
  }
  for (const plan of plans) state.plans.set(plan.id, unpack(plan));
  if (undo) state.lastUndo = [...state.plans.values()].find((p) => p.runIds.includes(undo.runIds[0])) ?? unpack(undo);
}
