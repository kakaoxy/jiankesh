# 030 商贷必填、报单人详情访问与金额展示口径 · 实施与验证报告

- **验收依据**：[030 商贷必填、报单人详情访问与金额展示口径](../To-do/030-商贷必填、报单人详情访问与金额展示口径.md)（用户 2026-12-10 直接需求；三条口径已确认）
- **范围**：报单商贷金额条件必填（前端/后端）、报单人订单详情访问与只读权限收敛、订单模块金额展示以商贷为主、看板 KPI 改商贷合计。
- **环境**：已运行的本地开发栈（前端 3000、后端 8000、PostgreSQL 5433）；Playwright 1.65.2 + 系统 Chrome；pytest / ruff / pnpm。
- **测试数据**：全部为虚构数据。显示验证使用既有组合贷单 `JK2026121021`（商贷 100 / 公积金 50 / 合计 150，审批通过待业务确认）、`JK2026121013`（组合贷完结单）、`A-1082`（组合贷签单阶段）、纯公积金 `JK2026121019`；报单验证使用演示销售 `shenjh` 与测试门店。
- **无迁移、无 OpenAPI 结构变化**；`frontend/src/types/api.ts` 与 `miniapp/types/api.d.ts` 无漂移。

## 验收清单与结果

| # | 验收内容 | 结果 | 证据 |
|---|---|---|---|
| AC-01 | 报单默认商贷，进入页面即显示「商贷金额（万元）」且必填；未填提交提示「商贷金额必须大于 0」。未选贷款方式的 API 调用：后端 422 + `fieldErrors.loan_method`。纯商贷不填商贷金额：前端「商贷金额必须大于 0」、字段 aria-invalid、不提交；后端 422 + `fieldErrors.commercial_loan_amount` | 通过 | `030-report-default-commercial.png`、`030-report-method-required.png`、`030-report-pure-required.png`、`030-api.txt`、`030-e2e.txt` |
| AC-02 | 组合贷缺商贷/公积金：前端字段错误；后端 42234 两个字段错误 | 通过 | `030-report-combo-required.png`、`030-api.txt`、`030-e2e.txt` |
| AC-03 | 报单必选贷款方式；纯公积金可提交且商贷为 0、公积金金额维持选填；纯商贷显式落库 | 通过 | `030-db.txt`、`030-browser.txt`（纯公积金详情） |
| AC-04 | 仅 `order.appointment.view` 的报单人签单后仍可打开本人 `/orders/[key]`；他人订单 403 | 通过 | `030-no-case-view.txt` |
| AC-05 | 我的订单订单号/查看在预约、签单、审批、放款、完结、取消各阶段进入订单详情；待复核保留复核 | 通过 | `030-browser.txt`、`030-e2e.txt`、`030-sales-orders.png` |
| AC-06 | 报单人详情只读：无签单确认/登记审批/登记放款/申请改派/取消按钮 | 通过 | `030-no-case-view.txt`、`030-sales-no-case-view-detail.png` |
| AC-07 | 业务确认未开始空态提供「查看订单详情」 | 通过（代码 + 浏览器） | `sales-review-screen.tsx`、`030-browser.txt` |
| AC-08 | `/orders`、`/sales/orders` 金额列只显示商贷，表头「商贷（万）」 | 通过 | `030-browser.txt`、`030-final-orders-list.png`、`030-final-sales-orders.png` |
| AC-09 | 详情/审批/放款/签单确认/派单/业务确认页主金额为商贷，公积金/合计/合同价为次要 | 通过 | `030-browser.txt`、`030-final-detail-combo.png`、`030-final-sales-review-combo.png`、`030-final-approval-combo.png`、`030-final-disbursement-combo.png`、`030-final-sign-confirm-combo.png`、`030-dispatch-combo.png` |
| AC-10 | 看板「近 30 天签单商贷金额」按商贷合计；组合贷只计商贷 | 通过 | `030-browser.txt`、`030-db.txt`、`030-pytest.txt`（`test_order_stats_signed_amount_uses_commercial`） |
| AC-11 | 纯公积金显示 0；历史组合贷无拆分显示「—/未拆分」 | 通过（纯公积金浏览器；历史拆分由 helper 单测覆盖） | `030-pure-fund-detail.png`、`030-frontend-test.txt` |
| AC-12 | 审批/放款总额一致性校验、金额汇总、舍入规则不变 | 通过 | `030-pytest.txt`、`030-e2e.txt`（sign-confirm/dispatch） |
| AC-13 | `ruff`、`pytest`、`pnpm typecheck/lint/test/build` 通过；生成类型无漂移 | 通过 | `030-ruff.txt`、`030-pytest.txt`、`030-frontend-static.txt`、`030-frontend-test.txt`、`030-build.txt`、`030-type-drift.txt` |
| AC-14 | 390 宽度、暗色 class、键盘访问 | 通过：6 个订单页面 390 宽度 `scrollWidth=clientWidth=390`，无页面级横向溢出；步骤条内部滚动为既有观察项；`.dark` 抽查主金额/次要提示可读 | `030-browser.txt`（overflow）、`030-final-approval-390.png`、`030-final-detail-dark.png` |

