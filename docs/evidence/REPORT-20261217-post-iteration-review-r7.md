# 2026-12-17 最近 2 小时提交迭代后审查报告（r7）

- **审查范围**：`main` 上 2026-12-17 16:00–18:00（Asia/Shanghai，启动时点 18:00:14）的 **11 个提交**，区间 `c956caa^..38aa1ad`，审查基线 HEAD `38aa1ad`；`git diff --shortstat c956caa^..38aa1ad`：**39 文件、+879 / −178**（含生成类型、测试、文档）。工作树审查前干净。
- **提交分组**：
  - 微信（3）：`c956caa` docs、`fcb0ad1` 扫码被动回复 + 40165 降级、`726fa86` docs；
  - 订单待办/缺资料与小程序消费（3）：`09a01ca` 后端统计口径、`e03a51d` 报单首页/订单列表、`ec9278a` docs；
  - 订单排序（3）：`5efbd91` 后端排序、`ff5d38c` 跟单首页取数、`b34dbb0` docs；
  - 小程序按钮（2）：`b924a0c` 全局按钮重置、`38aa1ad` docs。
- **关联背景**：`88cc5c6`（15:56:34，窗口前 4 分钟）引入扫码绑定主路径，作为 `fcb0ad1` 的上下文读取；窗口外问题按“关联存量”标注，不改变本次审查范围。
- **审查依据**：`AGENTS.md`、`docs/Base/项目基础信息.md`、`docs/To-do/{032,035,042,051}`、字段清单相关文件、CI `ci.yml`；上一轮报告仅作线索，结论均以当前代码与可复现探针为准。
- **方式**：Lead + 3 路独立只读审查（微信链路、待办统计/小程序、排序/按钮），Lead 全量复核并实施最小修复、隔离库回归与编译后小程序页面桩验证。所有临时脚本/日志在 `tmp/review-r7/`（不入库），隔离库 `jiankesh_review_r7_lead` / `jiankesh_review_r7_final`，未写开发库、未重启 3000/8000。

---

## 1. 总体结论

- 审查确认 **1 项高危缺陷**（缺资料判定 SQL 跨订单误用附件，数据口径/待办丢失），**7 项中危/中低危缺陷**（首页阶段计数与列表不一致、阶段筛选死入口/无法清除待办筛选、首页请求竞态、销售账本 >1000 单截断、扫码绑定缺审计、异常分类误导、微信验签非 ASCII 500）与 **1 项低危样式缺陷**（业务确认驳回按钮选择器失配）；文档漂移一并修正。
- 高危与全部中低危代码问题均已最小化修复并回归；**修复后无未解决高危项**。残留/条件性风险见 §7。
- 修复后基线：后端 **590 passed, 1 skipped, 1 warning**；`ruff check .` / `ruff format --check .` 通过；前端 `tsc --noEmit` 0 错、`pnpm lint` 0 error（8 条既有 warning）、`pnpm test` 104 passed、`pnpm build` 通过；小程序 `pnpm typecheck` 0 错、`pnpm test` 2 passed；OpenAPI 重导出后 PC/小程序生成类型 **NO_DRIFT**。
- 修复按模块拆为 5 个代码提交（`order` / `wechat` / `miniapp`×3）+ 1 个 `docs` 提交，记录见 §6。

---

## 2. 高危缺陷（已修复）

### H1｜订单：缺资料/待办 SQL 的内层 EXISTS 未关联本单，跨订单误用附件（维度 4/5/6/7，C3 口径）

