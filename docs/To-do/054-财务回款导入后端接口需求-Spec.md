# 054 财务回款导入后端接口需求 Spec

- 状态：🧪 验收中（后端实现与自动化验证完成，待业务验收）
- 日期：2026-12-18
- 关联：[052 财务回款批量导入](052-财务回款批量导入.md) · [053 财务回款导入设计稿落地 Spec](053-财务回款导入-设计稿落地-Spec.md) · [字段清单-回款导入](../Base/字段清单-回款导入.md) · [049 财务订单模块后端接口需求 Spec](049-财务订单模块-后端接口需求-Spec.md)
- 用途：为 [053](053-财务回款导入-设计稿落地-Spec.md) 所需的后端新增能力与接口契约。**只新增，不改既有接口契约与行为**：不修改 `/api/v1/finance/orders*`、`/api/v1/finance/settlements*`、`/api/v1/finance/reminders*` 的路径、请求/响应字段、权限和计算口径；仅让既有到账记录展示字段在新导入回款时返回导入渠道（同一字段值变化）；不改订单/银行/认证/权限接口；不改权限字典；不改既有单笔回款、员工付款、垫付补贴逻辑。
- 业务依据：用户 2026-12-17 批注模板五列；2026-12-18 批注（1）每批导入只有一种口径，必须在导入前确认，不在导入后选择；（2）除对公、对私外还有对公补贴、阶段政策、特别政策；（3）导入表全部字段都要显示、同时显示系统匹配订单，没匹配上的报异常。用户 2026-12-18 要求先写 Spec 再执行。

## 1. 范围与硬约束

### 1.1 本期新增

| 能力 | 说明 |
|---|---|
| 回款导入模板 | 生成并下载五列 `.xlsx` 模板（含填写说明表，无示例数据） |
| 导入批次 | 上传 `.xlsx`、保存私有原件、异步解析与匹配、批次列表/详情、失败重试、关闭/取消、批次凭证 |
| 导入明细 | 逐行留存原始五列、解析值与异常；展示系统匹配订单、候选/未匹配说明、当前口径未结项、待入账/已入账/作废状态 |
| 强制批口径 | 上传时必填 `caliber`（五选一）；整批不可改；自动匹配、人工匹配、确认均只按该口径对应应收结算项校验 |
| 人工匹配 | 搜索/选择已放款且本批口径有未结项的财务订单，1–200 字原因，审计留痕；匹配后按本批口径重新校验 |
| 原子确认入账 | 一次确认当前全部可确认行，在同一事务生成 `finance_receipts` + `finance_receivable_settlements`；任一行失败全部回滚；并发/重试不重复入账 |
| 异常报告 | 按当前异常行下载 `.xlsx`（原五列 + 异常 + 原因），文本安全写入不执行公式 |
| 既有汇总集成 | 既有财务订单详情/银行结算的到账记录继续读取同一 `finance_receipts/settlements`；导入产生的回款 `channel` 显示 `回款导入 · {batch_no}`，不新增第二套应收/已收计算 |

### 1.2 明确不做

- 不改既有接口路径、请求/响应模型字段、权限键/角色默认权限、既有单笔回款/付款/垫付/提醒/导出行为与计算；不新增“回款导入专属权限”。
- 不做部分到账、拆项核销、自动分配、自动预选口径、导入后切换/逐行选口径、已入账撤销或修改、批次删除、原件下载界面。
- 不引入 Redis/Celery/新外部服务；异步解析使用进程内后台任务（见 §5.1），失败可重试；超时自动回收/分布式队列不在本期。
- 不做 OCR、CSV、`.xls/.xlsm`、银行直连、外部消息。

### 1.3 通用约定

- 路由前缀 `/api/v1/finance/imports`；沿用 `backend/app/api/routes/finance.py` 或新增独立 `imports.py` router 并注册；业务集中在 `backend/app/services/finance/imports/`（单文件 ≤500 行，按解析/匹配/确认/查询/导出拆，遵循 BE-01）。
- 所有新端点权限 `Depends(require_permission("finance.order.view"))`；无权限 403 `AppError("无访问权限", code=40301, status_code=403)`（沿用现有 require_permission）。无新增权限键。
- 同步 Session（BE-02）；关联逻辑外键 `xxx_id: int`（BE-03）；金额 `Numeric(14,2)`、`Decimal`（BE-07）；日期 `Date`、时间 `DateTime(timezone=True)`（BE-04）；业务日一律 `today_shanghai()`。
- 成功 200/202 返回 Pydantic；错误统一 `{code≠0,message,fieldErrors?,detail,request_id}`；Pydantic 校验 422 自动字段错误。字段名用中文提示。
- 审计：所有导入写操作复用现有 `finance.payment.import`（label 导入回款）动作码；确认时每笔新回款另写既有 `finance.receipt.create`（label 登记银行回款）审计。凭证/写入失败不伪审计。审计摘要不写客户姓名与原始明细（只写批次号、行号、金额、订单号/回款号、口径）。
- PII：日志、错误消息、审计摘要不得包含客户姓名、原始行值；测试与演示数据全部虚构。
- 新接口不接入幂等中间件（不修改既有中间件正则）；重复确认/重复匹配/重复关闭由行锁 + 状态判断 + 唯一约束保证不重复入账。

## 2. 数据模型（新增表与扩展列）

所有表/列命名、约束、索引显式；迁移幂等（`IF NOT EXISTS` / `DO $$`），命名 `20261218_0029_finance_imports.py`，`revision="20261218_0029"`，`down_revision="20261217_0028"`。不改 0026/0028。

### 2.1 `finance_import_batches`

