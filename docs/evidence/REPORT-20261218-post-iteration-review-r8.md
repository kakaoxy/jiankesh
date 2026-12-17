# 2026-12-18 最近 2 小时提交迭代后审查报告（r8）

- **审查范围**：启动时点 2026-12-18 07:23（Asia/Shanghai）之前 2 小时的 **4 个提交**，区间 `839aa8d..2477908`：`6d6ab11` design、`2b4592b` 后端、`2264378` 前端、`2477908` docs。`git diff --shortstat 839aa8d..2477908`：**60 文件、+11060 / −821**（含设计稿、迁移、生成类型、测试、文档）；工作树审查前干净。
- **变更域**：财务回款导入（`/finance/imports`）设计稿/后端 11 个端点/PC 页面；小程序仅生成类型同步，无 UI。改动文件分类：设计稿 17、后端 25（含迁移/测试）、前端 15（页面/组件/客户端 fetcher/生成类型）、文档 4；无依赖清单变更。
- **审查依据**：`AGENTS.md`、`DESIGN.md`、`docs/Base/字段清单-回款导入.md`、`docs/To-do/{052,053,054}`、`docs/Base/项目基础信息.md`；上一轮报告只作格式参考，结论以当前代码与可复现探针为准。
- **方式**：Lead 全量逐行审查 + 3 路独立只读审查（后端链路/前端交互/跨端契约与迁移）；关键缺陷均以隔离测试库的真实接口或解析器探针复现，修复后再验。临时探针 `backend/tests/test_tmp_review_imports.py` 验证 9 项后已删除（不入库），日志 `tmp/imports-review-r8-backend-edge.log`。未写开发库。
- **约束基线**：`AGENTS.md` 的 C1/C2/C3、BE-01/04/06/07、FE-01/04/05、§8 校验一致性；视觉冲突以 `DESIGN.md` 优先（≤640 表格转卡片列表）。

---

## 1. 总体结论

- 确认 **3 项高危缺陷**（均与回款入账/页面可用性直接相关）**已修复**：已入账行可再次人工匹配、确认预览与后端当前可确认集合不一致可多入账未展示行、解析轮询一次失败即永久停摆。
- 确认并修复 **中低危**：已关闭 failed 批次可重试、人工原因 NUL 导致 500、公式/非法支行可进入人工匹配、仅额外列有内容行被静默丢弃、确认/匹配/凭证冲突后不刷新、批次切换旧响应覆盖、首屏 401/403 与深链重试降级、历史解析批次只读轮询困住、原值展示丢失、≤640 表格横向滚动、迁移与 ORM 唯一约束漂移、ZIP/宽表资源边界、支行匹配 O(R×B)、超过 500 行组件拆分、若干 a11y/文案小项。
- **修复后状态**：无已知未解决高危缺陷；残留/未覆盖项见 §5。
- **最终基线**：后端 `pytest -q` **595 passed, 1 skipped, 1 warning（467.82s）**；`ruff check .` 通过、`ruff format --check .` **265 files already formatted**；前端 `pnpm typecheck` 0 错、`pnpm lint` **0 error（8 条既有 warning）**、`pnpm test` **104 passed**、`pnpm build` 成功；小程序 `pnpm typecheck` 0 错、`pnpm test` 2 passed；`./scripts/gen-api.sh` 重生成 PC/小程序类型成功。临时边界复现 **9 passed**。
- **修复提交**：`0748246`（后端 + 生成类型，`fix(finance)`）、`127d2f8`（前端，`fix(finance)`）、本报告所在 `docs(finance)` 提交；详见 §6。

---

## 2. 高危缺陷（已修复）

### H1｜已入账明细仍可再次人工匹配，破坏行—回款—订单来源一致性（维度 3/4/6，数据完整性）

