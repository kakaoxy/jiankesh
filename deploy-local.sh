#!/usr/bin/env bash
#
# 本地一键部署：构建 amd64 镜像 -> 打包传输 -> 触发服务器端部署。
#
# 依赖：
#   - 本地 .env 中的 DEPLOY_HOST / DEPLOY_USER / DEPLOY_PORT / DEPLOY_SSH_KEY_PATH
#   - 生产运行配置 .env.production（首次运行会自动生成）
#   - 服务器已安装 Docker + Docker Compose，SSH 可免密登录
#
# 常用覆盖项：
#   SYNC_ENV=1 ./deploy-local.sh      # 用本地 .env.production 覆盖服务器 .env
#   NO_CACHE=1 ./deploy-local.sh      # 不使用 Docker 构建缓存
#   FRONTEND_PORT=3000 ./deploy-local.sh
#   DEPLOY_PUBLIC_ORIGIN=https://jiankesh.net ./deploy-local.sh # 首次生成 .env.production 时指定对外 origin
#   DEPLOY_STRICT_HOST_KEY_CHECKING=accept-new ./deploy-local.sh # 明确接受首次出现的主机指纹（默认 yes）
#
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# ---------- 输出 ----------
log()  { printf '\033[1;32m[deploy]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[deploy]\033[0m %s\n' "$*" >&2; }
fail() { printf '\033[1;31m[deploy]\033[0m %s\n' "$*" >&2; exit 1; }

# ---------- 读取本地部署目标 ----------
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-$ROOT_DIR/.env}"
if [ -f "$DEPLOY_ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$DEPLOY_ENV_FILE"
    set +a
else
    fail "缺少 ${DEPLOY_ENV_FILE}（需要 DEPLOY_HOST 等部署变量）"
fi

DEPLOY_HOST="${DEPLOY_HOST:-}"
DEPLOY_USER="${DEPLOY_USER:-root}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
DEPLOY_PATH="${DEPLOY_PATH:-/root/jiankesh}"
DEPLOY_SSH_KEY_PATH="${DEPLOY_SSH_KEY_PATH:-}"
SYNC_ENV="${SYNC_ENV:-0}"
NO_CACHE="${NO_CACHE:-0}"
FRONTEND_PORT="${FRONTEND_PORT:-3000}"
DEPLOY_STRICT_HOST_KEY_CHECKING="${DEPLOY_STRICT_HOST_KEY_CHECKING:-yes}"
PROD_ENV_FILE="${PROD_ENV_FILE:-$ROOT_DIR/.env.production}"

[ -n "$DEPLOY_HOST" ] || fail "请在 .env 中设置 DEPLOY_HOST（服务器公网 IP）"
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9.-]+$ ]] || fail "DEPLOY_HOST 含非法字符: $DEPLOY_HOST"
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || fail "DEPLOY_USER 含非法字符: $DEPLOY_USER"
[[ "$DEPLOY_PORT" =~ ^[0-9]+$ ]] || fail "DEPLOY_PORT 必须是数字: $DEPLOY_PORT"
[[ "$DEPLOY_PATH" =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "DEPLOY_PATH 必须是不含空格的绝对路径: $DEPLOY_PATH"
[[ "$FRONTEND_PORT" =~ ^[0-9]+$ ]] && [ "$FRONTEND_PORT" -ge 1 ] && [ "$FRONTEND_PORT" -le 65535 ] \
    || fail "FRONTEND_PORT 非法: $FRONTEND_PORT"

if [ -n "$DEPLOY_SSH_KEY_PATH" ]; then
    case "$DEPLOY_SSH_KEY_PATH" in
        "~/"*) DEPLOY_SSH_KEY_PATH="$HOME/${DEPLOY_SSH_KEY_PATH#\~/}" ;;
    esac
    [ -f "$DEPLOY_SSH_KEY_PATH" ] || fail "SSH 私钥不存在: $DEPLOY_SSH_KEY_PATH"
fi

# 默认严格校验主机指纹：首次部署前先人工执行 ssh-keyscan 并核对指纹。
# 仅当明确接受首次出现的主机时才允许 accept-new。
case "$DEPLOY_STRICT_HOST_KEY_CHECKING" in
    yes|accept-new) ;;
    *) fail "DEPLOY_STRICT_HOST_KEY_CHECKING 只能是 yes 或 accept-new" ;;
