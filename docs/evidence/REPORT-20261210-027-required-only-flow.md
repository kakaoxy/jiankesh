# 027 报单门店必填与商贷/公积金拆分展示 · 只填必填全流程验收报告

- **验收依据**：`docs/To-do/027-报单门店必填与商贷公积金拆分展示.md`（🧪 验收中，§2 目标、§3 流程、§6 验收项、§8 验证记录）
- **验收范围**：只填各阶段必填字段，从报单一路走到完结，验证流程可通顺推进；覆盖 027 新增的报单门店必填、派单贷款金额展示/修改、放款确认拆分、业务确认拆分。不审查代码风格，不扩展其他需求。
- **改动范围**：`git diff --stat` 23 文件（+790/−66），涉及 `backend/app/schemas/order.py`、`backend/app/services/orders/{commands,common}.py`、`backend/tests/test_orders.py`、订单相关前端组件、生成类型与 `docs/Base/` 字段清单/业务规范；详见 027 文档。
- **环境**：已在运行的 dev-start 开发栈（前端 **3000**、后端 **8000**、PostgreSQL **5433**；`./dev-start.sh status` 见 `test-output/027-dev-start-status.txt`），本次未重复启动以免中断开发栈。**工具**：Playwright 1.65.2 + 系统 Chrome 真实点击/输入/截图（本会话未提供独立 Computer Use/Browser Use MCP 工具，按 acceptance-loop 兜底用 Playwright 实现浏览器 computer use）；`docker exec psql`；pytest/ruff/pnpm。
- **测试数据**：`chenzx`（管理员）登录；销售人沈嘉禾（id 4）、签单门店金桥门店（id 9，经纪人何静）、金桥路1388号4F；全部为演示/虚构数据，无真实 PII。验收产生订单 `JK2026121018`（done）；首轮脚本在完结断言处失败，留下订单 `JK2026121016`（disbursed，未完结），复跑使用 `JK2026121018`。
- **验收单**：预约单 `A-1131` → 订单号 `JK2026121018`，最终状态 `done`、`approved`、`confirmed`，贷款方式商贷 300 万，审批/放款金额均 300 万。

## 验收清单与结果

| # | 阶段 | 只填/沿用的必填字段 | 结果 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | 报单 | 预计签单日期、预计签单时间、销售人、签单门店（客户/合同价/贷款方式/金额/意向银行/备注均留空） | 通过 | `01-report-required.png`、`01-report-success.png`；成功页显示预约单 A-1131 |
| 2 | 派单 | 沿用预约日期/时间/地址/销售人；选择默认签单机构/信贷员/跟单人；贷款方式与商贷/公积金金额留空 | 通过 | `02-dispatch-required.png`、`02-dispatch-success.png`；成功横幅「已分配」 |
| 3 | 签单确认 | 补齐签单基础（门店/经纪人/销售人/日期/地址）、按揭需求（合同价/贷款方式/套数/金额）、客户信息（主贷人）、签单机构（监管情况）、政策与成本（默认对私/无支出、政策解析成功） | 通过 | `03-sign-confirm-required.png`、`03-sign-confirm-success.png`；生成订单 `JK2026121018` |
| 4 | 审批 | 只填审批通过日期；再次确认银行/审批金额/放款条件使用默认值 | 通过 | `04-approval-required.png`、`04-approval-success.png`；「审批通过已登记」 |
| 5 | 业务确认 | 只点「确认无误」；确认范围保持实际审批金额/放款条件/成本 | 通过 | `05-business-confirm-success.png`；「业务确认已确认」 |
| 6 | 放款 | 放款日期/实际放款金额使用默认值；只勾选「放款金额与批复金额一致」 | 通过 | `06-disbursement-required.png`、`06-disbursement-success.png`；「放款已登记」 |
| 7 | 完结 | 只点「完结订单」→「确认完结」 | 通过 | `07-complete-success.png`；「订单已完结」，步骤条进入已归档 |
| 8 | 移动端布局抽查 | 390×844 打开报单页与完结详情 | 通过（观察项） | `08-report-mobile-390.png`、`09-order-detail-mobile-390.png`；报单/详情纵向堆叠正常；步骤条在 390 宽度横向裁切但可横向滚动，属既有 `OrderStepper` 行为，非 027 引入，不阻塞流程 |

**结论：8/8 验收项通过，无失败项、无阻塞项。** 只填各阶段必填字段即可从报单走到完结；报单未填贷款方式/金额时，派单可直接完成，签单确认补齐后正常生成订单号。

