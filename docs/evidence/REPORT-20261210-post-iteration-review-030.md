# 迭代后全维度代码审查报告（2026-12-10，过往 3 小时提交）

- 审查范围：`main` 上近 3 小时提交 `a6f56bb feat(order): 商贷必填、报单人详情访问与金额展示口径`、`c622ddc fix(order): 报单贷款方式改为必填`、`6bb6158 fix(order): 报单贷款方式默认商贷`；基线 `76f1d15`。审查前工作树干净。
- 审查依据：`docs/To-do/030-*.md`（契约）、`docs/Base/字段清单-报单/配单/签单确认/案件进度.md`（校验单一来源）、`docs/Base/业务规范.md`、`AGENTS.md`、`DESIGN.md`。
- 方法：七大维度静态审查（`git diff 76f1d15..HEAD`，56 个文件 / +1517 −175，其中 3 个后端源文件、30 个前端源文件）；对高风险链路（报单贷款拆分写入 → 校验 → 落库、订单详情读取权限 → 页面 gate → 写操作收敛、金额展示 helper → 各页面消费）追踪执行链；**每个问题先复现再修**（pytest TestClient + 本地 :8000 真实 HTTP + Playwright 真实浏览器 + psql 核对）。
- 环境：前端 `127.0.0.1:3000`、后端 `127.0.0.1:8000`、PostgreSQL 5433（演示假数据，未使用真实客户信息）。

## 1. 结论

- 发现 **2 项高危（R1 纯公积金「金额选填」被后端误拒；R2 只读角色把「待确认」显示成「已确认」）、1 项中低危（R3 存量未选方式订单派单补选失去回归覆盖）**，全部已修复并复验；另有 4 项观察项（含 1 项口径冲突）登记未改，见 §7。
- 七维度结论：类型规范 ✅（`tsc --noEmit` 0 error、无新增 `any`、无生成类型漂移）；依赖与信息防护 ✅（无新依赖、无硬编码凭据，测试账号口令沿用占位符）；输入校验与权限 ✅（详情访问 page gate 放开到 `order.appointment.view`，后端 `ensure_order_visible` 仍按 `sales_id` 拦截他人订单并做销售裁剪，已实测 200/403）；数据库与性能 ✅（无迁移、无新增 N+1；看板仅改 SUM 表达式）；异常与日志 ✅（新增 422 均走 `AppError` + `fieldErrors`，审计/事件未变）；契约一致性 ✅（无 OpenAPI 结构变化、无迁移）；前后端校验一致性 ⚠️→✅（矩阵见 §4，R1 即该项漂移）。
- 修复后基线：后端 `341 passed, 1 skipped`、`ruff check/format` 通过；前端 `tsc --noEmit` 0 error、`eslint` 0 error / 6 个既有 warning、`pnpm test` 69 passed；E2E order 相关 `13 passed / 3 skipped / 1 failed`（失败为 027/030 已记录的既有数据性问题，与本次修复无关）。
- **过往 3 小时的 3 个提交中，R1/R2 为高危缺陷，R3 为回归覆盖缺失；其余维度未发现其它高危缺陷。**

## 2. 问题清单（按级别）