- **位置（修复前）**：`backend/app/services/finance/imports/commands.py:202-252` 只校验批次/最新/解析/data_issue/目标订单，未检查该行是否已有 `FinanceReceipt.import_row_id`；`queries.py:164-182` 的 `posted` 优先用 receipt，而 `matched_order` 取已被改写的 `row.finance_order_id`。
- **触发场景（隔离接口实测，修复前）**：上传“张伟 2750000 4950 …”→ `POST .../confirm` 生成 `FinanceReceipt`（行 posted）→ 同批仍是最新且未关 → `POST .../rows/{row_id}/match` 指向另一已放款且对公未结的“王芳”并填合法 reason → **200**；`row.finance_order_id`、`manual_reason`/操作人已被改，receipt 仍属原订单；页面同一条已入账行显示新订单号 + 原回款号。
- **影响**：已入账终态可被改写，回款来源/审计与明细/匹配订单不一致，财务对账可追溯性破坏（虽未重复生成回款）。
- **修复**：`commands.py:230-232` 在锁内查 `FinanceReceipt.import_row_id == row.id`，有回款返回 **409 / code 40956 / “该行已入账，不可再次人工匹配”**；`common.py` 新增 `CODE_ROW_POSTED`。`054` §5.4 同步错误码。
- **回归**：修复后 `confirm → match` 返回 409 / 40956（在赋值前拒绝，原 receipt 与行字段未被改写）（`tmp/imports-review-r8-backend-edge.log`，9 项中的 posted 重匹配用例）；后端全量 595 passed。

### H2｜确认抽屉预览与后端“当前全部 ready 行”不一致，可把未展示给用户的 ready 行一并入账（维度 3/6/7）

- **位置（修复前）**：`frontend/.../imports-confirm-drawers.tsx:27-49` 的预览由打开时 `detail.rows` 的 ready 行生成，`confirmFinanceImportBatch(batchId)` 只传批次 id；`backend/.../confirm.py:77-90` 在锁内重算后确认“届时全部 ready 行”。
- **触发场景**：打开确认抽屉（显示 N 行/金额）后，另一用户把一条异常行人工匹配为金额相符，或订单状态变化使某行变 ready；本用户未刷新直接点“确认入账”。后端按当前全部 ready 提交，实际行数/金额 **多于预览**，可能生成未展示给用户的回款。属非预期资金入账。
- **修复**：新增 `FinanceImportConfirmRequest.expected_row_ids: list[int]`（≤2000、1..2^31-1 校验，Pydantic 为源，`./scripts/gen-api.sh` 已同步 PC+小程序）；前端确认请求携带预览 ready 行 id；`confirm.py:79-83` 在锁内当前 ready id 集合与 `expected_row_ids` 不一致立即 **40953**（不写任何回款）。兼容未带 body 的旧调用（仍为原行为）；前端 409/422 后保留弹窗错误并刷新详情。
- **回归**：先传只含 1/2 的 `expected_row_ids` → 409 40953，receipt 数 0；传完整 2 行 → 200，`posted_count=2`。负 id → 422 含 `fieldErrors.expected_row_ids`（临时 9 项）。`docs/To-do/053/054` 已同步。

### H3｜解析轮询遇一次网络错误即永久停摆，且错误条在解析中不可见（维度 5，用户可感知严重退化）