esac

SSH_OPTS=(
    -p "$DEPLOY_PORT"
    -o BatchMode=yes
    -o ConnectTimeout=15
    -o ServerAliveInterval=15
    -o StrictHostKeyChecking="$DEPLOY_STRICT_HOST_KEY_CHECKING"
)
SCP_OPTS=(
    -P "$DEPLOY_PORT"
    -o BatchMode=yes
    -o ConnectTimeout=15
    -o StrictHostKeyChecking="$DEPLOY_STRICT_HOST_KEY_CHECKING"
)
if [ -n "$DEPLOY_SSH_KEY_PATH" ]; then
    SSH_OPTS+=(-i "$DEPLOY_SSH_KEY_PATH" -o IdentitiesOnly=yes)
    SCP_OPTS+=(-i "$DEPLOY_SSH_KEY_PATH" -o IdentitiesOnly=yes)
fi

remote() {
    ssh "${SSH_OPTS[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "$@"
}

sha256_file() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | cut -d' ' -f1
    else
        shasum -a 256 "$1" | cut -d' ' -f1
    fi
}

upload_env() {
    log "上传生产配置 .env ..."
    scp "${SCP_OPTS[@]}" "$PROD_ENV_FILE" \
        "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PATH/.env.new" \
        || fail ".env 上传失败"
    remote "chmod 600 '$DEPLOY_PATH/.env.new' && mv -f '$DEPLOY_PATH/.env.new' '$DEPLOY_PATH/.env'" \
        || fail "服务器 .env 安装失败"
}

# 读取 .env.production 中的单个值（只用于脚本展示/校验，不 source，避免执行内容）
read_env_value() {
    local file="$1" key="$2" default="${3-}" line value
    [ -f "$file" ] || { printf '%s' "$default"; return 0; }
    line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n 1 || true)"
    [ -n "$line" ] || { printf '%s' "$default"; return 0; }
    value="${line#*=}"
    value="${value%$'\r'}"
    if [[ "$value" == \"*\" && "$value" == *\" ]]; then
        value="${value:1:${#value}-2}"
    elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
        value="${value:1:${#value}-2}"
    fi
    printf '%s' "$value"
}

assert_single_line() {
    case "$2" in
        *$'\n'*|*$'\r'*) fail "$1 不能包含换行" ;;
    esac
}

