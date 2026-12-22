#!/usr/bin/env bash
#
# 服务器端部署脚本：由 deploy-local.sh scp 到目标目录后以 root 执行。
# 不依赖 git，也不硬编码项目路径（路径 = 本脚本所在目录）。
#
# 流程：磁盘预检 -> 数据库备份 -> 加载镜像 -> 迁移 -> 初始管理员 -> 启动/健康检查 -> 冒烟
#
set -Eeuo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$PROJECT_DIR"

COMPOSE_FILE="docker-compose.prod.yml"
ENV_FILE=".env"
HEALTH_TIMEOUT=180
DB_TIMEOUT=90
FRONTEND_TIMEOUT=180
BACKUP_DIR="$PROJECT_DIR/backups"
BACKUP_RETENTION=7
LATEST_BACKUP=""
DISK_THRESHOLD=90

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[server]${NC} $*"; }
warn() { echo -e "${YELLOW}[server]${NC} $*" >&2; }
fail() { echo -e "${RED}[server]${NC} $*" >&2; exit 1; }

# 失败时也清理上传的镜像包，避免残留几十/几百 MB 占满小磁盘。
trap 'rm -f "$PROJECT_DIR"/jiankesh-*.tar.gz' EXIT
# 同一时间只允许一个部署流程（迁移 + 重建容器不能交错）。
exec 9>"$PROJECT_DIR/.deploy.lock"
flock -n 9 || fail "已有部署正在进行（$PROJECT_DIR/.deploy.lock）"

umask 077

[ "$(id -u)" -eq 0 ] || fail "请以 root 运行（备份与 uploads 属主需要 root 权限）"
[ -f "$COMPOSE_FILE" ] || fail "找不到 $PROJECT_DIR/$COMPOSE_FILE"
[ -f "$ENV_FILE" ] || fail "找不到 $PROJECT_DIR/${ENV_FILE}（首次部署应由 deploy-local.sh 上传）"

for cmd in docker gzip gunzip curl; do
    command -v "$cmd" >/dev/null 2>&1 || fail "命令 $cmd 未找到"
done
docker compose version >/dev/null 2>&1 || fail "docker compose 不可用"

chmod 600 "$ENV_FILE" 2>/dev/null || true

# 读取 .env 中的单值（不 source，避免密码中的特殊字符被 shell 解释）
env_value() {
    local key="$1" default="${2-}" line
    line="$(grep -E "^[[:space:]]*${key}=" "$ENV_FILE" | tail -n 1 || true)"
    [ -n "$line" ] || { printf '%s' "$default"; return 0; }
    line="${line#*=}"
    line="${line%$'\r'}"
    printf '%s' "$line"
}

for key in POSTGRES_DB POSTGRES_USER POSTGRES_PASSWORD AUTH_HMAC_SECRET APP_ORIGIN \
    INITIAL_ADMIN_ACCOUNT INITIAL_ADMIN_PASSWORD INITIAL_ADMIN_NAME INITIAL_ADMIN_PHONE; do
    value="$(env_value "$key" "")"
    [ -n "$value" ] || fail "$ENV_FILE 缺少 $key"
    [ "$value" != "CHANGE_ME" ] || fail "$ENV_FILE 中 $key 仍是 CHANGE_ME"
done

# 密码会被原样拼进 DATABASE_URL，限制字符集避免 @ : / % 等破坏连接串。
for key in POSTGRES_USER POSTGRES_PASSWORD; do
    value="$(env_value "$key" "")"
    [[ "$value" =~ ^[A-Za-z0-9._~-]+$ ]] || fail "$key 只能包含字母、数字和 . _ ~ -"
done

