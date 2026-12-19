# 2026-12-19 最近 2 小时提交迭代后全维度审查报告（workbench）

- **审查时间**：2026-12-19 13:27（Asia/Shanghai）起，范围按当时 `git log --since="2 hours ago"` 界定。
- **审查范围**：`d1101be..4341a90`，共 5 个提交：`fc1e952` design(workbench) 新增四视图设计稿；`0dabfc4` docs(workbench) 确认口径与 057/058 Spec；`3e85e24` feat(workbench) 工作台后端汇总与分组；`981641c` chore(api) 同步生成类型；`4341a90` feat(workbench) 工作台前端四视图。47 文件、+12,477 / −9；工作树审查前干净。
- **变更域**：设计稿（designs/workbench 11 文件）；文档（docs/Base、docs/To-do 057/058 共 4 文件）；后端 workbench 模块（schemas/services/routes/models/migration/tests 14 文件）；生成类型（frontend/src/types/api.ts、miniapp/types/api.d.ts 各 546 行）；前端 workbench（page.tsx、lib/api/workbench.ts、workbench-format、13 个组件 16 文件）。无依赖清单变更。
- **审查依据**：`AGENTS.md`、`docs/Base/业务规范.md`、`docs/Base/项目基础信息.md` §7.1.2、`docs/To-do/057-工作台模块-设计稿落地-Spec.md`、`docs/To-do/058-工作台模块-后端接口需求-Spec.md`、`DESIGN.md`、`designs/workbench/project/*.html`。
- **方式**：Lead 逐行审查全部 diff + 2 路独立只读复核（后端口径 / 前端状态）+ 隔离 PostgreSQL 测试库探针复现；所有修复后均按模块回归。

## 1. 结论

确认并修复 **1 项高危缺陷** 与 9 项中低危问题（均见下）。**修复后**未发现未解决的高危缺陷；`d1101be..4341a90` 的提交经定向修复与回归后，整体审查通过（未覆盖项见 §5）。初始基线（修复前 HEAD `4341a90`）：后端 `ruff check .` / `ruff format --check .` 通过、`pytest tests/test_workbench.py -q` 14 passed；前端 `pnpm typecheck` 通过、`pnpm lint` 0 errors / 8 条既有 warning、`pnpm test` 108 passed、`pnpm build` 通过；小程序 typecheck 通过、2 passed；`./scripts/gen-api.sh` 无类型漂移。基线全绿不等于无缺陷——以下均为测试未覆盖处。

## 2. 高危缺陷（已修复）

### H1｜分组写请求成功后用旧月份闭包刷新，弹窗未禁关闭，切月后月份与数据错位（维度 4/5/7）

- **位置（修复前）**：`frontend/src/components/custom/workbench/workbench-client.tsx:193-202` 的 `handleGroupsChanged` 以 `month` 为 useCallback 依赖（闭包捕获提交时月份），`workbench-groups-dialog.tsx:136-214` 未给 `OverlayPanel` 传 `submitting`，创建 / 保存 / 删除请求在途可被 Esc 或关闭按钮关闭并卸载。
- **触发场景**：管理员 12 月打开「管理分组」→ 提交任一写请求 → 响应前按 Esc 关闭 → 切到 11 月并加载完成 → 旧写请求成功回调调用父级 `onChanged`（旧闭包 captured 12 月）→ `runSigningRequest("2026-12")` 的响应写入 `signing`，但 `month` state 仍是 11 月；页头 select 显示 11 月，下方却是 12 月数据，且再选 11 月被 `nextMonth === month` 拦截无法恢复。另一路：关闭后立刻重开，新 `GET /groups` 可先于旧 `POST` 返回，新弹窗列表缺刚创建的组。
- **影响**：工作台所有区块月份与数据错配，用户可能按错月金额做判断；弹窗重开后新组的成员列表可能丢失（仅父级刷新，不刷新弹窗列表）。
- **修复**：`workbench-client.tsx:100-107,154,172,204-213` 用 `monthRef` / `financeAllowedRef` 保存最新值（changeMonth、403 分支同步更新），`handleGroupsChanged` 读取 ref 不再依赖闭包（依赖数组只剩两个稳定 runner）；`workbench-groups-dialog.tsx:85,106` 加 `busyRef` 关闭护栏并把 `submitting={busy}` 传给 `OverlayPanel:257`（其既有语义：提交中关闭按钮/Esc 提示「正在提交，请稍候」）。
- **回归**：代码调用链核对；`pnpm typecheck` / `pnpm lint` / `pnpm test` / `pnpm build` 通过；⚠️ 浏览器真实时序 E2E 未重跑（见 §5）。