- **位置**：[`backend/app/services/orders/filters.py:46-62`](../../backend/app/services/orders/filters.py#L46-L62)（`_maintenance_group_done`，由 `09a01ca` 引入）；影响 [`filters.py:65-81`](../../backend/app/services/orders/filters.py#L65-L81)（`missing_materials_condition` / `todo_condition`）、[`stats.py:119-128,207-215`](../../backend/app/services/orders/stats.py#L119-L128)。
- **问题描述**：内层 `exists(select(OrderAttachment.id).where(OrderAttachment.order_id == MortgageOrder.id, ...))` 位于 `exists(select(OrderTransferMaintenance.id)...)` 之内，SQLAlchemy 未将 `MortgageOrder` 关联到外层，而是把它加入内层 FROM。实际编译 SQL 为：
  `EXISTS (SELECT order_attachments.id FROM order_attachments, mortgage_orders WHERE order_attachments.order_id = mortgage_orders.id AND ...)`，语义变成“**全表任意订单**有该组放款材料”，而不是“本单有该组材料”。
- **触发场景（隔离库实测）**：订单 A 已放款且 `_complete_transfer_maintenance` 三组材料齐全；订单 B 已放款、`OrderTransferMaintenance` 三组日期已保存但**无任何附件**（详情快照 `maintained_count=0`、三组均 `partial`）。修复前 `GET /orders/stats?scope=sales` 返回 `missing_materials=0, todo_count=0`，`GET /orders?scope=sales&materials_missing=true` 与 `todo=true` 均为 `total=0`，B 从待办消失；根因是 A 的附件被当成 B 的附件。
- **影响范围**：缺资料计数（`missing_materials`）、销售待办去重数（`todo_count`）、`materials_missing=1`/`todo=1` 列表与 PC 订单看板/小程序首页计数全部受害；只要库中出现过三组放款附件，所有“仅存日期未传材料/缺附件”的订单会被永久误判为已维护，详情快照与统计不一致（C3）。原 4 个 todo 测试仅用单订单/同订单数据，未覆盖跨订单。
- **修复**：内层 EXISTS 改为 `OrderAttachment.order_id == OrderTransferMaintenance.order_id`，并显式 `.correlate(OrderTransferMaintenance)`；编译 SQL 现为 `FROM order_attachments WHERE order_attachments.order_id = order_transfer_maintenance.order_id ...`，逐单关联。
- **回归**：`backend/tests/test_miniapp_order_contracts.py::test_missing_materials_only_counts_attachments_of_same_order`（A 完成、B 仅日期，断言 B 仍 `missing_materials=1/todo_count=1`、两类列表仅返回 B、阶段子计数 `total=2/todo_count=1/missing_materials=1`）；修复前该测试断言失败 `assert 0 == 1`，修复后通过。证据：`tmp/review-r7/repro-correlation-before.log`、最终全量回归。

---

## 3. 中危 / 中低危问题（均已修复）

### M1｜小程序：首页阶段筛选下 chip 计数与列表 `total` 不一致（维度 3/6/7，C3 口径）

- **位置**：[`miniapp/miniprogram/pages/index/index.ts:96-122`](../../miniapp/miniprogram/pages/index/index.ts#L96-L122)（`09a01ca`/`e03a51d` 链路；`e03a51d` 前已有统计不带阶段的问题，提交后仍未收口）、[`index.wxml:86-88,115`](../../miniapp/miniprogram/pages/index/index.wxml#L86-L88)。
- **触发场景**：销售有 1 单审批通过待确认 + 1 单放款缺资料；在首页点阶段「放款」→ 列表请求带 `phase=disbursed`，但 stats 一直只带 `scope=sales` → 屏上显示「全部待办 2 / 待确认 1 / 缺资料 1」，尾注却「共 1 单」；若该阶段无待确认，点「待确认 1」会进入空列表。服务端 `?scope=sales&phase=disbursed` 本可返回一致子计数（`todo_count=1`）。
- **修复**：`loadData` 增加 `scopedStats`：阶段非「全部」时请求 `/orders/stats?scope=sales&phase=...`；Hero「今天要办的」与 KPI 继续用全局 `stats` 并拆出 `heroPendingCount/heroMissingCount/heroTodoTotal`；chips 用 `chipStats` 的 `total/todo_count/pending_confirm/missing_materials`。阶段子统计只传 `phase`，不传 `todo/materials_missing`（避免把 KPI 过滤）。`index.wxml` Hero 改用 `hero*`，chips 用阶段子计数。
- **回归**：编译真实 TS 后桩验证（`tmp/review-r7/home-chip-consistency.cjs`）：初态 `todo=2/共 2`；阶段「放款」后 `全部订单 2/共 2`、`待确认 0`、`缺资料 1`；chip「缺资料」`1/共 1`、chip「待确认」`0/共 0`；Hero 恒为全局 `2/1/1`。后端回归断言阶段 stats 子计数与列表一致。

### M2｜小程序：默认「全部待办」=`todo=1` 与阶段 AND，报单/派单/已完结恒空且无清除入口（维度 3/6，`e03a51d` 引入）

- **位置**：[`miniapp/miniprogram/pages/index/index.ts:139-149`](../../miniapp/miniprogram/pages/index/index.ts#L139-L149)、[`pages/orders/index.ts:143-176`](../../miniapp/miniprogram/pages/orders/index.ts#L143-L176)、[`pages/orders/index.wxml:35-39`](../../miniapp/miniprogram/pages/orders/index.wxml#L35-L39)。
- **触发场景**：存在 1 单 `dispatch` 订单；首页默认 chip「全部待办」发 `phase=dispatch&todo=1` → `total=0`（修改前同一操作 `phase=dispatch` → 1）；`sign`/`done` 同理。从 Hero 进入 `?todo=1` 的订单列表后切换阶段仍保留 `todoOnly`，且 `onFilterTap` 只清 `materialsOnly`，无路清除 `todo/needs_confirm/materials`，空态提示“换个阶段或筛选看看”不可达。
- **修复**：
  1. 首页 `buildQuery`：阶段=「全部」时首 chip 为「全部待办」并带 `todo=1`；选定阶段后该 chip 变为「全部订单」，只带 `phase`（不附 `todo=1`），列表恢复该阶段全部订单。WXML 文案随 `activeStage` 切换，计数与列表使用同一阶段 stats（见 M1）。
  2. 订单列表待办提示条增加「清除待办筛选」（`onClearQuickFilter`，清除 `todoOnly/needsConfirm/materialsOnly` 后重新加载，保留当前阶段/关键词），样式 `filter-tip` 改为 flex、清除项最小高 88rpx。
- **回归**：`home-chip-consistency.cjs` 验证存在 `dispatch` 单时点「报单」返回 `[301]`、`全部订单 1/listTotal=1`；`orders-clear-filter.cjs` 验证 `?todo=1` 进入后清除筛选发出 `/orders?page=1&page_size=20&scope=sales`，三项标记归零。

### M3｜小程序：报单首页 `loadData` 无请求序号，旧响应覆盖新筛选（维度 4/5，既有问题，位于 `e03a51d` 修改链路）

- **位置**：[`miniapp/miniprogram/pages/index/index.ts:36-37,81-132`](../../miniapp/miniprogram/pages/index/index.ts#L81-L132)。
- **触发场景**：首屏 `todo` 请求在途时快速切到「待确认」；新响应先回 `[102,103]`，旧响应后回 `[100,101]`，页面筛选/计数被旧结果覆盖（上一轮报告曾记录该页同型竞态未修，本次 `e03a51d` 又修改了该页取数）。
- **修复**：模块级 `loadSeq`；`loadData` 开头 `const seq = ++loadSeq`，在 `ensureSession` 后与 `Promise.all` 后、以及 catch 中检查 `seq !== loadSeq` 直接丢弃。
- **回归**：`home-race.cjs` 两轮延迟响应模拟（新响应→旧响应）输出 `staleOverwrite=false`，`orders=[102,103]`、`todoTotal=2`、`pendingCount=2`、`listTotal=2` 保持不变。

### M4｜小程序：销售「我的账本」固定 10 页上限被新默认排序放大，>1000 单漏掉已完结订单（维度 4/6，`5efbd91` 下游副作用）

- **位置**：[`miniapp/miniprogram/pages/profile/sales-ledger.ts:91-115`](../../miniapp/miniprogram/pages/profile/sales-ledger.ts#L91-L115)；关联 [`backend/app/services/orders/queries.py:134-146`](../../backend/app/services/orders/queries.py#L134-L146)、[`docs/To-do/051-订单名册排序规则.md:38`](051-订单名册排序规则.md)。
- **触发场景**：单个销售本人+协作订单 >1000；`loadSalesLedger` 原固定 `page<=10`、每页 100 条，依赖旧「最近更新倒序」让已签单在前；新排序 `dispatch→sign→approval→disbursed→done→cancelled` 把已完结（done）压到末尾，前 1000 条可能全是未签单/未完结，最近签单卡与积分汇总被截断（051 明确“我的账本不随 051 改”，实际取数依赖接口默认排序）。
- **修复**：去固定页数上限，循环按 `response.total` 与 `items.length < 100` 退出，拉全后再按 `sign_date` 倒序生成卡片/汇总；不再让通用列表排序决定账本取数边界。
- **回归**：`sales-ledger-cap.cjs` 构造 1200 单（已签单全部放第 12 页）→ 请求 12 页、`cards=100`、`summary.count=100`；旧 10 页实现会得到 0 张卡。⚠️ 未在真实 >1000 单库压测，见 §7。

### M5｜微信：扫码主路径绑定/换绑不写 `wechat.oa.bind` 审计（维度 2/6，`88cc5c6` 存量、`fcb0ad1` 成功路径未补）

- **位置**：[`backend/app/services/wechat/event.py:187-204`](../../backend/app/services/wechat/event.py#L187-L204)（原只有 logger）、[`backend/app/services/wechat/binding.py:39-61`](../../backend/app/services/wechat/binding.py#L39-L61)；对照 `binding.py` 原 `bind_by_auth_code` 与 `docs/To-do/042` §5.2“绑定成功写审计 `wechat.oa.bind`（sensitive=True），摘要只落脱敏 openid”。
- **触发场景**：已关注/新关注用户扫码绑定、换绑 openid；审计表无记录，无法追查微信绑定变更；仅 H5 网页授权兜底路径有审计。
- **修复**：抽出 `record_bind_audit(db, user_id, binding, request)` 共用（actor=绑定员工、`action_code="wechat.oa.bind"`、`object_type="user"`、`object_id=user_id`、摘要与 `after_json` 仅 `mask_openid`）；`_handle` 绑定成功后、`db.commit()` 前调用，`handle_event`/路由透传 `Request` 以记 IP/request_id；`bind_by_auth_code` 改为调用同一 helper，行为不变。
- **回归**：`test_scan_event_writes_masked_bind_audit` 断言审计存在、`sensitive=True`、`result=success`、`actor_id=1`、`detail_summary="绑定服务号微信 o_scan***udit"` 且 `after_json` 不含原始 openid；全量 `test_wechat_notifications.py` 通过。

### M6｜微信：宽泛 `except Exception` 把内部故障误报为“二维码过期/已绑他人”（维度 5）

- **位置**：[`backend/app/services/wechat/event.py:189-203`](../../backend/app/services/wechat/event.py#L189-L203)。
- **触发场景**：`verify_ticket` 抛 `RuntimeError`（配置/内部异常）→ 用户看到“二维码已过期…”；`bind_openid` 因数据库/连接故障抛非业务异常 → 用户被引导“已绑定其他员工，请联系管理员”；实际是服务故障，误导且日志以“冲突”记录。探针已复现（monkeypatch 抛 RuntimeError）。
- **修复**：`verify_ticket` 仅捕 `TicketError` → 过期提示；`bind_openid` 仅捕 `AppError`（业务冲突 40901）与 `IntegrityError`（并发唯一键冲突）→ 冲突提示并 rollback；其余异常交外层统一 rollback + `logger.warning`、返回 `None`（不误报业务文案；仍返回 `success` 以避免微信重复事件，残留见 §7）。
- **回归**：`test_bind_internal_error_is_not_reported_as_conflict` 验证两类内部异常均回 `success`，不出现冲突/过期文案；绑定表无残留。

### M7｜微信：非 ASCII `signature`/`ticket`/`state` 触发 `hmac.compare_digest` TypeError → 未登录 500（维度 3/5，关联存量）

- **位置**：[`backend/app/services/wechat/event.py:64-66`](../../backend/app/services/wechat/event.py#L64-L66)（`verify_signature`，`88cc5c6` 存量）、[`backend/app/services/wechat/ticket.py:53-54`](../../backend/app/services/wechat/ticket.py#L53-L54)（`_verify`，更早存量）、路由 `/event`、`/authorize`、`/callback`。
- **触发场景**：未认证请求 `GET/POST /api/v1/wechat/oa/event?signature=中文…`、`GET /authorize?ticket=ticket.1.…中文`、`GET /callback?state=state.1.…中文`。Python `hmac.compare_digest(str, str)` 对非 ASCII 抛 `TypeError`；路由只捕 `PushError`/`TicketError` → 500、5xx 指标与日志噪声（无数据泄露）。已用探针复现。
- **修复**：两处比较统一转为 bytes（digest ASCII / `parts[3]` UTF-8），非 ASCII 自然判为签名不匹配；`/event` 返回 403，`/authorize`、`/callback` 返回 302 `result=expired`。
- **回归**：`test_non_ascii_signature_and_ticket_are_rejected_without_500` 覆盖 4 个入口；修复前会抛 TypeError，修复后 403/302。

---

## 4. 低危问题（已修复）

### L1｜小程序：业务确认「驳回」按钮类名失配，184rpx 窄钮样式从未生效（维度 1/6，既有，`b924a0c` 审计遗漏）

- **位置**：[`miniapp/miniprogram/pages/order/business-confirm/index.wxml:216`](../../miniapp/miniprogram/pages/order/business-confirm/index.wxml#L216) 原 `class="btn btn-ghost btn-reject"`；[`index.wxss:254-259`](../../miniapp/miniprogram/pages/order/business-confirm/index.wxss#L254-L259) 选择器 `.bar .bar-reject`。自 `023a185` 起失配；`b924a0c` 全局 `button{width:auto!important}` 后该按钮按 `.bar .btn` 与主按钮均分，原 184rpx 窄钮 / `flex:0 0 auto` 意图未兑现。
- **修复**：WXML 类名统一为 `bar-reject`，`.bar .bar-reject` 的 `width:184rpx` 补 `!important`；校验了其他 66 个按钮无同类漏改（`.ctx-no` 在 dispatch 页为 `<text>`，非 button）。
- **验证**：WXML/WXSS 静态选择器核对；miniapp `pnpm typecheck` 通过。⚠️ 未再取 DevTools 截图（见 §7）。

### L2｜文档漂移（维度 6，已同步）

- `docs/To-do/042-…md`：§4.4 补 40165 降级行；§5.2 `POST /event` 原“回 success”改为“无被动回复回 success / 绑定/过期/冲突回 XML 被动文本（安全模式加密）”；§5.3 移除已删除的 `pages/webview/index` 描述；§6 S1 改扫码主流程、测试数 17→31；新增 §8.7 本轮修复与残留；§9 变更记录。
- `docs/To-do/032-…md`：D25、§5.1 chips 定义、§5.2 待办筛选、§5.17 参数与清除入口、§11 决策/§12 变更记录同步本次首页修复（Hero 全局 / chips 阶段子计数 / 阶段下「全部订单」/清除待办筛选/竞态）。
- `docs/To-do/051-…md`：补充 r7 销售账本去固定页数截断的修复记录；`docs/To-do/035-…md`：修正 `.btn-small` 计数表述与“尺寸未改”措辞，新增 §9.5 记录 `bar-reject` 修复。
- `docs/evidence/README.md`：登记本报告。

---

## 5. 校验一致性矩阵（本次变更/新增字段与查询参数）

本次 11 个提交**未新增或修改表单填写字段**；新增的是列表/统计查询参数 `todo`、`materials_missing`、统计响应字段 `todo_count`，以及小程序阶段子计数调用。无字段清单口径新增，以下按“查询/派生口径”核对：

| 字段 / 规则 | 口径来源 | 小程序 | 路由 / Pydantic | Service / DB | 结论 |
|---|---|---|---|---|---|
| `todo` 查询（待确认 ∪ 缺资料，去重） | 032 D25、D24 | 首页阶段=全部「全部待办」、Hero 跳转列表均传 `todo=1` | `list_orders`/`order_stats` `todo: bool=False`；`OrderFilter.todo: bool=False`；非法 `todo=bogus` → 422 `code≠0`、`message`、`fieldErrors.todo` | `todo_condition` = `needs_confirm_condition OR missing_materials_condition`，行级 OR 不重复计数 | **一致**（修复 H1 后；回归断言 `todo=1` 与非法值 422） |
| `materials_missing` 查询 | 032 D25、026/051 GROUP_SPECS | 报单首页缺资料 chip、快捷入口 `materials=1` → 列表映射 `materials_missing=1`；Hero 缺资料数取 stats | 路由 `bool=False`；`OrderFilter.materials_missing: bool=False`；不合法的 bool 走 422 | `missing_materials_condition` = `stage=disbursed` 且 `GROUP_SPECS` 任一未完成（同单日期 + 放款阶段附件） | **一致**（修复 H1 后；`1` 值实测 + 列表/统计同源） |
| `todo_count` 统计 | 032 D25 / 新增 | `OrderStatsResponse.todo_count` 用于 Hero「今天要办的」与阶段=全部「全部待办」；缺失不再回退 `pending+missing` | `OrderStatsResponse.todo_count: int=0`；OpenAPI 生成类型更新 | `order_stats` 以同一 `conditions + todo_condition` count，`conditions` 含 scope/筛选 | **一致**（生成类型无漂移；`todo=1` 列表 total == todo_count 见回归） |
| 阶段子计数（`total/todo_count/pending_confirm/missing_materials`） | 032 §5.1/§5.2（r7 回写） | 阶段非「全部」时 chips 额外请求 `/orders/stats?scope=sales&phase=...`；Hero 仍全局 stats | `/orders/stats` 已支持 `phase`、`scope`（`OrderFilter` 同源） | `order_stats` 中 `conditions` 含 `phase`，`todo_count/pending_confirm/missing_materials/total` 同步按阶段过滤；`scope_filters` 不传 `todo/materials`，KPI/`phase_counts` 仍全局 | **一致**（`home-chip-consistency.cjs` 6 步验证；后端回归断言阶段 stats：`total=2/todo_count=1/missing_materials=1/pending_confirm=0`） |
| `needs_confirm`（待我确认） | 032/033/046 | `needs_confirm=1` 仅待确认/已驳回且当前用户为报单人；阶段下仍与 `phase` AND | 路由 `bool`；`OrderFilter.needs_confirm` | `needs_confirm_condition(current, sales_view)`；第二销售人不计入 | **一致**（原口径未改；M1 修复后计数与列表同阶段同源） |
| 列表/统计 `scope`/权限 | 032 D5/AC-18 + 046 | 报单页/首页固定 `scope=sales`；列表 `mode` 决定 `sales|ops` | `Literal["all","sales","ops"]`；路由守卫 | `sales_view = scope=="sales" or (scope is None and is_sales_only)`；ops 需 `can_access_ops_scope`；第二销售只读 | **一致**（本次未放宽；原测试通过） |
| `page/page_size` 与 `keyword` | 032 §5.17、018 | 列表 `page_size=20`、首页 `100`；关键词内联 maxLength 64、深链 trim/slice | `page≥1`、`page_size 1..100`；keyword `max_length=64` | 服务端过滤/分页；`materials_missing` 后服务端分页，前端不再客户端过滤 | **一致**（订单列表 `finished` 按服务端返回；遗留关键词校验沿用旧矩阵） |

- **错误契约冒烟**：新增 `get /orders?scope=sales&todo=bogus` 断言 422、`code≠0`、中文 `message`、`fieldErrors` 含 `todo`（实际键名与查询字段一致）；`todo=1`/`materials_missing=1` 被 FastAPI bool 正常接受（与小程序实际参数完全一致）。
- **字段清单**：本次不涉及新建/修改字段，不适用字段清单变更；`todo`/`materials_missing` 为系统查询参数，已在 032 需求文档记录口径。
- **生成类型**：修改路由后重新导出 OpenAPI 并运行 `frontend`/`miniapp` `gen:api`，`frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts` 均无 diff（sha256 前 16 位 `96a2dffda1eaca7b`）。

---

## 6. 七维度结论

| 维度 | 结论 | 关键依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ 通过 | `ruff check .` / `ruff format --check .`（251 files）；前端 tsc 0 错/lint 0 error/104 passed/build；小程序 tsc 0 错/2 passed；新增无 `any`；OpenAPI 生成类型 NO_DRIFT |
| 2 依赖安全与信息防护 | ✅ 高危/中危已修；⚠️ 条件项见 §7 | H1 数据口径；扫码主路径补脱敏审计（M5）；非 ASCII 验签 500 修复（M7）；无新增依赖/硬编码密钥/真实 PII；`client_msg_id` 复用待真机确认 |
| 3 输入校验与权限控制 | ✅ 关键项已修；⚠️ 条件项见 §7 | `todo`/`materials_missing` bool 解析与 422；scope/权限未放宽；非 ASCII 输入不再 500；`todo`/`materials_missing` 范围未越权；第二销售只读仍由后端 `ensure_order_writable` 拦截 |
| 4 数据库交互与性能 | ✅ 正确性问题已修；⚠️ 大数据边界见 §7 | H1 跨订单关联修复且 `.correlate` 明确；无 N+1；排序使用既有 `(stage, appointment_date)` 索引候选 + 稳定 id；销售账本翻页上限去除 |
| 5 异常处理与日志 | ✅ 修复后通过；⚠️ 外层 success 折中见 §7 | M6 异常分类；M7 非 ASCII 不再 500；抢答 `loadSeq` 丢弃过期响应；日志无原始 openid/客户 PII；422 统一中文+fieldErrors |
| 6 契约一致性与可维护性 | ✅ 主体通过；文档已同步 | `todo_count`/查询参数生成类型无漂移；042/032/051/035 回写；无新增迁移；40165/被动回复/审计文档与实现对齐；`§8.7` 残留明示 |
| 7 前后端校验一致性 | ✅ 通过（本次无表单字段变更；见 §5 矩阵） | 查询参数两端同值（`todo=1`、`materials_missing=1`、`phase`）；错误键 `todo` 实测；Hero/chips 计数同源；`keyword/page/page_size` 沿用既有校验 |

---

## 7. 未修复 / 条件性风险 / 未覆盖（如实声明）

1. **⚠️ 微信 JSON 数据格式下被动回复仍为 XML（条件触发，未改）**：`parse_message` 支持 JSON 入站，但 `build_text_reply`/`build_encrypted_reply` 固定输出 XML；若公众号后台「消息推送」数据格式配置为 JSON，绑定会成功落库但提示文本微信无法解析（XML 模式不受影响）。042 §8.7 已注明须保持 XML；未实现 JSON 回复是因缺少该模式回包字段/加密封装的本地可验证依据，不猜协议。
2. **⚠️ 40165 降级重发复用同一 `client_msg_id`**：微信文档仅说明同一 openid + client_msg_id 10 分钟防重，未说明 40165 校验失败是否占用防重；若占用，降级包可能被判重（状态记 sent 但未送达）。需真机同 openid 探测；本轮未改。
3. **⚠️ 历史 `failed/40165` 记录不自动补发**：`fcb0ad1` 只让后续新通知走降级；上线前已失败的记录（§8.6 的 A-1020 等）仍为 failed，本期无重发入口；已在 042 §8.7 记录。
4. **⚠️ 外层异常仍返回 `success`**：为遵循“避免微信 5 秒重试重复事件”，`_handle` 兜底异常只回滚+日志、不返回错误状态；瞬时 DB 故障时该次绑定丢失，用户需重扫（票据 5 分钟内仍有效）。M6 已确保不再误报业务文案。
5. **⚠️ 第二销售人协作单计入缺资料待办但不可操作（口径待产品确认）**：`todo_condition` 含 sales 可见范围（含 `secondary_sales_id`），而 046 规定第二销售只读、无过户写权限（`test_sales_todo_keeps_secondary_sales_out_of_confirm_only` 明确断言该行为）。本轮未改，避免违反 046；需产品确认“只读协作待办”是否保留。
6. **⚠️ 首页区头「最近订单」文案与默认待办/阶段排序名实不符（待产品确认）**：`index.wxml:65` 仍写「最近订单」，默认展示的是 todo 或阶段/预约排序前 2 条；属设计文案，本轮未擅自改名。
7. **⚠️ `todo`/`materials_missing` 在 stats 的 KPI 字段过滤不对称（低危契约观察）**：两者位于 `scope_conditions`，若调用方给 `/orders/stats` 传 `todo/materials_missing`，`sales_total/sales_month_*/phase_counts` 也会被过滤；当前小程序阶段子统计只传 `phase`，未触发；建议后续把 todo/材料过滤从 KPI 口径拆出。
8. **⚠️ 配置校验可更严 / 验签无时间窗（低危、存量）**：`_guard_wechat_oa` 只判 `WECHAT_OA_AES_KEY`/`PUSH_TOKEN` 非空，不校验 43 位 EncodingAESKey 能解出 32 字节；写错时启动不失败、加密 POST `/event` 会 403。`verify_signature` 不校验 timestamp 新鲜度、未按 `MsgId` 去重（重复扫码事件按幂等覆盖处理；安全模式密文 + 签名绑定内容）。两者均为存量设计，本轮未扩大改动面。
9. **⚠️ 未覆盖/不确定**：
   - 微信真实外网/真机：未重发真实模板消息、未验证被动回复真机到达/40165 降级/`client_msg_id` 防重（沿用既有真机记录，且历史记录见上）；
   - 小程序：未在本轮用微信开发者工具逐屏截图核验新「全部订单」文案/「清除待办筛选」样式；验证来自真实 TS 编译后的 `Page` 逻辑桩 + WXML/WXSS 静态核对 + `tsc`；真机字体缩放/窄屏未覆盖；
   - 销售账本 >1000 单：用 1200 单模拟 `request` 验证 12 页取全（100 张签单卡），未在真实 >1000 单库上压测耗时；
   - 远程安全扫描/依赖 CVE 审计未重跑（本窗口无依赖变更）。
10. **未覆盖的验证项**：PC 浏览器 E2E 未重跑（本窗口 PC 仅 `orders-board.tsx` 一行说明文案；前端 `tsc/lint/test/build` 通过，文案与排序语义经代码/既有截图核对，不涉及交互逻辑）；财务/银行/商户域不在本次变更范围。

---

## 8. 修复提交记录（按模块拆分）

> 每项均已通过对应定向回归与最终基线；代码提交在 docs 之前，最终工作树干净。

| 序 | commit | scope | 涉及文件 | 修复内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `f7cd124` | order | [`backend/app/services/orders/filters.py`](../../backend/app/services/orders/filters.py)、[`backend/tests/test_miniapp_order_contracts.py`](../../backend/tests/test_miniapp_order_contracts.py) | H1：缺资料内层 EXISTS 按本单维护行关联；新增跨订单回归与阶段子计数/非法 bool 断言 | 新测试修复前 `assert 0 == 1`，修复后 passed；todo 相关 6 passed |
| 2 | `4e1f9b4` | wechat | [`backend/app/api/routes/wechat.py`](../../backend/app/api/routes/wechat.py)、[`backend/app/services/wechat/{binding,event,ticket}.py`](../../backend/app/services/wechat/event.py)、[`backend/tests/test_wechat_notifications.py`](../../backend/tests/test_wechat_notifications.py) | M5 审计 + M6 异常分类 + M7 非 ASCII 验签 | `test_wechat_notifications.py` 31 passed；全量通过 |
| 3 | `1e65887` | miniapp | [`miniapp/miniprogram/pages/index/index.ts`](../../miniapp/miniprogram/pages/index/index.ts)、`index.wxml`、[`pages/orders/index.ts`](../../miniapp/miniprogram/pages/orders/index.ts)、`index.wxml`/`index.wxss` | M1 阶段子计数 + M2 全部订单/清除筛选 + M3 loadSeq 竞态 | `home-chip-consistency.cjs`、`home-race.cjs`、`orders-clear-filter.cjs`；miniapp tsc/test |
| 4 | `9f5cccf` | miniapp | [`miniapp/miniprogram/pages/profile/sales-ledger.ts`](../../miniapp/miniprogram/pages/profile/sales-ledger.ts) | M4：账本按 total 翻页取全，避免 >1000 单截断 | `sales-ledger-cap.cjs`：12 页/1200 单/100 卡；miniapp tsc |
| 5 | `63eeff4` | miniapp | [`miniapp/miniprogram/pages/order/business-confirm/index.wxml`](../../miniapp/miniprogram/pages/order/business-confirm/index.wxml)、`index.wxss` | L1：`bar-reject` 选择器对齐 + `width:184rpx !important` | 静态核对；miniapp tsc |
| 6 | 本报告 `docs` 提交 | docs | 本报告、`docs/evidence/README.md`、`docs/To-do/{032,035,042,051}` | 记录结论、口径回写、文档漂移修正 | `git diff --check`；文档与实现逐项核对 |

- **未提交改动**：无（docs 提交后工作树干净）。`tmp/review-r7/` 脚本/日志与独立测试库按约定不入库；未写开发库，未重启 3000/8000。
- **证据文件**（本地已留存，未入库）：`tmp/review-r7/{repro-correlation-before.log,home-race-result.json,home-chip-consistency-result.json,orders-clear-filter-result.json,sales-ledger-cap-result.json,backend-final.log,frontend-build.log}`。

---

## 9. 验证命令与结果摘要

| 范围 | 命令 / 场景 | 结果 |
|---|---|---|
| 审查前基线（隔离库） | `.venv/bin/pytest -q -p no:cacheprovider`（HEAD `38aa1ad`） | **586 passed, 1 skipped**（1 warning） |
| 修复后后端全量（隔离库 `jiankesh_review_r7_final`） | `.venv/bin/pytest -q -p no:cacheprovider` | **590 passed, 1 skipped, 1 warning** |
| 后端 lint/format | `.venv/bin/ruff check .` / `.venv/bin/ruff format --check .` | All checks passed / 251 files already formatted |
| 后端定向（H1/M5-M7） | `pytest tests/test_miniapp_order_contracts.py -k "missing_materials or sales_todo"` + `pytest tests/test_wechat_notifications.py` | 6 passed / 31 passed（新增 1 + 3 条回归） |
| 前端基线 | `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | tsc 0 错；eslint 0 error（8 既有 warning）；104 passed；build 成功 |
| 小程序基线 | `pnpm typecheck && pnpm test` | tsc 0 错；2 passed |
| 小程序逻辑桩（编译真实 TS） | `home-chip-consistency.cjs`、`home-race.cjs`、`orders-clear-filter.cjs`、`sales-ledger-cap.cjs` | 全部断言通过；结果见 §3/§4 与 JSON 证据 |
| OpenAPI 无漂移 | `.venv/bin/python scripts/export_openapi.py` + `pnpm gen:api`（frontend/miniapp） | 两生成类型 `git diff --exit-code` 退出 0；sha256 前 16 位 `96a2dffda1eaca7b` |
| 协议/安全探针 | 非 ASCII 签名/票据 4 入口；内部异常 monkeypatch；审计脱敏 | 403/302、无误导文案、审计不含原始 openid（均为自动化测试覆盖） |
| 校验冒烟 | `?scope=sales&todo=1`、`?scope=sales&materials_missing=1`、`?scope=sales&todo=bogus`、`?scope=sales&phase=disbursed` stats | `1` 被接受并命中正确集合；非法 bool 422 含 `code/message/fieldErrors.todo`；阶段 stats 子计数与列表 total 一致 |
