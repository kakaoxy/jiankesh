# 2026-12-22 最近 2 小时提交迭代后审查报告

- **审查范围**：`main` 上 2026-12-22 13:37:30 至 15:37:30（Asia/Shanghai）的 **7 个提交**，区间 `d2a0a4e..f790a3c`；`git diff --stat d2a0a4e..f790a3c`：**55 文件、+2,091 / −145**（含生成类型、文档、测试）。审查启动时工作树干净，HEAD `f790a3c`。
- **涉及需求**：[061 客户预约成功通知直达订单与预约单号展示](../To-do/061-客户预约成功通知直达订单与预约单号展示.md)、[062 小程序微信快捷登录](../To-do/062-小程序微信快捷登录.md)，以及 042 报单提醒、032 小程序订单规格。
- **审查依据**：`AGENTS.md`、`DESIGN.md`、`docs/Base/{业务规范,项目基础信息,字段清单-*}.md`、`docs/To-do/{032,042,061,062}`。
- **审查方式**：Lead + 3 路独立只读审查（后端认证/通知、小程序会话/请求层、订单通知链路）；逐 commit 阅读 diff 并追踪 Router→Service→Model、页面→请求层→后端、Zod/表单→Pydantic→Service；用隔离库、临时脚本与编译后的真实小程序模块复现竞态/权限/日志问题。临时工件在 `tmp/`（未入库），未改开发库数据。
- **修复后基线**：后端全量 `pytest -q`：**642 passed, 1 skipped, 1 warning**（516.81s）；`ruff check .` / `ruff format --check .` 通过；前端 `pnpm typecheck` 0 错、`pnpm lint` 0 error（8 个既有 warning）、`pnpm test` 143 passed；小程序 `pnpm typecheck` 0 错、`pnpm test` 7 passed；OpenAPI 重导出后双端生成类型无漂移；nginx 两份配置 `nginx -t` 通过。

---

## 1. 总体结论

- 确认 **5 项高危缺陷**：报单通知收件人与详情数据范围不一致导致非认领收件人 403 死路；退出登录与在途自动续期竞态导致 token 被写回；冷启动强制改密被 `app.onLaunch` 绕过且订单列表/统计未拦截；微信快捷登录按 IP 限流可被伪造 `X-Forwarded-For` 绕过且限流桶无界；微信 AppSecret/access_token 会经 `httpx` INFO URL 日志泄露。
- 另确认 **16 项中低危问题**（登录改密弹层卡死与字段错误未消费、退出弱网阻塞、晚到 401 重复续期、个人页状态竞态/永久加载、下载任意 401 续期、微信配置错误误报 40104、隐式解绑无审计、文档/测试口径不一致等）。
- 高危与可复现中危均已最小化修复并回归；修复按模块拆为 **9 个代码/测试提交 + 1 个文档提交**。未修复/待产品确认项见 §8，不做假成功。
- 未发现新增依赖、真实客户 PII、硬编码密钥；`backend/openapi.json` 仍为本地中间产物未入库。

---

## 2. 变更文件清单（按端）

