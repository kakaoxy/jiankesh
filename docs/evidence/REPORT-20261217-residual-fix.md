# 2026-12-17 第四轮审查残留问题复验与修复

- **背景**：针对 [第四轮审查报告](REPORT-20261217-post-iteration-review.md) §8 列出的残留逐项验证存在性并修复；涉及幂等严格校验、413/404 错误契约、银行/商户/信贷员域越界 int4、已签单合同价清空、财务全量加载性能、前端 a11y/布局与超长文件拆分、PC 审批字段错误映射。
- **方式**：Lead 拆分 7 个独立工作流并行验证/修复（API 幂等与错误契约、int4 域、订单合同价与审批、前端 a11y 与流式布局、财务性能、前端超长文件拆分、后端/小程序超长文件拆分）；所有行为修复先在隔离库/探针复现原缺陷，再以真实 FastAPI/TestClient、真实 Next 3000 + Playwright、迁移临时库与 ruff/tsc/lint/pytest 复验。未写开发库（仅演示账号登录产生会话）、未重启 3000/8000、测试数据均为假数据。
- **结论**：6 组残留全部完成存在性复核；5 组已修复并可复验，财务性能完成安全增量优化但**仍保留 O(N) 全量计算架构风险**（如实列明）；已签单合同价采用最小不变量修复，**产品最终口径仍待确认**。所有业务源码文件已 ≤500 行。

---

## 1. 逐项存在性复核与处置

| # | 残留问题 | 存在性 / 改前证据 | 处置 | 结果 |
|---|---|---|---|---|
| 1 | 幂等同键不同请求体仍回放首次响应；`>128` 字符 key 被静默忽略 | **存在**。改前隔离副本跑新增回归：11 failed / 2 passed；JSON/urlencoded/multipart 改金额或客户名均 201 回放；129 字符 key 仍 201 落款；历史无指纹记录回放 `{"legacy":true}` | 新增 `request_hash VARCHAR(64)` 与迁移 0028；JSON/urlencoded/multipart 规范化指纹；同键不同体 409 `40935`；超长 key 422 `42201`；历史 NULL 记录 fail-closed | ✅ 修复（14 例回归） |
| 2 | 银行/商户/信贷员域越界 int4 ID 仍可能 500 | **存在**。130 个探针请求改前 **59 个 500**（原 M4 本域请求全 500） | 共享 `app.core.db_ids` + 三域路径 404 / 过滤空结果或零统计 / 请求体 422 `fieldErrors`；顺手修 `sort_order` 上界与超大 `page` OFFSET | ✅ 修复（130/130 无 5xx） |
| 3 | 已签单订单可经 `PATCH sales-fields` 清空合同价（032 §5.4「选填」与签单必填冲突，待产品裁决） | **存在**。改前 4 failed / 1 passed：已签单 PATCH null 或 0 均 200 落库；低于审批金额 200；改派重签态也可清空 | 已签单（`order_no` 非空）且本次提交合同价：null/0 → 422 `42232` `contract_amount`；低于贷款 → 422 `42234`（`loan_amount`+`contract_amount`）；低于已登记审批 → 422 `42234`（`contract_amount`+`approval_amount`）。未签单仍选填可清空 | ✅ 数据不变量已修；**最终产品口径待裁决** |
| 4 | 财务列表/全选/提醒/结算仍全量加载内存计算 | **存在**。1200 单基准：list 70.4ms、list 过滤 69.7ms、reminders 76.2ms、bank/employee settlements 68.6/73.4ms（A 场景）；批量垫付读取全库明细 | 保留 `calc.py` 单一公式源（C3），按 ids 读取垫付明细、按引用读取机构/银行、`load_only` 列裁剪（MortgageOrder 104→43 列）、列表/全选/提醒/员工结算/导出跳过无用回款行与展示用应付分项 | ⚠️ **增量优化完成，全量 O(N) 仍在**（见 §4） |
| 5 | 部分 a11y/性能项：订单 tabs `aria-controls`、分配 combobox `aria-activedescendant`、`FinanceMeter` 内联宽度、根 layout 串行 await、超长文件未拆 | **存在**。改前 tabs 无 `aria-controls`/tabpanel；combobox 方向键不展开/无 active；进度条为 `div>i style="width:…"`；layout 串行 await summary；9 个前端 + 8 个后端/小程序业务文件 >500 行 | tabs 补 `aria-controls`/tabpanel/动态 `aria-labelledby`；combobox 完整 `aria-activedescendant` + 键盘/滚动/焦点；`FinanceMeter` 改原生 `<progress>`（无内联 style，CSS 语义变量）；layout 并行 + Suspense/cache/超时；全部业务源码拆分 ≤500 行 | ✅ 修复（60/60 浏览器断言） |
| 6 | PC 审批页未映射 `disbursement_condition`；>100MB 413 纯文本英文；404 `Not Found` 因 test_health 契约未改 | **存在**。改前 413 `text/plain` 英文；404 `Not Found`、405 `Method Not Allowed` 且丢 `Allow`；PC 仅顶部 message | 413 中文 JSON `41300`（Content-Length + 流式，含 request_id/安全头，不建幂等占位）；404「接口不存在」/405「请求方法不被支持」并保留 `Allow`；`test_health` 断言按本次用户要求更新；`/metrics` 404 文案同步中文；PC 审批页增加 condition 错误位/`aria-invalid`/`aria-describedby`/聚焦/清除；小程序映射 `contract_amount`→`contract_wan` | ✅ 修复（7/7 浏览器断言 + 后端 6 例） |

