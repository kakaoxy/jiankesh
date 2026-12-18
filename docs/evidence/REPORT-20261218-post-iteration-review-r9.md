# 2026-12-18 最近 4 小时提交迭代后审查报告（r9）

- **审查范围**：截至 2026-12-18 11:45（Asia/Shanghai）的最近 4 小时，共 **8 个提交**：`0748246`（finance 后端修复）、`127d2f8`（finance 前端修复）、`58924d1`（finance 文档）、`c41761b`（绩效设计稿）、`6c7395a`（绩效 spec/evidence）、`21c9c82`（绩效后端 + hooks）、`b7192d5`（生成类型）、`9daf4dd`（绩效前端）。区间 `2477908..9daf4dd`：**81 文件、+14,031 / −2,058**；工作树审查前干净。
- **变更域**：财务回款导入（r8 修复）；绩效佣金（设计稿/055/056/Base、迁移 0030、后端 11 端点与 7 张表、内部 hooks、PC 五视图、生成类型）；小程序仅同步生成类型。无依赖清单变更。
- **审查依据**：`AGENTS.md`、`DESIGN.md`、`docs/Base/`（业务规范、项目基础信息、回款导入字段清单）、`docs/To-do/{052,053,054,055,056}`；r8 报告仅作历史证据，结论以当前代码与隔离复现为准。
- **方式**：Lead 全量逐行审查 + 5 路独立只读审查（绩效核算/查询、绩效写入/并发/迁移/hooks、绩效前端、回款导入、契约/校验/安全/文档）；关键缺陷均以隔离 PostgreSQL 库、真实接口、并发线程、Chrome/Playwright mock 或纯函数探针复现并在修复后复验。临时探针已移出仓库（保留在 `tmp/review-r9/`，不入库）。
- **初始基线（HEAD `9daf4dd`）**：后端 `pytest -q` **602 passed, 1 skipped**；`ruff check/format --check` 通过；前端 `typecheck` 0 错、`lint` 0 error/8 条既有 warning、`test` **104 passed**、`build` 通过（38 pages）；小程序 `typecheck` 通过、`test` 2 passed。基础命令全绿，但深查发现以下逻辑/边界/并发问题。

---

## 1. 总体结论

确认并修复 **8 项高危缺陷**：绩效补差被错记为新增导致“原结算”被抬高、绩效结算与业务 hooks 的 ABBA 死锁、前端万元换算前导零放大 10 倍、规则生效月切换时旧草稿误存新月、首屏失败重试永久卡 loading；回款导入空白支行回归不可人工匹配、不可信 `<dimension>` 静默丢行/绕过资源上限、确认快照只绑行 ID 可把回款记到未展示订单。

另确认并修复以下中低危问题：绩效待扣净额/订单数/真实原因、升档补差点数展示、失效 key 40960、读写撕裂快照、非对公回款全量重算、自动回调审计前后值、规则摘要小数精度/rule_locked/管理人月份 fieldErrors、错误码 42260 复用、manager_user_id 越界 500、ORM/迁移 JSONB 与约束名漂移；前端规则切月静默/竞态、隐藏选中可确认、40960 预览死循环、迟到响应覆盖、历史空态误导、校验滞后与嵌套 fieldErrors、表格 scope/空态/脚注/待扣 404 提示；回款导入匹配抽屉陈旧候选、深链重试、列表栅栏、旧凭证错误、确认 footer 换行。

**修复后状态**：无已知未解决高危缺陷；残留/未覆盖项见 §5。三批代码修复提交 `4ebbf5a` / `817cbf9` / `9c5bd54` 与文档回写（本报告所在 `docs` 提交）；详见 §6。

---

## 2. 高危缺陷（已修复）

### H1｜已有 ledger 的补差直接选中记 `kind=new`，抬高“原结算”并丢失点数变化（维度 4/6，数据口径）

- **位置（修复前）**：[planning.py](../../backend/app/services/performance/planning.py) `build_plan` 对所有选中行硬编码 `kind="new"`；自动并入的补差才记 `adjust`；`derive.py` 以全部 `kind=new` 之和为 `original_settled_cents`，且 `point_changed` 要求 `adjustment_cents != 0`。
- **触发与证据**：A 先按万2 结 560；同月新增 1000 万订单后升档，A 变待补结 560；直接勾选 A 确认后，历史显示 `original_settled_amount=1120`、`adjustment_amount=0`、`point_changed=false`、`point_display=万4`、“签单月点数未变”；改选 B 自动并入 A 则显示 原结算 560 / 调整 +560 / 万2→万4。两条路径净额虽然都是 1120，但原结算、调整、recap、点数页“原结算”随勾选路径漂移；撤销后补差 800 的场景，历史显示 `original=1360、adjust=-560、net=800`（`原结算 + 调整 ≠ 净额`），修复后为 `original=560、adjust=+240、net=800`；目标降至 200 时为 `560/-360/200`。
- **影响**：财务历史“原结算”永久错误，原→现点数/回调标识缺失，破坏“原结算不改”与同口径展示。
- **修复**：`planning.py:87` 选中行按 `e.touched` 区分 `adjust`/`new`（已有 ledger 的补差统一记 adjust，已写入 056 §2.6/2.7）；`derive.py:514` 的 `point_changed` 改为 `orig and (ghost or orig != rate_label)`，升档补差在结算前后均正确显示原→现点数。
- **回归**：19 项临时后端探针通过；升档场景历史 `original=2000、adjust=+2000、net=4000、万2→万4`，overview `original_rates=["万2"]`；补充测试通过。

