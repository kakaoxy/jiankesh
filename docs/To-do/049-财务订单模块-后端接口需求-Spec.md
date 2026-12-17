# 049 财务订单模块后端接口需求（Spec）

- 状态：🧪 验收中（后端实现与测试完成，待业务验收；证据见 [REPORT-20261216-048-finance-order](../evidence/REPORT-20261216-048-finance-order.md)）
- 日期：2026-12-16
- 关联：[048 财务订单模块设计稿落地](048-财务订单模块-设计稿落地-Spec.md) · [045 财务订单导出、成本筛选与垫付补贴批量标记](045-财务订单导出、成本筛选与垫付补贴批量标记.md) · [047 财务口径积分化措辞调整](047-财务口径积分化措辞调整.md) · [业务规范](../Base/业务规范.md) 第 28/29 条 · [项目基础信息](../Base/项目基础信息.md) §7.1/§7.1.1
- 用途：048 落地所需的后端新增能力与接口契约。**只新增，不改既有接口**：不改 `/api/v1/orders*`、`/api/v1/banks*`、`/api/v1/auth*`、`/api/v1/users*`、`/api/v1/roles*`、`/api/v1/audit*` 等既有路径、请求/响应字段与行为；不改既有权限字典（`finance.order.view` 为唯一财务权限键）；不改签单确认、放款登记等既有计算；不新增/修改既有表已有列的含义。
- 用户确认（2026-12-16，同 048 §2）：D1 复用 `finance.order.view`；D2 铃铛仅财务/管理员可见；D3 回款导入暂不做；D4 已结清/已付清不可变更垫付标记；D5 仅财务订单 21 列导出；D6 管理员改删收付款本期不做。
- 2026-12-17 更新：D3 仅回款导入部分被 [052](052-财务回款批量导入.md) 取代；回款导入的表、接口与字段以 052 和 [字段清单-回款导入](../Base/字段清单-回款导入.md) 为准，本文其余契约与决策不变。
- 2026-12-18 更新：回款导入新增表/接口由 [054](054-财务回款导入后端接口需求-Spec.md) 落地；既有 `/finance/orders*`、`/finance/settlements*`、`/finance/reminders*` 的路径、请求/响应字段、权限与计算口径未改，仅对新增的导入回款返回导入渠道文案。

## 1. 范围

### 1.1 新增

| 能力 | 说明 |
|---|---|
| 财务订单总览 | 列表、筛选、搜索、分页、状态页签、KPI、提醒数、可批量处理 ID |
| 财务订单详情 | 摘录、应收结算项/实收、应付构成/付款、成本、记录、时间线、到期状态 |
| 批量标记/取消垫付补贴 | 按单/批量；重算应付与到期日；审计 |
| 单笔登记银行回款 | 勾选未结应收结算项，整项结清；可选凭证/备注；审计 |
| 登记员工付款 | 按积分金额登记，只冲减应付总额；可选附件/备注；审计 |
| 银行结算汇总 | 按签单机构汇总应收/已收/待收、订单明细、到账记录 |
| 员工结算汇总 | 按销售员工汇总应付/已付/未付、订单明细、付款记录 |
| 到期提醒 | 待处理列表、概览、全局两档天数 + 按机构回款天数读取与保存（保存后重算） |
| 提醒概览 | 顶栏铃铛用待处理总数 |
| 财务订单导出 | 总览（当前筛选/已勾选）+ 详情，固定 21 列 `.xlsx`；审计 |
| 数据表/迁移 | 见 §2 |

### 1.2 明确不做（本期）

- 回款导入：模板、上传、解析、匹配、异常、批次、批次凭证、重新解析、取消本批——**不建表、不建接口、不做页面**（D3）。
- 机构对账单/员工汇总/提醒清单/异常清单导出——不实现（D5）。
- 已录入收付款的修改/删除（管理员也不行）——不实现（D6，待确认）。
- 不修改既有权限键/角色默认权限；不发送微信/外部消息。
- 不新增付款方式、到账账户、到账凭证下载接口；凭证仅保存文件与文件名。
- 不做导入批次凭证/回款导入相关的 `finance_import_*` 任何数据。

## 2. 数据模型（新增/扩展）

所有关联使用逻辑外键（`xxx_id: int`，BE-03）；金额 `Numeric(14,2)`（积分）或 `Numeric(14,2)`（成本/金额），禁止浮点（BE-07）；时间 `DateTime(timezone=True)`、日期 `Date`（BE-04）；约束/索引显式命名；迁移幂等。

### 2.1 扩展 `finance_orders`（仅新增 4 列，默认值保证旧数据安全）

| 列 | 类型 | 约束/默认 | 说明 |
|---|---|---|---|
| `advance_subsidy` | Boolean | NOT NULL DEFAULT false | 是否已标记垫付补贴 |
| `advance_subsidy_updated_at` | DateTime(timezone=True) | NULL | 最近标记/取消时间 |
| `advance_subsidy_updated_by` | Integer | NULL | 操作人 ID |
| `advance_subsidy_updated_by_name` | String(20) | NULL | 操作人姓名快照 |

> 不写入既有 `status`/`other_cost`/`archive_ready`/`commission_locked` 语义；既有签单/放款代码不变，新列由数据库默认值填充。

### 2.2 新表

1. **`finance_receipts`**（银行回款登记，同一订单可多笔；本期仅单笔登记）
   - `id` PK；`receipt_no` String(32) unique NOT NULL，格式 `RC-YYYYMMDD-{id:04d}`（flush 取 id 后回填，如 `RC-20261215-0001`）；
   - `finance_order_id` Integer NOT NULL（逻辑外键 `finance_orders.id`，索引）；
   - `amount` Numeric(14,2) NOT NULL CHECK > 0；
   - `received_date` Date NOT NULL；
   - `remark` String(200) NULL；
   - `voucher_storage` String(8) NULL（`local`/`oss`）；`voucher_key` String(255) NULL；`voucher_name` String(120) NULL；
   - `operator_id` Integer NULL；`operator_name` String(20) NULL；`created_at` DateTime(timezone=True) NOT NULL server_default now()。
2. **`finance_receivable_settlements`**（应收结算项整项结清明细；每订单每项至多一条）
   - `id` PK；`finance_order_id` Integer NOT NULL；`item_key` String(32) NOT NULL（`company_pub` / `company_pri` / `company_sub` / `stage` / `special`）；`item_name` String(32) NOT NULL；`amount` Numeric(14,2) NOT NULL CHECK > 0；`receipt_id` Integer NOT NULL；`settled_at` DateTime(timezone=True) NOT NULL；
   - UNIQUE(`finance_order_id`, `item_key`)；INDEX `receipt_id`、`finance_order_id`。
3. **`finance_payments`**（员工付款；同一订单可多笔）
   - `id` PK；`payment_no` String(32) unique NOT NULL，格式 `PAY-YYYYMMDD-{id:04d}`；
   - `finance_order_id` Integer NOT NULL（索引）；`amount` Numeric(14,2) NOT NULL CHECK > 0；`paid_date` Date NOT NULL；
   - `remark` String(200) NULL；`voucher_storage` String(8) NULL；`voucher_key` String(255) NULL；`voucher_name` String(120) NULL；
   - `operator_id` Integer NULL；`operator_name` String(20) NULL；`created_at` DateTime(timezone=True) NOT NULL server_default now()。
4. **`finance_settings`**（全局提醒/补贴配置，单行 `id=1`；可不存在→取默认）
   - `id` SmallInteger PK default 1；`employee_non_advance_days` Integer NOT NULL default 60 CHECK 1–180；`employee_advance_days` Integer NOT NULL default 90 CHECK 1–180；`advance_subsidy_rate` Numeric(6,3) NOT NULL default 0.300 CHECK > 0 且 ≤ 30（单位‰，配置项，本期不提供 UI 修改）；`updated_by_id` Integer NULL；`updated_by_name` String(20) NULL；`updated_at` DateTime(timezone=True) NULL。
5. **`finance_branch_reminder_settings`**（按签单机构的回款提醒天数；无行 = 默认 90）
   - `branch_id` Integer PK（`bank_branches.id`，逻辑外键）；`days` Integer NOT NULL CHECK 1–180；`updated_by_id` Integer NULL；`updated_by_name` String(20) NULL；`updated_at` DateTime(timezone=True) NOT NULL/auto。

迁移：`backend/alembic/versions/20261216_0026_finance_orders.py`，`revision="20261216_0026"`, `down_revision="20261216_0025"`，全部 `ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` / `DO $$ ... pg_constraint` 幂等；不对存量数据回填业务值（`advance_subsidy=false` 由默认值生效）。

依赖：新增 `openpyxl`（仅用于生成 `.xlsx`；`uv add openpyxl` 并更新 `uv.lock`）；新增配置项 `finance_voucher_max_bytes=10*1024*1024` 可放 `settings`（或用常量 10MB）。测试默认本地存储，不访问 OSS（沿用 `_local_attachment_storage` fixture）。

## 3. 通用约定

- 前缀 `/api/v1/finance`；新路由文件 `backend/app/api/routes/finance.py`，注册到 `api_router`；业务拆到 `app/services/finance/`（`orders.py` / `settlements.py` / `reminders.py` / `receipts.py` / `exports.py` 等，单文件 >500 行必须拆；`router` 不查库、不做跨模型编排，遵循 BE-01）。
- 权限：**所有** `/finance/*` 端点使用 `Depends(require_permission("finance.order.view"))`（含 GET 导出/写操作）。无权限 → `AppError("无访问权限", code=40301, status_code=403)`。不新增权限键/不改 55 项矩阵结构；`finance`/`admin` 默认含该键，`operations`/`sales` 默认不含（2026-12-16 体验修复，见 §9）。
- 响应：成功 200/201 + Pydantic；错误沿用统一 `{code≠0,message,fieldErrors?,detail}`；`fieldErrors` 键与请求字段同名；中文文案。
- 金额序列化：所有 `Decimal` 金额/积分数值 `field_serializer` 输出**固定 2 位小数字符串**（如 `"0.00"`、`"9800.00"`、`"-125.00"`）；比率/费率 `advance_rate` 输出去尾零字符串（`"0.3"`）；百分比为整数（`0–100`，四舍五入 `ROUND_HALF_UP`）。前端只做千分位显示。
- 日期时间：业务日一律 `today_shanghai()`（Asia/Shanghai；禁止 `date.today()`）；日期 `YYYY-MM-DD`；`datetime` 序列化为 ISO-8601 上海时区（沿用 `_serialize_datetime` 风格，`+08:00`）。
- 行锁：写操作先 `SELECT ... FOR UPDATE` 锁定财务订单行（`FinanceOrder`），再读结算项/付款/回执，串行化并发标记与登记；避免重复结清/超付。
- 审计：写操作与导出在同一事务（导出可独立提交）调用既有 `write_audit`/`record_audit`；新增动作码见 §7。
- 所有计算集中在一个计算模块（如 `app/services/finance/calc.py`），列表、详情、结算、提醒、导出复用同一函数（C3 单一来源）；前端与导出不得另写公式。
- 排序：
  - 总览默认：`finance_orders.id DESC`（创建时间倒序）；`tab` 过滤后再分页。
  - 银行分组：`receivable_out DESC, institution_name ASC`；组内订单：状态 `over(0) < soon(1) < later(2) < settled(3)`，再 `due_date ASC`（无到期日置后），再 `finance_order_id DESC`；到账记录 `received_date DESC, id DESC`。
  - 员工分组：`payable_out DESC, employee_name ASC`；组内订单：未付清在前（`payable_out>0`），再 `due_date ASC`，再 `finance_order_id DESC`；付款记录 `paid_date DESC, id DESC`。
  - 提醒：`due_date ASC`，同日应付在前、再 `finance_order_id ASC`。

