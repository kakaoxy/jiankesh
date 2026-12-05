import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

import { loginAsAdmin, userRows } from "./helpers";

/**
 * 第三组 E2E：异常与状态（06-验收与发布.md §6.1.3）。
 *
 * 前两条要制造「服务端取数 500」：用户页的四张统计卡与表格由 Next 服务端 `serverGet()` 拉取，
 * 浏览器侧的 `page.route()` 拦不到 SSR 请求，所以用 `e2e/fault-proxy.mjs` 把后端包一层：
 * 代理监听 8002 并转发到后端 8000，前端以 `BACKEND_API_URL=http://127.0.0.1:8002` 启动，
 * 测试通过 `POST /__fault` 打开/关闭故障。代理不在时这两条自动跳过并写明原因，不会伪装成通过。
 */

const FAULT_ENDPOINT = "http://127.0.0.1:8002/__fault";

async function setFault(fail: string[]) {
  const response = await fetch(FAULT_ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ fail }),
  });
  expect(response.ok).toBe(true);
}

async function faultProxyAvailable() {
  try {
    const response = await fetch(FAULT_ENDPOINT, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

/** 统计卡数值（StatCard 的数值 span 带 text-2xl）。 */
function statValues(page: Page) {
  return page.locator(".metric-grid span.text-2xl");
}

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
});

test("统计接口 500 而表格正常时，四张统计卡显示「—」", async ({ page }) => {
  test.skip(!(await faultProxyAvailable()), "需要 e2e/fault-proxy.mjs 运行在 8002 且前端以 BACKEND_API_URL 指向它启动");

  await setFault(["/api/v1/users/stats"]);
  try {
    await page.goto("/system/users");

    // 表格照常渲染 9 行，说明只有统计这一路失败。
    await expect(userRows(page)).toHaveCount(9);
    await expect(page.getByRole("heading", { name: "用户管理", level: 1 })).toBeVisible();

    const values = statValues(page);
    await expect(values).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      await expect(values.nth(index)).toHaveText("—");
    }
  } finally {
    await setFault([]);
  }
});

test("用户表格 500 时显示错误态，恢复后重试成功", async ({ page }) => {
  test.skip(!(await faultProxyAvailable()), "需要 e2e/fault-proxy.mjs 运行在 8002 且前端以 BACKEND_API_URL 指向它启动");

  await setFault(["/api/v1/users?"]);
  try {
    await page.goto("/system/users");

    await expect(page.getByText("加载失败，请稍后重试")).toBeVisible();
    await expect(page.getByText("服务暂时不可用，请稍后重试。")).toBeVisible();
    // 表格区整体被错误态替代，工具条的记录数也不再谎报数字。
    await expect(userRows(page)).toHaveCount(0);
    await expect(page.getByText("共 — 条记录")).toBeVisible();

    await setFault([]);
    await page.getByRole("button", { name: "重试" }).click();

    await expect(userRows(page)).toHaveCount(9);
    await expect(page.getByText("加载失败，请稍后重试")).toHaveCount(0);
  } finally {
    await setFault([]);
  }
});

test("网络断开时提交用户表单：底部错误且保留已填内容", async ({ page }) => {
  await page.goto("/system/users");
  await page.getByRole("button", { name: "新建用户" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.locator("#user-name").fill("断网测试");
  await dialog.locator("#user-phone").fill("13900001234");
  await dialog.locator("#user-account").fill("e2eoffline");
  await dialog.locator("#user-password").fill("Offline@123456");
  await dialog.locator("#user-department").selectOption({ index: 1 });
  await dialog.locator('button[aria-pressed]').first().click();

  // 只掐断提交请求，页面与静态资源不受影响。
  await page.route("**/api/v1/users", (route) => {
    if (route.request().method() === "POST") return route.abort("failed");
    return route.continue();
  });

  await dialog.locator('button[type="submit"]').click();

  await expect(dialog.getByRole("alert")).toContainText("网络异常，请重试");
  // 内容保留，用户可以直接重试而不是重填。
  await expect(dialog.locator("#user-name")).toHaveValue("断网测试");
  await expect(dialog.locator("#user-account")).toHaveValue("e2eoffline");
  await expect(dialog.locator("#user-phone")).toHaveValue("13900001234");

  await page.unroute("**/api/v1/users");
});

test("未保存关闭用户抽屉会二次确认，继续编辑保留内容", async ({ page }) => {
  await page.goto("/system/users");
  await page.getByRole("button", { name: "新建用户" }).click();

  const dialog = page.getByRole("dialog");
  await dialog.locator("#user-name").fill("未保存的草稿");
  await dialog.getByRole("button", { name: "关闭" }).click();

  await expect(page.getByText("放弃未保存的修改？")).toBeVisible();
  await expect(page.getByText("当前修改尚未保存，关闭后将丢失。")).toBeVisible();

  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(page.getByText("放弃未保存的修改？")).toHaveCount(0);
  await expect(dialog.locator("#user-name")).toHaveValue("未保存的草稿");

  await dialog.getByRole("button", { name: "关闭" }).click();
  await page.getByRole("button", { name: "放弃修改" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "新建用户" })).toBeVisible();
});

test("角色页有未保存权限变更时切换角色会二次确认", async ({ page }) => {
  await page.goto("/system/roles?roleId=2");
  await expect(page.getByText(/已授予 26 \/ 50 项功能权限/)).toBeVisible();

  const matrix = page.locator('table[aria-label="功能权限矩阵"]');
  await matrix.getByRole("checkbox", { name: "派单配单 删除" }).check();
  await expect(page.getByText(/已授予 27 \/ 50 项功能权限/)).toBeVisible();

  await page.getByRole("button", { name: /财务/ }).first().click();

  await expect(page.getByText("放弃未保存的变更？")).toBeVisible();
  await expect(page.getByText("有未保存的权限变更，切换后将丢失。")).toBeVisible();

  // 先取消：仍停在原角色、勾选保留。
  await page.getByRole("button", { name: "取消" }).click();
  await expect(page.getByText("放弃未保存的变更？")).toHaveCount(0);
  await expect(page).toHaveURL(/roleId=2/);
  await expect(matrix.getByRole("checkbox", { name: "派单配单 删除" })).toBeChecked();

  // 再放弃：切到财务角色，草稿被丢弃。
  await page.getByRole("button", { name: /财务/ }).first().click();
  await page.getByRole("button", { name: "放弃并切换" }).click();

  await expect(page).toHaveURL(/roleId=3/);
  await expect(page.getByText("放弃未保存的变更？")).toHaveCount(0);

  // 复原：切回跟单人确认仍是 26 项，避免污染后续用例。
  await page.goto("/system/roles?roleId=2");
  await expect(page.getByText(/已授予 26 \/ 50 项功能权限/)).toBeVisible();
});
