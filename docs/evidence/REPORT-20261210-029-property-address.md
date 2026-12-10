# 029 签单确认新增物业地址 · 实施与验证报告

- **验收依据**：[029 签单确认新增物业地址](../To-do/029-签单确认物业地址.md)（用户 2026-12-10 确认：签单确认页必填、修改态可修正、提交后锁定）
- **范围**：`mortgage_orders.property_address` 字段、签单确认请求/校验、订单名册与详情展示、销售端业务确认详情、生成类型与文档。
- **环境**：已运行的本地开发栈（前端 3000、后端 8000、PostgreSQL 5433）；Playwright 1.65.2 + 系统 Chrome；pytest / ruff / pnpm。
- **测试数据**：全部为虚构数据。浏览器签单使用演示单 `A-1129`（销售沈嘉禾、金桥门店），生成订单 `JK2026121020`，物业地址“验收物业地址 029 号 101 室”；历史空值验证使用既有完结单 `JK2026121018`。
- **改动范围**：后端模型/迁移/契约/服务/审计/演示数据/测试；前端签单表单与展示、名册列、类型映射、单测与 E2E；`docs/Base` 字段清单与术语；生成类型。`git diff --stat` 28 files（不含报告与证据文件）。

## 验收清单与结果

| # | 验收内容 | 结果 | 证据 |
|---|---|---|---|
| AC-01 | 签单确认页签单基础显示必填「物业地址」；空值点完成提示“请填写物业地址”并留在编辑态 | 通过 | `029-browser-required.txt`、`tmp/029-required-error.png` |
| AC-02 | 1 字提示“物业地址至少 2 个字”；后端缺失/空白/1 字/201 字均 422 + `fieldErrors.property_address` | 通过 | `029-browser-required.txt`、`029-pytest.txt`（`test_sign_confirm_requires_property_address`） |
| AC-03 | 提交后数据库落库 `property_address`；详情/列表接口返回；审计 before/after 含该字段 | 通过 | `029-db-verify.txt`、`029-browser-sign-flow.txt` |
| AC-04 | 修改态可改、取消回滚、再完成显示新值；提交后锁定 | 通过 | `029-browser-required.txt`（取消回滚）+ 浏览器签单成功页 |
| AC-05 | `/orders` 名册新增「物业地址」列；长地址截断，空值“—” | 通过 | `029-browser-display.txt`、`029-browser-historical.txt`、`tmp/029-orders-list.png` |
| AC-06 | 订单详情页头与「签单信息」、审批页/放款页「订单摘要」、销售端业务确认详情、签单成功页展示 | 通过 | `029-browser-display.txt`、`029-browser-summary.txt`、`tmp/029-order-detail.png`、`tmp/029-sign-success.png`、`tmp/029-approval-summary.png`、`tmp/029-disbursement-summary.png` |
| AC-07 | 历史已签单订单显示“—”，不阻塞操作；签单阶段存量订单缺该字段时自动展开签单基础 | 通过 | `029-browser-historical.txt`、`029-browser-required.txt`（自动展开） |
| AC-08 | ruff/pytest/lint/typecheck/test/build/E2E/迁移幂等/生成类型无漂移 | 通过 | 下方自动化与迁移证据 |

## 自动化校验

| 校验 | 结果 | 证据 |
|---|---|---|
| 后端 `ruff check` / `ruff format --check` | 通过，152 files already formatted | `029-ruff.txt` |
| 后端 `pytest -q` | 336 passed, 1 skipped（既有跳过） | `029-pytest.txt` |
| 前端 `pnpm typecheck` | exit 0 | `029-typecheck.txt` |
| 前端 `pnpm lint` | 0 error，6 个既有 warning | `029-lint.txt` |
| 前端 `pnpm test` | 69 passed, 0 failed | `029-unit-test.txt` |
| 前端 `pnpm build` | exit 0 | `029-build.txt` |
| 小程序 `pnpm typecheck` | exit 0（仅同步生成类型） | `029-miniapp-typecheck.txt` |
| 迁移幂等/回退 | `upgrade head` 重复执行无变化；`downgrade -1` → `upgrade head` 成功；当前 `20261210_0021 (head)` | `029-migration.txt` |
| 生成类型 | `frontend/src/types/api.ts`、`miniapp/types/api.d.ts` 仅新增 `property_address` | `git diff` |

## 浏览器验收

- **签单流程**：`A-1129` 进入签单确认 → 自动展开签单基础（缺物业地址）→ 填签单日期/物业地址/合同价 → 选“不监管” → 提交并生成编号 → `JK2026121020` 成立，成功页显示物业地址。
- **名册与详情**：`/orders` 表头 11 列含「物业地址」，`JK2026121020` 行显示“验收物业地址 029 号 101 室”；订单详情页头与「签单信息」均显示该地址。
- **订单摘要（2026-12-10 追加需求）**：审批页与放款页右栏「订单摘要」均在“主贷人”之后显示「物业地址」；`JK2026121020` 两页均显示“验收物业地址 029 号 101 室”（放款页验证前已通过审批页登记审批通过）。
- **历史订单**：`JK2026121018`（029 之前签单、无物业地址）详情显示「物业地址 —」，名册对应单元格“—”，不阻塞任何操作。
- 截图（运行时产物，不入库）：`tmp/029-required-error.png`、`tmp/029-min-length-error.png`、`tmp/029-orders-list.png`、`tmp/029-order-detail.png`、`tmp/029-sign-success.png`、`tmp/029-historical-detail.png`、`tmp/029-historical-list.png`、`tmp/029-approval-summary.png`、`tmp/029-disbursement-summary.png`。

## E2E

`pnpm exec playwright test e2e/sign-confirm.spec.ts e2e/orders-table.spec.ts --reporter=list`：**4 passed / 3 skipped**，详见 `029-e2e.txt`。

- 通过：名册新列与 11 列结构；签单基础包含物业地址输入；政策重算；签单机构组合框。
- 跳过（显式 `test.skip`，不伪造通过）：`只读态政策已解析…`、`必填缺失的区块自动进入编辑…`、`完成一块后自动跳到下一块缺填区块`。原因：本地演示库缺少“签单阶段且门店归属当前销售人”的订单（`A-1082` 的门店 `owner_id=4`，销售为 `间客`，门店名册为空；订单 74 的销售 `陈知行` 无启用门店），`fillBasicIdentity` 按既有约定返回 false 后显式跳过。
- 上述跳过路径对应的“必填校验、自动展开、取消回滚、实际签单落库”已由浏览器检查（`029-browser-required.txt`、`029-browser-sign-flow.txt`）和后端/前端单测覆盖。

## 未通过项 / 阻塞项 / 范围外

- **未通过项**：无。
- **阻塞项**：无。
- **范围外**：报单页不采集、派单页不编辑（用户确认口径）；签单提交后无修改入口；不回填历史已签单订单；不新增物业地址搜索/筛选、销售“我的订单”紧凑列表与小程序 UI 展示。
