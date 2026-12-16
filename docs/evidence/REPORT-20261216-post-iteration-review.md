# 迭代后全维度代码审查报告（2026-12-16，最近 12 小时提交）

- **审查范围**：`main` 上 `git log --since="12 hours ago"` 共 **26 个提交**（2026-12-16 10:34:56–17:01:36 +08:00），基线 `f1e5197`，审查开始时 `HEAD=dded8fd`、工作树干净。`git diff --stat f1e5197..HEAD`：205 个文件、+27,619 / −2,397（含 3 个设计稿 HTML 与生成类型；其中生成类型 `frontend/src/types/api.ts` / `miniapp/types/api.d.ts` 各 +2,356/−705，均为 `gen-api` 生成，未手改）。
  - **046 第二销售人与贡献比例**（order）：`ff600bd`、`07e1468`、`c677f1c`、`4b5ae6d`、`e0bc8e5`。
  - **044 取消员工端对公补贴**（bank / order / miniapp / docs）：`0ba3295`、`5754e7c`、`e0c9c4e`、`f831a7e`、`3d26818`、`fc9914e`、`2300f81`。
  - **048/049 财务订单模块**（finance：后端 13 端点/5 表/迁移 0026、PC 6 路由、导出、提醒、结算）：`c3880ba`、`c157951`、`62fd62b`、`171e1f0`、`a47f30e`、`c51a5e2`、`136cc1d`、`b79a060`、`6dc78db`、`b3d4c85`、`2005bd8`、`f8dca9d`、`c1963b2`、`dded8fd`。
- **审查依据**：`.agents/skills/post-iteration-review/SKILL.md`、`AGENTS.md`、`docs/To-do/{044,045,046,047,048,049}-*.md`、`docs/Base/业务规范.md` / `项目基础信息.md` / 相关字段清单、`DESIGN.md`、`docs/evidence/REPORT-20261216-{044,046,048}-*.md`。
- **方法**：按 7 维度逐项审查（类型、依赖安全、输入校验与权限、数据库与性能、异常与日志、契约、前后端校验一致性），并对高风险链路（签单/放款销售政策计算、财务应收应付/垫付/收付款/提醒/导出、第二销售人可见性与权限、员工端补贴移除→放款兼容）追踪 Router→Service→Model 与 Zod/内联→Pydantic→Service→DB 全链路。所有确认缺陷均以独立测试库/只读接口/真实浏览器（只读 + route mock）复现后再修复回归。
- **环境**：本地 Next dev `3000`、FastAPI `8000`、PostgreSQL `5433`（开发库仅只读/mock，未写入）；后端测试使用独立库（`jiankesh_review_*`），不触碰开发库与共享测试库；测试/演示数据均为假数据。

---

## 1. 总体结论

- 26 个提交中确认 **5 项高危缺陷**（导出公式注入、取消垫付补贴可造成已付超应付、签单预估与落库舍入口径不一致、新权限角色授予失败/影子权限落库、运营/管理员业务确认入口回归）与 **31 项中低危问题**，**全部已最小化修复并回归验证**，无未修复的高危项。
- 修复按功能模块分 5 个代码/测试提交落地（`finance` 后端、`finance` 前端、`order`、`bank`、`order` 回归测试），文档与证据随本报告提交；提交后工作树干净。
- 最终基线（修复后）：后端 **`pytest -q` 461 passed / 1 skipped**（原 426 + 35 条审查回归），`ruff check .` 通过、`ruff format --check .` 216 files；前端 `pnpm typecheck` 0 错、`pnpm lint` 0 error（8 个既有 warning）、`pnpm test` **92 passed**、`pnpm build` exit 0；小程序 `pnpm typecheck` 0 错；重新导出 OpenAPI 并重新生成双端类型后 **NO_DRIFT**（`backend/openapi.json` 仍为忽略的中间产物）；真实浏览器修复后复验 **6/6 项通过**（9 路由 89/89、非法 ID 404、详情/提醒外壳同步、管理员业务确认、政策抽屉布局）。
- 校验一致性矩阵见 §4；完整证据索引见 §6。

---

## 2. 高危缺陷（均已修复）

> 级别按 skill 判定：数据完整性/安全/崩溃/严重功能退化，以及金额口径错位。以下每项均附可复现触发与回归证据。

### H1｜高危（安全 · 维度 2 依赖安全与信息防护）｜Excel 导出公式注入
- **位置**：`backend/app/services/finance/export.py`（修复前 `_row_values`/`build_workbook` 将客户姓名、销售人、机构名、订单号、成本备注等原样写入 openpyxl）。
- **触发/复现**：`customer_name="=1+1"`、`sales_name="=2+2"`、`cost_note="=HYPERLINK(...)"` 可经签单确认正常入库（`OrderSignConfirm.customer_name` 仅长度 2–50，`cost_note` 仅 ≤200）。导出 21 列 `.xlsx` 后，openpyxl 默认把 `=` 开头字符串写成公式单元格（实测 `data_type=="f"`）；财务打开导出文件时公式会被 Excel 执行（可构造 WEBSERVICE/DDE/钓鱼链接外带数据）。
- **影响**：导出文件成为公式注入载体，财务/管理员打开即可能执行；属安全漏洞（高危）。
- **修复**：[`export.py:96`](../../backend/app/services/finance/export.py)、[`export.py:138`](../../backend/app/services/finance/export.py)、[`export.py:169`](../../backend/app/services/finance/export.py) 所有字符串单元格写入后强制 `cell.data_type="s"`（文本），不再被解析为公式；数值列仍为数值、日期仍为文本、表头/列宽/冻结不变。
- **回归**：`backend/tests/test_finance_review_writes.py::test_review_export_formula_like_text_stays_text`（`=1+1`/`=HYPERLINK(...)` 读回 `data_type=="s"` 且值原样）；既有导出测试通过。

### H2｜高危（数据完整性 · 维度 4/6）｜取消垫付补贴可造成「已付 > 应付」
- **位置**：`backend/app/services/finance/writes.py::update_advance_subsidy`（修复前仅判断 `disbursed and payable_out <= 0`）。
- **触发/复现**：已放款且已标记垫付订单：`payable_total=9050.00`、已付 `8500.00`、未付 `550.00>0`。`POST /finance/orders/advance-subsidy {"mode":"unmark","ids":[id]}` 修复前返回 200 `changed_count=1`，落成 `payable_total=8225.00 / payable_paid=8500.00 / payable_out=0.00`，**已付超过应付 275.00**；破坏「付款不得超过未付余额」不变式并绕过 D4「已付清不可变更垫付补贴」。
- **影响**：员工应付为负剩余/已超付，KPI 与结算数据失真；后续付款/结算以错误余额运行。
- **修复**：[`writes.py:211`](../../backend/app/services/finance/writes.py) 在取消前按「取消后应付 = 当前应付 − 垫付补贴」校验：`not target and payable_paid > payable_total − advance_subsidy_amount` 时跳过不变更，`skipped.reason="取消后员工应付将低于已付积分，不可取消垫付补贴"`（[`writes.py:69`](../../backend/app/services/finance/writes.py)），不写字段/不写审计；已付恰等于取消后应付时允许取消，正常 mark/unmark 不受影响。
- **回归**：`test_finance_review_writes.py::{test_review_unmark_overpay_is_skipped_without_mutation, test_review_unmark_boundary_and_normal_mark_unmark_still_work}`。

