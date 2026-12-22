import { expect, test, type Page } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

async function selectStore(page: Page, name: string) {
  const input = page.locator("#new-store");
  await input.click();
  await input.fill(name);
  const listbox = page.locator("#new-store-listbox");
  await expect(listbox).toBeVisible();
  await listbox.getByRole("option").filter({ hasText: name }).first().click();
}

/**
 * 027：签单门店必填。空表单提交时字段级提示必须命中门店，而不是只弹汇总 toast。
 */
test("报单未选签单门店不能提交", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByText("请选择签单门店", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#new-store")).toHaveAttribute("aria-invalid", "true");
});

/**
 * 064：签单地址报单必填（此前仅派单与签单确认必填）。
 */
test("报单未填签单地址不能提交", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByText("请填写签单地址", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#new-address")).toHaveAttribute("aria-invalid", "true");

  await page.locator("#new-address").fill("沪");
  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByText("签单地址至少 2 个字", { exact: true })).toBeVisible({
    timeout: 10_000,
  });
});

/**
 * 030：报单默认商贷，进入页面即可看到商贷金额字段；金额未填不能提交。
 */
test("报单默认商贷并显示商贷金额", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await expect(mortgage.getByRole("radio", { name: "商贷" })).toHaveAttribute("aria-checked", "true");
  await expect(page.locator('label[for="new-amount"]')).toContainText("商贷金额");

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByText("商贷金额必须大于 0", { exact: true })).toBeVisible({ timeout: 10_000 });
});

/**
 * 030：报单纯商贷必须填写商贷金额，组合贷商贷/公积金均必填。
 */
test("报单纯商贷不填商贷金额不能提交", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await mortgage.getByRole("radio", { name: "商贷" }).click();
  await page.getByRole("button", { name: "提交报单" }).click();

  await expect(page.getByText("商贷金额必须大于 0", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#new-amount")).toHaveAttribute("aria-invalid", "true");
});

test("报单组合贷必须分别填写商贷与公积金", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await mortgage.getByRole("radio", { name: "组合贷" }).click();
  await page.locator("#new-fund").fill("50");
  await page.getByRole("button", { name: "提交报单" }).click();

  await expect(page.getByText("组合贷商贷金额必须大于 0", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#new-commercial")).toHaveAttribute("aria-invalid", "true");
});

/**
 * 030 回归：纯公积金金额维持选填。留空时必须提交 null（不是 "0.00"），
 * 否则后端会把 0 当成「金额为 0」而 42234 误拒整单。
 */
test("报单纯公积金留空金额可提交且金额传 null", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const stamp = Date.now();
  const storeName = `纯公积金门店${stamp}`;
  await page.getByRole("button", { name: "快速新建门店" }).click();
  await page.locator("#store-name").fill(storeName);
  await page.getByRole("button", { name: "创建门店" }).click();
  await expect(page.getByRole("heading", { name: "新建门店" })).toBeHidden({ timeout: 15_000 });

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
  await page.locator("#new-sign-date").fill(today);
  await page.locator("#new-sign-time").fill("10:00");
  // 064：签单地址报单必填（快速新建的门店没有地址，需手填）。
  await page.locator("#new-address").fill("测试签单地址 1 号");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await mortgage.getByRole("radio", { name: "公积金" }).click();
  await expect(page.locator('label[for="new-amount"]')).toContainText("公积金金额");
  await expect(page.locator("#new-amount")).toHaveValue("");
  await mortgage.getByRole("radio", { name: "首套" }).click();
  await mortgage.getByRole("radio", { name: "否" }).click();

  let payload: Record<string, unknown> | null = null;
  await page.route("**/api/v1/orders", async (route) => {
    if (route.request().method() === "POST") payload = route.request().postDataJSON();
    await route.continue();
  });

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByRole("heading", { name: "报单已提交" })).toBeVisible({ timeout: 15_000 });
  expect(payload).toMatchObject({
    loan_method: "公积金",
    loan_amount: null,
    commercial_loan_amount: null,
    fund_loan_amount: null,
  });
});

