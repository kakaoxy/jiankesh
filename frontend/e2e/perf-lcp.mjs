/**
 * 页面 LCP 测量（06-验收与发布.md §6.3：页面 LCP（本地）≤2.5s）。
 *
 * 本机无法安装 Lighthouse（沙箱禁止写 ~/Library/Caches），改用浏览器原生
 * `PerformanceObserver({type:"largest-contentful-paint"})` 在同一 Chrome 上取 LCP，
 * 与 Lighthouse 的 LCP 指标同源（均为浏览器上报值，不含 Lighthouse 的模拟网络整形）。
 *
 * 前置：后端 8000、前端 3000 已启动，且 `scripts/seed_demo_users.py` 已执行。
 * 用法：cd frontend && node e2e/perf-lcp.mjs [--out ../evidence/S6/lcp.json]
 */

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const BASE = "http://127.0.0.1:3000";
const ACCOUNT = "chenzx";
const PASSWORD = "Demo@12345";
const TARGET_MS = 2500;

const PAGES = [
  { name: "login", path: "/login" },
  { name: "users", path: "/system/users" },
  { name: "roles", path: "/system/roles?roleId=2" },
  { name: "audit", path: "/system/audit" },
];

const INIT_SCRIPT = `
window.__lcp = 0;
try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__lcp = entry.startTime;
  }).observe({ type: "largest-contentful-paint", buffered: true });
} catch (error) {
  window.__lcp = -1;
}
`;

function parseOut(argv) {
  const index = argv.indexOf("--out");
  return index >= 0 ? argv[index + 1] : "";
}

async function measure(page, url) {
  await page.goto(url, { waitUntil: "load" });
  // LCP 在页面稳定后不再变化；等待网络空闲再读，避免读到中间值。
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1200);
  return page.evaluate(() => window.__lcp ?? 0);
}

const out = parseOut(process.argv.slice(2));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.addInitScript(INIT_SCRIPT);
  await page.goto(`${BASE}/login`, { waitUntil: "load" });
  await page.fill("#login-account", ACCOUNT);
  await page.fill("#login-password", PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.click("button[type=submit]"),
  ]);

  for (const target of PAGES) {
    // 每个页面用独立 context，保证是冷导航（无 SPA 缓存与已水合路由）。
    const fresh = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: await context.storageState(),
    });
    const freshPage = await fresh.newPage();
    await freshPage.addInitScript(INIT_SCRIPT);
    const lcp = await measure(freshPage, `${BASE}${target.path}`);
    results.push({
      name: target.name,
      path: target.path,
      lcp_ms: Math.round(lcp),
      target_ms: TARGET_MS,
      ok: lcp > 0 && lcp <= TARGET_MS,
    });
    await fresh.close();
  }
  await context.close();
} finally {
  await browser.close();
}

const payload = { base: BASE, viewport: "1440x900", results };
console.log(JSON.stringify(payload, null, 2));
if (out) {
  const target = resolve(process.cwd(), out);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

const failed = results.filter((item) => !item.ok);
if (failed.length > 0) {
  console.error(`LCP 超目标：${failed.map((item) => `${item.name}=${item.lcp_ms}ms`).join(", ")}`);
  process.exitCode = 1;
}