AUTH_HMAC_SECRET="$(env_value AUTH_HMAC_SECRET "")"
[ ${#AUTH_HMAC_SECRET} -ge 32 ] || fail "AUTH_HMAC_SECRET 长度不足 32 字符"
if [ "$AUTH_HMAC_SECRET" = "jiankesh-local-auth-hmac" ]; then
    fail "AUTH_HMAC_SECRET 不能使用开发默认值"
fi

FRONTEND_PORT="$(env_value FRONTEND_PORT "3000")"
[[ "$FRONTEND_PORT" =~ ^[0-9]+$ ]] && [ "$FRONTEND_PORT" -ge 1 ] && [ "$FRONTEND_PORT" -le 65535 ] \
    || fail "FRONTEND_PORT 非法: $FRONTEND_PORT"

APP_ORIGIN="$(env_value APP_ORIGIN "")"
[[ "$APP_ORIGIN" =~ ^https?:// ]] || fail "APP_ORIGIN 必须以 http:// 或 https:// 开头"
# 生产校验在 backend/app/core/config.py 中按 ENVIRONMENT=production 生效，漏配会静默降级。
[ "$(env_value ENVIRONMENT "")" = "production" ] \
    || fail "$ENV_FILE 必须设置 ENVIRONMENT=production（否则跳过生产安全校验）"
[ "$(env_value COOKIE_SECURE "")" = "true" ] \
    || fail "$ENV_FILE 必须设置 COOKIE_SECURE=true（生产会话仅走 HTTPS）"
[[ "$APP_ORIGIN" == https://* ]] || fail "生产 APP_ORIGIN 必须为 https://（先完成域名与证书配置）"
case "$(env_value CORS_ORIGINS "")" in
    *"$APP_ORIGIN"*) ;;
    *) fail "CORS_ORIGINS 必须包含 APP_ORIGIN=$APP_ORIGIN" ;;
esac

# 生产附件强制 OSS：与后端启动校验保持一致，避免容器起来后才发现缺配置。
ATTACHMENT_BACKEND="$(env_value ORDER_ATTACHMENT_BACKEND "")"
[ "$ATTACHMENT_BACKEND" = "oss" ] \
    || fail "$ENV_FILE 必须设置 ORDER_ATTACHMENT_BACKEND=oss（生产附件禁止落本地磁盘）"
for key in OSS_ENDPOINT OSS_BUCKET OSS_ACCESS_KEY_ID OSS_ACCESS_KEY_SECRET; do
    value="$(env_value "$key" "")"
    [ -n "$value" ] || fail "$ENV_FILE 缺少 $key"
    [ "$value" != "CHANGE_ME" ] || fail "$ENV_FILE 中 $key 仍是 CHANGE_ME"
done
OSS_ENDPOINT="$(env_value OSS_ENDPOINT "")"
[[ "$OSS_ENDPOINT" == https://* ]] || fail "OSS_ENDPOINT 必须以 https:// 开头"
OSS_BUCKET="$(env_value OSS_BUCKET "")"
case "$OSS_ENDPOINT" in
    *"//$OSS_BUCKET."*) fail "OSS_ENDPOINT 只填地域域名，不要包含 bucket 名称" ;;
esac
case "$(env_value OSS_ATTACHMENT_PREFIX "order-attachments")" in
    *..*) fail "OSS_ATTACHMENT_PREFIX 不能包含 .." ;;
esac

case "$(uname -m)" in
    x86_64|amd64) ;;
    *) fail "服务器架构 $(uname -m) 与镜像（linux/amd64）不一致" ;;
esac

# 磁盘空间预检
DISK_USAGE="$(df / | awk 'NR==2 {print $5}' | tr -d '%')"
[ -n "$DISK_USAGE" ] || fail "无法读取磁盘使用率"
[ "$DISK_USAGE" -lt "$DISK_THRESHOLD" ] \
    || fail "根分区使用率 ${DISK_USAGE}% 已达阈值 ${DISK_THRESHOLD}%，请先清理磁盘"
log "磁盘使用率 ${DISK_USAGE}%（阈值 ${DISK_THRESHOLD}%）"

log "校验 compose 配置..."
docker compose -f "$COMPOSE_FILE" config -q || fail "compose 配置校验失败"

# 准备目录：
# - data/audit-exports 挂给容器 uid=1001，需要可写
# - backups 只存 root 产出的全库明文备份，保持 root:root 700
# - backups/daily 是每日邮件备份的本地副本（需求 065），与部署备份分目录
# - data/alert 是指标巡检状态（需求 066），backend 容器 uid=1001 需要可写
# - logs 放 backup-mail.log / alert-check.log，root:root 700
mkdir -p "$PROJECT_DIR/data/audit-exports" "$PROJECT_DIR/data/alert" \
    "$BACKUP_DIR" "$BACKUP_DIR/daily" "$PROJECT_DIR/logs"
chown -R 1001:1001 "$PROJECT_DIR/data/audit-exports" "$PROJECT_DIR/data/alert"
chmod 700 "$PROJECT_DIR/data/audit-exports" "$PROJECT_DIR/data/alert" \
    "$BACKUP_DIR" "$BACKUP_DIR/daily" "$PROJECT_DIR/logs"

wait_healthy() {
    local service="$1" timeout="$2" elapsed=0 status cid
    while [ "$elapsed" -lt "$timeout" ]; do
        cid="$(docker compose -f "$COMPOSE_FILE" ps -q "$service" 2>/dev/null || true)"
        if [ -n "$cid" ]; then
            status="$(docker inspect \
                -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' \
                "$cid" 2>/dev/null || echo unknown)"
            case "$status" in
                healthy)
                    log "✅ $service 健康（${elapsed}s）"
                    return 0
                    ;;
                unhealthy)
                    docker compose -f "$COMPOSE_FILE" logs --tail=80 "$service" || true
                    fail "$service 状态 unhealthy"
                    ;;
            esac
        fi
        sleep 3
        elapsed=$((elapsed + 3))
    done
    docker compose -f "$COMPOSE_FILE" logs --tail=80 "$service" || true
    fail "等待 $service 健康超时（${timeout}s）"
}