- **位置（修复前）**：`frontend/.../imports-client.tsx:107-137` 的轮询 `catch` 只 `setPollError`、未安排下一次 tick；`refreshCurrent:152-169` 成功后清 `pollError`，但 `pollingId/pollingStatus` 未变，effect 不会重启；`pollError` 条仅在解析完成后的分支渲染（原 373-383 行），解析中用户看不到错误也无法点。
- **触发场景（代码路径确认）**：`parse_status=parsing` 时任意一次 `GET /finance/imports/{id}` 网络抖动→定时链终止；页面永久 spinner，上传按钮禁用、历史卡不渲染，只能整页刷新。点“刷新状态”（若可见）成功仍停在 parsing 也不会再 poll。
- **修复**：轮询错误条提升到解析态上方可见（`imports-client.tsx:421-436`），新增 `pollNonce`；`refreshCurrent` 若仍 pending/parsing 递增 `pollNonce` 重启 effect（`imports-client.tsx:188-203`）；历史只读 parsing 批次不再进入 `currentParsing`（按 `detail.id === latestId`），不自动轮询并保留下方历史可切换（`imports-client.tsx:89-92,438-456`）；`refreshList` 失败有显式错误条+重试，并会静默刷新当前详情 `read_only`。
- **回归**：`pnpm typecheck`、`pnpm lint --quiet`、`pnpm test`、`pnpm build` 通过；无浏览器 E2E（⚠️见 §5）。

---

## 3. 中危 / 中低危问题（已修复）

### M1｜已关闭的 failed 批次仍可 retry
- 位置：`commands.py:177-181`（新增 closed 早退）。原逻辑只查 latest + failed；坏 xlsx→parse_failed→close 成功→retry 返回 202 并把已关闭批次置 pending/再次解析。
- 修复：`closed_at is not None` → **409 40951**；错误优先级与 manual/confirm 一致。
- 回归：临时探针（`closed retry`）修复前 202、修复后 409；`docs/To-do/054` retry 行补“仅最新且未关闭”。

### M2｜人工匹配 reason 接受 NUL，落库时 500 而非 422 fieldErrors
- 位置：`schemas/finance_imports.py:139-154`。原 validator 只 strip/len；`reason="人工核对\u0000说明"` 通过，写 `manual_reason` 后 audit JSONB 抛 psycopg `UntranslatableCharacter` → 500（已实测）。
- 修复：Pydantic validator 拒绝 `\x00` 与不可 UTF-8 编码字符（**422，fieldErrors.reason**）；前端 `maxLength=200`、trim 同值。
- 回归：临时探针断言 422 + `code !=0` + `message` + `fieldErrors.reason`。

### M3｜公式/非文本/超长“银行支行”与主贷人公式不是 data_issue，可绕过“格式异常不得人工匹配”
- 位置：`parsing.py:210-236`（client/branch 分支），`common.py:41-48`、`matching.py:139`，`queries`/`frontend imports-detail-table.tsx` FORMAT_ERROR_CODES。原 `_is_formula` 仅金额/日期用；支行非字符串/超 200 仅置 `branch_name=None` → `branch_unresolved`、`can_manual_match=true`；主贷人 `=HYPERLINK(...)` 也被当文本。实测 `parse_workbook` data_issue=None。
- 修复：新增 `branch_invalid`（label “银行支行异常”，DATA_ISSUE_LABELS/EXCEPTION_LABELS/前端 FORMAT_ERROR_CODES 同步）；client/branch 公式、client 非文本、branch 非文本或 >200 记 data_issue（不可人工匹配）；空白支行仍按字段清单“缺失→branch_unresolved 可人工匹配”。054 §3.3/4.1/字段清单已同步。
- 回归：临时探针 `branch_invalid` 两行通过；原 5 个 finance import 测试通过。

### M4｜仅额外列有内容的行被静默忽略（Base 字段清单一唯一来源）
- 位置：`parsing.py:197-199` 原 `any(_has_content(values[i]) for i in positions.values())`。`docs/Base/字段清单-回款导入.md:26` 要求“有任意单元格内容的行都保留”；`054:181` 原来相反。实测仅第 6 列有值的行被当空行 → “文件中没有可导入的数据行”。
- 修复：改为 `any(_has_content(value) for value in values)`（整行）；仅额外列的行现在保留为缺必填项的 `client_invalid` 异常行；054 §4.1 同步为 Base 口径。
- 回归：临时探针 `extra_column_only_row_is_retained` 由抛错变 1 行 `client_invalid`。