## 4. 计算口径（唯一来源，所有接口/导出复用）

输入：`MortgageOrder`、`FinanceOrder`、已结算项 `finance_receivable_settlements`、回款 `finance_receipts`、付款 `finance_payments`、`policy_snapshot`、提醒配置。

### 4.1 基础

- `disbursed = finance.status == "disbursed"`（不直接看 order.stage）。
- `base_sign(order)`（签单商贷基数）：`loan_method == "公积金"` → `0`；否则 `commercial_loan_amount` 若为数值则取之，否则 `loan_amount` 或 `0`。
- `base_disbursed(order)`（放款商贷基数）：`loan_method == "公积金"` → `0`；否则 `disbursement_commercial_amount` 若非空取之，否则 `disbursement_amount` 或 `0`。
- 当前基数 `base = base_disbursed if disbursed else base_sign`。
- 到期日起算日 `D0 = order.disbursement_date`；若 `disbursed` 且为空，回退 `finance.disbursed_at` 的上海日期（仍为空则不产生到期日）。未放款 `D0=None`。
- 舍入：金额分项 `quantize(Decimal("0.01"), ROUND_HALF_UP)`；不得使用浮点。百分比 `((a*100)/b).quantize(1, ROUND_HALF_UP)`（b=0 → 0）。

### 4.2 对银行应收（公司端，`policy_snapshot`）

配置取自 `order.policy_snapshot`（缺失→应收 0、无结算项，`snapshot_missing=true`）：
- `company_pub` 对公积分：`base × company_pub_rate‰`（rate 为空则该项不产生/金额 0）；公式 `"{fmt(base)} × {fmt_rate(rate)}‰（积分比例）"`。
- `company_pri` 对私积分：同上，标签「公司端」。
- `company_sub` 对公补贴：`base × company_sub_rate‰`；公式 `"{fmt(base)} × {fmt_rate(rate)}‰"`。
- `stage` 阶段政策：`stage_mode == "amount"` → `stage_value`；`"ratio"` → `base × stage_value‰`；未配置 → 不产生。公式：amount → `"按单一次性计入"`；ratio → `"{fmt(base)} × {fmt_rate(stage_value)}‰"`。
- `special` 特别政策：同 stage（用 `special_mode`/`special_value`）。
- 每项独立四舍五入到 2 位；**只保留金额 > 0 的项**作为结算项（`key` 按上述顺序、`name` 分别为 对公积分/对私积分/对公补贴/阶段政策/特别政策；`tag="公司端"`）。
- `receivable_total = Σ items.total`；已结清项来自 `finance_receivable_settlements`（按 `item_key`）；`item.paid = 结算行金额`（无则 0）；`item.outstanding = total - paid`；`settled = outstanding <= 0`（正常 paid=total）；`settled_at = 结算行 settled_at`。
- `receivable_paid = Σ paid`；`receivable_out = max(0, total - paid)`。
- 说明：公司端阶段/特别固定值在纯公积金（base=0）时按上式仍可能产生（按政策配置全部计入）；rate 类为 0。旧单 `policy_snapshot` 中额外的 `pub_rate/pri_rate`（员工端）不用于公司应收。
- 计算示例（测试基准）：base=2,750,000；company_pub=1.8‰→4,950.00；company_pri=0.8‰→2,200.00；company_sub=0.4‰→1,100.00；stage amount=1,050.00；special amount=500.00；合计 9,800.00。

### 4.3 对员工应付（销售政策 + 垫付补贴）

- 销售政策率/分项来自 `order.sales_policy_*`（签单锁定的员工端）：基础率 `sales_policy_rate`；阶段 `sales_stage_mode/value`；特别 `sales_special_mode/value`；历史对公补贴 `sales_pub_subsidy` + `sales_pub_subsidy_rate`（仅旧单，保留兼容）。
- `sign_estimate_total`（签单预估销售政策合计）：
  `q2( base_sign × sales_policy_rate‰ + stage_sign + special_sign + legacy_sign )`，其中 stage_sign/special_sign 按签单基数计算（amount 取固定值；ratio 取 `base_sign × value‰`）；legacy_sign=`base_sign × legacy_rate‰`（若有）。仅用于详情「签单预估 → 放款重算」对比。若 `sales_policy_rate is None` → `None`。
- `policy_total`（当前销售政策合计）：直接取 `order.sales_policy_amount`（签单时=预估；放款重算后=结算值；单一来源）；为 None 时按 0。
- `recalc_delta`：`policy_total - sign_estimate_total`（仅 `disbursed` 且 `sign_estimate_total is not None`）；未放款或无法计算 → None。
- 垫付补贴：
  - 费率 `subsidy_rate = finance_settings.advance_subsidy_rate`（默认 `0.300`‰）。
  - `advance_subsidy_if_marked = q2( base × subsidy_rate‰ )`（`base` 为当前基数：已放款=放款商贷，未放款=签单商贷）。
  - `advance_subsidy_amount = advance_subsidy_if_marked if finance.advance_subsidy else 0`。
  - `payable_total = policy_total + advance_subsidy_amount`。
  - `advance_subsidy_base = base`；`advance_subsidy_base_label = "放款商贷" if disbursed else "签单商贷"`。
- `payable_paid = Σ finance_payments.amount`；`payable_out = max(0, payable_total - payable_paid)`。
- 详情构成项（只读展示，须合计等于 `payable_total`）：
  - `base`：名称 = `"对公基础积分"`（`sales_policy_side == "pub"`）或 `"对私基础积分"`（`pri`）；公式 `"{fmt(base)} × {fmt_rate(sales_policy_rate)}‰（积分比例，销售政策二选一）"`；`included=true`；
  - `stage`：`included = sales_stage_mode is not None and sales_stage_value is not None`；公式 amount→`"按单一次性计入"`，ratio→`"{fmt(base)} × {fmt_rate(value)}‰"`；金额 `q2(...)`；
  - `special`：同 stage；
  - `legacy_pub_subsidy`（仅 `sales_pub_subsidy` 且 rate 非空）：名称「历史对公补贴」，公式 `"{fmt(base)} × {fmt_rate(rate)}‰（历史）"`，`tag="历史对公补贴"`，`included=true`；
  - `advance_subsidy`：名称「垫付补贴」；`included = finance.advance_subsidy`；`tag = "垫付政策" if included else None`；公式：已标记且已放款 `"{fmt(base)} × {fmt_rate(subsidy_rate)}‰（财务已标记垫付，可配置）"`；已标记且待放款 `"{fmt(base)} × {fmt_rate(subsidy_rate)}‰（财务已标记垫付，按签单商贷预估）"`；未标记 `"财务未标记垫付"`；金额 `advance_subsidy_amount`；
  - 基础项金额 = `payable_total - Σ(其他各项金额)`（吸收分差，保证合计精确 = payable_total；公式仍按基础费率×基数展示；同时保证 `base+stage+special+legacy+subsidy == payable_total`），`included=true`。
  - 排序：base → stage → special → legacy（若有）→ advance_subsidy。
- `paid_pct = pct(payable_paid, payable_total)`。
- 计算示例（测试基准）：放款商贷 2,750,000；销售政策 对公 2.5‰ + 阶段 amount 1,000 + 特别 amount 350 → 8,225.00；签单商贷 2,800,000 → 签单预估 8,350.00；`recalc_delta=-125.00`；标记垫付 subsidy=825.00；`payable_total=9,050.00`；构成 base=6,875.00、stage=1,000.00、special=350.00、advance=825.00；付 4,000 → out 5,050.00；paid_pct=44。

### 4.4 到期与状态

- 配置：`employee_non_advance_days`（默认 60）、`employee_advance_days`（默认 90）；机构天数 `finance_branch_reminder_settings[branch_id]` 否则 90。
- 若 `disbursed` 且 `D0` 存在：
  - `receivable_due_date = D0 + 机构天数`；`payable_due_date = D0 + (advance_subsidy ? advance_days : non_advance_days)`。
- 到期项状态（`out = receivable_out` 或 `payable_out`；`due` 对应到期日）：
  - 未放款 → `pending`，note `"待放款后起算"`；
  - 已放款且 `out <= 0` → `settled`，note `""`；
  - 已放款、`out > 0`：无 `due` → `later`、note `""`；否则 `days = (due - today).days`：`days < 0` → `over`，note `f"逾期 {-days} 天"`；`days == 0` → `soon`，note `"今天到期"`；`1..7` → `soon`，note `f"剩 {days} 天"`；`>7` → `later`，note `f"剩 {days} 天"`。
- 财务订单 `status`/`status_label`：
  - 未放款 → `wait_disburse`/「待放款」；
  - 已放款：`receivable_out <= 0 and payable_out <= 0` → `done`/「已结清」；else if `receivable_paid > 0 or payable_paid > 0` → `partial`/「部分结算」；else `todo`/「待结算」。
- `selectable = (not disbursed) or payable_out > 0`；不可选时 `select_disabled_reason = "员工应付已结清，垫付补贴标记变更规则待确认"`；可选时 null。
- 提醒项：仅 `disbursed` 且对应 `out > 0`，且 `days <= 7`（含逾期）→ 进入提醒队列。`key = "pay-{finance_order_id}"` / `"recv-{finance_order_id}"`；`kind_label`「员工应付」/「银行应收」；`party_name`=销售人（缺失「—」）/机构展示名；`outstanding`=对应 out；`action_label` 均「去订单登记」，`action_href="/finance/orders/{finance_order_id}"`（因回款导入暂不做；见 048 §4.7）。
- 概览计数（列表 stats / 提醒 stats / summary 共用）：
  - 逐已放款订单的 pay/recv 项统计：未结且到期日存在时按 `days`：`<0` 计入 overdue（`overdue_count`、`oldest_overdue_days=max(-days)`、金额累加），`0..7` 计入 soon（`soon_count`、金额累加；注意 `days==0` 也计入 soon，即「今天到期」计入 7 天内到期/待处理总数）；`>7` 不计提醒。
  - `reminder_count = overdue_count + soon_count`（项数，不是订单数）。
  - `pending_count` = 未放款订单数；`pending_receivable_total = Σ 未放款订单 receivable_total`。
  - 列表 KPI：银行/应付合计只统计已放款；`bank_total=Σ应收合计`、`bank_paid=Σ已收`、`bank_out=Σ未收`；`pay_total=Σ应付合计`（含当前垫付补贴）、`pay_paid=Σ已付`、`pay_out=Σ未付`。

