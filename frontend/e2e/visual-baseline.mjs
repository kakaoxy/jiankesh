/**
 * 视觉基线截图（06-验收与发布.md §3.1）。
 *
 * 按 §3.1 的视口矩阵逐页截图，供人工对照 5 张画板复核；同时测量页面级横向溢出
 * （V-12：除表格内部滚动外不得出现 `scrollWidth > clientWidth`）。
 *
 * 前置：后端 8000、前端 3000 已启动，`scripts/seed_demo_users.py` 已执行。
 * 用法（需要「248 条 / 36 人」的冻结基线数字时，先按 baseline-state.mjs 的说明准备会话）：
 *   node e2e/baseline-state.mjs
 *   cd ../backend && ./.venv/bin/python -m scripts.freeze_demo_baseline
 *   cd ../frontend && node e2e/visual-baseline.mjs --storage ../tmp/e2e-state.json --out <dir>
 */

import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const BASE = "http://127.0.0.1:3000";
const ACCOUNT = "chenzx";
const PASSWORD = "Demo@12345";

const VIEWPORTS = [
  { key: "1440x1024", width: 1440, height: 1024 },
  { key: "1280x800", width: 1280, height: 800 },
  { key: "960x800", width: 960, height: 800 },
  { key: "900x900", width: 900, height: 900 },
  { key: "640x900", width: 640, height: 900 },
];

const LOGIN_VIEWPORTS = [
  { key: "1440x900", width: 1440, height: 900 },
  { key: "1024x768", width: 1024, height: 768 },
  { key: "390x844", width: 390, height: 844 },
];

const PAGES = [
  { name: "users", path: "/system/users", heading: "用户管理" },
  { name: "users-create", path: "/system/users?drawer=create", dialog: "新建用户" },
  { name: "roles", path: "/system/roles?roleId=2", table: "功能权限矩阵" },
  { name: "audit", path: "/system/audit", heading: "操作日志" },
];

function parseArg(name, fallback = "") {
  const argv = process.argv.slice(2);
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : fallback;
}

const storageArg = parseArg("storage");
const outDir = resolve(
  process.cwd(),
  parseArg(
    "out",
    "../docs/To-do/003-用户与权限管理模块与登录页/evidence/S6",
  ),
);
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ channel: "chrome", headless: true });
const findings = [];
const shots = [];

async function capture(page, name, viewportKey) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    const overflowPx = doc.scrollWidth - doc.clientWidth;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, overflowPx };
  });
  const file = join(outDir, `S6V-${name}-${viewportKey}.png`);
  await page.screenshot({ path: file, fullPage: false });
  shots.push({ name, viewport: viewportKey, file: file.split("/evidence/")[1] });
  if (overflow.overflowPx > 1) {
    findings.push({ name, viewport: viewportKey, ...overflow });
  }
}

try {
  // 登录页：不需要会话，单独三个视口。
  for (const viewport of LOGIN_VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "登录工作台" }).waitFor();
    await capture(page, "login", viewport.key);
    await context.close();
  }

  // 业务页：优先复用 --storage 的会话（不产生新登录日志），否则现登录一次。
  let storageState;
  if (storageArg) {
    storageState = JSON.parse(await readFile(resolve(process.cwd(), storageArg), "utf8"));
  } else {
    const loginContext = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
    const loginPage = await loginContext.newPage();
    await loginPage.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await loginPage.fill("#login-account", ACCOUNT);
    await loginPage.fill("#login-password", PASSWORD);
    await Promise.all([
      loginPage.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
      loginPage.click("button[type=submit]"),
    ]);
    storageState = await loginContext.storageState();
    await loginContext.close();
  }

  for (const target of PAGES) {
    for (const viewport of VIEWPORTS) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        storageState,
      });
      const page = await context.newPage();
      await page.goto(`${BASE}${target.path}`, { waitUntil: "networkidle" });
      if (target.heading) {
        await page
          .getByRole("heading", { name: target.heading, level: 1 })
          .waitFor({ timeout: 20_000 });
      } else if (target.dialog) {
        await page
          .getByRole("dialog")
          .getByRole("heading", { name: target.dialog })
          .waitFor({ timeout: 20_000 });
      } else {
        await page.getByRole("table", { name: target.table }).waitFor({ timeout: 20_000 });
      }
      await page.waitForTimeout(300);
      await capture(page, target.name, viewport.key);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

const payload = { base: BASE, deviceScaleFactor: 1, shots, overflow: findings };
console.log(JSON.stringify(payload, null, 2));
await writeFile(join(outDir, "S6V-01-shots.json"), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
if (findings.length > 0) {
  console.error(`检测到页面级横向溢出：${JSON.stringify(findings)}`);
  process.exitCode = 1;
}