### H3｜高危（金额口径错位 · 维度 6/7）｜签单预估与签单落库销售政策合计舍入口径不一致
- **位置**：`backend/app/services/finance/calc_items.py::_sign_estimate`。
- **触发/复现**：签单落库 `sales_policy._compute_policy_total` 是「原始分项求和后一次舍入」，而修复前 `_sign_estimate` 先对 stage/special 逐项 `q2` 再与未舍入 base/legacy 相加后 `q2`。构造可达边界（当前政策校验允许 1 位小数费率/比例）：商贷 `2,800,000.08`、对公 `2.5‰` + 阶段 ratio `30.0‰` + 特别 ratio `30.0‰`：`7000.0002 + 84000.0024 + 84000.0024 = 175000.005 → 175000.01`，修复前详情返回 `sign_estimate_total=175000.00`、`recalc_delta=0.01`（无基数变化却显示「重算增加 0.01」）；另一基准 `2,800,014.00` 亦差 0.01。
- **影响**：详情「签单预估 → 放款重算」出现虚假差额，与签单落库金额/财务口径不一致（C3 同一指标两套算法）。
- **修复**：[`calc_items.py:119`](../../backend/app/services/finance/calc_items.py) 新增 `_raw_policy_component`；[`calc_items.py:186`](../../backend/app/services/finance/calc_items.py) `_sign_estimate` 将 base、legacy、stage、special 原始值求和后一次 `q2`，与签单落库算法完全一致；`policy_component` 仍用于应收/应付构成逐项 2 位舍入（049 §4.2/4.3 要求）。
- **回归**：`test_finance_review_calc.py::test_sign_estimate_rounds_once_like_sign_time_locked_amount`（175000.01/0.00、8680.04/−310.04、旧单历史补贴组合 `11480.06/−410.06`、固定金额基准 `8350.00/8225.00/−125.00`）。

### H4｜高危（功能/权限契约 · 维度 3/6）｜新权限 `order.sales_allocation.update` 无法授予自定义角色，且后端落库不可授予影子键
- **位置**：`frontend/src/components/custom/roles/permission-matrix.tsx`；`backend/app/services/roles/common.py::_validate_granted_keys`；`backend/app/core/business_permissions.py`（销售人分配资源仅开放 `update`，无 `view`）。
- **触发/复现**：
  1. 管理员在角色矩阵勾选「销售人分配 编辑」：旧前端无条件联动添加 `order.sales_allocation.view`；后端 `_validate_granted_keys` 以「不适用键」422 `权限键不合法：order.sales_allocation.view`，页面只提示「保存失败」。046 要求「可由管理员授予自定义角色」实际不可用。
  2. 直接提交 `["order.sales_allocation.update"]` 时，后端在 unknown 校验后又无条件补 `${resource}.view`，把不可授予的 `order.sales_allocation.view` 写入 `role_permissions` 并随登录权限下发（权限矩阵出现幽灵键）。
- **影响**：新权限无法下放自定义角色；权限表/矩阵出现不可授予键，权限口径失真。
- **修复**：[`permission-matrix.tsx:59`](../../frontend/src/components/custom/roles/permission-matrix.tsx)、[`permission-matrix.tsx:145`](../../frontend/src/components/custom/roles/permission-matrix.tsx) 仅当该资源存在可授予 `view` 时才自动补；[`roles/common.py:136`](../../backend/app/services/roles/common.py) 仅当 `f"{resource}.view" in APPLICABLE_KEYS` 时才补齐；常规资源联动保持不变。
- **回归**：`test_sales_allocation_review.py::test_custom_role_can_be_granted_sales_allocation_update`（仅保存 update+appointment.view、落库无 `.view`、旧请求含 `.view` 仍 422、获权用户可读 `sales-options` 并 PUT 分配）；浏览器拦截 PUT 8/8 PASS（payload 含 update、不含 `.view`）。

### H5｜高危（功能回归 · 维度 3/6）｜运营/管理员（具备 `order.case.update`）PC 端看不到业务确认入口
- **位置**：`frontend/src/components/custom/orders/orders-table.tsx`、`order-detail-screen.tsx`、`sales-orders-list.tsx`、`sales-review-screen.tsx`（07e1468 将入口改为强制 `order.salesId === currentUserId`）。
- **触发/复现**：后端 `business_confirm_order` 口径为「报单人本人或 `order.case.update` 持有人」；管理员（id=52，具备 `order.case.update=true` + `order.appointment.update=true`，非报单人）打开真实 `approval/approved/pending` 订单（如 id=128 / `JK2026121019`）修复前详情/复核页无名册「去确认」、无「确认无误/驳回」按钮，与后端权限不一致；046 要求「写资格仍只认报单人或明确办理权限」。
- **影响**：运营/管理员无法在 PC 代报单人业务确认/驳回，订单流程被卡住（第二销售人本来无该权限，应继续隐藏）。
- **修复**：新增纯函数 `canAccessBusinessConfirm`（[`sales-allocation.ts:74`](../../frontend/src/lib/orders/sales-allocation.ts)）：`canConfirm && ((已登录且是报单人) || canUpdate)`；4 处入口统一接入；`/sales/orders/page.tsx` 与 `/sales/orders/[orderKey]/page.tsx` 传入 `order.case.update` 权限。第二销售人（无 `order.case.update` 且非报单人）仍全部隐藏。
- **回归**：`test_sales_allocation_review.py::test_admin_with_case_update_can_still_business_confirm_others_order`；前端 `sales-allocation-review.test.ts`（5 条）；修复后真实浏览器管理员 10/10 PASS（详情/复核页入口可见可点），纯销售第二销售人 route mock 9/9 PASS（0 写入口）。

---

## 3. 中低危问题（按模块，均已修复）

> 级别：M=中低危（含中/低），均已在对应提交中修复并有回归/复验；括号内为受影响维度。

### 3.1 finance 后端

