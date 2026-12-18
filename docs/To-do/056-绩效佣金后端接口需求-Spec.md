# 056 绩效佣金后端接口需求 Spec

- 状态：🧪 验收中（2026-12-18 已按确认口径实现接口、表、迁移与内部 hook，自动化及本地真实栈验证通过，待业务验收；既有接口路径/响应不变）
- 日期：2026-12-18
- 关联：[055 绩效佣金设计稿落地 Spec](055-绩效佣金-设计稿落地-Spec.md) · [绩效佣金交互设计稿](../../designs/performance/project/Main.dc.html) · [046 按揭订单第二销售人与贡献比例](046-按揭订单第二销售人与贡献比例.md) · [049 财务订单模块后端接口需求](049-财务订单模块-后端接口需求-Spec.md) · [054 财务回款导入后端接口需求](054-财务回款导入后端接口需求-Spec.md)
- 用途：为 [055](055-绩效佣金-设计稿落地-Spec.md) 所需的后端能力定义新增模型和接口契约。2026-12-18 用户已确认口径并授权实施；仅新增绩效域，并在既有订单/财务服务内部加回调 hook（§6）。
- 已确认：页面与所有新接口权限沿用 `finance.order.view`，不新增/不修改权限字典（2026-12-18 用户选择）。`finance.order.view` 是财务/管理员现有财务能力总开关；本模块写操作也使用它，不额外造 `performance.commission.*` 授权。
- 硬边界：既有 `/api/v1/finance/*`、`/api/v1/orders*`、`/api/v1/auth*` 等路径、请求、响应、字段含义和计算口径不得改动；回款、财务订单、销售政策积分只是绩效的事实来源，绩效佣金（元）与财务应收应付（积分）是两套账。取消/金额变化/业务确认/对公结清后自动更新绩效由已批准的服务内部 hook 完成，见 §6，不能靠改现有 API 响应偷渡。

## 1. 目标与 ID 约定

- 新增独立绩效域，回答：谁在哪个签单月拿多少点、哪些订单/角色已经形成多少佣金、已回款待结多少、已结与回调各多少、待扣多少、何时按员工汇总结算并把真实实发￥记账。
- 规则、资格、金额、状态、回调、待扣、锁定均由后端计算并以 **十进制字符串金额** 返回；前端只选择/筛选/格式化/展示。浏览器不得重算佣金或自行生成回调/抵扣。
- §9 已记录 2026-12-18 确认的全部口径；实现与验收按正文及该节执行。

## 2. 业务口径与计算（建议定稿）

### 2.1 订单、月份和有效基数

- 计佣范围：`mortgage_orders` 中已签单（`order_no IS NOT NULL`、`sign_date IS NOT NULL`）且 `sign_date` 所在月 ≥ **最早规则版本 `MIN(effective_month)`** 的订单。最早生效月由首次保存规则确定，之后不可创建更早版本/不可前移；之前的历史不回填、不建期初台账或待扣。没有规则版本时没有计佣目标。已取消订单保留历史记录，但不属于有效基数。
- 签单月 = `sign_date` 的 `YYYY-MM`（Asia/Shanghai 业务日）；归签单月，不按放款日、回款日或结算日。
- “签单商贷额” = 签单确认时的 **`mortgage_orders.commercial_loan_amount`（签单商贷）**；不使用审批额、放款额、销售政策积分、回款额兜底。`commercial_loan_amount` 为空/负的历史已签单属数据异常，不算作有效目标（订单结果标记 `no_amount`，不猜 0，不作为可结；接口不另返回 `data_issues` 列表）。
- 有效订单 = 未取消且已签单的上述订单。取消订单从当月个人分摊、全公司总额、阶梯和所有按单目标剔除；取消前已记的结算不删除，见 §2.6。
- 适用的规则版本 = `effective_month <= 签单月` 中生效月最大的一版；无适用版本时该月无可结目标，页面显示“缺少规则”。
- 点数/规则以月内当前有效订单动态重算（不是落库一次性永久快照）；已结算订单不因后续改规则而变（规则不可改已结算月），只可能因该月订单有效集合/签单金额按取消等业务变化而降档并产生回调。

### 2.2 销售佣金：按贡献比例分摊后的个人月度基数全额跳档

1. 销售分摊：报单人 = `sales_id`，第二销售人 = `secondary_sales_id`；若第二销售人与报单人相同、为空或比例不在 `(0,100)`，按只有报单人 100%。贡献百分比最多 2 位小数，换算为万分整数（`30.00% → 3000`），报单人权重 = `10000 - 第二销售人权重`。不得修改既有分配的保存口径，只读取。
2. 对每个（销售员工，签单月）：
   - 该员工在该月各有效订单的个人权重 `weight_order = 签单商贷分 × 分摊万分比`；
   - 个人月度分摊签单金额 `base_allocated = round_half_up(Σweight_order / 10000)`（分）；界面“月度签单金额”显示它，单位万。
   - 月合计权重 `W = Σweight_order`；命中销售阶梯：按 `W <= up_to_cents × 10000` 逐档，第一档命中即止；最高档无上限；`up_to_cents = null` 表示无上限。**全额跳档**，非超额累进；恰好等于上限仍在该档。规则版本允许 0–4 档：**0 档时该版本不计销售佣金**（不生成销售目标，个人月点数字段返回 `—`/无点数字段，但跟单/接待/管理仍可计）。
   - 该员工该月销售目标总额（分） = `round_half_up(W × round(rate×1e6) / 1e14)`，其中 `rate` 单位为“万”（如 4 = 万4）。等价于 `round_half_up(base_allocated × rate / 10000)`，但整数实现时按前者避免中间二次舍入。