### M5｜确认/关闭/匹配/凭证冲突后不刷新当前详情（053 §3.6明确要求）
- 位置：`imports-confirm-drawers.tsx:54-59,186-192` 原 catch 只 setError；`imports-match-drawer.tsx:117-119`、`imports-client.tsx:244-250` 同理。修复：确认/关闭 catch 409/422 → `await onRefresh()`（`refreshDetailById` 锁当前 id 后 apply，不关弹窗不清 error）；`canSubmit` 从 `detail.read_only/closed_at` 派生并在刷新后自动禁用；匹配 409 刷详情并 `canSubmit` 需 `row.can_manual_match`；凭证取 `fieldErrors.voucher` 并在批次卡显示（`voucherError`），409 刷新。上传抽屉 `fieldErrors.file` 只放 `fileError`，不再重复两个 role=alert。
- 回归：typecheck/lint；代码路径复核（无浏览器 E2E，⚠️）。

### M6｜批次切换无响应栅栏：迟到的旧响应覆盖新批次/URL，旧上下文仍可操作
- 位置：`imports-client.tsx:171-186` 原 `openBatch` 只挡并发，`submitVoucher/handleConfirmed` 等无条件 `setDetail`；`loadingBatchId` 期间原批可操作。新增 `detailIdRef` + `applyDetail`（`imports-client.tsx:70-86`）；所有异步回写校验 captured id（`refreshCurrent:188-203`、`submitVoucher:259`、`retryParse`、`for...`、`handleConfirmed:317`、`handleClosed:324`、`handleMatchDone:334`）；`openBatch` 先关抽屉并拒绝 `voucherBusy`/loading 并发；header upload 在 `loadingBatchId!==null` 禁用；`ImportDrawers` 按当前 detail 渲染、关闭统一清 matchRowId。已修 `poll`/list 静默刷新亦按 `detailIdRef`。
- 回归：typecheck/lint pass；无 E2E。

### M7｜失败态恢复路径损坏 + 首屏 401/403 降级
- 原问题：`submitUpload` 不清 `failed`（详情失败后上传成功仍被 `failed||!list` 错误页遮）、list 失败时 header upload 未禁用而抽屉 `drawer==="upload" && list` 不渲染（空点）；`retryInitial→reloadAll()` 不传 target，`?batch=B` 详情失败重试后跳最新且 URL 仍 B；首屏 `serverGet` 401/403 被当通用加载失败（`page.tsx:30-54`），用户不跳登录/无权限态。
- 修复：`imports-client.tsx:359-416` 用 `!list`/`!detail` 区分两类错误并始终显示历史+页脚；state 去 `failed`；`retryInitial` 传 `targetId`（初始 `initialTargetId`/applyDetail setTarget）；`submitUpload` applyDetail；header upload `!list||currentParsing||retrying||loadingBatchId` 禁用；page.tsx `Promise.all([getCurrentUser(), searchParams])` 并行、401 redirect 保留 `?batch` returnTo+reason、403 Forbidden、list/detail 各自处理。
- 回归：typecheck/lint；临时接口未覆盖页面；静态复核。

### M8｜历史只读 parsing 批次被只读轮询+无导航困住；错误条可见性
- 位置：`imports-client.tsx:89-92,438-456` 原 `parsing = detail...` 无 latest 判断，历史 stale parsing 也轮询；解析分支不渲染历史/返回，header upload disabled → URL 固定该批，只能换地址。修复：`currentParsing` 需 `detail.id===latestId`；历史只读走 `ImportParsingState readOnly`（`imports-state-panels.tsx`）并始终 `ImportHistoryCard` 可切换；`pollError` 全局解析态可见；`refreshList` 失败 banner+重试；`refreshList` 后用 latest 刷新当前 detail 的 `read_only`（`imports-client.tsx:99-105`）。
- 回归：typecheck/lint。