| 编号 | 问题与触发场景 | 影响 | 修复位置与验证 |
|---|---|---|---|
| M1（4/6） | 悬空 `branch_id` 的历史订单仍读取孤立的 `finance_branch_reminder_settings` 自定义天数（先保存机构天数再删机构，订单到期日仍按旧自定义天数），与 049 §10.2 #8「悬空机构按默认 90 天、不提供单独覆盖」矛盾 | 到期日/提醒队列与提醒设置页不一致 | [`calc.py:279`](../../backend/app/services/finance/calc.py)：仅 `branch_id in ctx.branches` 才读设置，否则默认 90；`test_finance_review_calc.py::test_dangling_branch_uses_default_days_instead_of_orphan_setting` |
| M2（3/5） | 路径 `{finance_order_id}`（详情/详情导出/回款/付款）与 `advance-subsidy.ids` 为越界 int4（如 `2147483648`）触发 psycopg `NumericValueOutOfRange` → 500 `{"code":50000}`；`reminders/settings.branches[].branch_id=10^30` 同类 500 | 错误契约被破坏、日志噪声 | [`common.py:70`](../../backend/app/services/finance/common.py) `_ensure_order_id_range` 于 `load_one_computed`/`finance_order_or_404` 入口守卫→404 `40401`；[`finance_requests.py:78`](../../backend/app/schemas/finance_requests.py) branch_id 越界→422 「机构不存在」；[`writes.py:165`](../../backend/app/services/finance/writes.py) advance ids 越界→404；`test_finance_review_calc.py::test_db_id_bounds_return_404_or_422_not_500`、`test_finance_review_writes.py::test_review_advance_subsidy_out_of_range_ids_return_404` |
| M3（3/5） | 导出 `scope=selected&ids=` 单个 token 为 5000 位 `9` 时正则放行、`int(value)` 抛 Python 3.12 `ValueError: Exceeds the limit (4300 digits)` → 500 | 恶意/异常参数导致 500 | [`export.py:180`](../../backend/app/services/finance/export.py)、[`export.py:193`](../../backend/app/services/finance/export.py)：token >10 位数字→422 `42254`「导出订单参数不正确」；10 位但 >int32/不存在仍 422「包含不存在的财务订单」；`test_review_export_selected_ids_rejects_overlong_tokens` |
| M4（7） | 回款/付款 `remark` 路由 `Form(max_length=200)` 按**原始长度**先拒，199 字 + 2 空格（trim 后 199 合法）被 422 误拒，且 Service `_clean_remark` 的 42253 分支 HTTP 不可达；与 049 §5.5/5.6「trim，max 200」不一致 | 合法输入被误拒、错误码不一致 | [`routes/finance.py:175`](../../backend/app/api/routes/finance.py)、[`:203`](../../backend/app/api/routes/finance.py) 改 `Form()`，统一由 Service trim 后判 200（超长 422 `42253 fieldErrors.remark`）；`test_remark_trims_before_max_200_check` |
| M5（1/6） | 历史遗留单 `sales_policy_side IS NULL`（开发库 17 张）在同一详情中基础项名「对私基础积分」（`_payable_items` 把非 pub 一律当对私）而政策文案「对公 0‰」（`build_policy_text` 仅 pri 为对私） | 同一响应自相矛盾，误导对账 | [`calc_items.py:210`](../../backend/app/services/finance/calc_items.py) 统一为仅 `pri` 对私、其余/缺失对公；`test_legacy_order_without_sales_policy_side_has_consistent_labels` |
| M6（5/6） | 客户姓名/备注含 XML 1.0 非法控制字符（如 `\x0b`、`\x07`，PG 可存、Pydantic 仅长度校验）时 openpyxl 抛 `IllegalCharacterError` → 500 | 导出不可用、无文件无审计 | [`export.py:96`](../../backend/app/services/finance/export.py)、[`export.py:138`](../../backend/app/services/finance/export.py) 写入前清除 `\x00-\x08\x0b\x0c\x0e-\x1f`；`test_review_export_strips_xml_illegal_control_chars` |
| M7（4） | 首次保存提醒规则时 `finance_settings` 尚无行，`SELECT ... FOR UPDATE` 无法互斥两个并发 INSERT → 一方唯一键冲突 500 | 并发首次保存失败 | [`reminders.py:208`](../../backend/app/services/finance/reminders.py) 保存前事务级 `pg_advisory_xact_lock` 串行化；`test_review_reminder_settings_concurrent_first_save_is_serialized`（双线程 ×5 稳定） |
| M8（4/5） | `create_receipt`/`create_payment` 先落凭证再取号，取号/序列异常时已写文件成为无 DB 记录的孤儿凭证 | 存储泄漏、对账噪声 | [`writes.py:332`](../../backend/app/services/finance/writes.py)、[`:451`](../../backend/app/services/finance/writes.py) 取号移入 try 且先于落盘；失败统一回滚并清理；`test_review_voucher_not_orphaned_when_id_allocation_fails`、`test_review_voucher_cleaned_when_write_fails_after_store` |
| M9（4/5） | 本地凭证 `path.write_bytes` 直接写最终文件，磁盘/写入中断残留部分文件（503 后仍存在无引用文件） | 孤儿/损坏凭证文件 | [`storage.py:171`](../../backend/app/services/finance/storage.py) 临时文件 + `temp.replace(path)` 原子落位，失败清理临时文件；`test_review_local_voucher_write_is_atomic_and_cleans_partial_file` |
| M10（3/7） | 合法长文件名（122 字符 `…pdf`）清洗后被 `[:120]` 截断成 `.p`，扩展名丢失被 422 误拒 | 合法凭证无法上传 | [`storage.py:68`](../../backend/app/services/finance/storage.py) 超长时保留扩展名截断 stem，总长 ≤120；`test_review_long_voucher_filename_keeps_extension` |
| M11（1） | `reminders._settings_response(data, calcs)` 的 `data` 参数缺类型注解（BE-06） | 可维护性 | [`reminders.py:67`](../../backend/app/services/finance/reminders.py) 补 `FinanceData` 注解；`roles`/服务全函数注解扫描通过 |

### 3.2 finance 前端（PC）

