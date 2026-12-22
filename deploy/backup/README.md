# 生产运维脚本：每日备份 + 指标巡检告警

需求文档：[065 生产数据库每日邮件备份](../../docs/To-do/065-生产数据库每日邮件备份.md) · [066 生产指标巡检与邮件告警](../../docs/To-do/066-生产指标巡检邮件告警.md)

两条与部署解耦的兜底链路，共用一套发信配置与发信脚本：

| 定时器 | 频率 | 做什么 |
|---|---|---|
| `jiankesh-backup-mail.timer` | 每天 **23:30**（Asia/Shanghai） | `pg_dump` 整库 → gzip → 校验 → 落盘 `backups/daily/`（保留 30 天）→ 邮件发到 `52151972@qq.com` |
| `jiankesh-alert-check.timer` | 每 **5 分钟** | 容器内跑 `backend/scripts/alert_check.py` 读 `/metrics`，5xx / 登录失败 / 审计写失败 / 导出失败越界即发邮件；异常 30 分钟节流 |

**每天应收到一封备份邮件**；备份邮件缺席 = 备份链路故障。巡检正常时**不发邮件**，收到巡检邮件才需要处理。

## 文件

| 文件 | 作用 |
|---|---|
| `backup-mail.sh` | 备份 + 校验 + 保留清理 + 发信；`--dry-run` 只落盘不发信，`--restore-check` 恢复演练 |
| `alert-check.sh` | 指标巡检 + 越界/采集失败邮件告警（节流见下） |
| `send-mail.py` | 极简 SMTPS 客户端（仅标准库），两者共用；授权码只从环境变量 `SMTP_PASS` 读取 |
| `install-timers.sh` | 安装/更新四个 systemd 单元（两个 service + 两个 timer）与 logrotate，幂等，需 root |
| `.env.backup-mail.example` | 配置模板；真实配置为同目录 `.env.backup-mail`（600，不入库） |

## 服务器上的位置

```
/root/jiankesh/
├── backup/
│   ├── backup-mail.sh          # 700
│   ├── alert-check.sh          # 700
│   ├── send-mail.py            # 600
│   ├── install-timers.sh       # 700
│   ├── README.md
│   └── .env.backup-mail        # 600，含 QQ 授权码（备份与告警共用）
├── backups/daily/              # 700，每日副本（保留 30 天）
├── data/alert/state.json       # 600，uid 1001，巡检增量基线（容器内 /app/tmp/alert）
└── logs/
    ├── backup-mail.log         # 600，logrotate 14 天
    ├── alert-check.log         # 600，logrotate 14 天
    ├── backup-mail.state       # 最近一次成功备份（文件/大小/sha256/表数）
    └── .alert-check.last       # 告警节流记录（类型 + 时间戳）
```

systemd 与轮转：

- `jiankesh-backup-mail.timer`：`OnCalendar=*-*-* 23:30:00`、`Timezone=Asia/Shanghai`、`Persistent=true`（宕机/重启后补跑一次）。
- `jiankesh-alert-check.timer`：`OnCalendar=*:0/5`、`AccuracySec=30s`、`Persistent=false`（5 分钟粒度不补跑）。
- 两个 service 都是 `Type=oneshot`，`ExecStart=/bin/bash <项目目录>/backup/<脚本>`。
- `/etc/logrotate.d/jiankesh-ops`：两份日志按天轮转、保留 14 天。

`deploy-server.sh` 每次部署都会调用 `install-timers.sh` 重写这些配置（缺 `.env.backup-mail` 时只告警跳过，不阻断部署）。

## 指标巡检告警（066）怎么工作

1. `/metrics` 只在容器网络暴露（`backend` 不映射宿主端口），所以巡检在容器内执行：
   `docker compose exec -T backend python scripts/alert_check.py --state /app/tmp/alert/state.json`。
2. 状态文件通过 compose 挂载落在宿主机 `data/alert/`，**跨部署保留**；否则每次重建容器都会丢基线、漏掉一整个采样窗口。
3. 退出码：`0` 正常（不发信）/ `1` 有指标越界 / `2` 采集失败（`/metrics` 不可达、token 缺失、容器没起）。
4. 节流：同类告警 30 分钟内只发一封（`THROTTLE_MINUTES`），故障持续时不会每 5 分钟刷一封；故障解除不发「已恢复」。
5. 阈值沿用 `06-验收与发布` §8.3 ⑩ 的既有口径，本次不改。

手动跑一次巡检（正常时只打日志）：

```bash
systemctl start jiankesh-alert-check.service
journalctl -u jiankesh-alert-check.service -n 30 --no-pager
```

演练告警邮件（把采集地址指向关闭端口，**会真的发一封邮件**）：

```bash
cd /root/jiankesh && ALERT_CHECK_BASE=http://127.0.0.1:9 bash backup/alert-check.sh
```