## 证据索引

- 截图（运行时产物，不入库）：`tmp/acceptance-screenshots/01-report-required.png` … `09-order-detail-mobile-390.png`
- Playwright 全流程输出：`docs/evidence/test-output/027-playwright-required-only.txt`（`ACCEPTANCE_ORDER_NO=JK2026121018`、`ACCEPTANCE_APPOINTMENT_NO=A-1131`、`1 passed`）
- 数据库落表核对：`docs/evidence/test-output/027-db-verify.txt`（`stage=done`、`approval_result=approved`、`business_confirm=confirmed`、`completed=t`）
- 环境状态：`docs/evidence/test-output/027-dev-start-status.txt`
- 自动化校验：
  - `027-pytest-full.txt`：328 passed, 1 skipped
  - `027-ruff.txt`：ruff check / format 均 exit 0
  - `027-typecheck.txt`：exit 0
  - `027-lint.txt`：0 error（6 个既有 warning）
  - `027-unit-test.txt`：71 passed
  - `027-build.txt`：build exit 0
- 临时验收脚本：`tmp/acceptance-027-required-only-flow.spec.ts.txt`（运行时脚本，已移出 `frontend/e2e/`，不入库）

## 修复记录

- 只填必填全流程本身未发现缺陷。
- 验收脚本首轮在“订单详情”页用 `getByRole(heading, { name: orderNo, exact: true })` 断言失败：订单号标题的可访问名包含复制按钮文案，不是纯订单号；改为 `getByText(orderNo).first()` 后全流程通过。这是验收脚本断言问题，不是产品缺陷。
- 用户随后反馈“派单切换贷款方式金额丢失 / 0 值转 null”，已单独复现与修复，见下节。

## 补充修复（2026-12-10 用户反馈）

| 反馈 | 存在性验证 | 修复 |
| --- | --- | --- |
| 组合贷切换纯商贷/纯公积金时原有拆分金额被清空 | **存在（前端）**：组合贷 150+50 在派单页切纯商贷后总额变 150、切纯公积金后变 50；PATCH 请求只带当前侧金额。 | `dispatch-screen.tsx` 的 `changeLoanMethod` 改为把两项合计归入目标方式（切商贷 200、切公积金 200），新增 `pureLoanAmounts` 单测。后端“方式变更且未提交拆分”路径保持按订单总额补全；按用户建议沿用旧拆分反而会因纯商贷携带公积金 50 万误报 422，新增后端用例锁定现有正确口径。 |
| 切换后提交的 0 值金额被转为 null | **未复现**：`"0".trim()` 为 truthy，原条件会提交 `0.00`；纯贷不适用侧传 null 是后端按方式补 0 的预期行为。 | 抽出 `optionalYuan(value, applicable)`，显式用 `trim() !== ""` 判断；新增单测 `"0"` → `0.00`、空串 → null。 |

证据：`docs/evidence/test-output/027-method-switch-verify.txt`（组合贷 150/50 切纯商贷/纯公积金后请求与响应均为 200 万：商贷 200/公积金 0；商贷 0/公积金 200）；前端 `pnpm test` 新增 `pureLoanAmounts` / `optionalYuan` 用例；后端新增 `test_dispatch_method_change_without_split_keeps_total` / `test_dispatch_method_change_with_explicit_pure_amount`。

## 未通过项 / 阻塞项 / 范围外观察

- **未通过项**：无。
- **阻塞项**：无。
- **范围外观察**：
  1. `e2e/sales-new.spec.ts` 的“非销售账号报单页可快速新建门店并选择归属销售”既有失败（管理员当前销售人非 sales、Drawer 默认归属与他人不一致），027 未改快速新建/归属过滤逻辑；本次未纳入 027 验收范围。
  2. 报单成功页在只填必填时显示「主贷人 未填写」「合同价/贷款 0/0 万」，符合“客户信息/金额选填”的字段口径，不阻塞后续流程。
  3. 390 宽度下流程步骤条横向裁切但可滚动，属既有响应式观察项，不影响操作。

## 结论

按 027 文档与“每阶段只填必填”的口径，报单 → 派单 → 签单确认 → 审批 → 业务确认 → 放款 → 完结全流程通过；订单 `JK2026121018` 最终落库 `done`，无阻塞。**按文档可交付。** 文档仍在 `docs/To-do/`，归档到 `docs/Done/` 需用户确认后执行（本次未移动）。
