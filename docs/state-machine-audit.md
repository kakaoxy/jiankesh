# 按揭订单模块 · 隐式状态机审计（阶段 1 审计 + 阶段 3–4 执行记录）

> 范围：PC 端「按揭订单」全链路（报单 → 派单 → 签单确认 → 合同审批 → 业务确认 → 放款登记 → 改派），含列表/看板/详情/复核页。不包含小程序、合作银行模块、角色权限矩阵与财务结算模块。
> 基线：`d3f7bd8`（2026-12-05）。行号以该提交为准。
> 方法：阶段 1 为静态阅读 + grep + 现有测试清单核对（当时未启动前后端、未连数据库、未改业务代码）；阶段 3–4 执行与验证记录见 §11。
> 结论先说：这里没有一张显式状态机，只有 **1 条后端生命周期链 + 4 个前端隐式状态机**（列表查询、页面加载/只读、提交、改派子状态）。风险不是“代码丑”，而是**已放款数据可被改派清空、驳回被展示成通过、前 100 条之外的订单不可达、重复提交必撞 409**。

---

## 0. 一页结论

### 0.1 证据面

- 后端订单阶段只有 5 个写入点：`backend/app/services/orders/commands.py:69/170/241/488`、`backend/app/services/orders/reassignments.py:141`；守卫是 6 处内联 `assert_stage`，没有转换表/枚举（`common.py:74-80` 只有断言函数）。
- `done` / `cancelled` **全仓无写入点**：`backend/app/models/order.py:101-103` 的约束允许，但无 cancel/complete 路由，`cancelled_at/cancel_reason`（`:203-204`）是死字段；前端 `/orders` 看板仍有“已完结/已取消”两个 tab。
- 前端 4 个操作页各自只判 `!order` 或 `!order.orderNo`，不消费 store 的 `hydrated/error`；`useOrderStore()` 是 hook 局部 state（`frontend/src/lib/orders/store.ts:80-100`），9 个消费点各拉一次 `page_size=100` 且**丢弃 `total`**。
- 订单相关 PC 页面 **0 条 e2e / acceptance 覆盖**；`frontend/e2e/*.spec.ts` 全部是银行/用户/权限。

### 0.2 最高风险（先看这 8 条）

| # | 风险 | 直接后果 |
|---|---|---|
| 1 | 改派审批无阶段守卫：通过即 `stage="sign"` 并清空审批/放款/业务确认/财务（`reassignments.py:106-164`）；放款登记也不拒绝 pending 改派（`commands.py:474-484`） | 已放款订单可被“逆向”回待签单，**放款数据不可逆丢失**；审计 before/after 只记 3 个字段（`reassignments.py:124-128`），无法还原 |
| 2 | 列表硬截断 100 条 + `total` 丢弃 + 客户端假分页（`store.ts:87`、`orders-board.tsx:124-126`） | 第 101 条起订单静默消失；4 张统计卡、7 个 tab 角标、银行/跟单人下拉、签单金额全部只反映最新 100 条 |
| 3 | 审批驳回后 `stage` 仍是 `approval`，前端零处消费 `approvalResult`；`STAGE_LABELS.approval` 固定为“贷款合同审批通过”（`presentation.ts:9`） | 驳回单在列表/详情/放款页全部显示“审批通过”，并放出放款入口；提交后被后端 409（`commands.py:476-477`） |
| 4 | 已通过/已放款订单仍渲染可写表单，且“更正登记”按钮只是 `setSubmitted(false)`（`approval-screen.tsx:174`、`disbursement-screen.tsx:160`） | 用户被诱导重复登记；后端对 approved 一律 409（`commands.py:336-337`），成功页刷新后又显示“待登记放款” |
| 5 | 6 处提交无 in-flight 防护：派单、审批、放款、签单弹窗确认、业务确认/驳回/撤销、改派审批 | 双击重复请求；派单在 `stage=sign` 且无编号时两次都成功（`commands.py:136-138`），产生重复事件/审计 |
| 6 | 详情/派单/签单/审批/放款/复核页首帧只判 `!order`，而订单来自异步列表 | 首帧必闪“未找到该订单”；请求失败也显示“未找到”且无重试；第 101 条后的订单任何入口都永久不可达 |
| 7 | 带押过户被前端强制要求监管机构（`dispatch-screen.tsx:160`、`sign-confirm-screen.tsx:87`），后端只允许“纯监管”带机构（`schemas/order.py:444`） | 带押过户 **100% 422**；错误不落到字段，只弹 toast |
| 8 | `done/cancelled` 设计态存在但不可达；财务状态只有 `pending/disbursed` | 生命周期没有终点；前端 2 个 tab、详情/步骤条/归档行按 6 状态写，全部是死分支或错误文案 |

### 0.3 推荐切口（按“高收益低风险”排序，结论见 §4）

1. **P0-1 提交状态机**（`createSubmissionGuard` + 薄 hook）：5-6 个入口，纯前端，不碰契约，先消灭用户可见的重复提交。
2. **P0-2 列表查询状态机**：切口只有 `store.ts:80-100`，补 `status + requestId + total`；消费方只**新增** loading/error 分支。
3. **P0-3 生命周期视图模型**（`lifecycle.ts` + `approvalResult` + `canPerform`）：纯函数、表驱动可测，一次修掉“驳回=通过”“已放款可再登记”的判定根因。
4. **P1-1 后端守卫表**（`OrderAction/STAGE_RULES/TERMINAL_STAGES`）：替换 6 处内联断言，为后续改派/终态修复提供唯一落点。
5. **P0-4 改派安全 + done/cancelled 闭环**：收益最高但**是行为变更**，必须先由产品定口径（§7 Q1/Q2）。

---

## 1. 状态清单

### 1.1 后端持久状态（权威来源）