# ---------- 启动 db 并等待健康 ----------
# compose 项目名固定为 jiankesh，数据卷名为 jiankesh_pgdata；启动前判断是否首次部署
DB_VOLUME_EXISTS=0
if docker volume inspect jiankesh_pgdata >/dev/null 2>&1; then
    DB_VOLUME_EXISTS=1
fi

log "启动 db..."
docker compose -f "$COMPOSE_FILE" up -d db || fail "db 启动失败（检查服务器能否拉取 postgres:16-alpine）"
wait_healthy db "$DB_TIMEOUT"

# ---------- 数据库备份 ----------
backup_database() {
    local backup_file tmp_file size count
    backup_file="$BACKUP_DIR/backup_$(date +%Y%m%d_%H%M%S).sql.gz"
    tmp_file="$(mktemp "$BACKUP_DIR/.backup_XXXXXXXX.sql.gz")"

    log "备份数据库到 $backup_file ..."
    if ! docker compose -f "$COMPOSE_FILE" exec -T db \
        sh -c 'pg_dump --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
        | gzip > "$tmp_file"; then
        rm -f "$tmp_file"
        fail "数据库备份失败，已中止部署"
    fi

    if [ ! -s "$tmp_file" ] || ! gzip -t "$tmp_file" 2>/dev/null; then
        rm -f "$tmp_file"
        fail "数据库备份为空或 gzip 校验失败，已中止部署"
    fi
    if ! (set +o pipefail; gzip -dc "$tmp_file" | head -n 5 | grep -q '^-- PostgreSQL database dump'); then
        rm -f "$tmp_file"
        fail "备份内容不是有效的 PostgreSQL dump，已中止部署"
    fi

    chmod 600 "$tmp_file"
    mv -f "$tmp_file" "$backup_file"
    chown root:root "$backup_file"
    size="$(du -h "$backup_file" | cut -f1)"
    log "✅ 数据库备份完成：$backup_file ($size)"
    LATEST_BACKUP="$backup_file"

    count="$(find "$BACKUP_DIR" -maxdepth 1 -name 'backup_*.sql.gz' -type f | wc -l | tr -d ' ')"
    if [ "$count" -gt "$BACKUP_RETENTION" ]; then
        find "$BACKUP_DIR" -maxdepth 1 -name 'backup_*.sql.gz' -type f -printf '%T@ %p\n' \
            | sort -rn \
            | tail -n +"$((BACKUP_RETENTION + 1))" \
            | cut -d' ' -f2- \
            | xargs -r rm -f
        log "清理了 $((count - BACKUP_RETENTION)) 份旧备份"
    fi
}