## 自动化校验

| 校验 | 结果 | 证据 |
|---|---|---|
| 后端 `ruff check` / `ruff format --check` | 通过，152 files already formatted | `030-ruff.txt` |
| 后端 `pytest -q` | 339 passed, 1 skipped（既有跳过） | `030-pytest.txt` |
| 前端 `pnpm typecheck` / `pnpm lint` | 通过；lint 0 error / 6 个既有 warning | `030-frontend-static.txt` |
| 前端 `pnpm test` | 69 passed | `030-frontend-test.txt` |
| 前端 `pnpm build` | 成功 | `030-build.txt` |
| E2E | 报单相关 6 passed；名册/我的订单/派单/签单确认 6 passed、3 skipped | `030-e2e.txt` |
| 生成类型 | 无漂移 | `030-type-drift.txt` |

## 接口/数据库/浏览器证据

- 接口：`030-api.txt`（未选方式、纯商贷缺金额、组合贷缺拆分的 422 字段错误；stats `signed_amount_30d=75,850,000.00`，页面 7,585 万）。
- 数据库：`030-db.txt`（新纯商贷 `loan_amount=commercial_loan_amount=3,000,000.00`、`fund_loan_amount=0`；组合贷 JK2026121021 三项金额；KPI 与商贷合计交叉核对）。
- 浏览器：`030-browser.txt`（列表表头、详情/业务确认/审批/放款/签单/派单主金额、我的订单详情跳转、销售视角银行简称）；`030-no-case-view.txt`（无 case.view 本人详情 200、写按钮 0、他人订单 403）；`030-viewonly-confirm.txt`（无 appointment.update 业务确认页无确认/驳回/经纪人选择器）。
- 截图（`tmp/`，不入库）：`030-final-*.png`、`030-report-pure-required.png`、`030-report-combo-required.png`、`030-sales-no-case-view-detail.png`、`030-sales-viewonly-confirm.png`、`030-pure-fund-detail.png`。

## 2026-12-10 验收反馈修复：贷款方式必填

- **问题**：报单页默认未选贷款方式，商贷金额输入项不出现，仍可直接提交，绕过「报单必须有商贷金额」。
- **修复**：报单贷款方式改为默认「商贷」且必填（进入页面即可看到商贷金额字段；前端必填星号 + 「请选择贷款方式」；后端 `POST /orders` 缺失 `loan_method` 返回 42234 + `fieldErrors.loan_method`）；选择商贷/组合贷后仍要求商贷金额。纯公积金商贷为 0、公积金金额维持选填；未选方式的历史订单展示不变。
- **复验**：`030-api.txt`（未选方式 422）、`030-browser.txt`（DEFAULT_COMMERCIAL/AMOUNT_LABEL/AMOUNT_ERROR true）、`030-e2e.txt`（报单相关 6 passed，含默认商贷用例）、`tmp/030-report-default-commercial.png`、`tmp/030-report-method-required.png`。

## 未覆盖/已知问题

- `e2e/sales-new.spec.ts` 的「非销售账号报单页可快速新建门店并选择归属销售」仍失败：管理员当前销售人为陈知行（非 sales 角色），Drawer 默认归属销售为其他员工，创建后门店不在 `visibleStores`。该失败与 030 无关，027 §8.6 已记录，本次未改断言掩盖。
- 暗色模式通过 `.dark` class 补充验证（项目无 UI 切换入口），本次未新增色值；未做真机小程序验证（无 UI 改动）。
- 历史组合贷/未选方式缺拆分未造浏览器样本，以 helper 单测的「—/未拆分」逻辑覆盖。
- 销售政策基数/返佣公式未改，沿用 028 口径。
