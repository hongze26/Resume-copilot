// 省步骤：扫描并填写、一次补齐多份表单、下一个待填、批量记住、被网站改掉后的核验。
import type { Page } from '@playwright/test';
import { expect, FIXTURE, fixtureState, openWithPanel, sampleProfile, setProfile, test } from './fixtures';

const PAGE = `${FIXTURE}/native/onestep.html`;
const idle = (panel: Page) => expect(panel.locator('#scan')).toBeEnabled({ timeout: 60_000 });
const card = (panel: Page, title: string) => panel.locator(`.section-card:has(h2:text-is("${title}"))`);
const profileOf = (panel: Page) => panel.evaluate(async () => (await chrome.storage.local.get('profile')).profile as { custom: Array<{ label: string; value: string }>; meta: { reviewedAt: string | null } });

async function quick(panel: Page): Promise<void> {
  await panel.click('#quick-fill');
  await expect(panel.locator('.results').first()).toBeVisible({ timeout: 60_000 });
  await idle(panel);
}

test('扫描并填写：一次点击填完整页，接近值单列出来核对，不保存不提交', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, PAGE);
  await quick(panel);
  await expect(page.locator('#name')).toHaveValue('林示例');
  await expect(page.locator('#mail')).toHaveValue('sample.applicant@example.com');
  await expect(page.locator('#city')).toHaveValue('北京');
  await expect(page.locator('#pay')).toHaveValue('8k-12k');
  await expect(page.locator('#w00')).toHaveValue(/示例会计师事务所/);
  await expect(page.locator('#org')).toHaveValue(/示例财经大学会计学院/);
  await expect(page.locator('#post')).toHaveValue('学习委员');
  const check = card(panel, '基本信息').locator('.check-list');
  await expect(check).toContainText('意向工作地点：北京');
  await expect(check).toContainText('期望月薪：8k-12k');
  await expect(check.getByRole('button', { name: '在网页上定位“期望月薪”' })).toBeVisible();
  expect(await fixtureState(page)).toMatchObject({ saveClicks: 0, submitEvents: 0 });
});

test('档案没核对过：不能一键填写，仍可扫描看预览', async ({ context, extensionId }) => {
  const p = sampleProfile() as { meta: { reviewedAt: string | null } };
  p.meta.reviewedAt = null;
  await setProfile(context, extensionId, p);
  const { page, panel } = await openWithPanel(context, extensionId, PAGE);
  await expect(panel.locator('#quick-fill')).toBeDisabled();
  await panel.click('#scan');
  await idle(panel);
  await expect(panel.getByTestId('inline-add-fill')).toHaveCount(0);
  await expect(panel.getByTestId('open-fill')).toHaveCount(0);
  await expect(page.locator('#name')).toHaveValue('');
});

test('经历表单里已写着另一家单位：一键填写不碰这一份，避免两段经历混在一起', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, `${PAGE}?other=1`);
  await quick(panel);
  await expect(page.locator('#name')).toHaveValue('林示例');
  await expect(page.locator('#w00')).toHaveValue('另一家单位');
  await expect(page.locator('#w01')).toHaveValue('');
  await expect(page.locator('#w02')).toHaveValue('');
  await expect(panel.locator('.toast', { hasText: '已有和档案不同的内容' })).toBeVisible();
});

function threeJobs(): unknown {
  const p = sampleProfile() as { work: Array<Record<string, unknown>> };
  p.work.push({ ...p.work[0], id: 'work-3', company: '第三示例公司', title: '第三岗位', start: '2023-01', end: '2023-03' });
  return p;
}

test('补齐并填写：缺几份点几次标题栏“添加”，只扫描一次；不点表单末尾的“添 加”', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, threeJobs());
  const { page, panel } = await openWithPanel(context, extensionId, PAGE);
  await panel.click('#scan');
  await idle(panel);
  await panel.getByTestId('inline-add-fill').click();
  await expect(page.locator('#work .form-item')).toHaveCount(3);
  await expect(page.locator('#w20')).not.toHaveValue('', { timeout: 60_000 });
  await idle(panel);
  const companies = await page.locator('#w00, #w10, #w20').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  expect(new Set(companies).size).toBe(3);
  await expect(page.locator('#name')).toHaveValue(''); // 只填这个区块
  expect(await fixtureState(page)).toMatchObject({ saveClicks: 0, submitEvents: 0 });
});