# 生成满足后端密码规则的初始密码：8-32 位、至少 3 类、无连续 3 个相同字符、不等于账号
generate_admin_password() {
    local candidate i
    while :; do
        candidate="Jk@$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | cut -c1-20)"
        for ((i = 0; i < ${#candidate} - 2; i++)); do
            if [ "${candidate:i:1}" = "${candidate:i+1:1}" ] \
                && [ "${candidate:i:1}" = "${candidate:i+2:1}" ]; then
                continue 2
            fi
        done
        printf '%s' "$candidate"
        return 0
    done
}

# ---------- 生产配置 ----------
ADMIN_PASSWORD_GENERATED=0
GENERATED_ADMIN_PASSWORD=""

ensure_prod_env() {
    if [ -f "$PROD_ENV_FILE" ]; then
        local key value
        for key in APP_ORIGIN AUTH_HMAC_SECRET POSTGRES_PASSWORD; do
            value="$(read_env_value "$PROD_ENV_FILE" "$key" "")"
            [ -n "$value" ] || fail "$PROD_ENV_FILE 缺少 $key"
            [ "$value" != "CHANGE_ME" ] || fail "$PROD_ENV_FILE 中 $key 仍是 CHANGE_ME"
        done
        if grep -q '^AUTH_HMAC_SECRET=jiankesh-local-auth-hmac' "$PROD_ENV_FILE"; then
            fail "$PROD_ENV_FILE 使用了开发默认 AUTH_HMAC_SECRET，请替换为随机值"
        fi
        [ "$(read_env_value "$PROD_ENV_FILE" ENVIRONMENT "")" = "production" ] \
            || fail "$PROD_ENV_FILE 必须设置 ENVIRONMENT=production"
        [ "$(read_env_value "$PROD_ENV_FILE" COOKIE_SECURE "")" = "true" ] \
            || fail "$PROD_ENV_FILE 必须设置 COOKIE_SECURE=true（生产会话仅走 HTTPS）"
        case "$(read_env_value "$PROD_ENV_FILE" APP_ORIGIN "")" in
            https://*) ;;
            *) fail "$PROD_ENV_FILE 的 APP_ORIGIN 必须为 https://" ;;
        esac
        return 0
    fi

    log "未找到 ${PROD_ENV_FILE}，生成生产配置（含随机密钥）..."
    command -v openssl >/dev/null 2>&1 || fail "生成密钥需要 openssl"

    local origin admin_account admin_name admin_phone
    local pg_password auth_secret metrics_token admin_password
    local oss_endpoint oss_bucket oss_prefix

    if [ -n "${DEPLOY_PUBLIC_ORIGIN:-}" ]; then
        origin="$DEPLOY_PUBLIC_ORIGIN"
    else
        # 生产要求 COOKIE_SECURE=true（backend/app/core/config.py 启动即校验），必须先用 HTTPS 域名。
        fail "首次生成生产配置必须设置 DEPLOY_PUBLIC_ORIGIN=https://<域名>（先完成 docs/Done/006-域名与HTTPS.md）"
    fi
    [[ "$origin" =~ ^https?://[A-Za-z0-9.:-]+$ ]] || fail "对外 origin 非法: $origin"
    case "$origin" in
        https://*) cookie_secure=true ;;
        *) fail "生产 APP_ORIGIN 必须为 https://（当前 $origin）" ;;
    esac

    admin_account="${INITIAL_ADMIN_ACCOUNT:-admin}"
    admin_name="${INITIAL_ADMIN_NAME:-管理员}"
    admin_phone="${INITIAL_ADMIN_PHONE:-13800000000}"
    admin_password="${INITIAL_ADMIN_PASSWORD:-$(generate_admin_password)}"
    if [ -z "${INITIAL_ADMIN_PASSWORD:-}" ]; then
        ADMIN_PASSWORD_GENERATED=1
        GENERATED_ADMIN_PASSWORD="$admin_password"
    fi

    pg_password="$(openssl rand -hex 24)"
    auth_secret="$(openssl rand -hex 32)"
    metrics_token="$(openssl rand -hex 24)"
    oss_endpoint="${DEPLOY_OSS_ENDPOINT:-https://oss-cn-shanghai-internal.aliyuncs.com}"
    oss_bucket="${DEPLOY_OSS_BUCKET:-jiankesh-order}"
    oss_prefix="${DEPLOY_OSS_ATTACHMENT_PREFIX:-order-attachments}"

    for pair in "admin_account:$admin_account" "admin_name:$admin_name" \
        "admin_phone:$admin_phone" "admin_password:$admin_password" \
        "oss_endpoint:$oss_endpoint" "oss_bucket:$oss_bucket" "oss_prefix:$oss_prefix"; do
        assert_single_line "${pair%%:*}" "${pair#*:}"
    done

    umask 077
    {
        printf '%s\n' "# 由 deploy-local.sh 于 $(date '+%Y-%m-%d %H:%M:%S') 生成"
        printf '%s\n' "# 含生产密钥，勿提交；APP_ORIGIN 必须与公网入口一致"
        printf '%s\n' "ENVIRONMENT=production"
        printf '%s\n' "TZ=Asia/Shanghai"
        printf 'APP_ORIGIN=%s\n' "$origin"
        printf 'CORS_ORIGINS=["%s"]\n' "$origin"
        printf 'COOKIE_SECURE=%s\n' "$cookie_secure"
        printf 'FRONTEND_PORT=%s\n' "$FRONTEND_PORT"
        printf '%s\n' ""
        printf '%s\n' "POSTGRES_DB=jiankesh"
        printf '%s\n' "POSTGRES_USER=jiankesh"
        printf 'POSTGRES_PASSWORD=%s\n' "$pg_password"
        printf '%s\n' ""
        printf 'AUTH_HMAC_SECRET=%s\n' "$auth_secret"
        printf 'METRICS_TOKEN=%s\n' "$metrics_token"
        printf '%s\n' ""
        printf 'INITIAL_ADMIN_ACCOUNT=%s\n' "$admin_account"
        printf 'INITIAL_ADMIN_PASSWORD=%s\n' "$admin_password"
        printf 'INITIAL_ADMIN_NAME=%s\n' "$admin_name"
        printf 'INITIAL_ADMIN_PHONE=%s\n' "$admin_phone"
        printf '%s\n' ""
        printf '%s\n' "ORDER_ATTACHMENT_BACKEND=oss"
        printf 'OSS_ENDPOINT=%s\n' "$oss_endpoint"
        printf 'OSS_BUCKET=%s\n' "$oss_bucket"
        printf '%s\n' "OSS_ACCESS_KEY_ID=CHANGE_ME"
        printf '%s\n' "OSS_ACCESS_KEY_SECRET=CHANGE_ME"
        printf 'OSS_ATTACHMENT_PREFIX=%s\n' "$oss_prefix"
    } > "$PROD_ENV_FILE"
    chmod 600 "$PROD_ENV_FILE"

    log "已生成 ${PROD_ENV_FILE}（权限 600）"
}

# 生产附件强制 OSS：后端启动时还会再校验一次，这里提前给出可操作的报错。
check_prod_oss() {
    local backend endpoint bucket key_id key_secret prefix
    backend="$(read_env_value "$PROD_ENV_FILE" ORDER_ATTACHMENT_BACKEND "")"
    endpoint="$(read_env_value "$PROD_ENV_FILE" OSS_ENDPOINT "")"
    bucket="$(read_env_value "$PROD_ENV_FILE" OSS_BUCKET "")"
    key_id="$(read_env_value "$PROD_ENV_FILE" OSS_ACCESS_KEY_ID "")"
    key_secret="$(read_env_value "$PROD_ENV_FILE" OSS_ACCESS_KEY_SECRET "")"
    prefix="$(read_env_value "$PROD_ENV_FILE" OSS_ATTACHMENT_PREFIX "order-attachments")"

    [ "$backend" = "oss" ] \
        || fail "$PROD_ENV_FILE 必须设置 ORDER_ATTACHMENT_BACKEND=oss（生产附件禁止落本地磁盘）"
    for pair in "OSS_ENDPOINT:$endpoint" "OSS_BUCKET:$bucket" \
        "OSS_ACCESS_KEY_ID:$key_id" "OSS_ACCESS_KEY_SECRET:$key_secret"; do
        [ -n "${pair#*:}" ] || fail "$PROD_ENV_FILE 缺少 ${pair%%:*}"
        [ "${pair#*:}" != "CHANGE_ME" ] || fail "$PROD_ENV_FILE 中 ${pair%%:*} 仍是 CHANGE_ME"
    done
    [[ "$endpoint" == https://* ]] || fail "OSS_ENDPOINT 必须以 https:// 开头"
    case "$endpoint" in
        *-internal.aliyuncs.com*) ;;
        *) warn "OSS_ENDPOINT 不是阿里云内网域名：$endpoint" ;;
    esac
    case "$endpoint" in
        *"//$bucket."*) fail "OSS_ENDPOINT 只填地域域名，不要包含 bucket 名称" ;;
    esac
    case "$prefix" in
        *..*) fail "OSS_ATTACHMENT_PREFIX 不能包含 .." ;;
    esac
}

ensure_prod_env
check_prod_oss
PUBLIC_ORIGIN="$(read_env_value "$PROD_ENV_FILE" APP_ORIGIN "http://$DEPLOY_HOST")"
PUBLIC_ORIGIN="${PUBLIC_ORIGIN%/}"

# ---------- 远端预检 ----------
log "检查服务器连接与 Docker..."
remote "echo connected" >/dev/null || fail "SSH 连接失败：$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PORT"
REMOTE_ARCH="$(remote "uname -m")"
case "$REMOTE_ARCH" in
    x86_64|amd64) ;;
    *) fail "服务器架构为 ${REMOTE_ARCH}，本脚本只构建 linux/amd64 镜像" ;;
