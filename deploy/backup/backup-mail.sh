#!/usr/bin/env bash
#
# 生产数据库每日备份 + 邮件发送（需求 docs/To-do/065-生产数据库每日邮件备份.md）。
#
# 由 systemd timer（/etc/systemd/system/jiankesh-backup-mail.timer）每天 23:30（Asia/Shanghai）
# 触发；也可手动执行：
#
#   systemctl start jiankesh-backup-mail.service      # 按定时器的同一方式跑一次
#   bash backup/backup-mail.sh --dry-run              # 落盘但不发信，邮件写入 logs/*.eml
#   bash backup/backup-mail.sh --restore-check        # 最新副本导入临时库校验后删除
#
# 配置：$PROJECT_DIR/backup/.env.backup-mail（600，root-only；模板 .env.backup-mail.example）
# 产物：$PROJECT_DIR/backups/daily/jiankesh_<YYYYmmdd_HHMMSS>.sql.gz（600，保留 RETENTION_DAYS 天）
# 日志：$PROJECT_DIR/logs/backup-mail.log（logrotate 轮转）+ syslog（logger -t jiankesh-backup-mail）
#
# 恢复：
#   gunzip -c <备份文件名>.sql.gz \
#     | docker compose -f docker-compose.prod.yml exec -T db \
#         psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d <目标库>
#
# 注意：落盘与外发的 dump 含真实客户 PII（需求 065 决策 D1 为明文发送）。该文件不得进入
# 仓库、日志或聊天记录；本脚本只记录大小、哈希、表数与状态，禁止记录任何数据内容。
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${BACKUP_MAIL_PROJECT_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
cd "$PROJECT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
DB_SERVICE="${DB_SERVICE:-db}"
CONFIG_FILE="$PROJECT_DIR/backup/.env.backup-mail"
ENV_FILE="$PROJECT_DIR/.env"
BACKUP_DIR="$PROJECT_DIR/backups/daily"
LOG_DIR="$PROJECT_DIR/logs"
LOG_FILE="$LOG_DIR/backup-mail.log"
STATE_FILE="$LOG_DIR/backup-mail.state"
SEND_MAIL_PY="$PROJECT_DIR/backup/send-mail.py"

MIN_FREE_MB=512
MAX_ATTACHMENT_MB=40
DEFAULT_RETENTION_DAYS=30
SMTP_TIMEOUT=30
DB_WAIT_SECONDS=120
MODE="run"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

umask 077
export TZ="${TZ:-Asia/Shanghai}"
export LC_ALL=C

mkdir -p "$LOG_DIR" "$BACKUP_DIR"
chmod 700 "$LOG_DIR" "$BACKUP_DIR" 2>/dev/null || true

# ---------- 通用 ----------
log() {
    local level="$1"
    shift
    local line
    line="$(printf '%s [%s] %s' "$(date '+%Y-%m-%d %H:%M:%S')" "$level" "$*")"
    printf '%s\n' "$line" >>"$LOG_FILE"
    if [ "$level" = "ERROR" ]; then
        printf '%b%s%b\n' "$RED" "$line" "$NC" >&2
    else
        printf '%s\n' "$line" >&2
    fi
    # 在 systemd 下 stderr 已进 journal，再写 syslog 会让同一条日志出现两次；
    # 手动执行（无 JOURNAL_STREAM）时才补一条 syslog。
    if [ -z "${JOURNAL_STREAM:-}" ] && command -v logger >/dev/null 2>&1; then
        logger -t jiankesh-backup-mail -- "$line" 2>/dev/null || true
    fi
}

usage() {
    cat <<EOF
用法：bash backup/backup-mail.sh [--dry-run | --restore-check | --help]

  （无参数）        备份数据库、发送邮件、按保留策略清理本地副本
  --dry-run         照常备份并落盘，只生成 .eml 不发送
  --restore-check   把最新的本地副本导入临时库，比对表数后删除临时库
  --help            显示本帮助

配置：$CONFIG_FILE
产物：$BACKUP_DIR
EOF
}

# 读取 key=value 配置中的单值；不 source，避免密码里的特殊字符被 shell 解释
env_value() {
    local file="$1" key="$2" default="${3-}" line
    if [ ! -f "$file" ]; then
        printf '%s' "$default"
        return 0
    fi
    line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n 1 || true)"
    if [ -z "$line" ]; then
        printf '%s' "$default"
        return 0
    fi
    line="${line#*=}"
    line="${line%$'\r'}"
    printf '%s' "$line"
}

sha256_file() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | cut -d' ' -f1
    else
        shasum -a 256 "$1" | cut -d' ' -f1
    fi
}