| 端 | 文件 | 说明 |
|---|---|---|
| 后端 API | `backend/app/api/routes/auth.py`、`services/auth.py`、`services/auth_login.py`、`services/auth_wechat.py`、`services/miniapp_bindings.py`、`services/users/commands.py`、`services/wechat/{client,notify,payload}.py`、`models/miniapp_wechat.py`、`schemas/auth.py`、`core/{config,security,audit_actions,logging}.py`、`api/routes/orders.py` | 微信快捷登录/绑定/续期、退出/改密/重置/停用撤销、审计、限流、订单列表/统计强制改密守卫、报单提醒落点 |
| 后端迁移 | `backend/alembic/versions/20261222_0032_miniapp_wechat_login.py` | `miniapp_wechat_bindings` 表，双唯一、时区时间列、幂等 DDL |
| 后端测试 | `backend/tests/{test_auth_wechat,test_wechat_notifications,test_review4_order}.py`、`conftest.py` | 新增/加强回归断言 |
| 小程序 | `miniapp/miniprogram/utils/{session,session-rules,single-flight,wechat-login,wechat-login-view,auth,request,order}.ts`、`app.ts`、`pages/{login,profile,order/detail,ops/index}/...`、`components/order-card/...` | 会话续期/退出、登录页改密、个人页卡片、预约单号展示、无权限通知回退 |
| 生成类型 | `frontend/src/types/api.ts`、`miniapp/types/api.d.ts` | 由 `./scripts/gen-api.sh` 生成，无手改 |
| 配置/部署 | `.env.production.example`、`backend/.env.example`、`deploy/nginx/jiankesh.net*.conf` | 小程序凭据样例（留空）、XFF 覆盖 |
| 文档 | `docs/Base/{业务规范,项目基础信息}.md`、`docs/To-do/{032,042,061,062}`、`DESIGN.md` | 口径、规格与验收记录同步 |

---

## 3. 七大维度结论

1. **类型规范与格式**：后端新增函数全注解，无 `any`；小程序/前端 `tsc --noEmit` 通过；OpenAPI 重新生成后与提交类型零差异；`ruff` 通过。
2. **依赖安全与信息防护**：无新增第三方依赖；仓库无真实凭据/客户 PII；发现并修复 `httpx` INFO 日志泄露微信 query 凭据、XFF 伪造绕过限流；审计 openid 保持脱敏。
3. **输入校验与权限**：新增接口均有服务端校验与鉴权；`must_change_password` 在订单列表/统计补齐；通知收件人与详情数据范围不一致改为 403 回退；422 契约实测通过（§6）。
4. **数据库与性能**：迁移幂等、双唯一约束、逻辑外键、时区时间列；新查询无 N+1；同步微信 I/O 在 FastAPI 线程池执行；限流桶增加过期清理与 4096 key 上限；成功续期释放 IP 额度。
5. **异常处理与日志**：微信配置/上游错误统一 50302 并记录 errcode/errmsg；关闭 httpx URL 日志；解绑全路径补 `auth.wechat_unbind` 审计；请求层失败分类保留现场/回登录；登录页不再静默吞 transient 错误。
6. **契约一致性与可维护性**：生成类型与 OpenAPI 一致；退出可选 body 兼容 PC 无 body 与小程序 `unbind_wechat`；迁移链 `20261219_0031 → 20261222_0032`；042/032/DESIGN/061/业务规范已同步。
7. **前后端校验一致性**：本次无 Pydantic 字段/接口契约变更；登录/改密表单与 Pydantic 长度、trim、字段错误键对齐（§6）；`docs/Base` 无独立登录字段清单，相关口径标 ⚠️未覆盖。

---

## 4. 高危缺陷（均已修复）

### H1｜报单通知收件人范围大于详情数据范围，非认领收件人点击通知落到 403 死路（维度 3/6）
- **位置**：`backend/app/services/wechat/notify.py:51-65,84-94`（全部跟单权限员工收件）、`backend/app/services/orders/access.py:145-152`（`scope=ops` 仅未分配/本人跟单，admin/finance 例外）、`miniapp/miniprogram/pages/order/detail/index.ts:93-106`（403 → forbidden）。
- **触发/复现**：报单时指定跟单甲，或报单未分配后甲认领；通知仍发给全部跟单权限员工（线上 7 个账号），跟单乙点击通知 → `GET /orders/{id}?scope=ops` 返回 403 `40301`；小程序显示「这单不在你名下」。隔离库复现：`assigned-at-creation co-recipient detail: 403`、`claimed co-recipient detail: 403`、`case.update-only recipient detail: 403`。
- **修复**：不改收件人与数据权限口径；`detail/index.ts` 在 `mode=ops` 且 403（非 40303）时按工作台权限 `reLaunch` 跟单首页或可用首页并 toast「该单不在你的跟单范围」；40303 回登录页，404 保留 forbidden。同步 061/042/032/DESIGN/业务规范 27 说明「有数据范围者直达，范围外回首页并提示」。
- **提交**：`82ff48f`（miniapp）+ 文档提交。
- **复验**：编译真实小程序模块模拟 403 → `reLaunches=["/pages/ops/index/index"]`、`toasts=["该单不在你的跟单范围"]`、`forbidden=false`。

