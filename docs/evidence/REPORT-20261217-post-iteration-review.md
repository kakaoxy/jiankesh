# 2026-12-17 最近 24 小时提交迭代后审查报告（第四轮）

- **审查范围**：`main` 上 2026-12-16 08:42:54 +08:00 至 2026-12-17 08:42:54 +08:00 的 **50 个提交**，区间 `f1e5197..61840c9`；`git diff --stat f1e5197..61840c9`：**275 文件、+35,293 / −2,569**（含生成类型、设计稿、文档、测试）。模块分布：finance（048/049 财务订单模块 13 接口/6 页面/迁移 0026）、order（046 第二销售人、044 取消对公补贴、032 小程序 scope 收紧、038/041/042 等）、bank（员工端对公补贴移除）、api（幂等/CSRF/错误契约/角色默认权限与迁移 0027）、miniapp、docs。审查启动时工作树干净，HEAD `61840c9`。
- **审查依据**：`AGENTS.md`、`DESIGN.md`、`docs/Base/{业务规范,项目基础信息,字段清单-*}.md`、`docs/To-do/{018,032,044,045,046,047,048,049}`；前轮 [round3](REPORT-20261216-post-iteration-review-round3.md)、[全角色体验修复](REPORT-20261216-full-experience-fix.md) 仅作线索，全部独立复核。
- **审查方式**：Lead + 6 个独立方向（订单后端、财务后端、API/契约/校验、PC 前端、小程序、独立验证基线）并行只读审计；在隔离库（`jiankesh_r5_*`）运行真实 FastAPI 请求、故障注入、并发交错与迁移升降级；真实 Next 3000 + Playwright route mock 复验前端；微信开发者工具仅做静态/编译与纯函数验证（未驱动模拟器）。所有临时脚本/截图/日志在 `tmp/review-r5/`，未入库；未写开发库、未重启 3000/8000。

---

## 1. 总体结论

- 审查确认 **4 项高危缺陷**（财务付款 commit 后 5xx 重复入账；纯销售直授跟单权限后写任意他人订单；`data_scope=all` 无订单权限角色直读全量 PII；小程序金额回填 2 位小数万导致元级静默漂移）、**20+ 项中低危**；**全部高危与关键中危已最小化修复并回归**，范围内无未修复高危项。
- 修复按模块拆为 6 个代码/测试提交（`api`、`order` 后端、`finance` 后端、`finance` 前端、`order` 前端、`miniapp`）+ 1 个 `docs` 提交；提交后工作树干净。
- 最终基线：后端全量 **524 passed, 1 skipped**（新增 16 条回归），`ruff check .` / `ruff format --check .` 通过；前端 `tsc --noEmit` 0 错、`pnpm test` 100 passed、`pnpm lint` 0 error（8 个既有 warning）；小程序 `pnpm typecheck` 0 错；OpenAPI 重导出后双端生成类型 **NO_DRIFT**（sha256 `5646f43a…43759`）。
- 未修复/待产品确认项与未覆盖项已在 §8 逐条列明（主要为性能架构、超 100MB 413/404 文案、银行/商户域越界 int4、销售资料合同价口径、部分 a11y 细节）；不做假成功。

---

## 2. 高危缺陷（均已修复）

