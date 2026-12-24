import type { FillValue, PlanItem } from '../../core/plan/types';
import { SCHOOL_OPTION_PREFIX } from '../shared/storage';
import type { FormPlan } from './state';

export function schoolOption(url: string, item: PlanItem) {
  if (item.kind !== 'remote-select' || !item.path || !/^education\[[^\]]+\]\.(school|major)$/.test(item.path)) return;
  const value = item.value ?? item.candidates?.[0]?.value;
  if (value?.t !== 'remote-option') return;
  const query = value.query;
  const field = item.path.slice(item.path.lastIndexOf('.') + 1);
  const key = SCHOOL_OPTION_PREFIX + JSON.stringify([new URL(url).origin, field, item.label, query]);
  return { key, query };
}

export async function restoreOptions(url: string, plans: FormPlan[]): Promise<void> {
  const entries = plans.flatMap((plan) => plan.items.flatMap((item) => {
    const option = schoolOption(url, item);
    return option && (item.level === 'high' || item.level === 'medium') ? [{ plan, item, ...option }] : [];
  }));
  if (!entries.length) return;
  const saved = await chrome.storage.local.get(entries.map((e) => e.key));
  for (const { plan, item, query, key } of entries) {
    const label = saved[key];
    if (typeof label !== 'string' || !label) continue;
    const value: FillValue = { t: 'remote-option', query, accept: [label] };
    item.level = 'medium';
    item.candidates = [{ value, display: label }];
    item.reasons.push('上次在这个网站为同一档案值确认过此选项');
    plan.choices.set(item.fieldKey, { checked: !item.conflict, value });
    (plan.remembered ??= new Map()).set(item.fieldKey, key);
  }
}
