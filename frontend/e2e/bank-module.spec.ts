import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { loginAsAdmin, resetBankDemo } from "./helpers";

/**
 * 合作银行模块验收（docs/To-do/002-合作银行模块.md §9）。
 * 本 spec 按“独占演示库”断言名册 9 行与固定 KPI；beforeAll/afterAll 都调用
 * resetBankDemo，但 helper 仅在显式 `BANK_E2E_RESET=1` 时才真正清空银行 5 表，
 * 默认 no-op、绝不删手工创建的数据。默认跑且库不是 9 家时，首测会带提示失败，
 * 此时手动复位或显式开启环境变量即可。
 */
const EVIDENCE_DIR = join(process.cwd(), "test-results", "bank-module-evidence");

async function shot(page: Page, name: string) {
  mkdirSync(dirname(join(EVIDENCE_DIR, name)), { recursive: true });
  await page.screenshot({ path: join(EVIDENCE_DIR, name), fullPage: true });
}

function rows(page: Page, label: string) {
  return page.getByRole("table", { name: label }).locator("tbody tr");
}

test.beforeAll(resetBankDemo);
test.afterAll(resetBankDemo);

test("合作银行名册 9 行、KPI 与机构详情三个 tab", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks");

  await expect(page.getByRole("heading", { name: "合作银行", level: 1 })).toBeVisible();
  const rosterRows = rows(page, "机构名册");
  await expect(
    rosterRows,
    "演示库银行不是 9 家：请先 `cd backend && .venv/bin/python scripts/seed_bank_demo.py --reset`，"
      + "或用 `BANK_E2E_RESET=1 pnpm test:e2e`；默认不会自动清空开发库。",
  ).toHaveCount(9);

  const kpi = page.locator("dl").first();
  await expect(kpi).toContainText("合作银行");
  await expect(kpi).toContainText("覆盖 6 个区");
  await expect(kpi).toContainText("24");
  await expect(kpi).toContainText("8 家机构有对接人");

  await shot(page, "01-banks-roster.png");

  // 左侧机构筛选：选中一家只留一行，再恢复全部。
  await page.getByRole("button", { name: /^中信银行/ }).first().click();
  await expect(rosterRows).toHaveCount(1);
  await expect(rosterRows.first()).toContainText("中信银行");
  await page.getByRole("button", { name: "全部", exact: true }).click();
  await expect(rosterRows).toHaveCount(9);

  // 新建机构抽屉：契约要求的层级、对接部门、对接人字段齐全。
  await page.getByRole("button", { name: /新建机构/ }).click();
  const branchDrawer = page.getByRole("dialog");
  await expect(branchDrawer.getByRole("heading", { name: "新建机构" })).toBeVisible();
  await expect(branchDrawer.locator("#branch-level")).toBeVisible();
  await expect(branchDrawer.getByText("对接部门", { exact: true })).toBeVisible();
  await expect(branchDrawer.getByText("对接人", { exact: true })).toBeVisible();
  await shot(page, "06-branch-drawer.png");
  await page.keyboard.press("Escape");
  await expect(branchDrawer).toBeHidden();

  // 首列银行 · 机构进入详情。
  await rosterRows.first().getByRole("link").first().click();
  await page.waitForURL(/\/banks\/\d+$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  for (const tab of ["政策管理", "信贷员", "基础信息"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
  }
  await expect(page.getByText("中文全称")).toBeVisible();
  await page.waitForTimeout(200);
  await shot(page, "02-banks-detail.png");

  // 中信银行 · 总行：现行 V4、对公 6.3、3 名在职信贷员。
  await page.goto("/banks/2");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("中信银行");
  await expect(page.getByText("V4 · 2026-12-01 生效")).toBeVisible();
  await page.getByRole("tab", { name: "信贷员" }).click();
  await expect(rows(page, "该机构信贷员").first()).toBeVisible();
});

test("更新政策抽屉显示现行值、新版号与旧版停止影响", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks/2");

  await page.getByRole("button", { name: "更新政策" }).first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "更新银行政策" })).toBeVisible();
  await expect(drawer.locator("#pub-rate")).toHaveValue("6.3");
  await expect(drawer.locator("#company-pub-rate")).toHaveValue("6.5");
  await expect(drawer).toContainText("发布新版 V5");
  await expect(drawer).toContainText("停止并留档只读");
  await expect(drawer).toContainText("订单按签单确认日落在哪一版");
  await shot(page, "03-policy-drawer.png");

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("政策版本矩阵按签单日高亮并支持切换机构与日期", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks/policies?branch_id=2&sign_date=2026-11-18");

  await expect(page.getByRole("heading", { name: "政策版本：一版一屏" })).toBeVisible();
  await expect(page.getByText("V3 · 历史版本")).toBeVisible();
  await expect(page.getByText("该日适用").nth(1)).toBeVisible();
  expect(await page.getByText(/^V\d+$/).count()).toBeGreaterThanOrEqual(4);
  await shot(page, "04-policy-matrix.png");

  await page.getByLabel("订单签单确认日").fill("2026-12-01");
  await expect(page.getByText("V4 · 现行版本")).toBeVisible();

  const branchSelect = page.getByLabel("选择合作机构");
  const optionValue = await branchSelect
    .locator("option", { hasText: "建设银行" })
    .first()
    .getAttribute("value");
  expect(optionValue).toBeTruthy();
  await branchSelect.selectOption(optionValue!);
  const matrix = page.locator("section").filter({ hasText: "版本平铺" });
  await expect(matrix.getByText("建设银行 · 杨浦", { exact: true })).toBeVisible();
  await expect(matrix).toContainText("共 1 版");
});