---

## 2. 修复要点

### 2.1 幂等严格校验与迁移 0028

- 文件：[`idempotency.py`](../../backend/app/core/idempotency.py)、[`idempotency.py` 模型](../../backend/app/models/idempotency.py)、[`20261217_0028_idempotency_request_hash.py`](../../backend/alembic/versions/20261217_0028_idempotency_request_hash.py)。
- 指纹：SHA-256(域前缀 + 规范化体)。JSON 解析后 `sort_keys=True`、紧凑分隔符、UTF-8 重编码（键序/空白/`\uXXXX` 等价）；`application/x-www-form-urlencoded` 解码后按 `(name, value)` 排序；`multipart/form-data` 按文本字段 + `UploadFile` 内容 SHA-256 排序（忽略 boundary/filename/part content-type，避免同表单重试误判）；其他/解析失败按原始字节。不同类型前缀不同。
- 房间仍为 `(token_hash, method, 归一化 path, key)`；唯一索引不变。请求指纹在占位时写入。
- 同键同体：完成则回放首次响应；处理中 409 `40934`。同键不同体（完成或处理中）409 `40935`，不执行、不覆盖首次记录。
- `request_hash IS NULL` 的历史记录（0028 前）：完成的 fail-closed 409 `40935`（保留记录由 7 天保留期清理，不删除后重复入账）；未过期占位按 `40934` 等待，过期仍按 120s 租约回收。`_save/_forget` 同时限定 `request_hash` 与 in-flight，防租约回收后旧响应写入新记录。
- `Idempotency-Key`：写方法且命中 `/api/v1/orders*` 或 `/api/v1/finance/orders/{id}/(receipts|payments)`，strip 后非空 >128 字符 → 422 `42201`，`fieldErrors["Idempotency-Key"]`、`detail[0].loc=["header","Idempotency-Key"]`；恰好 128 允许；空按未携带；非幂等路径不校验长度。
- 既有路径归一、回放前会话/权限复核、CSRF 顺序、租约均保留。

### 2.2 413 / 404 / 405 统一错误契约

- 新增 [`body_limit.py`](../../backend/app/core/body_limit.py) 纯 ASGI `BodyLimitMiddleware`，替代 Starlette `max_body_size`；上限在 `create_app()` 一次性快照 `settings.order_attachment_max_bytes * 2`（与原行为一致），`create_app(max_body_size=…)` 仅用于测试构造小上限。
- 中间件顺序：`RequestContext → SecurityHeaders → CSRF → BodyLimit → Idempotency → CORS`；Content-Length 预判和流式累计超限均返回 413 `{"code":41300,"message":"请求体过大","request_id":...}`，保留安全头/`X-Request-ID`，不在幂等路径留下占位。
- [`errors.py`](../../backend/app/core/errors.py)：全局 404「接口不存在」、405「请求方法不被支持」并透传 `exc.headers`（`Allow` 保留）；其他异常仍走原中文/`code/message` 契约。`test_health` 的 404 文案断言随本次用户要求更新，状态码/形状不变。

### 2.3 越界 int4 ID

