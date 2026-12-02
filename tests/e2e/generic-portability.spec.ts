import type { Page } from '@playwright/test';
import { expect, FIXTURE, openWithPanel, sampleProfile, setProfile, test } from './fixtures';

async function scan(panel: Page) {
  await panel.locator('#scan').click();
  await expect(panel.locator('#scan')).toHaveText('重新扫描本页');
  await expect(panel.locator('#scan')).toBeEnabled();
}

const row = (panel: Page, label: string) => panel.locator('.row').filter({
  has: panel.locator('.row-label').filter({ hasText: new RegExp(`^${label}$`) }),
});

test('陌生叫法可直接对应档案，保留其他勾选，下次读最新值，只在同一网站复用', async ({ context, extensionId }) => {
  const profile = sampleProfile();
  await setProfile(context, extensionId, profile);
  const url = FIXTURE + '/new-application';
  const html = '<h2>个人信息</h2><form><label>姓名<input></label><label>回执收件处<input id="inbox"></label></form>';
  await context.route('**/new-application*', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  const { page, panel } = await openWithPanel(context, extensionId, url);
  await scan(panel);
  const inbox = row(panel, '回执收件处');
  await expect(inbox.locator('.badge')).toHaveText('低');
  // 确定能填的项默认收起在“已确定”一组里，点开后才能取消勾选
  await panel.locator('details[data-group="sure"] > summary').click();
  await row(panel, '姓名').locator('input[type=checkbox]').uncheck();
  await inbox.getByRole('button', { name: '指定档案字段' }).click();
  await panel.getByLabel('对应的档案字段').selectOption('contact.email');
  await panel.getByRole('button', { name: '保存对应关系' }).click();
  await expect(inbox.locator('.row-value')).toContainText(String((profile.contact as {email: string}).email));
  await expect(row(panel, '姓名').locator('input[type=checkbox]')).not.toBeChecked();
  await expect(page.locator('#inbox')).toHaveValue('');
  await panel.getByRole('button', { name: /填写选中的/ }).click();
  await expect(page.locator('#inbox')).toHaveValue(String((profile.contact as {email: string}).email));
  await setProfile(context, extensionId, { ...profile, contact: { ...(profile.contact as object), email: 'new@example.com' } });
  const again = await openWithPanel(context, extensionId, url + '?again');
  await scan(again.panel);
  await expect(row(again.panel, '回执收件处').locator('.row-value')).toContainText('new@example.com');
  const other = await openWithPanel(context, extensionId, url.replace('127.0.0.1', 'localhost'));
  await scan(other.panel);
  await expect(row(other.panel, '回执收件处').locator('.badge')).toHaveText('低');
  await again.panel.locator('details[data-group="sure"] > summary').click();
  await row(again.panel, '回执收件处').locator('summary').click();
  await row(again.panel, '回执收件处').getByRole('button', { name: '指定档案字段' }).click();
  await again.panel.getByLabel('对应的档案字段').selectOption('');
  await again.panel.getByRole('button', { name: '保存对应关系' }).click();
  await expect(row(again.panel, '回执收件处').locator('.badge')).toHaveText('低');
});

test('同名原生单选组按所属表单填写，无标题内嵌申请表可填可撤销', async ({ context, extensionId }) => {
  await setProfile(context, extensionId, sampleProfile());
  const url = FIXTURE + '/separate-forms';
  await context.route(url, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <h2>个人信息</h2><form><fieldset><legend>性别</legend>
    <label><input type="radio" name="choice">男</label><input id="female" name="choice" type="radio"><label for="female">女</label>
    </fieldset></form>
    <h2>基本资料</h2><form><fieldset><legend>政治面貌</legend>
    <label><input type="radio" name="choice" id="league">共青团员</label><label><input type="radio" name="choice">群众</label></fieldset></form>
    <div class="el-form-item"><label class="el-form-item__label">期望工作性质</label><div class="el-checkbox-group" role="group" aria-label="checkbox-group"><label><input type="checkbox">全职</label></div></div>
    <iframe title="基本信息" src="/embedded-apply"></iframe>` }));
  await context.route(FIXTURE + '/embedded-apply', (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: `
    <form><label for="gender">性别</label><select id="gender"><option value="-1" selected disabled>请选择</option>
    <option value="m">男</option><option value="f">女</option></select></form>` }));
  const { page, panel } = await openWithPanel(context, extensionId, url);
  await scan(panel);
  await expect(row(panel, '期望工作性质')).toHaveCount(1);
  const card = (name: string) => panel.locator('.section-card').filter({ has: panel.getByRole('heading', { name, exact: true }) });
  for (const name of ['个人信息', '基本资料', '基本信息']) {
    await card(name).getByRole('button', { name: /填写选中的/ }).click();
    await expect(card(name).locator('.result-ok')).toHaveCount(1);
  }
  await expect(page.locator('#female')).toBeChecked();
  await expect(page.locator('#league')).toBeChecked();
  const select = page.frameLocator('iframe').locator('#gender');
  await expect(select).toHaveValue('f');
  await card('基本信息').getByRole('button', { name: '撤销本次填写' }).click();
  await expect(select).toHaveValue('-1');
  await card('个人信息').getByRole('button', { name: '撤销本次填写' }).click();
  await expect(page.locator('#female')).not.toBeChecked();
  await expect(page.locator('#league')).toBeChecked();
});
