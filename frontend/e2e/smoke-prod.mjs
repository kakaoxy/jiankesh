/**
 * 发布 smoke（06-验收与发布.md §8.2 第 6 步）。
 *
 * 对生产构建（`pnpm build` + `next start`）走一遍：登录 → 用户列表 → 角色页 → 日志页 → 退出，
 * 并检查会话 Cookie 属性与审计留痕。默认打 http://127.0.0.1:3100。
 *
 * 用法：
 *   cd frontend && node e2e/smoke-prod.mjs --base http://127.0.0.1:3100 \
 *     --out ../docs/To-do/003-用户与权限管理模块与登录页/evidence/S6
 */

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

function arg(name, fallback) {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
}

const BASE = arg("base", "http://127.0.0.1:3100");
const API = arg("api", "http://127.0.0.1:8000");
const OUT = resolve(
  process.cwd(),
  arg("out", "../docs/To-do/003-用户与权限管理模块与登录页/evidence/S6"),
);
const ACCOUNT = "chenzx";
const PASSWORD = "Demo@12345";

await mkdir(OUT, { recursive: true });

const steps = [];
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

function record(name, ok, detail) {
  steps.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

try {
  // 1. 登录
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-account", ACCOUNT);
  await page.fill("#login-password", PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.click("button[type=submit]"),
  ]);
  record("登录", true, page.url());

  const cookies = await context.cookies(BASE);
  const session = cookies.find((cookie) => cookie.name === "jk_session");
  record(
    "会话 Cookie 属性",
    Boolean(session && session.httpOnly && session.sameSite === "Lax"),
    session ? `httpOnly=${session.httpOnly} sameSite=${session.sameSite} secure=${session.secure}` : "缺失",
  );

  // 2. 用户列表
  await page.goto(`${BASE}/system/users`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "用户管理", level: 1 }).waitFor();
  const rows = await page.locator('div[aria-label="用户列表"] tbody tr').count();
  record("用户列表", rows === 9, `${rows} 行`);
  await page.screenshot({ path: join(OUT, "S6R-01-smoke-users.png") });

  // 3. 角色页
  await page.goto(`${BASE}/system/roles?roleId=2`, { waitUntil: "networkidle" });
  await page.getByRole("table", { name: "功能权限矩阵" }).waitFor();
  const matrix = await page.getByRole("table", { name: "功能权限矩阵" }).getByRole("row").count();
  record("角色页权限矩阵", matrix > 10, `${matrix} 行`);
  await page.screenshot({ path: join(OUT, "S6R-02-smoke-roles.png") });

  // 4. 日志页
  await page.goto(`${BASE}/system/audit`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "操作日志", level: 1 }).waitFor();
  const auditRows = await page.locator('div[aria-label="操作日志表格"] tbody tr').count();
  record("操作日志", auditRows > 0, `${auditRows} 行`);
  await page.screenshot({ path: join(OUT, "S6R-03-smoke-audit.png") });

  // 5. 审计留痕：刚才的登录必须已入库（用管理员接口查最近一条）
  const loginAudit = await page.evaluate(async () => {
    const response = await fetch("/api/v1/audit-logs?action=auth.login&page_size=1");
    return { status: response.status, body: await response.json() };
  });
  const firstLog = loginAudit.body?.items?.[0];
  record(
    "登录审计留痕",
    loginAudit.status === 200 && Boolean(firstLog),
    firstLog ? `${firstLog.action_code} · ${firstLog.actor?.name ?? "-"} · ${firstLog.occurred_at}` : JSON.stringify(loginAudit.body),
  );

  // 6. 退出
  await page.goto(`${BASE}/system/users`, { waitUntil: "networkidle" });
  await page.locator('button[aria-label^="账号菜单"]').first().click();
  await page.getByRole("menuitem", { name: "退出登录" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL(/\/login/, { timeout: 20_000 });
  const after = await context.cookies(BASE);
  record(
    "退出登录",
    !after.some((cookie) => cookie.name === "jk_session" && cookie.value),
    after.map((cookie) => `${cookie.name}=${cookie.value ? "***" : ""}`).join(",") || "无 Cookie",
  );

  await page.goto(`${BASE}/system/users`, { waitUntil: "networkidle" });
  record("退出后不可直接访问业务页", page.url().includes("/login"), page.url());

  // 后端健康检查
  const health = await page.request.get(`${API}/api/v1/health`);
  record("健康检查", health.status() === 200, (await health.text()).slice(0, 120));
} finally {
  await browser.close();
}

const failed = steps.filter((step) => !step.ok);
await writeFile(
  join(OUT, "S6R-04-smoke.json"),
  `${JSON.stringify({ base: BASE, api: API, steps, failed: failed.length }, null, 2)}\n`,
  "utf8",
);
console.log(`\n${steps.length - failed.length}/${steps.length} 通过`);
if (failed.length > 0) process.exitCode = 1;