### H2｜结算先取全局锁再 UPDATE 订单行，与业务 hooks 形成 ABBA 死锁（维度 4，并发稳定性）

- **位置（修复前）**：[settlement_writes.py](../../backend/app/services/performance/settlement_writes.py) `confirm_settlement` 先 `_acquire_write_lock`（`pg_advisory_xact_lock(20261218,1)`），后在首次结算时更新 `mortgage_orders.sales_contribution_locked_at`；`sales_allocation.py`、`finance/writes.py`、`finance/imports/confirm.py`、`business_confirm.py`、`close.py`、`sign_confirm.py`、`reassignments.py` 均为“先锁订单/财务行 → reconcile 内再取绩效全局锁”。
- **触发与证据**：合同审查以真实接口并发“首次结算 + 同单登记其他应收（company_pri）” 5 次中 4 次收到 `500 {"code":50000,"message":"服务器内部错误"}`，PostgreSQL 报 `DeadlockDetected`；写审查亦以独立连接按实际语句序 1.02s 复现。事务回滚无错账，但用户请求失败/重试不确定。
- **修复**：`confirm_settlement` 改为先按 `order_id` 升序 `SELECT … FOR UPDATE` 锁定本次首次结算将写归属快照的订单行，再取全局写锁，`expire_all()` 后重算并校验 token 与预锁集合（`settlement_writes.py:229-322`）；幂等重放提前/锁内两阶段检查。`finance/writes.py`/`imports/confirm.py` 的绩效 hook 仅在 `company_pub` 到账时触发，其他口径到账不再进入全量重算/锁链（`finance/writes.py`、`confirm.py:192`）。
- **回归**：5 次并发“结算 vs 销售分配” 无 500（201/409，锁后分配正确 40930）；4 次并发“结算 vs 其他口径回款”均双 201；同 key 并发双 201 同批次且仅 1 条 ledger；原有 7 项绩效测试通过。

### H3｜万元→元换算前导零放大 10 倍（维度 1/7，规则数据损坏）

- **位置（修复前）**：[performance-shared.ts](../../frontend/src/components/custom/performance/performance-shared.ts) `shiftDecimalText` 计算小数点位置用原 `wholeRaw.length`，却对 `digits` 去了前导零。
- **触发与证据**：Chrome 实测 `type=number` 键入/失焦/fill 均保留 `"0100"`/`"0500"`；`wanInputToYuanRaw("0100")` 返回 `"10000000"`（应为 `"1000000"`，即 100 万被存成 1000 万）；前端基线探针捕获 PUT 中上限 `0100` → `"10000000"`、跟单门槛 `0200` → `"20000000"`，均放大 10 倍且后端接受。
- **影响**：销售阶梯上限与跟单门槛保存错误，定档/跟单佣金全链错算。
- **修复**：`performance-shared.ts:58-65` 先规范化整数再去掉前导零、用规范化长度计算小数点位置。
- **回归**：直接模块测试 `0100→1000000`、`0012→120000`、`00.5→5000`、`0.5→5000`、`000123.45→1234500`、`2000000.00→200` 均正确；浏览器 fixture 捕获 PUT `up_to_amount:"1000000"`、`follower_threshold_amount:"2000000"`。

### H4｜规则生效月切换中/失败后仍可保存旧月草稿到新月（维度 3/6，数据版本错写）

- **位置（修复前）**：[performance-rules-view.tsx](../../frontend/src/components/custom/performance/performance-rules-view.tsx) `handleEffectiveMonthChange` 先改 `draft.effectiveMonth` 再异步取模板，期间保存按钮未禁用、无请求序号；失败后保留“新月 + 旧草稿/旧 expected”。
- **触发与证据**：编辑 2027-02（模板 v1、`expectedUpdatedAt=null`）→ 切 2027-03（适用 v2）→ GET 在途/失败时保存仍启用；fixture 捕获 PUT `/rules/2027-03`，body 为 v1 阶梯 + `expected_updated_at:null`，后端合法接受并写出错误版本；X→Y 乱序响应可覆盖用户当前草稿。
- **修复**：`rules-view.tsx:174-210` 引入 `editorSeqRef`/`monthSwitching`，切换期间禁用输入与保存并显示“正在加载该月规则…”，丢弃过期响应；失败恢复切换前月份与草稿；保存/取消/切月均递增序号；`rule-editor.tsx` 接收 `monthSwitching` 并锁定保存与所有输入。
- **回归**：浏览器 mock 捕获切换中无 PUT；失败后 PUT 仍为原月 + 原 expected；重试成功切到目标月；乱序响应不再覆盖。

### H5｜首屏失败后重试只 `router.refresh()`，永远卡“正在加载绩效数据…”（维度 5，错误恢复）