| 列 | 类型 | 约束/说明 |
|---|---|---|
| `id` | Integer PK | 序列 |
| `batch_no` | String(32) unique NOT NULL | `HR-{YYYYMMDD}-{id:03d}`（id 全局序号；日期用创建时上海业务日；同 id 唯一） |
| `caliber` | String(20) NOT NULL | `company_pub` 对公 / `company_pri` 对私 / `company_sub` 对公补贴 / `stage` 阶段政策 / `special` 特别政策；上传时必填，不可改 |
| `file_name` | String(120) NOT NULL | 清洗后的上传原文件名 |
| `file_size` | Integer NOT NULL CHECK > 0 | 原始文件字节数 |
| `file_sha256` | String(64) NOT NULL | 原件 SHA-256 |
| `original_storage` | String(8) NOT NULL | `local` / `oss` |
| `original_key` | String(255) NOT NULL | 私有存储 key |
| `uploaded_by_id` | Integer NULL | 操作人 |
| `uploaded_by_name` | String(20) NULL | 操作人姓名快照 |
| `created_at` | DateTime(timezone=True) NOT NULL server_default now() | 上传时间 |
| `parse_status` | String(16) NOT NULL default `pending` | `pending` / `parsing` / `parsed` / `failed` |
| `parse_attempt` | Integer NOT NULL default 0 | 每次重试 +1 |
| `parse_started_at` | DateTime(timezone=True) NULL | 当前/上次开始 |
| `parse_finished_at` | DateTime(timezone=True) NULL | 完成/失败时间 |
| `parse_error` | Text NULL | 文件级失败原因（不含客户明细） |
| `closed_at` | DateTime(timezone=True) NULL | 关闭/取消时间 |
| `closed_by_id` | Integer NULL | 关闭人 |
| `closed_by_name` | String(20) NULL | 关闭人姓名 |
| `voucher_storage` | String(8) NULL | 批次凭证存储 |
| `voucher_key` | String(255) NULL | 私有 key |
| `voucher_name` | String(120) NULL | 清洗后的凭证名 |
| `voucher_uploaded_at` | DateTime(timezone=True) NULL | 凭证替换时间 |
| `voucher_uploaded_by_id` | Integer NULL | 凭证上传人 |
| `voucher_uploaded_by_name` | String(20) NULL | 凭证上传人 |

索引：`caliber`、`parse_status`、`closed_at`（实际按 `created_at/id` 排序列用 PK 即可，非必需可不建）。约束：`caliber IN (...)`、`parse_status IN (...)`。无 DB 外键。

### 2.2 `finance_import_rows`

| 列 | 类型 | 约束/说明 |
|---|---|---|
| `id` | Integer PK | 序列 |
| `batch_id` | Integer NOT NULL | 逻辑外键 `finance_import_batches.id`，索引 |
| `row_no` | Integer NOT NULL | 数据行序号，从 1 起（不含表头；与设计稿 `#1` 对齐）；`(batch_id,row_no)` 唯一 |
| `raw_client_name` / `raw_loan_amount` / `raw_settlement_amount` / `raw_branch_name` / `raw_received_date` | Text NULL | 原五列单元格文本留痕（数值/日期原生值转文本）；不改写 |
| `client_name` | String(50) NULL | 归一后主贷人（有效时） |
| `loan_amount` | Numeric(14,2) NULL | 归一后商贷金额（元） |
| `settlement_amount` | Numeric(14,2) NULL | 归一后结算金额（元） |
| `branch_name` | String(200) NULL | 归一后银行支行原文 |
| `received_date` | Date NULL | 解析后回款日期 |
| `data_issue_code` | String(32) NULL | 行级格式/未来日期错误：`client_invalid` / `branch_invalid` / `loan_amount_invalid` / `settlement_amount_invalid` / `date_invalid` / `date_future`；格式错误不可人工匹配 |
| `data_issue_message` | String(255) NULL | 行级错误原因（不含客户姓名） |
| `finance_order_id` | Integer NULL | 自动或人工匹配到的财务订单；可为空（未匹配）；不存 DB 外键 |
| `match_method` | String(8) NULL | `auto` / `manual`；人工匹配覆盖原匹配 |
| `match_issue_code` | String(32) NULL | 解析时无法绑定唯一订单的原因：`branch_unresolved` / `branch_ambiguous` / `no_candidate` / `multiple_candidates`；人工匹配后清空 |
| `candidate_order_ids` | JSONB NULL | 多候选时保存所有候选财务订单 id（列表，最多原始全量；展示时映射）；其他情况 null |
| `duplicate_flag` | Boolean NOT NULL default false | 同批五列完全相同（归一值相同）；仅 `manual` 后清除；为 true 时仍异常 |
| `manual_reason` | String(200) NULL | 人工匹配原因 |
| `matched_by_id` / `matched_by_name` | Integer/String(20) NULL | 人工匹配操作人/姓名快照（自动为空） |
| `matched_at` | DateTime(timezone=True) NULL | 人工匹配时间 |
| `created_at` | DateTime(timezone=True) NOT NULL server_default now() | 行导入时间 |

索引 `batch_id`、`finance_order_id`；唯一 `(batch_id,row_no)`；约束 `match_method IN ('auto','manual')`（NULL 允许）。不持久化“待确认/异常”状态——它们依赖当前系统未结项与日期，由查询/确认时按 §3/§6 动态评估；已入账由 `finance_receipts.import_row_id` 判定，已作废由 `batch.closed_at IS NOT NULL AND 无回款` 判定。

### 2.3 扩展既有 `finance_receipts`（仅新增可空列，不改变现有列语义）

| 列 | 类型 | 约束/说明 |
|---|---|---|
| `import_batch_id` | Integer NULL | 批量导入来源批次；单笔登记为 NULL；索引 |
| `import_row_id` | Integer NULL | 批量导入来源行；单笔登记为 NULL；唯一约束 `uq_finance_receipts_import_row`（同一行只生成一笔回款；Postgres 多 NULL 允许） |

