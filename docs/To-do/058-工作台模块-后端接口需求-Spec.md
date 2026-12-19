# 058 工作台模块后端接口需求 Spec

- 状态：🧪 验收中（2026-12-19 已实现并通过自动化验证，待业务验收；既有接口与计算不变）
- 日期：2026-12-19
- 关联：[057 工作台模块设计稿落地 Spec](057-工作台模块-设计稿落地-Spec.md) · [工作台交互设计稿](../../designs/workbench/project/canvas.json) · [业务规范](../Base/业务规范.md) · [项目基础信息](../Base/项目基础信息.md) §7.1 · [048 财务订单模块设计稿落地](048-财务订单模块-设计稿落地-Spec.md) · [046 按揭订单第二销售人与贡献比例](046-按揭订单第二销售人与贡献比例.md)
- 用途：为 [057](057-工作台模块-设计稿落地-Spec.md) 提供新增的工作台只读聚合接口与「工作台报单人分组」接口。**仅新增工作台域**，不改既有 `/api/v1/orders*`、`/api/v1/finance*` 等接口的路径、请求、响应、字段含义与计算口径，不改既有权限字典。
- 已授权：2026-12-19 用户确认「批准新增工作台只读接口，随本期落地」；并确认新增工作台专用报单人分组、工作台内弹窗由管理员/财务维护。新增只读接口与分组写接口均按本 Spec 实现，不得借机改其他模块。

## 1. 目标与硬边界

1. 工作台的日 / 周 / 月签单汇总、个人签单、银行签单、月度财务汇总全部由后端计算并返回，前端只格式化与展示，不在浏览器重算业务口径。
2. 工作台财务数据复用既有财务计算真源 `load_all_computed` / `ComputedOrder`，不得复制或另写应收、应付、垫付补贴公式；签单有效范围与分摊读取既有订单字段，不改变 `MortgageOrder` 既有字段语义。
3. 不新增业务权限键：财务查看与分组维护复用 `finance.order.view`（当前即管理员 / 财务）；运营的签单全量范围复用现有跟单身份判定 `can_access_ops_scope(current)`；其他登录用户（含销售）走本人范围。无新角色、无权限矩阵改动。
4. 只新增以下路由，前缀 `/api/v1/workbench`：`GET /signing`、`GET /finance`、`GET /groups`、`POST /groups`、`PATCH /groups/{group_id}`、`DELETE /groups/{group_id}`。不新增其他 workbench 写接口、导出接口或跨模块改动。

## 2. 已确认口径（用户 2026-12-19 回复）

| # | 决策 | 口径 |
|---|---|---|
| D1 | 后端范围 | 批准新增工作台只读汇总接口，并新增工作台专用分组；随本期一起落地；既有接口与计算逻辑不变。 |
| D2 | 报单人分组 | 新增工作台专用分组（非部门）；仅用于工作台展示；工作台内「管理分组」弹窗，管理员 / 财务可维护。一人最多一组；未入组显示「未分组」且进入合计。 |
| D3 | 个人签单归属 | **签单金额按销售人贡献比例拆分**：报单人取剩余，第二销售人取录入比例；**签单量只归报单人**（每单 1 单），第二销售人不计单量。 |
| D4 | 公司垫款 / 公司垫付 | 逐单判断：**已放款订单的银行应收尚未全部结清（`receivable_out > 0`）时，已结算给员工的金额（`payable_paid`）全额计入公司垫款；银行结清后该单移出**。按当前查询时点的数据计算，不追溯成历史月末快照。 |
| D5 | 每月垫款图 | 只展示 **公司垫款**（D4）的近 6 个月趋势；员工垫付补贴（Base 财务订单 `advance_subsidy` 的 0.3‰ 补贴）不进入公司垫款，不混加；员工垫付补贴仍只作为「含垫付补贴」计入员工应付及应付表。 |
| D6 | 财务月份 | 「本月」统一按 **签单日期** 归月，且只纳入已放款财务订单；未放款不计入已确定应收 / 应付 / 公司垫款。 |
| D7 | 权限 | 销售：仅本人签单；运营（跟单身份）：可看全量签单，不看财务情况；财务 / 管理员：可看全部与财务情况，并可维护分组。 |
| D8 | 月份切换 | 可切换历史月。当前月统计日 = `today_shanghai()`；历史月统计日 = 该月最后一天；本周 = 统计日所在周的周一至统计日；本月 / 当月 = 自然月 1 日至统计日。 |