test('网站限制条数：补到上限就停，并说明还差几份', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, threeJobs());
  const { page, panel } = await openWithPanel(context, extensionId, `${PAGE}?max=2`);
  await panel.click('#scan');
  await idle(panel);
  await panel.getByTestId('inline-add').click();
  await expect(panel.locator('.toast', { hasText: '只补出 1 份，还差 1 份' })).toBeVisible({ timeout: 30_000 });
  await idle(panel);
  await expect(page.locator('#work .form-item')).toHaveCount(2);
  await expect(page.locator('#w00')).toHaveValue(''); // 只补表单，不填
});

test('下一个待填：必填的先走，手填过的不再出现', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, PAGE);
  await quick(panel);
  const bar = panel.getByTestId('pending');
  await expect(bar).toContainText('必填 1 项');
  await panel.click('#next-pending');
  await expect(bar).toContainText('正在看：招聘信息来源（必填）');
  await expect(page.locator('#source')).toBeFocused();
  await page.fill('#source', '学校就业网');
  await panel.click('#next-pending');
  await expect(bar).toContainText('正在看：鞋码');
  await page.fill('#shoe', '37');
  await panel.click('#next-pending');
  await expect(bar).toContainText('正在看：应聘理由');
  await page.fill('#reason', '示例理由');
  await panel.click('#next-pending');
  await expect(panel.locator('.toast', { hasText: '没有空着的栏目了' })).toBeVisible();
  await expect(bar).toHaveCount(0);
});

test('批量记住手填：勾选的下次自动填，没勾选的不存', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, PAGE);
  await quick(panel);
  await page.fill('#shoe', '37');
  await page.fill('#source', '学校就业网');
  await page.fill('#reason', '只适合这家');
  await panel.getByRole('button', { name: '记住我手填的内容' }).click();
  const dialog = panel.locator('dialog');
  await expect(dialog.locator('.remember-list li')).toHaveCount(3);
  await dialog.locator('li', { hasText: '应聘理由' }).locator('input').uncheck();
  await dialog.getByRole('button', { name: '记住勾选的' }).click();
  await expect(panel.locator('.toast', { hasText: '已记住 2 项' })).toBeVisible();
  const stored = await profileOf(panel);
  expect(stored.custom.map((c) => [c.label, c.value]).sort()).toEqual([['招聘信息来源', '学校就业网'], ['鞋码', '37']].sort());
  expect(stored.meta.reviewedAt).toBeTruthy();
  await page.reload();
  await expect(panel.locator('.form-plan')).toHaveCount(0);
  await quick(panel);
  await expect(page.locator('#shoe')).toHaveValue('37');
  await expect(page.locator('#source')).toHaveValue('学校就业网');
  await expect(page.locator('#reason')).toHaveValue('');
});

test('填完被网站清空一次：自动补填', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, `${PAGE}?revert=1`);
  await quick(panel);
  await expect(page.locator('#name')).toHaveValue('林示例');
});

test('每次都被网站清空：如实报没填上', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { panel } = await openWithPanel(context, extensionId, `${PAGE}?revert=2`);
  await quick(panel);
  await expect(card(panel, '基本信息').locator('.result-failed', { hasText: '姓名' })).toContainText('被网站');
});

test('专用适配：添加并填写一步到位；中途重新扫描后，核对清单有值，“下一个待填”仍找得到栏目', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, `${FIXTURE}/gp-like/`);
  await panel.click('#scan');
  await idle(panel);
  const edu = panel.locator('[data-section="education"]');
  await edu.getByTestId('open-fill').click();
  await expect(edu.locator('.results')).toBeVisible({ timeout: 90_000 });
  await idle(panel);
  await expect(edu.locator('.check-list li', { hasText: '在校经历' })).toContainText(/在校经历：\S/);
  await expect(panel.locator('#next-pending')).toContainText(/还空 [1-9]\d* 项/);
  await panel.click('#next-pending');
  await expect(panel.getByTestId('pending')).toContainText('正在看：');
  await expect(page.locator('[data-rc-overlay]')).toHaveCount(1);
  await expect(panel.locator('.toast', { hasText: '找不到' })).toHaveCount(0);
  expect(await fixtureState(page)).toMatchObject({ saveClicks: 0, submitEvents: 0 });
});