新增列全部在 0029 迁移中 `ADD COLUMN IF NOT EXISTS` + `CREATE UNIQUE/INDEX IF NOT EXISTS`；回滚只删除本次新增，不影响存量回款。ORM `FinanceReceipt` 增加两列。

### 2.4 既有读路径的显示集成（仅值，不改契约）

- `FinanceReceipt` 新增列后，`app/services/finance/views.py` 的 `build_records` 对 `receipt.import_batch_id` 非空时：`channel = f"回款导入 · {batch_no}"`；`reference_text` 写 `未上传凭证（选填）· 批量导入` 或 `{voucher_name}（选填）· 批量导入`；`allocation_text` 继续按已生成结算项名称与金额。`last_receipt_channel` 同步返回上述渠道。单笔登记回款/付款保持既有文案（既有测试不改）。为减少查询，详情/列表计算数据可一次批量查询涉及的 `FinanceImportBatch.batch_no`，不得 N+1。银行结算到账记录的 `channel` 同样随 `FinanceReceipt` 映射自动变更，不改其 schema。

## 3. 口径、状态与展示规则

### 3.1 口径枚举与结算项

| API `caliber` | 页面名称 | 对应 `ComputedOrder.receivables` 的 `item_key` |
|---|---|---|
| `company_pub` | 对公 | `company_pub`（对公积分） |
| `company_pri` | 对私 | `company_pri`（对私积分） |
| `company_sub` | 对公补贴 | `company_sub` |
| `stage` | 阶段政策 | `stage` |
| `special` | 特别政策 | `special` |

`caliber_label` 由后端返回；同批口径持久化在 batch，不可在接口中修改。每行只取该 batch.caliber 对应的唯一应收结算项，不汇总其他口径。该口径未结项金额为 0/不存在或已结清均为异常；不拆项。

### 3.2 批次展示状态

- `parse_status` 独立返回；业务 `status`（用于徽标/列表）枚举：
  - `pending_parse`「待解析」、`parsing`「解析中」、`parse_failed`「解析失败」；
  - `pending_review`「待核对」（已解析、未关闭，尚无已入账行）；
  - `partial_posted`「部分入账」（已解析、未关闭，已有已入账行且仍有未入账行/异常）；
  - `posted`「已入账」（已解析、未关闭，全部行已入账）；
  - `closed`「已关闭」（已关闭且有已入账行）；`cancelled`「已取消」（已关闭且无已入账行）。
  判定优先：解析中/失败/未完成 > closed（有入账 closed 否则 cancelled）> 全部入账 posted > 有入账 partial_posted > pending_review。`status_label` 返回中文。
- `read_only`：普通业务写操作（人工匹配/确认/关闭/凭证）的只读标记；`true` 当批次不是最新批次，或已 closed，或解析失败/待解析/解析中。最新且已解析未关闭为 `false`。最新解析失败批次允许通过 `retry` 重新解析（不属于普通业务写操作），由前端结合 `latest_id` 判断重试按钮。
- `posted_count` = 有 `import_row_id` 回款的来源行数；`total_count` = 明细行数（解析成功时；解析中可为 0 或已存在行数量）；`ready_count`、`exception_count` 按第 4 节动态评估（仅未关闭批次/仅解析完成时；已入账、已作废不计入异常）。
- `matched_row_count` = `finance_order_id IS NOT NULL` 的行数（含金额异常但已匹配）；`matched_order_count` = 非空 finance_order_id 去重数；`unmatched_row_count` = 无 finance_order_id 行数。
- `confirm_rows` / `confirm_total`：当前动态可确认（`status=ready`）行数/金额合计；已关闭或解析中为 0。

### 3.3 行响应状态

每行 `status`：`ready`「可确认」/ `exception` 异常 / `posted`「已入账」/ `voided`「已作废」。
`exception_code` / `exception_label` / `exception_message` / `can_manual_match` 由后端按当前数据库状态计算：

| code | label | 产生条件 | 可人工匹配 |
|---|---|---|---|
| `client_invalid` | 主贷人异常 | 原始行解析失败/归一后为空或长度不在 1–50 | 否（修正重传） |
| `branch_invalid` | 银行支行异常 | 银行支行为非文本/公式，或归一后长度超过 200 | 否（修正重传） |
| `loan_amount_invalid` | 商贷金额异常 | 商贷金额为空、格式非法、<0、>2 位小数、超 Numeric(14,2) 或公式 | 否 |
| `settlement_amount_invalid` | 结算金额异常 | 结算金额为空、格式非法、≤0、>2 位小数、超 Numeric(14,2) 或公式 | 否 |
| `date_invalid` | 日期异常 | 回款日期为空/无法解析为 Excel 日期或 YYYY-MM-DD | 否 |
| `date_future` | 日期晚于今天 | 解析时回款日期晚于上海今天 | 否 |
| `branch_unresolved` | 支行无法解析 | 银行支行归一后为空、无匹配机构（含停用机构） | 是（人工选订单） |
| `branch_ambiguous` | 支行重名 | 全称/名称精确匹配到多个机构 | 是 |
| `no_candidate` | 未匹配 | 支行解析唯一但全量财务订单中同机构+同主贷人无候选 | 是 |
| `multiple_candidates` | 命中多单 | 同机构+同主贷人命中 ≥2 张订单（即使仅一候选金额相符） | 是 |
| `duplicate_in_batch` | 疑似重复 | `duplicate_flag=true` 且非人工已处理 | 是 |
| `not_disbursed` | 订单未放款 | 已匹配订单未确认放款 | 是（可改配其他已放款订单） |
| `no_outstanding` | 无该口径未结项 | 已匹配订单不存在/已取消、或本批口径无应收项、或该项已整项结清 | 是 |
| `loan_amount_mismatch` | 商贷金额不符 | 模板商贷金额 ≠ 该订单放款商贷额（`ComputedOrder.base`，元） | 是 |
| `settlement_amount_mismatch` | 金额不符 | 本批口径对应未结项金额 ≠ 模板结算金额 | 是 |
| `same_item_conflict` | 同批争用同一结算项 | 同一批内多行可确认且指向同一 `finance_order_id` + 同一 `caliber` 项 | 是（人工匹配到其他订单解决） |
| `order_unavailable` | 匹配订单失效 | 已匹配的财务订单不存在/注销/取消 | 是 |