| 编号 | 问题与触发场景 | 影响 | 修复位置与验证 |
|---|---|---|---|
| M12（5/6） | 总览表头「全选当前筛选」`toggleAll` await 跨页拉取期间切换页签/筛选/搜索/清空选择，旧筛选快照回来仍写入 `selectedMap`（Playwright 延迟 1.8s 复现：切到待放款后批量栏出现「已选 30 单 / 329,050.00」，含非待放款单） | 误操作旧筛选订单、违反「筛选/页签/搜索变化清空勾选」 | [`use-orders-list.ts:99`](../../frontend/src/components/custom/finance/orders/list/use-orders-list.ts)、[`:273`](../../frontend/src/components/custom/finance/orders/list/use-orders-list.ts) `selectionEpochRef` + `clearSelection` 覆盖所有清空路径与卸载；probe B/F/G 通过 |
| M13（7） | 后端 `advance-subsidy` 单次最多 500 ids；全选可收集最多 5000 个可处理 ID 一次提交 → >500 单批量必 422，048「全选当前筛选结果」不可用 | 大批量筛选全选失效 | [`order-list-helpers.ts:102`](../../frontend/src/components/custom/finance/orders/list/order-list-helpers.ts) `runFinanceAdvanceBatches` 按 500 顺序分批并聚合 changed/skipped/delta；[`use-orders-list.ts:332`](../../frontend/src/components/custom/finance/orders/list/use-orders-list.ts) 后续批次失败刷新列表/外壳并提示已生效批次；probe6（501 单 `[500,1]` + 第二批失败）通过，后端 501→422 语义保持 |
| M14（5/6） | 详情登记回款/付款成功或 409 刷新后未 `router.refresh()`，顶栏铃铛/侧栏到期提醒角标仍为旧数；与列表批量垫付已有刷新不一致 | 同页结算后提醒计数滞后，可能漏处理 | [`finance-order-detail-client.tsx:48`](../../frontend/src/components/custom/finance/orders/detail/finance-order-detail-client.tsx)、[`:81`](../../frontend/src/components/custom/finance/orders/detail/finance-order-detail-client.tsx) 成功后及 409 刷新后 `router.refresh()`；浏览器 post-fix mock：付款成功后出现 `GET /finance/orders/48?_rsc=`（rsc:1, 200） |
| M15（5/6） | 到期提醒保存/重试成功后未 `router.refresh()`，主区显示新提醒数但顶栏铃铛/侧栏角标仍旧（同页保存唯一写操作） | 计数不同步，用户误以为保存未生效 | [`reminders-client.tsx:71`](../../frontend/src/components/custom/finance/reminders/reminders-client.tsx)、[`:94`](../../frontend/src/components/custom/finance/reminders/reminders-client.tsx) 成功与重试后刷新；post-fix mock：保存后出现 `GET /finance/reminders?_rsc=` |
| M16（5/7） | 并发超付时后端按行锁最新余额返回 422 `fieldErrors.amount`，修复前抽屉仅在 409 时刷新：界面同时显示旧未付 12,000.00、错误提示「不能超过 3,000.00」与旧结果提示「还有 7,000.00」，确认按钮仍可反复点 | 余额/提示矛盾，可重复提交超付 | [`payment-drawer.tsx`](../../frontend/src/components/custom/finance/orders/detail/payment-drawer.tsx) 409 或 `mapped.amount` 时 `onRefresh()`，`errors.amount` 存在时隐藏结果提示并禁用提交；probe C 通过（GET 1 次、摘要 3,000、按钮 disabled），编辑金额清除错误恢复 |
| M17（7） | 金额输入清洗 `replace(/[^\d.]/g,"")` 静默改写：`-100`→`100`、`+100`→`100`、`100.999`→`100.99`，无错误，后端无从拦截负数/超精度 | 用户粘贴负数/超精度时被静默改成另一笔金额，存在记错账风险 | [`format.ts:105`](../../frontend/src/lib/finance/format.ts) 仅保留数字/小数点/正负号（含全角），不截断、不吞号；格式/正数/≤未付由 `checkAmount` 明确报错并禁用提交；probe2 E 通过（`-100`/`+100`/`100.999` 原样报错，`¥1,000.50` 正常） |
| M18（1） | 详情/抽屉共 11 处 `text-[11px]`、1 处 `text-[15px]`，违反 DESIGN.md「任何端不低于 12px」「桌面字号只取 12/13/14/16/18/24/32 七档」 | 低于设计底线，可读性下降 | 11 处→`text-[12px]`、cost 卡标题→`text-[16px]`（`bank-card/cost-card/export-drawer/payable-card/payment-drawer/receipt-drawer/shared`）；probe4：列表/详情/抽屉叶子文本 `<12px` 为 `[]` |
| M19（3/6） | `/finance/orders/2147483648` 等越界 int4 id：前端 `Number.isSafeInteger` 放行 → 请求后端 500 → 页面显示「加载失败 · 重试」；与 048「不存在→404 提示」不符 | 非法链接显示可重试错误而非 404 文案 | [`[id]/page.tsx:24`](<../../frontend/src/app/(workspace)/finance/orders/[id]/page.tsx>)、[`:29`](<../../frontend/src/app/(workspace)/finance/orders/[id]/page.tsx>) 加 `MAX_FINANCE_ORDER_ID`；浏览器 post-fix：`2147483648/99999999999/999999` 均显示「财务订单不存在」；后端 404 见 M2 |
| M20（1/6） | `frontend/src/lib/api/finance.ts` 手写 `FinanceReceiptInput`/`FinancePaymentInput`/筛选枚举/导出 scope，而 OpenAPI 已生成对应类型（违反 FE-03/C1，未来漂移风险） | 契约漂移风险 | [`finance.ts:9`](../../frontend/src/lib/api/finance.ts)、[`:73`](../../frontend/src/lib/api/finance.ts)、[`:139`](../../frontend/src/lib/api/finance.ts) 从 `components["schemas"]` 的 multipart Body 与 path query 派生，仅把 `voucher` 占位替换为 `File`；typecheck 通过 |
| M21（6） | 员工结算有未付=0 且无待放款的员工组时，到期提醒列显示「无逾期」而非 048 §4.5 规则「已全部付清 / 无逾期」（后端 049 `due_main` 统一「无逾期」） | 设计稿规则缺失、文案不一致 | [`employee-settlements-client.tsx:233`](../../frontend/src/components/custom/finance/settlements/employee-settlements-client.tsx)、[`:302`](../../frontend/src/components/custom/finance/settlements/employee-settlements-client.tsx) `allPaid` 判断；不改 049 的 `due_main` 契约；开发库无该数据组合，标记覆盖限制，typecheck/lint 通过 |

### 3.3 order（046 第二销售人与贡献比例）

| 编号 | 问题与触发场景 | 影响 | 修复位置与验证 |
|---|---|---|---|
| M22（7/6） | `OrderSalesAllocationUpdate` 用 `@model_validator(mode="after")` 做半套配对校验，422 的 `loc` 只有 `("body",)`，`fieldErrors={}`、`detail.loc=[]`；`{"secondary_sales_id":null,"contribution_percent":"30.00"}` 无法定位到控件，违反字段清单 §2/046 §6 验收 #2 | 字段错误不可定位、验收不满足 | [`requests.py:236`](../../backend/app/schemas/order/requests.py) 改为 `contribution_percent` 的 `field_validator`，读取 `info.data` 配对；`test_pair_mismatch_returns_field_errors_without_writing`、`test_missing_and_extra_fields_map_to_controls` |
| M23（2/3） | 销售视图订单关键词搜索直接对 `customer_name` 做 ILIKE：第二销售人在详情只能看到脱敏姓名（如「测**」），却可用完整客户姓名搜索并命中协作单（实测修复前 `total=1`） | 可逐字枚举/确认被脱敏客户姓名，绕过 C2 脱敏视图 | [`queries.py:98`](../../backend/app/services/orders/queries.py)、[`:114`](../../backend/app/services/orders/queries.py) `sales_view` 下仅报单人本人可匹配 `customer_name`；第二销售人协作单仅匹配单号/预约号/对接人/经纪人；报单人及财务全量搜索不变；`test_second_sales_cannot_probe_masked_customer_name_via_keyword` |
| M24（5） | `sales-allocation-dialog` 清除确认态只渲染摘要，不渲染错误；`applyServerError` 写入 `errors.general`，409 锁定/403/500 时无任何反馈（route mock 实测 `alert=[]`） | 清除失败用户无提示，反复点击 | [`sales-allocation-dialog.tsx:256`](../../frontend/src/components/custom/orders/sales-allocation-dialog.tsx) 确认态补 `errors.general` `role="alert"`；浏览器 mock 5/5 PASS |
| M25（6/UX） | 无确认权限的第二销售人进入 `/sales/orders/<key>` 时，顶部/当前状态仍显示「待您复核」及「待您复核…」正文，误导为本人需处理 | 只读用户被误导 | [`sales-review-screen.tsx`](../../frontend/src/components/custom/orders/sales-review-screen.tsx) 按 `canConfirm` 显示「待报单人复核」；真实浏览器第二销售人 route mock 9/9 PASS |
| M26（6） | `docs/To-do/046` §6 写 `PUT /api/v1/orders/{order_id}/sales-contribution`，实际路由/OpenAPI/生成类型/证据均为 `/sales-allocation` | 文档与契约漂移 | 修正 [`046-按揭订单第二销售人与贡献比例.md:63`](../To-do/046-按揭订单第二销售人与贡献比例.md) 为 `/sales-allocation` |

### 3.4 bank（044 取消员工端对公补贴）

