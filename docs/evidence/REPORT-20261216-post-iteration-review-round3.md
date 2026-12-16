# 2026-12-16 最近 5 小时提交复审报告（第三轮）

- **审查范围**：`main` 上审查启动时（19:40 +08:00）`git log --since="5 hours ago"` 命中的 **23 个提交**，区间 `c157951..0313b7b`（首个命中 `171e1f0`，HEAD `0313b7b`，工作树干净）。`git diff --stat c157951..0313b7b`：**142 个文件、+26,144 / −889**（含生成类型、设计稿、文档与测试）。模块分布：
  - **048/049 财务订单模块**（finance）：初始 11 个提交（模型/迁移/服务/13 接口/导出/前端 6 路由/外壳/规格与证据）及后续修复 `8f440de`、`b33d5a1`、`69086c8`、`731c0a8`、`0baa5fa`。
  - **046/订单、角色、银行与 API 修复**：`29443ea`、`1b67b49`、`f76ff9b`、`0baa5fa`、`3b63f63`、`4f46242`。
  - **文档归档**：`dded8fd`、`e78022d`、`0313b7b` 等。
- **审查依据**：`.agents/skills/post-iteration-review/SKILL.md`、`AGENTS.md`、`DESIGN.md`、`docs/To-do/{045,046,047,048,049}-*.md`、`docs/Base/{业务规范,项目基础信息,字段清单-*}.md`，以及前两轮 [12 小时复审报告](REPORT-20261216-post-iteration-review.md)、[6 小时复审报告](REPORT-20261216-post-iteration-review-round2.md)（只作线索，全部独立复核）。
- **方法**：Lead + 4 个独立审计方向（财务只读/计算/导出、财务写入/并发/存储/迁移、财务前端真实浏览器、订单权限/角色/API/契约）并行验证；在隔离库（`jiankesh_audit_*`、`jiankesh_lead_r3/r4`）上运行真实 FastAPI 请求、并发与随机对拍；在真实 Next 3000 + Playwright route mock 上复验前端；开发库只读核对、未写入；临时脚本/截图/日志全部在 `tmp/`（gitignored），未入库。前两轮结论均经重放/对照后才采信。

---

## 1. 总体结论

- 本轮确认 **3 项高危缺陷**（已取消订单残留财务履约链路；销售叠加无关角色绕过 sales-only 脱敏；范围外跟单写接口越权并在响应泄露完整 PII）、**2 项中危**（部分付款/回款无幂等可重复入账；付款抽屉 409 刷新后金额/错误/按钮自相矛盾）与 **12 项低危问题**；**全部已最小化修复并完成回归**，范围内无未修复高危项。
- 修复按模块拆为 4 个代码/测试提交（`api`、`finance` 后端、`order`、`finance` 前端）+ 1 个 `docs` 提交；提交后工作树干净。
- 最终基线：后端 **498 passed / 1 skipped**（基线 477 + 本轮 21 条新增回归），`ruff check .` / `ruff format --check .` 通过（223 files）；前端 `pnpm typecheck` 0 错、`pnpm test` 100 passed、`pnpm lint` 0 error（8 个既有 warning）、`pnpm build` exit 0（38 静态页）；小程序 `pnpm typecheck` 0 错；OpenAPI 重新生成并生成双端类型后 **NO_DRIFT**；8 个真实浏览器 mock 回归脚本全部通过（关键 checks 全 true）。
- 另发现 **2 类范围外既有问题**（订单 `model_validator` 422 缺 `fieldErrors`；角色/用户域越界 int4 触发 500）及若干观察项，未在本轮改动（理由见 §8）。

---

## 2. 高危缺陷（均已修复）

