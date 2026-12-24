// 档案、覆盖授权、点击防护及识别回归。
import { expect, it } from 'vitest';
import { buildPlan } from '../../src/core/plan/plan';
import { parseAiResult } from '../../src/core/resume/ai';
import { parseResumeText } from '../../src/core/resume/parse';
import { migrateToCurrent } from '../../src/core/profile/migrate';
import { unpackBackup } from '../../src/pages/shared/backup';
import { encryptBackup, decryptBackup } from '../../src/pages/shared/backup-crypto';
import { assertSafeTarget } from '../../src/content/dom';
import { fd, sampleProfile } from './helpers';
import { genericRules } from '../../src/adapters/generic/rules';

it.each(['保 存', '提交申请', '投 递', '添 加', '新 增', '确 定'])('表单按钮 %s 无需 primary 类也会被拦住', (textContent) => {
  const button = { tagName: 'BUTTON', nodeType: 1, type: 'button', textContent, closest: () => button, matches: () => false,
    getAttribute: () => null, ownerDocument: {} } as unknown as Element;
  expect(() => assertSafeTarget(button, { allowAddEdit: true })).toThrow();
});

it('旧版开关不能授权覆盖，错误的自定义对应不能把名字填进证件号', () => {
  const profile = sampleProfile();
  expect(unpackBackup({ ...profile, 'x-backup': { settings: { allowOverwrite: true } } }).extras.settings).not.toHaveProperty('allowOverwrite');
  const adapter = { ...genericRules, fields: [{ section: 'b', label: '身份证号', path: 'basic.name' }] };
  const [it] = buildPlan([fd({ sectionKey: 'b', label: '身份证号' })], { profile, adapter });
  expect(it).toMatchObject({ level: 'skip', skipReason: 'manual' });
  expect(it.value).toBeUndefined();
});

it('损坏的旧档案不能悄悄清空教育经历', () => {
  expect(() => migrateToCurrent({ education: { schoolName: '示例大学' } })).toThrow('教育经历');
});

it('口令备份可往返，错误口令与损坏密文均不返回内容', async () => {
  const profile = sampleProfile();
  const enc = await encryptBackup(profile, '本机练习');
  expect(JSON.stringify(enc)).not.toContain(profile.basic.name);
  expect(await decryptBackup(enc, '本机练习')).toEqual(profile);
  await expect(decryptBackup(enc, '错误')).rejects.toThrow('口令');
  await expect(decryptBackup({ ...enc, data: enc.data.slice(4) }, '本机练习')).rejects.toThrow('损坏');
});

it('经历有原文依据也不采纳模型扩写的描述', () => {
  const source = '校园活动 项目职责：整理数据。';
  const record = { name: '校园活动', duty: '整理数据。', achievement: '提升了 50% 的效率' };
  const result = parseAiResult(JSON.stringify({ profile: { projects: [record] }, sources: { 'projects.0': source } }), source);
  expect(result.records[0].record).toEqual({ name: '校园活动', duty: '整理数据。' });
});

it('中英文混排的年在前月份', () => {
  const result = parseResumeText('教育背景 EDUCATION\n2021 Sep – 2025 Jun  示例财经大学  会计学  本科');
  expect(result.records[0].record).toMatchObject({ start: '2021-09', end: '2025-06' });
});
