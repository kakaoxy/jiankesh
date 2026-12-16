# REPORT 2026-12-16 · 048 财务订单模块设计稿落地证据

- 需求：[048 财务订单模块-设计稿落地-Spec](../To-do/048-财务订单模块-设计稿落地-Spec.md) · [049 财务订单模块后端接口需求](../To-do/049-财务订单模块-后端接口需求-Spec.md) · [045](../To-do/045-财务订单导出、成本筛选与垫付补贴批量标记.md) · [047](../To-do/047-财务口径积分化措辞调整.md)
- 设计稿：[designs/finance-order](../../designs/finance-order/project/canvas.json) V1.4（Main / OrderDetail / BankSettlements / EmployeeSettlements / Reminders / Handoff；ReceiptImport 经用户确认暂不做）
- 用户确认（2026-12-16）：D1 复用 `finance.order.view`；D2 顶栏铃铛仅财务/管理员可见待处理总数；D3 回款导入按真实银行对账表，本期不做；D4 已结清/已付清不可变更垫付补贴；D5 仅财务订单 21 列导出；D6 管理员改删已录入收付款本期不做。
- 结论：**实现完成，进入验收（🧪 验收中）**。全量后端测试、前端类型/构建、真实接口冒烟与浏览器 E2E 均通过；未覆盖/待业务确认项见 §5。

## 1. 交付清单

### 1.1 文档

| 文件 | 变更 |
|---|---|
| `docs/To-do/048-财务订单模块-设计稿落地-Spec.md` | 新增：决策 D1–D6、逐页规格、偏差、验收结果与实施记录；状态 🧪 验收中 |
| `docs/To-do/049-财务订单模块-后端接口需求-Spec.md` | 新增：只新增后端接口契约、数据模型、计算口径、错误码、测试与 §10 实施补充；状态 🧪 验收中 |
| `docs/To-do/045-…`、`047-…` | 更新应用实施状态与变更记录（045 已落地导出/成本筛选/批量垫付；047 财务模块范围积分文案已落地，其它模块待排期） |
| `docs/Base/项目基础信息.md` | §7.1.1 第 2 项（铃铛范围）已由 D2 确认；文档索引状态更新；新增实现完成变更记录 |
| `docs/evidence/README.md` | 新增本报告索引 |

### 1.2 后端（只新增；不改既有契约/权限字典/既有计算）

- 迁移 `backend/alembic/versions/20261216_0026_finance_orders.py`（幂等）：`finance_orders` 增 `advance_subsidy`、`advance_subsidy_updated_at/_by/_by_name`；新表 `finance_receipts`、`finance_receivable_settlements`、`finance_payments`、`finance_settings`、`finance_branch_reminder_settings`。
- 模型 `app/models/finance.py`；Pydantic `app/schemas/finance.py` + `finance_types.py` / `finance_requests.py` / `finance_settlements.py`（契约名全部从 `app.schemas.finance` 导出）。
- 服务 `app/services/finance/`：`calc.py` + `calc_items.py`（单一计算口径：应收结算项、应付构成/垫付补贴/重算、到期与排序）、`common.py`、`orders.py`、`views.py`、`writes.py`、`settlements.py`、`reminders.py`、`export.py`、`storage.py`。
- 路由 `app/api/routes/finance.py`：13 个 `/api/v1/finance/*` 端点（列表、可处理 ID、导出、批量垫付、详情、详情导出、回款登记、付款登记、银行结算、员工结算、到期提醒、提醒 summary、提醒设置），全部 `require_permission("finance.order.view")`。
- 审计：`finance.order.export`、`finance.receipt.create`、`finance.payment.create`、`finance.advance_subsidy.update`、`finance.reminder.settings.update`（原 `finance.payment.import` / `finance.statement.export` 不动）。
- 依赖：`openpyxl>=3.1.5`（`uv.lock` 更新）；配置 `FINANCE_VOUCHER_MAX_BYTES` 默认 10MB；凭证本地存储 `backend/var/order-attachments/finance/`（生产 OSS 分支按既有模式实现）。
- 测试：`backend/tests/test_finance.py`（13）、`backend/tests/test_finance_export.py`（6）；`tests/conftest.py` 清理新表。
- 生成类型：`frontend/src/types/api.ts`、`miniapp/types/api.d.ts`（仅 `./scripts/gen-api.sh` 生成，未手改）。