| 编号 | 问题与触发场景 | 影响 | 修复位置与验证 |
|---|---|---|---|
| M27（6/UI） | 员工端 `RATE_FIELDS` 删除 `sub_rate` 后，档位编辑器员工端网格仍 `grid-cols-3`，实际仅 2 子项，右侧空 1/3（实测 3 列 176px×3、children=2） | 版式错位，误以为漏字段 | [`policy-tier-editor.tsx:105`](../../frontend/src/components/custom/banks/policy-tier-editor.tsx) 改 `grid-cols-2`；浏览器实测 2 列 269px×2 填满 |
| M28（6/文案） | 演示政策备注/变更说明与 PC 表单占位/说明仍写「对公补贴万 7」「对公补贴与特别政策可叠加」，员工端补贴已取消 | 旧业务术语误导录入/验收 | [`bank_demo_policies.py:86`](../../backend/scripts/bank_demo_policies.py)、[`policy-drawer.tsx:661`](../../frontend/src/components/custom/banks/policy-drawer.tsx) 改「元旦后放款，按万 7 加计」「阶段政策与特别政策可叠加」；同步 `test_banks.py`、`test_bank_policies.py` 演示文案期望 |
| M29（6/UI） | 员工端由 3 列改 2 列后，第二张（最后一张）卡仍保留旧 `sm:border-r`，与容器外边框相邻多 1px 内边框 | 视觉瑕疵 | [`branch-detail-client.tsx:242`](<../../frontend/src/app/(workspace)/banks/[branchId]/branch-detail-client.tsx>) 移除末卡 `sm:border-r`；浏览器计算样式确认对公 1px / 对私 0 |
| M30（1/6） | `sign-confirm-policy-cost-panel.tsx` 注释仍写「清掉不可用的补贴/阶段/特别选项」 | 过期注释误导维护 | [`sign-confirm-policy-cost-panel.tsx:106`](../../frontend/src/components/custom/orders/sign-confirm-policy-cost-panel.tsx)、[`:138`](../../frontend/src/components/custom/orders/sign-confirm-policy-cost-panel.tsx) 改为阶段/特别 |

### 3.5 文档（045 导出列名）

| 编号 | 问题与触发场景 | 影响 | 修复位置与验证 |
|---|---|---|---|
| M31（6） | 045 导出清单把末列写为「成本备注（不计入应收应付）」，而 049/048 正文/实现/openpyxl 表头与测试均为「成本备注」（分组已注明成本不计入），存在列名口径歧义 | 文档与实现表头不一致风险 | [`045`](../To-do/045-财务订单导出、成本筛选与垫付补贴批量标记.md) 表格组名改「成本（2，不计入应收应付）」，列名保留「成本金额（元）、成本备注」，与 049 §5.7 21 列逐字一致 |

### 3.6 同期补齐的回归测试（非缺陷；补充盲区）

- `backend/tests/test_finance_review_calc.py`（7 例）：签单预估一次舍入、悬空机构默认 90 天、`shanghai_date`/D0 回退、提醒队列 7/8 天边界、int4/越界 ID 404/422、remark trim 后 200、缺 side 历史单标签一致。
- `backend/tests/test_finance_review_writes.py`（11 例）：取消垫付超付跳过/边界、导出公式防注入、控制字符、超长 ids、凭证取号失败/写失败清理、原子写、长文件名、越界 ids、提醒首次保存并发。
- `backend/tests/test_sales_allocation_review.py`（9 例）：半套配对 fieldErrors/缺字段/多余字段、比例边界与报单人剩余、失权已分配者仍可调整、第二销售人其余写路径 403、管理员代确认、完结未锁定可维护、自定义角色授予 update、脱敏姓名不可反查。
- `backend/tests/test_subsidy_removal_review.py`（8 例）：已废止字段 422/fieldErrors、旧政策行隐藏、旧档位归档不下发、新签单不计补贴、旧单阶段/特别+补贴放款重算、旧组合贷重算、显式传 `sales_pub_subsidy=false` 仍拒、改派重签清空历史补贴。
- `frontend/src/lib/orders/sales-allocation-review.test.ts`（5 例）：`canAccessBusinessConfirm` 报单人/办理权限/第二销售人/未登录/无确认权限。

---

## 4. 七维度结论与前后端校验一致性矩阵

### 4.1 七维度结论