/**
 * 012 回归：监管归入按揭需求；意向银行取银行库；销售人可选有报单权限员工；
 * 门店地址仅在签单地址为空时回填。
 */
test("报单页门店输入匹配、按揭需求含监管、银行库选意向银行、门店地址回填", async ({ page }) => {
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
  await expect(intent).toHaveAttribute("placeholder", "输入银行名称搜索");
  await intent.click();
  await intent.fill("中信");
  const intentListbox = page.locator("#new-intent-listbox");
  await expect(intentListbox.getByRole("option")).toHaveCount(1);
  await intentListbox.getByRole("option").first().click();
  await expect(intent).toHaveValue("中信银行");
  await expect(intent).toHaveAttribute("data-value", "2");

  await expect(page.locator("#new-address")).toHaveValue("");
  await page.locator("#new-store").click();
  await page.locator("#new-store").fill("金桥");
  const storeListbox = page.locator("#new-store-listbox");
  await expect(storeListbox.getByRole("option")).toHaveCount(1);
  await page.locator("#new-store").press("Enter");
  await expect(page.locator("#new-store")).toHaveValue("金桥门店");
  await expect(page.locator("#new-store")).toHaveAttribute("placeholder", "输入门店名称 / 地址 / 销售搜索");
  await expect(page.locator("#new-address")).toHaveValue("金桥路1388号4F");

  await page.locator("#new-store").click();
  await expect(page.locator("#new-store")).toHaveValue("");
  await expect(page.locator("#new-store")).toHaveAttribute("placeholder", "输入门店名称 / 地址 / 销售搜索");
  await page.keyboard.press("Escape");
  await expect(page.locator("#new-store")).toHaveValue("金桥门店");
  await page.locator("#new-address").fill("自定义签单地址");
  await selectStore(page, "中山公园门店");
  await expect(page.locator("#new-address")).toHaveValue("自定义签单地址");

  await page.locator("#new-sign-date").fill("2026-12-20");
  await page.locator("#new-sign-time").fill("10:00");
  await selectStore(page, "金桥门店");
  await sales.selectOption("2");
  // 027：签单门店必填；切换销售人会清空门店，提交前必须重新选择归属销售的门店。
  await expect(page.locator("#new-store")).toHaveValue("");
  await sales.selectOption("4");
  await selectStore(page, "金桥门店");
  await page.locator("#new-contract").fill("500");
  await mortgage.getByRole("radio", { name: "商贷" }).click();
  await page.locator("#new-amount").fill("300");
  await mortgage.getByRole("radio", { name: "首套" }).click();
  await mortgage.getByRole("radio", { name: "否" }).click();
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
    sales_id: 4,
    intention_bank_id: 2,
    supervision: "暂不确定",
    // 030：纯商贷显式提交商贷拆分。
    commercial_loan_amount: "3000000.00",
  });
  expect(payload).not.toHaveProperty("intention_bank_name");
  expect(payload).not.toHaveProperty("intention_bank_short");
  await expect(page.getByText("中信", { exact: true }).first()).toBeVisible();
});

/**
 * 013 回归：报单内可快速新建门店/经纪人；客户信息选填，留空按 null 提交。
 */
