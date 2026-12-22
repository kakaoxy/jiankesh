# REPORT 2026-12-22 065 生产数据库每日邮件备份

- 需求：[065 生产数据库每日邮件备份](../To-do/065-生产数据库每日邮件备份.md)
- 环境：本地 macOS（开发库 `jiankesh`）+ 生产 ECS `8.153.157.189`（Ubuntu 26.04 / systemd 259 / Docker）
- 结论：备份、定时器、保留策略、恢复演练、邮件投递均已在生产验证通过（用户已回执收件）；066 指标巡检告警同日上线并验证；待当晚 23:30 首次自动投递核对。
- 隐私：本文件不含客户数据、授权码、SMTP 密码与完整发件地址；日志引用只保留大小、哈希、表数与状态。

## 1. 生产只读预检

| 检查 | 结果 |
|---|---|
| systemd 版本（timer `Timezone=` 需 ≥247） | `systemd 259 (259.9-0ubuntu0.1)` |
| Python 标准库 | `import smtplib, ssl, email.message, hashlib` → ok |
| `pg_dump` 同一命令（压缩到 /dev/null） | `73432` 字节 |
| 工具 | `flock/logger/logrotate/bash/python3/gzip/sha256sum` 均在 |
| 磁盘 | `free_mb=23679` |
| 网络 | `smtp.qq.com:465` IPv4 握手成功、EHLO 正常；IPv6 不可达（正常）；25 端口不通（阿里云默认） |
| 同名单元冲突 | `systemctl list-unit-files | grep -c jiankesh` → 0 |

## 2. 本地验证

| 项 | 命令 | 结果 |
|---|---|---|
| 语法 | `bash -n deploy/backup/{backup-mail,install-timer}.sh deploy-{local,server}.sh`；AST 解析 `send-mail.py` | 全部通过 |
| 备份 + 演练邮件 | `BACKUP_MAIL_PROJECT_DIR=tmp/backup-mail-test COMPOSE_FILE=docker-compose.yml bash backup/backup-mail.sh --dry-run` | `75 KB / 表 47 / sha256=3d430b8d…`；`.eml` 回读：中文主题正确、附件 77,304 字节且 sha256 与源文件一致 |
| 保留策略 | `RETENTION_DAYS=2` 连跑 3 次 | `清理旧备份 1 份，保留 2 份`；目录只剩 2 个 |
| 恢复演练 | `--restore-check` | `导入成功，表数 47（与生产一致），临时库已删除` |
| 失败路径 | `SMTP_HOST=127.0.0.1 SMTP_PORT=1`（run 模式） | 退出码 1、本地副本保留、日志含 `ConnectionRefused`、未写成功状态文件 |
| SMTP 端到端 | 本地自签 TLS SMTP 服务（测试专用 trust 补丁，生产代码未改） | `accepted: 127.0.0.1:8465 → …｜105107 字节`；服务端收到附件 77,306 字节，sha256 与本地文件一致 |
| 535 分支 | 本地 stub 返回 QQ 同款 535 | 输出「QQ 邮箱通常表示 POP3/IMAP/SMTP 服务未开启或授权码已失效…」可执行提示 |
| 多收件人 | `MAIL_TO=a@x,b@y` | `To` 头两个地址；非法地址 `not-an-address` → 直接报错退出 |
| 单元文件 | `ubuntu:22.04` 容器内生成 | `OnCalendar=*-*-* 23:30:00`、`Timezone=Asia/Shanghai`、`Persistent=true`、`ExecStart=/bin/bash <项目>/backup/backup-mail.sh`；权限 600/700/644 |

## 3. 生产安装与定时器

```
$ bash backup/install-timer.sh
[backup-timer] 写入 /etc/systemd/system/jiankesh-backup-mail.service ...
[backup-timer] 写入 /etc/systemd/system/jiankesh-backup-mail.timer ...
[backup-timer] 写入 /etc/logrotate.d/jiankesh-backup ...
Created symlink '/etc/systemd/system/timers.target.wants/jiankesh-backup-mail.timer' → '...'
NEXT                         LEFT     LAST PASSED UNIT
Tue 2026-12-22 23:30:00 CST  4h 53min -    -     jiankesh-backup-mail.timer
```

- `systemd-analyze calendar "*-*-* 23:30:00"` → `Next elapse: Tue 2026-12-22 23:30:00 CST`。
- 幂等：再执行一次安装脚本成功，`list-timers` 仍只有 1 个 timer。
- 权限：`600 root:root backup/.env.backup-mail`、`700 backup/backup-mail.sh`、`600 backup/send-mail.py`、`700 logs`、`700 backups/daily`、`644` 两个单元 + logrotate。

## 3.1 部署接线（`./deploy-local.sh` 全量部署，2026-12-22 18:47–18:49）

```
[server] 执行数据库迁移...  INFO  [alembic.runtime.migration] Context impl PostgresqlImpl.
[server] ✅ backend 健康（6s）
[server] ✅ frontend 健康（6s）
[server] ✅ 冒烟检查通过
[server] 安装每日邮件备份定时器（缺配置会跳过）...
[backup-timer] 已启用；下次触发时间：
Tue 2026-12-22 23:30:00 CST 4h 40min - - jiankesh-backup-mail.timer jiankesh-backup-mail.service
[server] ✅ 每日邮件备份已启用（每天 23:30...）
[deploy] 公网访问检查通过：https://jiankesh.net/api/v1/health
```