### 2.1 术语（必须区分，不能混加）

- **公司垫款 / 公司垫付金额**：已放款财务订单中，银行应收尚未全部结清但已付给员工的积分金额；逐单取该单 `payable_paid`，不是净额、不是垫付补贴。字段名建议 `company_advance`，禁止复用 `advance_subsidy*` 字段承载。
- **员工垫付补贴**：Base 既有概念。财务订单标记 `finance_orders.advance_subsidy = true` 时，按放款商贷额 × 0.3‰（配置项）加计到员工应付的补贴（`ComputedOrder.advance_subsidy_amount`）；已包含在员工应付 `payable_total` 中，不计入绩效内佣。它不是公司垫款。工作台只沿用财务计算结果，不改 `advance_subsidy` 的标记、计算或付款逻辑。

## 3. 计算口径

所有业务日使用 `today_shanghai()`（Asia/Shanghai）。所有金额为 `Decimal`，接口以十进制字符串返回 2 位小数（`Numeric(14, 2)` 精度语义）；禁止浮点。`month` 查询参数格式 `YYYY-MM`，省略默认当前业务月；未来月份与非法格式返回 422 中文错误（`fieldErrors.month`）。

### 3.1 月份与统计日

- 当前月（`month == today.strftime("%Y-%m")`）：`as_of = today`。
- 历史月：`as_of = 该月最后一日`（如 2026-11 → 2026-11-30）。
- `day` 区间：`[as_of, as_of]`。
- `week` 区间：`[as_of 所在周的周一, as_of]`（ISO 周一为一周开始；历史月月末在周中时只到月末，不跨到下月）。
- `month` 区间：`[当月 1 日, as_of]`。
- 月份只影响统计窗口；越晚日期不在区间内，未来月份不允许。
- `available_months`：由有效签单订单的 `sign_date` 去重月份 + 当前月组成，降序（`YYYY-MM`）；用于前端月份选项。

### 3.2 签单口径（`GET /workbench/signing`）

- 有效签单订单：`MortgageOrder.sign_date IS NOT NULL`、`stage != "cancelled"`、`commercial_loan_amount IS NOT NULL AND >= 0`，业务口径沿用绩效有效订单（见 `docs/To-do/056`）。不要求已放款 / 业务确认；取消、重签等以当前 `stage` 为准（与现有绩效重算一致）。`sign_date` 为空的预约 / 未签单不计。
- 金额 = 订单 `commercial_loan_amount`（签单商贷额，人民币元）；不使用合同价、审批额、放款额或公积金。
- 单量 = 有效签单订单数（每单 1 单，不因拆分变化）。
- **销售人分摊（D3）**：对每笔有效签单订单：
  - 无第二销售人或比例为空 / 不在 `(0, 100)` → 报单人（`sales_id`）100%。
  - 有第二销售人（`secondary_sales_id`）与比例 `p%`：第二销售人金额 = `round_half_up(commercial_loan_amount × p / 100, 2)`（元，四舍五入到分）；报单人金额 = `commercial_loan_amount − 第二销售人金额`（报单人取尾差，保证两人合计严格等于订单金额）。比例按订单 `secondary_sales_contribution_percent` 原值读取，最多 2 位小数。
  - 签单量只计给报单人 `sales_id` 1 单；第二销售人该单签单量计 0。
  - 个人金额为上述分摊金额之和；公司 / 银行 / 趋势总额始终按整单金额，不因拆分变化。
- **人员范围（全量视角）**：`active 报单人候选`（`orders.sales_options_statement()`：在职且有 `order.appointment.create` 的用户）∪ 当前分组表全部成员 ∪ 所选月有报单人计数或分摊金额的用户。这样未签单的在职报单人也会以 0 展示、历史签单但不再在职的人仍出现、空组不丢人。
  - 缺少 `sales_id` 的有效订单：公司 / 银行 / 趋势仍计入；个人表增加一条 `user_id = null`、`name = "未归属"` 的虚拟行（归入「未分组」），保证个人金额、单量分别合计与总额一致。其余未归属 NULL 的边界同理。
  - 无第二销售人快照姓名但有 ID 时，从 `users.name` 取当前名；都缺失时用「未分配」；不暴露手机号等 PII。