| 状态名 | 字段 / 取值 | 含义 | 谁写它 |
|---|---|---|---|
| 订单阶段 `stage` | `dispatch` \| `sign` \| `approval` \| `disbursed` \| `done` \| `cancelled`（`models/order.py:101-103`，约束 `:34-37`，契约 `schemas/order.py:21`） | 待派单 / 已派单待签 / 合同审批阶段（含业务确认）/ 已放款 / 已完结 / 已取消 | create `commands.py:69`；dispatch `:170`；sign-confirm `:241`；disbursement `:488`；改派通过 `reassignments.py:141`；**done/cancelled 无写入点** |
| 业务确认 `business_confirm` | `pending` \| `confirmed` \| `rejected`（`models/order.py:104-106`，约束 `:38-41`） | 销售对“实际审批金额/放款条件/成本金额”的复核结论；驳回不取消订单、不阻塞放款，阻塞归档/结算/绩效（`docs/To-do/007-按揭订单模块-设计稿落地.md:69`） | create `:70`；sign `:242`；approval `:353`；business-confirm `:414`；改派 `reassignments.py:154` |
| 审批结果 `approval_result` | `pending` \| `approved` \| `rejected`（`models/order.py:177-179`，约束 `:42-45`） | 合同审批登记结果；`rejected` 仍停在 `approval` 阶段，可再次登记为 `approved`（T3） | approval `commands.py:346`；改派重置 `reassignments.py:142` |
| 财务状态 `finance_orders.status` | `pending` \| `disbursed`（`models/order.py:319-321`，约束 `:311-312`） | 财务侧待放款/已放款；**没有 done/archived** | sign `commands.py:279-286`；disbursement `:495`；改派重置 `reassignments.py:161` |
| 可归档 `finance_orders.archive_ready` | bool，默认 false（`:325-327`） | 业务确认 confirmed 后解锁归档/结算 | sign `:284/:292`；业务确认 `:425/:429/:433`；放款 `:497`；改派 `:163` |
| 佣金锁定 `finance_orders.commission_locked` | bool，默认 true（`:328-330`） | 业务确认 confirmed 解锁绩效佣金 | sign `:285/:293`；业务确认 `:426/:430/:434`；改派 `:164`；**放款不写** |
| 改派申请 `order_reassignment_requests.status` | `pending` \| `approved` \| `rejected`（`models/order.py:292-294`） | 已签单订单改派的审批状态 | 申请 `reassignments.py:67`；审批 `:118` |

### 1.2 影子状态（没有枚举，却在驱动 UI / 业务）

| 字段 | 位置 | 为什么算状态 | 风险 |
|---|---|---|---|
| `order_no` | `models/order.py:100` | 生成于签单（`commands.py:236`），改派回退**不清空** | 出现 `stage=sign` 且已有编号的组合；前端据此判“已签单” |
| `finance_order_no` | `:200` | `FD-{order_no}`，改派不清空 | 同上 |
| `policy_snapshot` | `:156` | 签单写、改派清空；签单重签依赖它匹配返点 | 清空后重签政策不匹配则订单卡死（42233） |
| `approval_*` | `:176-185` | 前端 `api.ts:107-114` 只要“登记过”就造 `approval` 对象 | 无法区分“未登记”与“驳回”，是 R-03 的根因 |
| `disbursement_*` / `disbursed_at` | `:196-199` | 改派通过被清空 | 无审计快照，数据不可还原 |
| `business_confirmed_*` | `:189-193` | 审批登记会无条重置业务确认 | 已确认结论被静默作废 |
| `cancelled_at` / `cancel_reason` | `:203-204` | **全仓无写入点** | 死字段，但契约/README 当它存在 |
| `TAB_STAGE` | `schemas/order.py:427-432` | 只映射 4 个后端 tab，没有 done/cancelled | 与前端 7 个 tab 词汇不一致 |

### 1.3 前端本地状态（每个页面各一套）

| 页面 | `useState` 数 | 状态名 / 形态 | 备注 |
|---|---|---|---|
| `new-order-screen.tsx` | 4 | `form` / `errors` / `submitted` / `submitting` | 提交按钮 `disabled={submitting || lookupFailed}`（`:362-364`），唯一做得稳的页面 |
| `dispatch-screen.tsx` | 12 | 机构/信贷员/政策/监管/时间/错误 + `dispatched` | 政策请求有显式三态；**无 `submitting`**；`dispatched` 是会话标记（`:86`），成功后绕过 stage 守卫（`:130`） |
| `sign-confirm-screen.tsx` | 12 | 日期/时间/地址/监管/成本/错误/弹窗/`submitting` | 有 `submitting`，但只绑页面主按钮；弹窗确认按钮无 disabled（`sign-confirm-aside.tsx:141`） |
| `approval-screen.tsx` | 8 | `passed/date/bank/amount/condition/note/errors/submitted` | **无 `submitting`**；`submitted` 只存在内存，刷新即丢（`:42`） |
| `disbursement-screen.tsx` | 6 | `date/amount/note/checklist/errors/submitted` | **无 `submitting`**；成功后刷新又显示“待登记放款” |
| `order-detail-screen.tsx` | 8 | order/上传/改派弹窗/审批弹窗/错误等 | 改派审批、附件上传、业务确认入口都在这；只判 `canUpdate` 隐藏 2 个链接 |
| `sales-review-screen.tsx` | 4 | 两个弹窗 + 驳回原因/错误 | **无 `submitting`**；只按 `orderNo && approval` 判可复核 |
| `orders-board.tsx` | 8 | `tab/keyword/assignedOnly/bank/owner/confirmOnly/page/` | tab 直接当 `stage` 用；`page` 是客户端切片 |
| `sales-orders-list.tsx` | 2 | tab / 无 | 只有 `hydrated` 一条线，`error` 不消费 |

### 1.4 前端派生状态（真正的隐式状态机）

| 派生 | 计算式 / 位置 | 问题 |
|---|---|---|
| `signed` | `Boolean(orderNo) && stage !== "sign"`（`sign-confirm-screen.tsx:79`） | `cancelled` 也显示签单成功页；`dispatch` 可填单 |
| `approval` 对象 | `api.ts:107-114`：有日期或 `approval_result !== "pending"` 即生成 | 驳回与通过共用；无“未登记”态 |
| `totalApproved` | `presentation.ts:78-82`：`stage ∈ approval/disbursed/done` 且累加 `amount` | 把 rejected 计入“审批通过”；用申请额而非审批额，违反 C3 |
| tab 角标 / 4 张统计卡 | `orders-board.tsx:60-90` | 只基于前 100 条；卡面口径与点击后的列表口径不一致 |
| `detailSteps` | `order-detail-screen.tsx:555-574` | 驳回后仍“已通过”；归档行 `stage==="done"?"已归档":confirmed?"待放款":"未归档"`（`:429`）对已放款显示“待放款” |
| `canReassign` | `Boolean(orderNo) && stage!=="done" && stage!=="cancelled"`（`:135`） | 改派回退到 `sign` 后仍为 true，但后端拒绝 409 |
| 列表过滤 `assignedOnly` | `!(stage==="dispatch"||stage==="cancelled")`（`orders-board.tsx:103`） | 与后端 `follow_up_id IS NOT NULL`（`queries.py:42-43`）同名不同义 |
| `confirmOnly` | `stage∈{approval,disbursed} && businessConfirm!=="confirmed"`（`:94-102`） | 卡面只数 pending，点进去是 pending∪rejected → 卡数 ≠ 行数 |

### 1.5 不可达 / 死状态

- `done` / `cancelled`：无写入点、无端点；前端两个 tab、详情“已归档”、步骤条“完结归档”全是设计态。
- `cancelled_at` / `cancel_reason`：无写入点。
- 后端常量 `STAGE_*`（`common.py:38-43`）、`MSG_PENDING_REASSIGNMENT`（`:49`）、`_stage_conflict`（`commands.py:526-527`）：无引用。
- `submitted`（审批/放款）：本地成功态，刷新即丢，与持久状态脱节。
- `dispatched`（派单）：会话内标记，刷新即丢。
- 前端 `AmountCompare`（`order-ui.tsx:283-322`）、`diffRate`（`presentation.ts:72-76`）：无引用。
- `normalizeTab` 只认 `pending`（`orders/page.tsx:25`）；`?tab=signed|approval|disbursed` 静默变“全部”。

