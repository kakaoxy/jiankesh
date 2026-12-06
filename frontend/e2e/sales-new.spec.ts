import { expect, test } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

/**
 * 012 回归：监管归入按揭需求；意向银行取银行库；销售人可选有报单权限员工；
 * 门店地址仅在签单地址为空时回填。
 */
test("报单页按揭需求含监管、银行库选意向银行、销售人可选、门店地址回填", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await expect(mortgage.getByRole("radiogroup", { name: "监管情况" })).toBeVisible();
  const remark = page.locator("section").filter({ has: page.getByRole("heading", { name: "备注", exact: true }) });
  await expect(remark.getByRole("radiogroup", { name: "监管情况" })).toHaveCount(0);

  await mortgage.getByRole("radio", { name: "纯监管" }).click();
  await expect(mortgage.getByLabel("监管机构")).toBeVisible();
  await mortgage.getByRole("radio", { name: "暂不确定" }).click();
  await expect(mortgage.getByLabel("监管机构")).toHaveCount(0);

  const sales = page.locator("#new-sales");
  await expect(sales).toHaveValue("4");
  await expect(sales.locator('option[value="2"]')).toHaveText("林晚晴");

  const intent = page.locator("#new-intent");
  await expect(intent).toHaveValue("");
  await expect(intent.locator('option[value="2"]')).toHaveText("中信");

  await page.locator("#new-address").fill("");
  await page.locator("#new-store").selectOption("9");
  await expect(page.locator("#new-address")).toHaveValue("金桥路1388号4F");
  await page.locator("#new-address").fill("自定义签单地址");
  await page.locator("#new-store").selectOption("5");
  await expect(page.locator("#new-address")).toHaveValue("自定义签单地址");

  await page.locator("#new-sign-date").fill("2026-12-20");
  await page.locator("#new-sign-time").fill("10:00");
  await page.locator("#new-store").selectOption("9");
  await sales.selectOption("2");
  await page.locator("#new-contract").fill("500");
  await page.locator("#new-amount").fill("300");
  await mortgage.getByRole("radio", { name: "商贷" }).click();
  await mortgage.getByRole("radio", { name: "首套" }).click();
  await mortgage.getByRole("radio", { name: "否" }).click();
  await intent.selectOption("2");
  await page.locator("#new-client").fill("测试客户");
  await page.locator("#new-idcard").fill("310101199001010000");
  await page.locator("#new-phone").fill("13900000000");
  await page.locator("#new-marriage").selectOption("已婚");
  await page.locator("#new-work").selectOption("上班族");

  let payload: Record<string, unknown> | null = null;
  await page.route("**/api/v1/orders", async (route) => {
    if (route.request().method() === "POST") payload = route.request().postDataJSON();
    await route.continue();
  });

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByRole("heading", { name: "报单已提交" })).toBeVisible({ timeout: 15_000 });
  expect(payload).toMatchObject({
    sales_id: 2,
    intention_bank_id: 2,
    supervision: "暂不确定",
  });
  expect(payload).not.toHaveProperty("intention_bank_name");
  expect(payload).not.toHaveProperty("intention_bank_short");
  await expect(page.getByText("中信", { exact: true }).first()).toBeVisible();
});