- **分组**：按 `workbench_reporter_group_members.user_id`（一人最多一组）归属；无成员关系归「未分组」（虚拟组，`id = null`、`is_ungrouped = true`，排最后）。分组顺序 `sort_order ASC, id ASC`；分组只用于展示，跨组移动只影响工作台分组，不改订单 / 绩效 / 财务。
- **排序**：组内与「全部人员」均按 `month.amount DESC, month.count DESC, name ASC, user_id ASC`（虚拟未归属排对应组内最后）。
- **银行口径**：按订单签单机构归并（优先 `bank_branch_id`，缺失按 `bank_branch_name` 回退；展示名优先当前机构 / 银行名，缺失用订单快照 `bank_branch_name` / `bank_short_name` / `bank_full_name`，再缺「未归属机构」）。同一银行不同机构不合并；只返回当前统计窗口（day / week / month 任一）有有效签单的机构，确保周跨月时明细行可以加总得到周期合计。全量视角按整单计单量 / 金额；按 `month.amount DESC, month.count DESC, institution_name ASC, branch_id ASC` 排序。
- **趋势**：以所选月为最后一个月，向前共 6 个自然月（含所选月）；每项 `{month, count, amount}`，无数据月补 0 与 `"0.00"`。按每笔订单签单日期所在月归月；全量视角为整单总额。
- **权限与本人视角（`scope = self`）**：
  - 财务 / 管理员（`finance.order.view`）或运营（`can_access_ops_scope`）→ `scope = "full"`，看全部签单；否则 → `scope = "self"`。
  - `self` 时：`totals` / `trend` / `banks` / `people.all` 仅包含当前用户作为报单人或第二销售人的订单：金额取该用户分摊额，单量只取其作为 `sales_id` 的订单；`people.groups = []`、`show_groups = false`、`can_manage_groups = false`，个人行 `group_id/group_name` 为 null。银行表也只从该用户参与订单聚合；不得返回其他人员、全体排行或分组结构。
  - `can_manage_groups = full && finance.order.view`（只有财务 / 管理员）；运营 `full` 但不可维护。
- **环比、同比、转化率不返回**（设计稿没有，避免新增未定义指标）。

### 3.3 财务口径（`GET /workbench/finance`）

- 仅 `finance.order.view` 可调用；无权限统一 403（`code=40301`，中文 `无访问权限` 或与既有财务接口一致）。前端无权限不显示页签且不请求。
- 统计范围：调用 `load_all_computed(db)`，只取 `calc.disbursed == True` 且 `calc.order.sign_date` 在所选月内且不晚于统计日 `as_of`（按签单日期归月，D6；当前月不在今天之后取数）。`load_all_computed` 已排除已取消订单，不另写排除逻辑。未放款（pending）不计入任何财务合计 / 表格 / 公司垫款。
- **对银行应收**（按机构）：复用财务既有银行分组键（与 `finance.settlements.bank` 的 `_bank_group_key` 同一口径；若该函数未导出则抽公共 helper，不复制一套不同规则）。合计 `receivable_total`、`receivable_paid`、`receivable_out`；`paid_pct = round_half_up(paid / total × 100, 1)` 的十进制字符串（保留 1 位，如 `"67.4"`，总额 0 返回 `"0.0"`）；字段名统一 `total / paid / outstanding / paid_pct`，分别对应既有应收合计 / 已收 / 未收。按 `outstanding DESC, total DESC, institution_name ASC` 排序。返回所选月有已放款财务订单的机构。
- **对员工应付**（按个人）：按 `calc.employee_key`（有 `employee_id` 时按 ID；否则回退现有 `employee_key`）聚合 `payable_total / payable_paid / payable_out`；另返回该人本月已放款订单的 `advance_subsidy`（员工垫付补贴，`calc.advance_subsidy_amount` 合计）及 `advance_order_count`（该月已放款且 `finance.advance_subsidy = true` 的订单数）。`has_unpaid = payable_out > 0`，`has_advance_subsidy = advance_subsidy > 0`。姓名取 `calc.employee_name`，分组取该销售员工当前工作台报单人分组（无则「未分组」）。排序：先按工作台分组顺序（有分组按 sort_order，未分组 / 无 employee_id 最后），组内 `payable_total DESC, name ASC, employee_id ASC`。注意：付款只按订单总额冲减，不把实付拆到员工垫付补贴（Base）；`advance_subsidy` 只是应付内含值，不能当已付。
- **公司垫款（D4）**：对纳入范围的每笔 `calc`：当 `calc.disbursed and calc.receivable_out > 0 and calc.payable_paid > 0` 时，该单 `company_advance_amount = calc.payable_paid`，否则 0。只取已放款、签单月符合的订单。
  - `order_count` = 公司垫款金额 > 0 的订单数；`people_count` = 这些订单中不同 `calc.employee_key` 的个数（含 `employee_id` 为空但有 key 的人）。
  - 不按银行已收金额抵扣、不扣减应收，取全额已付员工金额；银行应收全部结清（`receivable_out <= 0`）后该单整单移出公司垫款；部分回款只要仍有 `receivable_out > 0`，仍按该单已付员工金额全额计入。
  - 这是查询时点存量；历史月也按当前收付款状态回算，不是月末快照（文档 / 页面口径需注明）。