if [ "$DB_VOLUME_EXISTS" = "1" ]; then
    backup_database
else
    warn "首次部署（未发现 jiankesh_pgdata 数据卷），跳过数据库备份"
fi

# ---------- 加载镜像 ----------
load_image() {
    local image="$1" tar_file="$2" arch
    [ -f "$PROJECT_DIR/$tar_file" ] || fail "找不到 ${tar_file}，请确认本地传输完成"
    log "加载 $image ..."
    gunzip -c "$PROJECT_DIR/$tar_file" | docker load || fail "$image 加载失败"
    arch="$(docker image inspect -f '{{.Architecture}}' "$image" 2>/dev/null || true)"
    [ "$arch" = "amd64" ] || fail "$image 架构为 ${arch:-未知}，需要 amd64"
}

load_image "jiankesh-backend:prod" "jiankesh-backend.tar.gz"
load_image "jiankesh-frontend:prod" "jiankesh-frontend.tar.gz"

# ---------- 数据库迁移（在启动新 backend 前执行） ----------
log "执行数据库迁移..."
if ! docker compose -f "$COMPOSE_FILE" run --rm --no-deps backend alembic upgrade head; then
    fail "数据库迁移失败，已中止；备份：${LATEST_BACKUP:-无}"
fi

# ---------- 初始管理员（幂等：已存在则只确保 admin 角色） ----------
log "确保初始管理员存在..."
if ! docker compose -f "$COMPOSE_FILE" run --rm --no-deps backend python scripts/create_admin.py; then
    fail "初始管理员创建失败；请检查服务器 .env 中 INITIAL_ADMIN_* 配置后重跑"
fi

# ---------- 启动 backend ----------
log "启动 backend..."
docker compose -f "$COMPOSE_FILE" up -d --force-recreate --no-build backend \
    || fail "backend 启动失败"
wait_healthy backend "$HEALTH_TIMEOUT"

# ---------- 启动 frontend ----------
log "启动 frontend..."
docker compose -f "$COMPOSE_FILE" up -d --force-recreate --no-build frontend \
    || fail "frontend 启动失败"
wait_healthy frontend "$FRONTEND_TIMEOUT"

# ---------- 冒烟检查（经前端 rewrites 访问后端） ----------
BASE_URL="http://127.0.0.1:${FRONTEND_PORT}"
log "冒烟检查 $BASE_URL ..."
curl -fsS --max-time 10 "$BASE_URL/api/v1/health" >/dev/null \
    || fail "经前端访问 /api/v1/health 失败"
curl -fsS --max-time 10 "$BASE_URL/login" >/dev/null \
    || fail "前端 /login 不可访问"
log "✅ 冒烟检查通过"

# ---------- 生产运维定时器（需求 065 每日备份 + 066 指标巡检告警）----------
# 缺 backup/.env.backup-mail 时安装器只告警并跳过，不阻断部署；绝不静默装一个必然失败的任务。
log "安装生产运维定时器：每日备份 + 指标巡检告警（缺配置会跳过）..."
OPS_TIMER_STATUS=0
bash "$PROJECT_DIR/backup/install-timers.sh" || OPS_TIMER_STATUS=$?
case "$OPS_TIMER_STATUS" in
    0) log "✅ 运维定时器已启用（备份 23:30 / 巡检每 5 分钟；见 journalctl -u jiankesh-backup-mail.service、-u jiankesh-alert-check.service）" ;;
    3) warn "⚠️ 运维定时器未启用：缺少 $PROJECT_DIR/backup/.env.backup-mail（模板见 deploy/backup/.env.backup-mail.example）" ;;
    *) warn "⚠️ 运维定时器安装失败（退出码 $OPS_TIMER_STATUS），部署继续；请查看上面的输出" ;;
esac

# ---------- 清理 ----------
log "清理镜像包与悬挂镜像..."
rm -f "$PROJECT_DIR/jiankesh-backend.tar.gz" "$PROJECT_DIR/jiankesh-frontend.tar.gz"
docker image prune -f >/dev/null 2>&1 || true

log "当前容器状态："
docker compose -f "$COMPOSE_FILE" ps

log "🎉 服务器端部署完成：$APP_ORIGIN"