- 将目标总额按 `weight_order` 最大余数法分摊到该员工当月每笔有效订单：先各取整数部分（整数除法），剩余分逐个给余数最大的员工-订单权重；余数相同按 `sign_date ASC, order_id ASC` 稳定排序。每位（员工，订单）得到一笔 `sales` 应计目标。除不尽的尾差全部留在该员工该月，不跨员工/跨月调剂。
3. 同一员工可同时是该单第二销售人和另一单报单人；按 `person_id` 归集，但计佣行身份是（订单，员工，角色=销售）。一个员工在同一订单最多一条销售计佣行（报单人与第二销售人不得相同）。

### 2.3 跟单、接待、管理

- **跟单**（每单，员工=`follow_up_id`）：`base = 签单商贷分`。若 `base <= 跟单门槛`，gross = 固定额；否则 gross = `round_half_up(base × follower_rate_万 / 10000)`。若该订单登记接待人，扣固定接待人定额，`follower_net = max(0, gross - receptionist_cost)`；否则 follower_net=gross。目标记 `follower_net`，不把被扣的 gross 再记给跟单。
- **接待**（每单，员工=`receiver_id`，仅非空时一条）：目标=`receptionist_cost`；它由跟单扣款转入，金额不变。即使 gross 小于定额，跟单净额取 0、不产生负跟单目标，接待仍按该定额记目标（设计稿公式如此，作为边界测试固定）。
- **管理**（每签单月一名管理人）：对全公司该签单月全部有效订单的签单商贷合计 `company_base`，总目标=`round_half_up(company_base × manager_rate_万 / 10000)`；按各有效订单签单商贷额权重用与 §2.2 相同的最大余数法分摊到每笔订单。管理人的目标身份是（订单，管理人，角色=管理），不是按其个人销售点数；即使管理人是某单跟单，也另有一条跟单目标，两条都入账。
- 规则化文案中的金额/点数/门槛取该月适用规则，不写死设计稿示例值。

### 2.4 金额、舍入和单位

- 所有金额业务运算以人民币**分**为整数；百分数/点数用整数万分/百万分表示；禁止浮点。规则/接口/数据库金额为人民币元、2 位小数字符串；`Numeric(14,2)` 存储。
- 舍入统一集中 `round_half_up`（四舍五入，非银行家舍入），仅在 §2.2/§2.3 明确的目标总额和分摊定义处发生；分摊采用最大余数使各订单分之和严格等于目标总额。不得前端二次取整。
- 规则比率输入按“万”口径（2 位小数）保存为 Decimal；点数显示“万4”“万0.5”；销售额度/门槛按万元、比例按百分比。`万`=10000 元，不是 10000 分。

### 2.5 资格、已确认、待结与目标动态

- **有效签单订单** = 非取消、已签单、签单月≥起始月、签单商贷额有效的订单；这些订单全部进入其签单月点数/有效订单/目标计算，**不论业务确认是否完成**。
- **结算资格 `eligible` 只有同时满足以下才为 true**：
  1. 属于有效签单订单（未取消）；
  2. 已有财务订单且已放款（`finance_orders.status='disbursed'`，即 `finance/bank-settlements` 展示的订单范围）；
  3. 业务确认已确认且已解锁计佣：沿用现有 `finance_orders.commission_locked=false`（`business_confirm=confirmed` 且审批通过；未确认、驳回、未通过单确认均不通过）；
  4. **该财务订单的 `company_pub` 对公积分应收项存在、总额 >0 且已全额结清**（`finance_receivable_settlements` 中 `item_key='company_pub'` 的结算金额 ≥ 该项应收总额，或按现有 calc 的 `company_pub.settled=true`）；无该应收项/金额 0 的订单不视为完成对公结算、不自动可结。
  - 其他对私/补贴/阶段/特别项是否结清、整单 `receivable_out` 是否为 0 **都不影响**资格；一旦 `company_pub` 结清且 1–3 满足即为可结，不等待其他项。
  - 业务确认被撤销/驳回、改派导致 `commission_locked=true` 等使资格撤回时，已结记录走 §2.6 回调，不删除原结算。
- `target_amount` = 当前按 §2.2–2.3 重算的该计佣行目标。`eligible_amount = eligible ? target_amount : 0`。
- `recognized_amount` = 该 `entry_key` 已写入的结算/调整台账之和（原结算 + 回调/补差）。`pending_amount = eligible_amount - recognized_amount`。
- `pending_amount > 0`：可结正数（未结或待补结）；`pending_amount < 0`：说明已结算的金额高于当前目标/资格已撤回，必须自动生成回调，见 §2.6。
- 已结算记录不因目标变成 0 而消失。当前有效目标已不存在的已结 `entry_key` 为 ghost（如取消后）；保留原记录和回调，仍可进入历史与待扣明细，不出现在待结行。
- 订单状态（后端以枚举+中文 label+tone 返回，前端不推导）：`pending_settlement` 待结算、`pending_supplement` 待补结、`pending_clawback` 待扣回（自动回调同事务内完成后应为 0 的瞬时态）、`adjusted` 有调整、`settled` 已结算、`awaiting_receipt` 待对公结算、`awaiting_confirm` 待业务确认、`cancelled` 已取消、`missing_rule` 缺少规则、`no_amount` 无可结额、`missing_public_item` 无对公积分项。判定顺序：已取消 > 缺少规则 > 无可结额（商贷额为空/负，`no_amount`）> 无财务计算结果→`awaiting_confirm` > 无对公应收项/金额 0→`missing_public_item`（不可结）> 需业务确认但未解锁→`awaiting_confirm` > 未放款或对公积分未结清→`awaiting_receipt`（文案“待对公结算”）> pending>0（已有 ledger→待补结，否则待结算）> pending<0→待扣回 > 已有 recognized（有 adjust→有调整，否则已结算）> target>0 而其他条件未命中→待结算 > 无可结额；以服务单一函数为准，接口直接返回最终值。`awaiting_confirm` 与 `awaiting_receipt` 可并存时先报待确认。

### 2.6 回调、补差、待扣与不出现负实发

