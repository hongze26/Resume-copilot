// 侧边栏状态：当前标签页的扫描结果、计划与记录绑定；适配器选择；通用页面的规则组装。
import { adapterById, adapterFor, ADAPTERS } from '../../adapters/registry';
import { isCustomId, type CustomAdapterDef } from '../../adapters/custom';
import { composeRules } from '../../adapters/dynamic';
import { genericRules } from '../../adapters/generic/rules';
import type { AdapterRules } from '../../adapters/types';
import type { SectionInfoMsg } from '../../core/messages';
import type { ExecResult, FieldDescriptor, FillValue, PlanItem } from '../../core/plan/types';
import type { Profile } from '../../core/profile/types';
import type { Settings } from '../shared/storage';

const params = new URLSearchParams(location.search);
/** 测试与独立窗口：?tabId= 固定绑定一个标签页 */
export const fixedTabId = params.get('tabId') ? Number(params.get('tabId')) : undefined;

export interface Choice {
  checked: boolean;
  value?: FillValue;
}

export interface FormPlan {
  id: string; // sectionKey:formIndex
  sectionKey: string;
  formIndex: number;
  record?: Record<string, unknown> & { id: string };
  items: PlanItem[];
  choices: Map<string, Choice>;
  state: 'preview' | 'running' | 'done';
  results?: ExecResult[];
  additional?: PlanItem[];
  remembered?: Map<string, string>;
  runIds: string[];
  progress?: { done: number; total: number; label: string };
  stopped?: string;
  /** 预览里本人点开过的折叠组（已确定、不用处理、已填写的结果），重绘时保持展开 */
  openGroups?: Set<string>;
}

export function initialState() { return {
  tabId: undefined as number | undefined,
  url: '',
  documentId: '',
  backupDue: false,
  urlBlocked: false,
  adapter: undefined as AdapterRules | undefined,
  /** 内置适配器在本页没找到它认识的简历区块时，改用通用识别 */
  fallbackGeneric: false,
  frames: undefined as { sameOrigin: number; crossOrigin: number } | undefined,
  pageSections: [] as string[],
  /** 通用流程里识别到的招聘平台（Moka 等） */
  platform: undefined as { id: string; name: string; notes: string[]; inlineGroups: boolean } | undefined,
  /** 通用流程里，这一页的多条记录是否排在同一页（平台提示给的，或按结构推断的） */
  inlinePage: false,
  profile: null as Profile | null,
  settings: undefined as Settings | undefined,
  scanned: false,
  busy: false,
  error: '',
  sections: [] as SectionInfoMsg[],
  fields: [] as FieldDescriptor[],
  currentValues: {} as Record<string, string>,
  lastUndo: undefined as FormPlan | undefined,
  plans: new Map<string, FormPlan>(),
  savedTexts: new Map<string, string[]>(),
  activeRecord: new Map<string, string>(), // sectionKey → recordId
  selectedRecord: new Map<string, string>(),
  doneRecords: new Set<string>(),
  diagReport: '' as string,
  pageNote: '',
  /** 底部“下一个待填”：还空几项、正在看哪一项 */
  pending: undefined as { left: number; required: number; key?: string; label?: string; isRequired?: boolean; copyText?: string; copyLabel?: string } | undefined,
  pageRevision: 0,
}; }
/** 当前标签页的状态。切换标签页时整体替换（setState），其他模块通过 import 读到的是最新值。 */
export let state = initialState();
export type PanelState = ReturnType<typeof initialState>;
export function setState(s: PanelState): void {
  state = s;
}
/** 本机保存的定制适配器 */
export let customDefs: CustomAdapterDef[] = [];
export function setCustomDefs(defs: CustomAdapterDef[]): void {
  customDefs = defs;
}
/** 用户在侧边栏顶部手动选择的适配器（按标签页） */
export const adapterOverride = new Map<number, string>();

export function pickAdapter(url: string, tabId: number | undefined): AdapterRules {
  const o = tabId !== undefined ? adapterOverride.get(tabId) : undefined;
  if (o) return adapterById(o, customDefs);
  return adapterFor(url, customDefs);
}

export const isCustom = () => isCustomId(state.adapter?.id);
export const currentDef = () => customDefs.find((d) => d.id === state.adapter?.id);
export const builtinAdapter = () => ADAPTERS.find((a) => a.id === state.adapter?.id);

/**
 * 本页是否走“通用页面”流程：没有内置适配器（通用识别、定制适配器），或内置适配器在本页找不到区块。
 * 通用流程的区块来自页面扫描，规则由 composeRules 按区块临时组装；之后的计划、记录绑定、填写与内置适配器相同。
 */
export const isGenericFlow = () => !builtinAdapter() || state.fallbackGeneric;
/** 发给页面的 DOM 适配 id（content/site/index.ts 的 siteDomFor）。 */
export const domId = () => (isGenericFlow() ? 'generic' : state.adapter!.id);
/** 多条经历排在同一页的网站：第 N 份表单对应档案第 N 条，不靠“当前绑定的记录”。 */
export const inlineGroups = () => isGenericFlow() && (state.inlinePage || !!state.platform?.inlineGroups);

/** 用页面上报的区块更新状态；通用流程同时重新组装规则（区块可能因弹窗、翻页而变化）。 */
export function applySections(list: SectionInfoMsg[]): void {
  if (isGenericFlow()) {
    const base = pickAdapter(state.url, state.tabId);
    const shell = state.fallbackGeneric ? { ...genericRules, id: base.id, name: base.name, version: base.version, verifiedAt: base.verifiedAt } : base;
    state.adapter = composeRules(shell, list, currentDef());
  }
  state.sections = list.map((sec) => {
    const rule = state.adapter!.sections.find((x) => x.key === sec.key);
    return rule ? { ...sec, mode: rule.mode, manualNote: rule.manualNote } : sec;
  });
}

/** 计划分组 id = 区块键:表单序号（区块键本身可能含冒号，如 t:基本信息）。 */
export function splitGroupId(id: string): [string, number] {
  const i = id.lastIndexOf(':');
  return [id.slice(0, i), Number(id.slice(i + 1))];
}
export const tabStates = new Map<number, PanelState>();
export const scrollPositions = new Map<number, number>();
export const working = () => state.busy || [...state.plans.values()].some((p) => p.state === 'running');

export function resetPageState(note: string) {
  state.pageRevision++;
  state.documentId = '';
  state.scanned = false;
  state.fallbackGeneric = false;
  state.frames = undefined;
  state.pageSections = [];
  state.platform = undefined;
  state.inlinePage = false;
  state.lastUndo = undefined;
  state.plans.clear();
  state.sections = [];
  state.savedTexts.clear();
  state.activeRecord.clear();
  state.selectedRecord.clear();
  state.doneRecords.clear();
  state.fields = [];
  state.currentValues = {};
  state.error = '';
  state.diagReport = '';
  state.pending = undefined;
  state.pageNote = note;
}