- 文件一致性（本地 vs 服务器，sha256 前 16 位）：`backup-mail.sh 02ea12328cee08b0`、`send-mail.py 6e6e688d6f6a24e2`、`install-timer.sh c769f11fb7f2b56e`、`.env.backup-mail fbc7aa09433c4dd3`，全部一致 → 上传路径与「配置已存在时不覆盖」均生效。
- 部署后：`is-enabled=enabled`、`is-active=active`、`Next 2026-12-22 23:30:00 CST`；`backup/`、`logs/`、`backups/`、`backups/daily/` 均 `700 root:root`，配置 `600`；`/api/v1/health` → `{"status":"ok"}`。

## 4. 生产实跑（成功）

```
2026-12-22 18:45:20 [INFO] 配置就绪：smtp=smtp.qq.com:465 收件人=2 个 保留=30天 附件上限=40MB
2026-12-22 18:45:20 [INFO] 预检通过：磁盘可用 23678MB
2026-12-22 18:45:20 [INFO] db 容器就绪（等待 0s）
2026-12-22 18:45:20 [INFO] 开始备份：服务 db（docker-compose.prod.yml）
2026-12-22 18:45:20 [INFO] 备份完成：jiankesh_20261222_184520.sql.gz 72 KB 表 47 个 sha256=495601e7…
2026-12-22 18:45:22 [INFO] accepted: smtp.qq.com:465 → 52151972@qq.com, kakaoxy@hotmail.com｜100873 字节｜主题：[间客权证] 数据库备份 2026-12-22 72 KB
2026-12-22 18:45:22 [INFO] accepted: 附件 jiankesh_20261222_184520.sql.gz（73428 字节，sha256 495601e7…）
2026-12-22 18:45:22 [INFO] 完成：jiankesh_20261222_184520.sql.gz 已邮件发送
jiankesh-backup-mail.service: Deactivated successfully.
```

状态文件：

```
last_success_at=2026-12-22 18:45:22 CST
file=/root/jiankesh/backups/daily/jiankesh_20261222_184520.sql.gz
size_bytes=73428
sha256=495601e756b41d33e01329c0f90831cfb5c7178bf8a0c04ccf497261da231026
tables=47
```

## 5. 生产恢复演练

```
$ bash backup/backup-mail.sh --restore-check
[INFO] 恢复演练开始：jiankesh_20261222_183639.sql.gz → 临时库 jiankesh_restore_check_1797935880
[INFO] 恢复演练通过：… 导入成功，表数 47（与生产一致），临时库已删除
```

## 6. 故障与处理记录

| 现象 | 根因 | 处理 |
|---|---|---|
| 首次运行 `SMTPServerDisconnected: Connection unexpectedly closed` | `SMTP_USER` 填成了收件邮箱（52151972@qq.com），而授权码属于另一个发件邮箱 | 改 `SMTP_USER` / `MAIL_FROM` 为该授权码所属邮箱后重跑即成功 |
| 逐字节诊断 | `AUTH LOGIN` → `535 Login fail. Account is abnormal, service is not open, password is incorrect, login frequency limited, or system is busy.`；同一授权码 `imap.qq.com:993` 同样被拒 | 确认网络与客户端无误后定位到账号侧；已在 `send-mail.py` 把 535/断链翻译成可执行提示，并写入排障表 |
| journal 每条日志出现两次 | `log()` 同时写 stderr（systemd 收进 journal）与 `logger`（syslog 再进 journal） | 仅在无 `JOURNAL_STREAM`（非 systemd）时才写 syslog |
| `gzip: stdout: Broken pipe` 噪音 | 校验时 `head -n 5` 提前关闭管道 | 校验管道 `gzip -dc … 2>/dev/null` |
| 首次整包部署失败（本地） | buildx 需写 `~/.docker/buildx`，超出工作区写权限 | 以完整权限重跑 `./deploy-local.sh` |

## 7. 未覆盖 / 待确认

- ✅ 用户回执（2026-12-22）：`52151972@qq.com` 与 `kakaoxy@hotmail.com` 均收到备份邮件；`MAIL_TO` 已恢复为仅 `52151972@qq.com`（服务器已同步）。
- ⏳ 当晚 23:30 首次自动投递：次日核对 `journalctl -u jiankesh-backup-mail.service` 时间戳与收件箱。
- ⚠️ 备份不含 OSS 附件文件与数据库角色（`T#BK-3`）；附件为明文整库（决策 D1）。

## 8. 066 指标巡检告警（2026-12-22 19:00 前后）

- 部署（18:57）：`./deploy-local.sh` 尾部 `install-timers.sh` 写入 `jiankesh-alert-check.{service,timer}`，`已清理旧配置 /etc/logrotate.d/jiankesh-backup`，`2 timers listed`（`alert-check` 下轮 `19:00:00`）。
- 手动：`systemctl start jiankesh-alert-check.service` → `Result=success`；journald `巡检正常：4 项指标均未越界`。
- 自动：19:00:01 定时触发 `巡检正常：4 项指标均未越界`；`state.json`（`data/alert/`，uid 1001）5 项指标全 0。
- 演练（采集失败）：`ALERT_CHECK_BASE=http://127.0.0.1:9 bash backup/alert-check.sh` → `指标采集失败（rc=2）…Connection refused` → `accepted: smtp.qq.com:465 → 52151972@qq.com, kakaoxy@hotmail.com｜1041 字节｜主题：[间客权证] 指标采集失败 2026-12-22 18:58`；节流文件 `指标采集失败|1797937102`。
- 节流复跑：`同类告警 30 分钟内已发送过，本次跳过邮件`，退出码 0，无第二封。
- 收件人回退并同步服务器：`MAIL_TO=52151972@qq.com`（600）。
- 本地逻辑：假 docker 注入 rc=0/1/2 + 缺配置 5 个用例按预期（见 066 §8.1）。
- ⚠️ 未覆盖：rc=1 真实越界未在生产人为制造；无恢复通知。