### M9｜明细未完整显示模板原文（姓名/支行展示归一值）
- 位置：`imports-shared.ts:63-79` 原先 `client_name/branch_name` 后 raw；后端 `normalize_text` NFKC/折叠。触发：`张　三` 显示 `张 三`，违反“完整显示五列原值”。修复：`displayClient/displayBranch` 有非空 raw 优先；`imports-detail-table.tsx:196,211`、`imports-match-drawer.tsx:154-160` 加 `whitespace-pre-wrap`；金额/日期仍按规范格式化；无效 raw fallback。
- 回归：typecheck/lint。

### M10｜≤640px 明细/历史表仍横向滚动，违反 DESIGN.md 硬规则
- 位置：原 `imports-detail-panels.tsx:363-366,672-673`；`DESIGN.md:450,610` “≤640px 必须转卡片列表，绝不横向滚动”，053 原写“窄屏横向滚动”冲突以 DESIGN 为准。修复：`imports-detail-table.tsx:149,259` 桌面 `hidden min-[641px]:block` 原 table，移动 `<article>` 卡片（全五列+匹配订单+核对/人工匹配）；`imports-history-card.tsx:101,137` 移动卡片；053 §3.5/§3.7/§5 同步。
- 回归：typecheck/lint/build。

### M11｜a11y / 输入反馈小项
- `imports-upload-drawers.tsx:322-365` file input `aria-invalid/aria-describedby` + error id，去掉重复 alert；`chooseFile` 非法清 input.value 允许重选；`imports-match-drawer.tsx:289-310` textarea `aria-required` + hint id `aria-describedby`；upload 移除按钮 `size-11`、history 查看按钮 `min-h-11` 触控；`imports-detail-panels.tsx` flow 四步在 closed 无入账时写 `本批未入账`；`candidateHint` 多候选映射空时“候选已失效”不再显示“无同名订单”；删除未用 `caliberLabel`；若干 leading/rounded 回到 DESIGN 档位。
- 回归：typecheck/lint/build。

### M12｜迁移唯一索引 vs ORM UniqueConstraint 漂移（后续 autogenerate/rollback 风险）
- 位置：`backend/alembic/versions/20261218_0029_finance_imports.py:125-127` 建 `CREATE UNIQUE INDEX uq_finance_receipts_import_row`，原 `models/finance.py:34` 却是 `UniqueConstraint` 同名；`conftest` metadata.create_all 掩盖；回滚 DROP INDEX 对 constraint schema 会报依赖。
- 修复：ORM 改 `Index("uq_finance_receipts_import_row","import_row_id",unique=True)`（`models/finance.py:32-35`）与迁移一致；metadata 测试可发现。⚠️ 未实跑 upgrade/downgrade（见 §5）。

### M13｜ZIP/超宽表资源耗尽边界
- 位置：`parsing.py:153-181` 原只限压缩前10MB/2000非空行；<10MB zip 可解压爆内存/超宽 dimension 可爆炸。修复：`ZipFile.infolist` 成员≤512、`file_size` 总和≤100MB、`sheet.max_row/column`≤10000×256，超出 `ImportFileError`；054 §4.1 记录保护值，业务只按非空行≤2000仍成立。⚠️ 未做真实 zip bomb 压测。

### M14｜支行匹配 O(R×B) 重复 normalize；候选搜索归一不一致
- `matching.py:88-109` 原每行×每机构反复 normalize；改 `branches_by_name` 字典型（O(R+B)），匹配语义不变；`queries.py:324-336` haystack 加 `normalize_text` 与 query 同 NFKC（全角/多空格可搜）。
- 残留：`list_import_candidates` 每次仍 `load_active_calcs` 全量计算（`queries.py:314-315`），现有量级可接受，未压测；见 §5。

