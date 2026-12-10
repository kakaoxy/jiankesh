# 迭代后全维度代码审查报告（2026-12-10，过往 1 小时提交）

- 审查范围：`main` 上近 1 小时提交 `762b68f feat(order): 销售政策全链路标签化并在签单确认弹窗展示`、`476474a docs: 登记 031 销售政策全链路突出显示与验收证据`；基线 `16c284b`。审查前工作树干净，共 25 个文件 / +856 −101（14 个前端源文件、11 个文档与证据文件）。
- 审查依据：`docs/To-do/031-销售政策全链路突出显示与签单弹窗补政策.md`（契约）、`docs/To-do/024-业务确认展示销售政策.md`、`docs/Base/项目基础信息.md`、`docs/Base/字段清单-签单确认.md`、`AGENTS.md`、`DESIGN.md`。
- 方法：七维度静态审查（`git diff 16c284b..HEAD`）；对高风险链路（`salesPolicyTags` → 10 处展示面、`resolvePolicy` 实时解析 → `liveDetail` → 侧栏/确认弹窗、前端合计公式 → 后端 `compute_sales_policy_amount` 落库）追踪完整执行链；**每个问题先复现再修**：用 Playwright 真实浏览器 + 延迟政策接口复现加载态、用只读 SQL 全量比对 23 张已锁政策订单、用构造边界值复现舍入差异。
- 环境：前端 `127.0.0.1:3000`、后端 `127.0.0.1:8000`、PostgreSQL 5433（演示假数据，未使用真实客户信息）。

## 1. 结论

- 发现 **3 项中低危（R1 弹窗 E2E 断言从未执行且跳过原因归因错误；R2 销售政策合计舍入口径与后端不一致；R4 政策未解析时侧栏合计把未知显示成 0.00 元）、1 项低危（R3 弹窗合计断言未锚定政策区，可假通过）**，全部已修复并复验；另有 2 项观察项（视觉字号、既有金额格式化）登记未改，见 §3。
- 七维度结论：类型规范 ✅（`tsc --noEmit` 0 error，无 `any`、无生成类型漂移）；依赖与信息防护 ✅（无新依赖、无凭据/真实 PII）；输入校验与权限 ✅（无新增端点与表单字段，展示组件只读渲染，React 转义）；数据库与性能 ✅（无迁移、无 N+1，新增 1 处 `useMemo` 稳定引用，渲染 3–4 个标签）；异常与日志 ✅（无新增异步；政策读取沿用 AbortController 与既有提示）；契约一致性 ✅（无 OpenAPI/生成类型/后端变更，10 处展示面与 031 §2.2 清单逐项对齐）；前后端校验一致性 ⚠️→✅（本次不涉及表单/查询参数，标记「不适用」；金额口径一致性按 C3 专项核对，R2 即该项漂移）。
- 修复后基线：前端 `tsc --noEmit` 0 error、`eslint` 0 error / 6 个既有 warning、`pnpm test` 72 passed（新增 1 条合计口径用例）；E2E `sign-confirm.spec.ts` **4 passed / 2 skipped**（原 3 passed / 3 skipped）；后端 `ruff check/format` 通过（未改后端）。
- **过往 1 小时的 2 个提交中未发现关键（高危）缺陷**；R1–R4 为显示口径、验收证据与回归覆盖问题，均已按最小化原则修复。

## 2. 问题清单（按级别）

