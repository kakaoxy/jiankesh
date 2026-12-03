/**
 * 暗色基线（06-验收与发布.md §3.2 V-13）。
 *
 * 给 4 个业务页与登录页加 `.dark` 类后截图，并量测关键区块的对比度
 * （正文/次要文字 vs 卡片底色），低于 4.5:1 记为问题。
 *
 * 前置：后端 8000、前端 3000 已启动。
 * 用法：cd frontend && node e2e/dark-baseline.mjs
 */

import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const BASE = "http://127.0.0.1:3000";
const ACCOUNT = "chenzx";
const PASSWORD = "Demo@12345";

const outDir = resolve(
  process.cwd(),
  process.argv.includes("--out")
    ? process.argv[process.argv.indexOf("--out") + 1]
    : "../docs/To-do/003-用户与权限管理模块与登录页/evidence/S6",
);
await mkdir(outDir, { recursive: true });

const PAGES = [
  { name: "users", path: "/system/users", heading: "用户管理" },
  { name: "roles", path: "/system/roles?roleId=2", table: "功能权限矩阵" },
  { name: "audit", path: "/system/audit", heading: "操作日志" },
];

/** 相对亮度（WCAG 2.1）。 */
function luminance([r, g, b]) {
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Number(((hi + 0.05) / (lo + 0.05)).toFixed(2));
}

function parseRgb(value) {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
  if (parts.length < 3) return null;
  if (parts.length >= 4 && parts[3] === 0) return null;
  return [parts[0], parts[1], parts[2]];
}

/** 取元素自身或最近不透明祖先的背景色。 */
const MEASURE = () => {
  const parse = (value) => {
    const match = value.match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1].split(/[,\s/]+/).filter(Boolean).map(Number);
    if (parts.length >= 4 && parts[3] === 0) return null;
    return [parts[0], parts[1], parts[2]];
  };
  const background = (element) => {
    let node = element;
    while (node) {
      const color = parse(getComputedStyle(node).backgroundColor);
      if (color) return color;
      node = node.parentElement;
    }
    return [65, 56, 48];
  };
  const pick = (selector) => {
    const element = document.querySelector(selector);
    if (!element) return null;
    const style = getComputedStyle(element);
    return {
      selector,
      text: (element.textContent ?? "").trim().slice(0, 24),
      color: style.color,
      size: style.fontSize,
      background: `rgb(${background(element).join(", ")})`,
    };
  };
  return {
    theme: document.documentElement.classList.contains("dark"),
    body: getComputedStyle(document.body).backgroundColor,
    samples: [
      pick("h1"),
      pick("p"),
      pick("table thead th"),
      pick("table tbody td"),
      pick("button"),
    ].filter(Boolean),
  };
};

const browser = await chromium.launch({ channel: "chrome", headless: true });
const results = [];
const findings = [];

function record(name, measure) {
  results.push({ name, ...measure });
  for (const sample of measure.samples) {
    const fg = parseRgb(sample.color);
    const bg = parseRgb(sample.background);
    if (fg && bg) {
      const ratio = contrast(fg, bg);
      if (ratio < 4.5) findings.push({ name, ...sample, ratio });
    }
  }
}

try {
  // 登录页：独立 context 只截图量测，不用于拿会话（加 .dark 后再提交会拿不到会话）。
  const darkLoginContext = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
  const darkLoginPage = await darkLoginContext.newPage();
  await darkLoginPage.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await darkLoginPage.getByRole("heading", { name: "登录工作台" }).waitFor();
  await darkLoginPage.evaluate(() => document.documentElement.classList.add("dark"));
  await darkLoginPage.waitForTimeout(300);
  await darkLoginPage.screenshot({ path: join(outDir, "S6D-login-dark-1440x1024.png") });
  record("login", await darkLoginPage.evaluate(MEASURE));
  await darkLoginContext.close();

  const loginContext = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
  const loginPage = await loginContext.newPage();
  await loginPage.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await loginPage.fill("#login-account", ACCOUNT);
  await loginPage.fill("#login-password", PASSWORD);
  await Promise.all([
    loginPage.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    loginPage.click("button[type=submit]"),
  ]);
  const storageState = await loginContext.storageState();
  await loginContext.close();

  for (const target of PAGES) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1024 },
      storageState,
    });
    const page = await context.newPage();
    await page.goto(`${BASE}${target.path}`, { waitUntil: "networkidle" });
    if (target.heading) {
      await page.getByRole("heading", { name: target.heading, level: 1 }).waitFor();
    } else {
      await page.getByRole("table", { name: target.table }).waitFor();
    }
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, `S6D-${target.name}-dark-1440x1024.png`) });
    const measure = await page.evaluate(MEASURE);
    results.push({ name: target.name, ...measure });
    for (const sample of measure.samples) {
      const fg = parseRgb(sample.color);
      const bg = parseRgb(sample.background);
      if (fg && bg) {
        const ratio = contrast(fg, bg);
        if (ratio < 4.5) findings.push({ name: target.name, ...sample, ratio });
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
}

const payload = { base: BASE, results, lowContrast: findings };
console.log(JSON.stringify(payload, null, 2));
await writeFile(
  join(outDir, "S6D-01-dark.json"),
  `${JSON.stringify(payload, null, 2)}\n`,
  "utf8",
);
if (findings.length > 0) {
  console.error(`对比度低于 4.5:1 的样本：${findings.length} 处`);
  process.exitCode = 1;
}
