// 发布回归：跨区块操作、记忆、诊断、练习、备份与附件。
import { readFileSync } from 'node:fs';
import { expect, FIXTURE, fixtureState, openWithPanel, sampleProfile, setProfile, test } from './fixtures';

const long = FIXTURE + '/native/long.html';

test('整页只执行一次，冲突逐项授权，重开保留选择，改值后保护，原生日期可撤销', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, long);
  await panel.setViewportSize({ width: 360, height: 800 });
  await panel.evaluate(() => chrome.storage.local.set({ settings: { allowOverwrite: true } }));
  await panel.reload();
  await panel.click('#scan');
  await expect(panel.locator('#fill-page')).toBeVisible();
  await expect(panel.getByLabel('改用档案值“姓名”')).not.toBeChecked();
  await expect(panel.getByLabel('改用档案值“手机号码”')).toHaveCount(0);
  await expect(panel.locator('.row-label', { hasText: '隐藏' })).toHaveCount(0);
  for (const label of ['邮箱', '专业名称', '入学时间']) await panel.getByLabel('改用档案值“' + label + '”').check();
  await expect.poll(() => panel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const url = panel.url();
  await panel.close();
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(reopened.getByLabel('改用档案值“专业名称”')).toBeChecked();
  await page.fill('#mail', 'new@example.com');
  await reopened.locator('#fill-page').evaluate((b: HTMLButtonElement) => { b.click(); b.click(); });
  await expect(reopened.locator('#scan')).toBeEnabled();
  await expect(page.locator('#major')).toHaveValue('会计学');
  await expect(page.locator('#name')).toHaveValue('网站原值');
  await expect(page.locator('#phone')).toHaveValue('13900000001');
  await expect(page.locator('#mail')).toHaveValue('new@example.com');
  await expect(page.locator('#start')).toHaveValue('2021-09');
  await page.fill('#major', '本人修订');
  await reopened.locator('.section-card', { hasText: '教育背景' }).getByText('撤销本次填写').click();
  await expect(page.locator('#start')).toHaveValue('2020-09');
  await expect(page.locator('#major')).toHaveValue('本人修订');
  await page.reload();
  await expect(reopened.locator('.form-plan')).toHaveCount(0);
  expect(await fixtureState(page)).toMatchObject({ saveClicks: 0, submitEvents: 0 });
});

test('表单重画、页面失焦、延迟候选、无输入框下拉与框架提交', async ({ context, extensionId }) => {
  const profile = sampleProfile() as { contact: { postalCode: string } };
  profile.contact.postalCode = '100000';
  await setProfile(context, extensionId, profile);
  const { page, panel, tabId } = await openWithPanel(context, extensionId, FIXTURE + '/native/events.html');
  await panel.bringToFront();
  await panel.click('#scan');
  await panel.click('#fill-page');
  await expect(panel.locator('#scan')).toBeEnabled({ timeout: 30000 });
  await expect(panel.locator('.result-failed').filter({ hasText: '姓名' })).toHaveCount(1);
  await expect(page.locator('#mail')).not.toHaveValue('');
  await expect(page.locator('div[role=combobox]')).toHaveText('女');
  await expect(page.frameLocator('iframe').locator('#post')).toHaveValue('100000');
  expect(await fixtureState(page)).toMatchObject({ focus: 1, picked: '示例财经大学', saveClicks: 0, submitEvents: 0 });
  await expect(page.locator('[data-rc-overlay]')).toHaveCount(0);
  const result = await panel.evaluate(async (id) => {
    const scan = await chrome.tabs.sendMessage(id, { version: 1, type: 'rc/scan', adapterId: 'generic' });
    const f = scan.fields.find((f: { label: string }) => f.label === '姓名');
    const req = { version: 1, type: 'rc/exec', items: [{ fieldKey: f.key, label: f.label, kind: f.kind, value: { t: 'text', text: '示例' } }] };
    return Promise.all(['one','two'].map((runId) => chrome.tabs.sendMessage(id, { ...req, runId })));
  }, tabId);
  expect(result.filter((r) => r.ok)).toHaveLength(1);
});

