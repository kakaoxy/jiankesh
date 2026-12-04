import fs from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  ACCOUNTS,
  expectToast,
  login,
  loginAsAdmin,
} from "../../frontend/e2e/helpers";

/**
 * 合作银行模块全功能验收（2026-12-04）。
 *
 * 本文件只覆盖“写操作 + 跨页面联动 + 未覆盖的读操作”，只读矩阵/响应式由
 * acceptance/ui/core.spec.ts、responsive.spec.ts 覆盖。
 *
 * 运行前、运行后都必须执行：
 *   cd backend && .venv/bin/python scripts/seed_bank_demo.py --reset
 * 本文件不自行复位，避免失败时把证据数据清掉。
 */

const SHOTS = path.resolve(__dirname, "../screenshots/full-bank-20261204");
const STAMP = Date.now().toString().slice(-6);
const BANK_A = `验收甲银行${STAMP}`;
const BANK_A_SHORT = `验甲${STAMP}`;
const BANK_B = `验收乙银行${STAMP}`;
const BANK_B_SHORT = `验乙${STAMP}`;
const BRANCH_B = `验收一支行${STAMP}`;
const BRANCH_B_FULL = `验收乙银行上海验收一支行${STAMP}`;
const BRANCH_C = `验收二支行${STAMP}`;
const BRANCH_C_FULL = `验收乙银行上海验收二支行${STAMP}`;
const OFFICER = `验收员甲${STAMP.slice(-3)}`;
const OFFICER_PHONE = `13${STAMP}${STAMP.slice(0, 3)}`;
const OFFICER_OTHER = `验收微信${STAMP}`;
const TODAY = shanghaiToday();
const TOMORROW = addDays(TODAY, 1);
const DUPLICATE_SHORT = "中信";

let bankBId: number | null = null;
let branchBId: number | null = null;
let branchCId: number | null = null;
let officerId: number | null = null;

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function drawer(page: Page) {
  return page.locator('[aria-labelledby="drawer-title"]');
}

async function waitForPolicyHydration(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector('input[aria-label="订单签单确认日"]');
    return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps$"));
  });
}

async function shot(page: Page, name: string, fullPage = false) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage });
}

async function closeDirtyDrawer(page: Page) {
  const panel = drawer(page);
  if (!(await panel.isVisible().catch(() => false))) return;
  await panel.getByRole("button", { name: "取消" }).click();
  const confirm = page.getByRole("dialog").filter({ hasText: "放弃未保存的修改？" });
  if (await confirm.isVisible().catch(() => false)) {
    await confirm.getByRole("button", { name: "放弃修改" }).click();
  }
  await expect(panel).toBeHidden();
}

async function apiGet(page: Page, apiPath: string): Promise<{ status: number; body: any }> {
  const response = await page.request.get(`/api/v1${apiPath}`);
  return { status: response.status(), body: await response.json() };
}

async function browserJson(
  page: Page,
  apiPath: string,
  init: { method: string; body?: unknown },
): Promise<{ status: number; body: any }> {
  return page.evaluate(
    async ({ apiPath: url, init: requestInit }) => {
      const response = await fetch(url, {
        method: requestInit.method,
        headers: requestInit.body === undefined ? undefined : { "Content-Type": "application/json" },
        body: requestInit.body === undefined ? undefined : JSON.stringify(requestInit.body),
      });
      return { status: response.status, body: await response.json() };
    },
    { apiPath: `/api/v1${apiPath}`, init },
  );
}

async function findBranch(page: Page, name: string) {
  const { status, body } = await apiGet(page, `/banks/roster?q=${encodeURIComponent(name)}`);
  expect(status).toBe(200);
  const item = (body.items as any[]).find((row) => row.branch_name === name);
  expect(item, `名册未找到机构 ${name}`).toBeTruthy();
  return item;
}

test.describe.configure({ mode: "serial" });