- 新增 [`db_ids.py`](../../backend/app/core/db_ids.py)：`DB_ID_MAX=2_147_483_647`、`is_valid_db_id`、`ensure_db_id_field`、`DB_BIGINT_MAX`。
- 路径 ID 越界（<1 或 >2147483647）：银行 40410、机构 40411、信贷员 40413、门店 40421、经纪人 40422。
- 列表/统计过滤 ID 越界：按无命中返回 200 空列表/零统计（含 `branch_total`）/导出 0 行，不绑定 int4 参数；`banks/roster?bank_id` 越界 items 为空、summary 口径不变。
- 请求体引用 ID 越界：422 `42201` + `fieldErrors.<bank_id|branch_id|store_id|owner_id|sort_order>`。
- 相邻修复：`page=10**20` 在信贷员/商户列表的 BIGINT OFFSET 溢出返回空页 200；`sort_order > int4` 422。

### 2.4 已签单合同价与 PC 审批错误映射

- [`sales_fields.py`](../../backend/app/services/orders/sales_fields.py)：仅当 `order_no` 非空且 `contract_amount` 在本请求被显式提交时校验；null/0 → 422 `42232`「合同价必须大于 0」`fieldErrors.contract_amount`；低于现有贷款总额 → 422 `42234`「按揭金额不能大于合同价」`fieldErrors.loan_amount` + `contract_amount`；低于已登记审批金额（approved）→ 422 `42234`「审批金额不能大于合同价」`fieldErrors.contract_amount` + `approval_amount`。未签单（含改派重签前）维持 032 §5.4 选填，null/0 仍 200。
- 小程序 [`handlers-sales.ts`](../../miniapp/miniprogram/pages/order/detail/handlers-sales.ts)：已签单且合同价留空时本地拦截；422 的 `contract_amount`（优先）与 `loan_amount` 均映射到 `houseErrors.contract_wan`，避免重复展示。
- PC [`approval-screen.tsx`](../../frontend/src/components/custom/orders/approval-screen.tsx)、[`approval-form.ts`](../../frontend/src/components/custom/orders/approval-form.ts)、[`approval-form-panels.tsx`](../../frontend/src/components/custom/orders/approval-form-panels.tsx)：`disbursement_condition → condition`，放款条件 radiogroup `id="approval-condition"`/`tabIndex=-1`/`aria-invalid`/`aria-describedby`，错误 `role=alert` 显示于控件下，首错聚焦到该组，点击选项只清 condition 错误；审批页同时拆分为 306 行 + 子模块。

### 2.5 前端 a11y 与根 layout

- 财务订单 tabs：每个 tab `aria-controls="orders-list-panel"`；受控区（筛选/批量栏/加载/错误/表格/空态/分页）为唯一 `#orders-list-panel[role=tabpanel]`，`aria-labelledby` 随 active tab 变化；tablist 在面板外。
- 销售人分配 combobox：`aria-activedescendant`（仅展开且有 active 时）、ArrowDown/Up 展开循环移动、Home/End、Enter 选 active（无 active 回退首个）、Escape 两段式（先收列表再关弹层）、hover 更新 active、滚动到可见、重试后焦点归还、`aria-selected` 只表示已选项。拆为 dialog（470 行）+ candidate-field + preview。
- `FinanceMeter`：原生 `<progress value max>` + 显式 `role=progressbar`/`aria-valuemin/max/now`/`aria-label`；无内联 style；`globals.css` 用 `var(--surface)` 与 `color-mix(in oklab, var(--primary) 60%, transparent)` 配置 WebKit/Firefox 伪元素，保持 6px 圆角与语义色。
- 根 layout：`Promise.all([headers(), getCurrentUser()])`；提醒汇总移到 [`finance-reminder-summary.tsx`](../../frontend/src/components/custom/finance/finance-reminder-summary.tsx) 服务端组件，`React cache()` 共享一次取数、Suspense 分别流式输出铃铛/侧栏角标、3s 超时降级 0；`serverGet` 默认 8s 超时；财务仍铃铛+角标、非财务仍静态通知。
- 拆分：前端订单/银行/用户抽屉原有超长文件与后端 8 个超长文件均拆分至 ≤500 行，导出/路由/契约不变；最终 `find` 业务源码无 >500 文件。

### 2.6 财务性能增量优化