### H1｜财务：业务 commit 后接口 5xx 会清掉幂等占位，同键重试重复登记员工付款（维度 4/5/6）
- **位置**：[`backend/app/services/finance/writes.py:390`](../../backend/app/services/finance/writes.py#L390)（回款）/[:496](../../backend/app/services/finance/writes.py#L496)（付款）原为先 `db.commit()` 再 `get_order_detail`；[`backend/app/core/idempotency.py:148-168`](../../backend/app/core/idempotency.py#L148-L168) 对 ≥400 响应删除占位。
- **触发/复现**：付款 `commit` 已落库，响应组装 `get_order_detail` 抛异常（故障注入 `AppError(500)`），中间件删除占位并返回 5xx；客户端以同一 `Idempotency-Key` 重试 → 占位不存在 → 再次写入。修复前独立库探针：第一次落库 1,000.00 但 5xx，重试后两笔 `PAY-...`，`payable_paid=2000.00`。
- **修复**：`create_receipt` / `create_payment` 在 `try` 内 `flush` 后先组装 `detail`，再 `db.commit()`；任何响应组装失败都会回滚并清理凭证，成功后只返回已构建模型。回归：`tests/test_review4_finance.py::test_response_build_failure_rolls_back_and_retry_writes_once`（失败后 0 笔，同键重试 1 笔）。
- **相关加固**：幂等占位增加 120s 租约，崩溃遗留过期占位可恢复（M2）；退出/撤权后回放被拒（M3）。提交：`62184dc`（api）+ `88b8f7d`（finance）。

### H2｜订单：纯销售被直接授予 `case.update` / `dispatch.update` 后，写接口放行任意他人订单（维度 2/3/4）
- **位置**：[`backend/app/services/orders/common.py:701`](../../backend/app/services/orders/common.py#L701)（原 `ensure_order_writable` 对 `is_sales_only` 无条件放行）；审批/签单/放款/完结/派单/改派/附件/过户 10 处写服务均无归属校验；旧测试 `test_order_scope_review3.py` 把该行为固化为预期。
- **触发/复现**：管理员经角色矩阵给内置 `sales` 加 `order.case.update`（或直接授 `dispatch.update`）→ 同一用户 `scope=ops` 读取 403、仍 sales-only 脱敏；但 `POST /orders/{他人已签单}/approval` 返回 200 并改库，`PATCH /orders/{他人未分配}/dispatch` 返回 200，附件上传 201。
- **修复**：`ensure_order_writable` 对纯销售仅允许 `order.sales_id == current.id`，其余 403 `40301`；非全量角色仍需未分配/本人跟单。更新旧测试的纯销售跨单断言（原断言编码了缺陷，改为 403 + 本人单成功脱敏），新增 `test_review4_order.py::test_sales_only_direct_grant_cannot_write_other_orders`（审批/派单 403 且 DB 不变）。

### H3｜订单/权限：`data_scope=all` 且无订单权限的自定义角色可绕过列表直读任意订单完整 PII（维度 2/3）
- **位置**：[`backend/app/services/orders/common.py:598`](../../backend/app/services/orders/common.py#L598)、[:603](../../backend/app/services/orders/common.py#L603)、[:648](../../backend/app/services/orders/common.py#L648)；原 `ensure_order_visible` 的 `scope=None` 与 `scope=ops` 在全量分支不检查 `order.case.view`/`order.dispatch.view`。
- **触发/复现**：公开角色 API 创建 `data_scope=all`、权限仅 `merchant.store.view` 的角色并登录：`GET /orders`、`/orders/stats`、`?scope=ops` 均 403，但 `GET /orders/{id}`、`GET /orders/{id}?scope=ops`、`GET /orders/{id}/attachments` 均 200 且返回完整姓名/手机/证件号/机构全称；按预约号同样可读。
- **修复**：新增 `_has_order_view_permission`（case.view 或 dispatch.view）；`can_access_ops_scope` 与 `ensure_order_visible` 的全量分支先要求查看权限；`sales_view_for_response` 对 all 无查看权限也改按脱敏返回。`all + case.view` 仍全量（与 list 同口径）。回归：`test_review4_order.py::test_all_scope_without_order_view_permission_cannot_read_detail_or_attachments`。

### H4｜小程序：金额回填按 2 位小数万舍入，未改动直接提交导致合同价/贷款额静默漂移（维度 7/4）
- **位置**：[`miniapp/miniprogram/utils/format.ts:134`](../../miniapp/miniprogram/utils/format.ts#L134)、[:156](../../miniapp/miniprogram/utils/format.ts#L156)；`initialSignForm` 等用 `yuanToWanInput` 回填后原样提交。
- **触发/复现**：后端合同价 `1,501,234.00`、商贷 `1,001,234.00`（1 元/分粒度）；签单确认回填 `150.12` / `100.12` 万，不触碰输入直接提交 → 落库 `1,501,200` / `1,001,200`，各少 34.00 元；派单、销售详情保存同源。
- **修复**：`wanToYuan` 接受最多 6 位小数万（1 分 = 0.000001 万）并按整数分还原元；`yuanToWanInput` 改为整数分字符串移位、去尾零，不丢分；相关输入格式提示统一为「最多 6 位小数」。回归：编译真实 TS 纯函数往返 8 组（含 `999999999999.99 ↔ 99999999.999999`、`100.01 ↔ 0.010001`），签单校验在 6 位回填下无错误；纯函数验证 `validateSignForm` 兜底/必填同前。

---

## 3. 中低危问题（已修复 / 部分修复）

### 3.1 后端财务与幂等

| 编号 | 维度 | 问题与修复 | 回归 |
|---|---|---|---|
| F-M1 | 4/6 | 幂等路径未规范化：`/finance/orders/01/payments` 与 `/1/payments` 命中同一路由但幂等 room 不同，同键可重复付款。`idempotency.py:42` 对纯数字路径段按数值归一。[`idempotency.py:42`](../../backend/app/core/idempotency.py#L42) | `test_leading_zero_path_reuses_same_idempotency_room` |
| F-M2 | 4/5 | in-flight 占位无回收（崩溃/取消/保存失败后同键永久 409 40934）；改为 120s 租约可回收（[:174](../../backend/app/core/idempotency.py#L174)）；前端付款/回款抽屉对 40934 不再静默 return，提示并刷新详情（`payment-drawer.tsx`、`receipt-drawer.tsx`） | `test_stale_in_flight_placeholder_is_recovered` + 前端 typecheck/lint |
| F-M3 | 2/3 | 幂等回放早于认证/鉴权：退出登录后旧 Cookie+同键仍返回 201 完整详情；撤掉 `finance.order.view` 仍回放。回放前校验 `AuthSession` 未撤销/未过期、用户 active、非强制改密、财务路径仍有 `finance.order.view`（[`idempotency.py:77`](../../backend/app/core/idempotency.py#L77)）；不满足则交回路由返回 401/403 | `test_replay_after_logout_is_rejected`、`test_replay_after_permission_revoked_is_rejected` |
| F-M4 | 4/6 | 取消订单 vs 垫付标记无互斥（TOCTOU）：财务写路径先锁 FinanceOrder、后读父订单，取消事务只锁父订单 → 已取消单可被标记并写审计 200。统一「父订单（按 id 升序）→ 财务单（按 id 升序）」锁顺序并在锁内复核 cancelled（[`common.py:210`](../../backend/app/services/finance/common.py#L210)、[:238](../../backend/app/services/finance/common.py#L238)，`writes.py` 使用） | `test_cancel_holding_lock_blocks_advance_subsidy`（返回 404，财务单未改、无审计） |
| F-M5 | 6 | 无 branch 且无名称快照的「未登记机构」仍下发真实 `bank_id/bank_name`，可被 `bank_id` 筛选/出现在 `bank_options` 与结算分组；[`calc.py:231`](../../backend/app/services/finance/calc.py#L231) 直接返回全 None | `test_unregistered_institution_drops_dangling_bank_id` |
| API-M3 | 7/4 | 纯公积金（政策基数 0）遇到最低档 >0 的分档政策被误拒（金额 0 不命中最低档）；基数为 0 时改取版本级摘要、分档无版本费率时率按 0 占位（不参与金额），快照同步不按档位匹配（[`sales_policy.py:156`](../../backend/app/services/orders/sales_policy.py#L156)、[`common.py:348`](../../backend/app/services/orders/common.py#L348)） | `test_pure_fund_tiered_policy_does_not_require_min_tier`（最低档 100 万下 0 基数成功，50 万仍 422） |
| API-M4 | 3/5 | 角色/用户域越界 int4 ID（`GET /roles/10^20`、`GET /users/10^20`、`copy_from_role_id`、成员删除）触发 `NumericValueOutOfRange` 500；增加 `_valid_db_id` 守卫（[`roles/common.py:33`](../../backend/app/services/roles/common.py#L33)、[`users/common.py:40`](../../backend/app/services/users/common.py#L40) 等） | `test_review4_api.py::test_out_of_range_ids_return_404_or_422` |

### 3.2 后端订单

| 编号 | 维度 | 问题与修复 | 回归 |
|---|---|---|---|
| O-M1 | 2/3 | 仅持 `order.case.update`（无 view）角色可读未分配/本人跟单详情与附件完整 PII；读全量权限集合去掉 `case.update`，`sales_view_for_response` 同步（[`common.py:648`](../../backend/app/services/orders/common.py#L648)、[:685](../../backend/app/services/orders/common.py#L685)） | `test_all_scope...` 与既有 `test_order_scope_review3` |
| O-M2 | 2/6 | 销售视图下发机构全称：`approval_bank_name`、`intention_bank_name` 未置空（`bank_full_name` 已置空）；`serialize_order` 销售视图同步置 None（[`common.py:446`](../../backend/app/services/orders/common.py#L446)） | `test_sales_view_strips_institution_full_names_and_company_rates` |
| O-M3 | 2/6 | 销售列表/详情 `policy_snapshot` 含公司端三费率，违反 Base“公司端字段不下发销售端”；销售视图剔除 `company_*` 及 `matched_tier.company_*`（[`common.py:436`](../../backend/app/services/orders/common.py#L436)） | 同上 |
| O-M4 | 3/5 | `must_change_password=true` 时列表/统计 403，但详情与附件摘要仍 200 完整 PII；`get_order`、`attachment_summary` 补 `require_password_changed`（[`orders.py:239`](../../backend/app/api/routes/orders.py#L239)、[:511](../../backend/app/api/routes/orders.py#L511)） | `test_must_change_password_blocks_detail_and_attachment_summary` |
| O-M5 | 3/5 | NUL 字符进入 `keyword` 或订单文本字段触发 psycopg `DataError` 500；`OrderRequest` 基类统一拒绝 NUL（[`schemas/order/common.py:67`](../../backend/app/schemas/order/common.py#L67)），列表/统计 `keyword` 加控制字符 pattern 与服务层兜底（[`routes/orders.py:137`](../../backend/app/api/routes/orders.py#L137)、`queries.py`） | `test_nul_characters_return_422_with_field_errors`（keyword/special_note/approval_note/sales-fields/cancel reason） |
| O-M6 | 6/7 | 5 个 `model_validator` 422 无 `fieldErrors`（审批缺银行/金额 0/缺放款条件、签单成本冲突/监管未选、报单贷款>合同价/监管缺机构、驳回缺原因）；改为挂到具体字段的 `field_validator`（[`requests.py:74`](../../backend/app/schemas/order/requests.py#L74)、[:203](../../backend/app/schemas/order/requests.py#L203)、[:316](../../backend/app/schemas/order/requests.py#L316)、[:357](../../backend/app/schemas/order/requests.py#L357)），PC 新报单补 `supervision_agency_name→agency` 映射 | `test_model_validators_return_field_errors` |
| O-M8 | 4/6 | 派单清空接待人后 `receiver_id=null` 但 `receiver_name` 保留旧姓名；改为同步清空（[`commands/dispatch.py:41`](../../backend/app/services/orders/commands/dispatch.py#L41)） | `test_dispatch_clearing_receiver_clears_receiver_name` |
| O-M10 | 3/5 | 双角色销售在详情的「去补」仅判断 `canAccessOpsWorkbench` 即跳 `mode=ops`，本人报单已派他人跟单时 403 死路；改为按本单跟单范围判断（[`handlers-sales.ts`](../../miniapp/miniprogram/pages/order/detail/handlers-sales.ts)） | 小程序 typecheck + 逻辑复核（原后端 scope 测试覆盖 403 路径） |

### 3.3 小程序（除 H4）

| 编号 | 维度 | 问题与修复 | 验证 |
|---|---|---|---|
| MP-M1 | 2/3/6 | 销售工作台业务确认页、过户页（mode=sales）无 scope，双角色自跟单订单收到全量客户 PII；业务确认固定 `?scope=sales`，过户销售模式加 `?scope=sales`（`business-confirm/index.ts`、`transfer/index.ts`） | typecheck + 后端 `scope=sales` 脱敏测试/探针 |
| MP-M2 | 3/6 | 第二销售人直达登记批复/放款/签单确认页可见可提交表单（纯前端无权限门）；三处 loader 增加 `order.case.update` 门并统一 `?scope=ops`，派单页也补 `scope=ops`（`approval/index.ts`、`disbursement/index.ts`、`sign-confirm/loader.ts`、`dispatch/index.ts`） | typecheck + 后端写接口 403 既有测试 |
| MP-M4 | 4/5 | 订单列表/跟单首页无请求序号，旧响应覆盖新筛选；跟单首页 await 后重读 `activeStat` 导致列表形状错配。`orders/index.ts`、`ops/index/index.ts` 增加请求序号并固定本次 activeStat/列表形状 | typecheck + 前端探针/纯函数验证 |
| MP-M5 | 4/5 | 过户材料客户端过滤：整页被过滤（全已齐）时误报空态且无法续翻；自动续翻下一页（上限 50 页），`finished` 按服务端原始条数；切换阶段 chip 清除材料筛选语义 | `materials.test.cjs` 场景 + typecheck |
| MP-M6 | 5/2 | 401 回登录未清理 `workbench`/`profile_ledger_tab`/改密标记，跨账号残留；`handleUnauthorized` 同步清理（`utils/request.ts`） | `pure.test.cjs` 401 检查由 FAIL 转 PASS（修复后逻辑） |
| MP-M7 | 3/5 | `/pages/orders?from=sales` 无销售入口守卫，ops-only 用户 403 死页；补对称守卫 `canAccessSalesWorkbench` 退回可用工作台（`orders/index.ts`） | typecheck + 代码路径复核 |
| MP-M9 | 7 | URL `keyword` 未 trim/限长，深链 >64 字符直接 422；`onLoad` 统一 `trim().slice(0,64)`（`orders/index.ts`） | 纯函数/代码复核 |
| MP-L3 | 7 | 过户材料入口下切换阶段 chip 会发 `phase=sign&phase=disbursed`；`buildQuery` 仅在无任何 phase 时追加，且切换 chip 清除 materialsOnly | 纯函数 `buildQuery` 场景 |

### 3.4 PC 前端

| 编号 | 维度 | 问题与修复 | 验证 |
|---|---|---|---|
| FE-M1 | 5/FE-05 | 付款抽屉 409 后详情刷新失败仍显示「已结清」+ 可点「确认付款」+ 成功预测；增加 `conflictStale`，刷新失败时禁用提交、隐藏结果提示，提供「刷新详情」重试，成功刷新后恢复（`payment-drawer.tsx`） | typecheck/lint；逻辑与既有 409/422 浏览器 mock 场景对齐（本轮未重跑完整脚本） |
| FE-M2 | 6/展示 | 员工结算明细到期列缺 `MM-DD ·` 前缀；`soon/later` 按 `formatShortDate(due_date) · note` 拼接（`employee-settlement-detail.tsx`） | typecheck/lint + 代码复核 |
| FE-M3 | 可访问性 | 批量垫付成功关闭后 opener 已卸载，焦点落 `<body>`；`OverlayPanel.onCloseAutoFocus` 增加 `isConnected` 检查与 tab/h1 回退（`overlay-panel.tsx`） | typecheck/lint |
| FE-M4 | 可访问性 | 销售人分配 combobox 方向键无法展开、Enter 无效；增加 ArrowUp/Down 展开、Enter 选择首个候选（`sales-allocation-dialog.tsx`）；⚠️未实现 aria-activedescendant/完整 roving option 导航 | typecheck |
| FE-M5 | 可访问性 | `FinanceMeter` progressbar 无名称；增加必填 `label` 并传 6 处调用点（`finance-ui.tsx`、`orders-kpi.tsx`、`bank/employee settlements`、`bank/payable card`）；动态宽度仍为内联 style（CSS 变量需设计系统约定，未改） | typecheck/lint |
| FE-M6 | 可访问性 | 合同价必填 `*` 仅视觉；`MoneyField` input 补 `aria-required`；备注/凭证错误补 `aria-invalid`/`aria-describedby`/error id（`order-form-fields.tsx`、`payment/receipt-drawer.tsx`、`shared.tsx`） | typecheck/lint |
| FE-M7 | 可访问性 | 财务订单/提醒页签无 roving tabindex 与方向键；补 `tabIndex`、`ArrowLeft/Right/Home/End` 切换并聚焦（`orders-toolbar.tsx`、`reminders-queue.tsx`）；⚠️订单页 `aria-controls`/tabpanel 关联未补 | typecheck |
| FE-M8 | 可访问性 | 备注/凭证错误未关联控件；`VoucherField` 与两抽屉备注字段补 id/aria-describedby/aria-invalid | typecheck |

### 3.5 修复过程中澄清的非缺陷
- **财务提醒 `branches[]` 多余字段**：原报告 L1 认为 before-validator 剥离多余字段绕过 `extra=forbid`；但现有 `test_finance.py::test_reminders_excludes_dangling_branch_and_put_still_validates` 明确要求 GET 返回的 `branches`（含 `institution_name`/`is_custom` 展示字段）可原样 PUT 回调，剥离是兼容设计。按“先读后写/不改既有契约”保留现状，不视为缺陷。
- **`business_confirm` 允许 `order.case.update` 代确认**：046 既有产品规则，保留；本轮仅确保响应按 `sales_view_for_response` 脱敏（既有）。
- **`data_scope`/finance 走 `scope=ops`**：032 §4.8 明示 admin/finance 全量；H3 只收紧“无订单查看权限不可读”，不改变 finance/admin 全量语义。

---

## 4. 七维度结论

| 维度 | 结论 | 关键依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ 通过 | 后端 `ruff check/format` 通过（229 files）；前端 tsc 0 错、eslint 0 error（8 既有 warning）；小程序 tsc 0 错；OpenAPI 双端生成类型 NO_DRIFT（sha256 `5646f43a…`） |
| 2 依赖安全与信息防护 | ✅ 高危已修；⚠️ 未连真实 OSS/未重跑 CVE 扫描 | H2/H3/O-M1~M3 权限与脱敏；幂等回放鉴权；无新增依赖、无硬编码密钥/真实 PII；新增仅 `openpyxl`（前序提交） |
| 3 输入校验与权限控制 | ✅ 关键项已修；⚠️ 银行/商户域越界 int4 为既有残留 | H2/H3；NUL 422；`must_change_password` 详情门；纯销售写范围；阶段页权限门；角色/用户越界 ID 404/422 |
| 4 数据库交互与性能 | ✅ 完整性问题已修；⚠️ 全量内存计算保留 | 幂等唯一索引并发、行锁统一顺序、提交前构建响应；1200 单全量 51–92ms 的既有性能风险见 §8 |
| 5 异常处理与日志 | ✅ 修复后通过 | 422 统一中文 + fieldErrors（O-M6）；NUL 不再 500；幂等 40934 可见提示；提交后失败不再重复入账；日志无 PII |
| 6 契约一致性与可维护性 | ✅ 修复后通过 | 422/404/409 码与前端字段映射；错误键 `approval_bank_name`/`loan_amount`/`supervision_agency(_name)`/`cost_amount`/`reason`；OpenAPI 零漂移；字段清单已回写合同价条件必填 |
| 7 前后端校验一致性 | ✅ 本轮变更字段一致；⚠️ 财务字段清单历史无 | 见 §5 矩阵；金额 6 位小数万↔元分往返精确；合同价必填/兜底/错误键三端一致；关键词 64 与 trim 一致 |

---

## 5. 校验一致性矩阵（本轮涉及/复核字段）

| 字段 / 规则 | 口径来源 | PC / 小程序 | Pydantic / 路由 | Service / DB | 结论 |
|---|---|---|---|---|---|
| 订单 `keyword` | 018/032；`max_length=64` | 输入框 maxLength=64；搜索/深链 trim+slice；encodeURIComponent | `Query(max_length=64, pattern=^[^\x00-\x1f]*$)` + `OrderFilter` 64 | `_scope_conditions` NUL 兜底 42201 | 一致 |
| 订单 `scope` | 032 D5/AC-18 + 6201517 | 小程序 sales/ops 按工作台；入口守卫；详情 `scope=mode` | `Literal["all","sales","ops"]`；详情 `sales\|ops` | `can_access_ops_scope` 需查看权限；纯销售/无 view 拒绝；sales_view 仅 sales 或纯销售无 scope | 一致（finance/admin 全量例外按 032 §4.8，小程序入口按 D17 不展示） |
| 订单写范围 | 032 纯销售口径 + D5 + 046 | 销售工作台按归属/权限展示入口 | 权限依赖不变 | `ensure_order_writable`：admin/finance 全量；纯销售仅本人报单；其他未分配/本人跟单 | 一致；旧测试错误预期已改并记录 |
| 合同价 `contract_amount` | 字段清单-签单确认（本次回写条件必填）+ 032 | 小程序留空无兜底→「合同价必须大于 0」；有兜底可空；PC 非空>0；6 位小数万回填精确到分 | `Decimal|None gt=0, max_digits=14, decimal_places=2`；42232 字段错 | `payload or order.contract_amount`，皆空/<=0 → 42232 `fieldErrors.contract_amount`；贷款>合同价 → `loan_amount` | 一致（字段清单已更新） |
| 金额输入/回填（合同价/商贷/公积金/审批/放款） | 030/032/033；1 元=1 积分不涉及金额 | 万元输入最多 6 位小数（元分），`wanToYuan`/`yuanToWanInput` 字符串精确往返；提示「最多 6 位小数」 | `Decimal max_digits=14, decimal_places=2`（元）；>0/组合贷校验 | 纯公积金基数 0 不按档位；非零按最低档校验 | 一致（修复 H4 漂移） |
| 审批通过条件（银行/金额/放款条件） | 字段清单-案件进度 + 033 | PC/小程序校验 + 错误映射（审批表单 `disbursement_condition` 小程序已映射；PC 无字段位则顶部 message） | `OrderApproval` 字段级校验，422 `fieldErrors.approval_bank_name/approval_amount/disbursement_condition` | Service 仍保留日期/金额≤合同价等业务校验 | 一致（O-M6 修复键位） |
| 签单成本/监管 | 字段清单-签单确认 + 033 | 小程序/PC 本地同文案 | `supervision` 拒「暂不确定」；`supervision_agency`/`_name` 联动；`cost_amount` 与 `has_cost` 联动，均落 `fieldErrors` | `_validate_supervision_fields` 拆分为字段级 helper | 一致 |
| 订单文本字段 NUL | 输入安全（PostgreSQL text 不接受 NUL） | 前后端输入框不产生 NUL；深链/API 可构造 | 基类 `OrderRequest` 通配 before-validator 拒绝→422 `fieldErrors.<field>`「不能包含空字符」 | 写库前无 DataError | 一致 |
| 财务收付款幂等键 | 049 §5.5/5.6/10.6 | 表单内容签名复用 UUID；40934 现在可见并刷新详情 | 头非空 ≤128；路径数字归一；同键回放前验会话/权限 | 成功回放首次状态码/响应体；失败清占位；120s 过期占位可恢复 | 一致（⚠️同键不同 body 仍回放首次，见 §8） |
| 财务收付款金额/备注/日期 | 049 §5.5/5.6 + 049/048 | `sanitizeAmountInput`/`checkAmount`；备注≤200；日期≤今天（Asia/Shanghai） | `Form`；`_AMOUNT_RE` ≤2 位小数/≤未付；`_clean_remark` trim/≤200/拒 NUL；日期由 `today_shanghai` 校验 | 行锁下重算未付/未收；Numeric(14,2)；审计同事务 | 一致 |
| 提醒规则 `branches` | 049 §5.11 | 1–180 整数；机构来自选项；GET 返回的展示字段可回填 | `branches ≤200`、id int4、days 1–180、重复/不存在 42255；嵌套多余字段剥离为兼容 GET→PUT | advisory lock + 行锁；审计 | 一致（原 L1 撤销） |

---

## 6. 验证证据

| 范围 | 命令 / 场景 | 结果 |
|---|---|---|
| 后端全量（隔离库 `jiankesh_r5_lead`） | `.venv/bin/pytest -q -p no:cacheprovider` | **524 passed, 1 skipped**（新增 16 条：order 8、finance 7、api 1；更新 1 条旧断言并记录理由） |
| 后端 lint/format | `.venv/bin/ruff check .` / `.venv/bin/ruff format --check .` | All checks passed / 229 files already formatted |
| 新增回归专项 | `tests/test_review4_{order,finance,api}.py` + `test_order_scope_review3.py` | 8 + 7 + 1 + 7 passed |
| 前端基线 | `pnpm typecheck && pnpm lint && pnpm test` | tsc 0 错；eslint 0 error / 8 既有 warning；100 passed |
| 小程序类型 | `cd miniapp && pnpm typecheck` | exit 0 |
| 小程序纯函数 | 编译真实 TS 后测 `wanToYuan`/`yuanToWanInput`（8 组往返 + 非法输入）与 `initialSignForm`/`validateSignForm`（6 位回填、无兜底必填、有兜底留空通过） | 全部符合预期 |
| API 类型无漂移 | 重导出 OpenAPI → openapi-typescript 到 `tmp` 与仓库 `frontend/src/types/api.ts`/`miniapp/types/api.d.ts` sha256 | 三者均为 `5646f43a…43759`，NO_DRIFT |
| 迁移 0025/0026/0027 | 独立库 `jiankesh_r5_api_mig`/`r5_verify_mig`：fresh upgrade→0027，0027 仅回收 built-in operations；重复 upgrade/downgrade/再 upgrade 幂等；0026 升降级干净 | 通过（独立验证代理 + api 代理） |
| 独立审查探针（修复前复现） | order 15 条、finance 9 条、api 16 条、miniapp 6+ 条、前端 Playwright 22 次冒烟/48 组响应式/mock 场景 | 详见 `tmp/review-r5/*.md` 与 `tmp/review-r5/*/`；高危/中危复现均已转为修复后回归 |

---

## 7. 修复提交记录

| 序 | commit | scope | 涉及文件 | 修复内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `62184dc` | api | `backend/app/core/idempotency.py`、`backend/app/services/roles/{commands,common}.py`、`backend/app/services/users/common.py`、`backend/tests/test_review4_api.py` | 幂等路径规范化、回放前会话/权限校验、120s 占位租约；角色/用户越界 int4 404/422 | 新增 1 条 + finance 幂等回归 8 + 全量通过 |
| 2 | `e36d238` | order | `backend/app/api/routes/orders.py`、`backend/app/schemas/order/{common,requests}.py`、`backend/app/services/orders/{common,queries,sales_policy}.py`、`backend/app/services/orders/commands/dispatch.py`、`backend/tests/test_review4_order.py`、`backend/tests/test_order_scope_review3.py`、`backend/tests/test_orders.py` | 纯销售写范围、全量读权限、销售视图机构/公司费率脱敏、改密门、NUL 422、字段级 422、接待人清名、纯公积金分档政策 | 订单/roles/财务访问相关 216+ 回归 + 新增 8 passed |
| 3 | `88b8f7d` | finance | `backend/app/services/finance/{common,writes,calc}.py`、`backend/tests/test_review4_finance.py` | commit 前组装响应、锁顺序统一（订单→财务单）、未登记机构归属 | 新增 7 + 财务全量 65 + 全量通过 |
| 4 | `594527b` | finance | `frontend/src/components/custom/finance/**`、`frontend/src/components/custom/overlay-panel.tsx` | 付款/回款 40934 可见提示与刷新、409 刷新失败阻断、员工到期列、进度条可访问名称、备注/凭证错误关联、页签键盘、弹层焦点回退 | typecheck/lint/test 100 通过 |
| 5 | `cc00a9c` | order | `frontend/src/components/custom/orders/{new-order-screen,order-form-fields,sales-allocation-dialog}.tsx` | 新报单 `supervision_agency_name` 字段映射、必填金额 `aria-required`、销售人候选键盘展开/Enter 选择 | typecheck/lint/test 100 通过 |
| 6 | `95d82c0` | miniapp | `miniapp/miniprogram/**`（15 文件） | 金额 6 位小数万精确往返；业务确认/过户/阶段页 scope 与权限门；列表/首页请求竞态；过户材料续翻与 phase；401 清理；销售入口守卫；URL keyword 归一；去补范围判断 | `pnpm typecheck` 通过；真实 TS 纯函数回归通过 |
| 7 | 本报告 `docs` 提交 | docs | 本报告、`docs/Base/字段清单-签单确认.md`、`docs/To-do/{032,046,049}-*.md`、`docs/evidence/README.md`、`docs/evidence/test-output/20261217-*` | 归档审查结论、口径回写与证据 | 文档 diff 复核；不涉及代码 |

- 未提交改动：无（docs 提交后工作树干净）。`tmp/` 下脚本/日志/独立库均按约定不入库；`backend/openapi.json` 为 ignored 中间产物。
- 未写开发库；所有测试/探针使用假数据（沿用既有测试夹具的假姓名/假手机号/假证件号），未引入真实 PII。

---

## 8. 未修复 / 未覆盖 / 待确认项（如实声明）

1. **⚠️ 幂等同键不同请求体仍回放首次响应**（`idempotency.py` 未存请求指纹）；前端以表单内容签名换 key，正常 UI 不触发，但直连 API 同键改金额会得到首次 201 回放。需新增 `request_hash` 列/迁移 0028 才能严格拒绝；本轮记录为残留。>128 字符 key 仍被静默忽略（未按 422 拒绝）。
2. **⚠️ 银行/商户/信贷员域越界 int4 ID 仍可能 500**（roles/users 已修；banks、merchants、loan_officers 等路由 25 个请求已由 api 审查确认）。需统一为带 `Path(ge=1, le=2147483647)` 的参数约束或全局 DataError(22003) 映射；本轮未扩大改动面。
3. **⚠️ 出售/销售资料保存可清空已签单合同价**（`update_sales_fields` 对已签单合同价允许 0/null，绕过审批金额≤合同价）；032 §5.4 标“选填”与签单必填口径冲突，需产品裁决后统一（未改）。
4. **⚠️ 财务全量加载/内存分页性能**：列表/全选/提醒/结算/批量垫付仍 `load_all_computed` 全量读取+计算；1200 单实测 51–92ms/请求，规模增长线性上升，属初版架构风险（前轮已登记，本轮不改）。
5. **⚠️ 前端剩余可访问性/性能**：订单 tabs 缺 `aria-controls`/tabpanel；销售人分配 combobox 无 active option/aria-activedescendant；`FinanceMeter` 动态宽度内联 style 未改；根 layout 串行 await 提醒汇总（无超时）未改；`order-detail-screen`（1066 行）、`sales-review-screen`（822 行）等既有超长文件未拆；若干未使用 React import/死导出未清。
6. **⚠️ 小额留存问题**：财务提醒 `branches[]` 仍静默剥离多余字段（为兼容 GET→PUT，非缺陷）；`approval-screen` PC 未把 `disbursement_condition` 字段错误映射到控件（无对应错误位，仅顶部 message；小程序已映射）；`payment-drawer` 仅在刷新失败时阻断，刷新成功路径由既有 409/422 回归覆盖。
7. **⚠️ 小程序未在微信开发者工具逐屏点验**：本轮为 typecheck + 编译真实 TS 纯函数/桩验证；未驱动模拟器操作 UI（截图/录屏未覆盖）；销售首页 `pages/index/index.ts` 同型竞态（本轮未改该文件）未单独跑桩。
8. **⚠️ 其他范围外/覆盖限制**：>100MB body 的 413 仍为纯文本英文（既有 `test_health` 断言 404 英文 `Not Found`，未改以保持契约测试）；真实 OSS/微信真机/依赖 CVE 联网审计未跑；未做万级数据/多连接长压测；改派重签中间态（R1）与零金额已结清文案仍待产品确认。