### H2｜退出登录与在途自动续期竞态：退出后 token 被晚到 autoLogin 写回（维度 4/5）
- **位置**：`miniapp/miniprogram/utils/session.ts:155-186`（原 `performAutoLogin` 直接写 storage）、`utils/auth.ts:200-215`（原先 await 后端再清本地）、`utils/request.ts:163-169`。
- **触发/复现**：旧 token 请求 40101 启动续期（`wx.login` + `/auth/wechat/login` 在途）；用户点退出，`/auth/logout` 返回并清 token/写暂停；随后续期 200 把新 token 写回。临时脚本复现修复前 `after logout token="" → set access_token new-token → cold-start ensureSession OK`；若续期在解绑后返回 40103，还会写入假的未绑定提示。
- **修复**：引入会话代次 `authEpoch`（显式登录/退出/清会话自增）；`performAutoLogin` 写回前校验代次与暂停标记，不一致丢弃并返回 transient；`ensureSession` 写回前再次校验；`logout` 先同步清本地并写暂停，再带旧 token 异步解绑（5s 超时）；`login` 显式登录使旧续期失效并校验 `access_token`。
- **提交**：`6ec4677`。
- **复验**：`tmp/miniapp-logout-race-harness.cjs`：退出场景 `token="" paused=true cachedUser=null`；密码登录场景 `token="password-token"`，晚到续期未覆盖；`tmp/miniapp-logout-slow-harness.cjs`：后端永不回调时 50ms 内 `token="" paused=true`。

### H3｜冷启动强制改密被 `app.onLaunch` 绕过；订单列表/统计未拦截 must_change（维度 3/5）
- **位置**：`miniapp/miniprogram/app.ts:15-22`（原无条件 reLaunch 工作台）、`pages/login/index.ts:38-45`；`backend/app/api/routes/orders.py:60-95,110-140`（原仅 `CurrentUserDep`）。
- **触发/复现**：初始密码用户登录后未改密即杀进程重开；`app.onLaunch` 与登录页同时 `ensureSession`，前者不判断 `must_change_password` 直接 reLaunch 工作台；首页因缓存用户跳过 ensureSession，`GET /orders`、`/orders/stats` 无强制改密守卫，可返回订单数据。临时脚本修复前：`reLaunches=["/pages/policy/index"]`、`mustChangePasswordModal=true`（弹层被卸载）。
- **修复**：`app.ts` 在 `must_change_password` 为真时留在登录页（当前非登录页则 reLaunch 登录页），不直进工作台；`orders.py` 的 `list_orders`/`order_stats` 补 `require_password_changed(current)`；加强 `test_review4_order.py` 使用持 `order.dispatch.view` 的 must_change 账号，断言两接口均 40303。
- **提交**：`f83d2b0`（miniapp）+ `3eda917`（api）。
- **复验**：`tmp/miniapp-must-change-harness.cjs`：`reLaunches=[]`、`mustChangePasswordModal=true`、storage 标记为 true；后端定向测试 92 passed（含 `test_review4_order.py`）。