`can_manual_match = not data_issue_code and not posted and not voided and not batch.closed and batch.parse_status == parsed`（数据问题必须修正重传，不提供按钮）；`status` 判定优先级：已入账（有来源回款）→ 已作废（closed 且无回款）→ 数据格式问题 → 人工匹配命中后按当前订单校验（不检查 duplicate/初配问题）→ 自动匹配时 `duplicate_flag` → `match_issue_code` → 当前订单动态校验。动态校验顺序：`order_unavailable` → `not_disbursed` → `no_outstanding` → `loan_amount_mismatch` → `settlement_amount_mismatch` → `ready`。若 `date_future` 等数据问题存在永远异常。
`exception_message` 中文，最多 255 字，必须含至少一个可读原因；例如「本批对私口径未结合计 13,000.00 积分，导入结算金额 12,000.00 积分，差额 1,000.00 积分。」「本批对公补贴口径下该订单无未结项。」；不要泄露其他订单的客户信息。
`candidate_order_nos`（响应）由 `candidate_order_ids` 映射为真实财务订单号 `finance_no`；多候选 ≥2 时返回最多 5 个，超出用 `candidate_count` 告知；UI 显示前两个「等 N 张」。
`matched_order`（响应可选内嵌）：`finance_order_id`, `finance_no`, `order_no`, `client_name`, `institution_name`, `loan_amount`, `item_name`, `item_total`, `item_outstanding`, `difference_amount`（结算金额 − 本批口径未结项；可负；无项为 null）。`posted` 行还要 `receipt_no`。
`raw_*` 为原始文本，`raw_*` 永远在；`client_name/branch_name/loan_amount/settlement_amount/received_date` 可为 null 表示解析失败，前端回退原值显示。

## 4. 解析、匹配与动态评估

### 4.1 文件与模板

- 仅 `.xlsx`（文件扩展名 `.xlsx` 且内容为有效 ZIP/openpyxl 可打开，不区分大小写）；文件 ≤ `finance_import_max_bytes`（默认 10MB，可复用常量 10*1024*1024）；≤2000 非空数据行；超出/格式报错为文件级失败（上传后批次 `parse_failed` + `parse_error`；`file` 缺失/口径非法等上传请求问题直接 422）。
- 资源边界（审查后补充）：ZIP 成员数 ≤512、解压后总大小 ≤100MB、工作表按实际物理行与每行单元格数计数 ≤10000 行 × 256 列（不信任 XLSX `<dimension>` 声明，先 `reset_dimensions()` 再流式遍历）；超出按文件级解析失败提示，避免压缩炸弹/超宽表耗尽进程或偏小 dimension 静默丢行。业务校验仍只按非空数据行 ≤2000 计。
- 模板由后端生成：工作簿首表「回款导入模板」，列 A–E 严格为 主贷人名字 / 商贷金额 / 结算金额 / 银行支行 / 回款日期，无样例行；第二表「填写说明」列出五列格式、单位、口径规则、只支持 .xlsx、≤10MB/≤2000 行；文件名 `回款导入模板.xlsx`。模板下载不依赖任何批次/口径，不需要登录以外的参数，不创建审计。 
- 解析取第一个工作表，首行为表头；表头去首尾空白后必须精确包含五个列名各一次；缺少/重复为整批失败；额外列忽略但任一单元格有内容的行都保留为明细（与字段清单一致），必需列缺失按对应行级异常记录。行号=数据行顺序（从 1 起）。
- 文本归一：去首尾空白、Unicode NFKC、连续空白折叠为一个空格；主贷人名字归一后 1–50；银行支行 1–200；不模糊、不做别名/繁简/同音；主贷人非文本/公式/超长记 `client_invalid`；支行非文本/公式/超长记 `branch_invalid`；支行空白仍按缺失进入 `branch_unresolved`（可人工匹配，字段清单口径）。
- 金额：接受数值单元格或纯十进制文本（仅普通小数，不含货币符号/千分位/百分号/公式）；使用 `Decimal(str(value))`；不允许 >2 位小数（末尾 0 可接受）；商贷金额 ≥0、结算金额 >0；≤ Numeric(14,2) 上限；不四舍五入；非法/公式单元格为格式异常，保留 raw 文本。 
- 日期：接受 Excel 日期单元格（date/datetime）或 `YYYY-MM-DD` 文本（严格日期）；不得晚于上海今天；未来日期记 `date_future`；无效日期 `date_invalid`；原始文本保留。 
- 空文件/无数据行 → 整批解析失败「文件中没有可导入的数据行」。 
- 解析只读取，不执行公式：`load_workbook(..., read_only=True, data_only=False)`；主贷人、金额、日期、支行列若以 `=` 开头按格式异常处理（不取缓存结果），不记录原始客户姓名到日志。

### 4.2 解析时匹配（保存快照）

