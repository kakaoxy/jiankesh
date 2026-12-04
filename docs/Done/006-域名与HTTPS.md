# 006 域名与 HTTPS

- 状态：✔️ 已完成（2026-12-04）
- 关联：[AGENTS.md](../../AGENTS.md)、[004 生产部署](004-生产部署.md)
- 目标服务器：`8.153.157.189`（Ubuntu 26.04，1.7 GiB）
- 域名：`jiankesh.net`（A 记录 `@`、`www` 均指向 `8.153.157.189`；`jiankesh.com` 为旧域名）

## 1. 背景与目标

`jiankesh.net` 已解析到生产服务器，但当前拓扑是 `0.0.0.0:80 -> frontend(3000)`，没有 TLS，登录 Cookie 为 `Secure=false`。本次需要：

1. 在宿主机安装并配置 nginx，作为公网唯一入口反向代理到前端容器；
2. 用 Certbot 为 `jiankesh.net`、`www.jiankesh.net` 申请 Let's Encrypt 证书，启用 HTTPS、HTTP 跳转与自动续期；
3. 生产环境切到正式 origin，打开 `COOKIE_SECURE`，避免登录态经明文传输。

## 2. 范围

**包含**

- 宿主机 nginx（apt）监听 `80/443`，反代 `127.0.0.1:3000`；
- Let's Encrypt 证书（webroot 验证）、HTTP→HTTPS 跳转、`www`→裸域跳转、HSTS；
- 前端容器端口从 `0.0.0.0:80` 改为 `127.0.0.1:3000`；
- `FRONTEND_PORT` 取代原 `PUBLIC_PORT`（语义变为宿主机回环端口）；
- 生产 `.env` 的 `APP_ORIGIN / CORS_ORIGINS / COOKIE_SECURE` 切换；
- 证书续期定时器与 `nginx -s reload` 钩子；
- README、项目基础信息、部署脚本同步。

**不包含**

- 前端镜像重建（`metadataBase` 改动随下次构建生效）；
- 小程序后台「request 合法域名」配置与发布；
- CDN / WAF / 负载均衡 / 多机高可用；
- 监控告警与证书到期告警。

## 3. 方案

### 3.1 拓扑

```
公网 :80/:443 -> 宿主机 nginx -> 127.0.0.1:3000 frontend --rewrites--> backend:8000 -> db:5432
```

- `frontend` 只发布到 `127.0.0.1:3000`，公网无法绕过 nginx 直连；
- `backend`、`db` 仍不映射宿主端口；
- nginx 由 systemd 管理，开机自启。

### 3.2 为什么用宿主机 nginx 而不是容器

- Certbot 的 webroot 验证、证书目录和续期钩子直接落在宿主机，少一层卷映射；
- systemd 管理 `nginx` 与 `certbot.timer`，故障排查路径最短；
- 1.7 GiB 内存下不再增加一个常驻容器。

### 3.3 证书：webroot + 仓库配置，而非 `certbot --nginx`

- Certbot 只负责签发/续期，不自动改写 nginx 配置；nginx 配置以仓库 `deploy/nginx/` 为准，服务器与仓库可直接 diff；
- HTTP 服务器保留 `/.well-known/acme-challenge/` 的 webroot 路径，续期不依赖停服；
- 续期后由 `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` 执行 `systemctl reload nginx`。

### 3.4 域名与 Cookie

- 裸域 `jiankesh.net` 为唯一应用 origin；`www` 301 到裸域，避免出现两套 origin；
- `APP_ORIGIN=https://jiankesh.net`，`CORS_ORIGINS=["https://jiankesh.net"]`，`COOKIE_SECURE=true`；
- TLS 仅启用 1.2/1.3；HSTS `max-age=31536000`（不带 `includeSubDomains`，避免影响其他子域）。

### 3.5 端口变量

`PUBLIC_PORT` 原本表示“前端发布到宿主机的端口”。引入 nginx 后该端口不再对公网开放，改名为 `FRONTEND_PORT`（默认 `3000`，绑定 `127.0.0.1`），部署脚本的冒烟检查继续走 `http://127.0.0.1:${FRONTEND_PORT}`。

## 4. 实施步骤

1. 服务器备份 `.env` 与 `docker-compose.prod.yml`；
2. `apt-get install nginx certbot`（安装期间用 `policy-rc.d` 禁止自启，避免抢占 80）；
3. 停止旧 frontend 容器，安装引导配置 `deploy/nginx/jiankesh.net.bootstrap.conf`，启动 nginx；
4. 更新 compose 与 `.env`（`FRONTEND_PORT=3000`），重建 frontend，确认 HTTP 反代正常；
5. `certbot certonly --webroot -w /var/www/certbot -d jiankesh.net -d www.jiankesh.net`；
6. 切换正式配置 `deploy/nginx/jiankesh.net.conf`，`nginx -t && systemctl reload nginx`；
7. 更新 `.env` 的 origin/Cookie 配置，`--force-recreate backend`；
8. 公网验收与 `certbot renew --dry-run`。