- 任何能改变目标/资格的业务变化（签单金额、取消/恢复、参与人/比例、签单日期、规则或管理人、业务确认/改派导致 `commission_locked` 变化、`company_pub` 结清/资格撤回）在同一事务触发对受影响订单/签单月的重算。
- 对**已有 ledger 的 entry_key**：
  - `pending_amount < 0` → 立即生成一笔自动调整台账（`kind=adjust`, 负数 `delta=pending_amount`），归入 `kind=auto` 调整批（不计入“汇总结算记录”、不是财务手动结算/实发）；写入后该 key 的 recognized 调低到当前 eligible target，pending 归 0；同时把等额加入该员工 `performance_accounts.outstanding_debt`。重复重算不得重复记（重算后 pending=0）。
  - `pending_amount > 0` → 不自动入账；成为该 key 的待补结/新 eligible 待结，允许财务在预览/确认中使用。已有 ledger 的正差额记 `kind=adjust` 补差，无论直接勾选还是随同员工其他待结行自动并入，均不得再记 `kind=new`。
  - 目标及 ledger 都没有的 key 不生成 phantom。
- 原结算/原 `kind=new` 行永不修改或删除；回调与补差另记 `kind=adjust`，净额 = 原结算 + 所有调整。**原结算只累计 `kind=new`（首次结算），不得为已有 ledger 的 key 再写 `kind=new`**。原点数展示取第一条原结算的 rate 快照，当前点数取当前目标；`original_rate_label -> current_rate_label` 只对销售因重算变档时有意义，其它角色用规则标签。销售 `original_rate_label != 当前 rate_label`（或 ghost）即 `point_changed=true`，不要求 `adjustment_cents != 0`（升档补差在结算前也应展示原点数）。
- `outstanding_debt` 是按员工（不按角色、不按订单、不按月）的待扣余额，非负；只有本人未来正向结算可抵扣。`本次确认合计 delta` 定义为选中员工当次新增+自动补差的正向之和（≥0）；`debt_before` 取自账户，`withheld = min(delta, debt_before)`，`paid = delta - withheld`，新待扣 `debt_after = debt_before - withheld`。不足结转，不转给他人，不出现负的 paid 或负发放记录；不回填历史，不设期初已发/待扣或正余额补发。
- 实发记录是实际发放的 `paid`，账面每位员工每次结算行保留 `delta/待扣前/抵扣/实发`，即使 paid=0 也保留一行抵扣记录。待扣余额只通过抵扣减少，不能手工清零/转人（除非另立经审计调账需求）。

### 2.7 汇总结算预览与确认

- 待结可选集合 = `pending>0 && eligible && !ghost` 的计佣行。
- 预览输入仅为用户勾选的 `entry_keys`。服务端实时重算：
  1. 对每个选中行，必须仍满足可选；尚未发生 ledger（`touched=false`）生成 `kind=new`，已有 ledger（补差）生成 `kind=adjust`，`delta=pending`；
  2. 对选中行出现的每个员工，自动加入其所有「已有 ledger、pending>0、未在已选列表」的补差行（`kind=adjust`，按设计稿“回调补差”自动并入），不得加入未选员工、不得自动加入新的未选订单待结；
  3. 生成行按员工 × 签单月 × 角色 × 点数 × kind 分组供展示；员工实发部分按 §2.6 抵扣公式汇总；
  4. 返回服务端计算的预览合计（本次确认、抵扣、实发）与 `preview_token`。
- 确认必须携带同一 `selected_keys + preview_token` 再在事务中重算并比较：任何目标、资格、已结、待扣、规则、批次变化使结果/令牌失效 → 40960「绩效数据已变化，请重新预览后再确认」，不写任何账。预览本身无副作用。
- 确认成功在一个事务中：锁定选中与自动补差的行相关员工账户和当月绩效写锁；复核后新增一个 `performance_batches(kind=settle)`、逐行 ledger（首次结算=new，已有 ledger 的补差=adjust）、逐人 account/payout（扣待扣、实发），清零本次选中；不删除/改写历史；不产生银行支付/工资单。返回本批明细与汇总。相同 Idempotency-Key 重试返回同一批，不重复发/扣。
- 如数据变化仅导致校验失败，返回 409；不得部分写、不能“先用旧金额确认再回滚”。并发下两个财务同时结算同一员工，后到者依据第一个提交后的 ledger/账户返回 0 可结或 409，不可重复发。
- 本次结算边界：只结算有勾选待结行或自动补差可入账的员工；未被选且无正补差的人不产生空批、不先扣待扣。

## 3. 数据模型（新增，不复用财务表存佣金）

金额存 `Numeric(14,2)`（元，2 位），比率为 `Numeric(6,3)`，时间 `DateTime(timezone=True)`，日期/月 `Date`（月为月首日）；关联为逻辑外键。迁移后续单独编号且幂等，不在本 Spec 执行。所有新增列/表不改变既有含义。

### 3.1 规则与配置

- **`performance_rule_versions`**：`id` PK、`version_label String(20)`（如 v1，唯一）、`effective_month Date`（签单月首日，唯一，`MIN(effective_month)` 即起始月且不可前移）、`sales_tiers JSONB`（0–4 档有序数组：`{up_to_amount: String|null, rate: String}`；非空时仅最后一档 `up_to_amount=null`，其余档递增）、`follower_threshold_amount Numeric(14,2)`、`follower_fixed_amount Numeric(14,2)`、`follower_over_rate Numeric(6,3)`、`receptionist_amount Numeric(14,2)`、`manager_rate Numeric(6,3)`、`created_by_id/name`、`created_at`、`updated_by_id/name`、`updated_at`。约束金额非负、门槛>0；服务端同时校验档数 0–4、小数位/有限数/排序。规则原始值存入审计 before/after。**不预置任何规则/演示值；首次保存的生效月是起点。**
- **`performance_manager_assignments`**：`month Date` PK（签单月首日）、`manager_user_id Integer NOT NULL`、`manager_name String(20)` 快照、`assigned_by_id/name`、`assigned_at`。一个签单月最多一名管理人；按签单月手工配置，无配置=该月无管理佣金，**不自动继承上月**；候选从启用的跟单人员中选（可以按有 `follow_up_id` 记录且启用的用户去重，服务输出候选）。