- **每月垫款趋势（D5）**：以所选月为最后一个月，向前共 6 个自然月；每月独立按同一公式计算该月（签单日期所在月）所有已放款订单的公司垫款：`{month, order_count, amount}`；无数据补 0 与 `"0.00"`。只包含公司垫款，不含员工垫付补贴。
- **公司垫付情况分布**：所选月按 `employee_id` 对应的工作台分组聚合公司垫款：`{group_id, group_name, order_count, people_count, amount}`；仅返回金额 > 0 的组；分组排序同工作台分组顺序，未分组 / 无 employee_id 排最后（`group_id=null, group_name="未分组"`）。`people_count` 为该组内不同 `employee_key` 数。
- 员工垫付补贴继续体现在：`payable.advance_subsidy_included` 汇总（= 该月已放款订单 `advance_subsidy_amount` 合计）及每位员工 `advance_subsidy` 列；**不**计入 `company_advance`，不进入每月垫款趋势，不重复相加进 KPI 的应付之外（应付总计本身已含补贴）。页面文案必须明确二者不同（见 057）。

## 4. 数据模型与迁移

新增模型文件 `backend/app/models/workbench.py`，并登记到 `backend/app/models/__init__.py`。关联使用逻辑外键，不加数据库 FOREIGN KEY（BE-03）。

```sql
-- workbench_reporter_groups：工作台报单人分组
CREATE TABLE IF NOT EXISTS workbench_reporter_groups (
    id SERIAL PRIMARY KEY,
    name VARCHAR(20) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_by_id INTEGER,
    updated_by_name VARCHAR(20),
    CONSTRAINT uq_workbench_reporter_groups_name UNIQUE (name)
);
CREATE INDEX IF NOT EXISTS ix_workbench_reporter_groups_sort
    ON workbench_reporter_groups (sort_order, id);

-- workbench_reporter_group_members：user_id 主键保证一人最多一组
CREATE TABLE IF NOT EXISTS workbench_reporter_group_members (
    user_id INTEGER PRIMARY KEY,
    group_id INTEGER NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_workbench_reporter_group_members_group
    ON workbench_reporter_group_members (group_id);
```

- 迁移：`backend/alembic/versions/20261219_0031_workbench.py`，`revision = "20261219_0031"`，`down_revision = "20261218_0030"`；只新增表与索引，全部 `IF NOT EXISTS`，幂等；不修改既有表、不回填、不预置演示分组（默认全部报单人「未分组」）。
- 分组名：去首尾空白后 1–20 字符；全局唯一；校验失败 422 + `fieldErrors.name` 中文错误（如「分组名称已存在」）。`sort_order` 新组 = 当前 max+1，不可由客户端设置。
- 成员：仅允许 `orders.sales_options_statement()` 的在职且具备 `order.appointment.create` 的用户；`member_ids` 重复、非法 ID 或不符合资格 → 422 + `fieldErrors.member_ids`。一人最多一组：任何把成员加入新组的操作必须同时从原组移除（同事务）；写入时校验。允许空分组；删除分组后成员自动变未分组（删除成员关系）。组不存在 → 404。
- 写操作落审计日志：新增动作码 `workbench.group.create` / `workbench.group.update` / `workbench.group.delete`，模块归「工作台」或既有审计动作注册处一致命名；before/after 记录 name、member_ids（不记录敏感信息），操作者为当前用户。审计失败不得静默吞掉（与既有写流程一致）。不因读接口写审计。

