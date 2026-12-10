import { expect, test } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

/**
 * 023：派单转签单前，预约日期/时间/地址/销售人必须齐全。
 * 这里只验证前端拦截，不实际提交，避免演示库派单订单被消耗。
 */
test("派单缺少预约日期/时间/地址时不能提交", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/dispatch/A-DEMO02");

  const heading = page.getByRole("heading", { name: "分配签单机构", exact: true });
  const missing = page.getByText("订单不存在");
  const dispatched = page.getByText("该预约单已完成派单");
  await expect(heading.or(missing).or(dispatched)).toBeVisible({ timeout: 20_000 });
  if ((await heading.count()) === 0) {
    test.skip(true, "演示库没有处于派单阶段的 A-DEMO02");
  }

  await expect(page.locator("#dispatch-sales")).toBeVisible();
  // 027：派单页分别展示商贷/公积金金额，可修改。
  await expect(page.getByText("贷款金额", { exact: true })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "贷款方式" })).toBeVisible();
  await expect(page.locator("#dispatch-commercial")).toBeVisible();
  await expect(page.locator("#dispatch-fund")).toBeVisible();
  await page.locator("#dispatch-appointment-date").fill("");
  await page.locator("#dispatch-appointment-time").fill("");
  await page.locator("#dispatch-address").fill("");
  await page.getByRole("button", { name: "确认分配" }).click();

  await expect(page.getByText("请选择预约日期", { exact: true })).toBeVisible();
  await expect(page.getByText("请选择预约时间", { exact: true })).toBeVisible();
  await expect(page.getByText("请填写签单地址", { exact: true })).toBeVisible();
  await expect(page.getByText("派单完成：")).toHaveCount(0);
});