### 3.2 台账、账户、批次与锁定

- **`performance_batches`**：`id` PK、`batch_no String(32)` 唯一（`JS-…` 人工汇总结算 / `ADJ-…` 自动回调，编号服务生成且不改写）、`kind String(8)`（`auto`/`settle`）、`settled_at DateTime(timezone=True)`、`operator_id/name`（auto 可空/系统）、`months JSONB`（覆盖签单月去重排序）、`reason String(255)`、`request_key String(64) NULL` 唯一（确认幂等键）。不存可变的应结快照用于覆盖当前值；需要复现时通过 ledger 与审计。
- **`performance_ledger_entries`**：`id` PK、`batch_id` 逻辑外键、`entry_key String(64)`（`{order_id}:{person_id}:{role}`，前端只当不透明 key）、`order_id Integer`、`sign_month Date`（记账时所属签单月）、`person_id Integer`、`person_name String(20)` 快照、`role String(16)`（`sales`/`follower`/`receptionist`/`manager`）、`kind String(8)`（`new`/`adjust`）、`delta_amount Numeric(14,2)`（非 0，可负；new 必须正）、`rate_label String(40)`（结算时点数/规则标签快照）、`original_rate_label String(40) NULL`（调整时附带）、`note String(255)`（可读核算说明）、`created_at`。唯一 `(batch_id, entry_key)`；索引 `(entry_key)`、`(order_id)`、`(person_id, sign_month)`、`(sign_month)`。
- **`performance_payouts`**（一次人工汇总对一人的实发/抵扣）：`id` PK、`batch_id`、`person_id`、`person_name String(20)` 快照、`delta_amount Numeric(14,2)`（本次确认正向合计）、`debt_before_amount Numeric(14,2)`、`withheld_amount Numeric(14,2)`（>=0，<=debt_before 且<=delta）、`paid_amount Numeric(14,2)`（>=0）、`created_at`。唯一 `(batch_id, person_id)`；`paid_amount` 合计=页面“已发放佣金”，`withheld_amount` 合计=本批抵扣。`auto` 批没有 payout。
- **`performance_accounts`**（待扣与并发锁）：`person_id` PK、`outstanding_debt_amount Numeric(14,2) NOT NULL default 0`、`updated_at`；不得为负。自动回调增加，人工结算抵扣减少。所有写路径与 ledger 同事务、先 `SELECT … FOR UPDATE`；同时锁同员工相关行防并发发双份。余额可由 ledger/payout/期初推导校验。
- **`performance_order_locks`**：`order_id` PK（逻辑外键）、`locked_at`、`primary_sales_id/name`、`secondary_sales_id/name`、`secondary_share_bp Integer`、`follower_id/name`、`receiver_id/name` 快照。该单**第一次发生 `kind=new` 结算时**写入/锁定；后续目标/回调/归属读取锁定快照，即使源表被绕过保护改写也按锁定快照核算。未锁定前实时读订单当前字段；解锁与撤回本期不做。回款批归属不入此表，由 §4 的 `finance_receivable_settlements` 事实确定。
- 不另存“目标应计表”作为唯一依据：目标随有效订单/适用规则动态算；ledger/payout/account 是已发生事实的账。为列表性能可做投影缓存，但必须与重算一致，不能成为第二口径。

## 4. 对公积分结清与到账批归属（只读现有回款事实，不造财务真值）

- 绩效模块不创建/修改财务回款、应收结算、导入批次；只读既有 `finance_orders`、`finance_receipts`、`finance_receivable_settlements`、`finance_import_batches` 与按揭订单，生成只读 DTO。旧设计“首次进入任意回款批即释放”被用户 2026-12-18 新口径取代。
- **资格触发**：该财务订单存在 `finance_receivable_settlements.item_key='company_pub'` 的整项结清记录（金额>0，说明对公积分应收项存在且已经整项全额到账；`item_key` 其他项不参与）。没有该行/对公应收为 0 的订单不满足 §2.5 第 4 条，不能结算。结算记录每订单每项唯一且不删除，因此该事实稳定。
- **归属**：取上述 `company_pub` 结算行的 `receipt_id` → `finance_receipts.id`（即完成对公结清的那笔到账）。`finance_receipts.import_batch_id` 非空时，以该导入批为一张“到账批”（`batch_key=imp:{import_batch_id}`, 批号=导入批 `batch_no`）；为空时（单笔补录）以该回款为“单笔到账批”（`batch_key=rcpt:{receipt_id}`, 批号=回款 `receipt_no`）。每订单只归属这一批，后续其他到账/其他应收项到账不改变归属、不重复列。
- 批内日期与银行：从该批内**归属订单的 company_pub 结清回款**取真实 `received_date` 与对应订单的银行/机构名；同导入批跨多日/多银行时返回真实标签（单日或日期区间、单银行或汇总），不伪造成单日/单行。单笔批显示其到账日与银行。
- `GET /receipt-batches` 只列至少有一笔归属订单的批；批内行仅列“由本批完成 company_pub 结清”的订单（含后来取消但历史仍保留的订单；具体状态由 §2.5 输出）。导入批里未使任何订单对公结清的到账记录不进入绩效批卡，仍可在财务页查看。
- 结清事实若未来有撤销/冲正能力，需要按 §2.6 撤回资格并回调；现有系统没有对公结清删除，暂不新增，若加要先改财务规则与 Spec。
- 待结/历史/抽屉响应回传 `batch_key/batch_no/batch_date/bank_label` 或空；未满足资格时为空。无“尚未进入回款批”作为可结前置的旧逻辑。

## 5. 规则、管理人、锁定与校验

