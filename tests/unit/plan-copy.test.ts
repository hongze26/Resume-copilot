// 预览分组与“复制档案值”：需要本人在网页上处理的栏目，侧边栏给出档案里的值，方便复制。
import { describe, expect, it } from 'vitest';
import { buildPlan, groupForReview } from '../../src/core/plan/plan';
import type { PlanItem } from '../../src/core/plan/types';
import { fd, sampleProfile } from './helpers';

describe('需要本人处理的栏目给出档案里的值', () => {
  const p = sampleProfile();
  const plan = buildPlan(
    [
      fd({ label: '姓名', section: '个人信息' }),
      fd({ label: '出生日期', section: '个人信息', kind: 'date', manualNote: '日历式的日期，请自己选' }),
      fd({ label: '籍贯', section: '个人信息', kind: 'custom-popup' }),
      fd({ label: '证件号码', section: '个人信息' }),
      fd({ label: '政治面貌', section: '个人信息', kind: 'native-select', options: ['中共党员', '群众'] }),
      fd({ label: '兴趣爱好说明', section: '个人信息' }),
    ],
    { profile: p, collection: 'single' },
  );
  const item = (l: string) => plan.find((x) => x.label === l)!;

  it('扫描时认定要本人完成的日历：仍按字段名找到档案值', () => {
    expect(item('出生日期').level).toBe('skip');
    expect(item('出生日期').skipReason).toBe('manual');
    expect(item('出生日期').copyText).toBe('2003-05');
  });

  it('地区面板：省市连起来', () => {
    expect(item('籍贯').skipReason).toBe('manual');
    expect(item('籍贯').copyText).toBe('湖南省长沙市');
  });

  it('证件号码：可以复制完整号码，侧边栏只显示打码后的', () => {
    expect(item('证件号码').skipReason).toBe('manual');
    expect(item('证件号码').copyText).toBe(p.basic.idNumber);
    expect(item('证件号码').copyLabel).toBeDefined();
    expect(item('证件号码').copyLabel).not.toContain(p.basic.idNumber!.slice(3, -2));
  });

  it('选项里没有档案值：给出档案里的写法', () => {
    expect(item('政治面貌').level).toBe('skip');
    expect(item('政治面貌').copyText).toBe('共青团员');
  });

  it('认不出的栏目不给值（不猜）', () => {
    expect(['low', 'skip']).toContain(item('兴趣爱好说明').level);
    expect(item('兴趣爱好说明').copyText).toBeUndefined();
  });

  it('确定的栏目也带上档案值（填写失败时可复制）', () => {
    expect(item('姓名').level).toBe('high');
    expect(item('姓名').copyText).toBe('林示例');
  });

  it('亲属、联系人表单里的姓名不给本人的值', () => {
    const fam = buildPlan(
      [fd({ label: '与本人关系', section: '其他信息' }), fd({ label: '姓名', section: '其他信息', kind: 'date', manualNote: '请自己填' })],
      { profile: p, collection: 'single' },
    );
    expect(fam.find((x) => x.label === '姓名')?.copyText).toBeUndefined();
  });
});

describe('预览分组', () => {
  const it0 = (level: PlanItem['level'], skipReason?: PlanItem['skipReason']): PlanItem => ({
    fieldKey: `${level}-${skipReason ?? ''}`,
    label: `${level}-${skipReason ?? ''}`,
    level,
    skipReason,
    reasons: [],
    sensitivity: 'low',
    order: 0,
    kind: 'text',
  });

  it('中 → 请核对；高 → 已确定；低和要本人填的跳过项 → 需要你自己填；锁定、已有内容、重复 → 不用处理', () => {
    const items = [
      it0('high'),
      it0('medium'),
      it0('low', 'unrecognized'),
      it0('skip', 'manual'),
      it0('skip', 'no-option'),
      it0('skip', 'no-profile-value'),
      it0('skip', 'locked'),
      it0('skip', 'has-value'),
      it0('skip', 'duplicate'),
    ];
    const g = groupForReview(items);
    expect(g.review.map((x) => x.level)).toEqual(['medium']);
    expect(g.sure.map((x) => x.level)).toEqual(['high']);
    expect(g.todo.map((x) => x.skipReason)).toEqual(['unrecognized', 'manual', 'no-option', 'no-profile-value']);
    expect(g.quiet.map((x) => x.skipReason)).toEqual(['locked', 'has-value', 'duplicate']);
  });

  it('每组内保持网页上的顺序', () => {
    const a = { ...it0('skip', 'manual'), fieldKey: 'a' };
    const b = { ...it0('low', 'unrecognized'), fieldKey: 'b' };
    expect(groupForReview([a, b]).todo.map((x) => x.fieldKey)).toEqual(['a', 'b']);
  });
});
