import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { loginAsAdmin } from "./helpers";

/**
 * 合作银行模块验收（docs/To-do/002-合作银行模块.md §9）。
 * 只读用例可重复执行；最后一条会新增一名信贷员，跑完用
 * `backend/.venv/bin/python scripts/seed_bank_demo.py --reset` 复原。
 */
const EVIDENCE_DIR = join(process.cwd(), "test-results", "bank-module-evidence");

async function shot(page: Page, name: string) {
  mkdirSync(dirname(join(EVIDENCE_DIR, name)), { recursive: true });
  await page.screenshot({ path: join(EVIDENCE_DIR, name), fullPage: true });
}

function rows(page: Page, label: string) {
  return page.getByRole("table", { name: label }).locator("tbody tr");
}

test("合作银行名册 9 行、KPI 与机构详情三个 tab", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/banks");

  await expect(page.getByRole("heading", { name: "合作银行", level: 1 })).toBeVisible();
  const kpi = page.locator("dl").first();
  await expect(kpi).toContainText("合作银行");
  await expect(kpi).toContainText("覆盖 6 个区");
  await expect(kpi).toContainText("24");
  await expect(kpi).toContainText("8 家机构有对接人");

  const rosterRows = rows(page, "机构名册");
  await expect(rosterRows).toHaveCount(9);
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
  await search.fill("021-6258");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=021-6258/);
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
