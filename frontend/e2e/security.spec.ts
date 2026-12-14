import { expect, test } from "./fixtures";

import { ACCOUNTS, login, loginAsAdmin, openRowAction, userRows } from "./helpers";

/**
 * S6 §6.1 ②：安全边界 E2E。
 * 覆盖 连续失败锁定、普通用户越权 403、重置密码后一次性密码 + 强制改密、开放重定向。
 */
test.describe("安全边界", () => {
  test("连续 5 次密码错误后账号被锁定，正确密码也无法登录", async ({ page }) => {
    const account = "demo36";
    await page.goto("/login");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await page.locator("#login-account").fill(account);
      await page.locator("#login-password").fill(`Wrong@${attempt}0000`);
      await page.locator("button[type=submit]").click();
      await expect(page.locator('[role="alert"]').first()).toBeVisible({ timeout: 15_000 });
    }
    await expect(page.locator('[role="alert"]').first()).toContainText("尝试次数过多");

    await page.locator("#login-password").fill(ACCOUNTS.admin.password);
    await page.locator("button[type=submit]").click();
    await expect(page.locator('[role="alert"]').first()).toContainText("尝试次数过多");
    await expect(page).toHaveURL(/\/login/);
  });

  test("无系统权限的销售账号访问 /system/roles 得到 403 页面而非空壳", async ({ page }) => {
    await login(page, ACCOUNTS.sales.account, ACCOUNTS.sales.password);
    await page.goto("/system/roles");
    await expect(page.getByText("无访问权限")).toBeVisible();
    await expect(page.getByText("当前账号无权访问该页面，请联系系统管理员调整角色与权限。")).toBeVisible();
    await expect(page.locator('table[aria-label="功能权限矩阵"]')).toHaveCount(0);
  });

  test("重置密码后临时密码可登录且被强制改密", async ({ page, browser }) => {
    await loginAsAdmin(page);
    // 直接带筛选条件进入，避免在页面水合完成前输入导致的偶发丢字（搜索交互由主链路用例覆盖）。
    await page.goto("/system/users?q=demo35");
    await expect(userRows(page)).toHaveCount(1);

    await openRowAction(page, 0, "重置密码");
    await page.getByRole("dialog").getByRole("button", { name: "重置密码" }).click();
    const code = page.locator('[role="dialog"] code');
    await expect(code).toBeVisible({ timeout: 15_000 });
    const temporary = (await code.innerText()).trim();
    expect(temporary.length).toBeGreaterThanOrEqual(8);

    // 新会话用临时密码登录：必须弹强制改密，且不能进入业务页。
    const fresh = await browser.newContext();
    const freshPage = await fresh.newPage();
    await freshPage.goto("/login");
    await freshPage.locator("#login-account").fill("demo35");
    await freshPage.locator("#login-password").fill(temporary);
    await freshPage.locator("button[type=submit]").click();

    await expect(freshPage.locator("#force-password-title")).toBeVisible({ timeout: 15_000 });
    await expect(freshPage).toHaveURL(/\/login/);
    await expect(freshPage.getByText("首次登录，请修改密码")).toBeVisible();

    // Esc 不能关闭强制改密弹窗。
    await freshPage.keyboard.press("Escape");
    await expect(freshPage.locator("#force-password-title")).toBeVisible();

    await freshPage.locator("#force-new-password").fill("Demo35@654321");
    await freshPage.locator("#force-confirm-password").fill("Demo35@654321");
    await freshPage.getByRole("dialog").getByRole("button", { name: "确认修改" }).click();
    await freshPage.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    await expect(freshPage.getByRole("heading", { name: "工作台", level: 1 })).toBeVisible();

    // 复原：用同一会话把密码改回演示密码，避免污染后续用例与人工验收。
    const restore = await freshPage.request.post("http://127.0.0.1:8000/api/v1/auth/change-password", {
      headers: { Origin: "http://127.0.0.1:3000" },
      data: { current_password: "Demo35@654321", new_password: ACCOUNTS.admin.password },
    });
    expect(restore.status()).toBe(200);
    await fresh.close();
  });

  test("returnTo 为协议相对地址时登录后回到站点首页", async ({ page }) => {
    await page.goto("/login?returnTo=%2F%2Fevil.com");
    await page.locator("#login-account").fill(ACCOUNTS.admin.account);
    await page.locator("#login-password").fill(ACCOUNTS.admin.password);
    await page.locator("button[type=submit]").click();
    await page.waitForURL("http://127.0.0.1:3000/", { timeout: 30_000 });
    expect(new URL(page.url()).host).toBe("127.0.0.1:3000");
  });

  test("微信绑定页免登录可访问（微信内置浏览器没有会话 Cookie）", async ({ page }) => {
    // 042：小程序 web-view 直达 /wx/bind，鉴权靠一次性票据；被预检重定向到 /login 则整条绑定链路中断。
    await page.goto("/wx/bind?ticket=ticket.1.9999999999.stub");
    await expect(page).toHaveURL(/\/wx\/bind/);
    await expect(page.getByRole("heading", { name: "微信报单提醒", level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "微信授权绑定" })).toBeVisible();

    // 微信授权回调 302 回跳的成功页同样免登录，否则员工在微信里看到的是登录页。
    await page.goto("/wx/bind?result=ok");
    await expect(page.getByText("微信绑定成功")).toBeVisible();
  });

  test("跨站 Origin 的写请求被拒绝（CSRF）", async ({ page, request }) => {
    await loginAsAdmin(page);
    const cookies = await page.context().cookies();
    const session = cookies.find((item) => item.name === "jk_session");
    expect(session).toBeDefined();

    const crossSite = await request.post("http://127.0.0.1:8000/api/v1/auth/logout", {
      headers: {
        Origin: "https://evil.example",
        cookie: `jk_session=${session?.value ?? ""}`,
      },
    });
    expect(crossSite.status()).toBe(403);
    expect((await crossSite.json()).code).toBe(40301);

    const sameSite = await request.post("http://127.0.0.1:8000/api/v1/auth/logout", {
      headers: {
        Origin: "http://127.0.0.1:3000",
        cookie: `jk_session=${session?.value ?? ""}`,
      },
    });
    expect(sameSite.status()).toBe(200);
  });

  test("安全响应头存在且无堆栈泄露", async ({ request }) => {
    const health = await request.get("http://127.0.0.1:8000/api/v1/health");
    expect(health.status()).toBe(200);
    const headers = health.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-request-id"]).toBeTruthy();

    const unauthorized = await request.get("http://127.0.0.1:8000/api/v1/users");
    expect(unauthorized.status()).toBe(401);
    const body = await unauthorized.text();
    expect(body).not.toContain("Traceback");
    expect(body).not.toContain("psycopg");
    expect(JSON.parse(body).code).toBe(40101);
  });

  test("退出登录后旧 Cookie 失效且无法回退到业务页", async ({ page }) => {
    await loginAsAdmin(page);
    await page.goto("/system/users");
    await expect(userRows(page)).toHaveCount(9);

    // 账号菜单只在顶栏（侧栏底部用户信息入口已移除），strict mode 同时守护唯一性。
    await page.getByRole("button", { name: /账号菜单/ }).click();
    await page.getByRole("menuitem", { name: "退出登录" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "退出登录" }).click();
    await page.waitForURL("**/login", { timeout: 30_000 });

    await page.goBack();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { name: "用户管理", level: 1 })).toHaveCount(0);
  });

  test("演示数据不含真实客户 PII", async ({ request, page }) => {
    await loginAsAdmin(page);
    const cookies = await page.context().cookies();
    const session = cookies.find((item) => item.name === "jk_session");

    const users = await request.get("http://127.0.0.1:8000/api/v1/users?page_size=100", {
      headers: { cookie: `jk_session=${session?.value ?? ""}` },
    });
    expect(users.status()).toBe(200);
    const payload = (await users.json()) as { items: { phone_masked: string; name: string }[] };
    expect(payload.items.length).toBeGreaterThanOrEqual(36);
    for (const item of payload.items) {
      // 手机号必须是脱敏形态，不能出现完整 11 位号码。
      expect(item.phone_masked).not.toMatch(/^\d{11}$/);
    }
  });
});