## 启用（首次）

```bash
# 1. 本地准备配置（含授权码，gitignored）
cp deploy/backup/.env.backup-mail.example deploy/backup/.env.backup-mail
chmod 600 deploy/backup/.env.backup-mail
$EDITOR deploy/backup/.env.backup-mail      # 填 SMTP_PASS

# 2. 部署（会同时上传脚本与配置、安装两个定时器、创建 data/alert）
./deploy-local.sh

# 3. 手动各跑一次并确认
ssh ... 'systemctl start jiankesh-backup-mail.service && journalctl -u jiankesh-backup-mail.service -n 40 --no-pager'
ssh ... 'systemctl start jiankesh-alert-check.service && journalctl -u jiankesh-alert-check.service -n 20 --no-pager'
```

只更新脚本与定时器（不重新部署镜像）：

```bash
scp deploy/backup/{backup-mail.sh,alert-check.sh,send-mail.py,install-timers.sh} root@服务器:/root/jiankesh/backup/
ssh root@服务器 'bash /root/jiankesh/backup/install-timers.sh'
```

## 日常检查

```bash
systemctl list-timers 'jiankesh-*'                  # 两个定时器的下次触发
systemctl status jiankesh-backup-mail.service       # 最近一次备份结果
systemctl status jiankesh-alert-check.service       # 最近一次巡检结果
journalctl -u jiankesh-alert-check.service -n 50 --no-pager
tail -n 50 /root/jiankesh/logs/backup-mail.log
tail -n 50 /root/jiankesh/logs/alert-check.log
cat /root/jiankesh/logs/backup-mail.state           # 最近一次成功的文件/大小/sha256
ls -l /root/jiankesh/backups/daily/
cat /root/jiankesh/data/alert/state.json           # 巡检采样基线
```

## 恢复

```bash
# 方式一：用服务器本地副本（联上邮箱附件后同样适用）
gunzip -c /root/jiankesh/backups/daily/jiankesh_<日期>.sql.gz \
  | docker compose -f docker-compose.prod.yml exec -T db \
      psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d <目标库>

# 方式二：演练（自动建临时库、导入、比对表数、删库，不动业务库）
bash /root/jiankesh/backup/backup-mail.sh --restore-check
```

注意：dump 由 `pg_dump --no-owner --no-privileges` 生成，不含角色与权限；恢复目标库需已存在。附件文件（OSS 对象）与数据库角色**不在**备份范围内，完整灾难恢复还需 OSS 与 `.env`。

## 排障

| 现象 | 处理 |
|---|---|
| 备份日志 `535 Login fail` 或 `服务器在认证阶段断开` | **账号侧问题，不是脚本问题**：QQ 邮箱 → 设置 → 账号 → 开启「POP3/IMAP/SMTP/Exchange/CardDAV/CalDAV 服务」里的 IMAP/SMTP 与 POP3/SMTP（两个开关），**重新生成授权码**（每次生成旧码立即失效），更新 `.env.backup-mail` 后 `systemctl start` 重试 |
| 同上但确认已开启 | 同一授权码用 IMAP 登录也被拒 = 授权码本身无效；检查是否复制了登录密码/独立密码而非 16 位授权码，或账号被风控 |
| 邮件躺在垃圾箱 | QQ/其它邮箱把发件人加入白名单；这是 `T#BK-1` |
| `SMTP_USER` / `MAIL_FROM` 填错 | 必须是**持有授权码的那个邮箱**，且两者一致；QQ 校验发件人 = 登录账号，不一致直接 535 |
| 没收到备份邮件 | 看 `journalctl -u jiankesh-backup-mail.service`；若整机宕机，`backups/daily/` 仍有本地副本，`Persistent=true` 会在重启后补跑一次 |
| 收到「指标采集失败」 | `/metrics` 不可达或 `METRICS_TOKEN` 缺失：`docker compose ps`、`.env` 的 `METRICS_TOKEN`、`curl -H "Authorization: Bearer $METRICS_TOKEN" http://127.0.0.1:8000/metrics`（容器内） |
| 收到「指标告警」 | 正文列出越界指标与增量；按 06 §8.3 ⑩ 的口径排查后，状态文件会在下一轮自动归零 |
| `backups/daily` 超过 30 份 | 检查 `RETENTION_DAYS` 配置与 `prune_backups` 日志 |
| 附件 12 MB 的库约 70 KB | 附件上限 40 MB，超过只发告警不发附件（`T#BK-2`） |

## 注意事项

- 备份附件含**真实客户 PII**（需求 065 决策 D1 为明文发送）：不得转发、不得存进聊天/网盘/代码库，日志里只允许出现大小、哈希与状态。
- 授权码只存在于服务器 `backup/.env.backup-mail`（600）与本地同路径文件；不要写进 issue、文档或提交。
- 巡检告警正文只含指标名与增量，不含业务数据。