- 文件：[`finance/common.py`](../../backend/app/services/finance/common.py)、`calc.py`、`calc_items.py`、`orders.py`、`reminders.py`、`settlements.py`、`export.py`、`writes.py`、新增 `write_helpers.py`。
- `load_finance_data` 支持 `orders`（只读引用银行/机构，保留悬空/同名歧义回退候选）、`include_receipts=False`；`load_pairs` 用 `load_only` 裁剪列（MortgageOrder 104→43，FinanceOrder 14→6）；`compute_order` 新增 `build_payable_items=False` 仅跳过展示用分项，金额/状态/日期/提醒仍全部由 `calc.py` 同一公式产出；列表/全选/提醒/员工结算/导出跳过不用的回款行/应付分项；批量垫付按 ids 只读目标明细与引用机构。
- 1200 单基准（A=仅 1200 单；B=A+未引用机构+600 回款/3000 结算项+300 付款）：顺序中位数 list page1 70.4→62.7ms（A）/-6%（B）、list 过滤 −15%/−19%、reminders 全量 −5%/−33%、employee settlements −8%/−10%；同进程交替 A/B list −13%；批量垫付 20 单 SQL 行数 4292→179（loader 4.4–5.4ms vs 14.7–19.6ms）。17 个接口响应 before/after 逐字节一致；财务 69 例（含新增 4 例）通过。
- **未消除**：列表/全选/提醒/银行/员工结算/导出仍全量读 pairs + `compute_order`；`tabs/stats/bank_options/筛选/提醒` 依赖全量口径，未做 SQL 公式下推（会复制公式、破坏 C3），也未加汇总投影/缓存/迁移/索引。导出仍全量生成无上限、已取消单明细在全量路径仍读取。详见 `docs/evidence/test-output/20261217-r6-finance-perf.txt`。

---

## 3. 验证证据

| 范围 | 命令 / 场景 | 结果 | 证据 |
|---|---|---|---|
| 后端全量 | 隔离库 `jiankesh_r6_verify`：`.venv/bin/pytest -q -p no:cacheprovider` | **558 passed, 1 skipped, 1 warning in 442.57s**（新增 34 例：api 14、int4 11、order 5、finance 4；原 524 + 新增 34） | [20261217-r6-backend-full.txt](test-output/20261217-r6-backend-full.txt) |
| 后端 lint/format | `.venv/bin/ruff check .` / `ruff format --check .` | All checks passed / 248 files already formatted | [20261217-r6-backend-ruff.txt](test-output/20261217-r6-backend-ruff.txt) |
| 迁移 0028 | 独立库 `jiankesh_r6_lead_mig`：upgrade→重复 upgrade→current→downgrade 0027→upgrade head；查列 | `20261217_0028 (head)`；`request_hash varchar(64) NULL`；重复 upgrade 无变更；降级/再升级成功 | [20261217-r6-migration.txt](test-output/20261217-r6-migration.txt) |
| API 类型无漂移 | 重导出 OpenAPI → openapi-typescript 到 `tmp/r6-lead` 与仓库两生成文件 sha256 | 4 文件均 `5646f43a…43759`，NO_DRIFT（未改生成文件） | [20261217-r6-api-types.txt](test-output/20261217-r6-api-types.txt) |
| 前端基线 | `pnpm typecheck && pnpm lint && pnpm test` | tsc 0 错；eslint 0 error / 8 既有 warning；100 passed | [20261217-r6-frontend.txt](test-output/20261217-r6-frontend.txt) |
| 小程序类型 | `pnpm typecheck` | exit 0 | [20261217-r6-miniapp.txt](test-output/20261217-r6-miniapp.txt) |
| 越界 int4 探针 | 隔离库真实登录管理员，130 个银行/信贷员/商户请求（含 10**20/0/-1/body/export/page） | 改前 59 个 5XX → 改后 **0 个 5XX**（200:35 / 404:61 / 422:34） | [20261217-r6-int4-probe.txt](test-output/20261217-r6-int4-probe.txt) |
| 前端 a11y/布局浏览器复验 | 真实 3000 + Playwright（在拆分落盘后重跑）：tabs/combobox/meter/shell/提醒 | **60 PASS / 0 FAIL**，无 pageerror | [20261217-r6-a11y-after-split.txt](test-output/20261217-r6-a11y-after-split.txt) |
| PC 审批错误映射浏览器复验 | 真实 3000 + 路由 mock：422 `disbursement_condition` | **7 PASS / 0 FAIL**：错误位、`role=alert`、aria、聚焦、点击清除、请求载荷 | [20261217-r6-approval-probe.txt](test-output/20261217-r6-approval-probe.txt) |
| 财务性能 | 1200 单基准 + 同进程 A/B + SQL 行数 + 17 响应字节比对 | 增量收益见 §2.6；全量 O(N) 仍为残留 | [20261217-r6-finance-perf.txt](test-output/20261217-r6-finance-perf.txt) |
| 流式提醒（独立 mock） | 独立前端副本 + summary 延迟 1800ms/5000ms | 改前壳 1904ms；改后壳 88ms、角标 1878ms；summary 仅 1 次；超时壳 251ms 降级无角标（见 `tmp/r6-fe-a11y/stream-result.txt`，未入库；临时副本已清理） | `tmp/r6-fe-a11y/stream-result.txt` |