### H1｜高危（数据完整性 · 维度 4/6）｜改派回 `sign` 后取消订单，遗留财务订单仍进入列表/KPI/导出并可标记垫付
- **位置**：[`backend/app/services/finance/common.py:135`](../../backend/app/services/finance/common.py#L135)（`load_pairs` 全量 join，不排除已取消订单）、[`:193`](../../backend/app/services/finance/common.py#L193)（`finance_order_or_404` 不校验父订单）、[`backend/app/services/finance/writes.py:172`](../../backend/app/services/finance/writes.py#L172)（批量垫付直接锁 `FinanceOrder`）、[`backend/app/services/orders/commands/close.py:24`](../../backend/app/services/orders/commands/close.py#L24)（取消只改订单状态）、[`backend/app/services/orders/reassignments.py:117`](../../backend/app/services/orders/reassignments.py#L117)（改派通过把审批阶段重置为 `sign`，`FinanceOrder` 保持 `pending`）。
- **触发/复现**（真实 API 全链路 + 独立库回归）：签单确认生成财务单 → 登记审批通过 → 申请改派并经审批通过（订单回到 `stage=sign`、`policy_snapshot=None`）→ `POST /orders/{id}/cancel` 返回 200。修复前：`GET /finance/orders` 仍返回该已取消单 `status=wait_disburse`、`pending_count=1`；`selectable-ids` 含它；详情 200、导出 200 可导出；`POST /finance/orders/advance-subsidy` 仍可标记并加计补贴（如 +600.00）与写审计；员工/银行结算待放款预估计入该单。
- **影响**：已取消订单成为永远无法放款/结清的“幽灵待放款财务单”，虚增 KPI、待放款预估、员工/银行结算、导出与提醒机构列表，并可被财务批量标记垫付补贴。属财务数据完整性/口径严重失真。
- **修复**：
  - `load_pairs` 统一排除 `MortgageOrder.stage == "cancelled"`，列表/可处理 ID/详情/详情导出/银行与员工结算/提醒/提醒规则机构全部同源排除；
  - `finance_order_or_404` 在锁行后校验父订单，已取消 → 404 `40401`（收付款登记不再进入业务判断）；
  - `update_advance_subsidy` 锁行后校验父订单，存在已取消订单即 404 且在任何变更前返回；
  - `FinanceOrder` 行保留供审计追溯，不改既有 `/orders` 取消行为（仍遵守“只新增财务模块、不改既有订单契约”）。
- **回归**：`test_finance_review3.py::test_cancelled_order_is_excluded_from_finance_reads_and_writes`（列表/全选/详情/导出/结算/提醒/垫付/收付款 9 类断言）；独立真实 API 全链路复验由审计探针完成；既有取消/改派/重派测试全部通过。

### H2｜高危（信息防护/权限 · 维度 2/3/6）｜销售叠加任意无关角色后绕过 sales-only 脱敏，可见未分配订单完整客户 PII
- **位置**：[`backend/app/services/orders/common.py:553`](../../backend/app/services/orders/common.py#L553)（旧 `is_sales_only` 仅 `role_codes == {"sales"}`）、[`ensure_order_visible`](../../backend/app/services/orders/common.py#L609) 与 [`queries._scope_conditions`](../../backend/app/services/orders/queries.py#L95) 把 `order.case.view` 当作全量跟单读取权限；[`business_permissions.py`](../../backend/app/core/business_permissions.py#L144) 的 `SALES_DEFAULTS` 自带 `order.case.view`。
- **触发/复现**（独立库真实 API）：纯 `sales` 用户列表仅本人、客户脱敏，看他人未分配单 403；给同一用户追加一个只含 `bank.policy.view` 的自定义角色后重新登录：`GET /orders` 返回他人未分配单且 `customer_name/customer_phone` 明文；`GET /orders/{他人未分配单}` 200 返回完整姓名、手机号、身份证号（未签单订单 `bank_full_name=None`）。Base 允许一人多角色，管理员追加任何第二角色即可触发。
- **影响**：绕过 C2 销售脱敏与 D5 本人范围，向销售可见全部尚未派单客户的完整 PII（高危信息泄露）。
- **修复**：[`is_sales_only`](../../backend/app/services/orders/common.py#L553) 改为按“有效订单权限”判定：`role_codes == {"sales"}` 恒为 sales-only（保留既有“纯销售即使被直接授予 `order.case.update` 仍脱敏”的 032 规则）；无 `sales` 或叠加 `admin/operations/finance` 则为合并权限；`sales + 自定义角色` 仅当并集新增 `order.dispatch.view/create/update` 或 `order.case.update` 时才脱离 sales-only，无关角色（如 `bank.policy.view`）与仅 `order.case.view` 不改变脱敏/范围。
- **回归**：`test_order_scope_review3.py::{test_multirole_sales_with_unrelated_role_stays_masked_and_scoped, test_sales_with_dispatch_view_role_uses_follow_up_view}`；既有 `test_order_write_response_is_masked_for_sales_role`、`test_sales_scope_masks_and_cannot_dispatch` 通过。

### H3｜高危（越权/信息防护 · 维度 2/3/6）｜范围外非销售跟单可直接调用写接口越权修改他人订单，且写响应泄露完整 PII
- **位置**：写服务仅凭功能权限、不校验数据范围且响应仍用 `is_sales_only` 决定脱敏：[`approval.py:23`](../../backend/app/services/orders/commands/approval.py#L23)、[`sign_confirm.py:36`](../../backend/app/services/orders/commands/sign_confirm.py#L36)、[`disbursement.py:30`](../../backend/app/services/orders/commands/disbursement.py#L30)、[`close.py:24`](../../backend/app/services/orders/commands/close.py#L24)、[`dispatch.py:25`](../../backend/app/services/orders/commands/dispatch.py#L25)、[`reassignments.py:43`](../../backend/app/services/orders/reassignments.py#L43)、[`attachments.py:102`](../../backend/app/services/orders/attachments.py#L102)、[`maintenance.py:175`](../../backend/app/services/orders/maintenance.py#L175)、[`business_confirm.py:25`](../../backend/app/services/orders/commands/business_confirm.py#L25)。新增的 [`sales_view_for_response`](../../backend/app/services/orders/common.py#L628) 原先只接入 `sales_allocation.py`。
- **触发/复现**（独立库真实 API）：自定义角色仅 `order.case.view + order.case.update` 的用户（订单 `follow_up_id=1` 为管理员）：`GET /orders/{id}` 403、`GET /orders` total=0；但 `POST /orders/{id}/approval` 200 实际审批通过，响应含完整 `customer_name/customer_phone/customer_id_card/bank_full_name`。同口径可越权触达签单/放款/取消/完结/改派/附件上传删除/过户维护。`business_confirm` 按 046/H5 规则允许 `order.case.update` 代确认（保留），但此前响应未按可见性脱敏。
- **影响**：数据范围外的非全量角色可越权推进/取消/改派他人订单（先于任何范围校验），并借写响应读取无法通过 GET 获取的完整客户 PII；违反 D5 与 C2。
- **修复**：
  - 新增 [`ensure_order_writable`](../../backend/app/services/orders/common.py#L644)：`can_view_all_orders` 或 sales-only 放行（纯销售沿用各写路径既有显式规则），其余仅 `follow_up_id IS NULL` 或等于当前用户可写，否则 403 `40301`；在 `order_or_404` 加锁后、任何写入/审计前调用；覆盖 approval/sign-confirm/disbursement/cancel/complete/dispatch/reassignment request+review/附件上传删除/过户维护；
  - `business_confirm` 保留既有“报单人本人或 `order.case.update` 可代确认”产品规则，不扩大也不收紧，但其响应与其他写接口统一改为 `serialize_order(..., sales_view=sales_view_for_response(order, current))`：范围外代确认响应脱敏，范围内跟单/管理员/财务全量明文；
  - 所有写响应（含 create）统一按可见性脱敏，不再仅凭 `is_sales_only`。
- **回归**：`test_order_scope_review3.py` 7 例（范围外 approval 403 且 DB/事件/审计全不变、无 PII；改派 403；范围外代业务确认 200 但 4 项 PII 脱敏；范围内跟单/管理员/纯销售既有写路径成功）；订单/销售分配/miniapp 定向回归 161 passed、附加 42 passed。

---

## 3. 中危问题（均已修复）

### M1｜中危（幂等/数据完整性 · 维度 4/6/7）｜员工付款（部分金额）与回款无请求级幂等，重试/双击可重复入账
- **位置**：[`backend/app/services/finance/writes.py:426`](../../backend/app/services/finance/writes.py#L426)（付款仅余额校验）、[`backend/app/api/routes/finance.py:190`](../../backend/app/api/routes/finance.py#L190)、[`backend/app/core/idempotency.py:40`](../../backend/app/core/idempotency.py#L40)（旧中间件只认 `/orders*` + Bearer）；049 §10.2 #11 原称行锁+状态检查可覆盖重复请求。
- **触发/复现**（独立库真实 API）：应付 9,050.00 的订单连续两次 `POST /payments {amount:"1000.00"}` 均 201，落 `PAY-...-0001/0002` 共 2,000.00、2 条审计；两线程并发同金额 1,000.00 也均成功（行锁只防超付，不防重复）；回款已有整项结清 40943 保护，但付款部分金额可被网络重试/双击重复登记，且本期无删改入口。
- **影响**：`payable_paid`/`payable_out` 与实付不符，可能多付且只能改库修账，属金额完整性风险。
- **修复**：
  - 扩展 [`IdempotencyMiddleware`](../../backend/app/core/idempotency.py#L121)：新增财务收付款路径 `^/api/v1/finance/orders/\d+/(?:receipts|payments)$`；财务路径有会话 Cookie 时以 Cookie token 为作用域（无 Cookie 回退 Bearer），`/orders*` 仍仅 Bearer 行为不变；作用域 = token + method + path（含订单 id）+ `Idempotency-Key`（≤128）；首次占位、成功 2xx/3xx 存 JSON 响应、同键回放同状态码/响应体、同键并发 409 `40934`、失败清占位；不带头时行为不变；
  - 前端 [`createFinancePayment/createFinanceReceipt`](../../frontend/src/lib/api/finance.ts#L165) 接受可选幂等键并发送 `Idempotency-Key` 头；付款/回款抽屉以 `createIdempotencyKey()` 生成 UUID 并用「表单内容签名」保存：同内容重试（网络错误/409/422）复用、任一字段变化换键、40934 忽略（不 toast/不刷新，等待首个请求）；
  - 同步调整中间件顺序为 `CSRF → Idempotency`（[`main.py:140`](../../backend/app/main.py#L140)），避免复用已成功幂等键的跨站请求绕过来源校验直接回放（见 L1）。
- **回归**：`test_finance_idempotency_review3.py` 8 例（同键连续回放 201/仅 1 条付款/回款/结算/审计；不同键分笔付款均成功；同键换路径/订单互不串；无 key 真实执行；422/CSRF 403 后占位清理；Bearer 回退；同键并发仅 1 次落库+另一 409）；`test_api_review3.py::test_csrf_runs_before_idempotency_replay`；既有 miniapp/wechat 幂等用例通过；`verify-idempotency.mjs` 12 项浏览器 checks 全 true。

### M2｜中危（错误态/一致性 · 维度 5/6/7）｜付款抽屉 409/422 刷新后金额、错误与按钮三处自相矛盾
- **位置**：[`frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx:92`](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx#L92)（`amountInput` 仅初始化一次）、[`:129`](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx#L129)（disposition 存在时仍计算 amountError）、[`:146`](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx#L146)（按钮沿用旧金额）。
- **触发/复现**（真实页 + route mock）：`/finance/orders/48` 打开付款抽屉（未付 12,000.00）→ 409「本单应付已结清」→ 刷新详情 `payable_out=0.00`：同时显示 alert「本单应付已结清」、金额行内错「本次付款不能超过未付积分 0.00 积分」、输入仍为 12000.00、按钮仍为「确认付款 12,000.00 积分」（disabled）。并发超付 422 刷新后也可能继续按旧金额提示。
- **影响**：用户看到自相矛盾的余额/错误/按钮文案，误以为仍可或仍需登记付款，降低对并发冲突修复的信任；按钮已禁用，无重复入账。
- **修复**：`maxCents` 变化时按最新 `payable_out` 重置 `amountInput`（0 置空）并清 `errors.amount/formError`；`dispositionMessage` 存在时抑制金额错误与结果提示；按钮文案改为「本单应付已结清」/「订单未放款」且禁用；金额提示改为用最新基数；负数输入提示对齐后端。
- **回归**：`detail-payment-409.mjs`（after 字段全对）、`detail-422.mjs`（重置 9000、其他 fieldErrors 保留、改 8000 恢复）、`amount-hints.mjs`（`-100/-1,000.00/－１００/-0.00/0.00` → 需大于 0；`+100/-100.999` → 格式错误）。

---

## 4. 低危问题（均已修复）

| 编号 | 维度 | 问题、触发与影响 | 修复与回归 |
|---|---|---|---|
| L1 | 2/3/5 | **Cookie + 任意 Bearer 头可跳过 CSRF**：旧中间件只要看到 `Authorization: Bearer` 就跳过来源校验，但认证优先 Cookie；带会话 Cookie + `Origin: evil` + 任意 Bearer 发付款/标记请求实际 200 并写入。另幂等中间件在 CSRF 外层，已成功 key 被跨站复用时会直接回放而不过来源校验 | [`middleware.py:82`](../../backend/app/core/middleware.py#L82) 只要有会话 Cookie 即校验同源（纯 Bearer 无 Cookie 才跳过）；[`main.py:140`](../../backend/app/main.py#L140) 调整顺序为 `CSRF → Idempotency`。`test_api_review3.py` 2 例：Cookie+garbage Bearer+evil → 403 且不写入；已成功幂等键跨站复用 → 403 且仅 1 条付款 |
| L2 | 5/6 | **畸形 multipart 返回英文 400**：`POST /payments` 构造非法 multipart → `400 {"code":40000,"message":"Invalid multipart data."}`，无中文契约 | [`errors.py:23`](../../backend/app/core/errors.py#L23) 将 Starlette multipart 解析错误映射为中文（`请求体格式不正确，请检查上传内容`/大小/数量文案），保留 400 与 `code≠0`。`test_api_review3.py::test_malformed_multipart_uses_unified_chinese_error` 断言中文且无英文泄漏、0 记录 |
| L3 | 3/7 | **导出 `ids` 接受 Unicode 数字**：`[1-9]\d*` + Python `int()` 会把 `"1٢"` 解析为 12，绕过“ASCII 正整数”口径 | [`export.py:96`](../../backend/app/services/finance/export.py#L96) 改为 `[1-9][0-9]*`；`test_finance_review3.py::test_export_selected_ids_rejects_unicode_digits` → 422 `42254 fieldErrors.ids` |
| L4 | 4/3 | **回款 `item_keys` 去重 O(n²) 且未限数量**：直接测量 50k 垃圾 key 约 3.7s，认证账号可占 CPU（HTTP 层 Starlette max_fields 已限 1000，仍是最坏平方） | [`writes.py:293`](../../backend/app/services/finance/writes.py#L293) 改 `dict.fromkeys` 保序 O(n)；`test_finance_review3.py::test_clean_item_keys_is_order_preserving_and_deduplicates` |
| L5 | 6/7 | **改派 `fieldErrors` 键与请求/前端不一致**：同目标报幽灵 `target_branch_id`；不存在/越界报 `bank_branch_id`/`officer_id`，而契约是 `to_branch_id`/`to_officer_id` | [`reassignments.py:58`](../../backend/app/services/orders/reassignments.py#L58) 调 `resolve_branch_officer` 传字段名映射（[:70](../../backend/app/services/orders/reassignments.py#L70)），同目标两键均 `to_*`；`test_order_scope_review3.py::test_reassignment_field_errors_use_to_keys`；其他调用方默认键不变 |
| L6 | 5/6 | **回款抽屉 409 刷新后旧错误滞留**：刷新已剔除已结清项、按钮恢复可点，但 alert 仍显示「部分结算项已结清，请刷新后重试」 | [`receipt-drawer.tsx:193`](../../frontend/src/components/custom/finance/orders/detail/receipt-drawer.tsx#L193) `onRefresh` 返回 boolean，成功才清 `formError`/`errors.items`，失败保留；`detail-receipt-409.mjs` alerts=[] 且可重试 |
| L7 | 7/5/可访问性 | **提醒规则非当前机构天数非法时无可见错误**：当前机构填 0 后切到另一合法机构，保存禁用但 alerts=[]、所有输入 `aria-invalid=null`，用户只能逐机构排查 | [`reminder-settings-card.tsx:110`](../../frontend/src/components/custom/finance/reminders/reminder-settings-card.tsx#L110)、[:362](../../frontend/src/components/custom/finance/reminders/reminder-settings-card.tsx#L362)、[:385](../../frontend/src/components/custom/finance/reminders/reminder-settings-card.tsx#L385)：invalid option 后缀「（天数待修正）」、提示「待修正机构：…」、select `aria-invalid` + `aria-describedby`；`reminders-ui.mjs` 5 checks true |
| L8 | 5/6 | **零数据空态误用筛选空态**：真实提醒 0 条显示「当前筛选下没有待处理提醒 / 清空筛选」（no-op）；订单 total_orders=0 显示「没有符合条件… / 清空筛选」 | [`reminders-queue.tsx:69`](../../frontend/src/components/custom/finance/reminders/reminders-queue.tsx#L69) 与 [`orders-list-client.tsx:89`](../../frontend/src/components/custom/finance/orders/list/orders-list-client.tsx#L89) 区分全量空态（「暂无待处理提醒」/「暂无财务订单」，隐藏清空按钮）与筛选空态；`reminders-ui.mjs`、`list-empty.mjs` 全 true |
| L9 | 5/FE-01 | **首屏“全选”短暂禁用且误报“没有可处理订单”，并重复请求列表**：`selectableIds` 初值 null，挂载后再取；慢网 2.6s 内表头禁用/title 错误，8 行行勾选却可用；首屏 list 被 SSR 与 CSR 各取一次 | [`orders/page.tsx:30`](../../frontend/src/app/(workspace)/finance/orders/page.tsx#L30) 服务端 `Promise.all` 同取列表与 selectable-ids 并传 `initialSelectableIds`；[`use-orders-list.ts:87`](../../frontend/src/components/custom/finance/orders/list/use-orders-list.ts#L87) 初始化并跳过已就绪的挂载重复请求；[`orders-table.tsx:43`](../../frontend/src/components/custom/finance/orders/list/orders-table.tsx#L43) 未就绪时中性「正在加载可处理订单…」+ `aria-busy`/细进度条；`init-selectall-perm.mjs` 4 checks + 无重复请求 |
| L10 | 1/FE-03 | **手写 API 枚举残留**：`ExportScope`、`AdvanceMode`、组到期态、提醒类型仍手写与生成类型并存的字面量，存在漂移风险 | [`lib/api/finance.ts:81`](../../frontend/src/lib/api/finance.ts#L81) 导出 `FinanceGroupDueState`；`ExportScope=FinanceExportScope`、`AdvanceMode=FinanceAdvanceSubsidyRequest["mode"]`、`QueueType="all" \| FinanceReminderItem["kind"]`、`GROUP_DUE_TONE/GroupDueHint` 用 `FinanceGroupDueState`；typecheck/NO_DRIFT 通过 |
| L11 | 7 | **付款负数提示前后端不一致**：后端对格式合法负数返回「本次付款积分需大于 0」，前端 `-100` 却提示格式错误 | [`payment-drawer.tsx:38`](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx#L38)、[:44](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx#L44) 增 `NEGATIVE_AMOUNT_RE`（含规范千分位/全角负号归一后）返回与后端相同提示；`+100`/`-100.999` 仍格式错误；`amount-hints.mjs` 验证 |
| L12 | 1/6 | **付款记录金额未用红/绿语义**：到账行绿色，员工付款行仍 `text-foreground`，与 048 §4.3“金额用红/绿语义”不一致 | [`records-card.tsx:105`](../../frontend/src/components/custom/finance/orders/detail/records-card.tsx#L105) 付款发生积分改 `text-primary-text`（红语义）；typecheck/lint 通过；真实有记录数据未目测（⚠️ 见 §8） |

---

## 5. 修复提交记录（按模块）

> 提交均在 `0313b7b` 之上；未使用 `git add -A`；每个 commit 只含一个模块的代码/测试或归档文档；提交后工作树干净。

| 序 | commit | scope | 涉及文件 | 修复内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `29f9d5b` | api | `backend/app/core/{middleware,errors,idempotency}.py`、`backend/app/main.py`、`backend/tests/{test_api_review3,test_finance_idempotency_review3}.py` | M1 收付款可选幂等与 Cookie 支持、L1 CSRF/中间件顺序、L2 multipart 中文错误 | 新测试 11 例（3+8）通过；既有 miniapp/wechat 幂等与 auth 用例通过；全量 498 passed |
| 2 | `bbf7073` | finance | `backend/app/services/finance/{common,writes,export}.py`、`backend/tests/test_finance_review3.py` | H1 已取消订单排除、L3 导出 ASCII ids、L4 item_keys 保序 O(n) | 新测试 3 例通过；财务相关回归通过；全量 498 passed |
| 3 | `4b63272` | order | `backend/app/services/orders/{common,attachments,maintenance,reassignments}.py`、`commands/{approval,close,create,disbursement,dispatch,sign_confirm,business_confirm}.py`、`backend/tests/test_order_scope_review3.py` | H2 多角色 sales-only、H3 写范围+响应脱敏、L5 改派错误键 | 新测试 7 例；订单/销售/miniapp 161 passed + 附加 42 passed；全量 498 passed |
| 4 | `4a213b0` | finance | `frontend/src/app/(workspace)/finance/orders/page.tsx`、`frontend/src/components/custom/finance/**`、`frontend/src/lib/api/finance.ts` | M2 付款抽屉刷新收敛、L6 回款旧错误、L7 提醒隐藏非法、L8 零数据空态、L9 首屏全选、L10 生成类型派生、L11 负数提示、L12 付款金额语义；并接入幂等头 | `pnpm typecheck`、`pnpm test` 100、`pnpm lint` 0 error、`pnpm build` exit 0；6 条真实浏览器 mock 脚本通过 |
| 5 | 本报告所在 `docs` 提交 | docs | 本报告、`docs/evidence/test-output/20261216-review-round3-*.txt`、`docs/evidence/README.md`、`docs/To-do/{046,048,049}-*.md` | 归档结论、证据、契约与实施口径回写 | 文档 diff 核对；不涉及代码 |

- 未提交改动：无（docs 提交后工作树干净）。`tmp/` 下审查脚本、截图、日志、独立库数据均按约定不入库；`backend/openapi.json` 为 ignored 中间产物。
- 开发库未写入；测试与演示数据均为虚构，仅新增测试中的假姓名/假手机号/假证件号沿用既有测试夹具。

---

## 6. 七维度结论与校验一致性矩阵

### 6.1 七维度结论

| 维度 | 结论 | 关键依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ 通过 | 后端 `ruff check` / `ruff format --check`（223 files）；前端 `tsc` 0 错、`eslint` 0 error（8 个既有 warning）；新增测试/代码无 `any`/`@ts-ignore`；`use-orders-list.ts` 保持 500 行；OpenAPI 与双端生成类型 NO_DRIFT；手写枚举残余清理为生成类型派生 |
| 2 依赖安全与信息防护 | ✅ 高危与 CSRF 已修；⚠️ 未连真实 OSS | H2/H3 PII 越权修复；L1 CSRF 与中间件顺序；幂等响应回放；导出公式注入/控制字符/非字符清洗仍有效；无新增依赖、无硬编码密钥/真实 PII；本轮未重跑 `pip-audit`/`pnpm audit`（依赖清单无变化；上轮 0 漏洞），未连真实 OSS 桶 |
| 3 输入校验与权限控制 | ✅ 修复后通过；⚠️ 范围外既有问题见 §8 | H1 取消单 404/排除；H2 多角色 sales 范围；H3 写接口范围校验覆盖 approval/sign/disburse/cancel/complete/dispatch/reassign/attachments/maintenance，business_confirm 保留规则但响应脱敏；H3 越界/非法枚举/422 契约回归通过；所有 13 个 `/finance/*` 仍仅 `finance.order.view` |
| 4 数据库交互与性能 | ✅ 功能/完整性已修；⚠️ 全量内存计算风险保留 | H1 取消单过滤同源；M1 幂等唯一索引（0023 `uq_idempotency_records_key`）与行锁/并发验证；L4 O(n) 去重；无 N+1、无新增迁移（本轮不改 schema）；全量内存加载、>5000 全选上限、真实多连接压测/OSS 未覆盖 |
| 5 异常处理与日志 | ✅ 修复后通过 | L2 multipart 统一中文 400；M2/L6/M5/L7 前端刷新与错误态收敛；CSRF/幂等错误契约；日志未打印 PII；越界/非法参数无 5xx；⚠️ 范围外角色/用户越界 500 见 §8 |
| 6 契约一致性与可维护性 | ✅ 修复后通过 | OpenAPI 重新生成后双端生成类型零漂移；幂等头/取消单口径/改派字段键/写响应脱敏回写 049/046/048；错误码/状态码与 049 §10.2/§10.6 一致；L10 手写枚举收敛；文档索引更新 |
| 7 前后端校验一致性 | ✅ 本轮涉及字段一致；⚠️ 历史 Base 无财务字段清单 | 金额（纯数字/规范千分位、负数提示、最多 2 位小数）、备注（trim ≤200/NUL）、日期（≤上海业务日）、提醒天数（1–180）、导出 ids（ASCII 1–10 位）、item_keys（保序去重、未结项）、分页/搜索 maxLength=64 均两端同值；422 的 `fieldErrors` 键经浏览器 mock 落到控件；无财务字段清单条目的以 049 为口径（沿用前轮标注） |

### 6.2 本轮变更/复核字段一致性矩阵

| 字段 / 规则 | 口径来源 | 前端 | Pydantic / 路由 | Service / DB | 结论 |
|---|---|---|---|---|---|
| `Idempotency-Key`（收付款可选头） | 049 §5.5/5.6 + §10.6（本轮新增） | 同一表单内容签名复用 UUID；字段变化重建；40934 忽略不刷新；`submitMultipart` 带 header | 非 Pydantic 字段；幂等中间件校验非空、≤128、仅财务 `.../receipts\|payments`（Cookie 优先/Bearer 回退） | 作用域 token+method+path+key；成功回放；失败清理；并发 409 `40934` | 一致；无请求头时保持原行为 |
| 付款 `amount` | 049 §5.6：必填 >0、≤2 位小数、≤未付 | `sanitizeAmountInput` + `checkAmount`：纯数字/规范千分位；`-100` → 需大于 0，`+100`/`100.999` → 格式错误；提交两位字符串 | `Form(str)`；`_AMOUNT_RE` 与 `_parse_amount` | q2、≤未付、行锁、Numeric(14,2)、幂等 | 一致（L11 修正提示口径） |
| 回款 `item_keys` | 049 §5.5：至少 1 个、当前未结项、整项结清 | 仅未结项可选；已结清项自动剔除；`selectedKeys` 过滤 | `Form list[str]\|None` | `_clean_item_keys` 保序去重 O(n)；未知→422、已结清→40943；幂等键 | 一致（L4 优化） |
| 回款/付款 `remark` | 049 §5.5/5.6：选填、trim 后 ≤200 | `maxLength=200`、发送前 trim；字段错误映射 | `Form()`（无原始长度预拒） | trim、>200/NUL→422 `fieldErrors.remark` | 一致（本轮未改） |
| 到账/付款日期 | 049 §5.5/5.6：必填、≤今天（Asia/Shanghai） | 默认 `detail.today`、`max`、行内校验；server fieldErrors 映射 | `Form(date)` | `_check_not_future(today_shanghai())`；422 字段错误 | 一致（本轮未改） |
| 提醒天数 / 机构 | 049 §5.11：全局必填 int 1–180；branches ≤200、存在、不重复、days 1–180 | 输入仅数字≤3 位；1–180；非法机构 option/提示/aria；保存禁用 | 整数/分支 pre-validator | `_clean_days`、重复/存在校验 422 `branches`、advisory lock、audit | 一致（L7 修正隐藏错误） |
| 导出 `ids` | 049 §5.7：逗号分隔正整数、去重、不存在 422 | 选择行 id 拼接；空勾选禁用 | `Query(str)` | `_POSITIVE_INT_RE=[1-9][0-9]*` 且 ≤10 位；不存在→422 `42254` | 一致（L3 收紧 ASCII） |
| 列表 `q` / `page` / `bank_id` | 049 §5.1：q max 64、trim；page≥1；size 1–100；bank≥1 | `maxLength=64`；`q` trim；page_size 8/100；bank 来自选项 | `Query(max_length=64/ge=1/le=100)` | Python 过滤/内存分页；越界 bank 空结果 | 一致（本轮未改；前后端同值） |
| 订单写数据范围 / 响应脱敏 | 046 + Base D5/C2 + 038 032：admin/finance 全量；跟单未分配+本人；销售本人脱敏 | 写入口按权限/归属展示 | 写服务 `ensure_order_writable`；响应 `sales_view_for_response` | 403 先于写入/审计；business_confirm 例外保留但响应脱敏 | 一致（H2/H3 修复后） |

---

## 7. 验证证据索引

| 范围 | 命令 / 场景 | 结果 | 证据 |
|---|---|---|---|
| 后端全量（隔离库 `jiankesh_lead_r4`，`TEST_DATABASE_URL=DATABASE_URL=…`） | `.venv/bin/pytest -q -p no:cacheprovider` | **498 passed, 1 skipped, 1 warning**（386.18s；skip 为既有 OSS 条件用例） | `test-output/20261216-review-round3-backend.txt` |
| 后端 lint/format | `.venv/bin/ruff check .` / `.venv/bin/ruff format --check .` | All checks passed / 223 files already formatted | 同上 |
| 新增后端回归 | `pytest -q tests/test_api_review3.py tests/test_finance_review3.py tests/test_finance_idempotency_review3.py tests/test_order_scope_review3.py` | **21 passed**（3+3+8+7） | `tmp/` 运行日志 + 全量 |
| 前端类型/单测/lint | `pnpm typecheck && pnpm test && pnpm lint` | tsc 0 错；**100 passed / 0 failed**；eslint 0 error / 8 既有 warning | `test-output/20261216-review-round3-frontend.txt` |
| 前端构建 | `NEXT_TELEMETRY_DISABLED=1 pnpm build` | exit 0；38/38 静态页，含全部 finance 路由 | 同上（日志 `tmp/lead-r3-frontend-build.log`） |
| 小程序类型 | `cd miniapp && pnpm typecheck` | exit 0 | `test-output/20261216-review-round3-miniapp.txt` |
| API 类型无漂移 | 导出 OpenAPI → `pnpm gen:api`（frontend/miniapp） | `git status` 生成物为空；两文件 sha256 一致 `7f059754…` | `test-output/20261216-review-round3-gen-api.txt` |
| 真实浏览器 mock 回归（Next 3000 + Playwright） | `detail-payment-409`、`detail-receipt-409`、`detail-422`、`amount-hints`、`reminders-ui`、`list-empty`、`init-selectall-perm`、`verify-idempotency` | 全部脚本 exit 0；关键 checks 全 true；无 pageerror/console error（仅预期 409/422 网络日志） | `test-output/20261216-review-round3-browser.txt`、`tmp/lead-r3-*.log` |
| 独立真实接口/并发/全链路探针 | 隔离库 `jiankesh_audit_be_*`/`audit_order_*`/`audit_bere_*`：真实取消全链路、重复/并发付款/回款、越界矩阵、迁移 0026 upgrade/downgrade、30,000 组随机金额对拍、多角色/范围写探针 | 真实取消单修复后列表为空、详情/写 404；重复付款仅 1 条；0 个 5xx；随机对拍 0 mismatch；迁移幂等；多角色/范围探针与新增 pytest 对应 | `tmp/audit-*/`（gitignored，未随文档入库） |
| 开发库只读核对 | 仅 SELECT/只读事务检查 37 张财务单不变量；未写开发库/3000/8000 | 不变量成立；0 张 cancelled 财务单；1 张 R1 中间态（见 §8） | 审计日志 `tmp/audit-*/` |

### 7.1 测试诚信与数据合规

- 既有测试未删除/跳过/放宽断言；本轮既有测试文件零修改；新增 21 条后端回归（`test_api_review3.py` 3、`test_finance_review3.py` 3、`test_finance_idempotency_review3.py` 8、`test_order_scope_review3.py` 7）。既有 1 个 skip 为真实 OSS 条件用例。
- 新增测试/探针全部虚构数据（假客户、假手机号/证件号、假银行/机构/订单）；未写真实客户 PII；未提交 `.env`、密钥、截图、日志、xlsx 或临时脚本。
- 独立库：`jiankesh_audit_*`、`jiankesh_lead_r3/r4` 及测试期间创建的空库仅用于测试；未触碰开发库；3000/8000 服务仅只读/mock 访问。
- 迁移：本轮无 schema/迁移变更；0026 财务迁移的幂等/升降级与 0023 幂等唯一索引已由独立库复核；幂等新能力复用现有 `idempotency_records`，不新增表/列。

---

## 8. 未修复 / 未覆盖 / 观察项（不阻塞本轮提交）

1. **⚠️ 范围外既有问题（非最近 5 小时提交引入，本轮未改，建议另立单）**：
   - 订单请求 `model_validator` 在 `approval` 缺必填、`approval_amount=0`、`create` 贷款>合同价、`sign-confirm` `supervision=暂不确定`/无支出却有成本、`dispatch` 纯监管缺机构等 8 种场景返回 `loc=["body"]`、无 `fieldErrors`（[`requests.py`](../../backend/app/schemas/order/requests.py) 5 个校验器）；前端已备字段映射但收不到键。属既有错误契约缺口，改动面跨订单表单校验，本轮仅登记。
   - 角色/用户域 `_role_or_404`/`_user_or_404`/`copy_from_role_id`/角色成员 `user_id` 未做 int4 上界守卫，`GET/PUT/DELETE /roles/{10^20}`、`/users/{10^20}` 等触发 `NumericValueOutOfRange` 500（[`roles/common.py`](../../backend/app/services/roles/common.py)、[`users/common.py`](../../backend/app/services/users/common.py)）；非财务/订单模块，本轮未扩大修复范围。
2. **⚠️ 零金额已放款订单文案**：`out <= 0` 在 049 §4.4 口径下统一为 `settled`，因此 0/0 旧单会同时显示“已结清/已从提醒队列移出”与“本单无对银行应收/无应付构成”；属于既有状态口径与文案表达，未改后端状态/契约，前端仅保留原逻辑；如需区分“无应收”与“已结清”，需产品确认后再加零金额专用状态。
3. **⚠️ 详情“当前规则”缺实际天数**：048 §4.3 副本要求展示本单 60/90 天与机构天数；详情响应仅在 timeline note 中带文本（已结清节点不带），无稳妥结构化字段。本轮未改接口字段，建议后续在详情响应增加 `payable_days`/`branch_days` 后统一展示。
4. **⚠️ ≤640px 表格形态规范冲突**：DESIGN.md“≤640 必须转卡片”与 048“≤960 横向滚动、≤640 单列”冲突；实现遵循 048，390/640 实测无页面级横溢、卡内横滚可用，未在本轮改造。
5. **⚠️ R1 改派重签中间态**：`stage=sign`、`policy_snapshot=None` 的财务单（改派通过、尚未重签）仍按旧政策应付 + 预估应收 0 展示；前两轮已登记、本轮未改（与 H1 已取消单不同，它仍可重签）。重签提交后按新单重算。
6. **⚠️ 性能/覆盖限制**：`load_all_computed` 全量内存计算/过滤/分页、layout 每次导航取 summary 的既有风险仍在（当前 37 单无影响）；>5000 单全选 50 页上限；真实 OSS 桶、微信真机、多连接长压测未覆盖；本轮未重跑依赖漏洞扫描（无依赖变化，上轮 `pip-audit`/`pnpm audit` 0 已知漏洞）。
7. **⚠️ 其他低优先观察**：`FinanceMeter` progressbar 缺可访问名称；两处 tablist 无方向键 roving tabindex；付款记录红色为代码改动、开发库当前无真实收付款记录未目测；`_parse_ids` 之外未发现新的金额/日期/枚举漂移；历史 `order.sales_allocation.view` 幽灵键如曾落库仍会被读取时过滤但不自动清理（仅观察）。