| 编号 | 级别 | 维度 | 位置 | 触发场景 | 影响 | 修复 |
|---|---|---|---|---|---|---|
| R1 | 高 | 校验一致性（跨端漂移） | `backend/app/services/orders/commands.py:63`（`resolve_loan_split` 纯贷分支）、`frontend/src/components/custom/orders/new-order-screen.tsx:337`（报单 payload） | 报单选「公积金」且不填金额（该字段为选填）→ 前端提交 `fund_loan_amount="0.00"`、`loan_amount=null` → 后端仅当商贷/公积金两项都 `None` 才按选填返回，显式 0 继续走「`total<=0` → 42234 贷款金额必须大于 0」 | 合法输入被拒：纯公积金报单不填金额无法提交（字段清单-报单「纯公积金选填」、业务规范 23「整体金额仍可暂不填」、030 D1 全部要求允许）。演示库与企业实际都常见「先报单、签单时再补公积金金额」 | 前端金额选填时用 `optionalYuan` 提交 `null`；后端纯贷分支把显式 `0` 归一为未填（负数/组合贷必填口径不变，组合贷与错填另一项仍 42234） |
| R2 | 高 | 异常/状态一致性（用户可感知错误状态） | `frontend/src/components/custom/orders/sales-review-screen.tsx:520`（操作区三态） | 财务账号 `zhouya`（`finance`：有 `order.appointment.view`/`order.case.view`，无 `order.appointment.update`）打开待业务确认订单 `JK2026121012` | 页头显示「待业务确认 / 待确认」，底部操作区却渲染绿色「已确认 · 待放款」：业务确认页是三态三元表达式，只判 `pending 有权限` 与 `rejected`，其余一律落到「已确认」分支；财务据此会误判归档/结算/绩效已解锁，且与 AC-06「只读」语义冲突 | 补 `status === "confirmed"` 判定；`pending` 且无确认权限显示只读「待确认 · 无确认权限」。顺带把 `/orders` 名册「去确认」入口按 `order.appointment.update` 收敛为「详情」（避免无权限角色拿到不可操作入口） |
| R3 | 中低 | 测试/回归覆盖 | `backend/tests/test_orders.py`（原 `test_dispatch_sets_loan_method_when_report_missing`） | 报单改为必选贷款方式后，该用例无法再通过 API 造出「未选方式」订单，随需求变更被删除 | 业务规范 14 与 030 §4.1 明确「派单仍可修正已有订单的贷款方式与金额」，存量未选方式订单（演示库 `JK202612999`/`JK202611004` 等仍在）失去自动化覆盖 | 新增 `test_dispatch_fills_legacy_order_without_loan_method`：直接用 db 模拟存量订单（`loan_method/金额` 置空）后派单补选，断言落库值与审计快照 |

## 3. 观察项（未改，登记）

| 编号 | 级别 | 位置 | 说明 | 处理 |
|---|---|---|---|---|
| O1 | 中低（口径冲突） | `order-detail-screen.tsx:305` vs `routes/orders.py:259` | 详情页「取消订单」按 `order.case.update` 收敛，后端 `POST /orders/{id}/cancel` 要求 `order.appointment.update`。内置角色都同时具备（运营）或都不具备（财务），现有账号不会 403；自定义角色只有 `case.update` 时按钮出现即 403，反之报单人看不到取消 | 与 AC-06「报单人只读」和后端权限契约同时冲突，改任一边都要产品决策，登记 030 §8.6 待确认 |
| O2 | 低 | `new-order-screen.tsx` / `sign-confirm-screen.tsx`（`onChange={update("loanMethod", …)}`） | 切换贷款方式时组合贷已填金额不会带入纯贷输入框（派单页有 `pureLoanAmounts` 归集，报单/签单没有）：切换后金额为空需重填，不会写入错误金额 | 既有行为（030 前一致），非本次引入；登记为观察项，建议后续与派单页统一 |
| O3 | 低 | `approval-screen.tsx`（对比区） | 纯公积金订单「商贷差额」恒为 0（主金额按 030 §6 定义为商贷 0），公积金/合计差额只在次要提示中可见 | 与 030 §6 文案一致，属设计取舍 |
| O4 | ⚠️未覆盖 | `030-no-case-view.txt` | 该证据内 `CONSOLE_ERRORS` 含 2 条 403，与 AC-06「控制台无 403」不一致，来源未定位（疑似「他人订单 403」用例本身） | 本轮未涉及该链路，标注未覆盖 |

## 4. 前后端校验一致性矩阵（本次改动字段）