---

## 2. 转换表

### 2.1 后端订单生命周期（权威）

说明：守卫按代码顺序摘要；完整 before/after 字段见各服务函数。所有写路径都 `commit`。

| # | 当前状态 | 事件 / 接口 | 守卫（摘要） | 下一状态 | 副作用 |
|---|---|---|---|---|---|
| T0 | ∅ | `create_order` `POST /orders`（`commands.py:44-124`） | 权限；字段校验；门店/经纪人 active 且同店；意向银行存在 | `dispatch` | 生成 `P-xxx` 预约单号再改 `A-{1000+id}`；`business_confirm=pending`；事件 + 审计 |
| T1 | `dispatch` | `dispatch_order` `PATCH /orders/{id}/dispatch`（`:127-199`） | `stage ∈ {dispatch, sign}`；`order_no IS NULL`；机构/信贷员归属；跟单人；监管字段 Schema | `sign` | 覆盖银行/信贷员/跟单/接待/政策/监管（仅非 None）；事件 `dispatched`；审计 |
| T1b | `sign`（无编号） | 同上 | 同 T1 | `sign`（原地，可重复） | 每次覆盖机构/跟单/`sales_policy`；`receiver_id` 可被写成 None 而 `receiver_name` 保留旧值（`:141-143/162-163`） |
| T2 | `sign` | `sign_confirm_order` `POST .../sign-confirm`（`:202-323`） | 仅 `sign`；签单日期 ≤ 今天；按揭金额 ≤ 合同价；机构/信贷员/跟单人；政策快照必须匹配 | `approval` | 生成/复用 `order_no`（`JK{YYYYMM}{seq:03d}`）；`FD-` 财务单 upsert（pending、archive_ready=false、commission_locked=true）；重置业务确认；事件/审计 |
| T3 | `approval` | `register_approval` `POST .../approval`（`:326-382`） | 仅 `approval`；**只拦 `approved`**；日期 ≤ 今天；approved 时银行/金额/放款条件必填 | `approval`（原地；rejected 可重提，含改 approved） | 写审批字段；**无条件重置业务确认 pending**；事件“审批通过/驳回”；审计；不改 stage |
| T4 | `approval` / `disbursed` | `business_confirm_order` `POST .../business-confirm`（`:385-463`） | 仅销售本人或 `order.case.update`；`stage ∈ {approval, disbursed}`；`approval_result=approved`；confirmed/rejected/pending 各自当前值限制；财务单必须存在 | 原地 | 写结论/原因/确认人/时间；财务标志 confirmed→(true,false)、rejected→(false,true)、撤销→(false,true)；事件/审计 |
| T5 | `approval` | `register_disbursement` `POST .../disbursement`（`:466-523`） | 仅 `approval`；`approval_result=approved`；财务单存在；放款日期 ≤ 今天且 ≥ 审批日期；金额 > 0 | `disbursed` | 写放款字段/`disbursed_at`；财务 `status=disbursed`、`archive_ready = business_confirm==="confirmed"`；**不写 `commission_locked`** |
| T6 | `approval` / `disbursed` | `request_reassignment` `POST .../reassignments`（`reassignments.py:31-92`） | 非 dispatch/sign 且 `order_no` 非空；非 done/cancelled；目标与当前不同；无 pending 申请 | 订单不变；申请 `pending` | 写申请行；事件/审计 |
| T7 | `approval` / `disbursed`（**代码不重新校验**） | `review_reassignment(approve=True)` `POST .../approve`（`:95-188`） | 申请存在且属于该订单；申请仍 `pending`；目标机构/信贷员可解析；**无 order.stage / 终态 / 已放款校验** | `sign` | 申请 approved；覆盖机构/信贷员；清 `policy_snapshot`；**stage=sign**；清审批/放款/业务确认；财务重置 pending；**不重生成 order_no** |
| T8 | `approval` / `disbursed`（同上，不校验） | `review_reassignment(approve=False)` | 同 T7 的申请校验（不含阶段） | 订单不变；申请 `rejected` | 申请 rejected；事件/审计 |
| T9 | 除 cancelled 外任意 | `create_attachment` `POST .../attachments`（`attachments.py:70-150`） | 无锁；cancelled 拒绝（死代码）；扩展名/类型/大小/魔数 | 不变 | 先落盘再写行；事件/审计；异常删文件 |
| T10 | 任意 | `remove_attachment` `DELETE .../attachments/{id}`（`:153-205`） | 无锁；附件属于订单；**无 stage 守卫** | 不变 | 删行；事件/审计；commit 后 unlink |
| T11 | `disbursed` | **无命令** | — | `done`/`cancelled` 不可达 | 无事件/审计；财务状态无终态 |

### 2.2 可达性

```
                 T0                T1/T1b             T2                 T5
(不存在) ─────────────► dispatch ─────────► sign ───────────► approval ─────────► disbursed
                            ▲                 │  ▲                  │  ▲               │
                            │                 │  └──── T7 ──────────┘  │               │
                            │                 │     (改派通过；可来自 approval/disbursed) │
                            │                 └───── T2 再次签单 ──────┘               │
                            │                                                         │
                            └──────────── T11 无写入点（done/cancelled 不可达）◄───────┘
```

- `approval` 内三种 `approval_result` 共用同一 stage；`rejected` 不是独立状态，可再次进入 `approved`。
- `disbursed` 的唯一出口是 T7 改派通过 → `sign`；**没有正向出口**。
- 改派回退态 `stage=sign` + `order_no` 存在：唯一出路是再次 T2；若政策不匹配 42233，订单卡死（既不能派单，也不能再申请改派）。

### 2.3 前端列表查询（隐式状态，`store.ts:80-100`）

| 当前 | 事件 | 下一 | 实际渲染 / 副作用 |
|---|---|---|---|
| `hydrated=false, orders=[]` | mount / `refresh()` | 同上 | 看板表格渲染空行且**不显示加载态**；销售列表显示“正在加载订单…” |
| 加载中 | 请求成功 | `hydrated=true, orders=items` | 正常列表；`total` 被丢弃 |
| 加载中 | 请求失败 | `hydrated=true, error=msg, orders=[]` | 看板/销售列表都显示“没有符合条件的订单”；`error` 无人消费、无重试 |
| 已加载 | `refresh()`（并发） | 先完成的请求也可能后到 | 无 `requestId`/`AbortController`，可乱序覆盖 |
| 已加载 | mutation（业务确认/改派） | 只 `apply` 本实例 | 其它 8 个 store 实例仍 stale；返回列表路径看到旧数据 |
| 任意 | `refreshOrder(key)` | 单条替换 | 仅详情页在命中订单时调用；派单/签单/审批/放款/复核不调用 |