- 规则保存：`effective_month` 必须是有效签单订单存在的签单月（YYYY-MM）。**无任何规则时**首个版本可保存到任一有签单订单的月份，该月即起始月且不可前移；已有规则后不能创建早于当前最早 `effective_month` 的版本，最早版本自身不能改生效月（更新时以路径月份为准）。
- 从该月到下一更晚生效版本的前一月（无下一版则到有订单的最晚月）为受影响区间；区间内任一签单月若有任何 `performance_ledger_entries`（含 auto 回调），拒绝 40961「该生效月会改动已发生结算的签单月（…），请改用更晚的生效月」。
- 相同 `effective_month` 已存在且受影响区间未锁定：更新该行并沿用版本号；否则在晚于等于起始月的位置生成下一个 `v{n}` 版本（从有效期起覆盖后续月直到下一版本）。保存后版本列表按生效月升序、当前/后续/历史状态按所选查看月判断。历史版本不可删除/不改变生效月；不支持修改已结算月份规则。
- 校验（服务端权威，前端即时提示不替代）：销售阶梯 0–4 档；空白尾行忽略但有效档必须从第 1 行连续，无中间空档；非末档（n>1 时前 n−1 档）上限 >0 且逐档严格递增；最后有效档上限必须留空；各档点数有限且 ≥0、最多 2 位小数；0 档=不计销售佣金；跟单门槛 >0；跟单固定额/接待定额 ≥0；跟单/管理点数有限、≥0、最多 2 位小数；折算到分无精度溢出；金额需小于 `999999999999.99` 元（`Numeric(14,2)` 上界）；不合法 422 + `fieldErrors`（`sales_tiers` / 嵌套 `rate`、`up_to_amount`，`follower_threshold_amount`, `follower_fixed_amount`, `follower_over_rate`, `receptionist_amount`, `manager_rate`, `effective_month`, `manager_user_id`, `expected_updated_at` 等）。`manager_user_id` 非空时必须为 `1..2147483647`，否则 422（防 int4 溢出 500）。
- 管理人：`month` 必须是范围内有订单月份；`manager_user_id` 为空表示未配置（删除该月配置），非空必须是启用且可作跟单的人员（候选由服务返回）。该签单月已有任一 ledger 则拒绝 40962「该签单月已发生结算，管理人已固定」；修改只影响该月尚未结算目标（管理人是月级全公司目标，整月已有 ledger 即锁定，不因该人暂未收款而部分改）。
- 归属锁定：**按订单首次结算锁定**——该订单第一次有 `kind=new` ledger 时写 `performance_order_locks` 并在同事务写既有 `mortgage_orders.sales_contribution_locked_at`。锁后禁止改 `sales_id`、第二销售人/比例、`follow_up_id`、`receiver_id`；既有订单/销售分配服务在修改这些字段前检查 `performance_order_locks`，拒绝并返回中文原因。未发生首次结算前不锁；即使该月其他订单已结算，也不提前锁本单。
- 已确认仍允许的既有业务变化：取消（以及既有系统如提供的恢复）、签单商贷额变更；按 §2.6 同事务自动回调/生成待补差。签单日期属于计佣归属关键字段，首次结算后应锁定不改；如果既有订单入口目前允许改签单日期，则在首次结算后返回中文锁定原因，不重解释历史。
- 业务确认/审批/放款/改派不是绩效目标字段，不改变点数/目标，但会改变 §2.5 资格：未确认/未通过/驳回不进入待结算；重新确认且解锁后进入；资格撤回且有已结记录则自动回调。财务 `commission_locked` 仅作资格门槛，不清除已结历史。

## 6. 自动回调触发、事务与既有模块接线（无 API 变更）

- 需要内部 hook 的现有写入（不改变请求/响应字段）：签单确认（新增已签单数据，落在起始范围且可立即形成目标/资格）、允许的签单金额/签单日期/参与人更新、销售人分配更新、取消/恢复订单、业务确认/撤销驳回/改派影响 `commission_locked`、回款登记/导入确认（新增/更新 `company_pub` 结清）以及若存在的回款撤销。落点以实现时现有 service 事务为准，禁止在前端取消或结算后假装回调。
- 用户 2026-12-18 已同意 hook 与失败回滚：在**同一个数据库事务内**、在既有业务写成功后调用绩效 `reconcile_performance(db, affected_order_ids, reason)`：重算受影响签单月/订单；对新出现的负 pending 记 auto 批/ledger、更新待扣账户；正 pending 只待结不记账；若回调写入失败则整个业务 mutation 回滚，避免订单已取消但绩效还显示已发（C3）。不在读取 GET 接口里顺手写账。
- 直接更新：规则保存、管理人修改只允许在无 ledger 的月份，不需要生成回调；绩效确认结算自写自己的 ledger/account/payout。财务回款写入若使 `company_pub` 结清需同事务 hook 让待结列表/资格更新可即时读取；若只是其他应收项/非对公到账，无需生成绩效账。
- 下单/取消写接口的权限与 UI 不因绩效改；只增加锁定检查错误（锁后改归属）和事务内绩效记录。不引入 Redis/Celery 新基础设施；若绩效 hook 执行失败导致既有取消失败，向用户显示既有错误契约的中文原因。
- 既有 046 的 `sales_contribution_locked_at`：首次结算本表时同步写入，使既有销售分配接口返回既有 409；对新表加锁的 guard 同批实现，避免两个锁各行其是。当前不写历史迁移。

## 7. 新接口契约草案

前缀 `/api/v1/performance`，全部 `Depends(require_permission("finance.order.view"))`，含读写；无新增权限。返回 Pydantic 模型并生成 OpenAPI；成功 200/201 裸返模型，错误统一 `{code≠0,message,fieldErrors?,detail}`。以下金额均为十进制字符串（例 `"2500.00"`），月份 `YYYY-MM`，字段名示意定稿后可微调但不能前端自行补算。