test('手填后主动记住，本站高、跨站同名中。复制和问题链接均不含原值', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const { page, panel } = await openWithPanel(context, extensionId, long);
  await panel.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (v: string) => { document.body.dataset.report = v; } } });
  });
  await panel.click('#scan');
  await page.fill('#extra', '测试到岗时间');
  const row = panel.locator('.row', { has: panel.locator('.row-label', { hasText: '到岗说明' }) });
  await row.getByText('复制问题诊断').click();
  const issue = await row.getByText('报告问题').getAttribute('href');
  expect(issue).toContain('/Resume-copilot/issues/new?');
  const diagnostic = await panel.locator('body').getAttribute('data-report');
  expect(JSON.parse(diagnostic!)).toMatchObject({ control: 'text' });
  expect(decodeURIComponent(issue!) + diagnostic).not.toMatch(/测试到岗|到岗说明|127\.0\.0\.1|example.com|林示例/);
  await row.getByText('记住我填的').click();
  await panel.getByText('确认记住').click();
  await expect(panel.getByText('已记在本机', { exact: false })).toBeVisible();
  await page.fill('#extra', '');
  await panel.click('#scan');
  await expect(row.locator('.badge')).toHaveText('高');
  await expect(row).toContainText('测试到岗时间');
  await page.goto(long.replace('127.0.0.1', 'localhost'));
  await expect(panel.locator('.form-plan')).toHaveCount(0);
  await panel.click('#scan');
  await expect(row.locator('.badge')).toHaveText('中');
});

test('空档案练习不写入存储，损坏简历与口令备份可恢复', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/profile.html`);
  const opening = context.waitForEvent('page');
  await page.click('#practice');
  const practice = await opening;
  await practice.click('#try');
  await expect(practice.locator('#name')).toHaveValue('林示例');
  await expect(practice.locator('#major')).toHaveValue('会计学');
  await practice.click('#undo');
  await expect(practice.locator('#name')).toHaveValue('');
  expect(await page.evaluate(() => chrome.storage.local.get('profile'))).toEqual({});
  for (const ext of ['pdf', 'docx']) {
    await page.locator('#resume-file').setInputFiles({ name: 'broken.' + ext, mimeType: 'application/octet-stream', buffer: Buffer.from('broken') });
    await expect(page.getByText(ext === 'pdf' ? /无法读取 PDF/ : /无法读取 Word/)).toBeVisible();
  }
  await page.click('#btn-sample');
  await page.getByRole('button', { name: '替换', exact: true }).click();
  await page.click('#btn-export');
  await page.getByLabel('备份口令', { exact: true }).fill('demo-pass');
  await page.getByLabel('再次输入口令').fill('demo-pass');
  const dl = page.waitForEvent('download');
  await page.locator('dialog button[type=submit]').click();
  const file = readFileSync(await (await dl).path());
  expect(file.toString()).not.toContain('林示例');
  await page.locator('#import-file').setInputFiles({ name: 'example.json', mimeType: 'application/json', buffer: file });
  await page.getByLabel('备份口令', { exact: true }).fill('demo-pass');
  await page.getByText('解密', { exact: true }).click();
  await expect(page.locator('dialog')).toContainText('替换当前档案');
});

test('本机附件只在选中并确认后进入原生简历框，证件扫描件无入口', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const profile = await context.newPage();
  await profile.goto(`chrome-extension://${extensionId}/profile.html`);
  await profile.locator('#attachments summary').click();
  await profile.getByLabel('简历 PDF').setInputFiles({ name: 'demo.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await expect(profile.locator('#attachments')).toContainText('demo.pdf');
  const { page, panel } = await openWithPanel(context, extensionId, long);
  await panel.click('#scan');
  await expect(panel.locator('.uploads input')).toHaveCount(1);
  await expect(panel.locator('.uploads input')).not.toBeChecked();
  await expect(page.locator('#cv')).toHaveValue('');
  await panel.locator('.uploads input').check();
  await panel.getByText('填入文件框').click();
  await expect(page.locator('#cv')).toHaveValue('');
  await panel.getByText('确认填入').click();
  await expect(page.locator('#cv')).toHaveValue(/demo\.pdf$/);
  await expect(page.locator('#id')).toHaveValue('');
  await expect(panel.locator('.form-plan')).toHaveCount(0);
});