### M15｜867 行 `imports-detail-panels.tsx` 违反 >500 行必须拆分
- 拆为 `imports-client(500)`、`imports-detail-table(333)`、`imports-history-card(179)`、`imports-overview-panels(416)`、`imports-state-panels(129)`、`imports-page-header(57)`、`imports-dialogs(83)`、`imports-mobile-field(29)`，全部 ≤500；client 拆出 header/drawers。`wc -l` 复核。

### M16｜文档/测试叙述与实现不符（已更正）
- 053/054 原“自动化验证完成”夸大为覆盖并发/原子/同项冲突/旧 attempt/凭证替换/写 403/审计无 PII（实际仅 5 个 test 函数）；052/字段清单承诺“超时可重试”与 054 §1.2/§5.3 正文互斥。已在 `docs/To-do/052,053,054` 与 `docs/Base/字段清单-回款导入.md` 标注实际覆盖与未覆盖（⚠️），将超时明确为“本期未实现，需另立需求”，不把未做功能假称完成。
- 其余低：合法与无效显示、`ImportStatusBanners` 成功条按累计而非“最近一次”措辞未改；仍属展示文案观察（未修）。

---

## 4. 校验一致性矩阵（维度 7）

| 字段 | 规则（字段清单） | 前端（内联/FE） | Pydantic / Query | Service / 解析 | 结论 |
|---|---|---|---|---|---|
| upload `file` | `.xlsx`、非空、≤10MB、≤2000 非空行 | `validateImportExcelFile` size/ext + accept | `File()` optional | `_read_upload` 422 `fieldErrors.file`；`parse_workbook` 行数/zip/列/行范围 | 一致（新增资源阈值已入 054） |
| `caliber` | 五选一必填 Literal | `CALIBER_OPTIONS` 5 项、未选禁提交 | `Form()` `Literal[...]` | `create_import_batch` 校验 | 一致 |
| 主贷人名字 | 必填文本，NFKC/空白→1–50，公式拒绝 | 只展示原值 | 无字段（Excel 行） | `parsing.py:207-216` `client_invalid` | 修复后一致 |
| 商贷金额 | 数值/纯十进制，≥0，≤2位，Numeric(14,2) | 仅展示格式化 | — | `_parse_loan` Decimal quantize 不四舍五入 | 一致 |
| 结算金额 | >0 同上 | — | — | `_parse_settlement` | 一致 |
| 银行支行 | 必填文本 1–200，NFKC；缺失可人工 | 原值显示 | — | `parsing.py:220-230` 新增 branch_invalid；空白→branch_unresolved | 修复后一致（空 vs 格式已注） |
| 回款日期 | Excel date 或 YYYY-MM-DD，≤上海今天 | `displayDate` 原值 fallback | — | `_parse_date` date_future/date_invalid | 一致 |
| `q` | ≤64 | maxLength 64 | `Query(max_length=64)` | `normalize_text(...).casefold()` | 一致 |
| `reason` | 1–200，trim，无 NUL | textarea maxLength200 + trim | `FinanceImportMatchRequest.reason` validator | 存 manual_reason/audit | 修复后一致；NUL 422 fieldErrors.reason |
| `finance_order_id` | int 1..2^31-1，已放款有本批未结 | 候选选择 | `Field(ge=1,le=2147483647)` | `manual_match` active/disbursed/item.outstanding>0 → 422 fieldErrors | 一致 |
| `voucher` | PDF/JPG/PNG/WebP ≤10MB，`fieldError.voucher` | validateImportVoucherFile | `File()` | `storage.read_voucher` | 修复后前端消费 `fieldErrors.voucher` 一致 |
| `expected_row_ids` | 新确认请求：list[int]≤2000，1..2^31-1，集合等于锁内 ready | `readyRows.map(id)` | `FinanceImportConfirmRequest` + validator | `confirm.py:79-83` set 比较→40953 | 一致（补生成类型与 054） |