human_size() {
    awk -v b="${1:-0}" 'BEGIN {
        if (b >= 1048576) printf "%.1f MB", b / 1048576;
        else if (b >= 1024) printf "%.0f KB", b / 1024;
        else printf "%d B", b;
    }'
}

# 在 db 容器内执行 sh 片段；$1 为片段，其余作为位置参数传入（$1..），避免宿主机拼 SQL
db_sh() {
    local script="$1"
    shift
    docker compose -f "$COMPOSE_FILE" exec -T "$DB_SERVICE" sh -c "$script" _ "$@"
}

# ---------- 失败通知（尽力而为，绝不因自身失败中断） ----------
send_alert() {
    local reason="$1" body addr
    local -a to_args=()
    if [ "$MODE" = "dry-run" ]; then
        return 0
    fi
    if [ -z "${SMTP_USER:-}" ] || [ -z "${SMTP_PASS:-}" ] || [ -z "${MAIL_TO:-}" ]; then
        return 0
    fi
    if [ ! -f "$SEND_MAIL_PY" ]; then
        return 0
    fi
    for addr in "${MAIL_TO_ADDRS[@]}"; do
        to_args+=(--to "$addr")
    done
    body="$(mktemp "$LOG_DIR/.alert_XXXXXX" 2>/dev/null)" || return 0
    {
        printf '间客权证 生产数据库备份失败\n\n'
        printf '时间：%s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')"
        printf '主机：%s\n' "$(hostname)"
        printf '原因：%s\n' "$reason"
        printf '日志：%s\n' "$LOG_FILE"
        printf '本地最近副本：%s\n' "$(ls -1t "$BACKUP_DIR"/jiankesh_*.sql.gz 2>/dev/null | head -n 1 || true)"
        printf '\n请在服务器执行 systemctl status jiankesh-backup-mail.service 与 journalctl -u jiankesh-backup-mail.service 查看。\n'
    } >"$body" 2>/dev/null || { rm -f "$body"; return 0; }

    if SMTP_PASS="$SMTP_PASS" python3 "$SEND_MAIL_PY" \
        --host "$SMTP_HOST" --port "$SMTP_PORT" --user "$SMTP_USER" \
        --from "$MAIL_FROM" "${to_args[@]}" \
        --subject "[间客权证] 数据库备份失败 $(date +%F)" \
        --body-file "$body" --timeout 15 >/dev/null 2>>"$LOG_FILE"; then
        log INFO "已发送失败通知邮件"
    else
        log ERROR "失败通知邮件同样发送失败（SMTP 不可用），请查看日志与 journalctl"
    fi
    rm -f "$body"
    return 0
}

die() {
    log ERROR "$*"
    send_alert "$*"
    exit 1
}

on_unexpected_error() {
    local code=$?
    log ERROR "未预期失败（退出码 ${code}）：${BASH_COMMAND}"
    send_alert "backup-mail.sh 未预期失败：${BASH_COMMAND}（退出码 ${code}）"
    exit "$code"
}
trap on_unexpected_error ERR

# ---------- 配置 ----------
load_config() {
    if [ ! -f "$CONFIG_FILE" ]; then
        log ERROR "缺少配置文件 $CONFIG_FILE"
        log ERROR "启用方法：cp $SCRIPT_DIR/.env.backup-mail.example $CONFIG_FILE && chmod 600 $CONFIG_FILE，填入 SMTP_PASS 后重试"
        exit 2
    fi
    SMTP_HOST="$(env_value "$CONFIG_FILE" SMTP_HOST smtp.qq.com)"
    SMTP_PORT="$(env_value "$CONFIG_FILE" SMTP_PORT 465)"
    SMTP_USER="$(env_value "$CONFIG_FILE" SMTP_USER)"
    SMTP_PASS="$(env_value "$CONFIG_FILE" SMTP_PASS)"
    MAIL_FROM="$(env_value "$CONFIG_FILE" MAIL_FROM "$SMTP_USER")"
    MAIL_TO="$(env_value "$CONFIG_FILE" MAIL_TO)"
    RETENTION_DAYS="$(env_value "$CONFIG_FILE" RETENTION_DAYS "$DEFAULT_RETENTION_DAYS")"
    MAX_ATTACHMENT_MB="$(env_value "$CONFIG_FILE" MAX_ATTACHMENT_MB "$MAX_ATTACHMENT_MB")"

    local missing=""
    [ -n "$SMTP_USER" ] || missing="$missing SMTP_USER"
    [ -n "$SMTP_PASS" ] || missing="$missing SMTP_PASS"
    [ -n "$MAIL_TO" ] || missing="$missing MAIL_TO"
    if [ -n "$missing" ]; then
        die "配置 $CONFIG_FILE 缺少必填项：$missing"
    fi
    # MAIL_TO 支持逗号或空格分隔的多个收件人（例如临时给同事发一份做验证）
    IFS=', ' read -r -a MAIL_TO_ADDRS <<<"$MAIL_TO"
    local addr
    for addr in "${MAIL_TO_ADDRS[@]}"; do
        case "$addr" in
            *@*.*) ;;
            *) die "MAIL_TO 中的收件地址不合法：$addr" ;;
        esac
    done
    case "$RETENTION_DAYS" in
        ''|*[!0-9]*) die "RETENTION_DAYS 必须是正整数（当前：${RETENTION_DAYS:-空}）" ;;
    esac
    [ "$RETENTION_DAYS" -ge 1 ] || die "RETENTION_DAYS 必须 ≥ 1"
    case "$MAX_ATTACHMENT_MB" in
        ''|*[!0-9]*) die "MAX_ATTACHMENT_MB 必须是正整数（当前：${MAX_ATTACHMENT_MB:-空}）" ;;
    esac
    DB_NAME_HINT="$(env_value "$ENV_FILE" POSTGRES_DB jiankesh)"
    log INFO "配置就绪：smtp=$SMTP_HOST:$SMTP_PORT 收件人=${#MAIL_TO_ADDRS[@]} 个（$MAIL_TO）保留=${RETENTION_DAYS}天 附件上限=${MAX_ATTACHMENT_MB}MB"
}


