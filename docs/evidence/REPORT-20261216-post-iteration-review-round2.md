# 2026-12-16 最近 6 小时提交复审报告（第二轮）

- **审查范围**：`main` 上审查启动时（18:34 +08:00）`git log --since="6 hours ago"` 命中的 **23 个提交**，区间 `62fd62b..e78022d`，共 174 个文件、+28,120 / −1,753（含生成类型、设计稿、文档与测试）。审查时 HEAD=`e78022d`、工作树干净。
  - **046 第二销售人与贡献比例**（order/miniapp）：`ff600bd`、`07e1468`、`c677f1c`、`4b5ae6d`、`e0bc8e5`。
  - **047 财务口径积分化措辞**（docs/design）：`c157951`。
  - **048/049 财务订单模块**（finance：后端 13 端点/5 表/迁移 0026、PC 6 路由、导出/提醒/结算）：`171e1f0`、`a47f30e`、`c51a5e2`、`136cc1d`、`b79a060`、`6dc78db`、`b3d4c85`、`2005bd8`、`f8dca9d`、`c1963b2`、`dded8fd`。
  - **上一轮复审修复**（本次逐项重新验证，不当作已通过结论）：`8f440de`、`b33d5a1`、`29443ea`、`1b67b49`、`f76ff9b`、`e78022d`。
- **审查依据**：`.agents/skills/post-iteration-review/SKILL.md`、`AGENTS.md`、`DESIGN.md`、`docs/To-do/{044,045,046,047,048,049}-*.md`、`docs/Base/{业务规范,项目基础信息,字段清单-*}.md`、上一轮 [复审报告](REPORT-20261216-post-iteration-review.md)（仅作声明，独立验证）。
- **方法**：按 7 个维度逐项审查；按业务链路追踪 Router→Service→Model 与 前端页面/hooks/Zod/API 消费；独立库、真实浏览器只读/route mock、边界探针、随机不变量对账与迁移重放验证。`docs/evidence/REPORT-20261216-post-iteration-review.md` 的结论不直接采信，修复前先复现，修复后回归。

---

## 1. 总体结论

- 23 个提交中确认 **2 项高危缺陷**（销售人分配写接口向无读权限自定义角色返回未脱敏完整 PII；财务付款金额清洗把全角/未知字符静默改写成另一个可提交金额）与 **12 项中危（含中低）**、**5 项低危**问题；全部已最小化修复并完成回归，无未修复高危项。
- 修复按业务域分批落地 5 个代码/测试提交（`api`、`finance` 后端、`finance` 前端、`order` 后端、`order` 前端），另 1 个 `docs` 提交归档本报告与复验证据；提交后工作树干净。
- 最终基线（修复后）：后端 **`pytest -q` 477 passed / 1 skipped**（基线 461 + 本轮 16 条回归）；`ruff check .`、`ruff format --check .`（219 files）通过；前端 `pnpm typecheck` 0 错、`pnpm test` **100 passed**（基线 92 + 本轮 8 条）、`pnpm lint` 0 error（8 个既有 warning）、`pnpm build` exit 0（38 静态页）；小程序 `pnpm typecheck` 0 错；OpenAPI 重新生成并重新生成 PC/小程序类型后 **NO_DRIFT**；真实运行态只读烟测 **89/89 PASS**。
- 安全与独立验证：`pip-audit` 对后端锁定依赖 47 包 **0 漏洞**，`pnpm audit --prod`（npmjs registry）**No known vulnerabilities found**；独立 probe **1454 PASS / 0 FAIL**，越界 ID 矩阵 **28 例 0 个 5xx**；冻结 HEAD `4f46242` 上复测一致。
- 上一轮 5 项高危修复（导出公式注入、垫付取消超付、签单预估舍入、角色授予/影子键、管理员业务确认入口）复核后保持有效；本轮未发现被这些修复回退的功能。

---

## 2. 高危缺陷（均已修复）