| 方法与路径 | 用途 | 关键输入 | 关键响应/行为 |
|---|---|---|---|
| `GET /overview?employee_id=` | 员工月度点数页全部数据 | 可选员工筛选；服务端校验未知员工时视为非法请求 422，前端丢弃非法筛选 | `scope{min_month,max_month,receipt_batch_count}`（最早为起始月，max_month 为范围内最晚有效订单月/已选月）；`tab_badges{pending_orders,settled_entries,batches}`；`kpis{pending_amount,pending_order_count,pending_entry_count,paid_amount,settle_count,debt_amount,adjust_count,unreceived_order_count}`（`unreceived_order_count`=尚未完成 `company_pub` 对公积分结算的未取消签单订单）；`employee_options[]`；`month_options[]`；`rows`（person_id、person_name、month、month_label、base_amount、tier_rate、point_label、point_note、original_rates[]、order_count、pending_order_count、pending_amount、settled_order_count、original_settled_amount、adjustment_amount、has_adjustment；0 档版本 tier_rate=null、point_label="—"）；`rule_highlights{...}`（当前适用规则速览，仅按规则值组好的数据）；`selected_employee`。无任何数据/规则返回空数组+0，不造示例。 |
| `GET /pending?employee_id=&month=&batch_key=` | 订单结算筛选结果 | 查询参数可为空（全部）；`month` 限 `YYYY-MM`，`batch_key` 为归属到账批的 key | `rows[]{key,order_id,order_no,sign_date,person_id,person_name,role,role_label,month,month_label,rate_label,point_text,point_sub,note,sign_amount,pending_amount,batch_key,batch_no,batch_date,bank_label}`；`employees[]`、`months[]`、`batches[]`（顶层，非 `filters` 包装）；`row_count,order_count`。只含 §2.7 可选行（未取消、已确认解锁、`company_pub` 已结清且 pending>0）；按角色顺序→员工→签单月→编号稳定排序。 |
| `POST /settlements/preview` | 汇总结算预览（无副作用） | `{selected_keys:[...]}`，必须为非空、无重复的当前可选 key | 空/重复/格式非法或无法对应范围内订单的 key：422（空选中提示「请先选择待结算订单」）；任一格式合法且对应范围内订单、但已因数据变化不可选的 key（含分配/规则/管理人变化后消失的 key），整体 40960，要求重新选择/预览。响应 `{groups[]{person_id,person_name,role,role_label,month,month_label,kind,kind_label,rate_label,count,delta_amount}, people[]{person_id,person_name,delta_amount,debt_before_amount,withheld_amount,paid_amount}, totals{delta_amount,withheld_amount,paid_amount}, selected_count,order_count, preview_token}`（无 `rules_footnote`）。令牌为服务端摘要，绑定选中 keys、当前账/目标/资格/规则状态（实现为计划内容确定性 SHA-256；不返回敏感明细）。 |
| `POST /settlements` | 确认汇总结算（真实写入） | Header `Idempotency-Key` 必填（1–64，客户端每次确认生成，重试复用）；JSON `{selected_keys, preview_token}` | 成功 201 `{batch{batch_no,settled_at,operator_name,months,line_count,withheld_amount,paid_amount}, people[]}`。校验令牌/重算不一致 40960；重复相同幂等键返回同批 200/201（同一内容）；缺/错幂等键 422。事务写 batch/ledger/payout/account，清空旧选中；失败不写、不部分发。 |
| `GET /history?employee_id=&month=` | 已结算与调整及结算记录 | 同上筛选 | `rows[]{key,order_id,order_no,sign_date,month,month_label,person_id,person_name,role,role_label,point_display,point_note,point_changed,original_settled_amount,adjustment_amount,net_amount,status_label,status_tone}`；`recap{entry_count,original_total,adjustment_total,net_total}`；`settlement_records[]{batch_no,operator_name,settled_at,months[],month_labels[],line_count,withheld_amount,paid_amount}`（仅 kind=settle，时间倒序，不受行筛选影响）；`employees[]`、`months[]`（顶层，非 `filters`）。行含历史已取消记录，净额为 0 的也保留。 |
| `GET /adjustments/debts/{person_id}` | 原待扣明细 | 员工 id | `person_id,person_name,total_debt,count,cause_text,rows[]{order_id,order_no,sign_date,month,month_label,role,role_label,point_display,original_settled_amount,adjustment_amount,net_amount,created_at,batch_no}`；`adjustment_amount` 取该计佣行调整净额且仅 `<0` 才列，`count` 为涉及订单去重数。`cause_text` 取实际调整批次 reason（取消/业务确认/改派/分配等）组装，不套用无关取消单或“销售降档”模板。该员工当前无待扣时 404 `{code:40404,message:"当前没有待扣明细"}`。 |
| `GET /orders/{order_id}/calculation` | 核算明细抽屉 | 订单 id | `order_no,sign_date,month,sign_amount,status_label,status_tone,receipt_batch{batch_no,batch_date,bank_label}|null,point_note,entries[]{person_id,person_name,role,role_label,point_display,target_amount,original_settled_amount,adjustment_amount,adjust_label,note}`；仅只读，无改/取消字段。订单不在计佣范围 404。 |
| `GET /receipt-batches` | 银行回款批次卡 | 无（本期按设计稿全量返回，不另分页） | `batches[]{batch_key,batch_no,batch_date,batch_date_label,bank_label,month_tag,is_cross_month,order_count,rows[]{order_id,order_no,sign_date,month,month_label,sign_amount,points_text,status_label,status_tone},pending_amount,settled_amount}`；只列至少使一张订单 `company_pub` 对公积分结清的批；订单仅归使其对公结清的那一批一次；按结清到账日/批号倒序；无批空数组。批定义见 §4。 |
| `GET /rules?month=` | 规则/管理人/版本 | 可选签单月；无规则时为最近有签单订单月 | `selected_month,default_month,month_options,rule{version_label,effective_month,updated_at,sales_tiers[],follower_threshold_amount,follower_fixed_amount,follower_over_rate,receptionist_amount,manager_rate,summary_rows[]}|null,rule_summary,versions[],editable_months[],manager{current_id,current_name,locked,status_label,status_tone,hint,updated_at,options[]},rule_locked,can_edit_rule,start_month,is_empty`。`month_options`=有签单订单的月份（不写示例）；`start_month`=有规则时 MIN(effective_month)，无规则 null；`editable_months` 在无规则时=有订单月份，有规则时=可按 §5 创建/更新的月份（不含早于 start 的月、不含受影响区间已有 ledger 的月）；`rule.sales_tiers` 0–4 档；无规则 `rule=null`、`is_empty=true`。 |
| `PUT /rules/{effective_month}` | 保存/更新规则版本；首次保存同时确定不可前移的起始月 | JSON 同规则字段（金额/比率字符串；`sales_tiers[]` 可空数组）并必须带 `expected_updated_at`（该生效月尚无版本传 null；编辑已有版本传 GET 返回的 `rule.updated_at`）；禁止附加未知字段 | 成功 200 返回同 GET `/rules?month=effective_month` 最新数据；422 字段错误；40961 锁定；40965「不能早于已确定的起始签单月」；乐观版本不一致 40963「规则已被他人更新，请刷新后重试」。审计记 before/after；首次保存记录起始月。 |
| `PUT /managers/{month}` | 设置/清除管理人 | `{manager_user_id:int|null,expected_updated_at:string|null}`（未配置时 expected 为 null） | 成功 200 返回 rules 最新数据；manager 无效 422；已锁定 40962；并发更新 40963。审计。清除管理人时该月无 ledger 才允许。 |

