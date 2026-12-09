import { expect, test } from '@playwright/test';

import { loginAsAdmin } from '../../frontend/e2e/helpers';

const ROUTES = [
  { path: '/banks', name: 'banks' },
  { path: '/banks/2', name: 'bank-detail' },
  { path: '/banks/policies', name: 'policies' },
  { path: '/officers', name: 'officers' },
];

const VIEWPORTS = [
  { width: 1920, height: 1080, tag: '1920' },
  { width: 1024, height: 900, tag: '1024' },
  { width: 390, height: 844, tag: '390' },
];

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.tag} 响应式`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test.beforeEach(async ({ page }) => {
      await loginAsAdmin(page);
    });

    for (const route of ROUTES) {
      test(`${route.name} 无页面级横向溢出`, async ({ page }) => {
        await page.goto(route.path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${route.path} 页面横向溢出 ${overflow}px`).toBeLessThanOrEqual(1);
        await page.screenshot({
          path: `../acceptance/screenshots/${route.name}-${viewport.tag}.png`,
          fullPage: true,
        });
      });
    }
  });
}

test.describe('1024 机构下拉', () => {
  test.use({ viewport: { width: 1024, height: 900 } });

  test('顶部机构下拉筛选生效', async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto('/banks');
    await expect(page.getByRole('complementary', { name: '银行筛选' })).toBeHidden();
    const filter = page.locator('#branch-filter');
    await expect(filter).toBeVisible();
    await filter.selectOption({ label: '总行 · 黄浦区 · 在职 3' });
    await expect(page.getByText('中信银行 · 总行', { exact: false })).toBeVisible();
    await expect(page.getByRole('table', { name: '机构名册' }).getByRole('row')).toHaveCount(2);
  });
});
