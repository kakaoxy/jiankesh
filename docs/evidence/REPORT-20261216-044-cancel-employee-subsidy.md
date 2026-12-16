# 044 取消员工端对公补贴 · 实施与验证报告

- **验收依据**：[044 取消员工端对公补贴](../To-do/044-取消员工端对公补贴.md)、[财务订单与佣金模块线下会议记录](../To-do/财务订单与佣金模块线下会议记录.md)、`docs/Base` 2026-12-15 口径。
- **改动范围**：后端银行政策/销售政策契约与计算、PC 银行基础信息/政策/名册与签单确认、小程序银行政策/签单确认/历史只读展示、OpenAPI 生成类型、单测与历史兼容；无破坏性数据库迁移。
- **环境**：本地开发栈（前端 3000、后端 8000、PostgreSQL 5433），Playwright 1.65.2 + 系统 Chrome，Node 26.5。

## 自动化校验

| 校验 | 结果 |
|---|---|
| 后端 `ruff check .` | All checks passed |
| 后端 `ruff format --check .` | 189 files already formatted |
| 后端 `pytest -q` | 395 passed，1 skipped，0 failed（287.43s） |
| PC `pnpm typecheck` | exit 0 |
| PC `pnpm lint` | 0 error，8 个既有 warning（react-hooks/exhaustive-deps、React Compiler incompatible-library、未使用变量；均在本次未改文件） |
| PC `pnpm test` | 83 passed，0 failed（新增银行表单/档位校验 2 条） |
| PC `pnpm build` | 成功 |
| 小程序 `pnpm typecheck` | exit 0 |
| `./scripts/gen-api.sh` 等价导出 → `pnpm gen:api` 两次生成 | 前端 `src/types/api.ts` 与小程序 `types/api.d.ts` 校验和前后一致，无漂移 |

后端全量测试包含本次更新的银行政策/档位/名册契约测试与用例：提交已废止的员工 `sub_rate` 返回 422 且不生成版本；新签单提交 `sales_pub_subsidy` 返回 422；新单销售政策合计仅基础+阶段+特别且纯公积金为 0；历史已签单补贴订单放款重算仍保留原补贴（14,040.00 而非 12,240.00）。公司端 `company_sub_rate` 在发布、档位、快照与解析测试中继续覆盖。

## 只读浏览器冒烟

登录演示管理员，直接打开本地 `/banks/2`，不提交任何表单、不改本地数据：

| 检查 | 结果 | 截图 |
|---|---|---|
| 机构页员工端显示对公、对私两张卡，不显示「对公补贴 · 员工端」 | 通过 | `tmp/044-bank-detail.png` |
| 公司结算行仍显示公司端对公/对私/补贴 | 通过 | 同上 |
| 更新政策抽屉员工端只有对公/对私输入，无 `#sub-rate`；公司端仍有 `#company-sub-rate` | 通过 | `tmp/044-policy-drawer.png` |

脚本输出摘要：

```
{"hasEmployeePub":true,"hasEmployeePri":true,"hasEmployeeSubsidy":false,"hasCompanySettlement":true,"hasCompanySubsidy":true}
{"hasEmployeeSubsidyInput":false,"hasEmployeePubInput":true,"hasEmployeePriInput":true,"hasCompanySubsidyInput":true,"dialogSaysEmployeeSide":true}
```

## 未覆盖与说明

- ⚠️ 未在浏览器完整提交新签单，也未在微信开发者工具/真机走银行政策与签单页；这两段由后端全量接口测试、PC 单测及两端类型检查覆盖，UI 仍留待实际业务验收。
- ⚠️ `frontend/e2e/bank-policy-tiers.spec.ts` 已同步移除 `#tier-sub-*` 选择器，但为避免写入本地演示库未运行该会发布版本并重置演示数据的 E2E 用例。
- 员工端旧 `sub_rate` 数据库列与订单旧 `sales_pub_subsidy*` 列保留为历史归档；银行政策接口不再返回员工补贴，新业务不写入非空值。旧已签单补贴订单不回算、不追溯，详见需求文档。


## 补充：机构列表与名册列宽（2026-12-16 业务反馈）

- 左侧机构列表只展示员工端返点，不再拼接公司政策；所有 9 家演示机构行均无「公司」字样，仅有阶段/特别的光大银行显示「仅阶段/特别政策」。
- 名册 `colgroup` 由误留的 10 列修正为与表头/单元格一致的 9 列（各列等比放大补齐 100%）；1700px 浏览器检查 `cols=9, headers=9, cells=9, tableRight=1645, lastCellRight=1645, gap=0`，操作列后无空白。
- 补充验证：`pnpm typecheck` 通过；`pnpm lint` 0 error（8 个既有 warning）；`pnpm test` 83 passed；`pnpm build` 通过。截图：`tmp/044-banks-layout-wide.png`。


## 补充：名册操作按钮裁切修复（2026-12-16 第二次反馈）

- 原因：左侧 296px 机构列表在 `xl`（1280px）即显示，名册容器仅 652–810px，而表格 `min-width:900px` 触发横向滚动，最右「更新 · 详情」移出可视区。
- 调整：机构列表改为 1440px 起显示（小于 1440px 时使用顶部筛选，表格获得整行宽度）；名册最小宽度降至 780px，9 列重新分配百分比并为操作列保留 12.2%。
- 浏览器实测 1280/1366/1440/1536/1700px：容器 `scrollWidth = clientWidth`，更新与详情两个按钮均落在视口内（1440px 时 right 分别为 1363/1399，视口 1440）；1440px 截图 `tmp/044-banks-1440.png`。
