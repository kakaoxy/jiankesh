import { expect, test } from "@playwright/test";

import { ACCOUNTS, login } from "./helpers";

const BLOCK_TITLES = ["签单基础", "按揭需求", "客户信息", "签单机构", "政策与成本"] as const;

/**
 * 023/028：签单基础的门店与销售人必填；对接经纪人自 028 起选填。
 * 演示库订单只存了姓名快照、没有关联 ID，这里按门店名册补选门店/销售人；
 * 经纪人有名册选项时顺手选中，保证演示订单归属完整；门店/销售人名册为空时返回 false，
 * 由用例显式跳过，避免伪造通过。
 */
async function fillBasicIdentity(page: import("@playwright/test").Page): Promise<boolean> {
  // 门店名册按所选销售人过滤（sign-confirm-basic-panel 的 visibleStores）：必须先选销售人，
  // 否则门店下拉恒为空，helper 会误判“名册不可用”而跳过用例（031 审查 R1）。
  const sales = page.locator("#sign-sales");
  if ((await sales.count()) > 0 && !(await sales.inputValue())) {
    const first = await sales.locator("option").evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).filter(Boolean)[0],
    );
    if (!first) return false;
    await sales.selectOption(first);
  }
  const store = page.locator("#sign-store");
  if ((await store.count()) > 0 && !(await store.inputValue()).trim()) {
    await store.click();
    const option = page.locator("#sign-store-listbox [role=option]").first();
    if ((await option.count()) === 0) return false;
    await option.click();
  }
  const agent = page.locator("#sign-agent");
  if ((await agent.count()) > 0 && !(await agent.inputValue())) {
    const first = await agent.locator("option").evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).filter(Boolean)[0],
    );
    if (first) await agent.selectOption(first);
  }
  // 029：物业地址签单确认必填；演示/存量订单可能为空，这里补一个虚构地址。
  const property = page.locator("#sign-property-address");
  if ((await property.count()) > 0 && !(await property.inputValue()).trim()) {
    await property.fill("E2E 物业地址 1 号 101 室");
  }
  return true;
}

/**
 * 打开签单名册里第一张签单阶段订单。
 * 演示库订单 id 随复位漂移，硬编码路径会让用例永久 skip（031 审查 R1：原用例写死 /orders/74）。
 * 没有签单阶段订单时显式跳过，避免伪造通过。
 */
async function openFirstSignOrder(page: import("@playwright/test").Page) {
  await page.goto("/orders?tab=sign");
  const signLink = page.getByRole("link", { name: "签单确认" }).first();
  const emptyState = page.getByText("暂无订单");
  await expect(signLink.or(emptyState)).toBeVisible({ timeout: 20_000 });
  if ((await signLink.count()) === 0) {
    test.skip(true, "演示库没有处于签单阶段的订单，无法验证签单确认页");
  }
  await signLink.click();
  await page.waitForURL(/\/sign-confirm$/);
  await expect(page.getByRole("heading", { name: "政策与成本", exact: true })).toBeVisible({
    timeout: 20_000,
  });
}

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
  await expect(page.getByRole("heading", { name: "政策与成本", exact: true })).toBeVisible({
    timeout: 20_000,
  });

  // 进入页面时首个缺必填的区块会自动展开编辑；先取消回只读基线再验证手动切换。
  const autoCancel = page.getByRole("button", { name: /^取消修改/ });
  if ((await autoCancel.count()) > 0) await autoCancel.first().click();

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
  await expect(page.locator("#sign-property-address")).toBeVisible();
  await expect(page.locator("#sign-contract")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "修改按揭需求" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "修改客户信息" })).toBeDisabled();

  // 取消：回滚该区块，不留下编辑输入。
  await page.getByRole("button", { name: "取消修改签单基础" }).click();
  await expect(page.locator("#sign-date")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "修改签单基础" })).toBeEnabled();

  // 完成：必填校验通过后保留本区块修改，展示回只读态。
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  await page.getByRole("button", { name: "修改签单基础" }).click();
  await page.locator("#sign-date").fill(today);
  await page.locator("#sign-address").fill("E2E 临时签单地址");
  if (!(await fillBasicIdentity(page))) {
    test.skip(true, "演示库门店/销售人名册不可用或归属不一致，无法补齐签单基础");
  }
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.locator("#sign-address")).toHaveCount(0);
  await expect(page.getByText("E2E 临时签单地址").first()).toBeVisible();

  // 完成缺填区块后会自动打开下一块缺填区块；这里先取消，回到只读基线再验证手动切换。
  const chained = page.getByRole("button", { name: /^取消修改/ });
  if ((await chained.count()) > 0) await chained.first().click();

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
 * 只读提交被“请先读取销售政策”拦住）。取签单名册第一张签单阶段订单（机构已分配、政策可解析）。
 */
