import { expect, test, type Page } from '@playwright/test';

import { loginAsAdmin } from '../../frontend/e2e/helpers';

test.describe.configure({ mode: 'serial' });

function rosterRows(page: Page) {
  return page.getByRole('table', { name: '机构名册' }).locator('tbody tr');
}

function officerRows(page: Page) {
  return page.getByRole('table', { name: '信贷员名册' }).locator('tbody tr');
}

async function gotoBanks(page: Page) {
  await page.goto('/banks');
  await expect(page.getByRole('heading', { name: '合作银行', level: 1 })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
});

test('V1 名册骨架', async ({ page }) => {
  await gotoBanks(page);
  await expect(page.getByText('覆盖 6 个区')).toBeVisible();
  await expect(page.getByText('8 家机构有对接人')).toBeVisible();
  await expect(page.getByText('最高 6.5‰')).toBeVisible();
  await expect(page.getByText('最高 7.5‰')).toBeVisible();
  const rail = page.getByLabel('银行筛选');
  await expect(rail.locator('button[aria-pressed]')).toHaveCount(9);
  await expect(rosterRows(page)).toHaveCount(9);
  await expect(page.getByText(/建设银行杨浦当前 0 名在职信贷员/)).toBeVisible();
  await expect(page.getByText('政策变更只对执行时间之后的签单生效')).toBeVisible();
});

test('V2 列序与空值', async ({ page }) => {
  await gotoBanks(page);
  const headers = await page
    .getByRole('table', { name: '机构名册' })
    .locator('thead th')
    .allInnerTexts();
  expect(headers.map((h) => h.replace(/\s+/g, ' ').trim())).toEqual([
    '银行 · 机构',
    '对公 ‰',
    '对私 ‰',
    '补贴 ‰',
    '阶段',
    '开门红奖励',
    '在职',
    '执行时间',
    '操作',
  ]);
  await expect(rosterRows(page).filter({ hasText: '光大银行' }).first()).toContainText('—');
  await page.screenshot({ path: '../acceptance/screenshots/v2-banks.png', fullPage: true });
});

test('V3 中信详情', async ({ page }) => {
  await page.goto('/banks/2');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('中信银行 · 总行');
  await expect(page.getByText('启用').first()).toBeVisible();
  await expect(page.getByText('在职 3 人 · 离职 1 人')).toBeVisible();
  await expect(page.getByText('V4 · 2026-12-01 生效')).toBeVisible();
  await page.getByRole('tab', { name: '信贷员' }).click();
  await expect(page.getByRole('table', { name: '该机构信贷员' }).locator('tbody tr')).toHaveCount(3);
  await expect(page.getByText('1 人离职')).toBeVisible();
  await page.getByRole('tab', { name: '基础信息' }).click();
  await expect(page.getByText('中文全称')).toBeVisible();
  await expect(page.getByText('建档 2025-03-18 林晚晴')).toBeVisible();
  await expect(page.getByText(/V4 生效.*6\.3‰/)).toBeVisible();
  await expect(page.getByText(/V3 停止.*对公 6‰/)).toBeVisible();
  await page.screenshot({ path: '../acceptance/screenshots/v3-detail.png', fullPage: true });
});

test('V4 政策矩阵', async ({ page }) => {
  await page.goto('/banks/policies');
  await expect(page.getByRole('heading', { name: '政策版本：一版一屏' })).toBeVisible();
  const select = page.getByLabel('选择合作机构');
  await expect(select.locator('option')).toHaveCount(9);
  const date = page.getByLabel('订单签单确认日');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  await expect(date).toHaveValue(today);
  for (const label of [
    '对公返点',
    '对私返点',
    '对公补贴',
    '阶段性奖励',
    '开门红奖励',
    '执行时间',
    '本版状态',
    '签单笔数',
    '发布',
  ]) {
    await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  }
  await page.screenshot({ path: '../acceptance/screenshots/v4-policies.png', fullPage: true });
});