esac
remote "command -v docker >/dev/null 2>&1" || fail "服务器未安装 docker"
remote "docker info >/dev/null 2>&1" || fail "服务器 docker 未运行或当前用户无权限"
remote "docker compose version >/dev/null 2>&1" || fail "服务器缺少 docker compose 插件"
remote "mkdir -p '$DEPLOY_PATH'" || fail "无法创建服务器目录 $DEPLOY_PATH"

# ---------- 构建镜像 ----------
# --pull=false：不强制检查基础镜像新版本，减少构建时对 Docker Hub 的依赖；
# 基础镜像缺失时仍会自动拉取。
BUILD_ARGS=(--platform linux/amd64 --pull=false)
if [ "$NO_CACHE" = "1" ]; then
    BUILD_ARGS+=(--no-cache)
    log "本次构建不使用缓存"
fi

GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || date +%s)"
BACKEND_TAG="jiankesh-backend:prod-${GIT_SHA}"
FRONTEND_TAG="jiankesh-frontend:prod-${GIT_SHA}"

log "构建 backend 镜像（linux/amd64，${BACKEND_TAG}）..."
docker build "${BUILD_ARGS[@]}" -t "$BACKEND_TAG" -t jiankesh-backend:prod ./backend \
    || fail "backend 镜像构建失败"