1. 在全部机构（含停用）中按归一后的输入精确匹配 `BankBranch.full_name` 或 `BankBranch.name`；不按银行简称。若精确 matches = 0 → `branch_unresolved`；>1 → `branch_ambiguous`；=1 → 取该分支。
2. 候选财务订单：所有未取消的财务订单（`load_all_computed`/`load_pairs` 口径，排除已取消按揭单）中，归属解析出的机构（以现有 `ComputedOrder.branch_id` 对应 `order.bank_branch_id`）且主贷人姓名归一后等于模板值。先按全量候选判断唯一性，再校验状态/未结/金额（金额不用于消除重名）。
3. 零候选 → `match_issue_code=no_candidate`；多候选 → `multiple_candidates` 并保存 `candidate_order_ids`；唯一候选 → `finance_order_id=候选`、`match_method='auto'`。
4. 同批五列完全相同（归一后的 client_name、branch_name、loan_amount、settlement_amount、received_date 全部相等，且格式有效的行）：所有这些行 `duplicate_flag=true`；若其唯一候选则仍绑定 `finance_order_id` 供展示；动态状态为异常 `duplicate_in_batch`，可人工匹配（人工匹配后清除 duplicate_flag 并置 manual）。
5. 没有系统订单的行只写 `match_issue_code` 或 `data_issue_code`；data_issue 行不参与自动订单匹配。 
6. 解析结果落库一次（解析任务完成时覆盖该批次旧行：重试重新解析先删除旧行再写入，旧任务按 attempt 校验不得覆盖新结果）；不生成回款或结算项。

### 4.3 动态评估（查询/候选/确认共用）

- 计算所需数据复用 `load_all_computed`/`load_one_computed` 的现有真源；不得在前端/导入模块重写应收公式。`ComputedOrder.receivables` 项 `total` 为应收总额，`paid` 为已结金额，`outstanding` 为未结；只取 batch.caliber 对应的 `item_key`。
- 对每行，先按 §3.3 顺序得到状态；`ready` 条件=：非 closed、有 finance_order_id、无 data_issue、非 duplicate（若 auto）、当前订单 disbursed、对应口径 item 存在且 `outstanding > 0`、`loan_amount == calc.base`（元）、`settlement_amount == outstanding`、`data_issue_code IS NULL`、`received_date <= today`。`item.outstanding` 已扣除当前已结项；模板预设显示的本批口径未结合计等于 outstanding。 
- 若 `item.total` 有但已结清/部分结清等，只展示当前未结金额；已结清为 `no_outstanding`（异常）。 
- `not_disbursed` 判定 `ComputedOrder.disbursed`；`loan_amount` 校验对已放款订单用 `calc.base`（放款商贷额，元，两位）；未放款先报未放款。
- 当前已入账行：存在 `finance_receipts.import_row_id=row.id` → `posted`，`result` 显示 receipt_no，不受 closed/后续状态变化影响；绕过其他异常计算（已入账为终态）。 
- 批次 closed 且无来源回款 → `voided`；其余状态不再可写。 
- 所有查询按 `row_no` 升序；列表按 `id DESC`。

## 5. 接口契约

统一前缀 `/api/v1/finance/imports`，成功 JSON 使用 Pydantic 模型（金额 `Money` 两位字符串、日期 ISO `YYYY-MM-DD`、时间 ISO `+08:00` 或沿用 `CnDateTime`）。`FieldErrors` 键与请求字段同名（`file`、`caliber`、`finance_order_id`、`reason`、`voucher`、`batch_id`）。分页：`GET list` 返回最多 20 条，无分页形状（列表即全部最近批次；按 need 只取 20）。

### 5.1 列表与详情模型

`FinanceImportBatchSummary`：
`id,batch_no,caliber,caliber_label,file_name,file_size,uploaded_by_name,uploaded_at,status,status_label,parse_status,total_count,posted_count,ready_count,exception_count,closed_at,read_only`
（文件大小文案由前端格式化）

`FinanceImportBatchDetail`（继承 summary）额外：
`parse_error,parse_attempt,parse_started_at,parse_finished_at,closed_by_name,voucher_name,voucher_uploaded_at,voucher_uploaded_by_name,rows:list[FinanceImportRowResponse],matched_row_count,matched_order_count,unmatched_row_count,confirm_count,confirm_total,confirm_item_count,confirm_order_count,excluded_count,posted_total,today`（其余继承 Summary）
`rows` 解析中/失败可为空列表；`status` 代表业务状态，前端轮询 `parse_status` 判断是否继续。

`FinanceImportRow`：
`id,row_no,raw_client_name,raw_loan_amount,raw_settlement_amount,raw_branch_name,raw_received_date,client_name,loan_amount,settlement_amount,branch_name,received_date,status,status_label,exception_code?,exception_label?,exception_message?,can_manual_match,is_manual,matched_order: FinanceImportMatchedOrder|null,candidate_order_nos:list[str],candidate_count,receipt_no?,posted_at?`
（字段为空用 null；金额用 Money；原始文本即便无效也返回；`is_manual` 来自 match_method='manual'；`matched_order` 为嵌套对象：`finance_order_id,finance_no,order_no,client_name,institution_name,loan_amount,item_name,item_total,item_outstanding,difference_amount`，未绑定订单时为 null。`status_label` 为可确认/异常/已入账/已作废，异常原因单独用 `exception_*`）

`FinanceImportCandidate`：
`finance_order_id,finance_no,order_no,client_name,institution_name,loan_amount,item_name,item_total,item_outstanding,unsettled_item_count?`（计 1）、`loan_amount_wan?` 可不返回由前端换算。候选仅已放款、未取消、本批口径对应结算项未结清（`outstanding >0`）的订单，按 `finance_order_id DESC`，最多 50；q 搜 finance_no/order_no/客户/机构，忽略大小写，最长 64；无匹配返回空数组。

### 5.2 端点

