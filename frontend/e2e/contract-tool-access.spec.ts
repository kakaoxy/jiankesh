import { expect, test } from "@playwright/test";

import { ACCOUNTS, login, loginAsAdmin } from "./helpers";

/**
 * 063：合同工具仅「管理员 + 签约员角色」可用。
 * - 管理员恒可用，无需分配签约员（顶栏入口可见、工作区可打开、文件库走真实接口）。
 * - 未持该角色的员工：入口不渲染，直连接口 403/40301（不依赖业务权限键）。
 * 前置：开发库演示账号未手工分配签约员角色（演示种子只含 admin/operations/finance/sales）。
 */
test("管理员无需签约员角色即可打开合同工具并读取文件库", async ({ page }) => {
  await loginAsAdmin(page);

  const entry = page.getByRole("button", { name: "合同工具" });
  await expect(entry).toBeVisible();
  await entry.click();

  await expect(page.getByRole("heading", { level: 1, name: "付款协议" })).toBeVisible({
    timeout: 15_000,
  });

  await page.getByRole("navigation", { name: "合同工具模块" }).getByRole("button", { name: "协议等文件" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "协议等文件" })).toBeVisible();
  // 真实目录接口返回的第一组首项（060 §4.2）。
  await expect(page.getByText("间客主条款", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("无签约员角色的员工看不到合同工具入口且接口 403", async ({ page }) => {
  await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
  await page.goto("/");

  await expect(page.getByRole("button", { name: "合同工具" })).toHaveCount(0);

  const response = await page.request.get("/api/v1/contract-tool/files");
  expect(response.status()).toBe(403);
  const body = (await response.json()) as { code: number; message: string };
  expect(body.code).toBe(40301);
  expect(body.message).toBe("合同工具仅对签约员角色开放");

  const download = await page.request.get("/api/v1/contract-tool/files/A1/download");
  expect(download.status()).toBe(403);
});
