#!/usr/bin/env bash
# 开发环境一键启停脚本
#
# 架构：Docker 仅跑 PostgreSQL，后端 uvicorn --reload、前端 next dev 本机直跑，
# 代码改动自动热重载，无需重建镜像。up 模式启动前会执行 alembic upgrade head。
#
# 用法:
#   ./dev-start.sh            启动全部（db + backend + frontend）
#   ./dev-start.sh up         同上
#   ./dev-start.sh db         只启动数据库（前后端自己开终端跑）
#   ./dev-start.sh stop       停止数据库容器
#   ./dev-start.sh status     查看容器与端口状态
#   ./dev-start.sh logs       查看数据库日志
#   ./dev-start.sh down       停止并删除容器（保留数据卷）
#
# 环境变量:
#   BACKEND_PORT   后端端口，默认 8000
#   FRONTEND_PORT  前端端口，默认 3000
#   POSTGRES_PORT  数据库映射端口；未设置时优先读取根目录 .env，
#                  再读取 backend/.env 的 DATABASE_URL，最后默认 5432

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"

# 只读取指定 key，不 source 整个 .env，避免特殊字符或注释被 shell 解释。
read_env_var() {
  local key="$1"
  local file="${2:-}"
  [ -n "$file" ] && [ -f "$file" ] || return 0
  grep -E "^${key}=" "$file" 2>/dev/null | head -1 \
    | sed -E "s/^${key}=//; s/^\"//; s/\"$//; s/^'//; s/'$//" || true
}

# 密码可能包含 @ # 等字符，构造 URL 前先 percent-encode。
urlencode() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1], safe=""))' "$1"
  else
    printf '%s' "$1"
  fi
}

get_postgres_port() {
  local port="${POSTGRES_PORT:-}"
  if [ -z "$port" ]; then
    port="$(read_env_var POSTGRES_PORT .env)"
  fi
  if [ -z "$port" ] && [ -f backend/.env ]; then
    local database_url
    database_url="$(read_env_var DATABASE_URL backend/.env)"
    if [ -n "$database_url" ]; then
      port="$(printf '%s\n' "$database_url" \
        | sed -E 's#^.*@[^:]+:([0-9]+)/.*$#\1#')"
      case "$port" in
        *[!0-9]*|"") port="" ;;
      esac
    fi
  fi
  printf '%s\n' "${port:-5432}"
}

POSTGRES_PORT="$(get_postgres_port)"
POSTGRES_DB="${POSTGRES_DB:-$(read_env_var POSTGRES_DB .env)}"
POSTGRES_DB="${POSTGRES_DB:-jiankesh}"
POSTGRES_USER="${POSTGRES_USER:-$(read_env_var POSTGRES_USER .env)}"
POSTGRES_USER="${POSTGRES_USER:-jiankesh}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(read_env_var POSTGRES_PASSWORD .env)}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-jiankesh_dev}"

# 让 Docker Compose 与后端使用同一组数据库参数。
export POSTGRES_PORT POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD
POSTGRES_USER_ENC="$(urlencode "$POSTGRES_USER")"
POSTGRES_PASSWORD_ENC="$(urlencode "$POSTGRES_PASSWORD")"
POSTGRES_DB_ENC="$(urlencode "$POSTGRES_DB")"
export DATABASE_URL="postgresql+psycopg://${POSTGRES_USER_ENC}:${POSTGRES_PASSWORD_ENC}@127.0.0.1:${POSTGRES_PORT}/${POSTGRES_DB_ENC}"
if [ "$FRONTEND_PORT" != "3000" ]; then
  export CORS_ORIGINS="[\"http://localhost:${FRONTEND_PORT}\",\"http://127.0.0.1:${FRONTEND_PORT}\"]"
fi

# 本地请求绕过 HTTP 代理（Clash/V2Ray 等可能把 127.0.0.1 代理走）。
export NO_PROXY="127.0.0.1,localhost,0.0.0.0"
export no_proxy="$NO_PROXY"

check_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "❌ 未找到 docker 命令，请先安装 Docker Desktop 或 OrbStack"
    return 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "❌ Docker 守护进程未运行"
    echo "   请先启动 Docker Desktop / OrbStack，待其就绪后重试"
    return 1
  fi
  if ! docker compose version >/dev/null 2>&1; then
    echo "❌ 当前 Docker 未安装 Compose 插件"
    return 1
  fi
  return 0
}

check_port() {
  local port="$1"
  local name="$2"
  local pids
  pids="$(lsof -ti:"$port" 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "❌ 端口 $port ($name) 已被占用，PID: $(echo "$pids" | tr '\n' ' ')"
    echo "   请先终止该进程: kill $pids"
    return 1
  fi
  return 0
}

# 如果端口不是由本项目的 db 容器占用，则提前给出明确错误。
check_db_port() {
  if [ -n "$(docker compose ps -q db 2>/dev/null || true)" ]; then
    return 0
  fi
  local pids
  pids="$(lsof -ti:"$POSTGRES_PORT" 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "❌ 数据库端口 $POSTGRES_PORT 已被占用，PID: $(echo "$pids" | tr '\n' ' ')"
    echo "   请先停止占用进程，或设置 POSTGRES_PORT 使用其他端口"
    return 1
  fi
  return 0
}