- **位置（修复前）**：[performance-client.tsx](../../frontend/src/components/custom/performance/performance-client.tsx) 错误态重试只在 `overviewError` 存在时 `refreshOverview()`，初始服务端失败（`failed=true, overview=null, overviewError=null`）走 `router.refresh()`；服务端恢复后仅更新 props，`useState(initialOverview)` 不重初始化，落入 `!overview` loading 分支且无 effect 再拉取。
- **影响**：8s 超时/500 等首屏失败路径重试完全失效，只能整页刷新。
- **修复**：`performance-client.tsx:195` 错误态重试统一调用 `refreshOverview()`（带请求序号，成功写入 overview、失败更新错误），移除 `useRouter`。
- **回归**：代码执行链确认；`refreshOverview` 成功/失败分支、`overview`/`failed`/`overviewError` 条件核对；⚠️ SSR 失败→重试成功的浏览器注入 E2E 未直接执行（见 §5）。

### H6｜回款导入空白支行被误判 `branch_invalid`，r8 修复回归（维度 3/7，主流程可用性）

- **位置（修复前）**：[parsing.py](../../backend/app/services/finance/imports/parsing.py) `elif not isinstance(branch_value, str): issues.append(("branch_invalid", ...))`，Excel 空单元格经 openpyxl 返回 `None`，被当作“非文本”。
- **触发与证据**：隔离解析/API 实测：支行空白行得到 `branch_invalid`、`can_manual_match=false`；仅纯空格 `"   "` 走 `branch_unresolved` 可人工匹配。与字段清单第 38 行、054 §3.3/§4.1“支行空白仍按缺失进入 branch_unresolved”及 r8 声明矛盾。
- **影响**：最常见“支行漏填”异常行无法人工匹配，只能改模板重传。
- **修复**：`parsing.py:231` 将 `None`/空白字符串归为缺失（`branch_name=None` → `branch_unresolved` 可人工匹配）；仅公式、真非文本（数字/布尔等）、归一后 >200 记 `branch_invalid`。
- **回归**：直接解析日志 `BLANK`/`SPACES` data_issue=None、`NUMERIC`/`FORMULA`/`LONG` = branch_invalid；HTTP 探针确认空白行 `branch_unresolved`+`can_manual_match=true` 且可成功人工匹配为 ready；`test_finance_imports.py` 5 passed。

### H7｜工作表边界信任 `<dimension>`：偏小静默丢行，缺失绕过 10000 行/256 列上限（维度 3/4，数据丢失/资源边界）

- **位置（修复前）**：[parsing.py](../../backend/app/services/finance/imports/parsing.py) 用 `sheet.max_row`/`max_column` 判上限；openpyxl `read_only` 下二者来自工作表 XML `<dimension>`。
- **触发与证据**：3 行数据把 `<dimension>` 写为 `A1:E2` → `parse_workbook` 只返回 1 行且无报错；删除 `<dimension>` 后 `max_row/max_column=None`，10002 行与 300 列均被接受（有正常 dimension 时会被拒绝）。本团队直接探针同结果。
- **影响**：导入静默少行（少入账）或超宽/超长表绕过 r8 新增保护，存在资源耗尽风险。
- **修复**：`parsing.py:180-210` `sheet.reset_dimensions()` 后单次流式迭代 header+数据；按实际物理行号 `≤10000`、每行 `len(values) ≤256`、业务非空行 `≤2000` 计数；不信任 dimension。
- **回归**：直接日志：偏小/缺失 dimension 均读全 2 行；300 列报“列数超过 256 列上限”；10000 空白行+header 报“范围超过 10000 行上限”；正常模板/仅额外列行行为不变；5 项回款导入测试通过。

### H8｜`expected_row_ids` 仅绑行 ID，同额改配订单后仍可把回款记到未展示订单（维度 3/4/6，资金归属）

- **位置（修复前）**：[schemas/finance_imports.py](../../backend/app/schemas/finance_imports.py) `FinanceImportConfirmRequest.expected_row_ids`；[confirm.py](../../backend/app/services/finance/imports/confirm.py) 只比较 `{ready row.id}`；`manual_match_import_row` 允许把 ready 行改配给另一张已放款、本批口径未结额相同的订单。
- **触发与证据**：隔离 API 实测：预览行 ready→订单1；另一请求将该行人工匹配到同额订单2（200 且重新 ready）；以旧快照 `expected_row_ids:[row_id]` 确认 → **200**，生成 receipt 归属订单2。r8 的“防新增未展示行”未覆盖目标漂移。
- **影响**：回款、核销、审计归属错单，资金/账务可追溯性破坏。
- **修复**：新增 `FinanceImportConfirmExpectedRow{row_id, finance_order_id}`，`FinanceImportConfirmRequest.expected_rows`（≤2000、row_id 唯一、ID 范围校验，错误挂 `expected_rows`）（`schemas/finance_imports.py:156-183`）；确认锁内先比较 `(row.id, finance_order_id)` 集合，锁订单重算 `fresh` 后再比较一次，任一不等 rollback→40953 不写回款（`confirm.py:80-111`）；前端 `confirmFinanceImportBatch` 发送 ready 行的 `matched_order.finance_order_id`，任一 ready 行缺 matched_order 禁止提交（`imports-confirm-drawers.tsx:37-43`）；`./scripts/gen-api.sh` 已同步 PC/小程序类型。
- **回归**：旧/错误快照与同额改配均 40953 且回款数 0；使用新快照确认成功归到改配后订单；非法/重复/超长 422 `fieldErrors.expected_rows`；无 body 旧调用仍兼容 200；`test_finance_imports.py` 5 passed。

---

## 3. 中低危问题（已修复）

### 3.1 绩效后端与数据