### 2.4 前端提交状态（5 套写法）

| 入口 | pending 状态 | 按钮/弹窗禁用 | 重复提交结果 |
|---|---|---|---|
| 报单 `new-order-screen` | `submitting` | 主按钮 disabled | 基本安全（仅后端 422 兜底） |
| 派单 `dispatch-screen` | **无** | **无** | `stage=sign` 且无编号时两次 PATCH 都 200 → 重复事件/审计 |
| 签单 `sign-confirm-screen` | `submitting` | 页面主按钮有；**弹窗确认按钮无**（`sign-confirm-aside.tsx:141`） | 双击弹窗确认 → 两次 POST，第二次 409 |
| 审批 `approval-screen` | **无** | **无** | 双击 → 第二次可能 409（approved 已拦）或重复写 rejected |
| 放款 `disbursement-screen` | **无** | **无** | 双击 → 第二次 409 |
| 业务确认 `sales-review-screen` | **无** | 弹窗按钮无 | 双击 → 第二次 409“已确认，请勿重复提交” |
| 撤销驳回 / 改派审批 `order-detail-screen` | **无**（`reassigning` 只覆盖改派提交） | 无 | 重复请求；第二次 409 |
| 附件上传 | `uploading` | 有 | 无去重，可重复上传同一文件 |

### 2.5 页面准入 / 只读判定（前端）

| 页面 | 现有判定 | 实际效果 | 应有判定（建议） |
|---|---|---|---|
| 签单确认 | `signed = orderNo && stage!=="sign"`（`:79`） | `cancelled` 显示成功页；`sign` 且有编号可重签 | 按 `stage` + `approvalResult` 穷举 |
| 审批 | `!order || !order.orderNo`（`:67-80`） | approved/disbursed 仍显示可写表单 | `stage==="approval" && approvalResult!=="approved"` |
| 放款 | `!orderNo || !approval`（`:64-77`） | approved/disbursed 仍显示表单；已放款刷新后“待登记” | `stage==="approval" && approvalResult==="approved"` |
| 详情 | `canUpdate` 只隐藏 2 个链接（`:192/:310/:380`） | 上传/改派/改派审批仍可见；驳回后仍显示“登记放款” | 按动作逐项 `canPerform` |
| 销售复核 | `orderNo && approval`（`:44-53`） | 驳回单也进入复核页；成本恒 0；`done` 仍显示 | `approvalResult==="approved"` + 成本权限 |
| 派单 | `!order`（`:118-128`） | 首帧“未找到”；`dispatched` 绕过 stage | `loading/notfound/error` 三态 |

### 2.6 tab / stage 映射（两套词汇）

| 前端 tab（`orders-board.tsx:23-31`） | 前端过滤（直接比 stage） | 后端 tab（`schemas/order.py:427-432`） | 后端 stage |
|---|---|---|---|
| `all` | 全部 | — | — |
| `dispatch`（待派单） | `stage==="dispatch"` | `pending` | `dispatch` |
| `sign`（待签单） | `stage==="sign"` | `signed` | `sign` |
| `approval`（审批中） | `stage==="approval"` | `approval` | `approval` |
| `disbursed`（已放款） | `stage==="disbursed"` | `disbursed` | `disbursed` |
| `done`（已完结） | `stage==="done"`（不可达） | — | — |
| `cancelled`（已取消） | `stage==="cancelled"`（不可达） | — | — |

另外 `orders/page.tsx:25` 只接受 `?tab=pending` 并归一为 `dispatch`；无任何 URL 回写。

---

## 3. 风险点

> 级别：P0 = 数据丢失/业务必失败/用户被误导提交；P1 = 明显 UX/DX 缺陷或有条件错误；P2 = 卫生项/口径隐患。

### 3.1 矛盾与错误展示

| ID | 级别 | 事实（证据） | 后果 |
|---|---|---|---|
| R-01 | P0 | 改派审批无 stage 守卫、放款不拒绝 pending 改派（`reassignments.py:106-164`、`commands.py:474-484`） | 已放款订单被回退并清空放款/审批/财务；无审计快照，不可还原 |
| R-02 | P0 | `done/cancelled` 不可达（无写入点；`commands.py:1-3` 文件头注释却声称完整状态机）；前端 2 tab、详情/步骤条按 6 态写 | 生命周期无终点；死分支与死文案 |
| R-03 | P0 | `approval_result=rejected` 仍 `stage=approval`；`STAGE_LABELS.approval` 固定“审批通过”（`presentation.ts:9`）；前端零处消费 `approvalResult` | 驳回=通过；放款入口可见；提交 409；`totalApproved`/`signedCount` 口径错 |
| R-04 | P0 | 审批/放款页只判 `orderNo`（`approval-screen.tsx:67-80`、`disbursement-screen.tsx:64-77`）；“更正登记”只 `setSubmitted(false)` | 已通过/已放款仍可写；重复登记 409；刷新后状态回退 |
| R-05 | P0 | 6 处提交无 in-flight（§2.4）；派单服务允许 `sign` 重派；审批 rejected 可无限重提 | 重复事件/审计；用户看到交错的成功与 409 toast |
| R-06 | P0 | 列表 `page_size=100` 后丢弃 `total`，客户端 `slice`（`store.ts:87`、`orders-board.tsx:124-126`） | 第 101 条起不可见；统计卡/角标/下拉/金额全部失真 |
| R-07 | P1 | `hydrated/error` 被吞：看板只解构 `{orders, refresh}`；销售列表忽略 `error`；各操作页首帧 `!order` | 加载/失败都显示“空”或“未找到”，无重试；首帧闪烁 |
| R-08 | P1 | 派单/签单 `needsAgency` 含带押过户，后端仅“纯监管”允许带机构（`schemas/order.py:444`） | 带押过户 100% 422；错误只 toast，不落字段 |
| R-09 | P1 | `business_confirm` 在 `disbursed` 阶段仍可改（`commands.py:396`）；放款不写 `commission_locked` | 已放款订单归档/佣金可反复翻转；不变式只靠历史恰好成立 |
| R-10 | P1 | `stage+business_confirm+approval_result` 组合无枚举；归档行、detailSteps、`signed` 各自推导 | 同一订单不同页面文案互相矛盾（如已放款仍“待放款”） |
| R-11 | P1 | 无 `requestId/AbortController/timeout`；`useOrderStore` 每实例独立；mutation 只 apply 本实例；9 个消费点各拉 100 条 | 并发乱序覆盖；跨页 stale；重复请求 |
| R-12 | P1 | 只读 `?tab=` 不回写；`normalizeTab` 只认 `pending` | 刷新/详情返回丢筛选与页码；`?tab=signed` 静默变全部 |
| R-13 | P1 | 前端筛选与 API 同名不同义：`assignedOnly`、银行/跟单人按名称、keyword 8 vs 4 字段、`confirmOnly` 与卡面口径 | 筛选结果与预期/统计不一致（C3 口径风险） |
| R-14 | P1 | 第 4 卡无“近 30 天”且用申请额 `amount`（`presentation.ts:78-82`），与 `docs/To-do/007:79` 冲突 | KPI 与需求不符 |
| R-15 | P1 | `serialize_order(sales_view=True)` 把 `cost_amount/cost_note` 置 None（`common.py:234-242`），复核页 `costAmount??0`（`sales-review-screen.tsx:63`） | 销售复核成本恒 0，而驳回原因含“成本金额有误” |
| R-16 | P1 | 改派回退不清 `order_no/finance_order_no`；`canReassign` 仍 true；政策不匹配 42233 | 改派后按钮可见但 409；极端情况订单卡死 |
| R-17 | P2 | 放款金额不比对审批金额；审批日期可早于签单；审批银行不校验存在性；`loan_amount` 可为 0；万↔元 `Math.round` 丢分；成本单位元与贷款金额万不同源；首付比例 0 出 Infinity% | 脏数据/展示误差/审核漏洞 |
| R-18 | P2 | 返点四套实现：签单正则、审批硬编码 0.001、销售 0.001、详情 `approved*10`（`sign-confirm-screen.tsx:83-85`、`approval-screen.tsx:86`、`sales-review-screen.tsx:63`、`order-detail-screen.tsx:451`） | 同一订单多处金额不一致（违反 C3） |
| R-19 | P2 | 死代码/写死文案：详情“政策快照 2026-12 · V3”“已生成 · 待回款”（`:448-449`）；`STAGE_*`、`MSG_PENDING_REASSIGNMENT`、`_stage_conflict`、`AmountCompare`、`diffRate` | 误导、增加认知成本 |
| R-20 | P2 | 附件上传不锁订单、删除无 stage 守卫、审计 `attachment_id` 在 flush 前取恒 None（`attachments.py:142`）、文件 IO 在事务外 | 审计缺失；并发删除可 `StaleDataError`→500 |
| R-21 | P2 | 改派 pending 查重仅应用层（无部分唯一索引）；create 双提交产生两张预约单；附件无去重 | 并发下重复数据 |
| R-22 | P2 | 报单不消费 `ApiError.fieldErrors`；证件号/电话弱校验；金额 `"0"` 是 truthy；`toYuan(NaN)="NaN"`；派单切换门店覆盖手填电话；报单页挂载即发无用 GET | 表单体验差/错误定位难 |
| R-23 | P2 | PC 订单四流程 0 e2e/acceptance；小程序「我的订单」纯静态占位 | 重构无回归网；移动端需求未落地 |