### H1｜高危（安全 · 维度 2/3）｜仅持销售人分配写权限的自定义角色可通过 PUT 响应读取完整客户 PII
- **位置**：`backend/app/services/orders/sales_allocation.py`（写入返回/幂等早返）、`backend/app/services/orders/common.py:593`（响应脱敏口径）。
- **触发/复现**：管理员按 046 授予自定义角色仅 `order.sales_allocation.update`（不含 `order.case.view`/`order.appointment.view`）。该角色 `GET /api/v1/orders/{id}` 返回 403，但 `PUT /api/v1/orders/{id}/sales-allocation` 200 的 `OrderResponse` 含明文 `customer_name/customer_phone/customer_id_card/bank_full_name`；幂等重复提交（未变更早返）同样返回完整 PII。`backend/tests/test_order_review2.py::test_allocation_put_masks_response_for_role_without_full_order_read` 修复前复现并断言。
- **影响**：新增的分配维护权限可被用来读取任意已签单订单的公民个人信息，绕过订单读取权限与脱敏边界；属权限/信息泄露高危。
- **修复**：新增非抛错 `sales_view_for_response`（与 `ensure_order_visible` 同口径）：admin/finance 或“未分配/本人跟单 + 跟单查看权限”返回全量；仅持写权限的自定义角色、销售参与人等一律 `sales_view=True`。写入返回与幂等早返统一使用；不改变 PUT 可写性。财务/管理员仍返回全量明文。
- **回归**：`test_allocation_put_masks_response_for_role_without_full_order_read`（仅 update：GET 403、PUT 200 且 4 项字段脱敏、`follow_up_phone=None`、幂等重放仍脱敏、仅 1 条审计；finance/admin 全量）。

### H2｜高危（金额口径/数据完整性 · 维度 7/4）｜财务付款金额输入清洗将全角/未知字符静默改写为另一可提交金额
- **位置**：`frontend/src/lib/finance/format.ts:105`、`frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx:40`（修复前 `sanitizeAmountInput` 用 `raw.replace(/[^\d.+−－＋-]/g,"")` 删字符）。
- **触发/复现**（真实浏览器 `/finance/orders/48` 付款抽屉）：输入 `1００`（全角零）被改为 `1` 且按钮显示「确认付款 1.00 积分」可提交；`100．50`（全角点）→ `10050.00` 可提交；`1e3`→`13.00`；`100元`→`100.00`；`1 0 0`/`1,2,3` 同类。即用户看到/提交的金额与输入不是同一数值。
- **影响**：财务实付金额可能被静默记成错误金额（100→1、100.50→10050），破坏账实一致，属金额口径/数据完整性高危。
- **修复**：`sanitizeAmountInput` 只做无歧义归一（全角数字/小数点/逗号/正负号→半角，去首尾 `¥/￥` 与空白）；仅纯数字小数或规范千分位（1–3 位 + 若干 3 位，统一逗号或统一空格，如 `1,000.50`/`1 000.50`）才去分隔符；其余原样保留交由 `checkAmount` 报错。`parsePositiveAmount`/`checkAmount` 不再自行删除逗号/空格/货币符；同步补后端 `_parse_amount`（见 M1）防止绕过前端。
- **回归**：`frontend/src/lib/finance-format.test.ts`（5 test）；真实浏览器：`1００/１００/100．50/１，０００．５０/1,000.50/1 000.50/¥ 1 000.50` 正确归一可提交；`1 0 0/1,2,3/1,0000/1,000 000/1e3/100元/12abc3/-100/+100/100.999` 原样保留、禁提交、行内报错；`1,000,000.50` 正确归一后按超未付报错。

---

## 3. 中危（含中低）问题（均已修复）