## 3. 中低危问题（已修复）

### M1｜分组弹窗三个写入口各自防重，但可互相并发，旧完整快照覆盖新结果（维度 4/5）

- **位置**：`workbench-groups-dialog.tsx:85-86,138-220`（`busy` 仅传 `GroupSummary`；`handleCreate` 只看 `creating`、`handleSaveEdit` 只看 `saving`；创建表单只按 `creating` 禁用、编辑表单只按 `saving` 禁用；`workbench-groups-parts.tsx:64,127-148,165-171` 仅按 `saving`）。
- **触发**：打开编辑 A → 提交保存未返回 → 仍可提交「新建分组」；或创建未回时保存已打开的编辑表单。两个请求各自返回完整 groups 快照，后到的旧快照 `setResult` 覆盖新快照，成员最终归属取决于服务端提交顺序而非用户操作顺序。
- **修复**：`workbench-groups-dialog.tsx:85,138-243` 合并为同步 `busyRef`（所有 handler 入口先判并置位，finally 清除），所有写控件/输入统一 `disabled={busy}`（create input、CandidatePicker、创建提交、GroupEditForm disabled、GroupSummary busy）；`workbench-groups-parts.tsx` 新增 `disabled` 贯穿输入/复选框/取消/保存；成功后用 `syncEditingFromResponse`（dialog:178-197）把仍打开的编辑表单同步为返回的最新组，避免在打开编辑的同时创建/删除后旧 `editIds` 把成员误移回。`submitting={busy}` 也阻止上述时序被关闭绕过。
- **回归**：`pnpm typecheck` / `lint` / `test` / `build` 通过；无自动化组件测试，静态调用链核对。

### M2｜`month=0001-01`～`0001-05` 使 `six_month_spans` 构造 year=0 → 500，且 `\d{4}` 接受全角数字（维度 1/3/5）

- **位置**：`backend/app/services/workbench/common.py:28,111-122`（原 `_MONTH_PATTERN` 用 `\d`；`resolve_month` 只拦 `year<1` 与未来月；`six_month_spans(...-5)` → `date(0, ...)` ValueError）。`_available_months` 也把这类月份列为可选项。
- **触发与证据**：隔离库实测 `GET /api/v1/workbench/signing?month=0001-01` 与 `.../finance?month=0001-01` 原均抛 `ValueError: year 0 is out of range` → 500；`0001-06` 正常。修复后两接口均 422 `{code:42201,message:"月份超出可查询范围",fieldErrors:{month:...}}`，`0001-06` 200；`_available_months` 过滤 `MIN_QUERYABLE_MONTH`；正则改 `[0-9]{4}` 不再接受 Unicode 数字年份。
- **修复**：`common.py:25-28,119-122` 新增 `MSG_MONTH_OUT_OF_RANGE` / `MIN_QUERYABLE_MONTH="0001-06"` 与下限判断；`signing.py:155-158` 过滤月份选项。影响仅边界非法输入，正常业务月不变。
- **回归**：`pytest tests/test_workbench.py -q` 14 passed；临时探针 `tmp/review-workbench/probe_backend_after.log`。

### M3｜分组名含 NUL / 孤立代理字符在查重 SQL 阶段 500（维度 3/5/7）