test('V5 信贷员名册', async ({ page }) => {
  await page.goto('/officers');
  await expect(page.getByRole('heading', { name: '信贷员名册', level: 1 })).toBeVisible();
  await expect(page.getByText('覆盖 8 / 9 机构')).toBeVisible();
  await expect(page.getByRole('button', { name: /^全部 31$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^在职 24$/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^离职 7$/ })).toBeVisible();
  await expect(page.getByText('100%')).toBeVisible();
  await expect(officerRows(page)).toHaveCount(20);
  await expect(page.getByText('31 人', { exact: true })).toBeVisible();
  const coverage = page.locator('section', { hasText: '机构覆盖' });
  await expect(coverage.locator('div.grid > div')).toHaveCount(9);
  await expect(page.getByText('建设银行杨浦当前 0 名在职信贷员')).toBeVisible();
  await page.screenshot({ path: '../acceptance/screenshots/v5-officers.png', fullPage: true });
});

test('V6 抽屉宽度与 Esc', async ({ page }) => {
  await gotoBanks(page);
  await page.getByRole('button', { name: /新建机构/ }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '新建机构' })).toBeVisible();
  let box = await dialog.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(640);
  await expect(dialog.getByRole('tablist', { name: '建档对象' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await rosterRows(page).filter({ hasText: '中信银行' }).first().getByRole('button', { name: '更新' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '更新银行政策' })).toBeVisible();
  box = await dialog.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(620);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.goto('/banks/2');
  await page.getByRole('tab', { name: '信贷员' }).click();
  await page.getByRole('button', { name: '新增信贷员' }).first().click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '新增信贷员' })).toBeVisible();
  box = await dialog.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(600);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.goto('/officers');
  await page.getByRole('button', { name: '新建信贷员' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '新增信贷员' })).toBeVisible();
  box = await dialog.boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(600);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('V6b 银行抽屉分段切换', async ({ page }) => {
  await gotoBanks(page);
  await page.getByRole('button', { name: /新建机构/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('机构简称')).toBeVisible();
  await dialog.getByRole('tab', { name: /合作银行/ }).click();
  await expect(dialog.getByLabel('银行全称')).toBeVisible();
  await expect(dialog.getByLabel('银行简称')).toBeVisible();
  await expect(dialog.getByLabel('机构简称')).toBeHidden();
});

test('I1 左栏筛选切换', async ({ page }) => {
  await gotoBanks(page);
  const kpiBefore = await page.getByText('覆盖 6 个区').isVisible();
  const rail = page.getByLabel('银行筛选');
  await rail.getByRole('button', { name: /^中信银行/ }).click();
  await expect(rosterRows(page)).toHaveCount(1);
  await expect(rosterRows(page).first()).toContainText('中信银行');
  expect(await page.getByText('覆盖 6 个区').isVisible()).toBe(kpiBefore);
  await rail.getByRole('button', { name: /^中信银行/ }).click();
  await expect(rosterRows(page)).toHaveCount(9);
});

test('I2 搜索与空态', async ({ page }) => {
  await gotoBanks(page);
  const search = page.getByPlaceholder('银行 / 机构 / 奖励关键词');
  await search.fill('建行');
  await expect(rosterRows(page)).toHaveCount(1);
  await expect(rosterRows(page).first()).toContainText('建设银行');
  await search.fill('不存在的银行');
  await expect(page.getByText('没有符合条件的机构')).toBeVisible();
  await page.getByRole('button', { name: '清除全部筛选' }).click();
  await expect(rosterRows(page)).toHaveCount(9);
});

test('I3 更新政策抽屉默认值', async ({ page }) => {
  await gotoBanks(page);
  await rosterRows(page).filter({ hasText: '中信银行' }).first().getByRole('button', { name: '更新' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '更新银行政策' })).toBeVisible();
  await expect(dialog.getByLabel('对公返点')).toHaveValue('6.3');
  await expect(dialog.getByLabel('对私返点')).toHaveValue('');
  await expect(dialog.getByLabel('对公补贴')).toHaveValue('1');
  await expect(dialog.getByText('V3', { exact: true })).toBeVisible();
  await expect(dialog.getByText('V2', { exact: true })).toBeVisible();
  await expect(dialog.getByText('V1', { exact: true })).toBeVisible();
});

