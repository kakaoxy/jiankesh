# 合作银行模块验收报告

- 验收对象：`docs/To-do/002-合作银行模块.md`（v0.2，🚧 开发中）
- 代码基线：`0c782fe`（首次验收时基于 `97c5c21`；2026-12-05 复审在工作区修复后重跑了关键套件）
- 验收时间：2026-12-04
- 环境：复用本机已运行的开发栈（前端 `http://127.0.0.1:3000`、后端 `http://127.0.0.1:8000`、PostgreSQL 容器 `jiankesh-db-1` 端口 5433）。`./dev-start.sh status` 显示 8000/3000 已被占用，**未重启进程**；验收针对当前工作区代码的热更新结果
- 数据：每次写操作用例前执行 `cd backend && .venv/bin/python scripts/seed_bank_demo.py --reset`，结束后再次 reset 复原（banks=9 / branches=9 / policies=14 / officers=31）

## 结论

功能验收通过，未发现阻塞项；发现并修复 10 个缺陷（含 2 个高危：离职恢复静默失败、政策矩阵切机构后 0 版），另有 6 项文档与实现的口径/文案偏差待确认。**暂不归档到 `docs/Done/`**，需先确认偏差处理方式（改文档或改实现）。

- Playwright：22:47 的 32 条合并运行（核心 19 + 响应式 13）全部通过（`test-output/core-responsive-final.txt`）；变更 5 条见 `mutations-final.txt`，全功能 12 条见 `full-functional-final.txt`。22:03 的 `core-final.txt` 是修复前运行（1 failed / 18 passed），不作为最终证据
- API 断言：`api_check.py` 23 条通过，实际覆盖 A5–A8、D1–D3、P2（`test-output/api-check-full.txt`）；A1–A4 的只读脚本产物无效，见下方 ⚠️
- 数据脚本：D2 31 行逐行核对、D3 9 家返点逐行核对，0 差异
- 回归：后端 pytest 190 passed、前端 e2e 6 passed、`pnpm test` 14 passed、`tsc --noEmit` 通过、ruff check/format 通过、alembic 升降级通过

## 覆盖矩阵