- **待扣明细金额/计数/原因**（维度 6）：`details.py:111/169-230` 行 `adjustment_amount` 改用 `e.adjustment_cents`（净调整额），`count` 改用去重订单数；`cause_text` 改取实际调整批次 `reason`（取消/业务确认/改派/分配各自真实原因），不再按同月任意取消单套“点数降档”。隔离场景中跟单因业务确认撤回回调、同月有无关取消单，旧文案误归因；修复后显示真实“探针：业务确认撤回”。补差后待扣剩余 360 场景由旧 `原结 760 / 回调 -560 / 净额 200` 修正为 `原结 560 / 调整 -360 / 净额 200`。
- **升档补差点数变化**（维度 6）：`derive.py:514` 的 `point_changed` 不再依赖 `adjustment_cents != 0`；升档补差结算前/后均显示 `万2 → 万4` 与 `original_rates=["万2"]`（与 H1 同批修复）。
- **失效 key 返回 422 而非 40960**（维度 6/7）：`planning.py:35-60` 对格式合法且指向范围内订单但已不可选的 key（如清除第二销售人/改规则后 key 消失）返回 40960；仅空/重复/格式非法/不对应订单的 key 返回 422。探针由 `422 未知项` 变为 `40960`；前端 40960 走刷新重预览。
- **并发只读撕裂**（维度 4/5）：`derive.py:66` 与 `rules.py` 只读入口在首个 SELECT 前取共享事务级 advisory lock，与写路径排他锁互斥；写路径已持排他锁时传 `snapshot=False` 避免锁升级。确定性交错探针：读事务暂停时结算被阻塞；读者完整看到旧态（待结 560/已发 0/结算 0），提交后新请求看到新态（待结 0/已发 560/结算 1）。
- **自动回调审计**（维度 5/6）：`settlement_writes.py:69-170` 补 `before_json`/`after_json` 的计佣行 recognized/eligible、涉及订单/人数、待扣前/后金额；`detail_summary` 带订单/人数；审计随事务回滚。`test_performance` 原有审计相关通过。
- **非 `company_pub` 回款不触发全量绩效重算**（维度 4）：`finance/writes.py` 仅 `"company_pub" in keys`、`finance/imports/confirm.py:192` 仅 `batch.caliber == "company_pub"` 调 `reconcile_performance`；其他口径到账不再全量 `load_all_computed`/取排他锁。与 H2 并发探针共同验证。
- **取消订单回款批归属/ghost 点数**（维度 6）：`derive.py:159/376-420` 用 `FinanceOrder` 逻辑外键补全已取消订单的回款批映射（财务 `load_pairs` 排除已取消单，原实现会丢批卡/核算回款批）；`views.py` ghost 销售点数展示原点数而非“—”。直接改库取消后：批卡仍含订单（含 `已取消` 状态、`settled_amount`），核算抽屉仍返回 `receipt_batch`，points_text 为“测试销售甲 万2”。
- **规则校验/错误码/契约**：`model.py:44` `CODE_INPUT_INVALID=42265`，消除与 finance `CODE_FILE_INVALID=42260` 的复用；056 §8 同步。`schemas/performance.py:389` `manager_user_id` 加 `ge=1/le=2147483647`（原 10^30 → PostgreSQL int4 越界 500，现 422 `fieldErrors.manager_user_id`，且 `None` 仍合法）。`rule_writes.py` 管理人非法月份 `fieldErrors.month`；门槛错误文案去错误“万元”；`save_rule_version/save_manager` 返回类型 `PerformanceRulesResponse`（不再 `Any`）。`rules.py` 规则摘要与门槛改用 `_fmt_wan_compact` 保留真实小数（10.5 万不再显示 10 万）；`rule_locked` 改按适用版本受影响区间是否含 ledger，同时保留管理人“所选月自身 ledger”锁定语义分开判断；`rule_summary` 仍取真实值。
- **ORM/迁移漂移**（维度 6）：`models/performance.py` 两处 JSON → `JSONB`，唯一/检查约束显式命名与迁移 0030 一致（含 payout 合并检查 `ck_performance_payout_amounts`）；隔离库 `alembic upgrade head → upgrade head → downgrade 0029 → upgrade head` 全部 exit 0，`compare_metadata` 过滤 `performance_` 差异 **0**（整库仍有 37 条既存非绩效漂移，不属本次范围）。
- **其他**：`derive.py` 去掉 `date.today()` 不可达兜底改 assert；`rule_writes.py` 门槛报错单位歧义去除；`settlement_writes.py` 审计/锁序；`get_debt_detail` 计数去重。

### 3.2 绩效前端