### 1.3 前端

- API/工具：`frontend/src/lib/api/finance.ts`、`frontend/src/lib/finance/format.ts`。
- 共用 UI：`frontend/src/components/custom/finance/finance-ui.tsx`、`order-shared.ts`。
- 路由（6 个可访问；`/performance` 等既有页未改）：
  - `/finance/orders`：总览/KPI/提醒横幅/页签/搜索筛选/分页/跨页全选/批量垫付确认弹窗/导出抽屉；
  - `/finance/orders/[id]`：摘录/应收结算项/应付构成/成本/记录/时间线/回款抽屉/付款抽屉/导出明细；
  - `/finance/bank-settlements`、`/finance/employee-settlements`：KPI/分组汇总/展开明细/到账或付款记录；
  - `/finance/reminders`：概览/待处理列表/筛选/到期规则卡（两档员工天数 + 按机构回款天数、校验、保存重算、恢复默认、最近保存）；
  - `/finance/imports`：回款导入暂未开放说明页（无上传/模板/演示入账；单笔回款指引到详情）。
- 外壳：`lib/navigation.ts` 新增银行结算/员工结算/到期提醒并加 `finance.order.view` 权限；`app-sidebar` 财务项与新角标；`app-header` 按权限显示铃铛链接与待处理数、日期/账号信息；`(workspace)/layout.tsx` 并行取提醒 summary；`[...slug]` 占位移除 finance 旧项。
- 组件全部 ≤500 行/文件（`orders/list/use-orders-list.ts` 497、`detail` 最大 413 等）；表单控件/弹层/抽屉使用现有 `OverlayPanel`/`ActionButton`/`Toast` 体系与语义 token。

## 2. 命令与结果

| 范围 | 命令 | 结果 |
|---|---|---|
| 后端单测（全量） | `cd backend && uv run pytest -q` | **426 passed, 1 skipped, 1 warning**（320.84s）；新增财务测试 19 个全部通过；既有断言零修改 |
| 后端财务测试复跑 | `uv run pytest -q tests/test_finance.py tests/test_finance_export.py --no-header` | **19 passed**（14.57s） |
| 后端 lint/format | `uv run ruff check .` / `uv run ruff format --check .` | All checks passed / 212 files already formatted |
| 迁移 | `uv run alembic current`；重复 `stamp 20261216_0025 && upgrade head` 两次 | `20261216_0026 (head)`；重复执行无报错（幂等） |
| 类型契约 | `./scripts/gen-api.sh`；前后 sha256 比较 | exit 0；`frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts` 哈希不变（NO_DRIFT） |
| 前端类型/lint/单测 | `cd frontend && pnpm typecheck && pnpm lint && pnpm test` | typecheck 通过；lint 0 error / 8 个既有文件 warning；87/87 tests pass |
| 前端构建 | `pnpm build` | exit 0；路由清单含 `/finance/orders`、`/finance/orders/[id]`、`/finance/bank-settlements`、`/finance/employee-settlements`、`/finance/reminders`、`/finance/imports` |
| 浏览器合并验收 | `node tmp/finance-final-acceptance.mjs` | **49/49 PASS**，0 pageerror、0 console error（日志 `tmp/final-acceptance.log`） |
| 既有页面冒烟 | `tmp/post-build-smoke.mjs`（构建后） | 6 个财务页 + `/banks` 均正常响应、0 pageerror（`/banks` 对财务账号按权限显示无访问权限） |

### 2.1 专项浏览器验证（真实 Chrome + Playwright，截图/日志仅存 `tmp/`）