| 编号 | 结果 | 证据 / 说明 |
|------|------|-------------|
| V1 名册骨架 | ✅ | `screenshots/v2-banks.png`；KPI 9/4/5/24、警告条、9 行名册 |
| V2 列序与空值 | ✅ | 9 列顺序、`—` 空值、返点/奖励单位、建行 0 人红字 |
| V3 中信详情 | ⚠️ | 数据与内容通过；页面用 Tab（政策管理/信贷员/基础信息）替代文档的并列卡片；头部文案为「在职 3 人 · 离职 1 人」而非「3 名信贷员」 |
| V4 政策矩阵 | ✅ | `screenshots/v4-policies.png`；默认今天、V3 高亮、图例三项、签单笔数 `—` |
| V5 信贷员名册 | ✅ | `screenshots/v5-officers.png`；31 条、24/7 筛选、座机演示号 `021-00000001`、覆盖 9 格 |
| V6 抽屉宽度 | ✅ | 银行/机构 640、信贷员 600、政策 620；Esc 关闭 |
| I1 左栏筛选 | ✅ | 点击机构过滤、再点取消、KPI 不随筛选变化 |
| I2 搜索与空态 | ✅ | 名称/简称/区/奖励命中；空态文案 + 清除筛选 |
| I3 更新政策默认值 | ✅ | 预填现行 V4 三档返点与生效日 |
| I4 脏表单放弃确认 | ✅ | 弹「放弃未保存的修改？」；按钮文案「继续编辑」与文档「取消」不一致 |
| I5 键盘可达与横滚 | ✅ | 修复后表格容器 `tabIndex=0` + `role=region` + 焦点环 |
| I6 详情新增信贷员锁机构 | ✅ | 机构下拉禁用并预选中信 |
| I7 历史日期匹配 V3 | ✅ | 功能与高亮正确；结果文案为「V3 · 历史版本 / 2026-01-01 → 2026-11-30」，非文档整句 |
| I8 建档前日期 | ✅ | 功能正确；文案「建档前，无适用口径」为简写 |
| I9 离职筛选 | ✅ | 离职 7 人，含唐雪 |
| I10 座机搜索 | ✅ | 输入 `021` 命中顾一帆 |
| I11 离职校验 | ✅ | 空离职日提示「请选择离职日期」（已修文案） |
| I12 抽屉 URL 还原 | ✅ | `?drawer=create`、`?drawer=edit&id=5` 修复后可打开并还原 |
| A1 roster | ✅（人工核对） | 9 条；summary 全部字段与文档一致；无脚本产物 |
| A2 branch 2 | ✅（人工核对） | V4、`{active:3,left:1,total:4}`；无脚本产物 |
| A3 resolve | ✅（人工核对） | 11-18/11-30→V3，12-01→V4，2025-03-17→before_first；before_first 的 message 与 I8 文案不同（前端自行组文案） |
| A4 无权限 | ✅（人工核对） | sales `shenjh` → 403 `{"code":40301,"message":"无访问权限"}` + request_id |
| A5 银行简称唯一 | ✅ | 409/40920；新建 201；再次重名 409/40920 |
| A6 政策回溯 | ✅ | 2026-11-01→422/42211；2025-01-01→422/42212 |
| A7 发布与收口 | ✅ | V5 pending/current；V4 `effective_to=2027-01-31`、`is_current=false`、状态仍 `effective`（按今天判定，符合 §5.3）；名册切 7.0‰ |
| A8 手机号唯一 | ✅ | 跨机构同号 201；同机构同号 409/40923 |
| D1 名册 9 行 | ✅ | 名称/区/返点与 §10.1 一致（脚本核对） |
| D2 24/7/31 逐行 | ✅ | 31 行姓名/机构/电话数字/状态/离职日逐行核对，0 差异 |
| D3 9 家返点 | ✅ | 逐行核对，0 差异 |
| D4 建行警告 | ✅ | `/banks`、`/officers` 均出现并可跳建档抽屉 |
| D5 覆盖卡 | ✅ | 8/9；建行红 0 人，其余 3 人 |
| D6 建档/发布人 | ✅ | 中信「建档 2025-03-18 林晚晴」；V4 林晚晴 2026-11-28；V3 沈嘉禾 |
| P1–P4 日期边界 | ✅ | 2026-11-18→V3、2025-07-01→V2、2026-12-02→V4；before_first 无高亮 |
| P5 发布 V5 | ✅ | 矩阵 5 版、待生效、V4 区间收口、名册同步 6.6‰ |
| P6 签单笔数 | ✅ | 未接订单，矩阵显示 `—` |
| R1 改离职 | ✅ | 保存后行/详情/名册同步（在职 2 · 离职 2） |
| R2 只返回在职 | ✅ | API `status=active` total=2，不含唐雪 |
| R3 恢复在职 | ✅ | 修复后保存成功，状态回在职 |
| R4 审计脱敏 | ✅ | `/system/audit` 可见「编辑信贷员」；详情手机号 `******`，不含明文 |
| 响应式 | ✅ | 1920/1024/390 四路由无页面级横向溢出；1024 顶部机构下拉（修复后）；390 表格容器内横滚 |

## 已修复缺陷

| # | 级别 | 问题 | 根因 | 修复 | 复验 |
|---|------|------|------|------|------|
| F1 | 高 | 编辑唐雪选「在职」后保存无反应 | `StatusToggle` 只改 status，隐藏的 `leave_date` 仍有值，zod 报「在职时无需填写离职日」，错误不可见 | `officer-drawer.tsx:329-340` 切回在职时清空 `leave_date` | R3 通过 |
| F2 | 高 | 切机构后立刻改日期，政策矩阵显示「共 0 版」 | 日期变更以 `withVersions=false` 发请求并递增 token，作废了仍在进行的版本列表请求，`versions` 永远停在 `[]` | `policies-client.tsx:133-136`：版本为空时补拉版本 | P1–P4 / I7 通过 |
| F3 | 中 | `/officers?drawer=create`、`?drawer=edit&id=5` 打不开抽屉 | 实现只认 `drawer=officer|officer-edit` | `officers/page.tsx` 增加映射并兼容旧值；客户端写 `create/edit` | I12 通过 |
| F4 | 中 | 座机显示成「0210-000 0001」 | `formatPhone` 用 `^(0\d{2,3})` 贪婪分组，把 021 拆成 0216 | `bank-utils.ts:29` 非 11 位手机一律原样返回 | V5/I10 通过 |
| F5 | 中 | 详情页信贷员 Tab 4 行（含离职），与「3 行 + 1 人离职」不符 | Tab 直接渲染全部 officers | `detail-tabs.tsx:147` 仅渲染在职，数量与空态同源 | V3 通过 |
| F6 | 中 | 1024 宽仍双栏，右表截断 | 布局 `lg:` 就启用 296px 侧栏 | `banks-client.tsx` 新增 `BranchFilter`（原生 select + 银行分组），`xl:` 起才显示侧栏 | 1024 用例通过 |
| F7 | 低 | 名册表格无法键盘横向滚动 | 滚动容器缺 `tabIndex` | `roster-table.tsx:56` 加 `tabIndex=0`、`role=region`、`aria-label`、焦点环 | I5 通过 |
| F8 | 低 | 多处直写十六进制色值 | 违反 §4.2 只写语义类 | 替换为 `text-faint` / `status-mock*` / `success` / `primary-text` / `status-planned*` | 视觉复核 |
| F9 | 低 | 离职日空值提示与文档不符 | 文案过时 | `loan-officer.ts:22` 改「请选择离职日期」 | I11 通过 |
| F10 | 低 | 演示电话使用真实号段 | seed 写入真实上海号码 | 30 个手机号改为 `13800000001`–`13800000030`、9 个座机改为 `021-00000001`–`021-00000009`（C2 假数据） | 后端 190/190；截图已随复跑更新 |