- **规则/管理人切月与保存**（维度 3/5/6）：已有 rules 时切月失败错误条 + 重试、loading 时禁编辑/管理人/查看月并显示加载；成功后 `selectedMonth` 同步；失败时下拉显示旧月（`rules.selected_month`）避免“目标月选择器 + 旧月内容”，重试仍按目标月；`changeDraftField` 按字段真实错误键清除，`changeTier` 清 `sales_tiers/rate/up_to_amount`；切月失败恢复原草稿与原 expected；打开/取消/保存/管理人操作增加 loading/error/切换中保护。
- **规则校验对齐后端 + 嵌套错误**（维度 1/7）：非末档上限必须 >0，阶梯点数与比率 0–999.99/2 位小数，金额 `< 999999999999.99` 元（门槛按万元折算后）；`fieldErrors.rate`/`up_to_amount` 可回显；移除无对应 id 的 `htmlFor`。
- **结算工作台并发/隐藏选中**（维度 3/5/6）：加载与错误时隐藏旧行、全选/重置/勾选禁用；新 pending 到达按当前 rows key 修剪 selection（全删清预览，部分删置 previewLoading 重拉）；send `openConfirm`/`handleConfirm`/按钮要求非 loading/error 且 `preview.selected_count === selectedKeys.length`；40960 改为刷新待结+重新预览并修剪失效 key，`retryPreview` 亦先刷新待结；头部已选数用 `selectedKeys.length`、订单数取 preview 或当前选中行去重；确认弹窗 `submitting={confirming}`，成功/40960 后 rAF 聚焦当前页签。
- **迟到响应与 404 提示**（维度 5）：`performance-client.tsx` overview/核算/待扣均加请求序号、打开清旧数据、close 递增作废；待扣 404 显示“当前没有待抵扣的待扣明细，可能已被后续结算抵扣。”而非网络异常；删未用 hooks/别名。
- **历史/点数/表格**（维度 5/1）：历史 loading 隐藏旧行/禁用筛选；error 主卡错误态、记录卡不再显示“还没有汇总结算记录”；仅成功且空才空态；点数区分“筛选非销售/真无数据”文案；6 张表补 `scope="col"`；历史/点数脚注改中性（不再把全部调整断言为取消降档）。
- **其他**：确认抽屉/关闭抽屉 footer `flex-wrap` 修复窄屏裁切；删 `LoadingBlock`/`ROLE_ORDER`/`truncateText`/未用类型别名。

### 3.3 财务回款导入前端

- **匹配抽屉陈旧选择**（维度 2/5）：`imports-match-drawer.tsx` 从当前 `items` 派生 `selected`，提交与按钮必须 `selected` 非空并用 chosen；`items` 变化/加载失败清失效 `selectedId`；成功后无条件 `onMatched`（旧实现选旧候选会在成功后静默跳过回调、抽屉不关不刷新）；reason 422 仅渲染一条 alert。
- **其他**：深链 `?batch=B` list 失败重试传 `initialTargetId=requested`；`refreshList` 加 `listSeqRef` 丢弃迟到旧响应并只在 seq/当前批匹配时刷详情；上传清旧 `voucherError`；确认 drawer ready 行缺 `matched_order` 禁止提交；确认/关闭 footer 可换行（360/320px 探针不裁切）；生成类型同步 `expected_rows`（`finance.ts` 使用生成类型别名，不再本地手写）。

---

## 4. 校验一致性矩阵（维度 7）

> 依据：`docs/To-do/056`（本次据实现回写）、`docs/Base/字段清单-回款导入.md`、`docs/To-do/054`；实现以 `backend/app/schemas/*.py` + OpenAPI 为契约。

### 4.1 绩效规则/管理人表单

| 字段 | 规则口径（056/实现） | 前端（rule-editor/rules-view） | Pydantic / Service | 结论 |
|---|---|---|---|---|
| `effective_month` | 有签单订单的月份 `YYYY-MM`；首版为不可前移起点；不可早于起点 | `editable_months` 下拉；切月期间锁输入/保存、序号防乱序 | `_parse_month` + `_signed_months` + 40965 | 一致（修复后） |
| `sales_tiers[]` | 0–4 档；从第 1 档连续；非末档上限 >0 且严格递增；末档上限为空；点数 0–999.99、≤2 位小数；上限/点数有限；金额 <999,999,999,999.99 元 | 固定 4 行；空档截尾；校验 >0/递增/≤999.99/≤6 位；万元→元经修复后的 `shiftDecimalText`；嵌套错误回显 | `_validate_rule_payload`；Pydantic `Decimal`；边界存储 JSONB | 一致（修复后） |
| `follower_threshold_amount` | UI 万元、API/DB 元；>0、2 位小数、<999,999,999,999.99 | 万元输入→元；`>= 上限` 本地拦截；前导零正确 | `_validate_rule_payload` 元校验；`Numeric(14,2)` | 一致（修复后） |
| `follower_fixed_amount` / `receptionist_amount` | 元、≥0、2 位小数、<上限 | `checkMoney` 同步；元输入直接提交 | 同上 | 一致 |
| `follower_over_rate` / `manager_rate` | 0–999.99、≤2 位小数 | `checkRate` 同步 | `rate_ok` + `Numeric(6,3)` | 一致 |
| `expected_updated_at` | 编辑已有版本/配置必须回传；缺失/不一致 40963 | 由 draft 携带；切月成功按适用版本决定 null/updated_at | `_same_version`；无版本 exists 校验 | 一致 |
| `manager_user_id` | null 清除；非空 1..2147483647、启用且可作跟单 | 候选项 + 当前值兜底；保存失败 toast+重取 | Pydantic `ge/le`；Service `User`/`follow_up` 校验；40962 | 一致（越界 500→422 修复） |
| `month`（manager 路径） | 有签单月的月份 | 后端 `month_options` | `_parse_month(field="month")` → `fieldErrors.month` | 一致（修复后） |

### 4.2 绩效预览/确认/查询参数

