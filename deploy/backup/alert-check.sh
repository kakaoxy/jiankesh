#!/usr/bin/env bash
#
# 生产指标巡检与邮件告警（需求 docs/To-do/066-生产指标巡检邮件告警.md）。
#
# 由 jiankesh-alert-check.timer 每 5 分钟触发；也可手动执行：
#   bash backup/alert-check.sh
#   ALERT_CHECK_BASE=http://127.0.0.1:9 bash backup/alert-check.sh   # 演练：采集失败告警
#
# 判定逻辑在 backend/scripts/alert_check.py（阈值见 06-验收与发布 §8.3 ⑩）：
#   rc=0 正常 / rc=1 有指标越界 / rc=2 采集失败。
# 配置复用 backup/.env.backup-mail（SMTP_* / MAIL_*），日志写入 logs/alert-check.log。
# 正常时不发信；异常时按 THROTTLE_MINUTES 节流，避免每 5 分钟刷一封。
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${BACKUP_MAIL_PROJECT_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
cd "$PROJECT_DIR"

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
SERVICE="${ALERT_SERVICE:-backend}"
CONFIG_FILE="$PROJECT_DIR/backup/.env.backup-mail"
LOG_DIR="$PROJECT_DIR/logs"
LOG_FILE="$LOG_DIR/alert-check.log"
THROTTLE_FILE="$LOG_DIR/.alert-check.last"
SEND_MAIL_PY="$PROJECT_DIR/backup/send-mail.py"

# /metrics 只监听容器网络；容器内已有 httpx 与 METRICS_TOKEN，所以在容器里跑巡检。
ALERT_CHECK_BASE="${ALERT_CHECK_BASE:-http://127.0.0.1:8000}"
ALERT_STATE_PATH="${ALERT_STATE_PATH:-/app/tmp/alert/state.json}"
THROTTLE_MINUTES="${THROTTLE_MINUTES:-30}"
SMTP_TIMEOUT=30

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

umask 077
export TZ="${TZ:-Asia/Shanghai}"
export LC_ALL=C

mkdir -p "$LOG_DIR"
chmod 700 "$LOG_DIR" 2>/dev/null || true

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
    # systemd 下 stderr 已进 journal，再写 syslog 会重复
    if [ -z "${JOURNAL_STREAM:-}" ] && command -v logger >/dev/null 2>&1; then
        logger -t jiankesh-alert-check -- "$line" 2>/dev/null || true
    fi
}

die() {
    log ERROR "$*"
    exit 1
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

load_config() {
    if [ ! -f "$CONFIG_FILE" ]; then
        die "缺少发信配置 $CONFIG_FILE（告警无法外发；见 deploy/backup/README.md）"
    fi
    SMTP_HOST="$(env_value "$CONFIG_FILE" SMTP_HOST smtp.qq.com)"
    SMTP_PORT="$(env_value "$CONFIG_FILE" SMTP_PORT 465)"
    SMTP_USER="$(env_value "$CONFIG_FILE" SMTP_USER)"
    SMTP_PASS="$(env_value "$CONFIG_FILE" SMTP_PASS)"
    MAIL_FROM="$(env_value "$CONFIG_FILE" MAIL_FROM "$SMTP_USER")"
    MAIL_TO="$(env_value "$CONFIG_FILE" MAIL_TO)"
    local missing=""
    [ -n "$SMTP_USER" ] || missing="$missing SMTP_USER"
    [ -n "$SMTP_PASS" ] || missing="$missing SMTP_PASS"
    [ -n "$MAIL_TO" ] || missing="$missing MAIL_TO"
    if [ -n "$missing" ]; then
        die "配置 $CONFIG_FILE 缺少必填项：$missing"
    fi
    IFS=', ' read -r -a MAIL_TO_ADDRS <<<"$MAIL_TO"
    TO_ARGS=()
    local addr
    for addr in "${MAIL_TO_ADDRS[@]}"; do
        TO_ARGS+=(--to "$addr")
    done
}

run_check() {
    local out_file="$LOG_DIR/.alert-check.$$.out"
    CHECK_RC=0
    if docker compose -f "$COMPOSE_FILE" exec -T "$SERVICE" \
        python scripts/alert_check.py --base "$ALERT_CHECK_BASE" --state "$ALERT_STATE_PATH" \
        >"$out_file" 2>&1; then
        CHECK_RC=0
    else
        CHECK_RC=$?
    fi
    CHECK_RAW="$(cat "$out_file" 2>/dev/null || true)"
    CHECK_OUT="${CHECK_RAW//$'\n'/；}"
    rm -f "$out_file"
}

# 同类告警在 THROTTLE_MINUTES 内只发一封（采集失败会每 5 分钟重复出现）
is_throttled() {
    local kind="$1" last_kind last_epoch now
    [ -f "$THROTTLE_FILE" ] || return 1
    IFS='|' read -r last_kind last_epoch <"$THROTTLE_FILE" || return 1
    [ -n "${last_kind:-}" ] && [ -n "${last_epoch:-}" ] || return 1
    case "$last_epoch" in
        ''|*[!0-9]*) return 1 ;;
    esac
    now="$(date +%s)"
    if [ "$last_kind" = "$kind" ] && [ $((now - last_epoch)) -lt $((THROTTLE_MINUTES * 60)) ]; then
        return 0
    fi
    return 1
}