log "构建 frontend 镜像（linux/amd64，${FRONTEND_TAG}）..."
docker build "${BUILD_ARGS[@]}" \
    --build-arg BACKEND_API_URL=http://backend:8000 \
    -t "$FRONTEND_TAG" -t jiankesh-frontend:prod ./frontend \
    || fail "frontend 镜像构建失败"

# ---------- 导出镜像 ----------
SAVE_DIR="$ROOT_DIR/tmp/deploy-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$SAVE_DIR"
cleanup() {
    rm -rf "$SAVE_DIR"
}
trap cleanup EXIT

log "导出 backend 镜像..."
docker save "$BACKEND_TAG" jiankesh-backend:prod | gzip -1 > "$SAVE_DIR/jiankesh-backend.tar.gz" \
    || fail "backend 镜像导出失败"

log "导出 frontend 镜像..."
docker save "$FRONTEND_TAG" jiankesh-frontend:prod | gzip -1 > "$SAVE_DIR/jiankesh-frontend.tar.gz" \
    || fail "frontend 镜像导出失败"

# ---------- 传输 ----------
log "传输镜像与部署脚本到 $DEPLOY_HOST:$DEPLOY_PATH ..."
scp "${SCP_OPTS[@]}" -C \
    "$SAVE_DIR/jiankesh-backend.tar.gz" \
    "$SAVE_DIR/jiankesh-frontend.tar.gz" \
    "$ROOT_DIR/docker-compose.prod.yml" \
    "$ROOT_DIR/deploy-server.sh" \
    "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PATH/" \
    || fail "文件传输失败"

# 每日邮件备份脚本（显式文件列表：不传本地 .env.backup-mail 等密钥文件）
remote "mkdir -p '$DEPLOY_PATH/backup'" || fail "无法创建服务器目录 $DEPLOY_PATH/backup"
scp "${SCP_OPTS[@]}" -C \
    "$ROOT_DIR/deploy/backup/backup-mail.sh" \
    "$ROOT_DIR/deploy/backup/alert-check.sh" \
    "$ROOT_DIR/deploy/backup/send-mail.py" \
    "$ROOT_DIR/deploy/backup/install-timers.sh" \
    "$ROOT_DIR/deploy/backup/README.md" \
    "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PATH/backup/" \
    || fail "备份脚本传输失败"

