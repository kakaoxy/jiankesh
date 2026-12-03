#!/usr/bin/env bash
# 统一生成三端 API 类型：后端导出 OpenAPI → PC 前端 / 小程序生成 TypeScript 类型。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "[1/3] 导出后端 OpenAPI"
(cd "$ROOT_DIR/backend" && uv run python scripts/export_openapi.py)

echo "[2/3] 生成 PC 前端类型"
(cd "$ROOT_DIR/frontend" && pnpm gen:api)

echo "[3/3] 生成小程序类型"
(cd "$ROOT_DIR/miniapp" && pnpm gen:api)

echo "API 类型生成完成。"