### H4｜微信快捷登录限流可被伪造 `X-Forwarded-For` 绕过，且限流桶无界/共享 NAT 误伤（维度 2/3/4）
- **位置**：`backend/app/services/auth_wechat.py:64-75`、`core/security.py:118-138`、`core/config.py:38-39`；`deploy/nginx/jiankesh.net*.conf`（原 `$proxy_add_x_forwarded_for` 追加）、`backend/Dockerfile:55`（uvicorn 信任全部代理、取 XFF 首项）。
- **触发/复现**：未认证客户端每次带不同 `X-Forwarded-For: <随机IP>`；nginx 追加真实 IP 保留伪造首项，uvicorn 取首项 → 每个请求新限流桶，30 次/5 分钟永不触发；可无限触发 5s 同步微信出站并消耗配额，伪造 IP 还使 `_events` 无限增长。另：原限流对成功续期也计数，办公网 NAT 下 30+ 人集中续期会互相触发 429。
- **修复**：nginx 改为 `proxy_set_header X-Forwarded-For $remote_addr;`（覆盖而非追加，两份配置同步）；`SlidingWindowRateLimiter` 增加 `acquire/release`、过期清理与 `MAX_KEYS=4096` 上限；`wechat_login` 仅失败/异常尝试保留额度，成功续期释放；`_available()` 前移，配置为空不消耗额度。
- **提交**：`9b20aa1`（api）+ `735cb4a`（deploy）。
- **复验**：限流器脚本验证 release/上限/过期；`test_wechat_login_rate_limit` 扩展为「两次成功续期不消耗额度，首次失败才计数，第二次失败 429」；nginx 两份配置 `nginx -t` 通过（临时自签证书）。

### H5｜微信 AppSecret/access_token 经 `httpx` INFO URL 日志泄露（维度 2/5）
- **位置**：`backend/app/core/logging.py`（根 logger INFO，未关闭 httpx）、`backend/app/services/wechat/client.py:181-195`（`/sns/jscode2session` 的 `secret` 与 `js_code` 在 query；`/cgi-bin/*` 的 `access_token` 也在 URL）。
- **触发/复现**：`httpx` 默认 INFO 打印完整请求 URL；本地 HTTP 服务实测修复前会输出含 `secret=...` 的 `HTTP Request` 行；生产日志会落 AppSecret/access_token。
- **修复**：`configure_logging` 将 `httpx`/`httpcore` logger 设为 `WARNING`，出站结果由业务日志按 errcode/业务码记录；不打印 URL。
- **提交**：`9b20aa1`。
- **复验**：本地服务调用 `exchange_miniapp_code`，捕获日志 `contains_secret=False`、`httpx_logged=False`。

---

## 5. 中低危问题（已修复）