### 3.2 竞态 / 重复提交专项

| 场景 | 现状 | 证据 |
|---|---|---|
| 列表并发刷新 | 后发请求先返回会被先发覆盖 | `store.ts:85-97` 无序号 |
| 详情先 `getOrder` 再 `refreshOrder` | 首帧“未找到”，命中后回填；回填覆盖用户输入（eslint-disable） | `order-detail-screen.tsx`、`sign-confirm-screen.tsx:49-64`、`approval-screen.tsx:45-53` |
| 业务确认后返回列表 | 只有发起 mutation 的 store 实例 `apply`，其它实例 stale | `store.ts:186-200` 附近 |
| 派单双击 | 两次 200（重派）+ 重复事件/审计 | `commands.py:136-138` |
| 审批双击（rejected） | 可无限重提 | `commands.py:336-337` 只拦 approved |
| 放款双击 | 第二次 409 | `commands.py:475` |
| 改派并发申请 | 应用层先查后插，无 DB 唯一约束 | `reassignments.py:47-54` |

### 3.3 UI 闪烁 / 空态一致性

| 页面 | 首帧 | 请求失败 | 成功但空 |
|---|---|---|---|
| `/orders` 看板 | 表格空行（无加载态） | “没有符合条件的订单” | 同左，无区分 |
| `/sales/orders` | “正在加载订单…” | “没有符合条件的订单”（`error` 未消费） | 正常空态 |
| 详情/签单/审批/放款/复核/派单 | “未找到该订单/预约单” | 同左，无重试 | 同左 |

---

## 4. 候选重构项与优先级

> 排序原则：高收益低风险优先；标「行为变更」的项必须先经产品确认（§7），其余默认“成功路径输出不变”。

### 4.1 候选清单