## 待确认偏差（未改动实现）

1. **详情页结构**：文档 V3/§4.3 要求「返点卡 + 信贷员卡 + 机构信息 + 版本记录」同屏并列；实现为 Tab 分段（政策管理/信贷员/基础信息）+ 右侧版本记录。功能等价、信息密度更高，但 V3 字面不通过。
2. **I7/I8 结果文案**：实现为「V3 · 历史版本」+ 日期区间、「建档前，无适用口径」；文档要求整句「该日期适用 V3（…）」「该机构在 2025-03-18 建档，之前无适用口径」。
3. **I4 按钮文案**：实现「继续编辑」，文档「取消」。
4. **V3 头部文案**：实现「在职 3 人 · 离职 1 人」，文档「3 名信贷员」。
5. **政策页查询参数**：文档写 `?branch=`，实现为 `?branch_id=`（验收按实现路径执行）。建议改文档。
6. **§10.3 座机落库示例**：文档示例 `021-00000001`（无空格）与同表展示 `021-0000 0001` 冲突；现按「原样展示」存无空格值，建议统一文档口径。

`miniapp/types/api.d.ts` 原为 72 行历史残留；2026-12-05 已按 `backend/openapi.json` 重新生成（3312 行）并 `pnpm typecheck` 通过，与前端生成类型一并纳入本次修复。

## 命令与证据

| 项 | 命令 | 结果 | 证据 |
|----|------|------|------|
| 后端单测 | `cd backend && .venv/bin/python -m pytest -q` | 190 passed, exit 0 | `test-output/pytest-final.txt` |
| Ruff | `.venv/bin/ruff check .` / `ruff format --check .` | 通过 / 103 files formatted | `test-output/ruff-*.txt` |
| 迁移 | 临时库 `jiankesh_accept`：upgrade → upgrade → downgrade -1 → upgrade | exit 0，已 DROP | `test-output/alembic.txt` |
| 类型 | `cd frontend && pnpm exec tsc --noEmit` | exit 0 | `test-output/tsc.txt` |
| Lint | `pnpm lint` | 0 error / 3 warning（react-hooks 编译器跳过，均在银行/信贷员抽屉） | `test-output/lint.txt` |
| 前端单测 | `pnpm test` | 14 passed | `test-output/pnpm-test.txt` |
| 仓库 e2e | `pnpm exec playwright test e2e/bank-module.spec.ts` | 6 passed | `test-output/e2e-bank-final.txt` |
| 验收 UI | `playwright test -c playwright.config.ts ui/core.spec.ts ui/responsive.spec.ts` | 32 passed | `test-output/core-responsive-final.txt` |
| 变更 UI | 先 seed --reset，再 `ui/mutations.spec.ts` | 5 passed | `test-output/mutations-final.txt` |
| 响应式 | `ui/responsive.spec.ts` | 13 passed | `screenshots/*-{1920,1024,390}.png` |
| API | `backend/.venv/bin/python docs/evidence/api_check.py` | 23/23，ALL PASS | `test-output/api-check-full.txt` |
| 只读 API | A1–A4 脚本 | ⚠️ 未取得有效产物（运行报 AttributeError） | `test-output/api-readonly.txt` |
| D2/D3 | 逐行核对脚本 | 0 差异 | `test-output/d2-rows.txt` |