## 5. 验收标准

- [x] `https://jiankesh.net/login` 返回 200，证书链有效且 SAN 含裸域与 `www`；
- [x] `http://jiankesh.net/*` 301 到 `https://jiankesh.net/*`，`https://www.jiankesh.net/*` 301 到裸域；
- [x] `https://jiankesh.net/api/v1/health` 返回 `{"status":"ok"}`；
- [x] 带 Cookie 的同源写请求正常，跨源写请求返回 40301；
- [x] 会话 Cookie 响应含 `Secure`（logout 的 `delete_cookie` 实测；与登录共用 `settings.cookie_secure`）；
- [x] 前端仅 `127.0.0.1:3000` 可达，公网 `3000` 不可达；
- [x] `certbot renew --dry-run` 成功，`certbot.timer` 已启用；
- [x] 部署脚本 `bash -n` 通过，compose 配置校验通过。

⚠️ 未覆盖：登录成功响应的 `Set-Cookie` 未实测——生产 `admin` 密码已轮换，未为验收改动生产账号；已用 logout 清除 Cookie 的响应与服务端运行时配置证明 `Secure` 生效。

## 6. 风险与待确认

- **证书到期通知**：本次使用 `--register-unsafely-without-email`，不接收 Let's Encrypt 到期邮件；续期依赖 `certbot.timer`，后续可补 `certbot update_account -m <email>`。
- **安全组**：443 已可建连（未监听时为 connection refused），若后续策略变更需在阿里云放行 TCP 443。
- **备案**：`jiankesh.net` 指向中国大陆 ECS，公开访问前需确认 ICP 备案状态；当前 HTTP 可正常访问。
- **前端镜像**：`metadataBase` 改为 `https://jiankesh.net` 后需下次构建才反映到线上 HTML；本次不重建镜像，避免夹带工作区未完成改动。
- **回滚**：保留服务器 `.env` 与 compose 备份；回滚到 HTTP 需恢复 80 映射并停用 nginx，或在 nginx 保留 80 反代。

## 7. 实施与验收记录（2026-12-04）

服务器：`8.153.157.189`（Ubuntu 26.04，nginx 1.28.3，certbot 4.0.0）。

| 项目 | 实测结果 |
|---|---|
| HTTP 跳转 | `http://jiankesh.net/login` → `301`，`Location: https://jiankesh.net/login` |
| 裸域 HTTPS | `200`，`server: nginx`，`strict-transport-security: max-age=31536000`，HTTP/2 |
| www 跳转 | `https://www.jiankesh.net/login` → `301` 裸域 |
| 健康检查 | `https://jiankesh.net/api/v1/health` → `{"status":"ok"}` |
| 证书 | `CN=jiankesh.net`，SAN 含裸域与 `www`，Let's Encrypt `YE2`，有效期 2026-12-04 ~ 2027-03-04 |
| 协议 | TLS 1.2/1.3 握手成功；TLS 1.0 被拒（`protocol version` alert） |
| Cookie | logout 响应 `Set-Cookie: ...; HttpOnly; Max-Age=0; Path=/; SameSite=lax; Secure`；后端运行时 `cookie_secure=True` |
| CSRF | `Origin: https://evil.example` 写请求 → `403 {"code":40301,...}`；`Origin: https://jiankesh.net` → `200` |
| 端口隔离 | `127.0.0.1:3000->3000/tcp`；公网 `:3000` 连接超时 |
| 续期 | `certbot renew --dry-run` → `all simulated renewals succeeded`；`certbot.timer` enabled，下次 2026-12-05 03:35 CST |
| 部署脚本 | 服务器 `./deploy-server.sh`：backend/frontend healthy，冒烟 `http://127.0.0.1:3000` 通过 |
| 配置一致性 | compose、nginx 站点、deploy-server.sh 的 sha256 与仓库一致 |

关键命令（摘要）：

```bash
certbot certonly --webroot -w /var/www/certbot \
  -d jiankesh.net -d www.jiankesh.net \
  --register-unsafely-without-email --agree-tos --non-interactive
nginx -t && systemctl reload nginx
systemctl enable --now certbot.timer
certbot renew --dry-run   # 非交互续期随机延迟约 386s，属正常行为
```

遗留与待确认：

- 登录成功响应的 `Set-Cookie` 未实测（见第 5 节），配置与清除 Cookie 路径均已验证；
- 前端镜像未重建，`metadataBase` 的下次构建才生效（避免夹带工作区未完成改动）；
- ICP 备案状态未确认；若面向公网正式推广，需在上线前确认。