| ID | 名称 | 类型 | 切口 | 收益 | 风险 | 优先级 |
|---|---|---|---|---|---|---|
| C-1 | **提交状态机**：`createSubmissionGuard()` 纯函数 + `useAsyncAction` 薄 hook | 行为保持（新增禁用） | 新增 `frontend/src/lib/async-action.ts`、`frontend/src/components/custom/use-async-action.ts`；接入派单/审批/放款/签单弹窗/复核/改派审批 | 消除重复提交 409、统一 pending 文案；DX 统一 | 低（无契约） | **P0** |
| C-2 | **列表查询状态机**：`status: idle/loading/success/empty/error` + `requestId` + 保存 `total` | 行为可见变化（修 R-07） | `frontend/src/lib/orders/store.ts:80-100`；消费 `orders-board.tsx:44`、`sales-orders-list.tsx:165-173` | 不再把加载/失败画成空态；防乱序；`total` 可用 | 低 | **P0** |
| C-3 | **生命周期视图模型**：`OrderPhase` + `deriveOrderPhase` + `canPerform` + `Order.approvalResult` | 行为保持为主，4 个已知 bug 组合行为变更 | 新增 `frontend/src/lib/orders/lifecycle.ts`；改 `types.ts`/`api.ts`；替换详情步骤/徽标、审批/放款准入门、签单 `signed`、复核准入 | 一次修掉 R-03/R-04/R-10 的判定根因；AX 可读 | 中低（需先写特征测试锁定现状） | **P0** |
| C-4 | **单条取单 + 页面三态**：操作页 mount 调 `refreshOrder(key)`，区分 loading/notfound/error | 行为可见变化（修 R-07） | 详情/签单/审批/放款/复核/派单；复用 `store.refreshOrder`（`store.ts:102-106`） | 消除首帧误报；订单不再依赖前 100 条 | 中低 | P0/P1 |
| C-5 | **tab/stage/文案单一映射源**：`ORDER_TABS` 表（含 label/hint/stage/backendTab） | 行为保持 | `presentation.ts` 导出；`orders-board.tsx` 表驱动；`normalizeTab` 查表 | 消除两套词汇；为 URL/后端筛选铺路 | 低 | P1 |
| C-6 | **后端守卫表**：`OrderAction` + `STAGE_RULES` + `TERMINAL_STAGES` + `assert_action` | 行为保持（替代表达式） | `backend/app/services/orders/common.py`；替换 `commands.py:136/211/335/396/475`、`reassignments.py:40-43`、`attachments.py:80-81` | 唯一守卫入口；终态统一拦截；AX 可读 | 低 | P0/P1 |
| C-7 | **改派安全**：审批前校验 stage/终态/已放款；放款前拒绝 pending 改派；审计补 stage/放款快照 | **行为变更** | `reassignments.py:106-164`、`commands.py:474-484`、审计 payload | 阻止已放款数据被清空 | 中（需产品定“放款后能否改派”） | **P0（先决策）** |
| C-8 | **done/cancelled 闭环或删减**：补 cancel/complete 端点，或从契约/前端 tab 移除 | **契约变更** | 后端路由/schema/迁移；前端 tab/类型（需 `gen-api.sh`） | 生命周期有终点；删除死分支 | 中高（需产品定） | **P0（先决策）** |
| C-9 | **财务标志单点化**：`sync_finance_*` + 不变式测试 | 行为保持 | `commands.py:284-293/425-434/495-497`、`reassignments.py:161-164` | 防止 archive/commission 漂移 | 低 | P1 |
| C-10 | **监管机构契约修复**：前端只保留纯监管，或后端放宽带押过户 | 行为变更（修 bug） | `dispatch-screen.tsx:160`、`sign-confirm-screen.tsx:87`、`schemas/order.py:435-445` | 带押过户不再 100% 失败 | 低（需产品定口径） | P0（bug 修复） |
| C-11 | **列表统计/服务端分页**：`GET /orders/stats` 或 list 带 counts；`page/page_size` 走服务端 | 契约变更 | 后端 Pydantic + 生成类型；前端卡/角标/分页 | 真正修 R-06/R-14 | 中 | P1（需确认数据量） |
| C-12 | **URL 状态**：tab/keyword/page 回写 | 行为保持 | `orders-board.tsx` + `useSearchParams` | 刷新/返回不丢筛选 | 中低 | P1 |
| C-13 | **共享订单缓存**：外部 store/`useSyncExternalStore` | 结构性 | 9 个消费点 | 修 R-11 根因 | 中 | P2（单独需求） |
| C-14 | **金额/返点口径统一**：`parsePolicyRate/estimateRebate` | **行为变更（数字变化）** | `presentation.ts` + 4 个页面 | 修 C3 违规 | 中（需产品确认口径） | P1（需确认） |
| C-15 | **清理死代码/写死文案/死字段** | 行为保持 | 见 R-19；`done/cancelled` 相关视 C-8 | DX | 极低 | P2 |
| C-16 | **表单校验/字段错误映射**：`validateNewOrder` 纯函数 + fieldErrors 映射 | 行为增强 | `new-order-screen.tsx`、`dispatch-screen.tsx`、`api-client.ts` | UX/DX | 低 | P1/P2 |

### 4.2 三个推荐切口的做法（阶段 2 细化）

#### C-1 提交状态机（最小、可先做）

- 纯函数先行：`idle → submitting → success|error`，`submitting` 期间 `tryStart()` 返回 false；`finally` 必释放。
- 接入顺序：放款 → 审批 → 派单 → 签单弹窗（把 `submitting` 传入 footer）→ 复核 → 改派审批。
- 行为：payload/文案/成功 toast 不变；仅新增 `disabled` 与“提交中…”；弹窗在 pending 时禁止关闭。
- 测试：`frontend/src/lib/async-action.test.ts`（node:test，`pnpm test` 可跑）；e2e 用延迟路由断言只发 1 个请求。
- 回滚：单文件回退，无数据影响。

#### C-2 列表查询状态机（切口最集中）

- `store.ts` 对外保留 `{orders, refresh, refreshOrder, apply, getOrder}`，新增 `status/error/total`；`hydrated` 可保留为派生（`status !== "idle" && status !== "loading"`）以缩小改动。
- `requestIdRef` 防乱序；可选 `AbortController`（需 `api-client.ts` 增加 `signal`，不改变行为）。
- 消费方只改两处：看板补 loading/error/重试；销售列表把 `hydrated` 换成 `status`。
- 测试：`store` 的状态推导抽成纯函数（如 `deriveListStatus`）单测 + Playwright 500/延迟用例（照抄 `frontend/e2e/states.spec.ts` 的 500 模板）。
- 注意：这是**有意的可见变化**（空态→加载/错误态），验收需写明。

#### C-3 生命周期视图模型（正确性收益最大）

- 新增 `frontend/src/lib/orders/lifecycle.ts`：`deriveOrderPhase(order)` 与 `canPerform(order, action)`，逐条对齐后端 `commands.py` 的守卫；`Order` 增加 `approvalResult`（保留 `approval` 对象）。
- 先写特征测试：`stage × approvalResult × businessConfirm × orderNo` 矩阵快照，锁定“现状即特征”；对已确认 bug 组合（rejected+approval、disbursed+审批页、disbursed+放款页、cancelled+签单页）写 `// BUG R-xx` 后改断言。
- 替换 5 个消费点：`detailSteps`、详情徽标、审批页准入、放款页准入/徽标、签单 `signed`、复核准入。
- **不做**：不重写 JSX、不改路由、不改 API、不引入状态库。
- 风险：行为变化集中在“禁用/只读/文案”，需要产品确认哪些组合允许操作（§7 Q3/Q8/Q10）。

### 4.3 明确不建议（本阶段）

- ❌ 全量 `from + action → to + effects` 转换表/状态机库：effects 差异极大（取编号行锁、政策匹配、财务 upsert、清字段），会把业务逻辑藏进数据结构，违背「简单 > 复杂」。
- ❌ 引入 XState/Redux/Zustand 等新依赖：现有 `useState` 足够，用户未批准新依赖。
- ❌ 重写报单表单为 reducer：17 字段但只有 4 个写入点、2 条联动，且无组件测试兜底；先抽 `validateNewOrder` 纯函数即可。
- ❌ 把 6 种 stage 全部拆成独立页面/路由：超范围，先做视图模型。

---

## 5. UX / DX / AX 收益预测

| 维度 | 现状 | 改造后 | 对应项 |
|---|---|---|---|
| UX 防重复提交 | 6 处可双击，成功/409 toast 交错 | 统一 pending/disabled，弹窗不可关 | C-1 |
| UX 加载/错误/空态 | 加载=空、失败=空、“未找到”首帧闪烁 | 显式 loading/error/retry | C-2/C-4 |
| UX 驳回/已放款误导 | 驳回显示“审批通过”并给放款入口 | 按 `approvalResult` 显示禁用原因 | C-3 |
| UX 统计一致性 | 卡/角标/列表口径互不一致 | 单一口径（先本地，后服务端） | C-2/C-11 |
| DX 状态集中 | 8 个页面共 60+ 个 `useState`，判定散落 | 1 个纯函数模块 + 1 个 hook | C-1/C-3 |
| DX 可测试 | 订单页 0 单测/e2e | 表驱动单测 + 关键 e2e | 全部 |
| AX 可读 | 靠 `approval &&`、`orderNo &&` truthiness 猜 | 显式 phase/action 枚举 + 集中转换表 + 注释 | C-3/C-6 |
| AX 可安全修改 | 改一个布尔可能影响 6 处 | 守卫表 + 矩阵测试防止回归 | C-6 |