| 编号 | 维度 | 问题、触发与影响 | 修复与回归 |
|---|---|---|---|
| M1 | 7/5 | **后端付款金额解析静默改写非法分隔**：`writes.py:128` 修复前全局删逗号/空格，`amount="1,2,3"`/`"1 2 3"`/`"1,23"` → 201 按 123.00 入账，`+100.00` 也接受；与前端纯数字口径不一致 | `_AMOUNT_RE` 仅接受普通小数或规范千分位（`,` 或单空格分组，`-?`，不接 `+`）；先 trim，只有正则通过后才去分隔符；非法统一 422 `42253 fieldErrors.amount`。`test_finance_review2_writes.py::test_review2_payment_amount_rejects_malformed_separators`（17 组非法 0 写入/0 审计，`1,000.50`/`1 000.50` 各 201、Decimal 正确） |
| M2 | 3/6/5 | **订单越界 int4/超大分页触发 500**：046 新端点与既有订单链路均复现 `NumericValueOutOfRange`：`GET /orders/2147483648`、`10^20`、`'9'*5000`，`PUT .../sales-allocation` 路径与 `secondary_sales_id` 越界，`POST /approval` 的 `approval_bank_branch_id` 越界（approved/rejected），`GET /orders?bank_branch_id/follow_up_id=...`、`/attachments/{id}`、`/stats`、create/dispatch 的 `sales_id`、改派 `to_branch_id`/`reassignment_id`；`GET /orders?page=10^20` 触发 OFFSET bigint 溢出 | `common.py:58` 增 `is_valid_db_id`/`MAX_DB_BIGINT`；`order_or_404`/`order_by_key`（先长度≤10 再 `int`，防 4300 位 `int()` 异常）/全部 resolver/attachment/reassignment 兜底；越界筛选用 `false()` 空结果；`OrderSalesAllocationUpdate.secondary_sales_id` 与 `OrderApproval.approval_bank_branch_id` 加 `le=2_147_483_647` → 422 字段错误；`list_orders` 在 offset > int8 时返回空页。`test_order_review2.py` 3 例覆盖（路径/筛选/附件/关联 404/422、审批两结果无写入、超大 page 200 空页且 total 正确）；adversarial 独立矩阵确认 0 个 5xx |
| M3 | 6/3 | **改派重签把报单人改为当前第二销售人触发约束，误报 409 编号冲突**：DB `secondary_sales_not_primary` 被 `sign_confirm` 的通用 `IntegrityError` 捕获 → 40931「订单编号冲突，请重试」，无信息可排障 | `sign_confirm.py:95` 在解析最终 `sales_id` 后、任何写入/策略前检查 `sales_id == order.secondary_sales_id`，返回 422 `42234` `fieldErrors.sales_id`「该员工已是本单第二销售人，请先清除第二销售人分配后再更换报单人」；其他唯一键错误仍为编号冲突。`test_resign_primary_cannot_be_current_secondary`（无写入/无审计/仍 sign；保持报单人重签 200 且 70/30 保留） |
| M4 | 6/4 | **悬空 `branch_id`/`bank_id` 被原样下发**：删除 `bank_branches`/`banks` 后列表/详情仍返回旧 `bank_branch_id=1`/`bank_id=11`，银行结算组 `branch_id=11`；同时提醒设置不列该机构、PUT 该 id 422；按失效 `bank_id` 仍能筛出订单。开发库 12/37 张演示财务单命中（ids 1–12，机构/银行行均已删） | `calc.py:209` 仅在解析到真实 branch/bank 行时下发 id；保留历史 `institution_name` 展示名、默认 90 天与同展示名归组。`test_finance_review2_calc.py` 4 例（仅删 branch、branch+bank 皆删、无机构未登记合组、仅名称唯一匹配现存 branch）；前端结算组 key 同步修复（L2） |
| M5 | 6/5 | **导出 200 返回损坏 xlsx**：客户姓名/成本备注含 U+FFFE/U+FFFF（PostgreSQL 可存、Pydantic 仅长度校验）时 openpyxl 写出非法 XML，`load_workbook` 抛 `ParseError`，Excel 打不开；上一轮只清洗 C0 控制字符 | `export.py:98` 正则扩为 `[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]`；保持 `data_type="s"`、21 列/数值/日期/审计不变。`test_finance_review2_writes.py::test_review2_export_strips_xml_noncharacters_and_keeps_xlsx_readable`（总览+详情均 200 可读、C3/U3 正确、2 条审计） |
| M6 | 3/5 | **备注含 NUL → 500**：收/付款 multipart `remark="异常\x00备注"` 通过长度校验后 PG text 拒绝，`db.flush()` 抛 `DataError` → 500（虽回滚/清理但错误契约被破坏） | `writes.py:98` 在 trim+长度校验后显式拒绝 `\x00` → 422 `42253 fieldErrors.remark="备注包含不支持的字符"`，不删改备注，校验先于凭证读取/落盘。`test_finance_review2_writes.py::test_review2_nul_remark_returns_422_without_side_effects`（两接口 422、0 记录/0 审计/0 残留文件） |
| M7 | 5/7 | **筛选失败后仍可导出旧总数**：切到 `tab=done` 请求 500 后表格已消失，但「导出 Excel」仍可点；抽屉显示旧的「当前筛选 37 张」，导出请求按新筛选生成 7 行 xlsx，toast 却报「已导出 37 张」 | `use-orders-list.ts:393`/`404`、`orders-list-client.tsx:98` 给按钮/打开/执行导出加 `error || !hasCurrentResult` 闸门；失败态按钮禁用，重试成功才恢复。真实浏览器 route mock：失败态按钮 disabled、无抽屉/无请求/无 toast；正常导出不受影响 |
| M8 | 4/7 | **筛选/批量后总数缩水导致当前页越界误报空态**：如筛选 10 张在第 2 页批量标记后缩为 8 张，仍请求 `page=2`，后端 `items=[] total=8`，页面显示「没有符合条件的财务订单」且无分页，8 张可达数据不可见 | `use-orders-list.ts:122` 响应后算 `lastPage=ceil(total/8)`，当前页越界则 `setPage(lastPage)` 丢弃该响应并重取末页。浏览器 mock：自动追加 `page=1`，渲染 8 行、分页恢复、无空态/无 error、POST 载荷不变 |
| M9 | 5/7 | **搜索防抖清空勾选但批量确认弹窗仍在**：搜索后 300ms 内勾选并打开批量弹窗，防抖触发后 rows=1、勾选清空，但弹窗仍显示被搜索排除的旧订单且可点「确认标记」 | `use-orders-list.ts:150` `clearSelection()` 同步 `setAdvanceState(null)`（筛选/页签/搜索/清空/清空选择均经此）；部分失败路径不调用 clearSelection，弹窗保留满足重试。真实浏览器：防抖后 dialog count=0、rows=1；正常取消/成功流程不变 |
| M10 | 6/UI | **1101–1379px 财务 KPI 文字越卡/重叠**：真实数据 32px 金额 `287,950.00`/`129,850.00` 在 4 列卡（内容宽仅 139–184px）右缘越卡 +18px（1101）/ +6px（1150），银行结算页出现整页横滚 22px；提醒概览在 1101–1290 被右侧规则栏挤压，设计稿金额 `16,600.00/12,850.50` 与邻卡重叠 30px。既有验收只测 1440/1100 漏测中间宽度 | 保留 DESIGN 固定 32px 档位：订单/银行/员工 KPI 四列断点 1101→**1380**（同步骨架/loading）；提醒概览 1101–1349 单列、≥1350 三列；KPI 数值行 `flex-wrap` 且数字/单位各自 nowrap。真实浏览器与 DOM 注入：bank/employee 1101/1150/1200/1280/1366/1379 均 2 列 0 溢出、1380/1440 4 列 0 溢出；orders 实测 1101/1150/1200/1280/1366/1380/1440 `bad=[]`；reminders 全部宽度 0 溢出；0 console/page error |
| M11 | 6/5 | **分配保存 409 锁定后弹层仍可编辑/清除**：后台卡片已变「已锁定 · 只读」且无编辑按钮，但弹层仍显示可编辑输入、`保存分配`、`清除第二销售人`，再次提交循环 409；违反 046 §7 锁定/取消只读 | `sales-allocation-card.tsx:148` 改为 `{editing && editable ? … : null}`（不再用 effect，避免 `react-hooks/set-state-in-effect`）；`sales-allocation-dialog.tsx:134` 遇 409 先 toast 再刷新；422/403 行内错误仍保留。浏览器 mock：修复后 dialog 卸载、toast 保留原因、卡片只读无按钮；422 仍定位比例字段 |
| M12 | 6/5 | **重签清历史补贴时审计 before 丢旧值**：`sign_confirm` 先 `apply_sales_policy`（清空 `sales_pub_subsidy*`、写新 `sales_policy_amount`）再取 `before`，审计 `before` 已是新值 13600.00，旧补贴 15600.00/1.000 丢失 | `sign_confirm.py:147` 把 `before`（含 `store_id/agent_id/sales_id`）移到策略应用及任何订单变更前。`test_resign_audit_before_keeps_legacy_subsidy_and_old_policy`（before=True/1.000/15600.00/pub，after=False/None/13600.00/approval） |