### 4.5 机构展示名与归属

- 订单归属签单机构：`order.bank_branch_id`（缺失时回退按机构名匹配，不猜测）；银行筛选维度：`order.bank_id`（缺失时由 branch.bank_id 补）。
- `institution_name`（签单机构展示名）：优先 `order.bank_full_name`，否则 `branch.full_name`，否则 `bank.name + branch.name`；做规范化：去掉「股份有限公司」「有限责任公司」「有限公司」；以「中国」开头且长度 > 4 时去掉「中国」；`上海市` → `上海`。示例：`中国工商银行股份有限公司上海市黄浦支行` → `工商银行上海黄浦支行`；`兴业银行股份有限公司上海静安支行` → `兴业银行上海静安支行`；`中信银行股份有限公司` → `中信银行`。`bank_name` = `Bank.name`（如「工商银行」）；机构缺失时 `institution_name = "未登记机构"`、`bank_name=None`、分组 `branch_id=None`（若有多张无机构订单按一个「未登记机构」组汇总，bank_id=None；不作为真实机构）。
- 员工归属：`sales_id` + `sales_name` 分组；`employee_key = f"u:{sales_id}"`（无 id 时 `f"n:{sales_name or '未登记'}"`）；`employee_name = sales_name or "未登记销售"`；`initial` = 名称首字符（空→「—」）。
- 银行结算分组：按 `branch_id` 分组（含待放款订单的机构；无任何财务订单的机构不出现）；`institution_count` = 组数；`disbursed_order_count` = 已放款订单数；`pending_count` = 未放款订单数；`receipt_count` = 已放款订单的回款记录数（本期只有单笔登记；`finance_receipts` 关联已放款订单）。
- 员工结算分组：包含有财务订单（含待放款）的销售员工；`employee_count` = 组数；`payment_count` = 已放款订单的付款记录数。

### 4.6 结算汇总派生字段

银行组：
- `receivable_total/paid/out` = 组内已放款订单对应值之和；`pending_receivable_total` = 组内未放款订单应收合计；`disbursed_order_count`、`pending_order_count`；`overdue_count`/`soon_count` = 组内已放款订单中状态为 over/soon 的收款项数。
- `due_state`：`overdue_count > 0` → `over`；elif `soon_count > 0` → `soon`；else `none`。
- `due_main`：over→`f"逾期 {overdue_count} 笔"`；soon→`f"即将到期 {soon_count} 笔"`；none→`"无逾期"`。
- `due_sub`：over→`f"最早到期 {MM-DD}"`（组内应收状态 over 中最早到期日）；soon→`f"最早到期 {MM-DD}（{note}）"`（soon 中最早）；none→`"另有 N 张待放款"`（pending>0）否则有未结→`f"最近到期 {MM-DD}"`（组内未结未逾期中最早到期）否则`"已全部到账"`。
- `receipts`：组内已放款订单的回款（`receipt_no`、`received_date`、`amount`、`finance_order_id`、`finance_no`、`client_name`、`channel`（本期固定 `"订单详情 · 单笔登记"`）、`operator_name`）；`orders`：组内已放款订单（按 §3 排序；`state`/`note`/`due_date` 取应收侧）。
- 统计：`receivable_total/paid/out` 为所有组已放款合计；`paid_pct`；`receipt_count`=Σ；`pending_count`=Σ待放款；`pending_receivable_total`=Σ；`institutions_with_out`=receivable_out>0 的组数；`overdue_institution_count`=due_state=="over" 的组数。

员工组：
- `payable_total/paid/out` = 组内已放款订单对应值之和；`pending_payable_total` = 组内未放款订单应付合计（含当前若标记的预估补贴）；`disbursed_order_count`/`pending_order_count`；`overdue_count`/`soon_count` = 组内已放款订单的应付项状态计数。
- `due_state`/`due_main`：over→`逾期 N 笔`；soon→`即将到期 N 笔`；else `无逾期`。
- `due_sub`：over→ 若 soon>0：`f"另有 {soon_count} 笔 · {soon 最早项的 note}"`；否则 `f"最早到期 {over 最早到期 MM-DD}"`。soon→`f"最早 {soon 最早项的 note}"`（如「最早 剩 2 天」）；none→ pending>0→`f"另有 {pending_order_count} 张待放款"`；elif payable_out == 0→`"无逾期"`；else→`f"最近到期 {未付清订单中最早到期 MM-DD}"`。
- `orders`：组内已放款订单（§3 排序；`state/note/due_date` 取应付侧；`institution_name`；`advance_subsidy`/`advance_subsidy_amount`）；`payments`：组内已放款订单付款记录（`payment_no`、`paid_date`、`amount`、`finance_order_id`、`finance_no`、`channel` 固定 `"订单详情 · 单笔登记"`、`operator_name`）。
- 统计：`payable_total/paid/out` 合计；`employee_count`=组数；`disbursed_order_count`=Σ；`payment_count`=Σ；`paid_pct`；`employees_with_out`=out>0 的组数；`unpaid_order_count`=已放款且 out>0 的订单数；`overdue_amount`=所有已放款订单中因 `payable_state=="over"` 的 `payable_out` 之和；`overdue_employee_count`=存在 over 应付项的组数；`overdue_order_count`=over 应付项订单数；`overdue_earliest_due`=组内 over 应付项最早到期日（无则 None）。

### 4.7 提醒

- `items`：按 §4.4 生成并排序；`days = (due_date - today).days`；`due_short`=`%m-%d`；`state` over/soon；`note` 同 §4.4。
- `stats`：`total_count = len(items)`；`payable_count`/`receivable_count` 按 kind 计数；`overdue_count`/`soon_count` 按 state；`overdue_amount = Σ over.outstanding`；`soon_amount = Σ soon.outstanding`；`overdue_earliest_due`/`overdue_earliest_days` 取最早 due 的 over 项（days 为负→取绝对值表示已逾期天数，如 52）；`soon_nearest_due`/`soon_nearest_days` 取最早 due 的 soon 项。
- `settings`：`employee_non_advance_days`、`employee_advance_days`、`advance_subsidy_rate`（默认 60/90/0.3）；`updated_by_name`/`updated_at`（无保存记录→None）；`branches`：所有有财务订单的机构（按 `institution_name` 升序），`days` = 表值或 90，`is_custom` = 是否有表行；`institution_name` 同 §4.5。
- `summary`：`reminder_count`、`overdue_count`、`soon_count`（与列表/提醒一致）。

## 5. 接口契约

> 路由前缀 `/api/v1/finance`。以下所有响应字段均 snake_case；`Decimal` 均按 §3 固定 2 位字符串（`advance_rate`/费率去尾零）；日期 `YYYY-MM-DD`；`datetime` ISO 上海时区。类型名为 OpenAPI `components.schemas` 名，前端生成类型复用。

### 5.1 `GET /finance/orders`

Query：`tab: FinanceOrderTab = "all"`；`q: str|None`（max_length=64，trim；空串等同未传）；`bank_id: int|None >=1`；`risk: FinanceRiskFilter = "all"`（`all|over|soon|clear`）；`cost: FinanceCostFilter = "all"`（`all|has|none`）；`advance: FinanceAdvanceFilter = "all"`（`all|marked|unmarked`）；`page: int = 1 >=1`；`page_size: int = 8`（1–100）。
过滤：tab→status；bank_id→订单银行 id；risk→`over`=任一应收/应付项 state over；`soon`=任一项 state soon；`clear`=均非 over/soon；cost→has/none；advance→true/false；q→对 finance_no、order_no、client_name、institution_name、bank_name、sales_name 做大小写不敏感包含匹配（ILIKE，`%`/`_` 转义）。
响应 `FinanceOrderListResponse`（`tabs` 元素类型名 `FinanceOrderTabItem`：`{key,label,count}`）：

```jsonc
{
  "items": [FinanceOrderListItem],
  "total": 8,                // 当前筛选命中总数
  "page": 1, "page_size": 8,
  "total_orders": 8,         // 全部财务订单数
  "tabs": [{"key":"all","label":"全部","count":8}, {"key":"wait_disburse","label":"待放款","count":1}, {"key":"todo","label":"待结算","count":1}, {"key":"partial","label":"部分结算","count":5}, {"key":"done","label":"已结清","count":1}],
  "stats": { /* FinanceOrderStats */ },
  "bank_options": [{"bank_id": 1, "bank_name": "中信银行"}], // 有财务订单的银行，bank_name 升序；无银行订单时 []
  "advance_rate": "0.3",
  "today": "2026-12-15"
}
```

`FinanceOrderListItem`：

```jsonc
{
  "id": 13, "finance_no": "FD-JK202612013", "order_no": "JK202612013",
  "client_name": "张伟",
  "bank_id": 2, "bank_name": "中信银行",
  "bank_branch_id": 1, "institution_name": "中信银行上海静安支行",
  "sales_id": 3, "sales_name": "林晓",
  "sign_date": "2026-08-20", "disbursement_date": "2026-09-18",
  "disbursed": true,
  "status": "partial", "status_label": "部分结算",
  "advance_subsidy": true,
  "has_cost": false, "cost_amount": "0.00", "cost_note": null,
  "receivable_total": "9800.00", "receivable_paid": "6000.00", "receivable_out": "3800.00",
  "payable_total": "9050.00", "payable_paid": "4000.00", "payable_out": "5050.00",
  "advance_subsidy_amount": "825.00", "advance_subsidy_if_marked": "825.00",
  "advance_subsidy_base": "2750000.00", "advance_subsidy_base_label": "放款商贷",
  "receivable_due_date": "2026-12-17", "payable_due_date": "2026-12-17",
  "receivable_state": "soon", "payable_state": "soon",
  "receivable_note": "剩 2 天", "payable_note": "剩 2 天",
  "receivable_paid_pct": 61, "payable_paid_pct": 44,
  "selectable": true, "select_disabled_reason": null
}
```
- `FinanceOrderStats`：`bank_total, bank_paid, bank_out, bank_paid_pct, pay_total, pay_paid, pay_out, pay_paid_pct, reminder_count, overdue_count, soon_count, oldest_overdue_days, pending_count, pending_receivable_total`（字段类型同 §4；`overdue_count`/`soon_count` 为项数）。
- `tabs` 顺序固定：all / wait_disburse / todo / partial / done；labels：全部 / 待放款 / 待结算 / 部分结算 / 已结清；counts 为全量订单按状态计数（不受筛选影响）。
- 空结果：`items=[]`、`total=0`、其余统计照常。
- 非法枚举/分页 → FastAPI 422（统一错误体）。