| 字段/入参 | 规则口径 | 前端 | 后端 | 结论 |
|---|---|---|---|---|
| `selected_keys` | 非空、无重复、当前可选；失效 key 40960 | 当前 rows key；筛选/刷新修剪；40960 刷待结+预览 | `build_plan` 未知/重复 422；合法失效 40960 | 一致（修复后） |
| `preview_token` | 绑定当前 plan；不一致 40960 | 仅用当前 preview；加载/选数不一致禁确认 | 计划内容 SHA-256；锁后重算比较 | 一致 |
| `Idempotency-Key` | 必填、1–64；同 key 同体重放同批；不同体 40935 | `makeIdempotencyKey`；同弹窗重试复用 | strip/长度 422 `fieldErrors["Idempotency-Key"]`；`request_key` 唯一 + 锁内重查 | 一致（并发探针通过） |
| `employee_id` / `month` / `batch_key` | 可选；服务端校验；非法 422 fieldErrors | 选项来自接口、不原样透传 URL | `_validate_employee`/`_validate_month`/批次选项 | 一致 |
| 金额/日期 | 后端 Decimal/分；前端只格式化；`today_shanghai`/上海时区 | `formatYuan`/`formatWan` 仅展示；日期 `YYYY-MM-DD` | 整数分/`Decimal`/`Date`/timezone | 一致；`formatWan` 用 JS Number 仅展示（低风险） |

### 4.3 回款导入确认与解析

| 字段 | 规则口径（字段清单/054） | 前端 | Pydantic / Service | 结论 |
|---|---|---|---|---|
| `expected_rows` | 本次预览 ready 行与绑定财务订单；≤2000；`row_id` 唯一；id 1..2^31-1 | ready 行取 `matched_order.finance_order_id`；缺绑定禁提交 | `FinanceImportConfirmRequest` validator（字段键 `expected_rows`）；确认/锁单后两次集合比较→40953 | 一致（修复后） |
| `expected_row_ids`（旧） | r8 历史字段 | 已换 `expected_rows` | 不再接收旧 body（无 body 仍兼容） | 已由 `expected_rows` 取代；052/053/054 已回写 |
| 支行单元格 | 空白/缺失 → `branch_unresolved` 可人工；公式/非文本/超长 → `branch_invalid` 不可人工 | 异常原因/人工按钮由 `can_manual_match` 驱动 | `parsing.py:231` + `evaluate_rows` | 一致（修复后） |
| 工作表边界 | `.xlsx`≤10MB、≤2000 非空行；ZIP≤512/100MB；实际物理行≤10000、列≤256 | 上传前端像素校验；错误提示 | `reset_dimensions` + 实际计数，超限 `ImportFileError` | 一致（修复后） |
| `reason` | 1–200 字、trim、无 NUL/不可编码 | textarea maxLength=200；`fieldErrors.reason` | Pydantic validator 422 | 一致（r8 已核） |
| 错误契约 | 422 `{code≠0,message,fieldErrors}`；42260 finance / 42265 performance | `api-client` 优先 fieldErrors；nested `rate/up_to_amount` 已消费 | 全局 handler + 业务 AppError | 一致（修复后） |

**边界冒烟摘要**：后端临时探针 **19 passed**（H1/H3/H4/H5/H7、待扣净额、cause_text、失效 key、manager 越界、并发同 key、锁序死锁 5+4 次、只读快照、取消订单批卡、升档点数）；finance 独立探针 **3 passed** + `test_finance_imports.py` **5 passed**；前端 mock 探针覆盖前导零 PUT、切月失败/锁定/恢复、422 nested 字段、筛选加载、40960 重预览、历史 loading/error、匹配抽屉、footer 换行。带时区/日期/金额精度由既有 602 测试覆盖；未知/缺字段 422 由全局 Pydantic handler 与上述探针核对。

---

## 5. 七维度结论与残留 / 未覆盖