补充：
- POST 预览/确认的 `selected_keys`：空、重复、格式非法或无法对应范围内订单的 key 返回 422；格式合法且指向范围内订单、但因数据变化不可选（含 key 已随分配/规则/管理人变更消失）的 key 返回 40960；实现固定为同一规则。`employee_id/month/batch_key` 非法 URL 参数按 AGENTS §8 丢弃或提示，不透传整页 422；服务端仍需校验。
- 写操作不返回“前端自行重算后的数据”；客户端成功后重新 GET 相关端点。确认成功后的 toast 用响应 batch_no。
- 所有接口只返回当前登录财务/管理员可见的真实数据，不返回 PII 以外的敏感字段；订单号、姓名可（内部系统），不带客户手机号/身份证/银行账号。日志/审计只写 order_id/员工 id/金额/批号，不记录整行数据。

## 8. 权限、错误、并发、审计与性能

- 所有新端点仅认现有 `finance.order.view`；无权限 403 `{code:40301,message:"无访问权限"}`，不满足于隐藏菜单；401 沿用。不新增权限键/不改角色种子/不授予被禁的 `performance.commission.*`。
- 新错误码：40960 数据/预览已过期须重预览、40961 规则生效影响已结算月、40962 管理人月已固定、40963 规则/管理人乐观锁冲突、40964 订单归属已锁、40965 创建早于起始签单月、**42265 绩效参数/规则校验**（42260 已由 `finance/imports` 的 `CODE_FILE_INVALID` 占用，不得复用）；实际编号以仓库错误码注册表为准不得复用已有码，message 中文；422 返回 `code/message/fieldErrors`。Pydantic 基础类型错误沿用全局 42201。
- 结算事务：统一锁序为“业务行 → 绩效全局写锁”：hooks 先锁订单/财务行，再在 `reconcile_performance` 内取 `pg_advisory_xact_lock(20261218,1)`；`POST /settlements` 必须先按 `order_id` 升序 `SELECT … FOR UPDATE` 锁定本次将写入归属快照的订单行，再取绩效全局写锁并 `expire_all()` 重读校验，禁止先取全局锁再 UPDATE 订单行（否则与 hooks 形成 ABBA 死锁）。锁内再按 person_id 排序锁 `performance_accounts` 行，使重算→验证 preview_token→写 ledger/account/payout 原子。任何规则/管理人/订单 hook 写同月需共享同一锁；不得只依赖前端禁用。幂等键唯一约束兜底。只读 `load_derived`/`get_rules` 取共享事务级 advisory lock，避免 READ COMMITTED 下多 SELECT 读到结算提交前后混合快照；写路径持排他锁后不再取共享锁。预览 token 绑定数据版本；当前为计划内容确定性 SHA-256，不可篡改金额/资格（confirm 始终重算），非 HMAC/随机会话，属可接受的完整性摘要。
- 审计：规则修改、管理人设置/清除、人工汇总结算、自动回调均需审计日志（操作人、时间、批次/版本、前后金额、受影响订单/人数）；不记客户 PII；审计失败随事务回滚。回调自动生成写明确 reason（导致改变的订单/事件，如取消）。
- 性能：按老板/员工/月查询需走索引；重算只在受影响月份，不逐单 N+1；回款批读取需一次取 receipts/import batches 映射；目标不前置存动态表。以真实数据量评估，不预建无依据缓存/队列。

## 9. 已确认口径（2026-12-18，无待确认阻塞项）

- **演示操作不实现**：只读核算 + 汇总结算/规则/管理人真实写，不复制改金额、改归属、取消/恢复、模拟场景。
- **业务确认门槛**：未确认不进入待结算/确认结算，但仍计入签单月点数；继续沿用 `finance_orders.commission_locked=false`（未通过单确认/驳回/改派锁定也不得结算）。
- **对公积分结清**：只要求 `company_pub` 对公积分应收项存在且全额结清，其他项不影响；无该项/金额 0 不算完成对公结算。
- **回款批归属**：归到使该订单 `company_pub` 结清的那笔到账所在批；导入批为一组，单笔补录为单笔批；每订单一次。前端展示的日期/银行取真实结清到账数据。
- **起始与历史**：最早规则版本生效月为起点；不预置/不预填规则数值；此前历史不回填、不设期初已发/待扣；最早生效月不可前移。
- **锁定**：订单在首次发生结算时锁定归属；规则/管理人从该签单月有首次 ledger 起锁；不做解锁/撤回。既有已允许的取消/签单商贷变化继续同事务回调；签单日期发生结算后锁定。
- **规则/管理人界面**：加签单月选择；管理人按签单月手工选启用的跟单员工、不自动继承；同生效月未锁定更新原版本，新月份新增版本；首次空表单，销售阶梯固定 4 行、可 0–4 档有效，从第 1 行连续，最后一档无上限。
- **提交流程**：用户 2026-12-18 明确授权按 055+056 前后端一并实施；允许在既有订单/财务服务内部增加同步 hook 和失败回滚，不改变既有对外接口契约与权限字典。