send_alert_mail() {
    local kind="$1" subject="$2" body="$3" out_file="$LOG_DIR/.alert-send.$$.out"
    if SMTP_PASS="$SMTP_PASS" python3 "$SEND_MAIL_PY" \
        --host "$SMTP_HOST" --port "$SMTP_PORT" --user "$SMTP_USER" \
        --from "$MAIL_FROM" "${TO_ARGS[@]}" \
        --subject "$subject" --body-file "$body" --timeout "$SMTP_TIMEOUT" \
        >"$out_file" 2>&1; then
        log INFO "已发送告警邮件：$(tr '\n' ' ' <"$out_file")"
        rm -f "$out_file"
        printf '%s|%s\n' "$kind" "$(date +%s)" >"$THROTTLE_FILE"
        chmod 600 "$THROTTLE_FILE"
        return 0
    fi
    log ERROR "告警邮件发送失败：$(tr '\n' ' ' <"$out_file")"
    rm -f "$out_file"
    return 1
}

main() {
    load_config
    run_check

    if [ "$CHECK_RC" -eq 0 ]; then
        # alert_check.py 自身已输出「巡检正常：…」，这里不再加前缀
        log INFO "${CHECK_OUT:-巡检正常（无输出）}"
        return 0
    fi

    local kind subject body
    case "$CHECK_RC" in
        1) kind="指标告警" ;;
        2) kind="指标采集失败" ;;
        *) kind="巡检异常(rc=$CHECK_RC)" ;;
    esac
    subject="[间客权证] ${kind} $(date '+%F %H:%M')"
    # 越界时 alert_check.py 输出「告警：…」、采集失败输出「指标采集失败：…」，直接用原文
    log ERROR "${CHECK_OUT:-${kind}（rc=${CHECK_RC}，无输出）}"

    if is_throttled "$kind"; then
        log INFO "同类告警 ${THROTTLE_MINUTES} 分钟内已发送过，本次跳过邮件"
        return 0
    fi

    body="$(mktemp "$LOG_DIR/.alert-body_XXXXXX")"
    {
        printf '间客权证 生产指标巡检告警\n\n'
        printf '时间：%s\n' "$(date '+%Y-%m-%d %H:%M:%S %Z')"
        printf '主机：%s\n' "$(hostname)"
        printf '类型：%s（alert_check.py 退出码 %s）\n' "$kind" "$CHECK_RC"
        printf '采集地址：%s（容器 %s 内）\n' "$ALERT_CHECK_BASE" "$SERVICE"
        printf '阈值来源：06-验收与发布 §8.3 ⑩（5xx / 登录失败 / 审计写失败 / 导出失败）\n\n'
        printf '%s\n' "${CHECK_RAW:-（无输出）}"
        printf '\n日志：%s\n' "$LOG_FILE"
        printf '排查：journalctl -u jiankesh-alert-check.service -n 50 --no-pager\n'
        printf '同类告警 %s 分钟内只发一封，故障持续时不会每 5 分钟重复。\n' "$THROTTLE_MINUTES"
    } >"$body"

    local rc=0
    send_alert_mail "$kind" "$subject" "$body" || rc=1
    rm -f "$body"
    return "$rc"
}

main "$@"