---

## 4. 低危问题（均已修复）

| 编号 | 维度 | 问题与触发 | 修复与验证 |
|---|---|---|---|
| L1 | 2/3 | **畸形 Origin/Referer 触发 500**：CSRF 中间件 `_origin_tuple` 仅把 `urlsplit` 放 try，`parts.port` 对 `http://localhost:3000.evil.example`/`:abc` 抛 `ValueError` → 有会话 Cookie 的写请求 500（fail-closed，不绕过 CSRF，但未认证可稳定触发 5xx/日志噪声） | `middleware.py:57` 把 hostname/port 解析移入 try，非法来源统一 403 `40301`；`test_auth.py` 新增 3 参数用例（origin 两种畸形端口 + referer 畸形）→ 403；live :8000 实测 403 |
| L2 | 6/4 | **银行结算 `branch_id=null` 组 React key 冲突**：`bank-settlements-client.tsx:225` 所有 null 组都用 `"branch-none"`，按 049 分组可有多个不同机构名的 null 组 | 改为 `branch-${branch_id}` / `name-${institution_name}`；与 M4 同批验证；live 数据未直接构造多 null 组，依据分组契约唯一性 + typecheck/lint |
| L3 | 6/只读 | **第二销售人只读复核页仍出现祈使句**：`sales-review-screen.tsx` 顶部摘要仍写「请复核…确认后…」「请确认…确认后…」，与 pill「待报单人复核」矛盾 | 仅 `status=pending && !canConfirm` 改「待报单人复核…」；可确认角色/已确认/已驳回保持原文。浏览器 mock：只读用户 heading 为「待报单人复核」、无主按钮；管理员仍「待您复核」「确认无误×2 + 驳回」 |
| L4 | 1/可访问性 | **销售人分配弹窗必填字段缺关联**：combobox 与比例输入无 `aria-required`/`aria-describedby`，对照 DESIGN「必填带 * 与 aria-required，错误带字段级文案」 | `sales-allocation-dialog.tsx:111/295/407` 补 `aria-required="true"` 与动态 `aria-describedby`（无错指向 `-description`、有错指向 `-error`）；DOM probe 目标存在且读出文案 |
| L5 | 1/FE-03 | **外壳 layout 手写 summary 响应类型**：`serverGet<{ reminder_count: number }>` 与生成类型 `FinanceReminderSummary` 并存，违背“API 类型统一生成”声明（无运行影响） | `layout.tsx` 改用 `import type { FinanceReminderSummary }` 与 `serverGet<FinanceReminderSummary>`；typecheck/build 通过 |