| 编号 | 级别 | 维度 | 位置 | 触发场景 | 影响 | 修复 |
|---|---|---|---|---|---|---|
| R1 | 中低 | 回归覆盖 / 验收证据 | `frontend/e2e/sign-confirm.spec.ts:158`（原 `page.goto("/orders/74/sign-confirm")`）、`fillBasicIdentity` | 演示库订单 id 随复位漂移，`/orders/74` 已不存在；且门店名册按销售人过滤，helper 先选门店再选销售人，销售人为空时门店下拉必为空 | 031 新增的确认弹窗政策断言位于永远 `test.skip` 的用例中，**从未执行**；031 §6 验收项 7 与 `031-e2e.txt`（3 skipped）自相矛盾，弹窗政策区只有人工截图证据 | 新增 `openFirstSignOrder()` 从 `/orders?tab=sign` 动态取第一张签单阶段订单；`fillBasicIdentity` 改为先选销售人再选门店；提交前等只读政策标签出现，消除“解析未完成 → 被校验拦回政策区块”的时序依赖 |
| R2 | 中低 | 契约一致性（C3 金额口径） | `frontend/src/lib/orders/presentation.ts:195`（`salesPolicyBreakdown`/`salesPolicyTotal`）、`sign-confirm-policy-cost-panel.tsx`（`totalYuan`） | 前端把分项各自四舍五入到分再相加；后端 `compute_sales_policy_amount` 先把原始分项求和再 `ROUND_HALF_UP` 一次。3 位小数费率 + 非整万基数即可差 1 分（构造值 100.0002 万 / 6.235‰ / 1.111‰ / 0.333‰ / 0.777‰：前端 8,456.01，后端 8,456.02） | 签单确认弹窗新增「本次将锁定的销售政策合计」直接使用前端值，极端费率下与提交后落库/详情页差 0.01 元，属同一指标两套口径 | 抽出 `salesPolicyRawParts`（基数取整数元，与提交一致），合计改为原始分项求和后一次舍入；面板改用 `salesPolicyTotal`，不再二次相加；补单测钉住边界值 |
| R4 | 中低 | 异常/状态一致性（显示假数） | `sign-confirm-screen.tsx:606`（`policyTotal`）、`sign-confirm-aside.tsx:108` | 政策解析未完成或失败（`ready=false`）时，旧值回退 `salesPolicyDetail?.amount ?? 0` | 「政策快照」卡把未知合计显示为 `0.00 元`（实测延迟接口 7s 期间稳定复现），与 028「未知不当 0」和 031 §4「不伪造」冲突 | `policyTotal` 改为可选，`ready` 前传 `undefined` 并显示「—」；删除已无意义的本地回退值 |
| R3 | 低 | 测试质量 | `frontend/e2e/sign-confirm.spec.ts:196`（旧断言 `dialog.getByText(/^\d…元$/).first()`） | 成本金额行排在政策区之前，有支出时 `.first()` 先命中成本金额 | 断言可在政策合计缺失/错误时仍通过（假阳性），未真正覆盖 031 弹窗合计 | 断言限定在「销售政策合计」行内取值 |

## 3. 观察项（未改，登记）

| 编号 | 级别 | 位置 | 说明 | 处理 |
|---|---|---|---|---|
| O1 | 低（视觉） | `sales-policy-tags.tsx:54` vs `sales-policy-summary.tsx:24` | 两处「销售政策」小标题字号 9.5px / 9px 不一致；标签本体（h-6 / 10.5px）按 031 §3 统一 | 031 未规定小标题字号；属既有 9px 体系与新组件的细微差异，登记待视觉统一时处理 |
| O2 | 低（既有） | `order-detail-screen.tsx:548`、`sign-success.tsx:113`、`sales-review-dialogs.tsx:95` | 「成本金额」用 `formatWan` 渲染元值（无小数位），与「销售政策合计」的 `formatMoney` 不一致 | 既有实现（031 前一致），非本次引入；不属 031 范围，登记 |

## 4. 七维度结论

| 维度 | 结论 | 依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ | `tsc --noEmit` 0 error；新增 `SalesPolicyTagItem`/`SalesPolicyChoice` 全注解，无 `any`；生成类型未改 |
| 2 依赖安全与信息防护 | ✅ | 无新增依赖；仅展示政策费率/金额，无客户 PII、无凭据 |
| 3 输入校验与权限 | ✅ | 无新增接口与表单字段；展示组件只读；确认弹窗沿用既有提交前校验；React 转义无 XSS |
| 4 数据库与性能 | ✅ | 无迁移、无 N+1；`liveDetail`/`policyChoice` 用 `useMemo` 稳定引用（否则会让父级 effect 反复 setState）；标签渲染 O(4) |
| 5 异常与日志 | ✅ | 政策读取沿用 AbortController 与既有错误提示；新增无异步调用；R4 修复后失败态显示「—」而非假数 |
| 6 契约一致性与可维护性 | ✅ | 10 处展示面与 031 §2.2 清单逐项一致；无 OpenAPI/后端/迁移变更；证据文件与验收记录同步更新 |
| 7 前后端校验一致性 | 不适用（本次无表单/查询参数/Schema 变更）；金额口径按 C3 专项核对 → R2 修复 | §5 |