- **位置**：`backend/app/schemas/workbench.py:214-229` `_clean_name` 原只 trim/长度。
- **触发与证据**：隔离库 POST `/workbench/groups` `{"name":"a\u0000b"}` 原 psycopg `DataError: PostgreSQL text fields cannot contain NUL (0x00) bytes` → 500；`"a\ud800b"` → `UnicodeEncodeError` → 500（Pydantic 通过、`_ensure_name_unique` 绑参失败）。修复后均 422 `{code:42201,fieldErrors:{name:"分组名称不能包含空字符"/"分组名称包含不支持的字符"}}`。
- **修复**：`_clean_name` 加 `"\x00" in name` 与 `name.encode("utf-8")` 的 `UnicodeEncodeError` 检查（与 `schemas/finance_imports.py` 既有 reason 校验同法），生成 OpenAPI 类型无变化（仅 validator）。
- **回归**：probe 日志；`pytest test_workbench` 14 passed。

### M4｜月初所在周跨上月时，周-only 的 `signing.banks` 行被当月 Top5/金额分布当成本月机构（维度 6）

- **位置**：`workbench-overview-cards.tsx:348-360` 的 `BanksTopCard` 直接 `signing.banks.slice(0,5)` 并以 `banks.length>0` 判空；`workbench-banks.tsx:84-90` 的 `ShareCard` 同样直接用 `signing.banks`。
- **触发**：后端按 058 故意在 `signing.banks` 返回任意 day/week/month 命中的机构（`tests/test_workbench.py:311` 已构造 `totals.month={0,"0.00"}`、banks month=0 而 week=1 的机构）：12 月无单但 11-30 有单时，总览「本月前5」与「本月金额分布」仍显示这些机构 0.00 / 0 单 / 占比 0.0% / 空条 / 前三名单，不显示「所选月份暂无银行签单」。混合月也把 0 月机构排进当月榜。
- **修复**：两处只对月度榜/分布取 `monthBanks = signing.banks.filter(b => b.month.count > 0 || !isZeroAmount(b.month.amount))`（count>0 保留零金额有效单；0 元但 0 单的周-only 行剔除），max/top3/空态/集中度按 monthBanks；左表继续用完整 signing.banks 承载日周月三列（不动对账口径）。
- **回归**：以现有测试载荷静态推导；`pnpm typecheck` / `lint` / `test` / `build` 通过。

### M5｜同金额同单量时虚拟「未归属」行排在真实报单人之前（维度 1/6）

- **位置**：`backend/app/services/workbench/signing.py:174-181` 原 `_row_sort_key` 顺序 `-amount,-count,name,1 if None else 0,id`，`未归属` 的 Unicode 序小于「测试销售甲」。
- **触发**：同月两行 amount/count 相同，一行 user_id=None → `people.all` 及未分组组 rows 的 `[None,101,...]`；规范 §3.2 明示虚拟未归属排对应组内最后。
- **修复**：把 null 标志移到 name 前 → 等额等单量时真实用户（按 name）在前、虚拟行最后；非等额仍按 amount/count 主序（与现有测试一致）。`signing.py:174-181`。
- **回归**：`pytest test_workbench` 14 passed。

### M6｜`get_finance` 的 `load_all_computed` 未传随请求解析的 `today`（维度 6）

- **位置**：`backend/app/services/workbench/finance.py:96`（原 `load_all_computed(db, include_receipts=False, build_payable_items=False)`；`today = today_shanghai()` 已在 `:91`，`resolve_month` 用它，但 calc 内部另取 `today_shanghai()`）。午夜/跨日或 monkeypatch 时同一响应内 as_of 与 calc.today 可差一天。
- **修复**：`load_all_computed(db, today=today, ...)`（同模块 96 行），一参数一致日窗口；不改变计算口径。
- **回归**：`pytest test_workbench` 14 passed（含 monkeypatch 的 future sign date 测试）。