---

## 5. 修复提交记录（按模块）

| 序 | commit | scope | 涉及文件 | 内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `0baa5fa` | api | `backend/app/core/middleware.py`、`backend/tests/test_auth.py` | L1 畸形 Origin/Referer 403 | `test_auth.py -k 'malformed_origin or cross_site_write'` 4 passed；全量 477 passed |
| 2 | `69086c8` | finance | `backend/app/services/finance/{calc,export,writes}.py`、`backend/tests/test_finance_review2_{calc,writes}.py` | M1、M4、M5、M6 财务后端边界/契约 | 新增 7 例；`test_finance*` 40 passed；全量 477 passed |
| 3 | `731c0a8` | finance | `frontend/src/lib/finance/format.ts`、`frontend/src/lib/finance-format.test.ts`、`finance/orders/{detail/payment-drawer,list/*}`、`finance/{finance-ui,reminders/reminders-overview,settlements/*}`、`app/(workspace)/layout.tsx`、`finance/{orders,bank-settlements,employee-settlements}/loading.tsx` | H2、M7–M10、L2、L5 财务前端金额/列表竞态/响应式/类型 | 前端 `typecheck` 0、`test` 100 passed、`lint` 0 error、`build` exit 0；浏览器 DOM 实测 0 越界、route mock 全过 |
| 4 | `3b63f63` | order | `backend/app/schemas/order/requests.py`、`backend/app/services/orders/{common,queries,sales_allocation,attachments,reassignments,commands/create,commands/sign_confirm}.py`、`backend/tests/test_order_review2.py` | H1、M2、M3、M12 订单后端脱敏/越界/重签 | 新增 6 例；订单/角色/销售分配定向 199 passed；全量 477 passed |
| 5 | `4f46242` | order | `frontend/src/components/custom/orders/{sales-allocation-card,sales-allocation-dialog,sales-review-screen}.tsx`、`frontend/src/lib/orders/sales-allocation-post-review.test.ts` | M11、L3、L4 订单前端锁定弹层/只读文案/可访问性 | 新增 3 例；前端 `typecheck`/`test` 100/`lint` 0 error/`build`；浏览器 mock 通过 |
| 6 | 本报告所在 `docs` 提交 | docs | 本报告、`docs/To-do/{046,048,049}`、`docs/evidence/{README,test-output/*}` | 归档口径、审查结论与证据 | 文档 diff 核对；不涉及代码 |

- 未提交改动：无（docs 提交后工作树干净）。`tmp/` 下浏览器脚本、截图、日志、xlsx 等运行产物按约定不入库；`backend/openapi.json` 为忽略的本地中间产物，不入库。
- 审查期间开发库副作用（透明披露）：order 前端探针一次 PUT 未命中 mock 路由，误将演示单 id=73 的第二销售人设为 50%，随即以同一财务账号 PUT 清空恢复为仅报单人 100%；产生 2 条审计（id=307459/307462）及该单 `updated_by/updated_at` 变化，未改其他订单，未清理审计。其余写路径均在独立库/route mock；see §8。

---

## 6. 七维度结论

