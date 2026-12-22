# 生产数据库每日邮件备份

需求文档：[065 生产数据库每日邮件备份](../../docs/To-do/065-生产数据库每日邮件备份.md)

每天 **23:30（Asia/Shanghai）** 由 systemd timer 执行：`pg_dump` 整库逻辑备份 → gzip → 校验 → 落盘 `backups/daily/`（保留 30 天）→ 通过 QQ 邮箱 SMTP（465/SSL）发到 `52151972@qq.com`。每天应收到一封带附件的邮件；**收不到邮件就是故障信号**。

## 文件

| 文件 | 作用 |
|---|---|
| `backup-mail.sh` | 备份 + 校验 + 保留清理 + 发信；`--dry-run` 只落盘不发信，`--restore-check` 恢复演练 |
| `send-mail.py` | 极简 SMTPS 客户端（仅标准库），授权码只从环境变量 `SMTP_PASS` 读取 |
| `install-timer.sh` | 安装/更新 systemd 单元与 logrotate 配置，幂等，需 root |
| `.env.backup-mail.example` | 配置模板；真实配置为同目录 `.env.backup-mail`（600，不入库） |

## 服务器上的位置

```
/root/jiankesh/
├── backup/
│   ├── backup-mail.sh          # 700
│   ├── send-mail.py            # 600
│   ├── install-timer.sh        # 700
│   ├── README.md
│   └── .env.backup-mail        # 600，含 QQ 授权码
├── backups/daily/              # 700，每日副本（保留 30 天）
└── logs/backup-mail.log        # 600，logrotate 保留 14 天
```

systemd：

- `jiankesh-backup-mail.timer`：`OnCalendar=*-*-* 23:30:00`、`Timezone=Asia/Shanghai`、`Persistent=true`（宕机/重启后补跑一次）。
- `jiankesh-backup-mail.service`：`Type=oneshot`，`ExecStart=/bin/bash <项目目录>/backup/backup-mail.sh`。
- `Persistent=true` 意味着机器在 23:30 关机、次日开机时会补跑一次。

`deploy-server.sh` 每次部署都会调用 `install-timer.sh` 重写这三个配置文件（缺 `.env.backup-mail` 时只告警跳过，不阻断部署）。

## 启用（首次）

```bash
# 1. 本地准备配置（含授权码，gitignored）
cp deploy/backup/.env.backup-mail.example deploy/backup/.env.backup-mail
chmod 600 deploy/backup/.env.backup-mail
$EDITOR deploy/backup/.env.backup-mail      # 填 SMTP_PASS

# 2. 部署（会同时上传脚本与配置、安装定时器）
./deploy-local.sh

# 3. 手动跑一次并确认收信
ssh ... 'systemctl start jiankesh-backup-mail.service && journalctl -u jiankesh-backup-mail.service -n 40 --no-pager'
```

只更新定时器（不重新部署镜像）：

```bash
scp deploy/backup/{backup-mail.sh,send-mail.py,install-timer.sh} root@服务器:/root/jiankesh/backup/
ssh root@服务器 'bash /root/jiankesh/backup/install-timer.sh'
```

## 日常检查

```bash
systemctl list-timers jiankesh-backup-mail.timer    # 下次触发时间
systemctl status jiankesh-backup-mail.service       # 最近一次结果
journalctl -u jiankesh-backup-mail.service -n 50 --no-pager
tail -n 50 /root/jiankesh/logs/backup-mail.log
cat /root/jiankesh/logs/backup-mail.state           # 最近一次成功的文件/大小/sha256
ls -l /root/jiankesh/backups/daily/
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
| 日志 `535 Login fail` 或 `服务器在认证阶段断开` | **账号侧问题，不是脚本问题**：QQ 邮箱 → 设置 → 账号 → 开启「POP3/IMAP/SMTP/Exchange/CardDAV/CalDAV 服务」里的 IMAP/SMTP 与 POP3/SMTP（两个开关），**重新生成授权码**（每次生成旧码立即失效），更新 `.env.backup-mail` 后 `systemctl start` 重试 |
| 同上但确认已开启 | 同一授权码用 IMAP 登录也被拒 = 授权码本身无效；检查是否复制了登录密码/独立密码而非 16 位授权码，或账号被风控（换设备/异地登录需等待或先在网页版登录一次） |
| 日志 `accepted: 否｜TimeoutError` | 服务器出网 465 被拦（阿里云安全组默认放行出网，25 端口不通是正常的）；不要把端口改成 25 |
| 邮件躺在垃圾箱 | 在 QQ 邮箱把发件人加入白名单/联系人；这是 `T#BK-1` |
| 没收到邮件、`list-timers` 下次触发正常 | 看 `journalctl`；若失败原因不可见（如整机宕机），本地 `backups/daily/` 仍有副本 |
| `backups/daily` 超过 30 份 | 检查 `RETENTION_DAYS` 配置与 `prune_backups` 日志 |
| 备份 12 MB 的库约 70 KB | 附件上限 40 MB，超过只发告警不发附件（`T#BK-2`） |

## 注意事项

- 备份附件含**真实客户 PII**（需求 065 决策 D1 为明文发送）：不得转发、不得存进聊天/网盘/代码库，日志里只允许出现大小、哈希与状态。
- 授权码只存在于服务器 `backup/.env.backup-mail`（600）与本地同路径文件；不要写进 issue、文档或提交。