**边界冒烟**：临时 pytest 9 项：posted rematch 40956、closed failed retry 40951、NUL reason 422 fieldErrors.reason、confirm 缺 expected→40953/全量→200、负 expected→422 fieldErrors.expected_row_ids、branch/formula data_issue、extra-column 行保留、zip/列数限制，**9 passed**。缺 file/缺 caliber/query 超长由既有 FastAPI 422 handler 统一生成 `code/message/fieldErrors`（原测试仅断言状态）；未逐项断言字段键（⚠️未覆盖，handler 逻辑 `errors.py:97-177` 已核对）。

---

## 5. 七维度结论与残留 / 未覆盖

1. **类型规范与格式**：S1 `gen-api.sh` 重新生成 PC/小程序类型仅新增 `FinanceImportConfirmRequest`（schema diff 13+/1−/each），生成文件互算一致；无新增 `any`。组件拆分后全部 ≤500，ruff/tsc/eslint 过。⚠️ 未做全仓 API drift 自动 diff（生成器已跑）。
2. **依赖安全与信息防护**：窗口内无 `package.json`/`pyproject`/lock 变更（无新增 CVE 面）；扫描新增代码/设计/文档未见真实手机号/身份证/密钥，PII 仍仅假数据。公式输出强制文本已用既有测试验证；新增公式拦截、zip 资源边界；NUL/孤儿原因已挡。未跑依赖漏洞扫描。
3. **输入校验与权限**：11 个 `/finance/imports*` 都在 router 级 `require_permission("finance.order.view")`，无新增权限键；新 `expected_row_ids` 强校验；row/batch int4 越界 404；上传 extension/size/zip/sheet；posted 重匹配、closed retry 修复。⚠️ 写接口 403 未有自动化测试（只有原 viewer GET list/template 403）。
4. **数据库/性能**：`FinanceReceipt.import_row_id` 唯一索引与 ORM 对齐（真实迁移未实跑）；确认锁批次→父订单→财务单升序后重算→单事务回执/结算/审计 + 唯一约束；无新 N+1（导入批次号批量查询）；支行匹配 O(R×B)→O(R+B)。⚠️ `list_import_candidates` 每次全量 `load_active_calcs` 仍是 O(全量订单) 性能风险（1200 单级可接受，未压测）；未做并发锁压测（无自动化覆盖）。
5. **异常处理与日志**：全局 AppError/422 handler 结构核对，fieldErrors key 可达前端；轮询/列表/批次切换错误态与重试已恢复；日志仅 batch_id/exc_type，不打印原行；`README`/证据未含真实 PII。⚠️ 前端无真实浏览器 E2E；原 real-stack 验收来自 prior commit 记录，本轮未复跑 Chrome。
6. **契约一致性与可维护性**：Pydantic→gen-api→前端 API type 同源；054 补 request/error/limits，Base 字段清单对齐；迁移/模型约束漂移修；超时承诺按真实范围更正（**未实现自动回收**：后台 worker 崩溃/进程重启 parsing 批次仍会停留，仅能重新上传新批；054 §1.2/§5.3 明示不在本期，需另立需求）。⚠️ 原 595 full baseline 通过；迁移 upgrade/downgrade 未实跑（元数据 + 静态 + create_all 覆盖）。
7. **前后端校验一致性**：见 §4 矩阵；涉及字段全部对齐（含新增 confirm 结构）；无遗留 Zod（本页无 react-hook-form/Zod，全部内联 + 服务端）。
8. **测试实况**：仓库仅 5 个 `tests/test_finance_imports.py` test 函数，**没有**自动化覆盖原子回滚/并发确认/同项冲突/旧 attempt 覆盖/凭证替换删除/写 403/审计无 PII/迁移回滚；这些是本轮明确 ⚠️ 未覆盖，不能把 595 passed 解读为已验收全清单。按 skill 不新增仓库单测，临时边界探针 9 项已跑完并删；若后续需要把这些转为自动化需按验收计划补齐。
9. **文档**：`docs/evidence/README.md` 已登记本报告；`docs/To-do/052/053/054` 与 `docs/Base/字段清单-回款导入.md` 回写本次修复与真实覆盖；`docs/evidence/REPORT-...r8.md` 本文件。