| 维度 | 结论 | 关键依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ 修复后通过 | 后端 `ruff check`/`format --check`（219 files）；前端 `tsc` 0、`eslint` 0 error（8 个既有 warning）；无新增 `any`/`@ts-ignore`；新增/修改 Pydantic 上限、生成类型与 `layout` 派生类型一致；新测试均按现有 glob 收集 |
| 2 依赖安全与信息防护 | ✅ 高危已修；⚠️ 真实 OSS 未覆盖 | H1 响应脱敏；L1 CSRF 畸形头 403；导出文本强制 `data_type="s"` + XML 非字符清洗；无新增密钥/真实 PII；`pip-audit` 47 包 0 漏洞、`pnpm audit --prod` 无已知漏洞；CORS 仅回显允许源、evil 源预检 400 无 ACAO；⚠️ 未连真实 OSS；未做 OS/容器镜像层扫描 |
| 3 输入校验与权限控制 | ✅ 修复后通过 | 13 个 `/finance/*` 端点全受 `finance.order.view`；046 端点 `order.sales_allocation.update`、`sales-options` 放行；越界 int4/分页不再 500；金额/备注/提醒/导出/销售人/allocation 边界均有 422/404 字段错误；自定义角色写响应脱敏；CSRF 畸形 Origin/Referer 403 |
| 4 数据库交互与性能 | ✅ 已修缺陷 + ⚠️ 性能风险登记 | 行锁/幂等/超付保护/凭证原子写/提醒 advisory lock 复核保持；`list_orders` 超大 offset 不 500；悬空 ids 不下发；无新增 N+1；⚠️ 列表/结算/提醒/导出仍全量内存计算、layout 每导航取 summary，当前 37 单无影响，大数据量为后续优化项；真实多连接压测未做 |
| 5 异常处理与日志 | ✅ 修复后通过 | 越界 int4、超大 page、畸形 Origin、NUL 备注、XML 非字符导致的 500/坏文件已消除；错误体 `code≠0 + 中文 message + fieldErrors` 一致；日志未打印客户 PII；前端筛选失败/404/409 错误态与刷新链路经 mock 验证 |
| 6 契约一致性与可维护性 | ✅ 修复后通过 | OpenAPI/双端生成类型零漂移（sha256 一致）；046/044 权限/路径/字段与实现核对；悬空机构 id 契约统一；M12 审计 before 修正；M10 响应式偏离 048 原 1101 四列断点已记录理由；L5 手写类型清理；无临时脚本/调试码入库 |
| 7 前后端校验一致性 | ✅ 主要链路同口径；⚠️ 见观察项 | 金额（纯数字/规范千分位，两端均拒 `1,2,3`/`1 0 0`、`+`）、备注 trim 后 ≤200 且拒 NUL、提醒天数 1–180、机构/比例/导出 ids/销售人冲突均对齐；历史 Base 无财务字段清单条目，以 049 为口径并标注；尾零/空值等观察项见 §8 |

### 6.1 校验一致性矩阵（本轮涉及/复核字段）