### M7｜本人视角仍全表加载所有他人在窗口内的签单（维度 2/4）

- **位置**：`backend/app/services/workbench/signing.py:200-222` 原 `orders` 查询无 scope 条件，self 也把全公司 6 个月有效订单和其银行/用户装进进程之后才用 `_self_share` 筛。无响应泄漏，但扩大自销售查询的读放大 / 内存面。
- **修复**：`signing.py:203-222` 对 `not is_full` 追加 `or_(MortgageOrder.sales_id == current.id, MortgageOrder.secondary_sales_id == current.id)`，只读本人参与的有效签单；所有 self 数值同前（既有 self 测试通过）。

### M8｜非当前页签的 `aria-controls` 指向未渲染的 panel id（维度 5/6）

- **位置**：`workbench-client.tsx:279-292` 所有页签都 `aria-controls=workbench-panel-${item}`，但只渲染 active 的 `tabpanel`（295-299）；非 active 引用悬空，屏幕阅读器关系错误。
- **修复**：`aria-controls={active ? ... : undefined}`（292 行）。不影响可访问选择语义（role tab + aria-selected + tabIndex 仍在）。

### M9（低）｜签单表与财务应付表姓名口径不一致：签单表优先 users.name 覆盖订单快照（维度 6）

- **位置**：`backend/app/services/workbench/signing.py:267-268` 原 `user_names.get(uid) or snapshot_names.get(uid)`。
- **触发**：订单快照 `sales_name="旧快照名"`，用户后改名「新当前名」→ signing people.all[].name 新名，finance employee_payables[].name（calc.employee_name 取 order.sales_name）旧快照名，同人同屏不同名。058 §3.2「无第二销售人快照姓名但有 ID 时，从 users.name 取当前名」隐含快照优先。
- **修复**：`_name_of` 改 `snapshot_names.get(uid) or user_names.get(uid) or UNASSIGNED_PERSON_FALLBACK`（267-268），与 finance 同源；无快照仍取 users.name。`pytest test_workbench` 14 passed。

## 4. 校验一致性矩阵（本次变更涉及 group 写表单与 month 查询参数）

> 口径来源：`docs/To-do/058-工作台模块-后端接口需求-Spec.md` §3.1、§4、§5.3（`docs/Base/字段清单-*.md` 无工作台专项，字段清单列 ⚠️未覆盖）；实值定位：Pydantic=backend/app/schemas/workbench.py、Service=backend/app/services/workbench/{common,groups}.py；前端无独立 Zod（纯受控表单 + 后端 fieldErrors 就地展示，057 §3.6 允许）。

| 字段 | 规则 | 字段清单 | Zod/前端 | Pydantic | Service | 结论 |
|---|---|---|---|---|---|---|
| group.name | trim 后 1–20 字符；全局唯一；空/超长/重名 422 `fieldErrors.name`；补 NUL/UTF-8 可编码 | ⚠️未覆盖（058 §4） | input maxLength=20；`mapFormError` 优先 `ApiError.fieldErrors.name` 就地显示 | `_clean_name`：strip、1-20、NUL+encode、唯一性在 service 422 | `_ensure_name_unique` + UNIQUE 约束 + advisory lock | 一致（后端权威） |
| group.member_ids | `list[int]`，ID 1..2147483647；不可重复；须是在职且具 `order.appointment.create` 候选；Create 可省略=[]、Update 必填；跨组移入同事务 | ⚠️未覆盖（058 §4/§5.3） | CandidatePicker 仅呈现候选；前端不造规则，422 `fieldErrors.member_ids` 显示 | `_clean_member_ids`（type/bool/range/duplicate） | `_validate_members` candidates + `_replace_members` 先删旧组再插（user_id PK 一人一组） | 一致（后端权威） |
| month | `YYYY-MM`（ASCII 4+2）、省略=当前月、未来月 422、历史月 as_of=月末、当前月=今天；近 6 个月可生成（≥0001-06）；非法 422 `fieldErrors.month` | ⚠️未覆盖（058 §3.1） | `<select>` 选项来自后端 `available_months`（含 month）不自由输入；error 文本用后端 message | `resolve_month` → `_month_error` `fieldErrors.month` | window/periods 计算 | 一致（修复后；原 0001-01 为漂移 500） |
| paid_pct | 0–100 一位小数字符串 | ⚠️未覆盖 | 只展示 `%`，不重算 (`Number` 仅宽度) | `WorkbenchPct` serializer 1 位 | `paid_pct_decimal` ROUND_HALF_UP | 一致 |
| 金额 | Decimal / 2 位字符串；前端只展示，子集合计用 BigInt 分 | ⚠️未覆盖 | `sumPayableSubset` BigInt；不浮点 | Money Decimal | q2 / ROUND_HALF_UP | 一致 |