test("报单页可快速新建门店与经纪人，客户信息留空可提交", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/sales/new");

  const stamp = Date.now();
  const storeName = `测试门店${stamp}`;
  const agentName = `测试经纪人${stamp}`;

  await page.getByRole("button", { name: "快速新建门店" }).click();
  await expect(page.getByRole("heading", { name: "新建门店" })).toBeVisible();
  await page.locator("#store-name").fill(storeName);
  await page.getByRole("button", { name: "创建门店" }).click();
  await expect(page.getByRole("heading", { name: "新建门店" })).toBeHidden({ timeout: 15_000 });

  const store = page.locator("#new-store");
  await expect(store).toHaveValue(storeName);
  const storeValue = await store.getAttribute("data-value");
  expect(storeValue).not.toBe("");

  await page.getByRole("button", { name: "快速添加经纪人" }).click();
  await expect(page.getByRole("heading", { name: "新增经纪人" })).toBeVisible();
  await page.locator("#agent-name").fill(agentName);
  await page.getByRole("button", { name: "添加经纪人" }).click();
  await expect(page.getByRole("heading", { name: "新增经纪人" })).toBeHidden({ timeout: 15_000 });

  const agent = page.locator("#new-agent");
  await expect(agent.locator("option", { hasText: agentName })).toHaveCount(1);
  const agentValue = await agent.inputValue();
  expect(agentValue).not.toBe("");

  const mortgage = page.locator("section").filter({ has: page.getByRole("heading", { name: "按揭需求" }) });
  await page.locator("#new-sign-date").fill(new Date().toISOString().slice(0, 10));
  await page.locator("#new-sign-time").fill("10:00");
  await page.locator("#new-address").fill("测试签单地址");
  await page.locator("#new-contract").fill("500");
  await mortgage.getByRole("radio", { name: "商贷" }).click();
  await page.locator("#new-amount").fill("300");
  await mortgage.getByRole("radio", { name: "首套" }).click();
  await mortgage.getByRole("radio", { name: "否" }).click();

  await expect(page.locator("#new-client")).toHaveValue("");

  let payload: Record<string, unknown> | null = null;
  await page.route("**/api/v1/orders", async (route) => {
    if (route.request().method() === "POST") payload = route.request().postDataJSON();
    await route.continue();
  });

  await page.getByRole("button", { name: "提交报单" }).click();
  await expect(page.getByRole("heading", { name: "报单已提交" })).toBeVisible({ timeout: 15_000 });
  expect(payload).toMatchObject({
    store_id: Number(storeValue),
    agent_id: Number(agentValue),
    customer_name: null,
    customer_phone: null,
    customer_id_card: null,
    marriage: null,
    work_type: null,
  });
});

/**
 * 013 回归：管理员等非销售账号有商户权限时也应看到快速新建入口；
 * 门店归属需在 Drawer 内选择销售，而不是固定为本人。
 */
test("非销售账号报单页可快速新建门店并选择归属销售", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/sales/new");

  await expect(page.getByRole("button", { name: "快速新建门店" })).toBeVisible();
  const stamp = Date.now();
  await page.getByRole("button", { name: "快速新建门店" }).click();
  await expect(page.getByRole("heading", { name: "新建门店" })).toBeVisible();
  await expect(page.locator("#store-owner")).toBeVisible();
  await expect(page.locator("#store-owner")).not.toHaveValue("");
  await expect(page.locator("#store-owner option", { hasText: "（停用）" })).toHaveCount(0);
  await page.locator("#store-name").fill(`管理员测试门店${stamp}`);
  await page.getByRole("button", { name: "创建门店" }).click();
  await expect(page.getByRole("heading", { name: "新建门店" })).toBeHidden({ timeout: 15_000 });
  await expect(page.locator("#new-store")).not.toHaveValue("");

  const storeValue = await page.locator("#new-store").getAttribute("data-value");
  let agentPayload: Record<string, unknown> | null = null;
  await page.route("**/api/v1/merchant/agents", async (route) => {
    if (route.request().method() === "POST") agentPayload = route.request().postDataJSON();
    await route.continue();
  });
  await page.getByRole("button", { name: "快速添加经纪人" }).click();
  await expect(page.getByRole("heading", { name: "新增经纪人" })).toBeVisible();
  await page.locator("#agent-name").fill(`管理员测试经纪人${stamp}`);
  await page.getByRole("button", { name: "添加经纪人" }).click();
  await expect(page.getByRole("heading", { name: "新增经纪人" })).toBeHidden({ timeout: 15_000 });
  await expect(page.locator("#new-agent")).not.toHaveValue("");
  expect(agentPayload).toMatchObject({ store_id: Number(storeValue) });
});
