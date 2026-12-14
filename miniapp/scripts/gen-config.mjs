import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = resolve(root, "miniprogram/config/env.ts");

// 三档默认地址（见 docs/To-do/034）：develop 走本机，体验版/正式版走生产 HTTPS 入口。
const DEFAULTS = {
  develop: "http://127.0.0.1:8000/api/v1",
  trial: "https://jiankesh.net/api/v1",
  release: "https://jiankesh.net/api/v1",
};

// develop 兼容旧变量 MINIAPP_API_BASE_URL，历史脚本与文档不必同步改。
const ENV_KEYS = {
  develop: ["MINIAPP_API_BASE_URL_DEVELOP", "MINIAPP_API_BASE_URL"],
  trial: ["MINIAPP_API_BASE_URL_TRIAL"],
  release: ["MINIAPP_API_BASE_URL_RELEASE"],
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "0.0.0.0", "::1", "[::1]"]);

function fail(message) {
  console.error(`[gen-config] ${message}`);
  process.exit(1);
}

function pickOverride(envVersion) {
  for (const key of ENV_KEYS[envVersion]) {
    const value = process.env[key];
    if (value && value.trim()) {
      return { key, value: value.trim() };
    }
  }
  return null;
}

function normalize(envVersion) {
  const override = pickOverride(envVersion);
  const raw = (override ? override.value : DEFAULTS[envVersion]).replace(/\/+$/, "");
  const source = override ? override.key : "默认值";
  let url;
  try {
    url = new URL(raw);
  } catch {
    fail(`${source} 不是合法 URL：${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail(`${source} 只支持 http/https：${raw}`);
  }
  if (url.search || url.hash) {
    fail(`${source} 不允许带查询串或锚点：${raw}`);
  }
  if (envVersion !== "develop") {
    if (url.protocol !== "https:") {
      fail(`${source} 必须为 HTTPS（微信合法域名要求）：${raw}`);
    }
    if (LOOPBACK_HOSTS.has(url.hostname)) {
      fail(`${source} 不能使用本机地址（真机与体验版不可达）：${raw}`);
    }
  }
  return { url: raw, source };
}

const entries = Object.keys(DEFAULTS).map((envVersion) => [envVersion, normalize(envVersion)]);

mkdirSync(dirname(target), { recursive: true });
writeFileSync(
  target,
  [
    "// 此文件由 scripts/gen-config.mjs 生成，请勿手动修改。",
    "// 地址按微信小程序环境版本选择：develop=开发者工具/真机调试，trial=体验版，release=正式版。",
    "// 体验版/正式版必须为 HTTPS，且已在微信公众平台配置为 request/uploadFile/downloadFile 合法域名。",
    "// 真机调试接局域网后端：MINIAPP_API_BASE_URL=http://192.168.x.x:8000/api/v1 pnpm gen:config",
    "export const API_BASE_URLS = {",
    ...entries.map(([envVersion, { url }]) => `  ${envVersion}: ${JSON.stringify(url)},`),
    "} as const;",
    "",
    "export type MiniProgramEnvVersion = keyof typeof API_BASE_URLS;",
    "",
  ].join("\n"),
  "utf8",
);

console.log(`[gen-config] ${target}`);
for (const [envVersion, { url, source }] of entries) {
  console.log(`  ${envVersion.padEnd(7)} ${url}  (${source})`);
}