---

## 6. 测试现状与缺口

### 6.1 现有覆盖

| 层 | 现状 |
|---|---|
| 后端 | `backend/tests/test_orders.py` 8 个用例：全流程、销售裁剪、附件、改派重置、编号、非法转换、业务确认、放款日期。覆盖 T0–T5 主链与部分非法跳转。 |
| 前端单测 | `pnpm test` 只跑 `frontend/src/lib/*.test.ts`：`audit.test.ts`、`return-to.test.ts`。**订单 0 条**。 |
| 前端 e2e | `frontend/e2e/` 5 个 spec / 24 test，全部银行/用户/权限；grep `/orders|/sales/new|/dispatch` 零命中。 |
| acceptance | 仅银行政策档位；订单 0。 |
| 小程序 | `pages/orders/index.ts` 纯静态占位（3 卡恒 0、无 `wx.request`）。 |

### 6.2 必须补的特征测试（按切口）

| 切口 | 最小测试集 |
|---|---|
| C-1 提交 | `async-action.test.ts`：idle→submitting→success/error、pending 期间 tryStart=false、异常释放、重复 finish 幂等；1 条 Playwright 延迟提交断言只发 1 请求 |
| C-2 列表 | 纯函数状态推导：成功/空/500/乱序（旧请求后到）→ status；Playwright：500 显示错误而非空态、加载中不显示空态 |
| C-3 生命周期 | `lifecycle.test.ts` 表驱动 6×3×4×2 矩阵；`canPerform` 与后端守卫一致；4 个 bug 组合单独断言；后端 9 动作×6 阶段参数化 |
| C-4 单条取单 | Playwright：合法链接首屏不出现“未找到”；不存在 key 显示 notfound；网络失败显示 error+重试 |
| C-6 守卫表 | 参数化矩阵 + 现有错误码/文案回归；终态复活 409 |
| C-7 改派 | T6→T5→T7 顺序 → T7 409；disbursed 后改派（按产品口径） |
| C-8 终态 | cancel/complete 后所有写接口 409；`archive_ready` 前置守卫 |

### 6.3 约束

- 不删/不改现有测试断言；行为变更需先改需求文档再改断言（AGENTS.md「禁改测试」）。
- 无组件测试框架；**不新增依赖**，优先纯函数 + Playwright。
- 后端测试需本地 PostgreSQL（`pytest`），本次审计未运行。

---

## 7. 待确认问题（阶段 2 前需要你/产品定）

| # | 问题 | 选项 | 影响 |
|---|---|---|---|
| Q1 | 放款后还能改派吗？ | A 禁止（已放款/终态不可改派）｜B 允许但不清空放款/审批数据 | C-7 的方向；现状是“允许且清空” |
| Q2 | `done/cancelled` 本期做吗？ | A 补 cancel/complete 接口｜B 从契约与前端 tab 移除｜C 只保留常量不动 | C-8；A 需迁移与权限口径 |
| Q3 | 审批驳回后允许重新登记为通过吗？ | A 允许（现状）｜B 只读，需先撤销驳回（无接口） | C-3 的 `canPerform`；影响放款准入 |
| Q4 | 放款后还允许补/改业务确认吗？ | A 允许（现状，文档说不阻塞放款）｜B 仅 approval 阶段 | C-3/C-9；影响 R-09 |
| Q5 | 线上订单量是否已 >100？ | 是/否/未知 | C-2/C-11 紧迫性；若否可暂缓分页 |
| Q6 | 第 4 张统计卡口径？ | A 近 30 天签单额｜B 累计审批额｜C 申请额（现状） | C-2/C-11/C-14 |
| Q7 | 带押过户是否需要监管机构？ | A 不需要（改前端）｜B 需要（放宽后端） | C-10；现状 100% 失败 |
| Q8 | 销售复核是否应看到成本？ | A 应看到（修 `sales_view` 裁剪）｜B 有意隐藏（改文案/驳回原因） | C-3/R-15；C2 敏感字段口径 |
| Q9 | 操作页允许改为服务端按 key 取单吗？ | 是/否 | C-4；后端 `GET /orders/{key}` 已支持 |
| Q10 | 接受“加载/错误/只读”的可见行为变化吗？ | 接受/仅修 bug 组合 | C-2/C-3/C-4 的验收标准 |
| Q11 | 前端 tab 是否要与后端 4 个 tab 完全对齐？ | 对齐/保留 7 个（含终态） | C-5/C-8 |
| Q12 | 返点/“已签单金额”以申请额还是审批额为准？ | 审批额/申请额 | C-14；C3 口径 |
| Q13 | 审批银行是否必须关联现有机构？ | 是/否（现状只存名称） | C-3 校验/后端 |
| Q14 | “更正登记”保留吗？ | A 删除按钮｜B 后端支持覆盖（需审计） | C-3/C-6 |
| Q15 | 附件删除是否受阶段限制？ | 仅签单前/任意 | C-6 守卫表 |
| Q16 | 改派申请 pending 时允许放款登记吗？ | 禁止/允许 | C-7 |

---

## 8. 建议的本期范围（等你选）

**方案 A（推荐，纯前端、无契约变更、可分 3 个小 PR）**
`C-1 提交状态机` → `C-2 列表查询状态机` → `C-3 生命周期视图模型（含特征测试）`。
不碰后端、不改 API/路由；C-3 的 4 个 bug 组合若你只接受“纯行为保持”，则先只做 `deriveOrderPhase` 不接 UI，等 Q3/Q8/Q10 答复。

**方案 B（先修用户可见 P0 bug，行为会变）**
`C-10 监管机构修复` + `C-1` + `C-3` 的驳回/已放款只读 + `C-4 单条取单`。
适合“先把错误展示和 100% 失败修掉”，但需要产品先答 Q7/Q8/Q10。

**方案 C（后端底座，低风险但收益滞后）**
`C-6 守卫表` + `C-9 财务标志单点` + `C-7（需 Q1）`。
不直接改善当前 UX，但为改派/终态修复提供唯一落点。

**不建议一次全做**：C-11/C-13 涉及契约/结构性改造，应单独需求。

---

## 9. 审计边界与未覆盖项