test('I4 脏表单 Esc 放弃确认', async ({ page }) => {
  await gotoBanks(page);
  await rosterRows(page).filter({ hasText: '中信银行' }).first().getByRole('button', { name: '更新' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('对公返点').fill('6.6');
  await page.keyboard.press('Escape');
  const discard = page.getByRole('dialog', { name: '放弃未保存的修改？' });
  await expect(discard).toBeVisible();
  await discard.getByRole('button', { name: '继续编辑' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '放弃修改' }).click();
  await expect(dialog).toBeHidden();
});

test('I5 键盘可达与表格横滚', async ({ page }) => {
  await gotoBanks(page);
  await page.getByLabel('银行筛选').locator('button[aria-pressed]').first().focus();
  await page.keyboard.press('Tab');
  const focusInsideSearch = await page.evaluate(() => document.activeElement?.tagName);
  expect(['INPUT', 'BUTTON']).toContain(focusInsideSearch);
  const container = page.getByRole('table', { name: '机构名册' }).locator('..');
  const tabIndex = await container.evaluate((el) => el.getAttribute('tabindex'));
  expect(tabIndex).toBe('0');
});

test('I6 详情页新增信贷员锁定机构', async ({ page }) => {
  await page.goto('/banks/2');
  await page.getByRole('tab', { name: '信贷员' }).click();
  await page.getByRole('button', { name: '新增信贷员' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '新增信贷员' })).toBeVisible();
  await expect(dialog.getByText('机构详情内建档，已锁定')).toBeVisible();
  await expect(dialog.getByLabel('归属银行')).toHaveCount(0);
  await expect(dialog.getByLabel('归属机构')).toHaveCount(0);
});

test('I7 历史日期匹配 V3', async ({ page }) => {
  await page.goto('/banks/policies');
  await page.getByLabel('选择合作机构').selectOption({ label: '中信银行 · 总行' });
  await page.getByLabel('订单签单确认日').fill('2026-11-18');
  await expect(page.getByText('V3 · 历史版本')).toBeVisible();
  await expect(page.getByText('该日适用')).toHaveCount(2);
  await expect(page.getByText(/2026-01-01 → 2026-11-30/).first()).toBeVisible();
});

test('I8 建档前日期', async ({ page }) => {
  await page.goto('/banks/policies');
  await page.getByLabel('选择合作机构').selectOption({ label: '中信银行 · 总行' });
  await page.getByLabel('订单签单确认日').fill('2019-01-01');
  await expect(page.getByText('建档前，无适用口径')).toBeVisible();
  await expect(page.getByText('该日适用')).toHaveCount(1);
  await expect(page.getByText('政策版本加载失败')).toHaveCount(0);
});

test('I9 离职筛选', async ({ page }) => {
  await page.goto('/officers');
  await page.getByRole('button', { name: /^离职 7$/ }).click();
  await expect(page).toHaveURL(/status=left/);
  await expect(officerRows(page)).toHaveCount(7);
  await expect(page.getByText('7 人', { exact: true }).last()).toBeVisible();
  for (const row of await officerRows(page).all()) {
    await expect(row).toContainText('离职');
  }
});

test('I10 座机搜索', async ({ page }) => {
  await page.goto('/officers');
  const search = page.getByLabel('搜索信贷员');
  await search.fill('021');
  await search.press('Enter');
  await expect(page).toHaveURL(/q=021/);
  await expect(page.getByText('顾一帆')).toBeVisible();
  await expect(page.getByText('021-0000 0001')).toBeVisible();
});

test('I12 抽屉 URL 刷新还原', async ({ page }) => {
  await page.goto('/banks?drawer=policy');
  await expect(page.getByRole('dialog').getByRole('heading', { name: '更新银行政策' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '更新银行政策' })).toBeVisible();

  await page.goto('/officers?drawer=edit&id=2');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '编辑信贷员' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('dialog').getByRole('heading', { name: '编辑信贷员' })).toBeVisible();
});

test('P1–P4 日期边界与 before_first', async ({ page }) => {
  await page.goto('/banks/policies');
  await page.getByLabel('选择合作机构').selectOption({ label: '中信银行 · 总行' });
  const date = page.getByLabel('订单签单确认日');

  await date.fill('2026-11-18');
  await expect(page.getByText('V3 · 历史版本')).toBeVisible();
  await expect(page.getByText('该日适用')).toHaveCount(2);
  await expect(page.getByText('已停止').first()).toBeVisible();

  await date.fill('2025-07-01');
  await expect(page.getByText('V2 · 历史版本')).toBeVisible();

  await date.fill('2026-12-02');
  await expect(page.getByText('V4 · 现行版本')).toBeVisible();

  await page.getByLabel('选择合作机构').selectOption({ label: '光大银行 · 宝山' });
  await date.fill('2026-09-30');
  await expect(page.getByText('建档前，无适用口径')).toBeVisible();
  await expect(page.getByText('该日适用')).toHaveCount(1);
});