| 字段 / 规则 | 口径来源 | 前端 Zod/内联 | Pydantic / 路由 | Service / DB | 结论 |
|---|---|---|---|---|---|
| 第二销售人 ID `secondary_sales_id` | 字段清单-销售人分配：选填、正整数、非报单人、在职+报单权限 | 下拉候选可选整数；排除/后端口径 | `Field(..., ge=1, le=2_147_483_647)`；extra=forbid | `active_sales_option` 同口径；行锁；DB pair/not_primary 约束 | 一致；越界→422 `fieldErrors.secondary_sales_id`，不再 500 |
| 贡献比例 `contribution_percent` | 0.01–99.99、最多 2 位小数、与销售人同有同无 | `validateContributionPercent` 基点整数；配对必填 | `Decimal(ge=.01,le=99.99,max_digits=5,decimal_places=2)`；配对挂字段 validator | `100−比例` 派生；DB CHECK；行锁 | 一致；`"30.000"` 尾零被接受（数值正确，观察项）；半套→422 `contribution_percent` |
| 路径/筛选订单 ID、附件 ID、改派 ID、`approval_bank_branch_id` | PostgreSQL int4 / 404/422 语义 | 路由/页面仅传合法 id | `secondary_sales_id`/`approval_bank_branch_id` 加 `le=int4`；筛选 int 未限上限 | `is_valid_db_id` 守卫所有查询/写入入口；越界筛选空结果；超大 page 空页 | 一致；越界→404（或 422 字段错误/空结果），0 个 5xx |
| 付款金额 `amount` | 049 §5.6/048 §4.3：必填、>0、≤2 位小数、≤未付、最多 12 位整数 | `sanitizeAmountInput`+`checkAmount`：普通小数或规范千分位，`>0`/≤未付/格式错误行内；拒负数（格式文案） | `Form(str)`；`_AMOUNT_RE` 同分组规则，`-?`（负数→“需大于0”），≤`999999999999.99` | `_parse_amount` q2；≤未付；行锁；Numeric(14,2) | 数值口径一致；负数提示文案前后略异（前端格式提示/后端“需大于0”，观察项）；`1,2,3`/`1 0 0`/`+` 均拒绝 |
| 备注 `remark` | 049 §5.5/5.6：选填、trim、≤200 | `maxLength=200`、trim 后提交；>200 行内 | `Form()`，由 Service trim/校验（无原始长度预拒） | `_clean_remark` trim、>200→422 `remark`；NUL→422 `remark` | 一致；`199字+2空格` 合法；201 字/NUL 422 |
| 提醒天数 `employee_*_days` / `branches[].days` | 049 §5.11：必填 int 1–180 | 仅数字最多 3 位；1–180 行内；步进夹紧 | `_clean_days` 拒 bool/float/str/越界→422 对应键 | DB CHECK 1–180 | 一致（规格允许的粘贴过滤仍见观察项） |
| 提醒机构 `branches` | 049 §5.11：≤200、机构存在、days 1–180、重复→`branches` | 下拉只列现存机构；逐项提交全部机构 | `branches` 上限 200/类型/branch_id int4；元素未知键忽略（兼容 GET 回传） | 存在性/重复校验→422 `branches`；upsert | 一致；沿用 049 §10.2 #8「GET branches 原样 PUT 成功」；`branches:null` 视为 []（观察项） |
| 导出 `ids` | 049 §5.7：逗号正整数、去重、不存在 422 | 已选 ids 拼接；空勾选禁用 | `Query(str)`；`_parse_ids` [1-9]\d* 且 ≤10 位 | 不存在→422 `42254 fieldErrors.ids`；超 10 位→422 | 一致；`_parse_ids` `\d` 允许 Unicode 数字（极罕见，观察项） |
| 销售人变更 `sales_id`（重签） | 046/字段清单：报单人 ≠ 第二销售人 | 签单表单映射 `sales_id`→`sales` | `OrderSignConfirm.sales_id` 经 resolver | `sign_confirm` 冲突前置校验→422 `fieldErrors.sales_id` | 一致；不再落 IntegrityError 误报 409 |
| 分配维护时机 | 046：已签单至锁定前；取消不可 | `salesAllocationEditBlock` 同条件 | 锁定 40930；未签单/取消 40930 | 行锁；`order_no`+取消判断 | 一致；改派回 `sign` 中间态是否可维护规格未明，保留现状并登记（观察项） |

---

## 7. 验证证据索引

| 范围 | 命令 / 场景 | 结果 | 证据 |
|---|---|---|---|
| 后端全量（独立库 `jiankesh_review_final`） | `pytest -q` | **477 passed, 1 skipped, 1 warning**（395.43s；skip 为既有 OSS 条件用例） | `test-output/20261216-review-round2-backend.txt` |
| 后端 lint/format | `.venv/bin/ruff check .` / `ruff format --check .` | All checks passed / 219 files already formatted | 同上 |
| 前端类型/单测/lint | `pnpm typecheck && pnpm test && pnpm lint` | tsc 0；**100 passed / 0 failed**；0 error / 8 既有 warning | `test-output/20261216-review-round2-frontend.txt` |
| 前端构建 | `NEXT_TELEMETRY_DISABLED=1 pnpm build` | exit 0；38 静态页；含全部 finance/orders/sales 路由 | 同上 |
| 小程序 | `cd miniapp && pnpm typecheck` | exit 0 | `test-output/20261216-review-round2-miniapp.txt` |
| API 类型无漂移 | 重新导出 OpenAPI → `pnpm gen:api`（frontend/miniapp） | `git status` 无生成物变更；两文件 sha256 一致 | `test-output/20261216-review-round2-gen-api.txt` |
| 真实运行态只读烟测 | `node tmp/review-g/post-fix/smoke.mjs`（Next 3000 + FastAPI 8000 + PG 5433） | **89/89 PASS**；9 路由、页面/API 对平、非法财务 ID 404；R1 历史中间态仍存在（见 §8） | `test-output/20261216-review-round2-browser.txt` |
| 独立浏览器探针（tmp，不入库） | 财务订单/结算/提醒只读+mock；销售人分配弹窗；第二销售人只读；管理员代确认；响应式宽度扫描 | fin-fe-orders：全选/半选/竞态/分页回退/导出门禁/付款 422/回款 409/导出失败等通过；fin-fe-shell：**67/67 PASS** + 宽度扫描 0 overflow；lead：orders/bank/employee/reminders @1101/1150/1200/1280/1366/1380/1440 `bad=[]`；order-fe-miniapp：409 关闭弹层、422/403、只读文案与管理员入口通过 | `tmp/`（gitignore） |
| 独立审查探针（tmp，不入库） | `tmp/adversarial/`：冻结 HEAD `4f46242` 上越界矩阵、full probe、OpenAPI/迁移/权限/审计/422 契约、`pip-audit`/`pnpm audit`、测试诚信复核 | **1454 PASS / 0 FAIL（6 tests passed）**；越界矩阵 **28 例 0 个 5xx**；原 3 项 500 全部转 403/404/422；0025/0026 真实升级链（含既有种子角色/历史行）通过；无测试弱化/跳过新增；`pip-audit` 0、`pnpm audit --prod` 无已知漏洞 | `tmp/adversarial/`（未入库） |