### 5.2 `GET /finance/orders/selectable-ids`

Query 同 5.1 的过滤参数（无 page/page_size）。响应 `FinanceSelectableIdsResponse { "ids": [1,2,...], "count": N }`；ids 按总览默认排序，仅包含过滤结果中 `selectable=true` 的订单。

### 5.3 `GET /finance/orders/{finance_order_id}`

Path int；不存在 → `AppError("财务订单不存在", code=40401, status_code=404)`。响应 `FinanceOrderDetailResponse = FinanceOrderListItem + {bank, payable, excerpt, records, timeline, today}`：

`FinanceBankCard`：
```jsonc
{
  "branch_name": "中信银行上海静安支行", "bank_name": "中信银行",
  "policy_version_no": 4, "policy_effective_from": "2026-09-01", "snapshot_missing": false,
  "base_label": "放款商贷",           // 已放款："放款商贷"；未放款："签单商贷"
  "commercial_amount": "2750000.00",  // 当前基数
  "fund_amount": "600000.00",         // 放款公积金（未放款为签单公积金）
  "total_amount": "3350000.00",       // 放款总额/签单贷款总额
  "items": [FinanceReceivableItem],
  "receipt_count": 1,
  "last_receipt_date": "2026-11-28", "last_receipt_channel": "订单详情 · 单笔登记", "last_receipt_amount": "6000.00",
  "receivable_total": "9800.00", "receivable_paid": "6000.00", "receivable_out": "3800.00", "paid_pct": 61,
  "due_date": "2026-12-17", "due_state": "soon",
  "due_label": "12-17 到期 · 剩 2 天"   // 已结清："应收已结清"；未放款："待放款后起算"
}
```
`FinanceReceivableItem`：`key, name, tag("公司端"), formula, total, paid, outstanding, settled(bool), settled_at(datetime|null)`。
`fund_amount`/`total_amount` 取值：已放款用 `disbursement_fund_amount` / `disbursement_amount`，未放款用 `fund_loan_amount` / `loan_amount`（空→0）。
`due_label`：已结清「应收已结清」；未放款「待放款后起算」；已放款未结：`f"{MM-DD} 到期 · {note}"`（note 使用 §4.4；逾期 note 为「已逾期 N 天」？设计稿：`12-17 到期 · 剩 2 天`、`逾期 11 天` 用 `已逾期`? 统一 `f"{MM-DD} 到期 · {note}"`，note 生成：逾期→`已逾期 {n} 天`，今天→`今天`，未来→`剩 {n} 天`；与列表 note 区别见下）。为避免不一致：**统一到期 note**：over → `逾期 N 天`；soon 今天 → `今天到期`；soon 未来 → `剩 N 天`；later → `剩 N 天`；列表/抽屉/时间线都使用该 note；`due_label` = `f"{MM-DD} 到期 · {note}"`（今天到期时 `f"{MM-DD} 到期 · 今天到期"`）。

`FinancePayableCard`：
```jsonc
{
  "sale_name": "林晓",
  "policy_text": "销售政策（对公 2.5‰ + 阶段 + 特别）+ 垫付补贴 0.3‰（财务已标记垫付）", // 未标记："…+ 垫付补贴 0.3‰（财务未标记垫付）"；侧为 pri 写"对私"；无阶段/特别省略对应词
  "subsidy_rate": "0.3",
  "sign_base_label": "签单商贷", "sign_commercial_amount": "2800000.00",
  "current_base_label": "放款商贷", "current_commercial_amount": "2750000.00",
  "sign_estimate_total": "8350.00",   // 不可算→null
  "policy_total": "8225.00",          // 当前销售政策合计 = order.sales_policy_amount ?? 0
  "recalc_delta": "-125.00",          // 未放款或 sign_estimate_total=null → null
  "subsidy_amount": "825.00",
  "subsidy_estimate": false,          // 待放款 true
  "items": [FinancePayableItem],
  "payable_total": "9050.00", "payable_paid": "4000.00", "payable_out": "5050.00", "paid_pct": 44,
  "due_date": "2026-12-17", "due_state": "soon", "due_label": "12-17 到期 · 剩 2 天",
  "recalc_note": "签单商贷 2,800,000.00 元 → 放款商贷 2,750,000.00 元；销售政策版本、所选对公/对私及阶段/特别沿用签单快照，重算减少 125.00 积分。财务标记垫付后，按放款商贷额 × 0.3‰（配置项）加计 825.00 积分，合计应付 9,050.00 积分；不计入绩效内佣。" // 已放款；未放款为 null（前端展示待放款说明）
}
```
`recalc_note` 规则：已放款且有 sign_estimate：`f"签单商贷 {fmt(sign)} 元 → 放款商贷 {fmt(current)} 元；销售政策版本、所选对公/对私及阶段/特别沿用签单快照，重算{增加/减少} {abs(delta)} 积分。" + (标记 ? f"财务标记垫付后，按放款商贷额 × {rate}‰（配置项）加计 {fmt(subsidy)} 积分，合计应付 {fmt(total)} 积分；不计入绩效内佣。" : f"财务未标记垫付，不计垫付补贴；员工应付 {fmt(total)} 积分，不计入绩效内佣。")`；delta=0 用「重算无差额」。sign_estimate 缺失时用 `policy_total` 直接说明。`payable.due_label`：已结清「应付已结清」；未放款「待放款后起算」；否则 `f"{MM-DD} 到期 · {note}"`。
`FinancePayableItem`：`key, name, formula, amount, included, tag(null|"垫付政策"|"历史对公补贴")`。

`FinanceOrderExcerpt`：`contract_amount, loan_method, loan_amount, commercial_loan_amount, fund_loan_amount, property_address, officer_name, follow_up_name, receiver_name, supervision, supervision_agency_name, sales_name, secondary_sales_name, secondary_sales_contribution_percent, primary_contribution_percent, contribution_locked`；`primary_contribution_percent`：有第二销售人时 `100 - secondary`（保留 2 位），否则 `100.00`；`secondary...`/`primary...` 无第二销售人时前者 null、后者 `"100.00"`；`contribution_locked = order.sales_contribution_locked_at is not None`；`supervision_agency_name` 取 `order.supervision_agency_name or order.supervision_agency`。

`FinanceSettlementRecord`：`key = f"{kind}:{id}"`；`kind` `receipt`/`payment`；`date`（到账/付款日）；`amount`；`type_label`「银行到账」/「员工付款」；`party`（到账=机构展示名；付款=`f"{sales_name or '—'} · 员工付款"`）；`channel="订单详情 · 单笔登记"`；`allocation_text`（到账：`"对公积分 4,950.00 积分 · 阶段政策 1,050.00 积分"` 按结算项顺序；付款：`"冲减员工应付积分总额（不按政策项归集）"`）；`reference_text`（到账：`f"{voucher_name}（选填）· 单笔登记"` 或 `"未上传凭证（选填）· 单笔登记"`；付款：`voucher_name ? f"{voucher_name}（选填）· 单笔登记" : "未上传附件（选填）· 单笔登记"`）；`operator_name`；`created_at`。
`records` 排序：`date DESC, created_at DESC, id DESC`（回款与付款合并）。

`FinanceTimelineItem`：`state` `done|today|soon|over|pending`；`date: date|null`；`title`；`note`。
- 签单确认：`state="done", date=order.sign_date, title="签单确认", note="财务订单生成 · 签单应收/应付为预估"`。
- 放款登记：已放款 `done`, date=D0, title="放款登记", note=f"到期提醒起算 D0 · 按放款商贷 {fmt(base)} 重算"`；未放款 `pending`, date=null, title="放款登记", note="待放款登记后确定应收应付并起算提醒"`。
- 今天：`state="today", date=today, title="今天"`；note：未放款→`"待放款登记后确认应收应付并起算提醒"`；全结清→`"应收与应付均已结清 · 已移出提醒队列"`；否则拼 `"距到期还有 X 天"`（取最近未结到期项；若已逾期→`"已有逾期 N 天"`；若无到期日→`"待确认到期日"`）+ ` · 未付 {out} 积分 · 未收 {out} 积分`（未付/未收为 0 时省略对应段；文案按 048 示例「距到期还有 2 天 · 未付 5,050.00 积分 · 未收 3,800.00 积分」）。
- 应付到期：未放款→`pending, date=null, title="应付到期", note="待放款后起算"`；已付清→`done, date=payable_due_date, title="应付到期 · 已结清", note=f"原到期 {MM-DD} · 员工应付已付清"`；否则 `state=(over→"over", else "soon"), date=payable_due_date, title="应付到期", note=f"{'已标记' if advance else '未标记'}垫付 · {days} 天 · 未付 {out} 积分"`（days = 实际采用的天数，如 90/60）。
- 应收到期：未放款→`pending, date=null, title="应收到期", note="待放款后起算"`；已收清→`done, date=recv_due, title="应收到期 · 已结清", note=f"原到期 {MM-DD} · 应收已结清"`；否则 `state=over/soon, date=recv_due, title="应收到期", note=f"{institution_name} {branch_days} 天 · 未收 {out} 积分"`。
- `timeline` 顺序固定 5 项：签单确认、放款登记、今天、应付到期、应收到期。

### 5.4 `POST /finance/orders/advance-subsidy`

Body `FinanceAdvanceSubsidyRequest`：`{"mode": "mark"|"unmark", "ids": [int, ...]}`（ids 去重保序；1–500 个；空→422）。
行为：按 ids 锁行（`FinanceOrder` `FOR UPDATE`，按 id 升序避免死锁）；不存在的 id → 404 `AppError("财务订单不存在", code=40401)`（或 422? 统一 404）；对每个：
- 已在目标状态：跳过，reason `"已标记，无需重复处理"` / `"未标记，无需重复处理"`；
- `disbursed and payable_out <= 0`：跳过，reason `"员工应付已结清，不可变更垫付补贴"`；
- 否则更新 `advance_subsidy`、`advance_subsidy_updated_at=now`、`..._by/name`；按 §4 重算；记录 changed（含新补贴、应付合计/未付、到期日、state/note、is_estimate=not disbursed）；写审计 `finance.advance_subsidy.update`（每个 changed 一条；object_type="finance_order"、object_id、object_name=finance_no、before/after 含 advance_subsidy、subsidy_amount、payable_total、payable_out、payable_due_date、reason）。
- 提交后返回 `FinanceAdvanceSubsidyResponse`：`{mode, changed_count, skipped_count, delta_total, changed:[FinanceAdvanceChangedItem], skipped:[FinanceAdvanceSkippedItem]}`；`delta_total` 有符号（mark 正、unmark 负；如 mark 600.00、unmark -600.00）。`changed`: `{finance_order_id, finance_no, advance_subsidy, subsidy_amount, payable_total, payable_out, payable_due_date, is_estimate, payable_state, payable_note}`。`skipped`: `{finance_order_id, finance_no, reason}`。
- 已放款但无到期日（异常数据）：payable_due_date null、state 按 §4.4。