**422 冒烟**：`month=0001-01`（修复后）→ 422 `code:42201`、`message:"月份超出可查询范围"`、`fieldErrors.month`、`detail[0].loc:["body","month"]`；`name="a\x00b"` → 422 `fieldErrors.name:"分组名称不能包含空字符"`；既有 test_workbench 覆盖空名、21 字、重复、非法/重复 member_ids、missing member_ids、extra sort_order 均 422 且 fieldErrors 键名为 name/member_ids。前端 `workbench-groups-dialog.tsx:32-44` `mapFormError` 映射 name/member_ids、非字段错误落 form、不显示「网络异常」。URL：无搜索框/页码参数；month 只能由后端 option 选择。

## 5. 七维度结论与残留 / 未覆盖

1. **类型规范与代码格式**：`./scripts/gen-api.sh` 重新生成后 PC/小程序类型无漂移（仅现存）；全仓 `tsc --noEmit` 0 错、ESLint 0 error/8 既有 warning、`ruff check` 及 format 通过、无新增 any；文件均 <500 行。修复 M5/M9 排序/姓名 type-safe。
2. **依赖安全与信息防护**：窗口无 package/pyproject/lock 变更；无新增密钥、真实 PII（测试均为「测试销售甲」等假名）；新增审计只写 name/member_ids（非客户 PII）且同事务。⚠️ 依赖 CVE 扫描未执行。
3. **输入校验与权限**：6 个 workbench 路由均鉴权：signing 显式 `require_password_changed(current)`，finance/groups 的 `FINANCE_ACCESS=require_permission("finance.order.view")` 内含改密拦截（`deps.py:46-56`）；scope=self/full、can_manage_groups 由服务端判定，测试覆盖运营写 403/销售无分组。修复 M2/M3 边界 500→422；group 写 advisory xact lock 串行；`member_ids`/group_id 边界足。
4. **数据库交互与性能**：无新增 N+1（SQL 探针：workbench finance 14 条 SELECT，无 `finance_orders`/`mortgage_orders` 延迟补读，`load_only` 含 sign_date/advance_subsidy 等）；`load_all_computed(include_receipts=False, build_payable_items=False)` 不依赖被跳过的回款明细（receivable_paid 来自 settlements，payable 合计来自 compute_order 同公式）；advisory lock 与 UNIQUE/PK 兜底，无半成品事务，迁移 20261219_0031 down_revision 0030、IF NOT EXISTS、timezone、无真外键、索引与 model 一致；M7 减少 self 读放大。⚠️ `get_finance` 仍全量 `load_all_computed` / 近 6 月全部历史（约 1200 单场景未压测、未自建 benchmark）。
5. **异常处理与日志**：全局 AppError / RequestValidationError 统一 `code≠0,message,fieldErrors,detail`；修复 M2/M3 的 500；`get_signing/get_finance` 路由无 try/catch 无 NEXT_REDIRECT 链问题（Server Component `page.tsx` 无 try/catch，不适用 FE-04）；日志未打印敏感字段。⚠️ 无新增 request-id 埋点（沿用既有 middleware）；前端未重跑真实浏览器。
6. **契约一致性与可维护性**：OpenAPI 生成类型与实际 Pydantic 响应一致，`gen-api.sh` 退出 0 无 diff；057/058 口径与实现对照（D1-D8 逐项过）：D3 分摊尾差、D4/D5 公司垫款/补贴隔离、D6 签单日期归月、D7 视角、D8 月份；迁移与模型；文档未改口径（只增审查报告）。无新增自定权限键。
7. **前后端校验一致性**：见 §4 矩阵（含修复后的 month/group name）。另一项：057 §3.2 对「个人 Top 5 显示…占比」与设计稿 Main.dc.html:166 个人行无占比冲突，现实现按设计稿未加；按「文档/设计冲突不擅自猜」列为 ⚠️待产品确认，未改；触控尺寸（057 §6 44/40/36）多处沿用设计稿的 32/36px 控件（inline-link、SegmentedControl h-8、ActionButton sm），与设计稿 1:1 有冲突，⚠️未改、需视觉统一。`available_months` self 仍为全量有效订单月份（058 字面未限定 scope）— ⚠️待确认，未改。

