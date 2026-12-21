# REPORT-20261221-059 合同工具设计稿落地与验证

- 日期：2026-12-21
- 依据：[059 合同工具设计稿落地 Spec](../To-do/059-合同工具-设计稿落地-Spec.md) · [060 合同工具后端接口需求 Spec](../To-do/060-合同工具-后端接口需求-Spec.md) · [合同工具 SPEC](../To-do/contract-tool/SPEC.md) · [设计稿](../../designs/contract-tool/project/canvas.json)
- 结论：**实现完成，自动化与本地真实栈验证通过；待业务验收（🧪 验收中）**。不改既有业务接口、权限字典、表结构；新增两个只读文件接口 + 48 个运行时附件。

## 1. 交付清单

- 后端：`backend/app/api/routes/contract_tool.py`、`backend/app/schemas/contract_tool.py`、`backend/app/services/contract_tool/{catalog,queries}.py`、`backend/app/api/router.py`（+2 行 include）、`backend/app/resources/contract_tool/files/`（48 个附件，逐文件 sha256 与 `docs/To-do/contract-tool/files/` 同源）、`backend/tests/test_contract_tool.py`（14 测试）。
- 前端：`frontend/src/components/custom/contract-tool/`（Provider、workspace、四模块表单、预览、文件库、确认框、4 个 CSS；单文件最大 437 行）、`frontend/src/lib/contract-tool/`（金额 / 文书 / 校验 / 复制纯函数 + 32 条单测）、`frontend/src/lib/api/contract-tool.ts`；`app-header.tsx` 入口、`app-shell.tsx` Provider 包裹、`frontend/package.json` test 脚本。
- 生成类型：`frontend/src/types/api.ts`、`miniapp/types/api.d.ts` 由 `./scripts/gen-api.sh` 生成。
- 文档：059/060、`docs/Base/项目基础信息.md` 索引与 changelog。

## 2. 自动化与构建验证

| 项目 | 命令 | 结果 |
|---|---|---|
| 合同工具后端测试 | `cd backend && uv run pytest tests/test_contract_tool.py -q` | 14 passed |
| 后端全量回归 | `cd backend && uv run pytest -q` | 630 passed, 1 skipped（既有跳过） |
| 后端 lint/format | `cd backend && uv run ruff check . && uv run ruff format --check .` | All checks passed；299 files already formatted |
| API 类型 | `./scripts/gen-api.sh` | 成功；两个新 operation/3 个 schema 已进 `api.ts` / `api.d.ts` |
| 前端类型 | `cd frontend && pnpm typecheck` | exit 0 |
| 前端 lint | `cd frontend && pnpm lint` | 0 errors，8 条既有 warning（无本轮新增） |
| 前端单测 | `cd frontend && pnpm test` | 143 passed（含 contract-tool 35 条） |
| 前端构建 | `cd frontend && pnpm build` | exit 0 |

## 3. 本地真实栈浏览器验收

`tmp/contract-tool-impl/acceptance.mjs`（Playwright + Chrome，localhost:3000 + localhost:8000，admin 登录）：**324/324 检查通过，pageErrors=0，非预期 console error=0**（3 条为故障注入预期的 500/401）。报告 `tmp/contract-tool-impl/acceptance-report.json`，日志 `acceptance-run.log`，截图 `01-entry-1440.png` … `23-responsive-390.png`。

覆盖：顶栏入口位置/多页面可见/打开关闭与焦点归还；真实初始态；P-01 7 条、P-02 5 条（3.1 以「最晚不得超过」开头）、P-03、P-04；有未生成修改 + 旧文书保留；金额清洗 / 1005 大写 / 空、0、超限、空支付时间错误；重置确认 + 错误态 + 焦点首错；S-01 / S-02 + 户口切换保留值；违约第九 / 十条 + 未选校验；高亮开关 + 剪贴板 HTML+纯文本；文件库 49/48、B6 禁用、搜索承诺书=4、常用文书=21、无结果空态、真实下载（文件名与字节对照源文件）；退出确认与 Esc；1440/1024/768/390 无横向溢出；401 下载跳转登录。

Lead 复核：`tmp/lead-contract-tool-smoke.cjs` 冒烟通过（登录 → 入口 → P-01 → 真实下载 A1.docx 字节一致 → 退出确认）；并修正两个浏览器验收未覆盖的样式/告警问题（通用 `button` 颜色优先级导致主按钮字色为 foreground → 改 `:where` 后 white；去掉 4 条组容器 aria 告警），复跑 324/324 通过。

## 4. 偏差 / 未覆盖

- 060 建议 40431 被 `workbench/groups.py` 占用 → 实际用 **40432**；下载路由 `{file_id:path}` 保证路径穿越同样返回约定 404 契约（对外路径不变）。
- 文件库加载骨架 / 失败重试 / 空目录态（设计稿未画，按 FE-05 必需补充）；空目录文案「暂无文件 / 文件目录为空，请稍后重试。」为自拟。
- UI 无法触发「金额不能超过 999,999,999.99 元」：`cleanAmount` 按设计先截断 9 位整数，该文案仅 `amountError` 单测覆盖（⚠️ 浏览器未覆盖）。
- 剪贴板真写仅在 Chrome 本地授权下验证；拒绝路径用 stub 验证。未做像素级 diff、真实屏幕阅读器、跨浏览器验证。


## 5. 追加变更（2026-12-21）：金额输入单位改万元（D5）

用户追加要求「输入的单位改为万元，合同内依然保持元」。已将 059 增写 D5 与 §13 并同步改 §6.3：五个金额输入框（定金 / 首付 / 首付全额 / 二期款金额 / 尾款金额）录入单位改为万元，最多 6 位小数（1 元 = 0.0001 万元，1 分 = 0.000001 万元，上限 99,999.999999 万元 = 999,999,999.99 元）；合同条款正文、大写与复制内容仍按元且文本不变。`amount.ts` 新增万元→元精确字符串换算（BigInt，不用浮点）并在 `payment-doc.ts` / AmountField 接入；`amount.test.ts` 等单测与 fixtures 同步。

复验：`pnpm typecheck` / `pnpm lint`（0 error） / `pnpm test` 143/143 / `pnpm build` 通过；Playwright 复跑 **324/324**；lead 冒烟 `tmp/lead-contract-tool-smoke-d5.cjs`：后缀「万元」、输入 5 → 大写伍万元整、P-01 万元 5/200/300/80/15 → 合同 50000 / 2000000 / 3000000 / 800000 / 150000 元整与对应大写，`1.2345678` 截断为 `1.234567`，`0.1005` → 壹仟零伍元整，`0.000001` → 壹分，错误文案「请输入有效金额，最多 6 位小数」。截图 `tmp/contract-tool-impl/24-d5-wan-input-1440.png` / `25-d5-p01-generated-1440.png` / `26-d5-01005-upper-1440.png`。
