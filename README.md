# 间客权证

- 域名：<https://jiankesh.net>

间客权证（房屋交易按揭订单管理系统）面向房屋交易按揭业务：PC 管理端负责销售报单、跟单复核、支行签约、合同审批、放款与财务结算；微信小程序面向销售/报单人提供报单、订单进度、合同确认与消息通知。三端共用一套后端 API 与 OpenAPI 契约。

## 技术栈

| 端 | 技术 |
|---|---|
| `backend/` | FastAPI · SQLAlchemy 2（同步）· PostgreSQL · Alembic · Python 3.12 + uv |
| `frontend/` | Next.js 16 App Router · TypeScript · Tailwind CSS v4 · shadcn/ui · pnpm |
| `miniapp/` | 原生微信小程序 · TypeScript 编译插件 |
| 基础设施 | Docker Compose 仅启动 PostgreSQL 16，应用本地直跑 |

## 目录

```
.
├── backend/                 # FastAPI 后端
├── frontend/                # PC 管理端
├── miniapp/                 # 原生微信小程序
├── docs/Base/               # 业务规范、项目基础信息
├── docs/To-do/              # 当前需求
├── dev-start.sh             # 开发环境一键启动/停止
├── deploy-local.sh          # 生产部署：本地构建、传输、触发远程部署
├── deploy-server.sh         # 生产部署：服务器端执行
├── scripts/gen-api.sh       # OpenAPI → 三端类型
├── scripts/ssh-ecs.sh       # ECS SSH 连接
├── deploy/nginx/            # 生产 nginx（HTTP 引导 + HTTPS 反代）
├── docker-compose.yml       # 本地 PostgreSQL
├── docker-compose.prod.yml  # 生产编排（db/backend/frontend）
└── .github/workflows/ci.yml # CI
```

## 环境要求