| 方法/路径 | 请求 | 响应 | 说明/错误 |
|---|---|---|---|
| `GET /template` | — | xlsx `回款导入模板.xlsx` | 权限；不创建批次；下载头 `attachment; filename*=UTF-8''…` |
| `GET ""` | — | `{items: FinanceImportBatchSummary[], max_file_bytes, max_rows}` | 权限；items 按上传时间/id 倒序最多 20 |
| `POST ""` | multipart `file`(xlsx), `caliber`(enum) | 202 `FinanceImportBatchDetail` | 校验 file 存在/扩展/大小/caliber；保存原件；创建 batch pending + 保存原始字节后提交；调度后台解析（见 §5.3）。非 xlsx 扩展/超大直接 422（`file` fieldError）或创建失败批次？契约：扩展名/大小/缺 file → 422；有效 xlsx 内容/表头问题 → 创建批次后 `parse_failed`。 |
| `GET /{batch_id}` | — | `FinanceImportBatchDetail` | 不存在 40410；越界 id 按不存在 40410 |
| `POST /{batch_id}/retry` | 无 body | 202 `FinanceImportBatchDetail` | 仅最新且未关闭、parse_status=`failed` 可重试；已关闭 40951、非最新 40954、其他状态 40952；原子将 attempt+1、状态 pending/parsing 并清 parse_error、清旧行；调度后台；返回新详情 |
| `GET /{batch_id}/candidates` | query `q` ≤64 | `{items: FinanceImportCandidate[], total}` | 仅已解析批次；返回 §5.1 候选；未解析 40950；q 为空全量最多 50 |
| `POST /{batch_id}/rows/{row_id}/match` | JSON `{finance_order_id:int>0, reason:str 1..200}` | `FinanceImportBatchDetail` | 行不存在 40411；批次不存在 40410；批次未解析/只读/closed → 409；行 data_issue → 422；目标订单不是已放款或该口径无未结项 → 422/409（`finance_order_id` fieldError 中文）；reason 必填/超 200 → 422 `reason`；成功写 order_id、method=manual、reason、操作人/时间、清 issue/duplicate；不生成回款；审计。匹配后若金额仍不符继续异常并正常返回。 |
| `POST /{batch_id}/confirm` | 可选 JSON `{expected_rows: [{row_id, finance_order_id}]}`（前端必传；`expected_rows` ≤2000、row_id 不重复、两个 id 均 1..2^31-1） | `FinanceImportBatchDetail` | 见 §6；解析未完成/只读? 已解析未关闭可；closed → 409；若带 `expected_rows`，与锁内当前 ready 的 `(row.id, row.finance_order_id)` 集合不一致 → 40953 且不写入（覆盖新增/移除行与同额改配订单）；无可确认行且集合一致 → 200 当前详情（幂等无写入）；数据冲突 → 409 或 422 并全部回滚；成功后返回最新详情。无 body 旧调用仍兼容（不携带快照）。 |
| `POST /{batch_id}/voucher` | multipart `voucher` | `FinanceImportBatchDetail` | 仅在批次存在且未 closed 时允许；复用 `storage.read_voucher`（PDF/JPG/PNG/WebP ≤10MB，`voucher` fieldError）；替换旧凭证成功提交后删除旧文件；写审计；存储失败 50301 |
| `POST /{batch_id}/close` | 无 body | `FinanceImportBatchDetail` | 已 closed → 200 当前详情（幂等）；pending/parsing → 409 正在解析；已解析/失败可关；设置 closed_at/by；不删除/不改回款；审计；返回详情 |
| `GET /{batch_id}/errors` | — | xlsx | 当前异常行（status=exception）原五列+异常 label+reason；无异常 → 422（无内容可下载）；不存在/未解析按 404/409；filename `回款导入异常明细_{batch_no}.xlsx`；文本以纯文本安全写入（防公式）；不新增审计动作 |

### 5.3 异步解析

- 上传/retry 在事务内设置状态并提交原始文件后，通过 FastAPI `BackgroundTasks` 调用 `run_parse(batch_id, attempt)`；后台任务用独立 `SessionLocal`，不依赖请求 Session。 
- 任务入口先原子条件更新：`UPDATE finance_import_batches SET parse_status='parsing', parse_started_at=now() WHERE id=:id AND parse_attempt=:attempt AND parse_status IN ('pending','failed')`；未命中（已被新任务/关闭/已解析）直接返回，旧任务不得覆盖新结果。 
- 解析成功：在一个事务中删除该 batch 旧 rows、插入新 rows（按 §4），更新 `parse_status='parsed'`、`parse_finished_at`，仅当 attempt 仍匹配；失败：回滚 rows 改写，更新 `parse_status='failed'`、`parse_error`（中文、截断 1000、不含原始客户 PII）、`parse_finished_at`；不抛出未捕获异常。重复重试幂等。
- 不使用外部队列；解析实现 `run_in_executor`/后台线程中读文件+CPU 解析（BE-02），写库回主线程 session；解析过程不写日志中的行内容。 
- 页面轮询 `GET /{id}` 直到 `parse_status not in ('pending','parsing')`；后台任务崩溃/进程重启导致的长期 parsing 不在本期自动恢复（不伪装完成）；可人工重新上传/后续另立需求。

### 5.4 错误码（新增，不复用他人含义）

- 40410 回款导入批次不存在；40411 明细行不存在。
- 40950 批次尚未解析完成，请稍候重试；40951 本批已关闭，不可继续操作；40952 仅解析失败的批次可重新解析；40953 可入账数据已发生变化，请刷新后重试；40954 批次当前不可人工匹配（只读/历史/已关闭）；40955 可确认行存在冲突，需整批刷新；40956 该行已入账，不可再次人工匹配。
- 42260 文件类型/上传文件不符合要求；42261 文件级解析失败（created 后为 parse_failed 状态，不直接 422）；42262 人工匹配原因不合法（或复用 422 `fieldErrors.reason`）；42263 人工匹配订单不满足本批条件；42264 无可下载的异常明细。
- 接口层 `AppError` 消息均为中文；`fieldErrors` 对 multipart/file/caliber/reason/finance_order_id/voucher 键名固定。