| 维度 | 结论 | 关键依据 |
|---|---|---|
| 1 类型规范与代码格式 | ✅ 修复后通过 | 后端 `ruff check .` All checks passed、`ruff format --check .` 216 files；前端 `tsc --noEmit` 0 错、`eslint` 0 error（8 个既有 warning）；无 `any`/`as any`/`@ts-ignore`；生成类型可重新生成且零漂移；手写 multipart 输入改为生成类型派生；应用源码 ≤500 行（`use-orders-list.ts` 495、新增 helper 131、`writes.py` 499）；详情 11px/15px 字号收敛到 12px/16px |
| 2 依赖安全与信息防护 | ✅ 修复后通过（⚠️ 真实 OSS/CVE 扫描未覆盖） | 新增依赖仅 `openpyxl>=3.1.5`（`pyproject.toml`/`uv.lock` 一致，venv 3.1.5）；无新增密钥/真实 PII；H1 公式注入已修；M23 脱敏姓名反查已堵；导出/上传路径消毒、magic、大小、文本类型、控制字符均校验；日志不打印 PII；⚠️ 本地无 pip-audit/CVE 库未做依赖漏洞数据库扫描，真实阿里云 OSS 分支未连桶 |
| 3 输入校验与权限控制 | ✅ 修复后通过 | 13 个 `/finance/*` 端点全部受 `require_permission("finance.order.view")` 覆盖（未登录 401、无权限 403、跨站 Origin 403）；`PUT /orders/{id}/sales-allocation` 受 `order.sales_allocation.update` 保护、`sales-options` 已放行新权限；H4 角色授予、H5 业务确认入口、M2/M3/M4 越界/长度、M13 分批、M23 脱敏检索、M22 配对 fieldErrors 均修复；CSRF/CORS 全局中间件覆盖新端点 |
| 4 数据库交互与性能 | ✅ 功能/并发缺陷已修；⚠️ 性能风险登记 | 0025/0026 迁移在独立库全新升级、重复 stamp+upgrade、downgrade 再 upgrade 均通过，列类型/约束/索引/默认值与模型一致；写操作按订单行 `FOR UPDATE`、批量按 id 升序锁行、提醒首保存 advisory lock、凭证原子落位与失败清理；无 N+1（批量加载 8 条固定查询）；⚠️ 列表/结算/提醒/导出为全量加载后内存计算、`(workspace)/layout.tsx` 每次导航为财务有权限用户取 summary，当前 37 单无影响，数据量增长后线性放大（登记为后续性能优化项，不在本次最小修复范围） |
| 5 异常处理与日志 | ✅ 修复后通过 | 越界 int4、超长 ids、XML 控制字符不再 500；统一 `AppError` 中文 `code/message/fieldErrors`；写失败回滚+清理已落盘凭证；导出空结果/非法 ids 422；提醒/付款/回款/详情错误态与重试已 mock 验证；日志仅结构告警，不含客户敏感数据 |
| 6 契约一致性与可维护性 | ✅ 修复后通过 | OpenAPI 可重新生成且 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts` 无漂移；13 端点路径/方法/字段与 049 §5 一致；5 个新增审计动作已登记；046 端点文档路径修正为 `/sales-allocation`；045 导出列名口径统一；044/046 既有测试改动均为需求变化同步，无削弱断言/跳过用例（见 §7） |
| 7 前后端校验一致性 | ✅ 修复后通过（部分字段无 Base 字段清单建档，⚠️ 标注） | 矩阵见 4.2；确认修复 H3（金额口径）、M4（remark trim/长度）、M2/M3（越界/超长）、M13（批量 500）、M16/M17（付款并发与金额输入）、M22（配对 fieldErrors）、M23（脱敏搜索）等；提醒设置/收付款无 `docs/Base/字段清单-*` 条目，口径以 049 §5.5/5.6/5.11 为准（⚠️ 未覆盖 Base 单项建档，无冲突） |

### 4.2 前后端校验一致性矩阵（本次变更字段）

| 字段/规则 | 口径来源 | Zod/内联/前端 | Pydantic/路由 | Service/DB | 结论 |
|---|---|---|---|---|---|
| 财务订单列表 `q` | 049 §5.1：max 64、trim、空=未传 | `maxLength=64`（orders-toolbar） | `Query(max_length=64)` | `clean_q` trim，空→None；大小写不敏感子串（`%`/`_` 字面匹配） | 一致（65 字→422 `fieldErrors.q`） |
| `page/page_size/bank_id` | 049 §5.1：page≥1、size 1–100、bank≥1 | page≥1，size=8/全选 100，bank 取有单银行选项 | `page ge=1`、`page_size ge=1 le=100`、`bank_id ge=1` | 内存切片/过滤 | 一致（0/101→422 对应键） |
| `tab/risk/cost/advance/scope` | 049 §5.1/5.7 枚举 | 由生成 query 类型派生 | Literal | 精确比较 | 一致（非法→422「取值不合法」） |
| 导出 `ids` | 049 §5.7：正整数逗号、去重；不存在→422 | 已选 ids 拼接；空勾选禁用 | `Query(str)` + `_parse_ids` | 缺失/空/非法/不存在 422 `42254 fieldErrors.ids`；>10 位 token 422 | 修复后一致（M3） |
| 回款 `item_keys` | 049 §5.5：≥1 个且为当前未结项 | 仅未结项可勾选，未选提示 | `Form() list[str]` | 空/未知→422 `item_keys`；已结清→40943/40942；未放款→40941 | 一致（重复/未知/已结清实测） |
| 回款 `received_date` / 付款 `paid_date` | 049 §5.5/5.6：必填 date，≤`today_shanghai()` | 默认 `detail.today`，`max`，字符串比较 | `Form(date)` + Service | 未来→422 `fieldErrors.received_date`/`paid_date` | 一致 |
| `remark` | 049 §5.5/5.6：选填，trim 后 ≤200 | `maxLength=200`，发送前 trim，超长行内提示 | `Form()`（已去原始 max_length） | `_clean_remark` trim 后 >200→422 `42253 fieldErrors.remark` | 修复后一致（M4；199+2 空格 201 合法，201 字 422） |
| `voucher` | 049 §5.5/5.6/§6：pdf/jpg/jpeg/png/webp ≤10MB | accept/MIME/大小前端提示 | `UploadFile` | 扩展名 + 声明类型 + magic + 10MB；非法 422 `fieldErrors.voucher`；存储失败 503 `50301` | 一致（伪造/超限/空→422；本地存储 201） |
| 付款 `amount` | 049 §5.6：必填 >0、≤2 位小数、≤未付 | 输入保留符号/小数位；`checkAmount` 校验并显示错误；提交为规范两位字符串 | `Form(str)` | 正则 1–2 位小数、有限、≤`999999999999.99`；≤0→422「本次付款积分需大于 0」；>未付→422 `fieldErrors.amount` | 修复后一致（M17；负数/3 位小数被拒，不再静默改写） |
| 批量垫付 `mode/ids` | 049 §5.4：mark/unmark；去重保序 1–500；不存在→404 | 勾选/全选收集，**每 500 分批顺序提交**并聚合 | `_clean_ids` 去重、空/非 int/超 500→422；越界 int4 由 Service→404 | 越界/不存在→404 `40401`；已结清跳过；取消后应付<已付跳过（新） | 修复后一致（M2/M13/H2） |
| 提醒 `employee_non_advance_days` / `employee_advance_days` | 049 §5.11：必填 int 1–180 | 数字输入 1–180 整数，非法禁用保存、行内错误 | `_clean_days` 拒绝 bool/float/str，1–180→422 | upsert + DB CHECK 1–180；保存重算 | 一致（0/181/60.5/"60"/缺失→422 正确键） |
| 提醒 `branches[].branch_id/days` | 049 §5.11：≤200 条、机构存在、days 1–180、重复 422 `branches` | 下拉仅现有机构；逐项校验；全量提交 | `branches` 校验条数/类型/1..int4；`FinanceBranchReminderUpdate` days 由父校验 | 重复→422「同一机构不能重复设置」；不存在→422「机构不存在」；upsert 传入机构 | 修复后一致（M2 越界→422） |
| 销售人 `secondary_sales_id` | 字段清单-销售人分配：选填、正整数、非报单人、在职且具 `order.appointment.create`；已分配失权可调整/清除 | 可搜索下拉必选，候选排除报单人，保留历史候选人 | `int|None Field(..., ge=1)`；`extra="forbid"` | 行锁；自分配→422 `secondary_sales_id`；`active_sales_option`；DB 约束 | 一致（停用/无权限/自分配→422；⚠️ 平台宽松转换 `true→1`/`"2"` 已被接受，见 §8） |
| 销售人 `contribution_percent` 与配对 | 字段清单：0.01–99.99，≤2 位小数；与销售人同时有值/同时为空 | `validateContributionPercent` 基点整数校验 + `contributionRemainder` 预览；`salesAllocationSchema` | `Decimal ge=0.01 le=99.99 max_digits=5 decimal_places=2`；**配对改 `contribution_percent` field_validator** → 422 `fieldErrors.contribution_percent` | 行锁写入；`100−比例` 由后端派生；DB CHECK `>0 AND <100` + pair 约束 | 修复后一致（M22；0/100/33.333/负数/半套→422 对应键） |
| 银行政策已废止 `sub_rate` | 044/字段清单-银行：员工端仅对公/对私；公司端 3 项保留 | 表单/Zod 已移除；旧键被 strip | `extra="forbid"` 删除字段；传 `sub_rate`→422 `fieldErrors.sub_rate="不支持该字段"` | 新版本不读写；旧列归档、旧行不下发；公司端 3 项照常校验/计收 | 一致（实测平铺/档位旧键 true/false 均 422、不生成版本） |
| 签单 `sales_pub_subsidy` | 044：新签单移除；旧单只读保留 | 表单/载荷已删字段 | `OrderSignConfirm` 删除 + `extra="forbid"` → 422 `fieldErrors.sales_pub_subsidy` | 新单恒 false/null；旧单放款按历史费率（`compute_legacy_sales_policy_amount`） | 一致（显式 false 也 422 且不落签单；旧单 14040/15240/11700 回归） |
| 历史对公补贴展示/重算 | 044：旧单锁定金额不变、只读标注 | `legacyPubSubsidyRate` 映射，标签「历史对公补贴」；财务构成项同 | `OrderResponse` 保留 `sales_pub_subsidy*` 只读 | 财务 `_payable_items`/`_sign_estimate` 计历史项；放款沿用旧费率 | 一致（PC/浏览器 3 张旧单；R1 中间态见 §8） |
| 提醒/收付款字段清单建档 | `docs/Base/字段清单-*` 无对应条目 | 049/048 规格为口径 | — | — | ⚠️ 未覆盖（Base 未建档，现以 049 §5.5/5.6/5.11 为唯一口径，无冲突） |

---

## 5. 修复提交记录（按模块）

> 依次在 `dded8fd` 之上提交；每笔均通过 `git diff --cached --check`，提交前整体校验通过（见 §6），未使用 `git add -A`。

| 序 | commit | scope | 涉及文件 | 修复内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `8f440de` | finance | `backend/app/services/finance/{calc,calc_items,common,export,reminders,storage,writes}.py`、`backend/app/api/routes/finance.py`、`backend/app/schemas/finance_requests.py`、`backend/tests/test_finance_review_{calc,writes}.py` | H1–H3、M1–M4、M6、M6–M11（后端计算/写入/导出/存储/提醒/边界与并发） | `test_finance*` + 新增 18 例通过；全量 461 passed（见 §6）；ruff check/format 通过 |
| 2 | `b33d5a1` | finance | `frontend/src/components/custom/finance/orders/**`、`reminders/reminders-client.tsx`、`settlements/employee-settlements-client.tsx`、`frontend/src/lib/api/finance.ts`、`frontend/src/lib/finance/format.ts`、`frontend/src/app/(workspace)/finance/orders/[id]/page.tsx`、新增 `orders/list/order-list-helpers.ts` | M12–M21（全选竞态、>500 分批、详情/提醒外壳同步、付款 422 刷新、金额输入、字号、越界 id、生成类型派生、员工结清文案） | `pnpm typecheck` 0 错、`pnpm lint` 0 error、`pnpm test` 92 passed、`pnpm build` exit 0；Playwright 只读/mock 复验 |
| 3 | `29443ea` | order | `backend/app/schemas/order/requests.py`、`backend/app/services/orders/queries.py`、`backend/app/services/roles/common.py`、`backend/tests/test_sales_allocation_review.py`；前端 `sales-allocation*.tsx`、`orders-table.tsx`、`order-detail-screen.tsx`、`sales-orders-list.tsx`、`sales-review-screen.tsx`、`permission-matrix.tsx`、`sales-allocation.ts`、两 sales 页面、`sales-allocation-review.test.ts` | H4、H5、M22–M25（配对 fieldErrors、角色授权/影子键、业务确认入口、脱敏检索、清除错误提示、只读文案） | 销售分配/角色/订单定向 179 passed；前端 92 passed；真实浏览器管理员/第二销售人/矩阵 mock 通过 |
| 4 | `1b67b49` | bank | `backend/scripts/bank_demo_policies.py`、`backend/tests/test_bank_{policies,banks}.py`、`frontend/src/components/custom/banks/{policy-drawer,policy-tier-editor}.tsx`、`frontend/src/app/(workspace)/banks/[branchId]/branch-detail-client.tsx` | M27–M29（员工端档位 2 列、旧补贴文案、末卡边框） | 银行/订单定向 178 passed；真实浏览器布局/抽屉复验通过 |
| 5 | `f76ff9b` | order | `backend/tests/test_subsidy_removal_review.py`、`frontend/src/components/custom/orders/sign-confirm-policy-cost-panel.tsx` | M30 注释清理 + 044 历史兼容/拒绝旧字段/重签清空 8 例回归 | `test_subsidy_removal_review.py` 8 passed；全量 461 passed 含此文件 |
| 6 | docs（本报告所在提交） | docs | `docs/To-do/{045,046,048,049}-*.md`、`docs/evidence/README.md`、`docs/evidence/REPORT-20261216-post-iteration-review.md`、`docs/evidence/test-output/20261216-review-{backend,frontend,miniapp,gen-api,browser}.txt` | M26/M31 文档修正、049 §10.4/048/046 修复口径回写、证据归档与索引 | 文档 diff 核对；不涉及代码 |

- 未提交改动：无（提交后工作树干净）。`tmp/` 下审查脚本、截图、录屏、xlsx 等运行产物按约定不入库；`backend/openapi.json` 为本地生成中间产物（已 `.gitignore`，不入库）；开发库/开发服务数据未被本次审查写入。临时探针 `backend/tests/test_lead_probe.py` 已在提交前删除。

---

## 6. 验证证据索引

### 6.1 自动化基线（命令与结果）

| 范围 | 命令 | 结果 | 证据文件 |
|---|---|---|---|
| 后端全量测试（隔离库 `jiankesh_review_lead`） | `TEST_DATABASE_URL=…/jiankesh_review_lead .venv/bin/pytest -q` | **461 passed, 1 skipped, 1 warning**（355.11s；skip 为既有 OSS 条件用例；较基线 426 +35 条审查回归） | `docs/evidence/test-output/20261216-review-backend.txt` |
| 后端 lint/format | `.venv/bin/ruff check .` / `.venv/bin/ruff format --check .` | All checks passed / 216 files already formatted | 同上 |
| 前端类型/测试/lint | `cd frontend && pnpm typecheck && pnpm test && pnpm lint` | tsc 0 错；**92 passed / 0 failed**（原 87 + 新增 5 条 `sales-allocation-review.test.ts`）；eslint 0 error / 8 个既有 warning | `docs/evidence/test-output/20261216-review-frontend.txt` |
| 前端构建 | `NEXT_TELEMETRY_DISABLED=1 pnpm build` | exit 0；38 静态页生成，路由含 `/finance/orders`、`/finance/orders/[id]`、`/finance/bank-settlements`、`/finance/employee-settlements`、`/finance/reminders`、`/finance/imports`、`/sales/orders` 等 | 同上 |
| 小程序类型 | `cd miniapp && pnpm typecheck` | exit 0 | `docs/evidence/test-output/20261216-review-miniapp.txt` |
| API 类型无漂移 | 重跑 `backend/.venv/bin/python scripts/export_openapi.py` + `pnpm gen:api`（frontend/miniapp） | 生成物 `git status` 为空；sha256 记录一致（NO_DRIFT） | `docs/evidence/test-output/20261216-review-gen-api.txt` |
| 迁移 | 独立库 fresh `upgrade head`；`stamp 20261214_0024`+upgrade 重跑；`downgrade 0025` 再 upgrade→0026；`0026` 含降级重升 | 幂等通过；列/约束/索引/权限回填与模型一致（审查队友独立库 `jiankesh_review_contract` / `jiankesh_review_sales` 验证，详见各任务日志 tmp/，不另入库） | 报告/队友日志 |
| 真实接口/边界探针 | 独立库 + 本地 8000 | 423+ 边界：缺字段/超长/非法枚举/越界 id/超付/重复结算/凭证类型/公式注入/控制字符/并发首保存等全部符合预期（修复前后对照） | `tmp/review-f/`、`tmp/review-be-calc/`、`tmp/review-044/`、`tmp/review-sales/`（gitignore） |

### 6.2 真实浏览器复验（只读 + route mock；详见 `docs/evidence/test-output/20261216-review-browser.txt`）

- 修复前基线走查（HEAD `dded8fd`）：9 路由无错误、页面/API 54/54、37 单详情勾稽 392/392、KPI 求和 16/16、交互/响应式 73/73、mock 错误态 15/15、权限 24/24、59 链接 0 死链；发现 R1 中间态（见 §8）。
- 修复后复验（工作区代码 + build 后）：**6/6 项通过**——9 路由烟测 89/89；非法 ID 页面 404 文案 + 后端 404 `40401`；详情付款成功 mock 后发出 RSC 刷新；提醒保存 mock 后发出 RSC 刷新；管理员业务确认入口可见且复核页可操作、政策抽屉员工端 2 列/无补贴/新占位文案；开发库仍 0 写入。脚本/截图在 `tmp/review-g/post-fix/`（不入库）。

---

## 7. 测试诚信与既有测试改动判定

- **既有测试改动**（只读核查 `git diff f1e5197..HEAD -- backend/tests frontend/src/**/*.test.ts frontend/e2e`）：`test_bank_policies.py`、`test_bank_policy_tiers.py`、`test_banks.py`、`test_miniapp_order_contracts.py` 移除已废止 `sub_rate` 字段并新增「拒收/不下发」断言；`test_orders.py` 移除载荷 `sales_pub_subsidy`、新增旧单补贴放款 14040、拒收旧字段、新单 false/null；`test_roles.py` 50→55 项/41→42/9→13 适用、finance 默认新增权限；`test_sales_policy.py` 同步新函数名/阶段特别/legacy 用例；前端 `presentation.test.ts`、`sign-payload.test.ts`、`bank-validation.test.ts`、`e2e/bank-policy-tiers.spec.ts` 随 044 移除补贴展示/字段/`#tier-sub-*` 选择器更新。均为需求口径变化的同步，未发现新增 `skip/xfail/only`、未发现放宽/删除关键断言或 try/except 吞断言。本次修复仅同步 2 处演示文案期望（`test_banks.py`/`test_bank_policies.py`），其余既有断言零修改；新增回归 35 条后端 + 5 条前端。
- **数据合规**：测试/演示/浏览器数据均为虚构客户、假银行/机构/销售人/金额；开发库无真实客户 PII 写入；未提交任何 `.env`、凭据、截图、xlsx、临时脚本。