1. **类型规范与格式**：生成类型由 OpenAPI 重新导出并核对一致（`./scripts/gen-api.sh`；PC/小程序 `api.ts/d.ts` 仅 `expected_rows` 相关 16 行变化，无手改漂移；`finance.ts` 改用生成类型）；无新增 `any`；`ruff`/`ruff format`、`tsc`、`eslint` 通过；组件均 ≤500 行（workbench-view 500 行内、imports-client 500 行内）；后端返回类型补齐。
2. **依赖安全与信息防护**：窗口无 `package.json`/`pyproject`/lock 变更；依赖漏洞扫描未执行（⚠️未覆盖）。diff/测试/证据未见真实手机号/身份证/邮箱/密钥；测试数据仍全假名；新增日志/审计只记录 id/工号/金额/批号/事件，无客户 PII；导入公式/非文本分支已挡；NUL/孤立代理 reason 422。**未** 发现敏感信息泄漏。
3. **输入校验与权限**：11 个 `/performance/*` 端点 router 级 `finance.order.view`（viewer 403 `40301`、未登录 401 已探针验证）；11 个 `/finance/imports*` 同权限；`manager_user_id`、`expected_rows`、行/列/zip/日期/金额边界已校验；无新增权限键；CORS/CSRF 沿用既有配置未改。
4. **数据库交互与性能**：无新增 N+1；`get_receipt_batches`/归属映射一次批量查询；迁移幂等升级/回滚成功，JSONB/约束与 ORM 对齐；只读共享快照 + 写路径锁序修复并发死锁/撕裂；非 `company_pub` 回款跳过全量重算。**残留**：`reconcile_performance` 其余 hooks 仍每次全量 `load_derived`（O(全部订单)，无 affected 月份裁剪；开发库仅 3 单，未压测 1200+ 单/大台账）；只读查询也全量加载；本轮未做性能基准。`get_overview` 等返回 Pydantic 后仍持有共享锁至 session 结束，长列表序列化期间会阻塞写者（通常毫秒级，未压测）。
5. **异常处理与日志**：全局 AppError/422 契约一致；回款导入解析文件级错误转 ImportFileError；前端错误态/重试/加载态恢复已覆盖（含首屏、切月、历史、工作台预览）；待扣 404 明确提示；`isRedirectError`/FE-04 本次未新增 Server Component try/catch，未触及重定向链。**残留**：确认成功后焦点交回页签依赖公共 `overlay-panel` 的关闭逻辑，仅 rAF 聚焦当前页签，未实机键盘验证；`has_adjustment` 在待扣被后续结算抵清后仍显示“有回调”，点击显示“当前没有待抵扣的待扣明细…”（信息明确，但未隐藏链接；需 API 增字段才能彻底消除，列为低优先 UX 残留）。
6. **契约一致性与可维护性**：056 §7 已按实际 Pydantic 响应回写（pending 顶层 `employees/months/batches`、字段名、preview groups `rate_label`、settlement batch 无 id、`data_issues` 改为 `no_amount` 说明）；052/053/054 已同步 `expected_rows`/解析边界/错误码 42260 归属；migration 0030 幂等与模型一致；`openapi.json` 本地中间产物不入库；生成类型与导出 OpenAPI 一致。**残留**：`rules.py` 无订单时 `default_month` 仍返回当前月（不在 `month_options`；无前端消费）；`rule_locked`/`can_edit_rule` 与 `editable_months` 已按区间语义对齐。部分低价值 helper/常量（`is_order_ownership_locked`、`CODE_OWNERSHIP_LOCKED`）未清理或未被直接引用（sign_confirm 仍用字面量 40964），无行为影响。
7. **前后端校验一致性**：见 §4 矩阵；涉及字段全部对齐（含新增 `expected_rows`、规则金额/点数/上限、manager_user_id、查询参数与 422 fieldErrors）；`docs/Base/字段清单-回款导入.md` 与 054 空支行口径修复后一致；绩效无独立字段清单，以 056/实现为唯一口径并已回写。无可绕过前端写入非法数据的路径（后端为权威）；前端校验滞后已收敛。

**未覆盖 / 明确不确定项**：
- ⚠️ **真实浏览器 + 本地真实栈全链路 E2E 未在修复后重跑**：回款导入/绩效前端以 Playwright route-mock + fixture 探针（不写库）验证；后端以隔离库/真实接口/线程探针验证；既有 REPORT-20261218-performance 的真实栈证据在本次修复前。首屏 SSR 失败→重试成功、抽屉 A 慢 B 快、确认成功键盘焦点、390px 超长金额换行未用真实浏览器/真实数据端到端重跑。
- ⚠️ 仓库无绩效自动化单测（沿用项目“修复不新增单测”的约束）；本次 19 项临时探针已移出仓库（`tmp/review-r9/test_tmp_review_r9.py`），不纳入 CI；建议后续把并发/确认快照/补差/空支行/dimension 边界转为正式自动化。
- ⚠️ 全量 602 测试中与绩效并发/失败回滚/迁移回滚无关的覆盖保持不变；真实 1200+ 单性能、zip bomb 压测、外部真实数据未验证。
- ⚠️ 未做依赖 CVE 扫描；整库 `compare_metadata` 有 37 条既存非绩效漂移（不属本次范围），绩效相关 0 条。
- 低优先残留：O(N) 全量重算；预览 token 为确定性 SHA-256 而非 HMAC/随机（confirm 始终重算，无可利用绕过）；`has_adjustment` 抵清后仍可点开提示；无签单月 `default_month` 非选项；ghost 在“该员工该月全部订单取消”时点数页不生成零目标行（历史/待扣/批卡仍保留，符合 056 §2.5 的 ghost 定义）。

---

## 6. 修复提交记录（按模块拆分；修复后均回归通过）

| 序 | commit | scope | 涉及文件（摘要） | 主要修复 | 复验 |
|---|---|---|---|---|---|
| 1 | `4ebbf5a` | finance | `backend/app/services/finance/imports/{parsing,confirm}.py`、`schemas/finance_imports.py`、`services/finance/writes.py`；前端 `finance/imports/page.tsx`、`imports-{client,confirm-drawers,match-drawer}.tsx`、`lib/api/finance.ts`；`frontend/src/types/api.ts`、`miniapp/types/api.d.ts`（+144/−63） | H6/H7/H8；匹配抽屉陈旧候选、深链、列表栅栏、旧凭证错误、footer 换行；非对公回款跳绩效重算 | 独立库 `test_finance_imports.py` 5 passed + 3 临时 API 探针；直接解析日志；前端 typecheck/lint/test；浏览器 mock 探针；全量 pytest 见 §7 |
| 2 | `817cbf9` | performance | `backend/app/models/performance.py`、`schemas/performance.py`、`services/performance/{derive,details,model,planning,rule_writes,rules,settlement_writes,views}.py`（10 文件，+258/−96） | H1、H2；待扣净额/原因、失效 key 40960、只读快照、规则校验/错误码/JSONB/迁移、审计 before/after、取消订单批卡、升档点数、规则摘要/`rule_locked`、`manager_user_id` 边界 | 19 项临时探针（含 5+4 并发死锁、同 key 并发、快照、补差、取消批卡、manager 越界）；`test_performance.py` 7 passed；`test_finance+imports+performance` 25 passed；迁移 4 步 exit 0 + 绩效 metadata diff 0；ruff |
| 3 | `9c5bd54` | performance | `frontend/src/components/custom/performance/*`（12 文件）+ `frontend/src/lib/api/performance.ts`（+401/−143） | H3/H4/H5 前端、规则切月/校验、工作台隐藏选中/40960、请求序号、历史/点数状态、a11y/空态/脚注、待扣 404 提示 | typecheck 0；lint 0 error/8 既有 warning；test 104 passed；build 通过（38 pages）；Playwright fixture 探针全过（规则/工作台/历史/前导零） |
| 4 | 本报告所在 `docs` 提交 | docs | `docs/To-do/{052,053,054,056}`、`docs/evidence/README.md`、本报告 | 回写契约（expected_rows、解析边界、错误码、实际响应字段）、校验矩阵、修复/残留/未覆盖 | `git diff --check`；文档与代码/接口逐项对照 |