- Node.js ≥ 20.9，pnpm 9（仓库使用 pnpm）
- Python 3.12 + [uv](https://docs.astral.sh/uv/)
- Docker + Docker Compose
- 微信开发者工具（开发小程序时需要）

## 快速开始

### 一键启动（推荐）

```bash
./dev-start.sh        # 启动 PostgreSQL + 后端 + 前端（自动执行数据库迁移）
```

常用命令：

```bash
./dev-start.sh db     # 仅启动数据库
./dev-start.sh status # 查看容器与端口状态
./dev-start.sh logs   # 查看数据库日志
./dev-start.sh stop   # 停止数据库容器
./dev-start.sh down   # 停止并删除数据库容器（保留数据卷）
```

默认后端 `8000`、前端 `3000`；端口被占用时可用 `BACKEND_PORT=8010 FRONTEND_PORT=3001 ./dev-start.sh` 覆盖。数据库端口自动读取根目录 `.env` 或 `backend/.env` 中的配置。

### 1. 启动 PostgreSQL

```bash
docker compose up -d db
docker compose ps
```

默认连接：`postgresql+psycopg://jiankesh:jiankesh_dev@127.0.0.1:5432/jiankesh`。

> 若本机 5432 已被其他 PostgreSQL 占用，可用 `POSTGRES_PORT=5433 docker compose up -d db` 启动，并同步修改 `backend/.env` 中 `DATABASE_URL` 的端口。

### 2. 启动后端

```bash
cd backend
cp .env.example .env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

- 健康检查：<http://127.0.0.1:8000/api/v1/health>
- API 文档：<http://127.0.0.1:8000/docs>

### 3. 启动 PC 前端

```bash
cd frontend
pnpm install
pnpm dev
```

打开 <http://localhost:3000>。

### 4. 启动小程序

```bash
cd miniapp
pnpm install
pnpm gen:config
pnpm gen:api
```

用微信开发者工具导入 `miniapp/` 目录。小程序 AppID 不入库：导入前写入本地 `miniapp/project.private.config.json`
（已被 git 忽略，说明见 [miniapp/README.md](miniapp/README.md)）；真机与发布仍需完成微信审核与真机验证。

`pnpm gen:config` 按微信环境版本生成三档接口地址：开发者工具/真机调试/预览走本机（`http://127.0.0.1:8000/api/v1`），体验版与正式版走生产（`https://jiankesh.net/api/v1`）。发布前需在微信公众平台把该域名配置为 request / uploadFile / downloadFile 合法域名，步骤见 [034](docs/To-do/034-小程序生产环境地址与发布配置.md)。

## OpenAPI 类型

API 类型禁止手写。修改后端 Pydantic/路由后，在仓库根目录执行：

```bash
./scripts/gen-api.sh
```

该脚本依次导出 `backend/openapi.json`、生成 `frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts`。

## 本地校验

```bash
# 后端
cd backend
uv run ruff check .
uv run ruff format --check .
uv run pytest

# 前端
cd frontend
pnpm lint
pnpm typecheck
pnpm build

# 小程序
cd miniapp
pnpm typecheck
```

## 生产部署

生产环境使用 `docker-compose.prod.yml` 运行 PostgreSQL、后端与前端。宿主机 nginx 监听 `80/443`，反向代理到前端容器 `127.0.0.1:3000`；后端与数据库不映射宿主端口。nginx 配置在 `deploy/nginx/`，证书由 Certbot 管理，步骤见 [006 域名与 HTTPS](docs/Done/006-域名与HTTPS.md)。

小程序体验版/正式版的接口地址为 `https://jiankesh.net/api/v1`：复用前端容器对 `/api/v1/*` 的 rewrite 转发，不另开 `api.` 子域；前端容器不可用时小程序接口同时不可用（见 [034](docs/To-do/034-小程序生产环境地址与发布配置.md) §6 T3）。

### 首次部署

1. 先在服务器完成 nginx、DNS 与证书配置，见 [006 域名与 HTTPS](docs/Done/006-域名与HTTPS.md)（前端容器只监听回环端口）。

2. 在根目录 `.env` 中配置部署目标（该文件已被 gitignore）：

   ```bash
   DEPLOY_HOST=服务器公网IP
   DEPLOY_USER=root
   DEPLOY_PORT=22
   DEPLOY_SSH_KEY_PATH=/绝对路径/私钥.pem
   DEPLOY_PATH=/root/jiankesh
   DEPLOY_PUBLIC_ORIGIN=https://jiankesh.net
   ```

   `DEPLOY_PUBLIC_ORIGIN` 必填且必须是 `https://`：生产环境强制 `COOKIE_SECURE=true`，后端启动时会拒绝不一致的配置。

3. 确认本地可用 `docker buildx`，且 SSH 私钥可免密登录服务器。

4. 执行：

   ```bash
   ./deploy-local.sh
   ```

首次运行会自动生成 `.env.production`（随机数据库密码、`AUTH_HMAC_SECRET`、`METRICS_TOKEN` 与初始管理员密码），并只在服务器没有 `.env` 时上传。初始管理员账号默认为 `admin`，密码保存在本地 `.env.production`（权限 600），首次登录后必须修改。

生成的配置还包含订单附件 OSS 占位（`ORDER_ATTACHMENT_BACKEND=oss`、内网 endpoint、bucket `jiankesh-order`）。首次运行会生成 `.env.production`，此时 OSS 的 `OSS_ACCESS_KEY_ID` / `OSS_ACCESS_KEY_SECRET` 为 `CHANGE_ME`，预检会直接失败；在本地 `.env.production` 中填入 RAM 子账号的 AccessKey 后再次执行 `./deploy-local.sh` 即可（不要把真实 AK 写进受版本控制的 `.env.production.example`）。

### 后续部署

```bash
./deploy-local.sh            # 构建 + 传输 + 远端部署
SYNC_ENV=1 ./deploy-local.sh # 用本地 .env.production 覆盖服务器 .env（谨慎）
NO_CACHE=1 ./deploy-local.sh # 不使用构建缓存
```

> `SYNC_ENV=1` 会用本地 `.env.production` 覆盖服务器 `.env`；服务器 `.env` 还承载 `WECHAT_OA_*` 等后补配置，覆盖前先备份并合并。

`FRONTEND_PORT`（默认 `3000`）只控制前端容器的宿主机回环端口，不对外暴露；公网入口固定由 nginx 的 `80/443` 承担。

服务器端每次部署会先把现有数据库备份到 `backups/`（保留 7 份），再执行 `alembic upgrade head`、幂等创建初始管理员、启动服务并做健康检查。服务器上的持久化数据：

- `pgdata` Docker 命名卷：PostgreSQL 数据；
- `data/audit-exports/`：审计导出文件（容器 uid 1001 可写）；
- `backups/`：数据库备份（root-only，容器不可读）。

### 订单附件存储（OSS）

生产附件写入阿里云 OSS（华东2 上海、私有、版本控制已开），ECS 通过内网 endpoint `oss-cn-shanghai-internal.aliyuncs.com` 访问；数据库只保存对象 key，下载由后端鉴权后流式代理。相关配置项：

```dotenv
ORDER_ATTACHMENT_BACKEND=oss
OSS_ENDPOINT=https://oss-cn-shanghai-internal.aliyuncs.com
OSS_BUCKET=jiankesh-order
OSS_ACCESS_KEY_ID=...
OSS_ACCESS_KEY_SECRET=...
OSS_ATTACHMENT_PREFIX=order-attachments
```

AccessKey 使用 RAM 子账号，权限限制到该 bucket 及 `order-attachments/*`（`PutObject/GetObject/DeleteObject/GetObjectVersion/DeleteObjectVersion/ListObjectVersions`）。生产环境启动时会校验上述配置，缺失即失败；开发环境默认 `ORDER_ATTACHMENT_BACKEND=local`，附件落在 `backend/var/order-attachments/`，不影响生产。详见 [016 订单附件对象存储](docs/Done/016-订单附件对象存储.md)。

### 域名与 HTTPS

正式入口为 <https://jiankesh.net>（`www` 301 到裸域）。宿主机 nginx 终止 TLS，证书由 Certbot 通过 webroot 签发，`certbot.timer` 自动续期并重载 nginx。服务器 `.env` 使用 `APP_ORIGIN=https://jiankesh.net`、同源 `CORS_ORIGINS`、`COOKIE_SECURE=true`；具体步骤与验收记录见 [006 域名与 HTTPS](docs/Done/006-域名与HTTPS.md)。

### 每日备份与指标告警（邮件）

两条与部署解耦的兜底链路，共用一套发信配置（`deploy/backup/.env.backup-mail`，600，gitignored），邮件发到 `52151972@qq.com`：

- **每日备份**：每天 **23:30（Asia/Shanghai）** 用 systemd timer 执行整库 `pg_dump`，gzip 后经 QQ 邮箱 SMTP（465/SSL）发出，服务器本地同时保留副本 30 天。
- **指标巡检**：每 **5 分钟**跑 `backend/scripts/alert_check.py` 读 `/metrics`，5xx / 登录失败 / 审计写失败 / 导出失败越界或采集失败即发邮件（同类告警 30 分钟节流，正常时不发信）。巡检状态挂在 `data/alert/`，跨部署保留。

```bash
# 首次启用：本地准备配置（含 QQ 授权码，gitignored），再正常部署
cp deploy/backup/.env.backup-mail.example deploy/backup/.env.backup-mail
chmod 600 deploy/backup/.env.backup-mail    # 填 SMTP_PASS
./deploy-local.sh

# 服务器上查看（两个定时器：备份 23:30 / 巡检每 5 分钟）
systemctl list-timers 'jiankesh-*'
systemctl start jiankesh-backup-mail.service      # 手动跑一次备份
systemctl start jiankesh-alert-check.service      # 手动跑一次巡检
journalctl -u jiankesh-backup-mail.service -n 50 --no-pager
journalctl -u jiankesh-alert-check.service -n 30 --no-pager
tail -n 50 /root/jiankesh/logs/backup-mail.log
tail -n 50 /root/jiankesh/logs/alert-check.log

# 恢复演练：导入临时库、比对表数后删除（不动业务库）
bash /root/jiankesh/backup/backup-mail.sh --restore-check
```

脚本与配置位于服务器 `backup/`（`backup-mail.sh`、`alert-check.sh`、`send-mail.py`、`install-timers.sh`、`.env.backup-mail` 600），本地副本在 `backups/daily/`（root 700，保留 30 天），日志 `logs/backup-mail.log` 与 `logs/alert-check.log`（logrotate 14 天）。`deploy-server.sh` 每次部署都会重装定时器；缺 `backup/.env.backup-mail` 时只告警跳过，不阻断部署。**每天应收到一封带附件的备份邮件，收不到就是故障信号**；巡检正常时不发信。详见 [065 生产数据库每日邮件备份](docs/To-do/065-生产数据库每日邮件备份.md)、[066 生产指标巡检与邮件告警](docs/To-do/066-生产指标巡检邮件告警.md) 与 [deploy/backup/README.md](deploy/backup/README.md)。

> ⚠️ 附件是整库明文备份（含真实客户 PII，需求 065 决策 D1 由业务负责人显式确认）：不要转发，不要存进聊天、网盘或代码库；日志里只出现大小、哈希与状态。

## 当前状态

PC 端订单、银行、商户、用户与角色、审计等业务页面已接入后端；小程序仍为展示骨架，报单与微信登录待接入（生产部署与附件存储见上文）。

## 文档

- 技术规范与协作约定：[AGENTS.md](AGENTS.md)
- 视觉规范：[DESIGN.md](DESIGN.md)
- 业务规范索引：[docs/Base/项目基础信息.md](docs/Base/项目基础信息.md)

> 客户姓名、手机号、身份证、合同与凭证等真实 PII 禁止进入代码库、测试数据、日志或数据库快照。