| 编号 | 维度 | 问题与修复 | 提交/验证 |
|---|---|---|---|
| M1 | 5/7 | 登录页改密弹层期间 token 过期：普通 request 触发 autoLogin，40303/40103 清 token，弹层反复失败且不可关闭。改密请求加 `skipAutoRenew`；401 时退出弹层、清会话并提示重新登录；成功/失效清空密码输入。 | `f83d2b0`；typecheck |
| M2 | 7 | 改密失败只 toast，未消费 `fieldErrors`（`current_password`/`new_password` 与 `cpCurrent`/`cpNew` 不一致）。映射到对应控件，无字段错误才 toast。 | `f83d2b0` |
| M3 | 5 | 登录页冷启动 transient 失败（50302/40104/42901/网络）静默吞掉。catch 中无 notice 时用 `ApiError.message` 展示原因。 | `f83d2b0` |
| M4 | 4 | 退出弱网阻塞最长 60s，期间 token 未清/暂停未写。改为先同步清本地+写暂停，再带旧 token 请求并限制 5s；`doLogout` 最坏 5s 返回。 | `6ec4677`；`tmp/miniapp-logout-slow-harness.cjs` |
| M5 | 4 | 晚到 401 在单飞 Promise 清空后再次 `wx.login`/签发会话。请求记录发出 token 与会话代次；token 已变化且代次未变时直接复用当前 token 重试，不再换 code。 | `6ec4677`；`tmp/miniapp-race-harness.cjs`：`loginCalls=1, wechatLoginCalls=1` |
| M6 | 5 | 无 token 且已暂停时 `ensureSession` 抛普通 `Error("未登录")`，页面误报「网络开小差了」。改抛 `ApiError("请使用账号密码登录",401,401)`。 | `6ec4677` |
| M7 | 4/5 | 个人页快捷登录卡片在 `ensureSession` 失败时永久「加载中」，错误写进账本区；重试按钮不重拉卡片。`loadProfile` 失败也刷新卡片；重试/下拉统一走 `loadProfile`；错误只写当前账本区。 | `cc506ec`；typecheck |
| M8 | 4 | 个人页状态 GET 无序号，晚到旧响应覆盖绑定/解绑结果。加 `wechatLoginSeq`，mutation 成功后自增；busy 时丢弃旧响应。 | `cc506ec` |
| M9 | 3/4 | 退出与绑定/解绑并发可能残留绑定。`onLogout` 在 `wechatLoginBusy` 时提示稍后再退出。 | `cc506ec` |
| M10 | 4 | 下载路径任意 401 都触发续期，未按 40101。读取临时响应体：非 40101 直接报错；读不到响应体时保留旧行为兜底。 | `8d49354`；`tmp/miniapp-download-401-harness.cjs`：40102 时 `loginCalls=0` |
| M11 | 5/6 | 微信配置/上游错误（40013/40125/40164/41002/41004 等）被误报 40104 且无日志。统一映射 50302，所有 `WechatApiError` 记录 errcode/errmsg（不含 secret/code）。 | `9b20aa1`；`test_wechat_login_unavailable_and_invalid_code` 新增 40013 → 50302 |
| M12 | 5/6 | 退出、改密、重置密码、停用账号解绑不写 `auth.wechat_unbind` 审计。`delete_binding_for_user` 返回被删 openid；四条路径补审计（脱敏 openid + 触发入口）。 | `9b20aa1`；`test_auth_wechat.py` 断言 logout/change-password 审计 |
| M13 | 6 | 042 文档 `thing1` 仍写裸 `A-1023`、用例数 31、历史待办仍写旧落点；032/DESIGN 未记录销售详情/订单卡预约单号行；061 声称长度断言但测试未断言。同步文档并补 `len(thing1)<=20` 断言。 | `83fd864` + 文档提交 |
| M14 | 4/5 | `storeLoginResponse` 不同步 `must_change_password` 存储键；密码登录响应缺 token 未校验。写入/清理标记，`login()` 校验 `access_token`。 | `6ec4677` |
| M15 | 4 | 跟单工作台下拉刷新 `loadActiveTab()` 直接返回，spinner 提前结束且不刷微信提醒。统一 `loadProfile().finally(stopPullDownRefresh)`。 | `cc506ec` |
| M16 | 7 | 登录页 `onSubmit` 已有 `fieldErrors.account/password` 映射；本次核对无漂移，未改。 | 已确认无问题 |

---

## 6. 校验一致性矩阵与 422 冒烟

> 本次无 Pydantic Schema/OpenAPI 字段变更；登录/改密表单为既有字段，修复了字段错误消费与强制改密边界。`docs/Base/` 无独立登录字段清单，字段口径以现有 Pydantic/Service 为准，标 ⚠️未覆盖。

| 字段 | 规则 | 字段清单 | 小程序表单 | Pydantic | Service | 结论 |
|---|---|---|---|---|---|---|
| `account` | 必填、trim、1–64 | ⚠️无登录字段清单 | 登录页 trim + `maxlength=64` | `LoginRequest` min 1 / max 64 | `authenticate` `account.strip()` | 一致 |
| `password` | 必填、1–128、不 trim | ⚠️无 | `maxlength=128` | `LoginRequest` min 1 / max 128 | `verify_password` | 一致 |
| `code` | 必填、1–128、服务端 strip 后非空 | ⚠️无 | `wx.login` 系统 code，无输入框 | `WechatLoginRequest`/`WechatBindRequest` min 1 / max 128 | `_exchange_openid` strip；空 → 40104 | 一致 |
| `current_password` | 必填、1–128 | ⚠️无 | `cpCurrent` `maxlength=128` | `ChangePasswordRequest` min 1 / max 128 | 校验当前密码，错误 `fieldErrors.current_password` | 一致（本次映射到 `cpCurrent`） |
| `new_password` | 必填、1–128、密码规则 | ⚠️无 | `cpNew` `maxlength=128` | `ChangePasswordRequest` min 1 / max 128 | `validate_password`，错误 `fieldErrors.new_password` | 一致（本次映射到 `cpNew`） |
| `unbind_wechat` | bool，默认 false | ⚠️无 | 退出固定传 `true` | `LogoutRequest` bool=false | `logout` 仅 true 解绑 | 一致 |
| `appointment_no` | 只读展示，≤20 字模板裁剪 | 报单字段清单/模型 String(20) | `appointmentNoText` 只读 | `OrderResponse` 已有 | 创建时 `A-{1000+id}`，`_thing` 裁剪 | 一致 |