## 6. 确认入账（唯一写入点）

1. 权限通过后，在一个数据库事务内：`SELECT finance_import_batches WHERE id=:id FOR UPDATE`；若不存在 40410；`closed` 40951；`parse_status != parsed` 40950；`read_only`（非最新）40954? 若仅允许最新批次写，返回 40954/409?；用户 053 约定旧批次只读，后端也不得写旧批次。
2. 读取该批 rows 并动态评估（当前 DB 状态）；`ready_rows = [row.status == ready]`；若带 `expected_rows` 且 `(row_id, finance_order_id)` 集合与 `ready_rows` 不一致 → 40953（用户预览后并发变化，不写入，前端刷新后需重新确认）；若无 ready → 提交/无写入，返回当前详情（200，幂等）；若批次有 ready 但校验/锁定后变为不 ready 或订单绑定变化 → 整批 rollback 并 40953/40955。
3. 按 `finance_order_id` 去重升序调用既有锁协议：对每个不同订单调用 `lock_finance_order_for_write` 或按 id 升序 `lock_finance_orders_for_write`（父订单→财务单），锁后再用 `load_finance_data` + `compute_pairs`/`compute_order` 重算最新应收；确保与单笔回款/垫付补贴锁顺序一致。 
4. 对每个 ready 行：取 `ComputedOrder.receivables` 对应 `item_key`；要求 item 存在、`outstanding >0`、贷款金额等于行 `loan_amount`、`outstanding == row.settlement_amount`、`received_date <= today`；同一事务中检查同一 `(finance_order_id, caliber)` 只能被一行使用，若冲突 → rollback + 40955（或 40953），不生成任何回款/结算项。 
5. 生成回款：复用 `_next_id(db,"finance_receipts")`（已有 helper）生成 `receipt_no=RC-{received_date:%Y%m%d}-{id:04d}`；插入 `FinanceReceipt(amount=row.settlement_amount, received_date=row.received_date, finance_order_id=..., import_batch_id=batch.id, import_row_id=row.id, voucher_* = None, operator=current, created_at=now)`；插入 `FinanceReceivableSettlement(finance_order_id, item_key, item_name=item.name, amount=item.total/当前 outstanding, receipt_id, settled_at=now)`。`amount` 为行结算金额，必须等于该项当前 outstanding（全项）。 
6. 写审计：每个成功行写 `finance.receipt.create`（object_type="finance_order"、object_name=财务单号、摘要含 receipt_no、金额、批次号/行号；after 含 receipt_no、item_keys、导入批次），并为批次写 `finance.payment.import` 一条或每行？契约：每行一条 `finance.receipt.create`，整批一条 `finance.payment.import`（object_type="finance_import_batch"、object_id=str(batch.id)、object_name=batch.batch_no、摘要「确认回款导入 N 行 · 金额 X 积分」、after 仅含 batch_no/行号列表/金额，不含客户 PII）。 
7. 若任一步失败：整体 rollback（包括已写 receipt/settlement/audit/行更新），不清理既有文件（无文件）；返回 40953/40955 中文错误，前端刷新详情。成功后 commit；返回重新读取的 batch detail（可在事务内组装，commit 后不因读取失败造成已提交 5xx；建议与既有 write 一致，commit 前 get_detail）。
8. 已入账行 `status=posted`；其 `import_row_id` 唯一约束 + `finance_receivable_settlements(finance_order_id,item_key)` 唯一约束兜底防重复；重复 confirm 时已 posted 行不再选中（若全 posted → 无 ready，200 返回当前详情）。
9. 事务不修改既有 `finance_orders` 的任何字段或其他表；应收/已收由既有计算读取新 settlement/receipt 自动变化，银行结算/订单详情/提醒同步更新（C3）。

## 7. 审计、权限与隐私

- 所有 `/finance/imports*` 端点（含 GET）要求 `finance.order.view`；无权限 403（沿用 `require_permission`），不新增权限键/角色默认权限。
- 审计动作：上传、重新解析（如成功调度）、人工匹配、确认（批次级+每行回款级）、凭证上传/替换、关闭/取消均写 `finance.payment.import` 或既有 `finance.receipt.create`；模板/候选/列表/详情/异常报告下载不写审计（只读）。
- 审计摘要/前后 JSON 不含客户姓名、身份证、手机号、原始明细行；可含 batch_no、row_no、金额、订单号、receipt_no、口径、原因（原因由财务填写，仍只写审计）。 
- 上传文件/凭证放私有存储（`order_attachment_dir` 本地或 `oss_endpoint` + 前缀；不生成公开 URL）；清理失败只记日志；不复制到 `designs/` 或静态目录。 
- 不在日志打印原始 Excel 行、客户姓名、金额明细；错误消息不回显客户姓名（需可读可定位：行号+错误类型）。
- 文件下载均鉴权；报告中所有文本（原列值、原因）必须作为文本写入：清除 XML 1.0 非法控制字符，字符串单元格显式 `data_type="s"`/安全写法，禁止以 `=`/`+`/`-`/`@` 开头被 Excel 当公式；测试验证。

## 8. 测试与验收

后端新增测试（建议 `backend/tests/test_finance_imports.py` 等，自建虚构订单/机构/Excel，不依赖真实客户）：