`./scripts/gen-api.sh` 因 `uv` 缓存目录被沙箱拒绝（`~/.cache/uv` Operation not permitted）无法整体执行；已按等价三步手动执行：导出 OpenAPI、前端生成（无 diff）、小程序生成（发现历史漂移后回滚）。

## 未覆盖 / 不确定（⚠️）

- 暗色模式未逐页截图核对（仅按 token 静态检查）。
- 768–1023 断点未单独跑（390 与 1024 已覆盖）；抽屉在 <1024 的 `w-full` 未量宽。
- 加载骨架、错误态、403 页面仅在代码层核对，未逐一构造故障注入。
- 真实银行接口、对象存储、微信模板消息不在本模块范围。
- CI 未实际触发（本地等价命令已跑）；本轮删除 CI 中“导出后与自身比较”的恒真校验，真正门禁是生成类型 `git diff`。
- 复跑：核心+响应式 32/32、全功能 12/12、变更 5/5，日志见 `test-output/core-responsive-final.txt`、`full-functional-final.txt`、`mutations-final.txt`。

## 复跑方式

```bash
# 1) 数据复位
cd backend && .venv/bin/python scripts/seed_bank_demo.py --reset

# 2) 临时恢复依赖解析（验收目录不提交 node_modules）
ln -s ../frontend/node_modules docs/evidence/node_modules
ln -s ../../frontend/node_modules docs/evidence/ui/node_modules

# 3) 逐套执行
cd acceptance && ../frontend/node_modules/.bin/playwright test -c playwright.config.ts ui/core.spec.ts
../frontend/node_modules/.bin/playwright test -c playwright.config.ts ui/responsive.spec.ts
cd ../backend && .venv/bin/python scripts/seed_bank_demo.py --reset
cd ../acceptance && ../frontend/node_modules/.bin/playwright test -c playwright.config.ts ui/mutations.spec.ts
cd ../backend && .venv/bin/python scripts/seed_bank_demo.py --reset
cd .. && backend/.venv/bin/python docs/evidence/api_check.py
```

## 建议后续

1. 确认 6 项偏差的处理口径：优先更新文档第 4/7/9 节（Tab 结构、文案、`branch_id`），或安排一次详情页结构调整。
2. ~~单独修复 `miniapp/types/api.d.ts` 历史漂移~~（2026-12-05 已重生成并 typecheck 通过）。
3. 补暗色与 768 断点的截图核对。
4. 上述确认完成后再将 `docs/To-do/002-合作银行模块.md` 移入 `docs/Done/` 并补验收结论。

## 2026-12-05 复审修正

- 更正“37 条全部通过”的口径：最终合并运行为 32 条（核心+响应式）通过，另有变更 5 条、全功能 12 条分别通过；修复前的 `core-final.txt` 不再冒充最终证据。
- A1–A4 未取得有效只读脚本产物，`api_check.py` 实际只覆盖 A5–A8、D1–D3、P2；覆盖矩阵中 A1–A4 的“✅”应理解为当时人工/脚本核对，不是本报告可复验命令。
- 演示数据中的真实号段电话已全部替换为假号；核心/全功能/变更套件复跑后截图已重新生成（未变化的详情/政策截图不含电话）。
- `miniapp/types/api.d.ts` 漂移已修复；CI 未在远端触发，仍为 ⚠️。

## 2026-12-04 全功能交互复验

- 触发：用户要求用 Computer Use 对 `http://localhost:3000/banks` 银行模块逐项操作，覆盖新增银行/新增机构/更新政策等，确认功能正常。
- 方式：有头 Chrome（Playwright 驱动真实浏览器，1440×900）逐项点击、填写、提交、刷新，并在 390px 复验；不是 mock 或只调接口。
- 代码：`fc7b006`（工作区新增 `docs/evidence/ui/full-functional.spec.ts`，未提交）。
- 结论：**通过**。主流程、校验、权限、落库与页面联动均正常，本轮未发现产品功能缺陷。

### 本轮结果

