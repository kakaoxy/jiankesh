import { expect, test } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

const BLOCK_TITLES = ["签单基础", "按揭需求", "客户信息", "签单机构", "政策与成本"] as const;

/**
 * 021 回归：签单确认按 5 区块排列，且一次只编辑一个区块。
 * 演示库没有签单阶段订单时显式跳过（⚠️ 未覆盖），避免伪造通过。
 */
test("签单确认按区块顺序展示并支持单区块编辑", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders?tab=sign");

  const signLink = page.getByRole("link", { name: "签单确认" }).first();
  const emptyState = page.getByText("暂无订单");
  await expect(signLink.or(emptyState)).toBeVisible({ timeout: 20_000 });
  if ((await signLink.count()) === 0) {
    test.skip(true, "演示库没有处于签单阶段的订单，无法验证签单确认页");
  }
  await signLink.click();
  await page.waitForURL(/\/sign-confirm$/);

  for (const title of BLOCK_TITLES) {
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }

  // 区块顺序与报单表单一致：标题纵坐标依次递增。
  const tops: number[] = [];
  for (const title of BLOCK_TITLES) {
    const box = await page.getByRole("heading", { name: title, exact: true }).boundingBox();
    expect(box, `${title} 区块应有布局位置`).not.toBeNull();
    tops.push(box?.y ?? 0);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));

  // 默认只读：不出现任何编辑输入。
  await expect(page.locator("#sign-date")).toHaveCount(0);
  await expect(page.locator("#sign-contract")).toHaveCount(0);
  await expect(page.locator("#sign-bank")).toHaveCount(0);

  // 打开签单基础：只出现该区块输入，其余区块的修改按钮被禁用。
  await page.getByRole("button", { name: "修改签单基础" }).click();
  await expect(page.locator("#sign-date")).toBeVisible();
  await expect(page.locator("#sign-address")).toBeVisible();
  await expect(page.locator("#sign-contract")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "修改按揭需求" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "修改客户信息" })).toBeDisabled();

  // 取消：回滚该区块，不留下编辑输入。
  await page.getByRole("button", { name: "取消修改签单基础" }).click();
  await expect(page.locator("#sign-date")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "修改签单基础" })).toBeEnabled();

  // 完成：保留本区块修改，展示回只读态。
  await page.getByRole("button", { name: "修改签单基础" }).click();
  await page.locator("#sign-address").fill("E2E 临时签单地址");
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.locator("#sign-address")).toHaveCount(0);
  await expect(page.getByText("E2E 临时签单地址").first()).toBeVisible();

  // 按揭需求独立编辑：只出现合同价/贷款方式输入，基础字段不出现。
  await page.getByRole("button", { name: "修改按揭需求" }).click();
  await expect(page.locator("#sign-contract")).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "贷款方式" })).toBeVisible();
  await expect(page.locator("#sign-date")).toHaveCount(0);
  await page.getByRole("button", { name: "取消修改按揭需求" }).click();
  await expect(page.locator("#sign-contract")).toHaveCount(0);

  // 政策与成本合并为最后一块，成本和政策编辑同屏。
  await page.getByRole("button", { name: "修改政策与成本" }).click();
  await expect(page.getByRole("radiogroup", { name: "是否有支出" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "销售政策类型" })).toBeVisible();
  await page.getByRole("button", { name: "取消修改政策与成本" }).click();
  await expect(page.getByRole("radiogroup", { name: "是否有支出" })).toHaveCount(0);
});

/**
 * 021 回归：只读态也必须完成政策解析，提交前检查能直接打开（原缺陷：政策只在编辑态解析，
 * 只读提交被“请先读取销售政策”拦住）。演示订单 74 处于签单阶段且归属有效支行（policy 可解析）。
 */
test("只读态政策已解析，提交前检查可直接打开", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders/74/sign-confirm");

  const policyHeading = page.getByRole("heading", { name: "政策与成本", exact: true });
  const missing = page.getByText("订单不存在");
  await expect(policyHeading.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await policyHeading.count()) === 0) {
    test.skip(true, "演示库没有可用的签单阶段订单 74");
  }

  // 该订单预置了机构/客户/金额，只补签单日期（今天）与地址即可满足提交校验。
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  await page.getByRole("button", { name: "修改签单基础" }).click();
  await page.locator("#sign-date").fill(today);
  await page.locator("#sign-address").fill("E2E 只读提交验证地址");
  await page.getByRole("button", { name: "完成修改签单基础" }).click();

  // 只读态下直接提交：政策解析若未完成，会被校验拦住而打不开确认弹窗。
  await page.getByRole("button", { name: "提交并生成编号" }).click();
  await expect(
    page.getByRole("heading", { name: "提交签单确认并生成订单编号？", exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "返回检查" }).click();
  await expect(
    page.getByRole("heading", { name: "提交签单确认并生成订单编号？", exact: true }),
  ).toHaveCount(0);
});

/**
 * 021 回归：只读态「政策与成本」按当前机构 + 签单日期实时展示；
 * 未填签单日期时按今天预览；切换签单机构后重新匹配并更新政策版本/费率/合计。
 */
test("政策与成本随签单机构实时重算", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders/A-1082/sign-confirm");

  const policyHeading = page.getByRole("heading", { name: "政策与成本", exact: true });
  const missing = page.getByText("订单不存在");
  await expect(policyHeading.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await policyHeading.count()) === 0) {
    test.skip(true, "演示库没有 A-1082 订单");
  }

  // 未选签单日期：按今天预览中信总行当前政策 V5（对私 6‰，100 万基数 → 0.6 万）。
  await expect(page.getByText("对私 6‰", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("0.6 万", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("V5", { exact: true }).first()).toBeVisible();
  // 右侧「政策快照」同步显示实时政策与预计返点（100 万 × 6‰ = 6000 元）。
  await expect(page.getByText("6,000.00 元", { exact: true })).toBeVisible();

  // 切换签单机构到兴业静安：V3 对私 7.5‰ → 0.75 万，切换后无需重新打开政策区块即可看到。
  await page.getByRole("button", { name: "修改签单机构" }).click();
  await page.locator("#sign-bank").selectOption("1");
  await page.getByRole("button", { name: "完成修改签单机构" }).click();
  await expect(page.getByText("对私 7.5‰", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("0.75 万", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("V3", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("7,500.00 元", { exact: true })).toBeVisible();
});