preflight() {
    command -v docker >/dev/null 2>&1 || die "宿主机没有 docker"
    docker compose version >/dev/null 2>&1 || die "docker compose 插件不可用"
    command -v python3 >/dev/null 2>&1 || die "宿主机没有 python3（发信需要）"
    [ -f "$SEND_MAIL_PY" ] || die "缺少发信脚本 $SEND_MAIL_PY"
    local free_mb
    free_mb="$(df -Pm / | awk 'NR==2 {print $4}')"
    if [ -z "$free_mb" ] || [ "$free_mb" -lt "$MIN_FREE_MB" ]; then
        die "根分区可用空间 ${free_mb:-未知}MB，低于 ${MIN_FREE_MB}MB，已中止"
    fi
    log INFO "预检通过：磁盘可用 ${free_mb}MB"
    wait_db_ready
}

# 开机补跑（Persistent=true）时 docker/compose 可能还没起来，最多等 120s 再判失败，
# 避免把「容器正在启动」误报成备份故障。
wait_db_ready() {
    local waited=0 cid status
    while :; do
        cid="$(docker compose -f "$COMPOSE_FILE" ps -q "$DB_SERVICE" 2>/dev/null || true)"
        status=""
        if [ -n "$cid" ]; then
            status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || true)"
            if [ "$status" = "healthy" ]; then
                log INFO "db 容器就绪（等待 ${waited}s）"
                return 0
            fi
        fi
        if [ "$waited" -ge "$DB_WAIT_SECONDS" ]; then
            die "db 容器在 ${DB_WAIT_SECONDS}s 内未就绪（状态：${status:-未找到容器}），请检查 docker compose ps"
        fi
        sleep 5
        waited=$((waited + 5))
    done
}

# ---------- 备份 ----------
BACKUP_FILE=""
BACKUP_SIZE=0
BACKUP_SHA=""
BACKUP_TABLES=0

dump_database() {
    local tmp="$BACKUP_DIR/.dump_$$.sql.gz"
    log INFO "开始备份：服务 $DB_SERVICE（$COMPOSE_FILE）"
    rm -f "$tmp"
    if ! db_sh 'pg_dump --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
        | gzip >"$tmp"; then
        rm -f "$tmp"
        die "pg_dump 失败（检查 db 容器状态：docker compose ps $DB_SERVICE）"
    fi
    if [ ! -s "$tmp" ] || ! gzip -t "$tmp" 2>/dev/null; then
        rm -f "$tmp"
        die "备份为空或 gzip 校验失败"
    fi
    if ! (set +o pipefail; gzip -dc "$tmp" 2>/dev/null | head -n 5 | grep -q '^-- PostgreSQL database dump'); then
        rm -f "$tmp"
        die "备份内容不是有效的 PostgreSQL dump"
    fi

    chmod 600 "$tmp"
    BACKUP_FILE="$BACKUP_DIR/jiankesh_$(date +%Y%m%d_%H%M%S).sql.gz"
    mv -f "$tmp" "$BACKUP_FILE"
    chown root:root "$BACKUP_FILE" 2>/dev/null || true
    chmod 600 "$BACKUP_FILE"

    BACKUP_SIZE="$(wc -c <"$BACKUP_FILE" | tr -d ' ')"
    BACKUP_SHA="$(sha256_file "$BACKUP_FILE")"
    BACKUP_TABLES="$( (set +o pipefail; gzip -dc "$BACKUP_FILE" | grep -c '^CREATE TABLE') || true)"
    BACKUP_TABLES="${BACKUP_TABLES:-0}"
    log INFO "备份完成：$(basename "$BACKUP_FILE") $(human_size "$BACKUP_SIZE") 表 $BACKUP_TABLES 个 sha256=$BACKUP_SHA"
}