## 5. 接口契约

所有路由注册到 `backend/app/api/routes/workbench.py` 后由 `api_router.include_router(workbench.router)` 挂载，前缀 `/workbench`，tags `["workbench"]`。路由只做参数 / 权限 / 响应转换，查询与计算在 `app/services/workbench/`；全部类型用 Pydantic models 集中在 `app/schemas/workbench.py`，金额字段用 `Decimal` + JSON 序列化为 2 位小数字符串（与现有 `Money` 类型一致）。此节字段名为实现契约，前端生成类型后不得手改。

### 5.1 `GET /api/v1/workbench/signing?month=YYYY-MM`

成功 200。所有登录用户可访问（未改初始密码按既有依赖拦截）。响应（示意数值仅结构示意）：

```json
{
  "month": "2026-12",
  "is_current_month": true,
  "scope": "full",
  "as_of": "2026-12-19",
  "periods": {
    "day": {"start": "2026-12-19", "end": "2026-12-19"},
    "week": {"start": "2026-12-15", "end": "2026-12-19"},
    "month": {"start": "2026-12-01", "end": "2026-12-19"}
  },
  "available_months": ["2026-12", "2026-11", "2026-10"],
  "can_manage_groups": true,
  "totals": {
    "day": {"count": 6, "amount": "15600000.00"},
    "week": {"count": 18, "amount": "46200000.00"},
    "month": {"count": 42, "amount": "104800000.00"}
  },
  "trend": [
    {"month": "2026-07", "count": 36, "amount": "89600000.00"},
    {"month": "2026-08", "count": 33, "amount": "82400000.00"},
    {"month": "2026-09", "count": 39, "amount": "94800000.00"},
    {"month": "2026-10", "count": 35, "amount": "87600000.00"},
    {"month": "2026-11", "count": 38, "amount": "95600000.00"},
    {"month": "2026-12", "count": 42, "amount": "104800000.00"}
  ],
  "people": {
    "show_groups": true,
    "groups": [
      {
        "id": 1,
        "name": "按揭一组",
        "is_ungrouped": false,
        "totals": {
          "day": {"count": 2, "amount": "5800000.00"},
          "week": {"count": 7, "amount": "18200000.00"},
          "month": {"count": 14, "amount": "35600000.00"}
        },
        "rows": [
          {
            "user_id": 5,
            "name": "沈嘉禾",
            "group_id": 1,
            "group_name": "按揭一组",
            "day": {"count": 1, "amount": "3200000.00"},
            "week": {"count": 3, "amount": "8200000.00"},
            "month": {"count": 5, "amount": "13600000.00"}
          }
        ]
      }
    ],
    "all": []
  },
  "banks": [
    {
      "bank_branch_id": 12,
      "bank_name": "招商银行",
      "institution_name": "上海浦东支行",
      "day": {"count": 2, "amount": "5200000.00"},
      "week": {"count": 5, "amount": "13600000.00"},
      "month": {"count": 12, "amount": "31800000.00"}
    }
  ]
}
```

- `scope` 仅 `"full" | "self"`；`people.show_groups` 在 `self` 时 false，`people.groups` 空数组，`people.all` 只含当前用户 1 行（无记录时也返回该用户 0 值行；`group_id/group_name = null`），`banks` 仅当前用户参与订单；`can_manage_groups = scope==="full" && finance.order.view`。
- `people.groups` 仅包含有行的分组；「未分组」仅在存在行时出现。`people.all` 包含所有行（全量视角 = 各组行并集，按约定排序），供前端「全部人员」视图直接渲染，不再在前端重算排序。
- `PeriodStat { count:int, amount: Money字符串 }`；复用于总 / 组小计 / 个人 / 银行行。`totals.day/week/month` 对应上述 `periods`。`amount` 保留 2 位小数字符串。
- 分组为全量视角可见；运营可看分组但不能维护；销售 `self` 完全看不到分组结构与他人。`scope` 与 `can_manage_groups` 由服务端判定，前端不靠隐藏按钮当权限。
- `month` 省略 = 当前自然月；非法 / 未来月 422。`available_months` 即使无历史数据也至少包含当前月。