test("信贷员名册统计、状态筛选与座机搜索", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/officers");

  const kpi = page.locator("dl").first();
  await expect(kpi).toContainText("24");
  await expect(kpi).toContainText("覆盖 8 / 9 机构");
  await expect(kpi).toContainText("7");
  await expect(kpi).toContainText("不参与配单");
  await expect(page.getByText("31", { exact: true }).first()).toBeVisible();
  await shot(page, "05-officers.png");

  await page.getByRole("button", { name: "在职 24" }).click();
  await expect(page).toHaveURL(/status=active/);
  await expect(page.getByText("24 人", { exact: true }).last()).toBeVisible();

  await page.getByRole("button", { name: "离职 7" }).click();
  await expect(page).toHaveURL(/status=left/);
  await expect(rows(page, "信贷员名册")).toHaveCount(7);

  await page.goto("/officers");
  const search = page.getByLabel("搜索信贷员");
  await search.fill("021-0000");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=021-0000/);
  await expect(rows(page, "信贷员名册")).toHaveCount(1);
  await expect(page.getByText("顾一帆")).toBeVisible();
});

test("详情页新增信贷员并出现在名册", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks/2");
  await page.getByRole("tab", { name: "信贷员" }).click();
  await page.getByRole("button", { name: "新增信贷员" }).first().click();

  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "新增信贷员" })).toBeVisible();
  await expect(drawer).toContainText("中信银行");
  const name = `测试信贷员${String(Date.now()).slice(-4)}`;
  const phone = `139${String(Date.now()).slice(-8)}`;
  await drawer.locator("#officer-name").fill(name);
  await drawer.locator("#officer-phone").fill(phone);
  await drawer.getByRole("button", { name: "保存信贷员" }).click();

  await expect(page.getByText("信贷员已添加")).toBeVisible();
  await expect(rows(page, "该机构信贷员").filter({ hasText: name })).toHaveCount(1);
});

test("新建银行、机构并发布首个政策版本", async ({ page }) => {
  const stamp = String(Date.now()).slice(-5);
  const bankName = `测试银行${stamp}`;
  await loginAsAdmin(page);
  await page.goto("/banks");

  await page.getByRole("button", { name: /新建合作银行|新建银行/ }).first().click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("heading", { name: "新建合作银行" })).toBeVisible();
  await drawer.locator("#bank-name").fill(`${bankName}股份有限公司`);
  await drawer.locator("#bank-short-name").fill(bankName);
  await drawer.getByRole("button", { name: "保存并新建机构" }).click();

  await expect(drawer.getByRole("heading", { name: "新建机构" })).toBeVisible({ timeout: 15_000 });
  await drawer.locator("#branch-name").fill(`测试${stamp}`);
  await drawer.locator("#branch-full-name").fill(`${bankName}上海测试支行`);
  await drawer.locator("#branch-district").fill("黄浦区");
  await drawer.locator("#branch-phone").fill("021-6000 0000");
  await drawer.getByRole("button", { name: "保存机构" }).click();

  await expect(page.getByText("机构已添加")).toBeVisible({ timeout: 15_000 });
  await page.getByPlaceholder("银行 / 机构 / 奖励关键词").fill(bankName);
  const row = rows(page, "机构名册").first();
  await expect(row).toContainText(bankName);

  await row.getByRole("button", { name: "更新", exact: true }).click();
  await expect(page.getByRole("heading", { name: "更新银行政策" })).toBeVisible();
  await page.locator("#pub-rate").fill("6.6");
  await page.locator("#company-pub-rate").fill("6.7");
  await page.locator("#company-pri-rate").fill("6.8");
  await page.locator("#stage-mode-amount").click();
  await page.locator("#stage-value").fill("500");
  await page.locator("#stage-note").fill("对公开卡且房东本人办理");
  await page.getByRole("button", { name: "发布更新" }).click();
  await expect(page.getByText(/政策 V\d+ 已发布/)).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText("6.6‰");
  await expect(row).toContainText("6.7 / 6.8 / —");
  await expect(row).toContainText("500 元/单");
});