1. 模板：下载 content-type/文件名；首表表头五列且无数据；填写说明表存在；权限 403。
2. 上传解析：有效 xlsx、空行忽略、额外列忽略、缺列/重列/坏文件/空文件/超行数/超大/非 xlsx；原值与行号正确；公式/千分位/币种/超 2 位小数/负数等行异常；日期格式/未来日期；文本归一；原始五列保留。
3. 批口径与匹配：五种口径各自对应相同订单不同应收项金额；多候选、零候选、机构无法解析/重名、商贷金额不符、本批口径无未结项/已结清、未放款、已取消、同批重复五列；匹配候选只返回已放款且该口径未结订单；手动匹配修改 order/method/reason/审计；非法订单/无未结/原因/已关闭/只读/金额仍不符。
4. 查询：详情汇总（总/匹配/未匹配/准备/异常/已入账/已作废）、行状态与原始字段、只读批次、状态标签、候选分页/搜索。
5. 确认：单次/分批（部分入账）、五类口径各结清对应 item、事务原子（制造一行失败则无任何回款/结算项/审计半写入）、重复 confirm 不重复、并发确认、同一订单同口径两行冲突、已有单笔/其他批次并发结清后的刷新、回款编号/关联、已生成 receipt 的 channel 与现有订单详情/银行结算/提醒读取一致；不改既有单测。
6. 关闭/取消、凭证替换/非法格式/大小/存储失败、失败批次 retry 与旧 attempt 不覆盖、审计动作/无 PII、权限 403、异常报告安全文本与无异常错误。
7. `gen-api.sh`：OpenAPI 生成 PC/小程序 TypeScript 类型无手改；类型检查/lint/build。
8. 本地真实栈（后端 8000/前端 3000）用虚构数据/Excel 走通并保留 `tmp/` 证据：上传前口径选择、五类解析、全部五列与匹配订单展示、异常、人工匹配、确认入账、到账渠道回显、关闭/凭证/模板/异常报告、历史只读、无权限。

## 9. 实施顺序与待确认

1. 文档：新增 053/054，更新 052/字段清单/索引/旧说明文案（本次已做）。
2. 后端：模型+迁移 0029 → 模板/解析/匹配 → 查询/候选/人工匹配 → 确认 → 关闭/凭证/报告/retry → 既有到账记录渠道显示 → 测试。
3. OpenAPI/生成类型 → 前端 API client → `/finance/imports` 页面与组件 → 旧文案/入口清理 → `tsc/pnpm build`.
4. 本地真实栈验收与截图/日志（仅 `tmp/`），回写实施记录。

待确认口径：无阻塞业务问题（五类口径与批内单选由用户 2026-12-18 批注确认；五列模板与字段规则见字段清单）。未确认事项（原件下载、撤销导入、管理员改删、解析超时自动回收、CSV 等）不做，另立需求；若实现中发现与既有 049 行为冲突，以不改既有接口契约为先并回报用户。

## 10. 实施记录

- 2026-12-18：按用户要求先写 Spec；明确新增 `finance_import_batches`、`finance_import_rows`、`finance_receipts` 两个可空导入关联列及 `/api/v1/finance/imports*` 端点；不改既有接口契约为硬约束，开始实现。
- 2026-12-18：实现完成并进入验收。新增模型 `FinanceImportBatch/FinanceImportRow`，`FinanceReceipt` 新增 `import_batch_id/import_row_id`，幂等迁移 `20261218_0029_finance_imports.py`（已应用到本地开发库）；实现 11 个端点：模板下载、列表、上传（multipart `file`+必填 `caliber`）、详情、重试、候选、人工匹配、确认、凭证、关闭、异常报告；解析用后台独立会话 + `parse_attempt` 围栏，确认用批次锁 + 订单锁后重算 + 单事务写 `finance_receipts/finance_receivable_settlements` + 唯一约束兜底，不改既有单笔收付款/提醒/导出。导入回款在既有详情/银行结算记录中显示 `回款导入 · 批次号`（仅 channel/reference 值）。**测试实况（2026-12-18 审查更正）**：`tests/test_finance_imports.py` 仅 5 个自动化场景，覆盖模板真实性、五类口径映射、主流程异常/人工匹配/确认与重复确认/渠道回显、失败批次重试与只读历史、基础上传校验与解析边界；**未自动化覆盖**同一结算项冲突、事务原子回滚、真实并发确认/单笔回款竞态、旧 attempt 覆盖、凭证替换删除、写接口 403、审计无 PII 与迁移升级回滚（⚠️未覆盖，后续验收需补）；全量后端 pytest `595 passed, 1 skipped`。`gen-api.sh` 生成 PC/小程序类型成功。
- 2026-12-18 迭代后审查 r8：确认环节增加 `expected_row_ids` 防“预览后新增可确认行被未展示入账”；已入账行再次人工匹配返回 40956；已关闭 failed 批次禁止重试；拒绝含 NUL/不可编码字符的 reason；新增 `branch_invalid` 与公式拦截；仅额外列有内容的行保留为异常；ZIP 解压/宽表资源边界；候选搜索 NFKC 归一；ORM 唯一索引与迁移对齐；详见 `docs/evidence/REPORT-20261218-post-iteration-review-r8.md`。
- 2026-12-18 迭代后审查 r9（修正 r8 回归/补强）：空白支行（`None`/空白串）恢复为 `branch_unresolved` 可人工匹配，仅公式/真非文本/超长记 `branch_invalid`；工作表边界改按实际物理行/单元格计数，不受偏小或缺失 `<dimension>` 影响；确认快照升级为 `expected_rows`（`row_id + finance_order_id` 绑定），同额改配订单或行消失均 40953；前端匹配抽屉仅可提交当前候选、确认 footer 可换行、深链重试/列表响应栅栏/旧凭证错误清理；详见 [REPORT-20261218-post-iteration-review-r9](../evidence/REPORT-20261218-post-iteration-review-r9.md)。
