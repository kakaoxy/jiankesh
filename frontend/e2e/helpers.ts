import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { expect, type Page } from "@playwright/test";

/** 演示种子账号（backend/scripts/seed_demo_users.py），密码统一 Demo@12345。 */
export const DEMO_PASSWORD = "Demo@12345";

export const ACCOUNTS = {
  admin: { account: "chenzx", password: DEMO_PASSWORD, name: "陈知行" },
  operations: { account: "linwq", password: DEMO_PASSWORD, name: "林晚晴" },
  sales: { account: "shenjh", password: DEMO_PASSWORD, name: "沈嘉禾" },
} as const;

/** 打开登录页并提交账号密码，等待离开 /login。 */
export async function login(page: Page, account: string, password: string) {
  await page.goto("/login");
  await page.locator("#login-account").fill(account);
  await page.locator("#login-password").fill(password);
  await page.locator("button[type=submit]").click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** 以演示管理员登录（无强制改密）。 */
export async function loginAsAdmin(page: Page) {
  await login(page, ACCOUNTS.admin.account, ACCOUNTS.admin.password);
}

/** 用户列表表格行（DataTable 的滚动容器带 aria-label）。 */
export function userRows(page: Page) {
  return page.locator('div[aria-label="用户列表"] tbody tr');
}

/** 打开用户行内「更多操作」菜单并点击指定项。 */
export async function openRowAction(page: Page, rowIndex: number, label: string) {
  await userRows(page).nth(rowIndex).getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
}

/** 等待 Toast 文案出现（ToastProvider 用 role=status）。 */
export async function expectToast(page: Page, text: string) {
  await expect(page.getByText(text, { exact: false }).first()).toBeVisible({ timeout: 15_000 });
}

/**
 * 演示库复位（危险操作）：TRUNCATE 银行模块 5 张表后重建演示数据。
 * 仅当显式设置 BANK_E2E_RESET=1 时执行，默认绝不触碰开发库，
 * 避免清掉手工创建的测试银行/机构/政策/信贷员；CI 始终跳过。
 */
export function resetBankDemo() {
  if (process.env.CI || process.env.BANK_E2E_RESET !== "1") return;
  const backendDir = join(process.cwd(), "../backend");
  try {
    execFileSync(join(backendDir, ".venv/bin/python"), [
      join(backendDir, "scripts/seed_bank_demo.py"),
      "--reset",
    ], { cwd: backendDir, stdio: "ignore" });
  } catch {
    // 本地没有后端或脚本时忽略，避免只读验收因清理失败而报红。
  }
}