### 5.5 `POST /finance/orders/{finance_order_id}/receipts`

`multipart/form-data`：`item_keys`（可重复 form 字段，string[]，至少 1 个；或可接受逗号分隔单字段？**实现约定：重复 form 字段 `item_keys=company_sub&item_keys=...`，FastAPI `item_keys: Annotated[list[str], Form()]`**）；`received_date`（date，必填，`<= today_shanghai()`，否则 422 `fieldErrors.received_date="到账日期不能晚于今天"`）；`remark`（可选 str，trim，max 200）；`voucher`（可选 UploadFile，pdf/jpg/jpeg/png/webp，≤10MB，文件头校验；错误 `fieldErrors.voucher`）。
行为：锁财务订单；不存在 404；未放款 → 409 `AppError("订单未放款，暂不能登记回款", code=40941)`；应收已结清 → 409 `AppError("本单应收已结清", code=40942)`；`item_keys` 去重后必须均为当前未结结算项（未知/重复/已结清 → 422 `fieldErrors.item_keys="请选择本次结清的应收结算项"` 或已结清 409 `"部分结算项已结清，请刷新后重试"` — 约定：已结清项→409 code 40943；未知 key→422 `fieldErrors.item_keys="所选应收结算项不存在"`；空→422 `fieldErrors.item_keys="请选择本次结清的应收结算项"`）。金额 = 所选各项 `total` 之和；生成 `finance_receipts`（receipt_no 按 §2.2 回填）与逐项 `finance_receivable_settlements`（amount=item.total）。写审计 `finance.receipt.create`（after：receipt_no, amount, item_keys/item amounts, received_date）。提交并返回最新 `FinanceOrderDetailResponse`（HTTP 201）。
并发：两请求同时结清同一项，后者在行锁释放后重读已结清 → 40943；不得重复插入。

### 5.6 `POST /finance/orders/{finance_order_id}/payments`

`multipart/form-data`：`amount`（Decimal，必填，>0，≤2 位小数）；`paid_date`（date，必填，`<= today_shanghai()`，否则 422 `fieldErrors.paid_date="付款日期不能晚于今天"`）；`remark`（可选 ≤200）；`voucher`（可选，规则同 §5.5）。
校验与错误：未放款 → 409 `"订单未放款，暂不能登记付款"` code 40944；应付已结清 → 409 `"本单应付已结清"` code 40945；金额解析/格式（>=0、2 位小数）由 Pydantic/服务校验，中文提示（`"请输入正确的积分数值（最多两位小数）"`）；`amount<=0` → 422 `fieldErrors.amount="本次付款积分需大于 0"`；`amount > payable_out` → 422 `fieldErrors.amount=f"本次付款不能超过未付积分 {fmt(out)} 积分"`；或 409 并发（`"付款金额超过未付积分，请刷新后重试"`）。
行为：锁行；插入 `finance_payments`（payment_no 回填）；审计 `finance.payment.create`（after：payment_no, amount, paid_date, remaining）；提交并返回最新 `FinanceOrderDetailResponse`（HTTP 201）。付款不分配到政策项。

### 5.7 `GET /finance/orders/export`

Query：同 5.1 过滤参数（`tab,q,bank_id,risk,cost,advance`）+ `scope: Literal["filtered","selected"]="filtered"` + `ids: str|None`（逗号分隔正整数；selected 时必填、去重；非法/空→422；含不存在 id→422 `"包含不存在的财务订单"`）。
- filtered：按当前筛选导出全部命中（不分页、忽略 page/page_size），顺序同列表；selected：导出给定 ids（顺序按列表默认排序，忽略筛选）。
- 无数据→422 `AppError("没有可导出的财务订单", code=42251, status_code=422)`。
- 生成 `.xlsx`（openpyxl，内存 BytesIO）：
  - 文件名：filtered `财务订单_{YYYYMMDD}.xlsx`；selected `财务订单_已选{N}单_{YYYYMMDD}.xlsx`（N=实际导出张数；日期=导出日 `today_shanghai()`）。
  - 表名「财务订单」；第 1 行分组表头（合并单元格）：A–I「订单信息」、J–M「对银行应收（积分）」、N–S「对员工应付（积分）」、T–U「成本（不计入应收应付）」；第 2 行列头（21 列，顺序固定）：
    `财务订单号, 按揭订单号, 客户姓名, 签单机构, 签单日期, 放款日期, 放款商贷额（元）, 销售人, 财务订单状态, 应收合计（积分）, 已收合计（积分）, 未收合计（积分）, 应收到期日, 应付合计（积分）, 已付合计（积分）, 未付合计（积分）, 是否垫付, 垫付补贴（积分）, 应付到期日, 成本金额（元）, 成本备注`
  - 数据从第 3 行起，一行一单：金额列写数值（float/Decimal 2 位；Excel number_format `#,##0.00`）；日期写 `YYYY-MM-DD` 字符串；空值写 `""`；是否垫付 `是/否`；状态中文 label；签单机构= institution_name；客户姓名/销售人缺失写 `""`；待放款：放款日期/放款商贷额/应收到期日/应付到期日留空，应收/应付列填签单预估，已收/已付填 0.00，未收/未付=合计，垫付补贴填当前已计入（含预估，如已标记）；成本金额数值、成本备注文本。
  - 样式：表头加粗、浅灰填充、列宽适配（如财务订单号 22、机构 28、状态 12、成本备注 28）、冻结窗格 A3；仅此表。
  - Response：`StreamingResponse`/`Response`，`Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`，`Content-Disposition: attachment; filename="finance_orders.xlsx"; filename*=UTF-8''{quote(中文文件名)}`。
  - 审计 `finance.order.export`：detail_summary 如 `"导出财务订单 N 张（当前筛选/已选）"`、object_name=filename、after 含 count/scope/filters；写审计后提交（导出无业务写入）。`GET` 导出不改数据。

### 5.8 `GET /finance/orders/{finance_order_id}/export`

不存在→404。仅导出本单 21 列（同 §5.7 格式、单行）；文件名 `{finance_no}_订单明细_{YYYYMMDD}.xlsx`；审计 `finance.order.export`（object_type="finance_order"、object_id、object_name=finance_no/filename、detail_summary=`导出订单明细 {finance_no}`）。响应同上。

### 5.9 `GET /finance/settlements/bank`

无 query。响应 `FinanceBankSettlementsResponse {stats, groups}`；字段定义见 §4.5/4.6 与下述（全部按 §3 排序）。
`FinanceBankSettlementStats`：`receivable_total, receivable_paid, receivable_out: Decimal; institution_count, disbursed_order_count, paid_pct, receipt_count, pending_count, institutions_with_out, overdue_institution_count: int; pending_receivable_total: Decimal`。
`FinanceBankSettlementGroup`：`branch_id: int|None; institution_name: str; bank_id: int|None; bank_name: str|None; disbursed_order_count: int; pending_order_count: int; receivable_total, receivable_paid, receivable_out: Decimal; receipt_count: int; receipts: [FinanceBankReceipt]; orders: [FinanceBankSettlementOrder]; pending_receivable_total: Decimal; overdue_count: int; soon_count: int; due_state: "over"|"soon"|"none"; due_main: str; due_sub: str`。
`FinanceBankReceipt`：`id, receipt_no: str; date: date; amount: Decimal; finance_order_id: int; finance_no: str; client_name: str|None; channel: str; operator_name: str|None`。
`FinanceBankSettlementOrder`：`finance_order_id: int; finance_no: str; order_no: str; client_name: str|None; sign_date: date|None; disbursement_date: date|None; receivable_total, receivable_paid, receivable_out: Decimal; state: FinanceDueState; note: str; due_date: date|None`。
无任何财务订单→`groups=[]`、各统计为 0。

### 5.10 `GET /finance/settlements/employees`

无 query。响应 `FinanceEmployeeSettlementsResponse {stats, groups}`：
`FinanceEmployeeSettlementStats`：`payable_total, payable_paid, payable_out: Decimal; overdue_amount: Decimal; employee_count, disbursed_order_count, paid_pct, payment_count, employees_with_out, unpaid_order_count, overdue_employee_count, overdue_order_count: int; overdue_earliest_due: date|None`。
`FinanceEmployeeSettlementGroup`：`employee_key: str; employee_id: int|None; employee_name: str; initial: str; disbursed_order_count: int; pending_order_count: int; payable_total, payable_paid, payable_out: Decimal; payment_count: int; payments: [FinanceEmployeePayment]; orders: [FinanceEmployeeSettlementOrder]; pending_payable_total: Decimal; overdue_count: int; soon_count: int; due_state: "over"|"soon"|"none"; due_main: str; due_sub: str`。
`FinanceEmployeePayment`：`id: int; payment_no: str; date: date; amount: Decimal; finance_order_id: int; finance_no: str; channel: str; operator_name: str|None`。
`FinanceEmployeeSettlementOrder`：`finance_order_id: int; finance_no: str; order_no: str; client_name: str|None; institution_name: str; sign_date: date|None; disbursement_date: date|None; payable_total, payable_paid, payable_out: Decimal; advance_subsidy: bool; advance_subsidy_amount: Decimal; state: FinanceDueState; note: str; due_date: date|None`。
无任何财务订单→`groups=[]`、各统计为 0。

### 5.11 提醒

- `GET /finance/reminders` → `FinanceRemindersResponse {today: date, settings: FinanceReminderSettings, stats: FinanceReminderStats, items: [FinanceReminderItem]}`。
  - `FinanceReminderSettings`：`employee_non_advance_days: int; employee_advance_days: int; advance_subsidy_rate: Decimal; updated_by_name: str|None; updated_at: datetime|None; branches: [FinanceBranchReminderSetting{branch_id:int; institution_name:str; days:int; is_custom:bool}]`。
  - `FinanceReminderStats`：`total_count, payable_count, receivable_count, overdue_count, soon_count: int; overdue_amount, soon_amount: Decimal; overdue_earliest_due, soon_nearest_due: date|None; overdue_earliest_days, soon_nearest_days: int|None`。
  - `FinanceReminderItem`：`key: str; kind: "payable"|"receivable"; kind_label: str; finance_order_id: int; finance_no: str; order_no: str; client_name: str|None; party_name: str; institution_name: str; due_date: date; due_short: str; days: int; state: "over"|"soon"; note: str; outstanding: Decimal; action_label: str; action_href: str`。