**422 边界实测（运行中后端，未写业务数据）**：
- `POST /api/v1/auth/wechat/login {}` → `422`，`{"code":42201,"message":"该字段为必填项","fieldErrors":{"code":"该字段为必填项"},...}`。
- `POST /api/v1/auth/wechat/login {"code":""}` → `422`，`fieldErrors.code = "长度不能少于 1 个字符"`。
- `POST /api/v1/auth/login {}` → `422`，`fieldErrors.account/password = "该字段为必填项"`。
- 字段键与登录页 `errors.account/password`、改密 `cpCurrent/cpNew` 映射一致；`code` 为系统一次性凭证，无可见输入框，由登录页 notice/提示消费。

---

## 7. 验证记录

| 项 | 命令/工件 | 结果 |
|---|---|---|
| 后端定向 | `backend/.venv/bin/pytest tests/test_auth_wechat.py tests/test_review4_order.py tests/test_auth.py tests/test_users.py -q -p no:cacheprovider` | **92 passed, 1 warning** |
| 后端全量 | `backend/.venv/bin/pytest -q -p no:cacheprovider` | **642 passed, 1 skipped, 1 warning**（516.81s） |
| 后端规范 | `backend/.venv/bin/ruff check .`；`ruff format --check .` | All checks passed；304 files already formatted |
| 前端 | `cd frontend && pnpm typecheck && pnpm lint && pnpm test` | tsc 0 错；lint 0 error / 8 既有 warning；**143 passed** |
| 小程序 | `cd miniapp && pnpm typecheck && pnpm test` | tsc 0 错；**7 passed** |
| API 类型 | `UV_CACHE_DIR=$PWD/tmp/uv-cache ./scripts/gen-api.sh` + `git status` | 重生成后无 diff（无漂移） |
| 迁移链 | `alembic heads` / 迁移文件静态核对 | `20261222_0032 (head)`，`down_revision=20261219_0031`；幂等 DDL；本次未重跑开发库升级 |
| nginx | `docker run ... nginx:1.27-alpine nginx -t`（临时自签证书） | 两份配置 syntax ok / test successful |
| 小程序竞态 | `tmp/miniapp-race-harness.cjs`、`tmp/miniapp-logout-race-harness.cjs`、`tmp/miniapp-logout-slow-harness.cjs` | 晚到 401 只续期 1 次；退出/密码登录不被晚到续期覆盖；弱网退出 50ms 内清本地 |
| 强制改密 | `tmp/miniapp-must-change-harness.cjs` | 冷启动不再 reLaunch 工作台，弹层保持 |
| 通知回退 | `tmp/miniapp-detail-fallback-harness.cjs` | ops 403 → reLaunch 跟单首页 + toast，不落 forbidden |
| 下载 401 | `tmp/miniapp-download-401-harness.cjs` | 40102 不触发 `wx.login`，返回原错误 |
| 密钥日志 | 本地 HTTP 服务 + `configure_logging` 捕获 | `contains_secret=False`、`httpx_logged=False` |
| 限流器 | 临时 Python 断言 | release/容量上限/窗口过期均通过 |

> 说明：首次并行跑后端全量时，多个审查任务同时操作同一个 `jiankesh_test`，互相 drop/create 表导致大量 `relation "sessions" does not exist` 错误；该结果作废，已在所有审查任务结束后串行重跑上表结果。