- 额外复验：`tests/test_review5_*` 全部包含在全量 558 中；`test_orders` 105 例、`test_health`、`test_observability`、财务 69 例均通过。前端重跑在拆分落盘后完成；a11y 60 项也在销售人分配弹窗拆分后重跑通过。

---

## 4. 修复提交

| 序 | commit | scope | 内容 |
|---|---|---|---|
| 1 | `dd70bc1` | api | 幂等 request_hash/40935/超长 key 422/迁移 0028；413 中文 JSON、404/405 中文、Allow 透传、`test_health` 契约更新 |
| 2 | `d055944` | api | 银行/商户/信贷员域越界 int4 404/空/422；`sort_order` 与超大 page 防护 |
| 3 | `5c3271f` | order | 已签单合同价不变量（42232/42234）；小程序错误映射；PC 审批 disbursement_condition 映射与审批页拆分 |
| 4 | `e8c1dfc` | finance | 财务按需/轻量加载与计算；批量垫付按 ids；写服务辅助拆分 |
| 5 | `f98e2fb` | finance | 财务 tabs aria-controls/tabpanel；FinanceMeter 原生 progress；根 layout 并行 + 提醒 Suspense/cache/超时 |
| 6 | `939307e` | order | 销售人分配 combobox aria-activedescendant/键盘/滚动/焦点归还；候选与预览拆分 |
| 7 | `b5e7876` | order | 拆分订单前端超长页面与订单服务/路由/模型公共模块（≤500 行） |
| 8 | `cad022d` | api | 拆分认证服务与银行契约模块（re-export 兼容） |
| 9 | `a36bbfb` | bank | 拆分银行政策抽屉 |
| 10 | `932cbd0` | users | 拆分用户抽屉表单 |
| 11 | `d8c3511` | miniapp | 拆分派单页辅助逻辑 |
| 12 | 本次 docs 提交 | docs | 本报告、032/049/字段清单口径回写、证据文件与 README 索引 |

---

## 5. 未解决 / 待确认 / 未覆盖（如实声明）

1. **⚠️ 已签单合同价产品口径待裁决**：本轮为消除数据完整性漏洞，已签单订单禁止经销售详情清空/置 0 或改到低于贷款/已登记审批金额；未签单仍按 032 §5.4 选填。若产品最终允许签单后任意改价/清空，需同步调整审批上限与下游口径，再改服务校验与测试。
2. **⚠️ 财务全量加载性能未彻底消除**：列表/全选/提醒/银行/员工结算/导出仍 O(N) 全量读 pairs 并逐单内存计算；导出无行数上限；已取消单明细仍被全量路径读取。彻底方案（汇总投影表/版本缓存/流式导出）需单独立项并评审 C3 口径，本轮未做，不做“已彻底修复”的假声明。
3. **⚠️ 幂等 40935 前端策略**：PC 收付款抽屉只对 40934 做刷新/重试，40935 走通用中文错误提示，不自动换 key/刷新；历史 `request_hash IS NULL` 旧记录在 7 天保留期内复用同 key 会得到 40935（有意 fail-closed），发布说明需知会。
4. **⚠️ 中间件直出响应 CORS**：BodyLimit（413）、幂等（409/422）直出响应不带 CORS 头（与既有 CSRF 403/旧 413 一致）；同源 PC/小程序不受影响，跨域直连场景未覆盖。
5. **⚠️ 浏览器/平台覆盖**：进度条仅 Chrome 实测（含像素/规则级），Firefox/Safari 的 `::-moz-progress-bar` 等仅源码确认；审批页采用真实路由 mock（未写库提交审批）；拆分后的派单/报单/签单/放款/用户/银行等页面未逐页跑完整 E2E，仅做 typecheck/lint/100 单测 + 等价 diff/浏览器局部冒烟；未运行 `next build`（避免干扰运行中 3000 的 `.next`）。
6. **⚠️ 范围外未覆盖**：小程序未在微信开发者工具逐屏点验本轮改动的合同价本地校验/错误映射（仅真实 TS 编译 + 桩验证 + typecheck）；真实 OSS/微信真机/依赖 CVE 联网审计未跑；万级数据/长稳压测未做；`/metrics` 404 仅文案中文化，未补 request_id（非业务契约）。