test("只读态政策已解析，提交前检查可直接打开", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await openFirstSignOrder(page);

  // 签单名册里的订单已预置机构/客户/金额，只补签单日期（今天）与地址即可满足提交校验；
  // 缺必填的基础区块进入页面时已自动展开，因此不再点“修改”。
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  const basicEditing = page.getByRole("button", { name: "取消修改签单基础" });
  if ((await basicEditing.count()) === 0) {
    await page.getByRole("button", { name: "修改签单基础" }).click();
  }
  await page.locator("#sign-date").fill(today);
  await page.locator("#sign-address").fill("E2E 只读提交验证地址");
  if (!(await fillBasicIdentity(page))) {
    test.skip(true, "演示库门店/销售人名册不可用或归属不一致，无法补齐签单基础");
  }
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  // 政策解析是异步的：解析完成前 submit 会被 validate() 拦回政策区块编辑态而打不开弹窗。
  // 侧栏 group 在兜底文案时也存在，必须等真正的标签（li）出现，避免用例靠时序侥幸通过。
  await expect(
    page.locator('aside [role="group"][aria-label="销售政策"] li').first(),
  ).toBeVisible({ timeout: 20_000 });

  // 只读态下直接提交：政策解析若未完成，会被校验拦住而打不开确认弹窗。
  await page.getByRole("button", { name: "提交并生成编号" }).click();
  await expect(
    page.getByRole("heading", { name: "提交签单确认并生成订单编号？", exact: true }),
  ).toBeVisible({ timeout: 15_000 });
  // 031：确认弹窗必须展示本次将锁定的销售政策（对公/对私 + 阶段/特别 + 合计）。
  const dialog = page.getByRole("dialog");
  const policyGroup = dialog.getByRole("group", { name: "销售政策" });
  await expect(policyGroup).toBeVisible();
  await expect(policyGroup.getByText(/^对(公|私) /)).toBeVisible();
  await expect(policyGroup.getByText(/阶段政策/)).toBeVisible();
  await expect(policyGroup.getByText(/特别政策/)).toBeVisible();
  // 合计必须锚定「销售政策合计」行：成本金额行排在政策区之前，全局 .first() 会命错元素（031 审查 R3）。
  const totalRow = dialog.locator("p", { hasText: "销售政策合计" });
  await expect(totalRow).toBeVisible();
  await expect(totalRow.getByText(/^\d{1,3}(,\d{3})*\.\d{2} 元$/)).toBeVisible();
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

  // 进入页面可能自动展开缺填区块，先取消回只读基线再验证政策预览。
  await expect(policyHeading).toBeVisible({ timeout: 20_000 });
  const autoCancel = page.getByRole("button", { name: /^取消修改/ });
  if ((await autoCancel.count()) > 0) await autoCancel.first().click();

  // 演示数据会随系统日期导致政策版本漂移：A-1082 预约日期为 2026-12-08，
  // 静安 2026-12-08 起已是 V4（6.0‰），而本用例要验证 V3（7.5‰）。
  // 固定签单日期为 2026-12-07：中信 V5 对私 6‰、静安 V3 对私 7.5‰。
  await page.getByRole("button", { name: "修改签单基础" }).click();
  await page.locator("#sign-date").fill("2026-12-07");
  // 029：物业地址为签单基础新增必填项，演示订单可能为空。
  if (!(await page.locator("#sign-property-address").inputValue()).trim()) {
    await page.locator("#sign-property-address").fill("E2E 物业地址 2 号 202 室");
  }
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  const chained = page.getByRole("button", { name: /^取消修改/ });
  if ((await chained.count()) > 0) await chained.first().click();

  // 中信总行 V5（对私 6‰，100 万基数 → 0.6 万）。
  await expect(page.getByText("对私 6‰", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("0.6 万", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("V5", { exact: true }).first()).toBeVisible();
  // 右侧「政策快照」同步显示实时政策与预计返佣（100 万 × 6‰ = 6000 元）。
  await expect(page.getByText("6,000.00 元", { exact: true })).toBeVisible();

  // 切换签单机构到兴业静安：V3 对私 7.5‰ → 0.75 万，切换后无需重新打开政策区块即可看到。
  await page.getByRole("button", { name: "修改签单机构" }).click();
  // 机构改为可输入模糊搜索的组合框：输入“静安”后点选匹配项。
  await page.locator("#sign-bank").fill("静安");
  await page.locator("#sign-bank-listbox").getByRole("option").filter({ hasText: "静安" }).first().click();
  // 换支行会清空信贷员；“完成”现在会做本区块必填校验，需要重新选一名在职信贷员。
  const officer = page.locator("#sign-officer");
  const officerValues = await officer.locator("option").evaluateAll((options) =>
    options.map((option) => (option as HTMLOptionElement).value).filter(Boolean),
  );
  if (officerValues.length > 0) await officer.selectOption(officerValues[0]);
  await page.getByRole("button", { name: "完成修改签单机构" }).click();
  await expect(page.getByText("对私 7.5‰", { exact: true }).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("0.75 万", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("V3", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("7,500.00 元", { exact: true })).toBeVisible();
});

/**
 * 新交互：缺必填的区块进入页面自动展开；点“完成”校验本区块必填，
 * 未填时留在编辑态并提示，补齐后才能收起。
 */
/**
 * 组合框关闭行为：已选中时失焦回到机构标签；未选中时保留搜索词，重开继续按搜索词筛选。
 */
test("签单机构组合框关闭时保留未选中的搜索词", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders/A-1082/sign-confirm");

  const heading = page.getByRole("heading", { name: "签单机构", exact: true });
  const missing = page.getByText("订单不存在");
  await expect(heading.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await heading.count()) === 0) {
    test.skip(true, "演示库没有 A-1082 订单");
  }

  const autoCancel = page.getByRole("button", { name: /^取消修改/ });
  if ((await autoCancel.count()) > 0) await autoCancel.first().click();
  await page.getByRole("button", { name: "修改签单机构" }).click();

  const input = page.locator("#sign-bank");
  await expect(input).toHaveValue(/·/);
  // 已有选中值时：输入搜索词后失焦，回到机构标签（不保留未确认的搜索词）。
  await input.click();
  await input.fill("静安");
  await heading.click();
  await expect(input).toHaveValue(/·/);
  await expect(input).not.toHaveValue("静安");

  // 未选中机构时：失焦后搜索词保留，重新聚焦仍按该词筛选。
  await page.getByRole("button", { name: "清空签单机构" }).click();
  await expect(input).toHaveValue("");
  await input.click();
  await input.fill("静安");
  await heading.click();
  await expect(input).toHaveValue("静安");

  await input.click();
  await expect(page.locator("#sign-bank-listbox [role=option]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "清空搜索" })).toBeVisible();
});

test("必填缺失的区块自动进入编辑，未填完不能完成", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders/A-1082/sign-confirm");

  const basicHeading = page.getByRole("heading", { name: "签单基础", exact: true });
  const missing = page.getByText("订单不存在");
  await expect(basicHeading.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await basicHeading.count()) === 0) {
    test.skip(true, "演示库没有 A-1082 订单");
  }

  // 取消进入页面时自动展开的缺填区块，再手动打开签单基础验证本块校验。
  const autoCancel = page.getByRole("button", { name: /^取消修改/ });
  if ((await autoCancel.count()) > 0) await autoCancel.first().click();
  await page.getByRole("button", { name: "修改签单基础" }).click();

  // 未提交签单时默认带出预约日期（A-1082 固定为 2026-12-08）；不依赖系统当天，避免日期漂移。
  const defaultDate = "2026-12-08";
  await expect(page.locator("#sign-date")).toBeVisible();
  await expect(page.locator("#sign-date")).toHaveValue(defaultDate);

  // 029：物业地址必填；清空后完成应留在编辑态并提示。
  await page.locator("#sign-property-address").fill("");
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.getByText("请填写物业地址", { exact: true })).toBeVisible();
  await expect(page.locator("#sign-property-address")).toBeVisible();
  await page.locator("#sign-property-address").fill("E2E 物业地址 3 号 303 室");

  // 清空签单日期点完成：留在编辑态并提示。
  await page.locator("#sign-date").fill("");
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.getByText("请选择签单日期", { exact: true })).toBeVisible();
  await expect(page.locator("#sign-date")).toBeVisible();

  // 补回日期、清空地址再完成：仍会提示签单地址缺失。
  await page.locator("#sign-date").fill(defaultDate);
  await page.locator("#sign-address").fill("");
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.getByText("请填写签单地址", { exact: true })).toBeVisible();
  await expect(page.locator("#sign-address")).toBeVisible();

  // 补齐地址后完成：基础收起为只读。
  await page.locator("#sign-address").fill("E2E 必填校验地址");
  if (!(await fillBasicIdentity(page))) {
    test.skip(true, "演示库门店/销售人名册不可用或归属不一致，无法补齐签单基础");
  }
  await page.getByRole("button", { name: "完成修改签单基础" }).click();
  await expect(page.locator("#sign-date")).toHaveCount(0);
  await expect(page.getByText("E2E 必填校验地址").first()).toBeVisible();
});