---

## 8. 修复提交记录

| # | Commit | Scope | 涉及文件 | 复验 |
|---|---|---|---|---|
| 1 | `3eda917` | `api` | `routes/orders.py`、`tests/test_review4_order.py` | 强制改密列表/统计 40303；定向 92 passed |
| 2 | `9b20aa1` | `api` | `core/{security,logging}.py`、`services/{auth_wechat,miniapp_bindings,auth,users/commands}.py`、`tests/test_auth_wechat.py` | 限流/错误码/日志/审计；定向 92 passed；本地日志/限流脚本 |
| 3 | `735cb4a` | `deploy` | `deploy/nginx/jiankesh.net*.conf` | `nginx -t` 通过 |
| 4 | `6ec4677` | `miniapp` | `utils/{session,request,auth}.ts` | 竞态/弱网/晚到 401 脚本；typecheck/test |
| 5 | `f83d2b0` | `miniapp` | `app.ts`、`pages/login/index.ts` | 冷启动脚本；typecheck/test |
| 6 | `cc506ec` | `miniapp` | `pages/profile/index.ts` | typecheck/test；代码路径复核 |
| 7 | `82ff48f` | `miniapp` | `pages/order/detail/index.ts` | 403 回退脚本；typecheck/test |
| 8 | `83fd864` | `test(api)` | `tests/test_wechat_notifications.py` | 定向 32 passed（含长度断言） |
| 9 | `8d49354` | `miniapp` | `utils/request.ts` | 下载 401 脚本；typecheck |
| 10 | 本次 docs 提交 | `docs` | 本报告 + 061/062/042/032/DESIGN/业务规范 | 文档一致性复核 |

---

## 9. 遗留、未覆盖与待确认

1. **真机/真实凭据（T#WX-MP-1）**：真实 `wx.login`、模板消息点击、页面栈返回、40165 降级仍无法本地模拟；需发布后在微信开发者工具/真机补验。本次仅编译真实 TS 模块 + mock `wx` 复验竞态/回退。
2. **通知收件人权限口径**：保持 042/业务规范 27 的「全部跟单权限员工收件」不变；非认领收件人不能查看详情，已改为回跟单首页并提示。若产品希望所有收件人都能只读查看，需要另行确认数据权限（会扩大 PII 可见范围），本次未做。
3. **角色/部门调整不解除微信绑定**：`update_user` 角色/部门变化、`update_user_roles`、`remove_member` 只撤销会话，不删除小程序绑定；旧 token 失效后会自动续期并重读新权限（无权限残留）。062 仅列退出/改密/重置/停用四类撤销；若产品要求角色/部门调整必须重新绑定，需追加删除绑定。
4. **`bound_at` 语义**：本人换绑后仍返回首次 `created_at`；当前无页面消费，未改。
5. **会话行已清理后的退出解绑**：token 过期 >7 天且每日清理已删 session 时，`/auth/logout` 无法定位用户，绑定可能保留；本地暂停标记兜底，极端边缘。
6. **`postWechatLogin` 真机 127.0.0.1 提示**：仅 `request.ts` 有真机回环拦截，自动续期请求直接走 `wx.request`，真机 dev 配置只报网络错误，指引不够明确；低风险未改。
7. **网络失败英文 errMsg**：`request.ts` 的 `error.errMsg` 直接作为 ApiError message，弱网时可能展示英文（既有问题，未改）。
8. **下载 401 兜底**：若 `wx.downloadFile` 临时文件读取失败，仍按 401 续期；已覆盖可读响应体的非 40101 场景。
9. **生产服务器 `.env` 凭据**：本机 `backend/.env`、`.env.production` 已确认配置且未入库；服务器 `.env` 无法从本机验证，仍以部署后真机联调为准。
10. **nginx 实际代理链路**：配置语法已通过；未在真实 nginx→Next→uvicorn 链路抓包验证 XFF，依据 nginx `proxy_set_header` 覆盖语义与 uvicorn 取首项行为静态确认。