## 5. 金额口径（C3 专项）

| 指标 | 唯一来源 | 前端实现 | 后端实现 | 结论 |
|---|---|---|---|---|
| 销售政策合计 | 后端 `sales_policy_amount`（签单落库） | 修复前：分项各自 2 位舍入再相加；修复后：`salesPolicyRawParts` 原始分项求和后一次舍入（基数取整数元） | `compute_sales_policy_amount`：原始分项求和后 `ROUND_HALF_UP` | 修复后一致 |
| 销售政策分项 | 不落库、仅用于合计 | `salesPolicyBreakdown`（2 位舍入，仅供展示） | 无对应持久化 | 一致（不参与合计） |
| 预计返佣 | `salesPolicyRebate(salesPolicyDetail.amount)` | 直取锁定金额，不重算 | 落库值 | 一致 |

演示库 23 张已锁政策订单全量比对：前后端 0 差异（整万基数下两条舍入路径同值）；边界差异由单测钉住。

## 6. 修复提交（按功能分批）

| commit | scope | 内容 | 复验 |
|---|---|---|---|
| `fix(order)` ① | order | R2 合计口径与后端对齐（`salesPolicyRawParts` + `salesPolicyTotal` + 面板改用）；R4 政策未解析时合计显示「—」；单测 +1 | `pnpm test` 72 passed（含 8,456.02 边界断言）；延迟政策接口探针：加载期「—」→ ready 后 `18,000.00 元`；`pnpm tsc/lint` 通过 |
| `test(order)` ② | order | R1 弹窗 E2E 恢复执行（动态签单订单 + helper 先选销售人）；R3 合计断言锚定政策行 | `playwright test e2e/sign-confirm.spec.ts`：3 skipped → **4 passed / 2 skipped**，连续 3 次稳定 |
| `docs(order)` ③ | docs | 031 §4/§6 边界与验收回写 + §8 修复记录；本报告 + 证据 + 证据索引 | — |

## 7. 证据索引

- 命令行基线：`docs/evidence/test-output/031-review-checks.txt`（审查范围、tsc / lint / 72 passed / E2E 4 passed / ruff）。
- 浏览器与数据证据：`docs/evidence/test-output/031-review-browser.txt`（R4 修复前后侧栏合计、R2 全量比对与边界构造、R1/R3 弹窗断言、10 处展示面抽查、390px 溢出 0）。
- 修复前的既有证据：`docs/evidence/test-output/031-e2e.txt`（3 passed / 3 skipped，R1 的对照基线）。
- 说明：`tmp/probe-031-*.mjs` 为本次复验临时探针，运行后删除，不入库。

## 8. 未覆盖 / 已知问题

- ⚠️未覆盖：`sign-confirm.spec.ts` 中「必填缺失自动进入编辑」与「完成一块后自动跳到下一块」两条用例仍跳过：其固定订单 A-1082 的销售人（间客）名下没有启用门店，属演示数据缺口，与 031 无关；已确认本次 helper 调整不会让它们从 skip 变成假通过。
- ⚠️未覆盖：微信小程序端无销售政策展示（已 grep 确认无 UI），本次不涉及。
- 已知问题（登记未改）：O1 小标题字号、O2 成本金额格式化；均为既有实现或视觉细节，不影响数据正确性。
- 前端金额仍以 JS number 计算（C3 未禁止展示层浮点，但后端 Decimal 为唯一落库口径）：`Math.round` 与 `ROUND_HALF_UP` 在正数上等价，差异仅在极端 1e-10 级浮点噪声，未发现可达的显示偏差。
