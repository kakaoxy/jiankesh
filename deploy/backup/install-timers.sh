#!/usr/bin/env bash
#
# 安装/更新生产运维定时器（需求 065 每日备份 + 066 指标巡检告警）。
#
# 由 deploy-server.sh 在部署末尾以 root 调用；也可在服务器上手动重跑：
#   bash /root/jiankesh/backup/install-timers.sh
#
# 幂等：单元文件每次整体重写，可反复执行；backup/.env.backup-mail 缺失时只告警并
# 跳过安装（退出码 3），避免装一个必然失败的任务。
set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="${BACKUP_MAIL_PROJECT_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"
CONFIG_FILE="$PROJECT_DIR/backup/.env.backup-mail"
SERVICE_UNIT="/etc/systemd/system/jiankesh-backup-mail.service"
TIMER_UNIT="/etc/systemd/system/jiankesh-backup-mail.timer"
ALERT_SERVICE_UNIT="/etc/systemd/system/jiankesh-alert-check.service"
ALERT_TIMER_UNIT="/etc/systemd/system/jiankesh-alert-check.timer"
LOGROTATE_CONF="/etc/logrotate.d/jiankesh-ops"
LEGACY_LOGROTATE_CONF="/etc/logrotate.d/jiankesh-backup"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log() { printf '%b%s%b\n' "$GREEN" "[ops-timer] $*" "$NC"; }
warn() { printf '%b%s%b\n' "$YELLOW" "[ops-timer] $*" "$NC" >&2; }
fail() { printf '%b%s%b\n' "$RED" "[ops-timer] $*" "$NC" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "请以 root 运行（需要写 /etc/systemd/system 与 root 的备份目录）"
command -v systemctl >/dev/null 2>&1 || fail "未检测到 systemctl；请改用 cron 挂 $SCRIPT_DIR/backup-mail.sh"
[ -d /run/systemd/system ] || fail "systemd 未作为 PID 1 运行；请改用 cron 挂 $SCRIPT_DIR/backup-mail.sh"
[ -f "$SCRIPT_DIR/backup-mail.sh" ] || fail "缺少 $SCRIPT_DIR/backup-mail.sh"
[ -f "$SCRIPT_DIR/alert-check.sh" ] || fail "缺少 $SCRIPT_DIR/alert-check.sh"
[ -f "$SCRIPT_DIR/send-mail.py" ] || fail "缺少 $SCRIPT_DIR/send-mail.py"

mkdir -p "$PROJECT_DIR/logs" "$PROJECT_DIR/backups/daily"
chmod 700 "$PROJECT_DIR/logs" "$PROJECT_DIR/backups/daily"
chmod 700 "$SCRIPT_DIR/backup-mail.sh" "$SCRIPT_DIR/alert-check.sh" "$SCRIPT_DIR/install-timers.sh"
chmod 600 "$SCRIPT_DIR/send-mail.py"

if [ ! -f "$CONFIG_FILE" ]; then
    warn "未找到 $CONFIG_FILE，跳过定时器安装（备份与告警都不会启用）"
    warn "启用方法：cp $SCRIPT_DIR/.env.backup-mail.example $CONFIG_FILE && chmod 600 $CONFIG_FILE"
    warn "          填好 SMTP_USER / SMTP_PASS（QQ 邮箱授权码）后重跑本脚本"
    exit 3
fi
chmod 600 "$CONFIG_FILE"

log "写入 $SERVICE_UNIT ..."
cat >"$SERVICE_UNIT" <<EOF
[Unit]
Description=间客权证 生产数据库每日备份并邮件发送（需求 065）
Documentation=file://$PROJECT_DIR/backup/README.md
After=network-online.target docker.service
Wants=network-online.target docker.service

[Service]
Type=oneshot
WorkingDirectory=$PROJECT_DIR
Environment=TZ=Asia/Shanghai
ExecStart=/bin/bash $SCRIPT_DIR/backup-mail.sh
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=1800
EOF

log "写入 $TIMER_UNIT ..."
cat >"$TIMER_UNIT" <<EOF
[Unit]
Description=每天 23:30 备份生产数据库并邮件发送（需求 065）

[Timer]
OnCalendar=*-*-* 23:30:00
Timezone=Asia/Shanghai
Persistent=true
AccuracySec=1min
Unit=jiankesh-backup-mail.service

[Install]
WantedBy=timers.target
EOF

log "写入 $ALERT_SERVICE_UNIT ..."
cat >"$ALERT_SERVICE_UNIT" <<EOF
[Unit]
Description=间客权证 生产指标巡检与邮件告警（需求 066）
Documentation=file://$PROJECT_DIR/backup/README.md
After=network-online.target docker.service
Wants=network-online.target docker.service

[Service]
Type=oneshot
WorkingDirectory=$PROJECT_DIR
Environment=TZ=Asia/Shanghai
ExecStart=/bin/bash $SCRIPT_DIR/alert-check.sh
Nice=10
IOSchedulingClass=idle
TimeoutStartSec=300
EOF

log "写入 $ALERT_TIMER_UNIT ..."
cat >"$ALERT_TIMER_UNIT" <<EOF
[Unit]
Description=每 5 分钟巡检生产指标，越界即邮件告警（需求 066）

[Timer]
OnCalendar=*:0/5
AccuracySec=30s
Persistent=false
Unit=jiankesh-alert-check.service

[Install]
WantedBy=timers.target
EOF

log "写入 $LOGROTATE_CONF ..."
cat >"$LOGROTATE_CONF" <<EOF
# 生产运维日志（需求 065 备份 + 066 巡检，由 deploy/backup/install-timers.sh 维护）
$PROJECT_DIR/logs/backup-mail.log
$PROJECT_DIR/logs/alert-check.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0600 root root
}
EOF

# 旧版安装器只写了一处 logrotate 配置，改名后清理，避免同一日志被两份规则处理
if [ -f "$LEGACY_LOGROTATE_CONF" ]; then
    rm -f "$LEGACY_LOGROTATE_CONF"
    log "已清理旧配置 $LEGACY_LOGROTATE_CONF"
fi

chmod 644 "$SERVICE_UNIT" "$TIMER_UNIT" "$ALERT_SERVICE_UNIT" "$ALERT_TIMER_UNIT" "$LOGROTATE_CONF"
systemctl daemon-reload
systemctl enable --now jiankesh-backup-mail.timer
systemctl enable --now jiankesh-alert-check.timer

log "已启用；下次触发时间："
systemctl list-timers 'jiankesh-*' --no-pager --all || true
log "手动跑一次备份：systemctl start jiankesh-backup-mail.service"
log "手动跑一次巡检：systemctl start jiankesh-alert-check.service"
log "查看结果：journalctl -u jiankesh-backup-mail.service -n 30 --no-pager"