### 5.2 `GET /api/v1/workbench/finance?month=YYYY-MM`

仅 `finance.order.view`；否则 403 `{"code":40301,"message":"无访问权限"}`。成功 200：

```json
{
  "month": "2026-12",
  "is_current_month": true,
  "summary": {
    "receivable": {"total": "472600.00", "paid": "318400.00", "outstanding": "154200.00", "paid_pct": "67.4"},
    "payable": {"total": "268420.00", "paid": "184600.00", "outstanding": "83820.00", "paid_pct": "68.8", "advance_subsidy_included": "9120.00"},
    "company_advance": {"amount": "68400.00", "order_count": 12, "people_count": 10}
  },
  "monthly_advances": [
    {"month": "2026-07", "order_count": 8, "amount": "42000.00"},
    {"month": "2026-08", "order_count": 9, "amount": "48600.00"},
    {"month": "2026-09", "order_count": 10, "amount": "51400.00"},
    {"month": "2026-10", "order_count": 9, "amount": "46800.00"},
    {"month": "2026-11", "order_count": 11, "amount": "61200.00"},
    {"month": "2026-12", "order_count": 12, "amount": "68400.00"}
  ],
  "company_advance": {
    "amount": "68400.00",
    "order_count": 12,
    "people_count": 10,
    "groups": [
      {"group_id": 1, "group_name": "按揭一组", "order_count": 4, "people_count": 3, "amount": "22400.00"},
      {"group_id": null, "group_name": "未分组", "order_count": 1, "people_count": 1, "amount": "4200.00"}
    ]
  },
  "bank_receivables": [
    {"branch_id": 12, "bank_name": "招商银行", "institution_name": "上海浦东支行", "total": "128600.00", "paid": "92000.00", "outstanding": "36600.00", "paid_pct": "71.5"}
  ],
  "employee_payables": [
    {
      "employee_id": 5,
      "name": "沈嘉禾",
      "group_id": 1,
      "group_name": "按揭一组",
      "total": "34800.00",
      "paid": "19800.00",
      "outstanding": "15000.00",
      "advance_subsidy": "1680.00",
      "advance_order_count": 2,
      "has_unpaid": true,
      "has_advance_subsidy": true
    }
  ]
}
```

- 所有数值的含义只按 §3.3。`paid_pct` 保留 1 位小数字符串；总为 0 时为 `"0.0"`。`summary` 是本月全部已放款订单的合计，不随前端应付筛选变化。`monthly_advances` 恰好 6 项（最后一项为所选月）。`bank_receivables` / `employee_payables` 无数据时为 `[]`，summary 归零；不得返回 404。
- `company_advance.groups` 可为空数组；仅包含 >0 的组。未分组行 `group_id=null`。`employee_payables` 中的 `advance_subsidy` 是员工垫付补贴，不是公司垫款；不得加总到 `summary.company_advance`。
- `summary.payable.total` 已包含 `advance_subsidy_included`；页面与测试都不得再加一次。`summary.receivable` 不因公司垫款扣减。
- 所有查询按当前时点数据库重算（历史月回看同样按当前收款 / 付款状态），不存快照。

### 5.3 分组管理接口（`finance.order.view` 必填）

- `GET /api/v1/workbench/groups` → 200：

```json
{
  "groups": [
    {
      "id": 1,
      "name": "按揭一组",
      "sort_order": 1,
      "members": [{"id": 5, "name": "沈嘉禾"}]
    }
  ],
  "candidates": [
    {"id": 5, "name": "沈嘉禾", "group_id": 1, "group_name": "按揭一组"},
    {"id": 6, "name": "林知夏", "group_id": null, "group_name": null}
  ]
}
```

  - `groups` 按 `sort_order ASC, id ASC`；`members` 按 members.user_id 对应当前用户姓名排序（按姓名，id 升序）。不包含虚拟「未分组」组。
  - `candidates` 为当前在职且具备报单权限（`sales_options_statement()`）的全部员工，按姓名 / id 排序；`group_id/group_name` 为 null 表示未入组。若某成员已不在候选（停用 / 失去报单权限），仍可在对应 `groups[].members` 看到其姓名；前端维护时作为只读提示，保存时未提交即解除。`candidates` 永远只含当前合格候选人。
