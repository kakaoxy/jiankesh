import { expect, test } from "./fixtures";

import { ACCOUNTS, expectToast, loginAsAdmin, openRowAction, userRows } from "./helpers";

/**
 * S6 §6.1 ①：主链路 E2E。
 * 覆盖 路由守卫 → 登录 → 用户列表筛选 → 新建/编辑/停用 → 角色权限保存 → 操作日志详情与导出。
 * 依赖 backend/scripts/seed_demo_users.py（36 用户）与 seed_demo_audit.py（248 条日志）。
 */
test.describe("主链路：登录 → 用户 → 角色 → 日志", () => {
  test("未登录访问受保护页会带 returnTo 跳到登录页，登录后回到原页", async ({ page }) => {
    await page.goto("/system/users");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fsystem%2Fusers/);
    await expect(page.locator("h2")).toContainText("登录工作台");

    await page.locator("#login-account").fill(ACCOUNTS.admin.account);
    await page.locator("#login-password").fill(ACCOUNTS.admin.password);
    await page.locator("button[type=submit]").click();

    await page.waitForURL("**/system/users", { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: "用户管理", level: 1 })).toBeVisible();
    await expect(userRows(page)).toHaveCount(9);
    await expect(page.getByText("用户总数").first()).toBeVisible();
  });

  test("管理员可筛选、新建、编辑并停用用户", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/system/users");
    await expect(userRows(page)).toHaveCount(9);

    // 筛选：按角色 → 跟单人（运营）
    await page.getByRole("combobox", { name: "按角色筛选" }).selectOption({ label: "跟单人（运营）" });
    await expect(page).toHaveURL(/role=operations/);
    await expect(page.getByText(/已显示 \d+ \/ \d+ 条记录/)).toBeVisible();

    // 重置筛选后新建用户
    await page.getByRole("button", { name: "重置" }).click();
    await expect(page).toHaveURL(/\/system\/users$/);
    await page.getByRole("button", { name: "新建用户" }).click();
    await expect(page.locator("#drawer-title")).toHaveText("新建用户");

    const account = `e2e${Date.now().toString().slice(-8)}`;
    const phone = `139${Date.now().toString().slice(-8)}`;
    await page.locator("#user-name").fill("端到端验收");
    await page.locator("#user-phone").fill(phone);
    await page.locator("#user-account").fill(account);
    await page.locator("#user-password").fill("E2e@123456");
    await page.locator("#user-department").selectOption({ index: 1 });
    await page.locator('[role="dialog"] button[aria-pressed]').first().click();
    await page.locator('[role="dialog"] button[type=submit]').click();

    await expectToast(page, "用户已创建");
    await expect(page.locator("#drawer-title")).toHaveCount(0);

    // 搜索刚创建的用户并编辑姓名
    await page.getByLabel("搜索用户").fill(account);
    await expect(page).toHaveURL(new RegExp(`q=${account}`), { timeout: 15_000 });
    await expect(userRows(page)).toHaveCount(1);
    await userRows(page).first().getByRole("button", { name: "编辑" }).click();
    await expect(page.locator("#drawer-title")).toHaveText("编辑用户");
    await expect(page.locator("#user-account")).toBeDisabled();
    await page.locator("#user-name").fill("端到端改名");
    await page.locator('[role="dialog"] button[type=submit]').click();
    await expectToast(page, "用户信息已更新");
    await expect(userRows(page).first()).toContainText("端到端改名");

    // 停用后该行状态变为「停用」
    await openRowAction(page, 0, "停用账号");
    await page.getByRole("dialog").getByRole("button", { name: "停用账号" }).click();
    await expectToast(page, "已停用账号");
    await expect(userRows(page).first()).toContainText("停用");
  });

  test("角色页保存权限后刷新仍保持 25 / 50", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/system/roles?roleId=2");
    await expect(page.getByRole("heading", { name: "角色与权限", level: 1 })).toBeVisible();

    const matrix = page.locator('table[aria-label="功能权限矩阵"]');
    const target = matrix.getByRole("checkbox", { name: "派单配单 删除" });
    // 内置角色保存需二次确认（04-角色与权限.md §3.9）。
    async function savePermissions() {
      await page.getByRole("button", { name: "保存变更" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "确认保存" }).click();
      await expectToast(page, "权限已保存");
    }

    try {
      await expect(page.getByText("已授予 24 / 50 项功能权限")).toBeVisible();
      await expect(target).not.toBeChecked();
      await target.check();
      await expect(page.getByText("已授予 25 / 50 项功能权限")).toBeVisible();

      await savePermissions();

      await page.reload();
      await expect(page.getByText("已授予 25 / 50 项功能权限")).toBeVisible();
    } finally {
      // 无论断言是否失败都复原，避免数据库内置角色权限漂移污染后续用例与人工验收。
      await page.reload();
      await target.uncheck();
      await savePermissions();
      await expect(page.getByText("已授予 24 / 50 项功能权限")).toBeVisible();
    }
  });

  test("日志页可按模块筛选、查看详情 diff 并导出 CSV", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/system/audit");
    await expect(page.getByRole("heading", { name: "操作日志", level: 1 })).toBeVisible();
    await expect(page.getByText(/显示 1–9 条，共 [\d,]+ 条记录/)).toBeVisible();

    await page.getByRole("combobox", { name: "模块" }).selectOption({ label: "用户管理" });
    await page.getByRole("combobox", { name: "动作" }).selectOption({ label: "创建用户" });
    await page.getByRole("button", { name: "查询" }).click();
    await expect(page).toHaveURL(/module=%E7%94%A8%E6%88%B7%E7%AE%A1%E7%90%86/);
    await expect(page).toHaveURL(/action=user.create/);

    const rows = page.locator('div[aria-label="操作日志表格"] tbody tr');
    await expect(rows.first()).toContainText("创建用户");
    await rows.first().getByRole("button", { name: "查看" }).click();
    await expect(page.locator("#drawer-title")).toHaveText("日志详情");
    await expect(page.getByText("变更内容")).toBeVisible();
    // 抽屉头部有 aria-label="关闭" 的图标按钮，底部才是文案「关闭」，取后者。
    await page.getByRole("dialog").getByRole("button", { name: "关闭" }).last().click();
    await expect(page.locator("#drawer-title")).toHaveCount(0);

    const download = page.waitForEvent("download", { timeout: 90_000 });
    await page.getByRole("button", { name: "导出日志" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^audit_logs_.*\.csv$/);
  });
});
