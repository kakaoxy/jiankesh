import { expect, test, type Page } from '@playwright/test';

import { loginAsAdmin } from '../../frontend/e2e/helpers';

test.describe.configure({ mode: 'serial' });

function rosterRows(page: Page) {
  return page.getByRole('table', { name: '机构名册' }).locator('tbody tr');
}

function officerRows(page: Page) {
  return page.getByRole('table', { name: '信贷员名册' }).locator('tbody tr');
}

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
});

test('P5 发布 V5 未来生效', async ({ page }) => {
  await page.goto('/banks/policies?branch_id=2&sign_date=2026-12-02');
  await expect(page.getByText('V4 · 现行版本')).toBeVisible();
  await page.getByRole('button', { name: '更新政策' }).first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: '更新银行政策' })).toBeVisible();
  await drawer.getByLabel('对公返点').fill('6.6');
  await drawer.getByLabel(/生效时间/).fill('2027-01-01');
  await drawer.getByRole('button', { name: '发布更新' }).click();
  await expect(page.getByText('政策 V5 已发布')).toBeVisible({ timeout: 15_000 });

  await expect(page.getByText('共 5 版', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('V5', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('待生效').first()).toBeVisible();
  await expect(page.getByText('2027-01-01 起').first()).toBeVisible();
  await expect(page.getByText(/2026-12-01 → 2026-12-31/).first()).toBeVisible();

  await page.goto('/banks');
  const row = rosterRows(page).filter({ hasText: '中信银行' }).first();
  await expect(row).toContainText('6.6‰');
  await expect(row).toContainText('2027-01-01');
});

test('I11 + R1 编辑唐雪为离职并校验离职日', async ({ page }) => {
  await page.goto('/officers?q=唐雪');
  const row = officerRows(page).filter({ hasText: '唐雪' }).first();
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: '编辑' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: '编辑信贷员' })).toBeVisible();
  await drawer.getByRole('button', { name: '离职', exact: true }).click();
  await drawer.getByRole('button', { name: '保存修改' }).click();
  await expect(drawer.getByText('请选择离职日期')).toBeVisible();
  await drawer.getByLabel('离职日').fill('2026-12-04');
  await drawer.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByText('信贷员信息已更新')).toBeVisible({ timeout: 15_000 });
  await expect(officerRows(page).filter({ hasText: '唐雪' }).first()).toContainText('离职');

  await page.goto('/banks/2');
  await expect(page.getByText('在职 2 人 · 离职 2 人')).toBeVisible();
  await page.goto('/banks');
  await expect(
    rosterRows(page).filter({ hasText: '中信银行' }).first().locator('td').nth(6),
  ).toContainText('2');
});

test('R2 只返回在职可配单', async ({ page }) => {
  const res = await page.request.get('/api/v1/loan-officers?branch_id=2&status=active&page_size=100');
  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as { total: number; items: { name: string }[] };
  expect(body.total).toBe(2);
  expect(body.items.map((item) => item.name)).not.toContain('唐雪');
});

test('R3 恢复在职', async ({ page }) => {
  await page.goto('/officers?q=唐雪');
  const r3row = officerRows(page).filter({ hasText: '唐雪' }).first();
  await r3row.getByRole('button', { name: '编辑' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: '在职', exact: true }).click();
  await drawer.getByRole('button', { name: '保存修改' }).click();
  await expect(page.getByText('信贷员信息已更新')).toBeVisible({ timeout: 15_000 });
  await expect(officerRows(page).filter({ hasText: '唐雪' }).first()).toContainText('在职');
});

test('R4 审计日志与脱敏', async ({ page }) => {
  await page.goto('/system/audit');
  const row = page.getByRole('row', { name: /编辑信贷员/ }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole('button', { name: '查看' }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: '日志详情' })).toBeVisible();
  await expect(drawer).toContainText('******');
  await expect(drawer).not.toContainText('138 0000 0004');
});