---

## 8. 观察项、未覆盖与待业务确认（未改或不在范围）

1. **R1（改派后待重签中间态，⚠️ 非本次缺陷/待业务确认）**：开发库 `JK2026121022`（id=152）在审批通过后完成机构/信贷员改派（`reassignment_reviewed`），订单回到 `sign`、旧 `policy_snapshot` 失效但订单 `sales_*` 与财务应付仍保留改派前锁定值（20,600.00，含历史对公补贴 1‰），签单确认页按改派后新机构政策实时预览 17,000.00。重签提交后 `apply_sales_policy` 清空历史补贴并按新政策落库/重算（`test_subsidy_removal_review.py::test_resign_after_reassign_clears_legacy_subsidy_and_recomputes` 验证 13,600.00），故属于既有「改派回退待重签」流程的中间态而非本次引入的坏数。若业务期望改派重签仍沿用旧历史补贴率，需另行确认口径；本期按 044「新签单一律清空历史补贴」执行。
2. **⚠️ 性能风险（观察，未改）**：`load_all_computed` 每请求加载全部财务/按揭订单、收付款、结算、银行/机构后内存计算/过滤/分页；`(workspace)/layout.tsx` 对有 `finance.order.view` 用户每次导航/刷新请求 `reminders/summary` 且内部也是全量计算。当前 37 单无感知；数据上万级时线性放大且索引无法用于分页。建议后续将列表筛选/分页下推 SQL、summary 改轻量聚合/缓存；不在本次最小修复范围。
3. **⚠️ 权限边界（自定义角色仅持有 `order.sales_allocation.update`）**：该角色 `GET /orders/{key}` 会 403，但 `PUT /orders/{id}/sales-allocation` 成功响应为完整 `OrderResponse`（含客户完整手机号/证件号/机构全称，`is_sales_only=false`）。这是「写权限返回完整订单」的既有平台模式；046 亦仅要求「持有新权限者可读取候选人并维护分配」。若产品要求最小权限，需同时授予订单读权限或后续对该角色响应收窄/脱敏；本次未改，建议在角色授权指引中要求搭配 `order.case.view`/`order.appointment.view`。
4. **⚠️ C3 单源重复（观察，未改）**：`finance/views.py::_excerpt` 自行计算 `primary_contribution_percent = 100 − secondary`，与 `orders/common.py::build_sales_allocations` 并存；当前输出一致（70.00/100.00，测试覆盖），建议后续统一复用分配读取模型，避免口径漂移。
5. **⚠️ 小程序既有行为（非本次变更）**：`miniapp/.../business-confirm/index.ts` 用 `order.sales_id !== user.id` 限制确认，故仅有 `order.case.update` 的运营/管理员无法在小程序代确认（PC 已修复并可用）；小程序整体定位为销售/跟单移动工作台（G1 内部办理以 PC 为主），待产品确认是否同步放开。另 `mode=ops` 直达 URL 时销售角色仍可见操作按钮但后端全部 403（既有路由守卫问题，未扩大）。
6. **⚠️ 协作订单统计范围**：046 只明确「待我确认」排除第二销售人；缺材料计数/首页待办总量仍包含协作订单（第二销售人无法补材料），是否一并排除待产品确认。
7. **⚠️ 平台宽松类型转换**：Pydantic 对 `Decimal`/`int` 接受 `"30.000"`（落库 30.00）、`"1e1"`、`secondary_sales_id=true→1`；无非法数据落库，属仓库既有平台特性，未单独收紧（避免与其它模块契约不一致）。
8. **⚠️ 既有审计顺序（非本次引入，未改）**：`sign_confirm.py` 先 `apply_sales_policy` 再取 `before = order_snapshot(order)`，重签清空历史补贴时审计 `before` 读到的是新值；044 前即如此，未扩大本次修改，若需审计留痕旧补贴可后续单独调整。
9. **⚠️ 数据存量文案**：开发库旧政策行的 `special_note`/`change_note` 仍为「对公补贴万 7」；本次已修演示 seed 与表单占位文案，既有行未直接改库，重灌演示数据或做数据订正后浏览器才消失。
10. **⚠️ 未覆盖/不确定**：真实阿里云 OSS 凭证桶未连（仅本地存储全链路）；真实多连接并发事务仅对提醒首保存做双线程实测，其余为行锁代码审阅 + 顺序重复请求（既有测试）；真实跨零点/大数据量导出未压测；CVE 依赖漏洞扫描因本机无 `pip-audit` 未执行；小程序未在微信开发者工具/真机运行（仅 `pnpm typecheck` + 静态走查）；员工结算「已全部付清」组合在开发库无真实数据（前端判断 + typecheck/lint 覆盖）；导入对账单/其余导出/管理员改删已录入收付款为 D3/D5/D6 明确不做项。
11. **已知既有/文档观察**：`045` 导出列名歧义已修；`048` 证据报告「既有断言零修改」仅对 finance 范围成立（044/046 有合规测试同步，见 §7）；`049 §10.2 #11` 写接口未接 Idempotency-Key 属已知设计（前端提交禁用 + 行锁/状态检查兜底）；`_today_note` 当日到期文案为「距到期还有 0 天」与 049 字面一致（非缺陷）。

---

## 9. 结论

- 最近 12 小时 26 个提交经全维度审查：**5 项高危 + 31 项中低危问题全部修复并回归**，无遗留已确认高危缺陷；修复后后端 461 passed、前端 92 passed/typecheck/lint/build 通过、小程序 typecheck 通过、生成类型无漂移、真实浏览器复验 6/6。
- 修复按模块分别提交（`finance` 后端 `8f440de`、`finance` 前端 `b33d5a1`、`order` `29443ea`、`bank` `1b67b49`、`order` 回归 `f76ff9b`、`docs` 本报告提交）；提交后工作树干净。
- 审查通过（以 §8 观察/未覆盖项为边界）；建议后续优先排期：全量内存计算下推 SQL（性能）、自定义角色最小权限响应收窄、小程序改派/管理员业务确认口径确认、真实 OSS 与并发压测。