| 字段 | 规则（字段清单-报单） | 前端（内联校验 + payload） | Pydantic | Service | 结论 |
|---|---|---|---|---|---|
| `loan_method` | 枚举，必填 | `Segment` 必填星号 + 未选提示「请选择贷款方式」；提交 `LoanMethod` | `LoanMethod \| None`（结构不变，030 §5） | `create_order` 缺失 → 42234 `fieldErrors.loan_method` | 一致 |
| `commercial_loan_amount` | 商贷/组合贷必填 >0；纯公积金为 0 | 商贷：金额字段必填 >0，提交 `optionalYuan`；组合贷：`#new-commercial` 必填 >0；纯公积金：提交 `null` | `Decimal \| None, ge=0` | 商贷缺失/≤0 → 42234 `fieldErrors.commercial_loan_amount`；组合贷缺 → 两个 `fieldErrors`；纯公积金传 >0 → 42234 | 一致 |
| `fund_loan_amount` | 组合贷必填 >0；纯公积金选填 >0；纯商贷为 0 | 组合贷必填 >0；纯公积金**选填**（留空提交 `null`）；纯商贷提交 `null` | 同上 | **R1 修复前**：纯公积金 `0.00` → 42234 `fieldErrors.loan_amount`（漂移）；**修复后**：显式 0 归一为未填，全空/0.00 均 201 | 修复后一致 |
| `loan_amount`（系统汇总） | 不单独录入 | 组合贷 = 两项之和；纯贷 = 对应金额或 `null` | `Decimal \| None, ge=0` | `resolve_loan_split` 汇总；纯商贷报单不再允许只传总额（030 §4.1） | 一致 |
| `contract_amount` ↔ 贷款 | 贷款不得大于合同价 | 商贷「商贷金额不能超过合同价」、组合贷「商贷与公积金合计不能超过合同价」 | `ge=0` | `loan_amount > contract_amount` → 42234 `fieldErrors.loan_amount`（前端 `submitError` 汇总展示，组合贷无汇总字段时仍可见） | 一致 |
| 业务确认入口权限 | `order.appointment.update` | `/orders` 名册与业务确认页按钮按该权限收敛（R2） | — | `/business-confirm` 依赖 `APPOINTMENT_UPDATE` | 修复后一致 |
| 订单详情访问 | `order.case.view` 或本人 `appointment.view` | page gate：两者任一；写操作按 `case.update`/`dispatch.update`/`appointment.update` 收敛 | — | `ensure_order_visible`：`sales_id` 数据范围 + 销售裁剪 | 一致（实测本人 200 / 他人 403） |

## 5. 修复提交（按功能分批）

| commit | scope | 内容 | 复验 |
|---|---|---|---|
| `fix(order)` ① | order | 纯公积金金额选填：后端纯贷分支显式 0 归一为未填 + 前端 `optionalYuan` 提交 `null` + `test_create_order_pure_fund_keeps_amount_optional` + E2E「报单纯公积金留空金额可提交且金额传 null」 | `pytest` 全量 341 passed / 1 skipped；真实 HTTP 两种 payload 均 201；E2E 新用例在旧前端口径下失败、修复后 passed |
| `fix(order)` ② | order | 只读业务确认状态：`confirmed` 显式判定 + `pending` 无权限显示「待确认 · 无确认权限」；`/orders`「去确认」入口按 `appointment.update` 收敛 | `pnpm tsc/lint`；Playwright 财务视角 DOM 计数（已确认胶囊 true→false、待确认只读 false→true、名册入口 去确认→详情）；跟单人反向验证（确认/驳回/经纪人 2/1/1，已确认单仍「已确认 · 已放款」） |
| `test(order)` ③ | order | 恢复存量未选方式订单派单补选回归覆盖（造库模拟 + 审计断言） | `pytest -k "dispatch_fills_legacy or dispatch_"` 通过 |
| `docs(order)` ④ | docs/order | 030 §8.5 修复记录 + §8.6 观察项；字段清单-报单空值语义；本报告 + 证据 + 证据索引 | — |

## 6. 证据索引

- 命令行基线：`docs/evidence/test-output/030-review-checks.txt`（ruff / pytest 341 passed / tsc / lint / unit / E2E；含未重跑 `pnpm build` 的说明）。
- R1：`docs/evidence/test-output/030-review-purefund.txt`（修复前 422 响应原文；修复后真实 HTTP 201 + 落库三金额为 null；E2E 新旧口径对比）。
- R2：`docs/evidence/test-output/030-review-viewonly.txt`（修复前后 DOM 计数 + 反向验证）；截图 `tmp/030-viewonly-status.png`（不入库）。
- 说明：`tmp/030-verify-viewonly.mjs` 为本次临时复验脚本，运行后已删除，不入库。

## 7. 未覆盖/已知问题

- `pnpm build` 本轮未重跑：避免覆盖正在运行的 `next dev`（:3000）缓存；改动为组件条件渲染与 payload 构造，已由 typecheck/lint/unit/E2E 覆盖，标 ⚠️未覆盖。
- R2 的复验使用演示财务账号（`zhouya`）与真实浏览器；未对「自定义角色只给 `appointment.view`」的极端组合重复验证（R2 修复与角色无关，仅取决于 `canConfirm` 布尔）。
- 30 分钟内的截图与文本证据均在本地 `tmp/`，只入库 txt/报告；两个验证用纯公积金订单（`A-1149`/`A-1150`，金额全空）保留在演示库作为「金额选填」展示样本。