## 10. 自动化测试与验收清单（实现批准后）

1. **纯函数/金额（核心）**：四舍五入 half-up；销售阶梯上限等号、跨档、无上限；全额跳档；无分摊/100%/30% 分摊；分尾差不丢；最大余数法同余数稳定排序；跟单门槛内固定/超门槛；接待扣款且 follower net 不藏负；管理全公司分摊；取消删除基数后整月降档；路径与 `designs/performance` 的 3 月 4,000 万/九笔/尾单回调和 4 月 2,000 万样例对应（用假数据单测，不写生产数据）。
2. **回调/待扣**：已结条目目标下降形成负回调入 auto 批；不改原 ledger；同一员工多角色多月待扣汇总；余额=clamp 0；后续结算抵扣、不足结转、不转他人、无负 paid；正补差并入选中员工结算；未选员工不受影响；重复重算不重复挂账。
3. **规则/管理人**：首次空表/空态、4 行 0–4 档有效（0 档无销售目标）、连续性/上限/精度等校验；首条规则生效月即起点且后续不得前移/早于起点保存；历史不回填；生效区间锁定检查；同生效月更新 vs 新版本；历史/后续状态；有 ledger 月换管理人 409；before/after 审计；并发保存冲突。
4. **预览/确认**：只读预览不改账；选中 key 已失效 40960；令牌绑定数据/不能篡改；两个财务并发确认同一员工只发一次，后到不重复；同 Idempotency-Key 重试同批；失败事务无部分 ledger/payout；确认后余额、历史、KPI、页签刷新一致。
5. **对公积分与资格**：仅 `company_pub` 结清触发、其他应收项不全清也可结；无对公项/金额 0 不可结；未确认/未通过/驳回不可结但计入点数；导入批（假数据）与单笔补录批、跨月批、取消/回调；批归属用实现 `company_pub` 结清那笔到账的回执；重复/其他项到账不重复归属；既有财务回款/导入接口响应未变；服务内部 hook 使确认、取消、金额修改、回款在同一事务更新绩效（失败回滚）。
6. **权限/契约**：所有新增读写端点用 finance/admin 200、无权限 403，`performance.commission.*` 不授予不变；OpenAPI/生成类型齐全；既有后端测试、finance API 回归全绿；前端类型检查/构建。
7. **集成/E2E**：本地真实栈用假订单/假回款（`company_pub` 结清）跑通“首次空表设规则→业务确认→对公结清→五视图→筛选→跨月勾→预览→确认→取消回调→待扣→抵扣”，并核对页面与 API 同源；overdue/exports/小程序等不在范围不变。

## 11. 实施记录（2026-12-18）

- 已新增 `performance_rule_versions`、`performance_manager_assignments`、`performance_batches`、`performance_ledger_entries`、`performance_payouts`、`performance_accounts`、`performance_order_locks` 与迁移 `20261218_0030_performance.py`（`upgrade head` 验证通过；迁移幂等、不改既有表）。
- 已新增 `/api/v1/performance/*` 的 overview/pending/preview/settlement/history/debt/calculation/receipt-batches/rules/managers 路由，全部 `finance.order.view`；金额 Decimal→两位字符串，写操作审计动作 `performance.rule.save`、`performance.manager.save`、`performance.settlement.confirm`、`performance.adjustment.create` 已在审计字典登记。
- 已接入内部 hook：订单取消（`close.py`）、签单确认（`sign_confirm.py`，归属/签单日期首次结算后锁定）、业务确认（`business_confirm.py`）、改派审批（`reassignments.py`）、销售人分配（`sales_allocation.py`）、单笔回款（`finance/writes.py`）、回款导入确认（`finance/imports/confirm.py`）；在既有事务内调用 `reconcile_performance` 并随业务失败回滚。未改任何既有 HTTP 路径/请求/响应字段。
- 已生成并同步 `frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts`；新增 `frontend/src/lib/api/performance.ts` 与 `/performance` 页面组件。
- 已补 `backend/tests/test_performance.py`：纯整数舍入/最大余数分摊；首次空规则/0 档与不可前移起点；业务确认门槛、只认 `company_pub` 结清、待结/预览/确认/幂等/过期令牌；取消降档自动回调与下月抵扣；二级销售分摊/跟单/接待/管理佣金；导入批与单笔批归属、跨月筛选/权限/规则与管理人锁定/历史。**未自动化覆盖**：并发确认/并发 hooks 死锁、失败事务回滚、审计 before/after 内容、写接口 403 等；由 r9 审查临时探针补验（见 [REPORT-20261218-post-iteration-review-r9](../evidence/REPORT-20261218-post-iteration-review-r9.md)），不作为仓库单测覆盖。临时 SQL 造数 10 余组使用完整姓名假数据，验收后已从开发库清理。
- 验证证据：见 [REPORT-20261218-performance](../evidence/REPORT-20261218-performance.md) 与 `tmp/perf-live-*.png`、`tmp/perf-ui-flow.log`、`tmp/perf-mobile-*.png`、`tmp/perf-full-pytest.log`（tmp 不入库）。本文件为当前契约；不把实现中的临时脚本/截图提交仓库。
