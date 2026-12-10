import { expect, test } from "@playwright/test";

import { loginAsAdmin } from "./helpers";

test("订单名册展示报单人与预约签单", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/orders");

  await expect(page.getByRole("columnheader", { name: "订单 / 签单门店" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "物业地址" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "报单人" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "预约签单" })).toBeVisible();
  // 030：列表只显示商贷金额。
  await expect(page.getByRole("columnheader", { name: "商贷（万）" })).toBeVisible();

  const table = page.locator('div[aria-label="订单名册表格，可横向滚动"] table');
  const firstRow = table.locator("tbody tr").first();
  const cells = firstRow.locator("td");
  await expect(cells).toHaveCount(11);

  await expect(cells.nth(2)).not.toHaveText(/^\s*$/);
  await expect(cells.nth(4)).not.toHaveText(/^\s*$/);
  await expect(cells.nth(5)).toHaveText(/^\d{2}-\d{2}( \d{2}:\d{2})?$|^未预约$/);
});