- `POST /api/v1/workbench/groups`：请求 `{"name": "按揭一组", "member_ids": [5, 6]}`；`member_ids` 可空数组，重复 / 非法 / 非候选 → 422 `fieldErrors.member_ids`；名称空 / 超 20 字 / 重名 → 422 `fieldErrors.name`。创建组 + 成员（从其他组移入）。成功 200（或 201 亦可但固定）返回完整 `WorkbenchGroupsResponse`（更新后数据）。
- `PATCH /api/v1/workbench/groups/{group_id}`：请求同 POST（`name` 与 `member_ids` 均必填，完整替换该组成员）。将列表外原成员移出（变未分组），列表内新成员从其他组移入；不能通过此接口改 `sort_order`。调用者只能提交自己可见的组；组不存在 404。成功 200 返回完整 `WorkbenchGroupsResponse`。
- `DELETE /api/v1/workbench/groups/{group_id}`：删除组及其成员关系（成员变未分组），200 返回完整 `WorkbenchGroupsResponse`；不存在 404。
- 所有写操作校验权限（`finance.order.view`，即管理员 / 财务），在事务中锁 / 查重名、处理成员唯一约束；任何失败不产生半成品。审计动作码见 §4。
- 不新增成员单独写接口；分组维护只通过以上三个写接口。

## 6. 代码落点与实现约束

- 模型：`backend/app/models/workbench.py`；登记 `app/models/__init__.py`；迁移 `20261219_0031_workbench.py`。
- Schema：`backend/app/schemas/workbench.py`（`WorkbenchSigningResponse`、`WorkbenchFinanceResponse`、`WorkbenchGroupsResponse` 等 Pydantic）。金额使用 Decimal；返回 JSON 遵循项目现有金额序列化风格（2 位字符串）。请求 / 响应与 Service 类型分离。
- 服务：`backend/app/services/workbench/`（可按 signing / finance / groups 拆文件）；全注解；复用 `load_all_computed`、`today_shanghai`、`sales_options_statement`、现有银行分组 helper（必要时从 finance 服务抽公共只读 helper，不改其输出与行为）、`write_audit`、`get_current_user` / 权限依赖。禁止复制财务应收应付公式。不得同步 Session 外阻塞调用。
- 路由：`backend/app/api/routes/workbench.py`；注册 `api/router.py`；`GET /signing` 与 `GET /finance` 不写审计；`GET /groups` 要求 finance.view，不做权限旁路。`month` 解析和校验集中在 schema / service，错误统一 422 code + `fieldErrors.month`。
- 现有文件修改仅限：新增模块、`models/__init__.py`、`api/router.py`、审计动作注册处（新增 3 个动作码）、测试 conftest 的清理模型列表（新增模型）、生成的 API 类型（由脚本产出）；不得改既有业务路由、服务公式或既有测试断言。若集成确实需要公共 helper 抽取，必须保持原输出逐字节一致并加回归测试。
- 生成类型：实施后执行 `./scripts/gen-api.sh`，提交更新后的 `frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts`（自动生成，不手改）；`backend/openapi.json` 不入库。

## 7. 测试与验收

新增 `backend/tests/test_workbench.py`（至少覆盖；不得用真实客户 PII）：

