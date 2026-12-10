import { expect, test } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

/**
 * 030：签单确认后报单人仍可从「我的订单」进入订单详情；
 * 业务确认待复核时保留「复核」入口，不被详情入口替代。
 */
test("我的订单可随时进入订单详情，待复核保留复核入口", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/orders");

  const table = page.locator('table[aria-label="我的订单"]');
  await expect(table).toBeVisible({ timeout: 20_000 });

  const firstRow = table.locator("tbody tr").first();
  await expect(firstRow).toBeVisible({ timeout: 20_000 });

  // 订单号链接必须指向订单详情，而不是业务确认页。
  const detailLink = firstRow.getByRole("link", { name: /查看订单详情/ });
  await expect(detailLink).toBeVisible();
  await expect(detailLink).toHaveAttribute("href", /^\/orders\//);

  await detailLink.click();
  await page.waitForURL(/\/orders\//, { timeout: 30_000 });
  await expect(page.getByText(/ORDER DETAIL · 订单详情/)).toBeVisible({ timeout: 20_000 });

  await page.goto("/sales/orders");
  await expect(table).toBeVisible({ timeout: 20_000 });
  const review = table.getByRole("link", { name: "复核" }).first();
  if ((await review.count()) > 0) {
    await expect(review).toHaveAttribute("href", /^\/sales\/orders\//);
  }
});