test.describe("合作银行模块 · 全功能", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page);
  });

  test("1. 新增合作银行：必填校验、简称重复、仅保存银行", async ({ page }) => {
    await page.goto("/banks");
    await expect(page.getByRole("heading", { name: "合作银行", exact: true })).toBeVisible();

    await page.getByRole("button", { name: /新建银行/ }).first().click();
    let panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "新建合作银行" })).toBeVisible();

    await panel.getByRole("button", { name: "保存银行" }).click();
    await expect(panel.getByText("银行全称需 2–100 字")).toBeVisible();
    await expect(panel.getByText("银行简称需 2–20 字")).toBeVisible();
    await shot(page, "01-bank-validation.png");

    await panel.locator("#bank-name").fill(BANK_A);
    await panel.locator("#bank-short-name").fill(BANK_A_SHORT);
    await panel.getByRole("button", { name: "保存银行" }).click();
    await expectToast(page, "合作银行已创建");
    await expect(panel).toHaveCount(0);
    await shot(page, "02-bank-created.png");

    // 简称唯一：服务端 40920，并回填到简称字段。
    await page.getByRole("button", { name: /新建银行/ }).first().click();
    panel = drawer(page);
    await panel.locator("#bank-name").fill(`验收重复银行${STAMP}`);
    await panel.locator("#bank-short-name").fill(DUPLICATE_SHORT);
    await panel.getByRole("button", { name: "保存银行" }).click();
    await expect(panel.getByText("银行简称已存在").first()).toBeVisible();
    await shot(page, "03-bank-duplicate.png");
    await closeDirtyDrawer(page);

    // 仅保存银行的记录不出现在名册（名册一行=一个机构，D14），但记录已落库。
    const { status, body } = await apiGet(
      page,
      `/banks/roster?q=${encodeURIComponent(BANK_A_SHORT)}`,
    );
    expect(status).toBe(200);
    expect(body.items).toHaveLength(0);
  });

  test("2. 保存并新建机构、单独新建机构", async ({ page }) => {
    await page.goto("/banks");
    await page.getByRole("button", { name: /新建银行/ }).first().click();
    let panel = drawer(page);
    await panel.locator("#bank-name").fill(BANK_B);
    await panel.locator("#bank-short-name").fill(BANK_B_SHORT);
    await panel.getByRole("button", { name: "保存并新建机构" }).click();
    await expectToast(page, "银行已保存，请继续添加机构");

    // 抽屉保持打开并切到机构模式，新银行预选。
    await expect(panel.getByRole("heading", { name: "新建机构" })).toBeVisible();
    const selectedBank = Number(await panel.locator("#branch-bank").inputValue());
    expect(selectedBank).toBeGreaterThan(0);
    bankBId = selectedBank;

    await panel.locator("#branch-name").fill(BRANCH_B);
    await panel.locator("#branch-full-name").fill(BRANCH_B_FULL);
    await panel.locator("#branch-level").selectOption({ label: "支行" });
    await panel.locator("#branch-district").fill("浦东新区");
    await panel.locator("#branch-address").fill("验收路 88 号");
    await panel.locator("#branch-phone").fill("021-6258 3012");
    await panel.locator("#branch-contact-department").fill("验收金融部");
    await panel.locator("#branch-contact-name").fill("验收联系人");
    await panel.getByRole("button", { name: "保存机构" }).click();
    await expectToast(page, "机构已添加");
    await expect(panel).toHaveCount(0);

    const branchB = await findBranch(page, BRANCH_B);
    branchBId = branchB.branch_id;
    expect(branchB.bank_id).toBe(bankBId);
    expect(branchB.pub_rate).toBeNull();

    // 单独“新建机构”入口：选择一个已有机构的银行，再建第二家机构。
    await page.getByRole("button", { name: /新建机构/ }).first().click();
    panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "新建机构" })).toBeVisible();
    await panel.locator("#branch-bank").selectOption({ label: BANK_B });
    await panel.locator("#branch-name").fill(BRANCH_C);
    await panel.locator("#branch-full-name").fill(BRANCH_C_FULL);
    await panel.locator("#branch-level").selectOption({ label: "营业部" });
    await panel.locator("#branch-district").fill("黄浦区");
    await panel.locator("#branch-phone").fill("13900002222");
    await panel.getByRole("button", { name: "保存机构" }).click();
    await expectToast(page, "机构已添加");
    await expect(panel).toHaveCount(0);

    const branchC = await findBranch(page, BRANCH_C);
    branchCId = branchC.branch_id;
    expect(branchC.bank_id).toBe(bankBId);
    expect(branchC.level).toBe("business_dept");
    await page.goto(`/banks/${branchBId}`);
    await shot(page, "04-branch-detail.png", true);
  });

  test("3. 编辑机构：地址、对接人、停用/启用", async ({ page }) => {
    expect(branchBId).not.toBeNull();
    await page.goto(`/banks/${branchBId}`);
    await page.getByRole("button", { name: "编辑信息", exact: true }).click();
    let panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "编辑机构" })).toBeVisible();
    await expect(panel.locator("#branch-name")).toHaveValue(BRANCH_B);
    await expect(panel.locator("#branch-phone")).toHaveValue("021-62583012");

    await panel.locator("#branch-address").fill("验收路 99 号 2 楼");
    await panel.locator("#branch-contact-department").fill("验收运营部");
    await panel.locator("#branch-contact-name").fill("验收新联系人");
    await panel.getByRole("button", { name: "停用", exact: true }).click();
    await panel.getByRole("button", { name: "保存修改" }).click();
    await expectToast(page, "机构信息已更新");
    await expect(panel).toHaveCount(0);
    await expect(page.getByText("停用", { exact: true }).first()).toBeVisible();
    await shot(page, "05-branch-disabled.png", true);

    await page.getByRole("button", { name: "编辑信息", exact: true }).click();
    panel = drawer(page);
    await expect(panel.locator("#branch-address")).toHaveValue("验收路 99 号 2 楼");
    await panel.getByRole("button", { name: "启用", exact: true }).click();
    await panel.getByRole("button", { name: "保存修改" }).click();
    await expectToast(page, "机构信息已更新");
    await expect(panel).toHaveCount(0);
    await expect(page.getByText("启用", { exact: true }).first()).toBeVisible();

    const { status, body } = await apiGet(page, `/banks/branches/${branchBId}`);
    expect(status).toBe(200);
    expect(body.status).toBe("active");
    expect(body.address).toBe("验收路 99 号 2 楼");
    expect(body.contact_department).toBe("验收运营部");
  });

  test("4. 发布首版政策与前端校验", async ({ page }) => {
    expect(branchBId).not.toBeNull();
    await page.goto(`/banks/${branchBId}`);
    await page.getByRole("button", { name: "更新政策", exact: true }).click();
    let panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "更新银行政策" })).toBeVisible();

    await panel.getByRole("button", { name: "发布更新" }).click();
    await expect(panel.getByText("三项返点至少填一项，或至少填一项奖励政策")).toBeVisible();
    await shot(page, "06-policy-empty-validation.png");

    await panel.locator("#pub-rate").fill("31");
    await panel.getByRole("button", { name: "发布更新" }).click();
    await expect(panel.getByText("返点需在 0–30 之间").first()).toBeVisible();

    await panel.locator("#pub-rate").fill("6.55");
    await panel.getByRole("button", { name: "发布更新" }).click();
    await expect(panel.getByText("返点保留 1 位小数（0–30）").first()).toBeVisible();

    await panel.locator("#pub-rate").fill("6.1");
    await panel.locator("#change-note").fill("验收首版政策");
    await panel.getByRole("button", { name: "发布更新" }).click();
    await expectToast(page, "政策 V1 已发布");
    await expect(panel).toHaveCount(0);
    await expect(page.getByText("V1", { exact: true }).first()).toBeVisible();
    await shot(page, "07-policy-v1.png", true);

    const { status, body } = await apiGet(page, `/banks/branches/${branchBId}/policies`);
    expect(status).toBe(200);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].version_no).toBe(1);
    expect(body.items[0].pub_rate).toBe("6.1");
    expect(body.items[0].effective_from).toBe(TODAY);
    expect(body.items[0].effective_to).toBeNull();
    expect(body.items[0].is_current).toBe(true);
  });

  test("5. 发布新版政策：旧版停止、按签单日解析、矩阵联动", async ({ page }) => {
    expect(branchBId).not.toBeNull();
    await page.goto(`/banks/${branchBId}`);
    await page.getByRole("button", { name: "更新政策", exact: true }).click();
    const panel = drawer(page);
    await expect(panel.locator("#pub-rate")).toHaveValue("6.1");
    const effective = await panel.locator("#effective-from").inputValue();
    expect(effective).toBe(TOMORROW);

    await panel.locator("#pub-rate").fill("6.2");
    await panel.locator("#stage-reward").fill("验收奖励 500 元/单");
    await panel.locator("#change-note").fill("验收二版政策");
    await panel.getByRole("button", { name: "发布更新" }).click();
    await expectToast(page, "政策 V2 已发布");
    await expect(panel).toHaveCount(0);

    const list = await apiGet(page, `/banks/branches/${branchBId}/policies`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(2);
    const v1 = list.body.items.find((item: any) => item.version_no === 1);
    const v2 = list.body.items.find((item: any) => item.version_no === 2);
    expect(v1.effective_to).toBe(TODAY);
    expect(v1.is_current).toBe(false);
    expect(v2.effective_from).toBe(TOMORROW);
    expect(v2.is_current).toBe(true);
    expect(v2.pub_rate).toBe("6.2");

    const todayResolve = await apiGet(
      page,
      `/banks/branches/${branchBId}/policies/resolve?sign_date=${TODAY}`,
    );
    expect(todayResolve.body.matched.version_no).toBe(1);
    const tomorrowResolve = await apiGet(
      page,
      `/banks/branches/${branchBId}/policies/resolve?sign_date=${TOMORROW}`,
    );
    expect(tomorrowResolve.body.matched.version_no).toBe(2);

    await page.goto(`/banks/policies?branch_id=${branchBId}&sign_date=${TODAY}`);
    await waitForPolicyHydration(page);
    await expect(page.getByText("V1 · 历史版本")).toBeVisible();
    await page.getByLabel("订单签单确认日").fill(TOMORROW);
    await expect(page.getByText("V2 · 现行版本")).toBeVisible();
    await shot(page, "08-policy-matrix-v2.png", true);
  });

  test("6. 倒签政策被服务端拒绝", async ({ page }) => {
    await page.goto("/banks/2");
    await page.getByRole("button", { name: "更新政策", exact: true }).click();
    const panel = drawer(page);
    await panel.locator("#pub-rate").fill("6.9");
    await panel.locator("#effective-from").fill("2026-11-01");
    await panel.getByRole("button", { name: "发布更新" }).click();
    await expect(panel.getByText("生效日期必须晚于现行版本起始日")).toBeVisible();
    await shot(page, "09-policy-backdate-rejected.png");
    await closeDirtyDrawer(page);
  });

  test("7. 新增信贷员与同机构手机号重复", async ({ page }) => {
    expect(bankBId).not.toBeNull();
    expect(branchBId).not.toBeNull();
    await page.goto("/officers");
    await page.getByRole("button", { name: "新建信贷员", exact: true }).click();
    let panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "新增信贷员" })).toBeVisible();
    await panel.locator("#officer-bank").selectOption(String(bankBId));
    await panel.locator("#officer-branch").selectOption(String(branchBId));
    await panel.locator("#officer-name").fill(OFFICER);
    await panel.locator("#officer-phone").fill(OFFICER_PHONE);
    await panel.locator("#officer-other").fill(OFFICER_OTHER);
    await panel.getByRole("button", { name: "保存信贷员" }).click();
    await expectToast(page, "信贷员已添加");
    await expect(panel).toHaveCount(0);

    const list = await apiGet(page, `/loan-officers?q=${encodeURIComponent(OFFICER)}`);
    expect(list.status).toBe(200);
    const created = (list.body.items as any[]).find((item) => item.name === OFFICER);
    expect(created).toBeTruthy();
    expect(created.branch_id).toBe(branchBId);
    expect(created.status).toBe("active");
    officerId = created.id;

    await page.getByRole("button", { name: "新建信贷员", exact: true }).click();
    panel = drawer(page);
    await panel.locator("#officer-bank").selectOption(String(bankBId));
    await panel.locator("#officer-branch").selectOption(String(branchBId));
    await panel.locator("#officer-name").fill(`${OFFICER}重复`);
    await panel.locator("#officer-phone").fill(OFFICER_PHONE);
    await panel.getByRole("button", { name: "保存信贷员" }).click();
    await expect(panel.getByText("该机构下已存在相同手机号").first()).toBeVisible();
    await shot(page, "10-officer-duplicate-phone.png");
    await closeDirtyDrawer(page);
  });

  test("8. 编辑信贷员：联系方式、离职必填、恢复在职", async ({ page }) => {
    expect(officerId).not.toBeNull();
    await page.goto(`/officers?q=${encodeURIComponent(OFFICER)}`);
    const row = page
      .getByRole("table", { name: "信贷员名册" })
      .locator("tbody tr")
      .filter({ hasText: OFFICER });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "编辑", exact: true }).click();

    let panel = drawer(page);
    await expect(panel.getByRole("heading", { name: "编辑信贷员" })).toBeVisible();
    await expect(panel.locator("#officer-phone")).toHaveValue(OFFICER_PHONE);
    await panel.locator("#officer-other").fill(`${OFFICER_OTHER}-改`);
    await panel.getByRole("button", { name: "离职", exact: true }).click();
    await expect(panel.locator("#officer-leave-date")).toBeVisible();
    await panel.getByRole("button", { name: "保存修改" }).click();
    await expect(panel.getByText("请选择离职日期")).toBeVisible();
    await shot(page, "11-officer-leave-required.png");

    await panel.locator("#officer-leave-date").fill(TODAY);
    await panel.getByRole("button", { name: "保存修改" }).click();
    await expectToast(page, "信贷员信息已更新");
    await expect(panel).toHaveCount(0);
    await expect(row.getByText("离职", { exact: true })).toBeVisible();
    await shot(page, "12-officer-left.png");

    const left = await apiGet(page, `/loan-officers/${officerId}`);
    expect(left.body.status).toBe("left");
    expect(left.body.leave_date).toBe(TODAY);
    expect(left.body.other_contact).toBe(`${OFFICER_OTHER}-改`);

    await row.getByRole("button", { name: "编辑", exact: true }).click();
    panel = drawer(page);
    await expect(panel.locator("#officer-leave-date")).toHaveValue(TODAY);
    await panel.getByRole("button", { name: "在职", exact: true }).click();
    await panel.getByRole("button", { name: "保存修改" }).click();
    await expectToast(page, "信贷员信息已更新");
    await expect(panel).toHaveCount(0);
    await expect(row.getByText("在职", { exact: true })).toBeVisible();

    const active = await apiGet(page, `/loan-officers/${officerId}`);
    expect(active.body.status).toBe("active");
    expect(active.body.leave_date).toBeNull();
    await shot(page, "13-officer-restored.png");
  });

  test("9. 信贷员筛选、分页、机构详情与政策矩阵入口", async ({ page }) => {
    expect(branchBId).not.toBeNull();
    await page.goto("/officers");
    const all = await apiGet(page, "/loan-officers?page_size=1");
    expect(all.status).toBe(200);
    const total = all.body.total as number;
    expect(total).toBeGreaterThan(20);
    await expect(page.getByRole("button", { name: `全部 ${total}`, exact: true })).toBeVisible();

    const table = page.getByRole("table", { name: "信贷员名册" });
    await expect(table.locator("tbody tr")).toHaveCount(20);
    await page.getByRole("button", { name: "下一页", exact: true }).click();
    await expect(page.getByText(`第 2 / ${Math.ceil(total / 20)} 页`)).toBeVisible();
    await expect(table.locator("tbody tr")).toHaveCount(total - 20);

    await page.getByLabel("按机构筛选").selectOption(String(branchBId));
    await expect(page).toHaveURL(new RegExp(`branch_id=${branchBId}`));
    await expect(table.locator("tbody tr")).toHaveCount(1);
    await expect(table.getByText(OFFICER).first()).toBeVisible();
    await shot(page, "14-officers-filter.png", true);

    await page.getByLabel("按机构筛选").selectOption("");
    await expect(page.getByLabel("按机构筛选")).toHaveValue("");
    await expect(page).not.toHaveURL(/branch_id=/);
    await page.getByRole("button", { name: /^离职 \d+$/ }).click();
    await expect(page).toHaveURL(/status=left/);
    await expect(page).not.toHaveURL(/branch_id=/);
    await expect(table.locator("tbody tr")).toHaveCount(7);

    await page.goto(`/banks/${branchBId}`);
    await page.getByRole("tab", { name: "信贷员" }).click();
    await expect(page.getByText(OFFICER)).toBeVisible();
    await page.getByRole("tab", { name: "政策管理" }).click();
    await expect(page.getByText("V2", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("6.2‰").first()).toBeVisible();
    await shot(page, "15-branch-detail-tabs.png", true);
  });

  test("10. 银行 PATCH 接口（无 UI 编辑入口）落库", async ({ page }) => {
    expect(bankBId).not.toBeNull();
    const patched = await browserJson(page, `/banks/${bankBId}`, {
      method: "PATCH",
      body: { remark: `验收 PATCH 备注 ${STAMP}` },
    });
    expect(patched.status).toBe(200);
    expect(patched.body.remark).toBe(`验收 PATCH 备注 ${STAMP}`);

    const fetched = await apiGet(page, `/banks/${bankBId}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.remark).toBe(`验收 PATCH 备注 ${STAMP}`);
    expect(fetched.body.short_name).toBe(BANK_B_SHORT);
  });

  test("11. 移动端 390px 名册无页面级横向溢出", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/banks");
    await expect(page.getByRole("heading", { name: "合作银行", exact: true })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await shot(page, "16-banks-mobile-390.png", true);
  });

  test("12. 销售角色访问银行模块 403", async ({ page }) => {
    const browser = page.context().browser();
    expect(browser).not.toBeNull();
    const context = await browser!.newContext({
      baseURL: "http://127.0.0.1:3000",
      viewport: { width: 1440, height: 900 },
    });
    const sales = await context.newPage();
    try {
      await login(sales, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
      await sales.goto("/banks");
      await expect(
        sales.getByText("当前账号无权访问该页面，请联系系统管理员调整角色与权限。"),
      ).toBeVisible();
      await shot(sales, "17-banks-sales-403.png", true);

      const response = await sales.request.get("/api/v1/banks/roster");
      expect(response.status()).toBe(403);
      const body = await response.json();
      expect(body.code).toBe(40301);
    } finally {
      await context.close();
    }
  });
});