| 模块 | 证据 | 结果 |
|---|---|---|
| 总览列表 | `tmp/finance-orders-list-verify.log` / `.mjs` | **91/91 PASS**：初始/页签/筛选/搜索防抖/分页/跨页全选 30 单/半选/禁用行提示/弹窗焦点与 Esc/导出 21 列与失败重试/慢响应竞态/失败态重试/1100·960·640/未登录与销售 403 |
| 详情 | `tmp/finance-detail-verify.log`、`finance-detail-edge-verify.log`、`finance-detail-error-verify.log` | 主流程 95 项通过（回款 19,500+2,750、付款 4,000+6,250、记录/时间线/横幅/状态与导出）；边界 33 项通过（已结清、0 元旧单、待放款、404/非法 id、匿名跳转；其中旧脚本一处错误断言已由 edge 脚本修正）；错误注入 21 项通过（409 刷新、422 fieldErrors、提交中禁用、不写库） |
| 到期提醒 + 回款导入说明 | `tmp/finance-reminders-verify.log` / `.mjs` | **158/158 PASS**：初始空态、校验/步进/边界、保存重算（4/7、8/10 → 14 笔）、筛选、键盘、失败 422/500 保留输入、恢复默认不自动保存、响应式、导入说明页与导航、权限 |
| 银行 + 员工结算 | `tmp/finance-settlements-verify.log` / `.mjs` | **269/269 PASS**：真实数据 + 夹具空/错/富态；默认选中/收起/键盘；逾期/临期/已付清颜色；响应式 1100/960/640；导出仅 toast 无下载无导出请求；夹具路由已删除 |
| 合并验收（lead） | `tmp/final-acceptance.log` / `tmp/finance-final-acceptance.mjs` | **49/49 PASS**：改提醒设置 2/2/2 → 16 笔；总览 KPI/横幅/侧栏角标/顶栏铃铛 16 同步；跨页全选与标记/取消（待放款 FD-JK2026121023，+900.00 预估，15,000↔15,900）；已选/详情 xlsx 真实下载；FD-JK2026121013 真实回款 9,000 → 未收 13,250，付款 1,000 → 未付 9,250；银行/员工结算跨页同步；恢复默认后 0 笔；销售无权限/无财务导航/静态铃铛；管理员 0 提醒时铃铛无数字 |

### 2.2 Excel 校验（openpyxl 读回）

- `tmp/final-export-selected.xlsx`：3 行 × 21 列（2 行表头 + 1 数据行）；合并区域 `A1:I1 / J1:M1 / N1:S1 / T1:U1`；sheet「财务订单」；表头 21 列与 045 完全一致；待放款行放款日期/放款商贷额/到期日为空、应收应付填签单预估。
- `tmp/final-export-detail.xlsx`：3 行 × 21 列；FD-JK2026121013 部分结算值：应收 22,250 / 已收 9,000 / 未收 13,250；应付 10,250 / 已付 1,000 / 未付 9,250；成本金额 1,000。
- 列表专项还校验 `tmp/finance-orders-export-filtered.xlsx`（37 行）、`-selected.xlsx`（1 行）、`-retry.xlsx`（37 行）与冻结 A3。

## 3. 关键实施决定（详见 048 §4.7、049 §10）

- 仅新增 13 个 `/api/v1/finance/*` 端点、5 张新表与 `finance_orders` 4 列；既有 `/orders*`、`/banks*`、`/auth*` 等契约/权限/行为未改。
- 所有 `/finance/*` 读写复用 `finance.order.view`；不新增权限键、不改 55 项权限矩阵。
- 顶栏铃铛与侧栏角标：仅 `finance.order.view` 账号可见，显示全局待处理提醒数（逾期或 7 天内到期未结项；本期 `days <= 7` 含当天），点击进入 `/finance/reminders`；其余角色保持静态铃铛。
- 回款导入整页不做；`/finance/imports` 为说明页；银行结算「导入银行回款」→ 说明页；提醒中银行应收操作改为「去订单登记」到详情单笔登记。
- 仅实现财务订单 21 列导出（总览 filtered/selected + 详情）；机构对账单、员工汇总、提醒清单按钮点击 toast「导出列口径待确认，本期仅支持财务订单 21 列导出」，不生成文件、不请求导出接口。
- 已结清/已付清订单行 checkbox 禁用（title 说明规则待确认）；未放款订单可标记（按签单商贷额预估、`is_estimate=true`），放款后按放款商贷额重算；待放款标记只改预估应付，不改变 KPI 已确定应付。
- 关键细化口径：分档费率优先（`matched_tier` 公司端 rate 覆盖版本级）；应付构成 `stage/special` 未配置返回 `included=false`/`formula="未配置"`；`base` 吸收舍入分差；已结清订单到期日仍派生但不进提醒；提醒机构列表仅返回仍在 `bank_branches` 的机构（修复悬空 branch_id 导致保存必失败的联调缺陷）。
- 员工付款/回款渠道：仅系统登记来源「订单详情 · 单笔登记」，单号 `RC-YYYYMMDD-{id:04d}` / `PAY-YYYYMMDD-{id:04d}`，不伪造付款方式/账户/流水；附件仅上传保存（本期无下载入口）。
- 默认排序：总览按财务订单创建倒序；银行/员工按未结降序、明细按逾期/临期优先；提醒按到期日升序（同日应付先）；其余表格口径与设计稿一致。
- 金额均为 Decimal + `ROUND_HALF_UP` 2 位；业务日 `today_shanghai()`；导出文件名/内容取导出时点业务日。