> 说明：H1/H2 归属绩效后端（`817cbf9`），H3/H4/H5 归属绩效前端（`9c5bd54`），H6/H7/H8 归属 finance（`4ebbf5a`）。`4ebbf5a` 中同时在 finance hook 入口加入 `company_pub` gate（与 H2 并发/性能相关，但改动位于 finance 文件内，按模块随 finance 提交）。未提交的临时探针/截图/trace 均留在 `tmp/`，不入库。

---

## 7. 最终验证命令与输出摘要

| 范围 | 命令 | 结果 |
|---|---|---|
| 后端全量（默认测试库，隔离于开发库） | `cd backend && .venv/bin/pytest -q` | **602 passed, 1 skipped, 1 warning**（500.68s；`tmp/review-r9/fix-r9-pytest-full-final.log`） |
| 后端 lint/format | `.venv/bin/ruff check .`；`.venv/bin/ruff format --check .` | `All checks passed!`；`283 files already formatted` |
| 前端类型 | `cd frontend && pnpm typecheck` | 通过（exit 0） |
| 前端 lint | `pnpm lint` | 0 errors / 8 条既有 warning（均为非绩效既有组件） |
| 前端单测 | `pnpm test` | **104 passed, 0 failed** |
| 前端构建 | `pnpm build` | 成功（38 pages，含 `ƒ /performance`） |
| 小程序 | `cd miniapp && pnpm typecheck && pnpm test` | typecheck 通过；**2 passed** |
| API 类型 | `UV_CACHE_DIR=... ./scripts/gen-api.sh` | 成功；PC/小程序类型同步 `expected_rows`；OpenAPI 导出成功 |
| 迁移 | 独立库 `alembic upgrade head`×2 → `downgrade 20261218_0029` → `upgrade head`；metadata compare | 全 exit 0；绩效相关 diff **0**（总 diff 37 为既存非绩效） |
| 绩效临时探针 | `pytest -q tests/test_tmp_review_r9.py`（独立库，已移出仓库） | **19 passed**（`tmp/review-r9/fix-r9-backend-probes.log`） |
| finance 临时探针 | `test_finance_imports.py` 5 + 3 项 API/解析探针（独立库；脚本清理） | **5 passed + 3 passed**（`fix-r9-pytest-imports.log` / `fix-r9-probe-api.log`） |
| 解析边界直接探针 | `parse_workbook` 空白/数字/公式/超长/extra-only/偏小/缺失 dimension/300 列/10001 行 | 全部符合预期（`tmp/review-r9/fix-r9-parser-probe.log`） |
| 前端 mock 探针 | Playwright fixture（规则切月/失败恢复/前导零/工作台 40960/历史 loading/error）；finance 匹配抽屉/footer/确认 | 通过（`tmp/review-r9/perf-fe-probe.log`、`fix-r9-probe-browser-*.log`） |
| 代码卫生 | `git diff --check`；`git status --short` | 通过；临时探针已从仓库移出，仅 `tmp/` 留存 |

**最终 pytest/ruff 结果**：`602 passed, 1 skipped, 1 warning in 500.68s`；`ruff check` All checks passed、`ruff format --check` 283 files already formatted。

**核心证据文件（本地 `tmp/`，不入库）**：`fix-r9-pytest-full-final.log`、`fix-r9-backend-probes.log`、`fix-r9-parser-probe.log`、`fix-r9-pytest-imports.log`、`fix-r9-probe-api.log`、`fix-r9-probe-browser-match.log`、`fix-r9-probe-browser-footer.log`、`perf-fe-probe.log`、`final-fe-*.log`、`final-mp-*.log`、`perf-fe-rules-fix-probe.mjs` 等。

---

## 8. 结论

- **高危**：8 项已全部修复并回归；修复后未发现未解决关键缺陷。
- **中低危**：按域完成定向修复；残留仅为低优先 UX/性能观察、未覆盖的真实栈 E2E/压测/单测缺口，已在 §5 明示，不把未覆盖项当作已通过。
- **整体审查通过（含上述 ⚠️ 未覆盖项）**：所有修复已按 `finance` / `performance` 后端 / `performance` 前端 / `docs` 分批提交；提交前代码、迁移、生成类型与文档一致。