start_db() {
  check_docker || return 1
  check_db_port || return 1

  echo "启动 PostgreSQL (Docker)..."
  if ! docker compose up -d db; then
    echo "❌ PostgreSQL 容器启动失败，请查看上方错误信息"
    return 1
  fi

  printf '等待 PostgreSQL 健康检查'
  local db_id status i
  for i in $(seq 1 30); do
    db_id="$(docker compose ps -q db 2>/dev/null || true)"
    if [ -n "$db_id" ]; then
      status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$db_id" 2>/dev/null || true)"
      if [ "$status" = "healthy" ]; then
        echo " ✅"
        echo "✅ PostgreSQL 已就绪: postgresql+psycopg://${POSTGRES_USER}:***@127.0.0.1:${POSTGRES_PORT}/${POSTGRES_DB}"
        return 0
      fi
    fi
    printf '.'
    sleep 1
  done
  echo ""
  echo "❌ PostgreSQL 未在 30 秒内就绪"
  docker compose logs --tail=30 db
  return 1
}

check_backend() {
  if [ ! -x backend/.venv/bin/uvicorn ]; then
    if ! command -v uv >/dev/null 2>&1; then
      echo "❌ backend/.venv 不存在，且未找到 uv；请先安装 uv"
      return 1
    fi
    echo "⚠️  backend/.venv 缺少 uvicorn，执行 uv sync..."
    (cd backend && uv sync)
  fi
}

migrate_db() {
  if [ ! -x backend/.venv/bin/alembic ]; then
    return 0
  fi
  echo "应用数据库迁移..."
  (cd backend && .venv/bin/alembic upgrade head)
}

check_frontend() {
  if ! command -v pnpm >/dev/null 2>&1; then
    echo "❌ 未找到 pnpm，请先安装 pnpm 9"
    return 1
  fi
  if [ ! -d frontend/node_modules ]; then
    echo "⚠️  frontend/node_modules 不存在，执行 pnpm install..."
    (cd frontend && pnpm install)
  fi
}

cleanup() {
  trap - EXIT INT TERM
  echo ""
  echo "停止前后端进程..."
  if [ -n "${BACKEND_PID:-}" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  if [ -n "${FRONTEND_PID:-}" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  wait "${BACKEND_PID:-}" "${FRONTEND_PID:-}" 2>/dev/null || true
  echo "数据库仍在运行，如需停止: ./dev-start.sh stop"
}

start_backend() {
  echo "启动后端: http://127.0.0.1:${BACKEND_PORT}"
  (cd backend && exec .venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port "$BACKEND_PORT") &
  BACKEND_PID=$!
}

start_frontend() {
  echo "启动前端: http://127.0.0.1:${FRONTEND_PORT}"
  (cd frontend && exec pnpm exec next dev --port "$FRONTEND_PORT") &
  FRONTEND_PID=$!
}

show_usage() {
  cat <<'EOF'
用法: ./dev-start.sh {up|db|stop|status|logs|down}

  up       启动全部（db + backend + frontend）— 默认
  db       只启动数据库
  stop     停止数据库容器
  status   查看容器与端口状态
  logs     查看数据库日志
  down     停止并删除容器（保留数据卷）
EOF
}

CMD="${1:-up}"
case "$CMD" in
  up|start)
    check_port "$BACKEND_PORT" "backend" || exit 1
    check_port "$FRONTEND_PORT" "frontend" || exit 1
    start_db || exit 1
    check_backend || exit 1
    migrate_db || exit 1
    check_frontend || exit 1

    echo ""
    echo "启动前后端（Ctrl+C 退出，数据库保留运行）..."
    trap cleanup EXIT INT TERM
    start_backend
    start_frontend
    wait
    ;;
  db)
    start_db || exit 1
    echo ""
    echo "数据库已启动，可在两个终端分别运行："
    echo "  cd backend && .venv/bin/uvicorn app.main:app --reload --port ${BACKEND_PORT}"
    echo "  cd frontend && pnpm exec next dev --port ${FRONTEND_PORT}"
    ;;
  stop)
    check_docker || exit 1
    echo "停止 PostgreSQL 容器..."
    docker compose stop db
    echo "✅ 已停止（本地前后端进程请用 Ctrl+C 终止）"
    ;;
  status|ps)
    check_docker || exit 1
    docker compose ps
    echo ""
    echo "本地端口占用:"
    for port in "$BACKEND_PORT" "$FRONTEND_PORT"; do
      if lsof -ti:"$port" >/dev/null 2>&1; then
        echo "  $port: 已占用 (PID: $(lsof -ti:"$port" | tr '\n' ' '))"
      else
        echo "  $port: 空闲"
      fi
    done
    ;;
  logs)
    check_docker || exit 1
    docker compose logs -f db
    ;;
  down)
    check_docker || exit 1
    echo "停止并删除 PostgreSQL 容器（保留数据卷）..."
    docker compose down
    echo "✅ 容器已删除，postgres_data 数据卷保留"
    ;;
  *)
    show_usage
    exit 1
    ;;
esac