# 服务器 .env 只在不存在时上传；已有配置可能是线上手工调整过的，不默认覆盖
if remote "test -f '$DEPLOY_PATH/.env'"; then
    LOCAL_HASH="$(sha256_file "$PROD_ENV_FILE")"
    REMOTE_HASH="$(remote "sha256sum '$DEPLOY_PATH/.env' | cut -d' ' -f1")"
    if [ "$LOCAL_HASH" = "$REMOTE_HASH" ]; then
        log "服务器 .env 已存在且与本地一致，跳过上传"
    else
        warn "服务器 .env 已存在且与本地不同（可能是线上配置）"
        if [ "$SYNC_ENV" = "1" ]; then
            upload_env
        else
            warn "保留服务器现有 .env；如需用本地配置覆盖，请执行：SYNC_ENV=1 ./deploy-local.sh"
        fi
    fi
else
    upload_env
fi

# 邮件备份配置同样只在服务器缺省时上传，避免覆盖线上已更新的授权码
BACKUP_ENV_FILE="$ROOT_DIR/deploy/backup/.env.backup-mail"
if [ -f "$BACKUP_ENV_FILE" ]; then
    if remote "test -f '$DEPLOY_PATH/backup/.env.backup-mail'"; then
        LOCAL_BACKUP_HASH="$(sha256_file "$BACKUP_ENV_FILE")"
        REMOTE_BACKUP_HASH="$(remote "sha256sum '$DEPLOY_PATH/backup/.env.backup-mail' | cut -d' ' -f1")"
        if [ "$LOCAL_BACKUP_HASH" = "$REMOTE_BACKUP_HASH" ]; then
            log "服务器 backup/.env.backup-mail 已存在且与本地一致"
        else
            warn "服务器 backup/.env.backup-mail 与本地不同，保留服务器版本"
            warn "如需用本地配置覆盖：ssh 到服务器删除该文件后重跑 ./deploy-local.sh"
        fi
    else
        log "上传邮件备份配置 backup/.env.backup-mail ..."
        scp "${SCP_OPTS[@]}" "$BACKUP_ENV_FILE" \
            "$DEPLOY_USER@$DEPLOY_HOST:$DEPLOY_PATH/backup/.env.backup-mail.new" \
            || fail "备份配置上传失败"
        remote "chmod 600 '$DEPLOY_PATH/backup/.env.backup-mail.new' && mv -f '$DEPLOY_PATH/backup/.env.backup-mail.new' '$DEPLOY_PATH/backup/.env.backup-mail'" \
            || fail "服务器备份配置安装失败"
    fi
else
    warn "本地缺少 deploy/backup/.env.backup-mail：服务器的每日邮件备份不会启用（见 deploy/backup/README.md）"
fi

# ---------- 远程部署 ----------
log "触发服务器端部署..."
remote "cd '$DEPLOY_PATH' && bash ./deploy-server.sh"

# ---------- 结果 ----------
log "服务器端部署完成"
log "访问地址：$PUBLIC_ORIGIN"
if [ "$ADMIN_PASSWORD_GENERATED" = "1" ]; then
    log "初始管理员密码：$GENERATED_ADMIN_PASSWORD"
    warn "请登录后立即修改密码；该密码同时保存在本地 ${PROD_ENV_FILE}（权限 600）"
fi

if command -v curl >/dev/null 2>&1; then
    if curl --noproxy '*' -fsS --max-time 10 "$PUBLIC_ORIGIN/api/v1/health" >/dev/null 2>&1; then
        log "公网访问检查通过：$PUBLIC_ORIGIN/api/v1/health"
    else
        warn "服务器本机检查已通过，但公网访问失败。"
        warn "请检查云厂商安全组是否放行 TCP 80/443，以及宿主机 nginx 是否运行（${DEPLOY_HOST}）。"
    fi
fi

# 清理本地悬挂镜像与过大构建缓存（保留最近 2GB 热缓存）
docker image prune -f >/dev/null 2>&1 || true
docker builder prune -f --keep-storage 2gb >/dev/null 2>&1 || true

log "全部完成 ✅"
