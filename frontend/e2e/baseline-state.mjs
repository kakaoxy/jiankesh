/**
 * 生成冻结基线用的登录态（06-验收与发布.md §6.2 前置步骤）。
 *
 * 视觉/分页数字验收要求「248 条审计 / 36 用户」的冻结基线，但任何一次登录都会写一条
 * `auth.login` 审计，直接截图就会把总数变成 249。因此把「登录」与「冻结基线」拆开：
 *
 *   1. node e2e/baseline-state.mjs            # 登录一次，把会话存到 tmp/e2e-state.json
 *   2. cd ../backend && ./.venv/bin/python -m scripts.freeze_demo_baseline
 *   3. node e2e/visual-baseline.mjs --storage ../tmp/e2e-state.json
 *
 * 第 3 步复用第 1 步的会话，不再产生新的登录日志，页面数字才与画板一致。
 */

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const BASE = "http://127.0.0.1:3000";
const ACCOUNT = "chenzx";
const PASSWORD = "Demo@12345";

const argv = process.argv.slice(2);
const index = argv.indexOf("--out");
const out = resolve(process.cwd(), index >= 0 ? argv[index + 1] : "../tmp/e2e-state.json");

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#login-account", ACCOUNT);
  await page.fill("#login-password", PASSWORD);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.click("button[type=submit]"),
  ]);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(await context.storageState(), null, 2), "utf8");
  console.log(`登录态已保存：${out}`);
} finally {
  await browser.close();
}