1. **签单范围 / 期间**：有效订单 = 已签单 + 未取消 + 商贷额有效；预约 / 取消不计；当前月 `day/week/month` 边界、历史月以月末为统计日且周从周一开始；跨月 / 未来月；趋势 6 个月补 0。
2. **贡献分摊**：有第二销售人时金额按比例（如 60 万 × 30.25%）拆为第二人应得、报单人取尾差，两人合计 == 整单；单量仅报单人 +1；第二销售人仅金额；无第二销售人 100%；取消订单剔除后总额变化；个人 / 组 / 公司总额闭环。
3. **分组**：创建 / 重命名 / 删除 / 成员从旧组移入新组 / 清空 / 未分组 / 组排序；重名、空名、超长、非法成员、重复成员 422；非财务 403；运营可读 signing 分组但写 403；销售 self 不行；组删除成员归未分组；审计记录存在。
4. **权限视角**：admin / finance `scope=full` 且 finance 200；operations `full` 但 finance 403，`can_manage_groups=false`；sales `self` 只返回本人数据与本人银行，`people.groups=[]`、`show_groups=false`，看不到他人；未改密 / 未登录沿用现有拦截。
5. **财务归月与范围**：只取 `disbursed` 且 `sign_date` 在所选月；pending 订单与跨月订单排除；应收 = 既有 calc 的合计、已收、未收、paid_pct 一位小数；应付合计含 advance_subsidy 且不重复加；员工分组 / 名称正确；员工行排序与 `has_unpaid` / `has_advance_subsidy` 标记。
6. **公司垫款**：`receivable_out > 0 && payable_paid > 0` 的已放款订单取 **全额 payable_paid**；银行部分回款仍全额；银行结清后该单归 0；未付员工或无付款不计；`payable_paid` 多笔累计正确；`order_count` / `people_count` 去重；按签单月归月；近 6 个月趋势只含公司垫款；`company_advance.groups` 含正确分组 / 未分组金额；`advance_subsidy` 不进入公司垫款、不进入月度趋势；`summary.payable` 已包含员工垫付补贴。
7. **边界**：无数据月 / 空库返回合法 0 / 空数组；month 非法 / 未来 422；金额全为 Decimal 字符串 2 位、不出现浮点科学计数法；排序稳定。
8. 全量后端测试通过；特别确认既有财务 / 绩效 / 订单测试不回归。

## 8. 不在范围（不得顺手改）

- 不修改既有 `/api/v1/finance/*`、`/api/v1/orders*`、`/api/v1/performance*` 的路径、请求、响应或计算逻辑（只允许读取其服务内真源；如需要抽取内部公共 helper 必须不改输出）。
- 不改 `advance_subsidy`（员工垫付补贴）的既有规则、标记接口、到期规则或绩效逻辑；不新增员工垫付补贴字段或修改其金额。
- 不做导出、下钻订单明细、微信 / 小程序页面、自定义日期区间；不新增角色 / 权限键；不新增审批流。
- 不写真实 PII；不向数据库回填示例分组；不修改财务订单、绩效、佣金、结算等业务数据。

## 9. 实施与验证记录（2026-12-19）

- 新增文件：`backend/app/models/workbench.py`、`backend/app/schemas/workbench.py`、`backend/app/services/workbench/{common,signing,finance,groups}.py`、`backend/app/api/routes/workbench.py`、`backend/alembic/versions/20261219_0031_workbench.py`、`backend/tests/test_workbench.py`。
- 必要修改仅：`backend/app/models/__init__.py`（注册模型）、`backend/app/api/router.py`（挂载路由）、`backend/app/core/audit_actions.py`（新增 `workbench.group.create/update/delete`，审计模块复用既有「财务订单」分类，不改既有 `AUDIT_MODULES` 与测试断言）、`backend/tests/conftest.py`（清理列表加两个新模型）；生成 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts`（脚本生成）。未修改既有业务服务、路由、权限字典或既有测试断言。
- 复核补充修正：签单银行行返回条件改为当前 day / week / month 任一窗口命中即返回（避免月初所在周跨上月时银行周明细与总计不可加总）；财务当前月取数统一截至 `as_of`（不纳入签单日期晚于今天的同月记录）；对应新增两个回归测试。
- 校验：`backend/.venv/bin/ruff check .` 通过；`backend/.venv/bin/ruff format --check .` 通过（293 files already formatted）；`backend/.venv/bin/pytest tests/test_workbench.py -q` 14 passed；全量 `backend/.venv/bin/pytest -q` 616 passed、1 skipped、1 warning（耗时 502.50s）。`UV_CACHE_DIR="$PWD/tmp/uv-cache" ./scripts/gen-api.sh` 成功且生成类型无额外漂移；本地开发库由 `alembic upgrade head` 应用到 `20261219_0031`；迁移 upgrade×2 / downgrade×2 幂等验证通过。