## 4. 数据与清理

- 浏览器验收前快照：`tmp/finance-dev-snapshot.json`（finance 5 表 + `finance_orders` 标记列 + audit max id + voucher 文件列表）；验收后已执行 `tmp/finance-db-snapshot.py restore` 恢复开发库基线：`finance_receipts/finance_payments/finance_receivable_settlements` 0 行、`finance_settings`/`finance_branch_reminder_settings` 空（默认 60/90、机构 90）、`finance_orders.advance_subsidy` 全 false、临时凭证/测试审计删除。
- 开发库当前基线（恢复后）：财务订单 37 张（待放款 22 / 待结算 8 / 已结清 7 / 部分结算 0）；银行应收合计 287,950.00、员工应付合计 129,850.00、提醒 0；数据均为既有开发测试假数据。
- 测试/验收脚本、日志、截图、xlsx 全部在 `tmp/`，未入库；`frontend/src` 无 verify-fixture/临时路由/调试日志。

## 5. 未覆盖 / 待业务确认 ⚠️

1. **回款导入**（D3）：模板/上传解析/匹配/异常/批次确认/凭证等全部未实现、未建表；待真实银行对账表（列名、到账金额与所选结算项合计关系、辅助校验与多候选处理、部分到账口径）确认后再补 spec 与实现。`/finance/imports` 只展示说明，不伪造演示入账。
2. **其它导出**（D5）：机构对账单/员工汇总/提醒清单/异常清单列口径未定义；按钮保留但仅 toast 待确认，不生成文件。
3. **管理员修改/删除已录入收付款**（D6）：设计稿无入口，本期无接口/UI；Base §28 的该能力待后续 spec。
4. **垫付标记/取消时限**（Base §7.1.1 #1）、补贴率调整是否追溯存量、按签单日期归月的批量交互：未做时间/月份限制；费率 `advance_subsidy_rate` 仅后端配置（默认 0.3‰，无 UI）；均待业务确认。
5. 真实阿里云 OSS 凭证存储未连真实桶（本地存储全链路已测，OSS 分支仅按既有模式实现）；真实并发事务未自动化（行锁 + 顺序重复请求验证）；迁移 `downgrade` 未在开发库执行（避免误删开发对象）。
6. 详情/列表的 409/422/500 错误路径部分通过 Playwright route mock 验证（未真实制造并发冲突）；提醒页服务端失败重试未停后端实测（代码路径与 loading/错误组件已通过类型/lint/评审）。
7. 极端数据未真实触发：>100 单跨页全选循环、分页省略号分支、无财务订单机构为空；`/finance/orders/[id]` 数据依赖 `policy_snapshot`，缺失快照的历史测试单会显示 0 应收/0 应付且按已结清展示（已覆盖不崩溃）。
8. 设计稿与实现的有意偏差见 048 §4.7（回款导入/其余导出/管理员改删不做；默认排序；员工付款记录渠道；待放款单徽标去重；提醒规则恢复默认文案；批量弹窗口径不写死天数等）。