- `GET /finance/reminders/summary` → `FinanceReminderSummary {reminder_count: int; overdue_count: int; soon_count: int}`（与 GET reminders 的 stats 同源；仅财务/管理员可调，其他 403）。
- `PUT /finance/reminders/settings` Body `FinanceReminderSettingsUpdate`：
  ```json
  {"employee_non_advance_days": 60, "employee_advance_days": 90, "branches": [{"branch_id": 1, "days": 90}]}
  ```
  - `employee_non_advance_days`、`employee_advance_days`：int 1–180（必填）；`branches`：list max 200，可空；每项 `branch_id` 必须为存在的 `bank_branches.id`，`days` int 1–180；重复 branch_id → 422 `fieldErrors.branches="同一机构不能重复设置"`；不存在机构 → 422 `fieldErrors.branches="机构不存在"`。
  - 行为：upsert `finance_settings`(id=1) 与提供的机构设置；`advance_subsidy_rate` 不变（默认 0.3，无 UI 修改）；写审计 `finance.reminder.settings.update`（before/after：两档天数与 branches 天数字典）；提交。
  - 响应：重新计算的 `FinanceRemindersResponse`（含新 settings 的 `updated_by_name`/`updated_at`、新到期日/列表/统计）。HTTP 200。
  - Pydantic 校验失败的 422 统一中文 `fieldErrors`（键 `employee_non_advance_days` / `employee_advance_days` / `branches`）；字段超界文案如「请输入 1–180 的整数天数」。

## 6. 权限、审计与附件

- 权限：所有 `/finance/*` 依赖 `require_permission("finance.order.view")`；403 `code=40301` 沿用现有。财务角色（`finance`，默认含该键）与管理员可用；`operations`/`sales` 不可用（即使其可看按揭订单）。2026-12-16 体验修复：移除 `OPERATIONS_DEFAULTS` 中的 `finance.order.view` 并用迁移 `20261216_0027` 回收既有内置 operations 授权（见 §9）；权限键定义/可授予项/矩阵结构不变。
- 审计新增 `app/core/audit_actions.py`（module 均为「财务订单」）：
  - `finance.order.export`：label「导出财务订单」，sensitive=false
  - `finance.receipt.create`：label「登记银行回款」
  - `finance.payment.create`：label「登记员工付款」
  - `finance.advance_subsidy.update`：label「变更垫付补贴」
  - `finance.reminder.settings.update`：label「保存到期提醒规则」
  - 保留既有 `finance.payment.import`、`finance.statement.export` 不动（本期不使用）。
  - `AUDIT_ACTIONS` 现状测试（`test_audit.py` 动态数量）应随新增自动适配；模块下拉仍包含「财务订单」。
- 附件（凭证/附件）：可选取；允许 `pdf/jpg/jpeg/png/webp`，≤10MB，扩展名 + 文件头校验（沿用订单附件 `ALLOWED_TYPES`/magic 口径）；存储沿用本地磁盘/OSS 切换（新增 `app/services/finance/storage.py` 或复用 `attachment_storage` 的本地/OSS 逻辑；本地写 `order_attachment_dir/finance/` 下，OSS key 前缀 `finance-attachments/`，不改变既有订单附件 key/目录/行为）。上传失败返回 503「附件存储暂时不可用」；业务失败不得留下 DB 记录。保存 `voucher_storage/key/name`（name 清洗后 ≤120）。不做凭证下载/预览接口（本期无入口）。
- 写操作失败不写审计；成功写审计与业务同事务提交（导出审计在生成成功后写）。

## 7. 测试要求（`backend/tests/test_finance.py`，必要时拆 `test_finance_export.py`）

测试数据全部虚构（假姓名/假机构/假金额），复用现有 `client`/`db` fixtures，自建银行/机构/政策/订单/财务订单（建议直接 ORM 造数并设置所需字段；不要依赖演示库）。至少覆盖：

1. **计算口径**：按 §4 示例构造订单（组合贷；放款商贷 2,750,000、签单商贷 2,800,000；公司端 1.8/0.8/0.4‰ + 阶段 1,050 + 特别 500；销售对公 2.5‰ + 阶段 1,000 + 特别 350）；校验应收 9,800、应付 8,350→8,225、重算 -125、垫付 +825、应付 9,050、构成 6,875/1,000/350/825、`paid_pct` 等；再覆盖纯公积金（base 0）、缺 snapshot、历史对公补贴旧单、比例型阶段/特别。
2. **列表/筛选/分页**：tab 计数、搜索（订单号/客户/销售/机构）、bank_id、risk（over/soon/clear）、cost（含负数成本）、advance、分页 total/page 与默认排序；`selectable-ids` 与结清/待放款规则；未授权 403。
3. **详情**：字段、结算项、`due_label`、时间线、摘录、records（单笔回款+付款合并排序）。
4. **垫付批量**：mark 成功（重算应付/到期日、银行应收不变、delta、审计）；重复 mark 跳过；unmark 恢复；已结清跳过；待放款 mark 按签单商贷预估、`is_estimate=true`、due_date null；空 ids/非法 mode 422；不存在 id 404；无权限 403。
5. **回款登记**：选 1 项/多项整项结清；金额=所选合计；部分/全部结清与提醒减少；重复结清 409、未知 item 422、空 422、未放款 409、已结清 409、未来日期 422；并发/幂等（可用两次顺序请求模拟）；凭证上传（可选；错误类型/超限 422）；审计。
6. **员工付款**：部分/全部付清、超付 422、0/负/3 位小数 422、未放款 409、已付清 409；到期提醒与员工结算同步；审计。
7. **结算汇总**：银行/员工 stats/groups/明细/排序/合计；与列表/详情同源一致（金额对平）。
8. **提醒**：初始 60/90/90 的 items/stats 排序与金额；保存设置（含部分机构）→ 重算到期日、items/stats、铃铛 summary；非法天数（0/181/非整数）422 中文 fieldErrors；重复 branch_id/不存在 branch 422；已结清项不受影响；未放款不进提醒；无设置时默认；审计。
9. **导出**：筛选导出与已选导出、详情导出：用 openpyxl 打开校验 21 列表头/分组、行数、金额/单位/日期/空值/成本/是否垫付、文件名（Content-Disposition 含编码）；空结果/非法 ids 422；未授权 403；审计记录。
10. **回归**：既有 `test_orders` 等通过；确认既有表/接口无变化。

## 8. 待确认 / 假设（不猜测，按此实现并记录）

1. 未放款订单是否允许登记回款/付款：设计稿仅展示已放款操作且未放款不计入已确定应收应付/KPI/提醒；本期**阻断**（409），如需预付/预收另行确认。
2. 财务订单总览默认排序：本期 `finance_orders.id DESC`（创建倒序）；设计稿为手工示例顺序。
3. 垫付补贴率 0.3‰：本期作为后端配置默认值（`finance_settings.advance_subsidy_rate`，无 UI 修改）；调率是否追溯存量订单待确认。
4. 标记/取消垫付时限：不做时间限制（Base §7.1.1 仍待确认）；已结清/已付清不可变更（D4）。
5. 管理员改删已录入收付款：无（D6）。
6. 回款导入、其余导出：不做（D3/D5）。
7. 员工付款/银行到账渠道：只记录系统来源（`订单详情 · 单笔登记`），不采集付款方式/账户/流水号（设计稿无输入）。
8. 单笔回款的凭证上传文件仅保存，不提供下载（设计稿无入口）。

## 9. 实施记录

- 2026-12-16：按用户确认 D1–D6 新增本后端接口需求；本期范围为财务订单/详情/批量垫付/单笔收付款/结算汇总/到期提醒与配置/21 列导出；回款导入与其余导出暂不做。
- 2026-12-16（全角色体验修复 P1-01）：发现 `OPERATIONS_DEFAULTS` 仍含 `finance.order.view`，导致跟单人（运营）账号（如 `linwq`）可进入财务模块并看到写入口，与 §6「`operations`/`sales` 不可用」及 048 D1「财务与管理员可用」冲突；旧 `docs/Done/003` 角色矩阵已归档，不作约束。按 §6 口径修正：`OPERATIONS_DEFAULTS` 移除该键（26→25），新增幂等迁移 `20261216_0027_operations_finance_access` 回收 built-in `operations` 既有授权；`finance`/`admin` 默认不变，权限键定义与 42 项可授予项不变（`finance.order.view` 仍可由管理员显式授予自定义角色）。回归见 `backend/tests/test_roles.py`、`backend/tests/test_finance_access.py` 与 [体验报告修复验证](../evidence/REPORT-20261216-full-experience-fix.md)。

## 10. 实施结果与契约补充（2026-12-16）

### 10.1 落地文件与验证

- 新增：`backend/app/models/finance.py`（5 张新表）、`backend/app/schemas/{finance,finance_types,finance_requests,finance_settlements}.py`（按 >500 行拆；`from app.schemas.finance import ...` 契约名全部再导出不变）、`backend/app/services/finance/`（`calc.py` / `calc_items.py` / `common.py` / `orders.py` / `views.py` / `writes.py` / `settlements.py` / `reminders.py` / `export.py` / `storage.py`）、`backend/app/api/routes/finance.py`（13 端点）、`backend/alembic/versions/20261216_0026_finance_orders.py`、`backend/tests/test_finance.py`、`backend/tests/test_finance_export.py`。
- 修改：`models/order.py`（FinanceOrder 仅新增 4 列 + index）、`models/__init__.py`、`api/router.py`、`core/audit_actions.py`（新增 5 动作）、`core/config.py`（`finance_voucher_max_bytes=10MB`）、`tests/conftest.py`（清理表补充）、`pyproject.toml` / `uv.lock`（`openpyxl>=3.1.5`）、生成的 `frontend/src/types/api.ts` / `miniapp/types/api.d.ts`。
- 验证：全量 `uv run pytest -q` → **426 passed, 1 skipped**（新增 19 个财务测试全通过；既有断言零修改）；`ruff check .` → All checks passed；`ruff format --check .` → 212 files already formatted；`./scripts/gen-api.sh` 生成前后哈希一致（NO_DRIFT）；迁移 0026 重复 `upgrade` 幂等验证通过，`alembic current = 20261216_0026 (head)`。
- 真实接口冒烟（本地 8000，开发库后以快照恢复）：批量 mark/unmark、回款登记与重复结算 409、付款与超付 422、导出 `.xlsx`、提醒设置保存/非法 422、结算汇总均符合契约。

### 10.2 实现中补充/明确的契约（不改变 049 主口径）