/**
 * 连续补填：完成一块后自动跳到下一块缺填区块；下一块未填完时不能完成。
 */
test("完成一块后自动跳到下一块缺填区块", async ({ page }) => {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
  await page.goto("/orders/A-1082/sign-confirm");

  const missing = page.getByText("订单不存在");
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
  // 等“缺必填自动展开”生效：A-1082 至少缺门店/物业地址，必然展开一个编辑块。
  const openedEditor = page.getByRole("button", { name: /^取消修改/ });
  await expect(openedEditor.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await missing.count()) > 0) {
    test.skip(true, "演示库没有 A-1082 订单");
  }
  // 023/029 后 A-1082 可能先自动展开缺门店/物业地址的签单基础，补齐后再进入按揭需求。
  const basicEditing = page.getByRole("button", { name: "取消修改签单基础" });
  if ((await basicEditing.count()) > 0) {
    await page.locator("#sign-date").fill(today);
    if (!(await page.locator("#sign-address").inputValue()).trim()) {
      await page.locator("#sign-address").fill("E2E 连续补填地址");
    }
    if (!(await fillBasicIdentity(page))) {
      test.skip(true, "演示库门店/销售人名册不可用或归属不一致，无法补齐签单基础");
    }
    await page.getByRole("button", { name: "完成修改签单基础" }).click();
  }
  const loanEditing = page.getByRole("button", { name: "取消修改按揭需求" });
  await expect(loanEditing.or(missing)).toBeVisible({ timeout: 20_000 });
  if ((await loanEditing.count()) === 0) {
    test.skip(true, "演示库没有 A-1082 或按揭需求未自动展开，无法验证连续补填");
  }

  // 未选贷款套数点完成：留在本块并提示，其他块保持禁用。
  await page.getByRole("button", { name: "完成修改按揭需求" }).click();
  await expect(page.getByText("请选择贷款套数", { exact: true })).toBeVisible();
  await expect(page.locator("#sign-contract")).toBeVisible();
  await expect(page.getByRole("button", { name: "修改签单基础" })).toBeDisabled();

  // 补贷款套数后完成 → 自动打开客户信息（A-1082 缺主贷人姓名）。
  await page.getByRole("radiogroup", { name: "贷款套数" }).getByRole("radio", { name: "首套" }).click();
  await page.getByRole("button", { name: "完成修改按揭需求" }).click();
  await expect(page.getByRole("button", { name: "取消修改客户信息" })).toBeVisible();
  await expect(page.locator("#sign-client")).toBeVisible();
  await expect(page.locator("#sign-contract")).toHaveCount(0);

  // 客户信息未填姓名点完成：留在本块并提示。
  await page.getByRole("button", { name: "完成修改客户信息" }).click();
  await expect(page.getByText("请填写主贷人姓名", { exact: true })).toBeVisible();
  await expect(page.locator("#sign-client")).toBeVisible();

  // 补姓名后完成：后面没有缺填区块，收起为只读。
  await page.locator("#sign-client").fill("E2E 连续补填客户");
  await page.getByRole("button", { name: "完成修改客户信息" }).click();
  await expect(page.locator("#sign-client")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^取消修改/ })).toHaveCount(0);
});