---

## 6. 修复提交记录（按模块拆分）

> 每项修复后复验；代码提交先于 docs，提交前 `git diff --cached --stat` 逐项核对；未混入无关文件。

| 序 | commit | scope | 涉及文件 | 修复内容 | 复验 |
|---|---|---|---|---|---|
| 1 | `0748246` | finance | `backend/app/api/routes/finance_imports.py`、`models/finance.py`、`schemas/finance_imports.py`、`services/finance/imports/{commands,common,confirm,matching,parsing,queries}.py`、`frontend/src/types/api.ts`、`miniapp/types/api.d.ts` | H1/H2、M1/M2/M3/M4/M12/M13/M14 后端与生成类型 | 临时 9 项通过；全量 595 passed/1 skip；ruff check/format；gen-api |
| 2 | `127d2f8` | finance | `frontend/src/app/(workspace)/finance/imports/page.tsx`、`frontend/src/lib/api/finance.ts`、`frontend/src/components/custom/finance/imports/*`（含 7 新拆文件、删 867 行旧文件） | H2/H3 前端、M5/M6/M7/M8/M9/M10/M11/M15 | typecheck 0、lint 0 error 8 warn、104 tests、build 通过；wc ≤500 |
| 3 | 本报告 `docs(finance)` 提交 | docs | 本报告、`docs/evidence/README.md`、`docs/To-do/{052,053,054}`、`docs/Base/字段清单-回款导入.md` | 审查记录、规范更正、真实测试/未覆盖说明 | `git diff --check`；文档与代码逐项对照 |

- 证据（本地 `tmp/`，不入库）：`imports-review-r8-backend-edge.log`（9 passed）、`imports-review-r8-pytest.log`（595 passed,1 skipped）、`imports-review-r8-ruff-check.log`、`imports-review-r8-ruff-format.log`、`imports-review-r8-tsc.log`、`imports-review-r8-lint.log`（8 warn/0 err）、`imports-review-r8-fe-test.log`（104 pass）、`imports-review-r8-build.log`。
- 未提交：无（docs 提交后工作树干净）；临时 `backend/tests/test_tmp_review_imports.py` 已删除，仅 `tmp` 日志留存。

---

## 7. 最终验证命令与输出摘要

| 范围 | 命令 | 结果 |
|---|---|---|
| 后端全量（隔离测试库） | `backend/.venv/bin/pytest -q` | **595 passed, 1 skipped, 1 warning — 467.82s** |
| 后端边界复现 | `backend/.venv/bin/pytest -q tests/test_tmp_review_imports.py`（临时，已删） | **9 passed**（posted 409/closed 409/NUL 422/confirm 40953+200/branch_invalid/extra row/zip-col limit） |
| 后端 lint/format | `.venv/bin/ruff check .`、`.venv/bin/ruff format --check .` | All checks passed；265 files already formatted |
| 前端 | `pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm build` | tsc 0；eslint 0 error（8 条既有 warning）；104 passed；build 成功（38 pages） |
| 小程序 | `pnpm typecheck`、`pnpm test` | tsc 0；2 passed |
| 生成类型 | `./scripts/gen-api.sh`（UV_CACHE_DIR 指向 workspace） | export OpenAPI + frontend/miniapp openapi-typescript 成功；类型新增 `FinanceImportConfirmRequest` |
| 代码卫生 | `git diff --check`；`wc -l` 组件 | 无 whitespace；全部 import 组件 ≤500；未跟踪临时脚本已删 |

**未发现高危缺陷之外的未修复高危项；修复后整体审查通过（以上 ⚠️ 项明确未覆盖，不做假成功）。**