**⚠️ 未覆盖/不确定**：修复后未重跑真实浏览器/Playwright 时序（仅 typecheck/lint/test/build + 静态调用链；H1/M1 的 DOM 时序为静态推导）；依赖 CVE 未扫描；`load_all_computed` O(全量) 未压测；人员改名的快照优先已被实现按 058 隐含口径处理（M9），若产品要当前名优先需同步 057/058 与 finance；057 §3.2 个人 Top5 占比与设计稿冲突、触控尺寸与设计稿 1:1 冲突均未擅改，建议产品或视觉确认。

## 6. 修复提交记录（按功能模块分批）

| 序 | scope | commit | 涉及文件 | 主要修复 | 复验 |
|---|---|---|---|---|---|
| 1（后台修复） | workbench | `e153abe` | backend/app/schemas/workbench.py、services/workbench/{common,signing,finance}.py | M2/M3/M5/M6/M7/M9 | `ruff check/format`；`pytest tests/test_workbench.py -q` 14 passed；探针 |
| 2（前端修复） | workbench | `f53e34d` | frontend/src/components/custom/workbench/{workbench-client,workbench-groups-dialog,workbench-groups-parts,workbench-banks,workbench-overview-cards}.tsx | H1/M1/M4/M8 | typecheck/lint/test/build 通过 |
| 3（文档） | docs | `本报告所在 docs 提交` | docs/evidence/REPORT-20261219-post-iteration-review-workbench.md、docs/evidence/README.md | 本报告 + 索引 | git diff --check |

> 未提交改动：临时探针 script/log 仅 `tmp/review-workbench/`（不入库）；无其它未提交。

## 7. 最终验证命令与输出摘要

- Baseline before fixes: `backend/.venv/bin/ruff check .` → All checks passed; `ruff format --check .` → 293 files already formatted; `pytest tests/test_workbench.py -q` 14 passed; `frontend pnpm typecheck` exit0, `pnpm lint` 0 error/8 existing warnings, `pnpm test` 108 passed; `pnpm build` 38 pages success; `miniapp pnpm typecheck` exit0, `pnpm test` 2 passed; `./scripts/gen-api.sh` exit0 + no type diff.
- 修复后: `pytest tests/test_workbench.py -q` **14 passed, 1 warning**；`pytest -q` 全量 **616 passed, 1 skipped, 1 warning in 504.04s**；ruff/format pass；`pnpm typecheck` exit0；`pnpm lint` 0 errors / 8 既有 warnings；`pnpm test` 108 passed；`pnpm build` success；miniapp typecheck/test pass；gen-api no diff。
- 探针: `tmp/review-workbench/probe_backend_after.log`（0001-01 → 422 两接口；0001-06 → 200；NUL name → 422 fieldErrors.name）；`/tmp/wb_pytest_full.log` 全量。