| 套件 | 结果 | 证据 |
|------|------|------|
| 全功能交互（新增 12 条） | **12 passed** | `test-output/full-functional.log`；截图 `screenshots/full-bank-20261204/01–17` |
| 只读 UI（核心 19 条） | **19 passed** | `test-output/core-responsive-full.log` |
| 响应式（13 条：4 路由×3 断点 + 1024 机构下拉） | **13 passed** | 同上；`screenshots/*-{1920,1024,390}.png` |
| 既有变更套件（5 条） | **5 passed** | `test-output/mutations-full.log` |
| 后端银行相关 pytest | **76 passed** | `test-output/backend-bank-pytest.log` |
| API 验收脚本 | **23/23 ALL PASS** | `test-output/api-check-full.log` |
| 前端类型/ESLint | `tsc --noEmit` 通过；ESLint 0 error、3 个既有 React Hook Form warning | `test-output/frontend-check.log` |
| 后端 lint/format | ruff check 通过；103 files formatted | `test-output/backend-lint.log` |

全功能 12 条覆盖：银行必填/简称重复/仅保存银行；保存并新建机构与独立新建机构；机构地址/对接人/停用启用；首版政策及三项前端校验；第二版政策、旧版停止、按签单日解析与矩阵联动；倒签拒绝；信贷员新增/同机构手机号重复；信贷员联系方式/离职必填/恢复在职；名册分页、机构筛选、状态筛选与详情 Tab；银行 PATCH 落库；390px 无页面级横向溢出；销售角色 403（页面 + API）。

### 测试侧修正（非产品缺陷）

1. 简称重复用例最初误用完整行名「中信银行」，实际种子简称为「中信」，导致创建了脏数据；改回简称后 40920 正常。
2. 机构电话后端会去空格规范化，编辑抽屉回显为 `021-00000001`；用例按落库值断言，页面展示仍由 `formatPhone` 格式化为 `021-0000 0001`。
3. 信贷员表 `aria-label` 在 `<table>` 上，初始用例定位 `div[aria-label]` 找不到行；改为 `getByRole("table", { name: "信贷员名册" })`。
4. 政策矩阵在页面 hydration 完成前 `fill` 日期可能丢事件；增加 React 属性就绪等待后稳定通过。
5. 机构筛选清空后立即点状态 chip 存在 URL 竞态；增加「筛选值已清空且 URL 无 branch_id」等待后稳定通过。

### 数据与未覆盖

- 套件外已再次 `seed_bank_demo.py --reset`，最终计数 9 banks / 9 branches / 14 policies / 31 officers，测试数据未残留。
- 未覆盖：银行编辑无 UI（仅 PATCH 备注字段）；机构状态改为停用后「禁止新增信贷员」42216 未单独构造；信贷员编辑改归属机构未单独断言；暗色模式与 768–1023 断点未逐页截图。上述不阻塞本次「功能正常」结论，已标 ⚠️ 未覆盖。

## 2026-12-04 补充：只有银行、尚未建机构时的入口修复

- 现象：用户新建「测试银行」后刷新 `/banks`，名册没有该银行，怀疑前端用 mock 数据。
- 核对：前端不是 mock。数据库确有 `banks.id=10`「测试银行」，但该银行没有 `bank_branches` 记录；名册按机构行展示，因此不会出现。
- 根因：`保存银行` 只建银行；名册只返回有机构的银行（D14），`新建机构` 抽屉的归属银行又只从名册行反推，导致刷新后这家银行既不在名册里，也无法在新建机构时选到，形成死路。
- 修复：`GET /banks/roster` 增加 `unassigned_banks`（未建机构的银行）；名册顶部提示「有 N 家合作银行尚未建档机构」并提供「去建机构」，打开抽屉时预选该银行；抽屉归属银行选项合并名册银行与 `unassigned_banks`。名册行数、KPI 口径不变。
- 验证：API 返回 `items=9`、`summary.bank_count=9`、`unassigned_banks=[{id:10,name:"测试银行"}]`；有头 Chrome 实测提示可见，点「去建机构」后 `#branch-bank` 选中 `10 / 测试银行`。截图 `screenshots/full-bank-20261204/18-unassigned-bank-notice.png`、`19-unassigned-bank-preselected.png`。
- 回归：只读 UI 19 条 + 响应式 13 条 = 32 passed；后端 `tests/test_banks.py` 9 passed；`tsc --noEmit`、ESLint（0 error）、ruff 均通过。
- 数据：未执行 reset，保留用户创建的「测试银行」id=10；本轮未写入新银行/机构。