- 全部为静态分析：未运行 `pytest`/`pnpm test`/e2e，未连数据库，未启动 dev server；行号在 `d3f7bd8` 下核对。
- 未审查：小程序（占位）、角色权限矩阵细节、银行政策档位算法、财务结算/绩效模块、生产数据量。
- 未验证：`for_update` 的真实锁边界（代码先 `db.get` 后 `refresh(with_for_update=True)`，`common.py:54-58`）；并发双提交的实际 DB 行为。
- 未验证的推断：线上是否已有 >100 订单、成本字段对销售是否应可见、done/cancelled 是否本期需求（均列入 §7）。
- 过程材料：四份细分报告在 `tmp/sm-audit/`（`tmp/` 已 gitignore，仅本阶段参考，不入库；本文件为合并后的唯一交付物）。

---

## 10. 阶段 1 结论

- 当前实现**不是“缺一个状态机库”**，而是缺三样东西：**显式状态名**（phase/action）、**集中守卫**（前后端各一张小表）、**可观测的加载/提交状态**。
- 最值得先做的不是全仓库重构，而是三个窄切口：**提交、列表查询、生命周期视图模型**；它们都能用纯函数 + 现有测试栈覆盖，且可逐个回滚。
- 需要产品先拍板的只有 4 件事：放款后能否改派（Q1）、终态是否本期做（Q2）、驳回/放款后的可写边界（Q3/Q4）、成本是否对销售可见（Q8）。其余可在实现中按“行为保持”处理。

**下一步**：请从 §8 选一个方案（或指定单个 C 编号）；确认后我进入阶段 2，输出小步计划（文件、测试、不做什么、风险、回滚、待决策），再等你回复“执行”。

---

## 11. 阶段 3–4 执行结果（2026-12-05）

### 11.1 产品决策（用户 m00429，已落地）

| 问题 | 决策 | 落地位置 |
|---|---|---|
| Q1 放款后能否改派 | **不允许** | `backend/app/services/orders/reassignments.py` 请求守卫；`lifecycle.py` `REQUEST_REASSIGN={approval}`；前端 `canPerform` 同步 |
| Q2 `done/cancelled` 是否本期做 | **做** | 新增 `POST /orders/{id}/cancel`（dispatch/sign，必填 2–200 字原因）与 `POST /orders/{id}/complete`（disbursed + confirmed）；模型 `completed_at`、迁移 `20261205_0011` |
| Q3 驳回后能否重新登记为通过 | **可以** | `register_approval` 仅拒绝 `approval_result=approved`；前端审批页按 `approvalResult` 派生只读/可重登 |
| Q4 放款后能否补业务确认 | **可以** | `BUSINESS_CONFIRM={approval,disbursed}`；前端 `canPerform` 同步 |
| Q8 销售复核能否看到成本 | **可以** | `serialize_order(sales_view)` 不再裁剪 `cost_amount/cost_note`；复核页显示成本并纳入驳回原因 |

### 11.2 已交付

- **后端**：`services/orders/lifecycle.py`（`OrderAction`/`STAGE_RULES`/`TERMINAL_STAGES`/`assert_action`）；取消/完结命令与路由；派单仅 dispatch；改派仅 approval 且放款后拒绝、pending 阻塞放款；附件上传/删除守卫 + 审计时机修正；审批重复通过 409；日期顺序、审批额与放款额、银行等校验；`OrderStatsResponse` 统计接口；`completed_at` 与待审批改派唯一索引迁移。
- **前端**：`lib/orders/lifecycle.ts`（10 个显式 phase + 动作准入）、`submission.ts` + `use-submission.ts`（防重入提交）、`use-order-detail.ts`（loading/ready/not_found/error + 请求序号）、`list-query.ts` + `use-order-list.ts`（URL 为唯一查询源、服务端分页、请求序号、stats）、`api.ts`（取消/完结/统计/政策快照/完成时间映射）、`types.ts`；看板与销售列表改为服务端分页/统计，表格用 phase 文案与动作；7 个操作页接入单条取单、只读/错误/字段错误与提交防重；详情页新增取消/完结入口，修复取消单步骤与财务/返点/附件口径；删除旧 `useOrderStore`。
- **文档**：本审计；`docs/Base/项目基础信息.md` §11 索引新增一行。

### 11.3 验证证据（命令与结果）

- 后端：`cd backend && .venv/bin/pytest tests/ -q` → **224 passed**；`ruff check .` → All checks passed；`ruff format --check .` → 133 files already formatted。
- 迁移：`alembic upgrade head` 在开发库与临时库均通过（`20261205_0010 → 20261205_0011`）；开发库 19 笔既有订单无重复 pending，唯一索引创建成功。
- 前端：`pnpm typecheck` 通过；`pnpm lint` **0 error / 5 warning**（均为既有 `react-hooks/incompatible-library`）；`pnpm test` **29 passed**（lifecycle/list-query/audit/return-to）；`pnpm build` 成功（Next 16.5.0，订单路由 Partial Prerender）。
- 浏览器冒烟（Chrome 1440×900，独立假数据订单，后端 8000/前端 3000）：看板统计 `待派单 7 / 待签单 5 / 待业务确认 5 / 签单金额 2350 万` 与 tab 角标一致；搜索防抖写 URL；完结订单后终态与按钮消失；取消单显示“订单已取消/未生成/未派单·已取消”，上传与返点隐藏；派单页首帧无“未找到”；已通过审批页只读且不能重复登记；详情无“更正登记”；浏览器 console 0 error。截图：`tmp/e2e-shots/`（未跟踪，供验收查看）。
- 数据清理：验收用 4 笔假订单（20–23）及其事件/财务/审计已从开发库删除；临时库 `jiankesh_e2e` 已 DROP；隔离后端已停止；临时脚本已删除。

### 11.4 风险、未覆盖与回滚

- 未覆盖：并发双击的负载级验证（仅代码守卫 + 单测）；`next dev` 的重复请求（StrictMode）未在生产模式复测；小程序订单页仍为占位；无新增 Playwright spec（浏览器证据为一次性脚本，未入库）。
- 已知残留：`react-hooks/incompatible-library` 5 条 warning；`presentation.ts` 的 `diffRate` 等旧展示函数仍在但无引用；开发库已应用迁移，其它环境需按发布流程执行。
- 回滚：代码尚未提交，可按模块 `git checkout -- <paths>` / 删除新增文件回退；数据库回滚用 `alembic downgrade 20261205_0010`，但若已有 `done/cancelled` 数据，降级会因状态值/列依赖失败，需先迁移数据（生产回滚前必须评估）。
- 行为变更（已获用户批准）：派单只允许 dispatch、改派只允许 approval、放款前拒绝 pending 改派、取消/完结新增终态、销售可见成本、驳回可重登、放款后可补确认。

### 11.5 阶段结论

审计中的 4 个根因（隐式 phase、无集中守卫、无提交态、列表查询态分散）已收敛为前后端各一张显式规则表 + 3 个可测状态 hook；审计列出的 P0/P1 项已修复或由新增接口闭环。剩余为既有视觉 warning 与跨端/并发压测，非本次范围。
