import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiBaseUrl = (
  process.env.MINIAPP_API_BASE_URL ?? "http://127.0.0.1:8000/api/v1"
).replace(/\/+$/, "");
const target = resolve(root, "miniprogram/config/env.ts");

mkdirSync(dirname(target), { recursive: true });
writeFileSync(
  target,
  [
    "// 此文件由 scripts/gen-config.mjs 生成，请勿手动修改。",
    "// 真机调试/发布时必须通过 MINIAPP_API_BASE_URL 配置可访问地址，127.0.0.1 仅开发者工具可用。",
    `export const API_BASE_URL = ${JSON.stringify(apiBaseUrl)};`,
    "",
  ].join("\n"),
  "utf8",
);

console.log(`[gen-config] API_BASE_URL=${apiBaseUrl}`);