1. **筛选枚举**：`FinanceAdvanceFilter = "all"|"marked"|"unmarked"`（已回写 §5.1）；`FinanceOrderTabItem`、`FinanceBranchReminderSetting`、`FinanceBranchReminderUpdate` 为最终生成类型名。
2. **分档政策**：`policy_snapshot.matched_tier` 中非空的 `company_*_rate` 优先于版本级费率（否则回退顶层），与既有销售政策取档口径一致；缺失 `policy_snapshot` 时应收为 0、无结算项、`snapshot_missing=true`。
3. **应付构成**：`stage`/`special` 始终返回；未配置时 `included=false`、`amount=0.00`、`formula="未配置"`。`base` 项吸收逐项舍入分差，保证构成合计严格等于 `payable_total`；`payable_total = policy_total + advance_subsidy_amount`。
4. **`recalc_note` 兜底**：`sign_estimate_total` 缺失时为「签单预估不可计算，当前销售政策合计 X 积分。」+ 垫付说明；已放款且有签单预估时按 §5.3 模板生成（delta=0 用「重算无差额」）。
5. **单号**：`receipt_no = RC-{received_date:%Y%m%d}-{id:04d}`、`payment_no = PAY-{paid_date:%Y%m%d}-{id:04d}`（先取序列值再插入回填）。
6. **导出审计与文件名**：`finance.order.export`；列表导出 `object_name=filename`，详情导出 `object_name=finance_no`、filename 记入 after；ASCII fallback 为 `finance_orders_selected.xlsx` / `finance_order_detail.xlsx`，UTF-8 `filename*` 严格按 §5.7/§5.8。
7. **已结清订单到期日**：`*_due_date` 仍按 `D0 + 当前配置天数` 派生（无快照列），但状态/`due_label`/提醒队列保持已结清，保存提醒设置不改变已结清项。
8. **提醒机构范围**：`settings.branches` 仅返回仍存在于 `bank_branches` 的机构（悬空 branch_id 的历史订单按默认 90 天计算、不提供单独覆盖）；`PUT` 仍校验机构存在。修复了初始实现将悬空机构返回导致「按 GET 分支原样保存必失败」的联调缺陷，并补测试。
9. **并发失败兜底**：顺序重复回款 → 40943（全结清则 40942）；重复付款或已付清 → 40945；部分已付后再超付按锁后最新余额 422 并带中文 `fieldErrors.amount`；保留码 40946 在行锁下不触发。
10. **业务错误码**：40401 订单不存在；40941–40945 未放款/已结清/结算项已结清/付款未放款/应付已结清；幂等同键不同体 40935、同键处理中 40934（详见 §10.8）；42251 导出空结果；42252 凭证校验；42253 表单/日期/金额/超付校验；42254 导出 ids 非法/不存在；42255 提醒机构重复/不存在；全局 413 请求体过大 `41300`；50301 存储不可用。
11. **重试/幂等说明**：PC 收付款写接口 `POST /finance/orders/{id}/receipts|payments` 支持可选 `Idempotency-Key` 请求头（会话 Cookie 或 Bearer 均可；同键同路径且请求体指纹相同成功回放首次 201 响应，同键不同请求体返回 409 `40935`，同键同体并发返回 409 `40934`，`Idempotency-Key` 超过 128 字符返回 422 `42201`；不带头时维持原行为；详见 §10.8）。其它写接口仍通过行锁 + 状态检查防重（重复成功结算项返回 409、重复同值垫付标记返回 0 changed + skipped）。前端同一表单内容的重试复用同键、任一字段变化换键，40934 不报错不刷新；40935 走通用中文错误提示（如需自动刷新/换键另议）。
12. **未覆盖限制**：真实 OSS 分支未连真实桶；真实并发事务未自动化（顺序重复请求模拟）；迁移 `downgrade` 未在开发库执行；测试文件沿用仓库既有大测试文件惯例（应用源码全部 ≤500 行/文件）。

### 10.3 验收清单（对应 §7）

- [x] 计算口径（含组合贷示例、纯公积金、缺 snapshot、历史对公补贴、比例型阶段/特别、分档费率优先）
- [x] 列表/筛选/分页/搜索/selectable-ids/权限 403
- [x] 详情字段/结算项/到期文案/时间线/摘录/records 合并排序
- [x] 批量垫付 mark/unmark/跳过/待放款预估/审计/错误与权限
- [x] 回款登记（单项/多项/部分/全部/重复 409/未知 422/未放款 409/已结清 409/未来日期/凭证/审计/并发重复）
- [x] 员工付款（部分/全部/超付/0/负数/3 位小数/未放款/已付清/凭证/审计）
- [x] 银行/员工结算 stats/groups/明细/排序/合计与列表同源
- [x] 到期提醒 items/stats/排序；设置保存重算/默认/非法/重复机构/悬空机构/审计；已结清不受影响
- [x] 导出 filtered/selected/detail 21 列与文件名/空结果/非法 ids/权限/审计
- [x] 既有测试回归；生成类型无漂移；迁移幂等

### 10.4 迭代后审查修复与补充（2026-12-16）

> 完整问题清单、证据与提交见 [REPORT-20261216-post-iteration-review](../evidence/REPORT-20261216-post-iteration-review.md)。本节仅记录对契约/实现的补充，不改变 §4–§5 主口径。