prune_backups() {
    local keep=$((RETENTION_DAYS + 1)) old removed=0 file
    old="$( (ls -1t "$BACKUP_DIR"/jiankesh_*.sql.gz 2>/dev/null || true) | tail -n +"$keep")"
    if [ -z "$old" ]; then
        return 0
    fi
    while IFS= read -r file; do
        [ -n "$file" ] || continue
        rm -f "$file"
        removed=$((removed + 1))
    done <<<"$old"
    log INFO "清理旧备份 ${removed} 份，保留 ${RETENTION_DAYS} 份"
}

build_body() {
    local body_file="$1"
    {
        printf '间客权证 生产数据库每日备份\n\n'
        printf '时间：%s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')"
        printf '主机：%s\n' "$(hostname)"
        printf '数据库：%s\n' "$DB_NAME_HINT"
        printf '文件：%s\n' "$(basename "$BACKUP_FILE")"
        printf '大小：%s 字节\n' "$BACKUP_SIZE"
        printf 'SHA256：%s\n' "$BACKUP_SHA"
        printf '表数量：%s\n\n' "$BACKUP_TABLES"
        printf '服务器副本：%s（保留 %s 天）\n\n' "$BACKUP_FILE" "$RETENTION_DAYS"
        printf '恢复：\n'
        printf '  gunzip -c %s | docker compose -f %s exec -T %s \\\n' \
            "$(basename "$BACKUP_FILE")" "$COMPOSE_FILE" "$DB_SERVICE"
        printf '    psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d <目标库>\n\n'
        printf '说明：本附件为整库逻辑备份（pg_dump --no-owner --no-privileges），\n'
        printf '不含 OSS 附件文件与数据库角色；完整恢复还需 OSS 与 .env。\n'
        printf '本邮件由 %s 自动发送。\n' "$SCRIPT_DIR/backup-mail.sh"
    } >"$body_file"
}

send_success_mail() {
    local body attach=() subject size_label note="" addr
    local -a to_args=()
    for addr in "${MAIL_TO_ADDRS[@]}"; do
        to_args+=(--to "$addr")
    done
    body="$(mktemp "$LOG_DIR/.body_XXXXXX")"
    build_body "$body"
    size_label="$(human_size "$BACKUP_SIZE")"

    if [ "$BACKUP_SIZE" -gt $((MAX_ATTACHMENT_MB * 1024 * 1024)) ]; then
        note="（超过 ${MAX_ATTACHMENT_MB}MB 未附文件，请到服务器取：$BACKUP_FILE）"
        log ERROR "备份 $(human_size "$BACKUP_SIZE") 超过附件上限 ${MAX_ATTACHMENT_MB}MB，本次只发告警不发附件"
    else
        attach=(--attach "$BACKUP_FILE")
    fi
    subject="[间客权证] 数据库备份 $(date +%F) ${size_label}${note}"

    if [ "$MODE" = "dry-run" ]; then
        local eml="$LOG_DIR/backup-mail-$(date +%Y%m%d_%H%M%S).eml"
        SMTP_PASS="$SMTP_PASS" python3 "$SEND_MAIL_PY" \
            --host "$SMTP_HOST" --port "$SMTP_PORT" --user "$SMTP_USER" \
            --from "$MAIL_FROM" "${to_args[@]}" \
            --subject "$subject" --body-file "$body" ${attach[@]+"${attach[@]}"} \
            --dry-run --eml-out "$eml" || die "生成演练邮件失败"
        log INFO "演练模式：邮件未发送，已写入 $eml"
        rm -f "$body"
        return 0
    fi

    # 输出重定向到文件而不是命令替换：命令替换里的失败会触发子 shell 的 ERR trap，
    # 导致同一个错误被记两次。
    local out_file="$LOG_DIR/.send_$$.out" out
    if SMTP_PASS="$SMTP_PASS" python3 "$SEND_MAIL_PY" \
        --host "$SMTP_HOST" --port "$SMTP_PORT" --user "$SMTP_USER" \
        --from "$MAIL_FROM" "${to_args[@]}" \
        --subject "$subject" --body-file "$body" ${attach[@]+"${attach[@]}"} \
        --timeout "$SMTP_TIMEOUT" >"$out_file" 2>&1; then
        local line
        while IFS= read -r line; do
            [ -n "$line" ] || continue
            log INFO "$line"
        done <"$out_file"
        rm -f "$out_file" "$body"
    else
        out="$(cat "$out_file" 2>/dev/null || true)"
        rm -f "$out_file" "$body"
        die "邮件发送失败：$out（本地副本已保留：$BACKUP_FILE）"
    fi
}