### 7.1 测试诚信与数据合规

- 既有测试修改仅限需求口径同步：`test_roles.py` 权限计数 50→55/41→42、`test_banks.py`/`test_bank_policies.py` 044 文案、`test_auth.py` 仅新增 3 条 CSRF 参数用例；本轮新增 16 条后端（`test_finance_review2_calc.py` 4、`test_finance_review2_writes.py` 3、`test_order_review2.py` 6、`test_auth.py` 3）与 8 条前端（`finance-format.test.ts` 5、`sales-allocation-post-review.test.ts` 3）；未删除/跳过用例，未放宽/删除关键断言；1 个 skip 为既有需真实 OSS 环境的 `test_attachment_oss_integration`。
- 新增测试/证据/文档均为虚构数据；diff 新增行未发现真实密钥、真实客户 PII 或 `.env` 内容；`backend/openapi.json` 为 ignored 中间产物，未入库。

---

## 8. 未提交/未覆盖/观察项（不阻塞本轮修复提交）

1. **改派回 `sign` 后维护销售人分配（待业务确认）**：目前 `order_no` 仍保留且仅按“未签单/取消”拦截，因此改派待重签窗口仍允许财务改分配；046/字段清单未明确该中间态，前后端当前一致，未扩大改动。开发库 `JK2026121022` 的 R1 改派重签中间态依旧（页面 17000.00 vs 锁定旧值 20600.00），只读烟测确认 `R1still=true`；重签提交后按新单清空历史补贴并重算，已有测试覆盖。
2. **贡献比例尾零宽容**：`"30.000"`/`"30.0000"` 经 Pydantic 尾零归一后落库 30.00；数值/约束正确，前端按 2 位校验，属平台一致行为，保留为观察项。
3. **提醒机构空值/多余键兼容**：`branches:null` 当 `[]`；`branches[]` 多余键忽略——后者是 049 §10.2 #8「按 GET 的 branches 原样保存成功」所需，非缺陷。
4. **提醒天数输入按规格清洗**：048 §4.6 明文「仅允许数字、最多 3 位」；实测粘贴 `-60→60`、`1.5→15`、`1800→180` 属规格内过滤，不改实现，仅提示录入风险。
5. **其他低优先观察**：`_parse_ids` 的 `\d` 可匹配 Unicode 数字（如 `1٢`→12）；`fetchAllFilteredItems` 50 页上限在 >5000 单时静默只选前 5000；销售复核页 tabs 无方向键 roving tabindex、批量弹窗成功后 opener 卸载导致焦点回 body、付款负数提示前后端文案略异、`FinanceMeter` progressbar 缺 aria-label；>5000/真实 OSS/真实并发/微信真机未覆盖。均不阻塞本次最小修复。
6. **环境与边界限制**：未连接真实阿里云 OSS 桶；未做 OS/容器镜像层 CVE 扫描（应用依赖已由 `pip-audit`/`pnpm audit` 覆盖）；未做真实多连接并发事务压测（行锁/线程并发首保存/顺序重复请求已测）；小程序仅 typecheck+静态/代码路径核对，未在微信开发者工具或真机运行；浏览器写操作主要用 route mock，真实写路径由隔离库 pytest 覆盖；开发库误写/恢复见 §5 披露。