1. **签单预估同口径**：`calc_items._sign_estimate` 改为 base/legacy/stage/special 原始分项求和后一次 `q2`，与签单落库 `sales_policy._compute_policy_total` 同口径；比例型阶段/特别 + 非整万分位基数不再在详情出现 0.01 元重算伪差。
2. **取消垫付补贴超付保护**：`unmark` 时若取消后应付合计低于已付（`payable_paid > payable_total − advance_subsidy_amount`）则跳过不变更，`skipped.reason="取消后员工应付将低于已付积分，不可取消垫付补贴"`，不写字段/审计；已付恰等于取消后应付时允许取消；已结清/已付清（`payable_out <= 0`）仍按 §5.4 原规则跳过。
3. **悬空机构与历史缺 side**：订单 `branch_id` 不在 `bank_branches` 时回款提醒天数无视孤立设置行、按默认 90 天；`sales_policy_side` 缺失的历史单统一按「对公」口径（`policy_text` 与基础项名称一致）。
4. **输入边界**：路径 `{finance_order_id}`（详情/详情导出/收付款登记）与 `POST /orders/advance-subsidy` 的 `ids` 为非正整数或超过 PostgreSQL int4 上限（`1..2147483647`）时按不存在 → 404 `40401`，不产生 500、不写库；`PUT /reminders/settings` 的 `branches[].branch_id` 越界 → 422 `fieldErrors.branches="机构不存在"`；导出 `ids` 单 token 超过 10 位数字 → 422 `42254`「导出订单参数不正确」。回款/付款 `remark` 不再由路由按原始长度限制，统一由 Service trim 后判 200（超长 422 `42253 fieldErrors.remark`；原始超长但 trim 后合法可提交）。
5. **导出安全**：所有文本单元格强制文本类型（`data_type="s"`），`=` 开头客户姓名/销售人/成本备注不再写成公式（防公式注入）；写入前清除 XML 1.0 非法控制字符；表头/数值列/审计与文件名口径不变。
6. **凭证存储**：取号先于落盘且整体置于事务 try 内；任一失败回滚并清理已落盘凭证（含写审计失败）；本地写入改临时文件 + `replace` 原子落位；超长文件名保留扩展名截断至 ≤120。
7. **提醒设置并发与类型**：保存前取事务级 `pg_advisory_xact_lock` 串行化首次保存（`finance_settings` 无行时 `FOR UPDATE` 无法互斥两个 INSERT）；`_settings_response` 补 `FinanceData` 参数注解。
8. **历史对公补贴兼容**：既有算法/归档列不改；新签单清空 `sales_pub_subsidy*`，旧单放款沿用历史费率（`compute_legacy_sales_policy_amount`），PC/小程序只读标注「历史对公补贴」；改派后回到 sign 重签的旧单在重签提交时按新单清空历史补贴并重算。
9. **回归覆盖**：新增 `backend/tests/test_finance_review_calc.py`（7 例）、`test_finance_review_writes.py`（11 例）；全量 461 passed / 1 skipped；OpenAPI 重新生成后 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts` 无漂移（remark 的 OpenAPI `maxLength` 移除不影响 TS 类型）。

### 10.5 最近 6 小时提交复审补充（2026-12-16，第二轮）

> 完整问题清单、证据与提交见 [第二轮复审报告](../evidence/REPORT-20261216-post-iteration-review-round2.md)。以下仅记录契约/实现口径补充。

1. **悬空机构/银行 id 不下发**：`calc._resolve_institution` 仅在 `bank_branches`/`banks` 真实行存在时下发 `branch_id`/`bank_id`；历史展示名 `institution_name`、悬空机构默认 90 天与按展示名并组保持不变；`bank_options` 与 `?bank_id=` 不再命中已删除银行。无 branch 行且无名称快照的订单统一归入 `branch_id/bank_id/bank_name=None` 的「未登记机构」组。
2. **导出文本清洗**：`_ILLEGAL_XML_CHARS_RE` 除 C0 控制字符外同时清除 XML 1.0 禁止的 `U+FFFE`/`U+FFFF`，避免 200 返回 Excel/openpyxl 无法解析的 `.xlsx`；`data_type="s"`、21 列与审计口径不变。
3. **付款金额格式**：`_parse_amount` 仅接受 trim 后普通小数或规范千分位（`,` 或单个空格分组，1–3 位 + 若干 3 位），不接收 `+`；`1,2,3`/`1 2 3`/`1 0 0`/`1,000 000.00` 等 422 `42253 fieldErrors.amount`，不再静默改写为另一金额。前端 `sanitizeAmountInput`/`checkAmount` 同口径并支持全角数字/小数点归一。
4. **备注 NUL**：`remark` trim 后除 ≤200 校验外显式拒绝 `\x00`（PostgreSQL text 不接受），返回 422 `42253 fieldErrors.remark="备注包含不支持的字符"`，不写库/不落凭证/不写审计；校验先于凭证读取落盘。
5. **订单分页超大 page**：`page` 计算 OFFSET 超出 PostgreSQL BIGINT 时返回空页 200（保留正确 `total`/`page`），不产生 500。`/orders` 相关 int4 越界守卫与 `approval_bank_branch_id` 上限见 046。
6. **测试与契约**：财务后端新增 `test_finance_review2_calc.py`（4 例）、`test_finance_review2_writes.py`（3 例），全量 477 passed；前端 `finance-format.test.ts`（5 例）；OpenAPI/双端生成类型 NO_DRIFT。

### 10.6 最近 5 小时提交第三轮审查修复补充（2026-12-16）

> 完整问题清单、证据与提交见 [第三轮复审报告](../evidence/REPORT-20261216-post-iteration-review-round3.md)。以下仅记录对契约/实现口径的补充。

1. **已取消订单不进入财务口径**：订单在「改派通过 → 待重签（sign）」窗口被取消后，`FinanceOrder` 行保留供审计追溯，但列表、可处理 ID、详情、详情导出、银行/员工结算、提醒与提醒规则机构均排除 `stage='cancelled'` 的订单；收付款/垫付写接口与详情导出对该类财务单统一返回 404 `40401`，不写库/不写审计。
2. **收付款可选幂等**：幂等中间件扩展财务收付款路径（会话 Cookie 优先、无 Cookie 回退 Bearer），`Idempotency-Key` 作用域为「token + 方法 + 路径（含订单 id）+ key + 请求体指纹（§10.8）」，成功响应存 JSON 并回放，同键同体并发 409 `40934`，同键不同体 409 `40935`，失败清理占位；`/orders*` 既有 Bearer 行为不变。前端付款/回款请求按表单内容生成 UUID 键（内容不变的重试复用，字段变化换键），40934 静默等待首个请求完成。
3. **来源校验与错误契约**：只要请求携带会话 Cookie，写请求一律校验 Origin/Referer 同源（同时带任意 `Authorization: Bearer` 不再跳过）；Starlette 解析 multipart 失败的 400 英文原文映射为中文统一文案（仍保留 400 状态与 `code≠0`）。
4. **输入边界**：导出 `ids` 仅接受 ASCII 数字（`1٢` 等混合数字 422 `42254`）；回款 `item_keys` 保序去重改为 O(n)。
5. **订单侧同批修复**：多角色销售仅叠加无关角色时仍按 sales-only 脱敏/收窄；非全量角色的写操作增加数据范围校验（仅未分配/本人跟单，先于写入/审计），写响应统一 `sales_view_for_response`（`business_confirm` 保留 `order.case.update` 可代确认但范围外响应脱敏）；改派 422/404 `fieldErrors` 键统一为 `to_branch_id`/`to_officer_id`。
6. **前端收尾**：付款抽屉 409/422 刷新后按最新 `payable_out` 重置金额并清错误，已结清/未放款时只显示对应禁用态文案与按钮；回款抽屉 409 刷新成功后清旧错误；提醒规则非当前机构非法时在机构下拉/option/提示中明示；零数据空态区分「暂无」与筛选无结果；总览首屏服务端并行取 `selectable-ids` 并复用，未就绪时表头为中性加载态；导出 scope、批量 mode、组到期态、提醒类型复用生成类型派生；付款负数提示与后端统一；付款记录金额按红语义展示。

### 10.7 最近 24 小时提交第四轮审查修复补充（2026-12-17）

> 完整问题清单、证据与提交见 [第四轮审查报告](../evidence/REPORT-20261217-post-iteration-review.md)。以下仅记录对契约/实现口径的补充。

1. **提交后响应失败不重复入账**：回款/付款先在事务内组装详情响应并 `flush`，再 `commit`；响应组装失败整体回滚并清理凭证。幂等中间件对 5xx 仍清占位（重试安全，因为业务未提交）；成功响应存库后同键重放。
2. **幂等路径/会话/租约**：路径数字段归一（`/orders/01/...` 与 `/orders/1/...` 同 room）；回放前校验会话未撤销/未过期、用户 active、非强制改密、财务路径仍有 `finance.order.view`；in-flight 占位超过 120s 视为过期可重新占位；请求体指纹与严格校验见 §10.8。
3. **锁顺序**：财务写路径统一「父订单 `FOR UPDATE`（批量按 order id 升序）→ 财务单 `FOR UPDATE`（按 finance id 升序）」，并在锁内复核未取消，消除取消与垫付标记的 TOCTOU 及与改派/签单的死锁风险。
4. **未登记机构**：无现存 branch 且无名称快照的订单统一 `branch_id/bank_id/bank_name=None` + `institution_name="未登记机构"`，不再下发真实银行 id/名、不再进入银行筛选/选项。
5. **纯公积金分档政策**：政策基数为 0 时不按最低档金额匹配（取版本级摘要，分档无版本费率时按 0 占位），避免合法纯公积金订单因最低档 >0 被误拒；非零金额仍校验最低档。
6. **前端**：付款抽屉 409 后刷新失败进入冲突阻断态（禁用提交、隐藏成功预测、提供「刷新详情」）；40934 改为可见提示并刷新；员工结算明细到期列补 `MM-DD ·`；`FinanceMeter` 增加可访问名称；备注/凭证错误关联 `aria-describedby`；页签键盘 roving；批量弹层焦点回退。

### 10.8 第五轮残留问题修复补充（2026-12-17）

> 本轮针对第四轮审查 §8 列出的残留逐项复现、修复或给出量化结论；完整证据见 [残留修复报告](../evidence/REPORT-20261217-residual-fix.md)。本节记录契约补充。

1. **幂等请求体严格校验（迁移 0028）**：`idempotency_records` 新增 `request_hash VARCHAR(64) NULL`；指纹为 SHA-256(域前缀 + 规范化请求体)：JSON 按 `sort_keys`、紧凑分隔符、UTF-8 重编码（键序/空白/`\uXXXX` 转义等价；超大整数/过深嵌套解析失败回退原始字节）；`application/x-www-form-urlencoded` 按解码后的 `(name, value)` 排序；`multipart/form-data` 按文本字段 + `UploadFile` 文件名/声明类型/内容摘要排序（忽略 boundary；文件名与类型影响路由校验和落库名称，必须参与指纹）；其他/解析失败按原始字节。同键同体成功回放；同键不同体（已完成或处理中）返回 409 `40935`「幂等键已用于不同的请求内容，请更换新的幂等键后重试」；同键同体并发仍为 409 `40934`。`request_hash` 为 NULL 的历史记录无法校验内容，fail-closed 返回 409 `40935`（不误回放、不删除后重复入账），7 天保留期清理；处理中请求持 PostgreSQL 事务级 advisory lock，存活慢请求超过 120s 也不能被回收重试；进程崩溃/断开后锁自动释放，仅无主的过期占位可回收；`_save/_forget` 按占位主键 + request_hash + in-flight 围栏，旧请求不能写/删新占位。
2. **`Idempotency-Key` 长度边界**：写方法且命中 `/orders*` 或财务收付款路径时，strip 后非空且超过 128 字符返回 422 `42201`「Idempotency-Key 长度不能超过 128 个字符」，`fieldErrors["Idempotency-Key"]` 且 `detail[0].loc=["header","Idempotency-Key"]`；恰好 128 字符允许；空 key 按未携带处理；非幂等路径不校验。超长 key 不建占位、不落库。
3. **413 / 404 / 405 统一错误契约**：新增纯 ASGI `BodyLimitMiddleware` 替代 Starlette `max_body_size`，上限在 `create_app()` 一次性快照 `settings.order_attachment_max_bytes * 2`（与原行为一致）。`Content-Length` 预判与流式累计超限均返回 HTTP 413 `{"code":41300,"message":"请求体过大","request_id":...}` JSON（保留安全头/`X-Request-ID`），位于 CSRF 之后、幂等之前，不创建幂等占位；全局 404 → `{"code":40400,"message":"接口不存在"}`，405 → `{"code":40500,"message":"请求方法不被支持"}` 并保留 `Allow` 等 `exc.headers`；`test_health` 的 404 文案断言随本次用户要求更新（状态码/形状不变）。
4. **越界 int4 ID（银行/商户/信贷员域）**：路径 ID 越界（<1 或 >2147483647）按不存在返回对应域 404（40410/40411/40413/40421/40422）；列表/统计 ID 过滤越界按无命中（200 空列表/零统计，含 `branch_total`/导出 0 行），不绑定 int4 参数；请求体引用 ID 越界返回 422 + `fieldErrors.<field>`；同时修复 `sort_order` 上界与 `page=10**20` 的 BIGINT OFFSET 溢出（返回空页 200）。不改变 OpenAPI/生成类型。
5. **已签单合同价不变量**：`PATCH /orders/{id}/sales-fields` 仅对已签单（`order_no` 非空）且本次显式提交合同价的请求限制：null/0 → 422 `42232`「合同价必须大于 0」+ `fieldErrors.contract_amount`；低于现有贷款总额 → 422 `42234`（保留 `fieldErrors.loan_amount` 并同时挂 `contract_amount`）；低于已登记审批金额（`approval_result=approved`）→ 422 `42234`「审批金额不能大于合同价」+ `fieldErrors.contract_amount`/`approval_amount`。未签单仍按 032 §5.4 选填允许清空/置 0。这是防止破坏签单/审批口径的最小修复，**产品最终是否允许签单后修改合同价仍待裁决**；PC 审批页 `disbursement_condition` 已映射到放款条件控件（错误位/`aria-describedby`/聚焦/清除），小程序已把 `contract_amount`/`loan_amount` 错误映射到 `contract_wan`。
6. **财务全量加载性能**：1200 单基准复现全量内存计算风险；在不复制 `calc.py` 公式（C3）前提下完成增量优化：批量垫付按 ids 读明细与引用机构、`load_only` 列裁剪、`include_receipts`/`build_payable_items` 轻量模式（列表/全选/提醒/员工结算/导出跳过不用的回款行/应付分项），17 个接口响应逐字节一致；实测 1200 单场景列表/提醒/结算耗时下降约 6%–33%，批量垫付 20 单 SQL 行数 4292→179。**仍为 O(N) 全量读 pairs + 全量内存计算**（tabs/stats/bank_options/筛选/提醒依赖全量口径）；彻底消除需单独立项的汇总投影/带版本缓存，当前不复制公式、不改 schema。
7. **前端 a11y 与布局**：财务订单 tabs 补 `aria-controls="orders-list-panel"` 与 `tabpanel`/`aria-labelledby`（筛选/表格/空态/分页为受控区）；销售人分配 combobox 补 `aria-activedescendant`、ArrowUp/Down/Home/End、Enter 选 active、Escape 两段式关闭、hover/滚动/焦点归还；`FinanceMeter` 改原生 `<progress>`（无内联 style，CSS 语义变量样式）；根 layout `headers()`/`getCurrentUser()` 并行，提醒汇总用 Suspense 独立服务端组件 + `React cache()` 去重 + 3s 超时降级，不阻塞外壳（壳首字 1904ms→88ms，summary 延迟 1800ms 场景）；既有超长业务文件已拆分至 ≤500 行。
8. **2026-12-17 复审补修**：幂等租约增加数据库 advisory lock 与占位主键围栏；JSON/urlencoded 指纹解析降级捕获 `ValueError`/`RecursionError`；URL 路径仅归一 ASCII 数字；multipart 指纹纳入文件名与 part Content-Type；CORS 移到 CSRF/BodyLimit/Idempotency 外层（仍在 RequestContext/SecurityHeaders 内层），BodyLimit/Idempotency 直出 413/409 等响应与回放响应均能获得允许来源的 CORS 头，预检仍正常；机构自动 `sort_order=max+1` 同样校验 int4 上界，超限返回 422 `42201` `fieldErrors.sort_order` 而非 500；conftest 统一将幂等中间件 `SessionLocal` 指向测试引擎并在测试库创建唯一索引，使 CI 只设置 `TEST_DATABASE_URL` 时也不会误连 `.env` 开发库或缺失数据库。

## 11. 2026-12-17 展示单位变更

按 [050](050-合同价与贷款金额统一万元展示.md)，本文公式、说明和示例中的贷款本金/合同价展示统一为万元（最多 2 位小数去尾零）；`recalc_note`、应收/应付公式和到期说明中的本金改为万元文案。接口数值字段、计算、取整和校验仍按元，不改变契约结构。财务导出第 7 列改为「放款商贷额（万元）」，单元格仍为数值，存储原元值 ÷ 10000 的精确 Decimal，以 `#,##0.##` 显示；成本列与积分列不变。
