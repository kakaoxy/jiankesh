#!/usr/bin/env bash
# 使用项目 .env 中的 DEPLOY_* 配置连接阿里云 ECS。
# 用法：./scripts/ssh-ecs.sh [远程命令...]；不传命令时进入交互式 shell。
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/.env}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "缺少 $ENV_FILE，请先复制 .env.example 为 .env 并填写。" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

: "${DEPLOY_HOST:?DEPLOY_HOST 未配置}"
: "${DEPLOY_USER:?DEPLOY_USER 未配置}"
: "${DEPLOY_PORT:=22}"
: "${DEPLOY_SSH_KEY_PATH:?DEPLOY_SSH_KEY_PATH 未配置}"

if [[ ! -f "$DEPLOY_SSH_KEY_PATH" ]]; then
  echo "私钥不存在：$DEPLOY_SSH_KEY_PATH" >&2
  exit 1
fi

exec ssh -i "$DEPLOY_SSH_KEY_PATH" -p "$DEPLOY_PORT" -o IdentitiesOnly=yes "$DEPLOY_USER@$DEPLOY_HOST" "$@"
