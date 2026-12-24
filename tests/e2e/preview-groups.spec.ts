// 预览分组（“高”收起、要核对和要自己填的展开）、没填上的项给“复制”“定位”、注意事项折叠。
import { FIXTURE, expect, openWithPanel, sampleProfile, setProfile, test } from './fixtures';
import type { Page } from '@playwright/test';

const MOKA = `${FIXTURE}/moka-like/`;

const card = (panel: Page, section: string) => panel.locator(`.section-card:has(h2:text-is("${section}"))`);
const row = (panel: Page, section: string, label: string) =>
  card(panel, section).locator('.row').filter({ has: panel.locator('.row-label', { hasText: new RegExp(`^${label}$`) }) }).first();

async function scan(panel: Page) {
  await panel.click('#scan');
  await expect(panel.getByTestId('generic-result')).toBeVisible({ timeout: 60_000 });
}

/** 侧边栏里替换剪贴板写入，记下复制的内容（无头浏览器里没有真实剪贴板权限）。 */
async function stubClipboard(panel: Page) {
  await panel.evaluate(() => {
    const w = window as unknown as { __copied: string[] };
    w.__copied = [];
    navigator.clipboard.writeText = async (t: string) => {
      w.__copied.push(t);
    };
  });
}
const copied = (panel: Page) => panel.evaluate(() => (window as unknown as { __copied: string[] }).__copied);

test('预览分组：已确定的收起成一行，要核对、要自己填的展开；注意事项只显示第一条', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { panel } = await openWithPanel(context, extensionId, MOKA);
  await scan(panel);

  // 平台注意事项：第一条直接显示，其余收起
  const note = panel.getByTestId('platform-note');
  await expect(note.locator('.notes li').first()).toBeVisible();
  const more = note.locator('details.notes-more');
  await expect(more.locator(':scope > summary')).toHaveText('还有 1 条注意事项');
  await expect(more).toHaveJSProperty('open', false);

  const basic = card(panel, '个人信息');
  const sure = basic.locator('details[data-group="sure"]');
  await expect(sure.locator(':scope > summary')).toContainText(/已确定 \d+ 项，默认勾选/);
  await expect(sure).toHaveJSProperty('open', false);
  await expect(row(panel, '个人信息', '姓名')).toBeHidden();
  // 要自己填的一组直接显示，并给出档案值
  const todo = basic.locator('[data-group="todo"]');
  await expect(todo).toBeVisible();
  await expect(todo.locator('.group-head')).toContainText('需要你在网页上处理');
  await expect(row(panel, '个人信息', '出生日期 \\(年龄\\)')).toBeVisible();

  // 点开已确定的一组，取消一项：重绘后仍展开，标题提示已取消勾选
  await sure.locator(':scope > summary').click();
  await expect(row(panel, '个人信息', '姓名')).toBeVisible();
  await row(panel, '个人信息', '姓名').getByRole('checkbox').uncheck();
  const sureAgain = card(panel, '个人信息').locator('details[data-group="sure"]');
  await expect(sureAgain).toHaveJSProperty('open', true);
  await expect(sureAgain.locator(':scope > summary')).toContainText('其中 1 项已取消勾选');
  await expect(row(panel, '个人信息', '姓名').getByRole('checkbox')).not.toBeChecked();
});

test('要自己填的项：显示档案值（证件号打码），点“复制”拿到完整的值', async ({ context, extensionId }) => {
  const profile = sampleProfile() as { basic: { birthDate: string; idNumber: string } };
  await setProfile(context, extensionId, profile);
  const { panel } = await openWithPanel(context, extensionId, MOKA);
  await scan(panel);
  await stubClipboard(panel);

  const birth = row(panel, '个人信息', '出生日期 \\(年龄\\)');
  await expect(birth.locator('.copy-value')).toHaveText(`档案：${profile.basic.birthDate}`);
  await birth.getByRole('button', { name: '复制“出生日期 (年龄)”的档案值' }).click();
  await expect(panel.locator('.toast', { hasText: '已复制“出生日期 (年龄)”' })).toBeVisible();

  const hometown = row(panel, '个人信息', '籍贯');
  await expect(hometown.locator('.copy-value')).toHaveText('档案：湖南省长沙市');

  const id = row(panel, '个人信息', '证件号码');
  await expect(id.locator('.copy-value')).toContainText('档案：');
  await expect(id.locator('.copy-value')).not.toContainText(profile.basic.idNumber);
  await id.getByRole('button', { name: '复制“证件号码”的档案值' }).click();

  await expect.poll(() => copied(panel)).toEqual([profile.basic.birthDate, profile.basic.idNumber]);
  // 确定能填的项不给复制按钮；亲属区块整块不填，也不给本人的值
  await expect(row(panel, '个人信息', '姓名').locator('.field-tools')).toHaveCount(0);
  await expect(card(panel, '直系亲属信息').locator('.copy-value')).toHaveCount(0);
});

test('“定位”：网页滚到这一栏并闪一下框，两秒后框消失；网页没有被写入', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, MOKA);
  await scan(panel);
  // “其他”区块在网页最下面；先回到顶部
  await page.evaluate(() => window.scrollTo(0, 0));
  const target = page.locator('[class*="apply-block-"]', { hasText: '是否有亲属在本集团内工作' }).locator('[class*="apply-field-"]', { hasText: /^姓名/ }).locator('input');
  await expect(target).not.toBeInViewport();
  await page.bringToFront();
  await row(panel, '其他', '姓名').getByRole('button', { name: '在网页上定位“姓名”' }).click();
  await expect(target).toBeInViewport({ timeout: 5_000 });
  await expect(page.locator('[data-rc-overlay]')).toHaveCount(1);
  await expect(page.locator('[data-rc-overlay]')).toHaveCount(0, { timeout: 5_000 });
  const fx = await page.evaluate(() => (window as unknown as { __fixture: { values: Record<string, unknown> } }).__fixture.values);
  expect(Object.values(fx).filter((v) => v !== '' && v !== false)).toEqual([]);
});

test('填写后：没填上的放前面并给“定位”，填上的收起成一行', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, MOKA);
  await scan(panel);
  const edu = card(panel, '教育背景');
  await page.bringToFront();
  await edu.getByRole('button', { name: /填写选中的 [1-9]\d* 项/ }).click();
  await expect(edu.locator('.results')).toBeVisible({ timeout: 90_000 });
  const ok = edu.locator('details.fold-ok-results');
  await expect(ok.locator(':scope > summary')).toContainText(/已填写的 \d+ 项/);
  await expect(ok).toHaveJSProperty('open', false);
  await expect(ok.locator('.result-ok').first()).toBeHidden();
  // 学校有两个相近的选项，没替你选：放在前面，给出档案值、复制和定位
  const school = edu.locator('.result').filter({ hasText: '学校名称' });
  await expect(school).toBeVisible();
  await expect(school.locator('.copy-value')).toContainText('示例财经大学');
  await expect(school.getByRole('button', { name: '在网页上定位“学校名称”' })).toBeVisible();
  await ok.locator(':scope > summary').click();
  await expect(ok.locator('.result-ok').first()).toBeVisible();
});