write_state() {
    {
        printf 'last_success_at=%s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')"
        printf 'file=%s\n' "$BACKUP_FILE"
        printf 'size_bytes=%s\n' "$BACKUP_SIZE"
        printf 'sha256=%s\n' "$BACKUP_SHA"
        printf 'tables=%s\n' "$BACKUP_TABLES"
    } >"$STATE_FILE"
    chmod 600 "$STATE_FILE"
}

# ---------- 恢复演练 ----------
restore_check() {
    load_config
    preflight
    local latest scratch started main_tables scratch_tables
    latest="$( (ls -1t "$BACKUP_DIR"/jiankesh_*.sql.gz 2>/dev/null || true) | head -n 1)"
    if [ -z "$latest" ]; then
        die "$BACKUP_DIR 下没有可校验的备份"
    fi
    scratch="jiankesh_restore_check_$(date +%s)"
    started="$(date '+%Y-%m-%d %H:%M:%S')"
    log INFO "恢复演练开始：$(basename "$latest") → 临时库 $scratch"

    db_sh 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres -c "CREATE DATABASE \"$1\""' \
        "$scratch" >/dev/null || die "创建临时库 $scratch 失败"

    local imported=1
    if ! gunzip -dc "$latest" \
        | db_sh 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$1"' "$scratch" >/dev/null 2>>"$LOG_FILE"; then
        imported=0
    fi

    if [ "$imported" = "1" ]; then
        scratch_tables="$(db_sh 'psql -v ON_ERROR_STOP=1 -tAq -U "$POSTGRES_USER" -d "$1" -c "select count(*) from pg_tables where schemaname = current_schema()"' "$scratch" | tr -d '[:space:]')"
        main_tables="$(db_sh 'psql -v ON_ERROR_STOP=1 -tAq -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from pg_tables where schemaname = current_schema()"' | tr -d '[:space:]')"
    fi

    db_sh 'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres -c "DROP DATABASE IF EXISTS \"$1\""' \
        "$scratch" >/dev/null || log ERROR "临时库 $scratch 删除失败，请手工执行 DROP DATABASE"

    if [ "$imported" != "1" ]; then
        die "恢复演练失败：导入 $scratch 出错，详见 $LOG_FILE"
    fi
    if [ "${scratch_tables:-}" != "${main_tables:-}" ]; then
        die "恢复演练失败：临时库表数 ${scratch_tables:-?} 与生产库 ${main_tables:-?} 不一致"
    fi
    log INFO "恢复演练通过：$(basename "$latest") 导入成功，表数 $scratch_tables（与生产一致），临时库已删除（开始于 $started）"
    printf '恢复演练通过：%s 表数 %s，临时库已删除\n' "$(basename "$latest")" "$scratch_tables"
}

# ---------- 主流程 ----------
main() {
    case "${1:-}" in
        "") ;;
        --dry-run) MODE="dry-run" ;;
        --restore-check) MODE="restore-check" ;;
        --help|-h) usage; return 0 ;;
        *) usage >&2; return 2 ;;
    esac

    if [ "$MODE" = "restore-check" ]; then
        restore_check
        return 0
    fi

    load_config
    preflight

    if command -v flock >/dev/null 2>&1; then
        exec 9>"$LOG_DIR/.backup-mail.lock"
        if ! flock -n 9; then
            log WARN "已有备份进程在运行（$LOG_DIR/.backup-mail.lock），本次跳过"
            return 0
        fi
    else
        log WARN "flock 不可用，跳过并发互斥（生产 Ubuntu 自带 flock）"
    fi

    dump_database
    prune_backups
    send_success_mail
    # 演练不写状态文件：state 只代表「真正发过信」的最近一次成功
    if [ "$MODE" = "run" ]; then
        write_state
    fi
    log INFO "完成：$(basename "$BACKUP_FILE") 已$( [ "$MODE" = "dry-run" ] && printf '演练生成' || printf '邮件发送' )"
}

main "$@"
