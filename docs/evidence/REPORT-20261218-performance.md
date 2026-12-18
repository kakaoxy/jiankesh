# REPORT-20261218-绩效佣金设计稿落地与验证

- 日期：2026-12-18
- 依据：[055 绩效佣金设计稿落地 Spec](../To-do/055-绩效佣金-设计稿落地-Spec.md) · [056 绩效佣金后端接口需求 Spec](../To-do/056-绩效佣金后端接口需求-Spec.md) · [绩效佣金设计稿](../../designs/performance/project/Main.dc.html)
- 结论：**实现完成，自动化与本地真实栈验证通过；待业务验收（🧪 验收中）**。不修改既有接口路径/请求/响应字段与权限字典；新增绩效域、迁移 0030、内部 hook 与 `/performance`。

## 1. 交付清单

- 后端：`backend/app/models/performance.py`（7 张表模型）、`backend/app/schemas/performance.py`、`backend/app/services/performance/`（`model`、`derive`、`queries`、`planning`、`details`、`rules`、`rule_writes`、`settlement_writes`、`write_common`、`views`、兼容导出 `core`/`writes`）、`backend/app/api/routes/performance.py`、`backend/alembic/versions/20261218_0030_performance.py`、`backend/app/api/router.py`、`backend/app/core/audit_actions.py`、`backend/tests/test_performance.py`。
- 既有业务服务内部 hook（不改变对外的既有路由/响应）：`orders/commands/close.py`（取消→整月重算回调）、`orders/commands/sign_confirm.py`（首次结算后归属/签单日期锁 + 签单重算）、`orders/commands/business_confirm.py`（业务确认解锁/撤回）、`orders/reassignments.py`（改派资格）、`orders/sales_allocation.py`（归属锁 + 重算）、`finance/writes.py`（单笔回款后刷新绩效资格）、`finance/imports/confirm.py`（导入确认后刷新资格）。
- 前端：`frontend/src/app/(workspace)/performance/page.tsx`、`frontend/src/lib/api/performance.ts`、`frontend/src/components/custom/performance/` 下 `performance-client`、`performance-points-view`、`performance-workbench-view`、`performance-workbench-parts`、`performance-history-view`、`performance-batches-view`、`performance-rules-view`、`performance-rule-editor`、`performance-dialogs`、`performance-ui`、`performance-shared`；`frontend/src/lib/navigation.ts` 中绩效入口按 `finance.order.view` 显示；`[...slug]` 占位移除 performance；生成类型同步 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts`。
- 文档：回写 055/056 实现记录、`docs/Base/业务规范.md` 第 7 条与绩效段、`docs/Base/项目基础信息.md` 的绩效口径/索引/046 首次结算锁表述。

## 2. 自动化与构建验证

| 项目 | 命令 | 结果 |
|---|---|---|
| 绩效后端测试 | `cd backend && .venv/bin/pytest tests/test_performance.py -q` | **7 passed**；覆盖纯整数舍入/最大余数分摊、0 档空规则、起点不可前移、未确认与对公积分门槛、仅 `company_pub` 生效、预览/确认/幂等/过期、取消降档回调与下月抵扣、二级销售/跟单/接待/管理、导入批与单笔批、权限与管理人/规则锁定 |
| 绩效+财务回归 | `cd backend && .venv/bin/pytest tests/test_performance.py tests/test_finance.py -q` | **20 passed**（拆分模块后复验） |
| 后端全量 | `cd backend && .venv/bin/pytest -q` | **602 passed, 1 skipped**（最终代码；完整日志 `/tmp/perf-full-pytest.log`，复制摘要见下） |
| 后端 lint/format | `cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .` | **All checks passed; 283 files already formatted** |
| 前端类型 | `cd frontend && pnpm typecheck` | 通过 |
| 前端 lint | `cd frontend && pnpm lint` | **0 errors**；8 条既有 warning（不在本轮新增组件） |
| 前端单测 | `cd frontend && pnpm test` | **104 passed, 0 failed** |
| 前端构建 | `cd frontend && pnpm build` | 通过；路由表包含 `ƒ /performance` |
| API 类型 | `cd backend && .venv/bin/python scripts/export_openapi.py` + `cd frontend && pnpm gen:api` + `cd miniapp && pnpm gen:api` | 成功，生成类型已同步 |
| 迁移 | `cd backend && .venv/bin/alembic downgrade 20261218_0029 && .venv/bin/alembic upgrade head && .venv/bin/alembic upgrade head` | 通过；最终 `alembic current = 20261218_0030 (head)`；重复 upgrade 幂等、无既有表改动 |
| 本地开发库 | 临时造数脚本后清理 | 验证后 `performance_rule_versions=0`、`performance_ledger_entries=0`、假订单/用户均 0；不保留测试数据 |

## 3. 本地真实栈走查证据

环境：本地现有 `./dev-start.sh` 开发栈，前端 `http://127.0.0.1:3000`、后端 `http://127.0.0.1:8000`；管理员假登录账号走真实接口。临时数据为 2027-01/2027-02 的 3 笔假订单（验收销售甲/验收跟单甲/验收接待甲，含 1 笔导入回款批、1 笔单笔补录批、1 笔未确认尾单），验收后已删除。

| 步骤 | 实际结果 |
|---|---|
| 首次进入 `/performance`（无规则、无数据） | 五页签正常；空态“当前筛选下没有销售月度点数”“还没有核算规则”；无 console/pageerror；无模拟说明条/场景/重置演示/模拟操作 |
| 规则页首次空表录入并保存 | 真实 `PUT /api/v1/performance/rules/2027-01` 200；生效月=起点 2027-01；v1 生效；空表不预填；4 行销售阶梯、跟单/接待/管理字段全部按输入落库；管理人为空；规则版本与摘要实时展示 |
| 员工月度点数 | 真实数据两张销售月度行：2027-01 分摊基数 2,000.00 万→万2.5；2027-02 3,000.00 万→万3；待结算 KPI 与各月行一致；KPI 4 列（1440 宽），无横向溢出 |
| 订单结算：2027-01 | 待结算 3 条（销售 ¥2,500、跟单 ¥480、接待 ¥20）；全选当前筛选后预览合计 **¥3,000.00**，按 3 角色/点数分别分组；确认弹窗/提交 201，生成 `JS-…`；之后待结 0、已发放 ¥3,000、已结 3 条 |
| 取消未确认尾单 | 通过真实 `POST /api/v1/orders/{id}/cancel` 200；服务内部 hook 自动产生 `ADJ-…` 回调；点数页显示“原万2.5 → 万2 · 回调”、调整 −¥500、“有回调”；待扣 KPI ¥500；原待扣链接可打开 1 笔明细（原结算 ¥2,500、回调 −¥500、回调后应结 ¥2,000），原因含被取消订单号与取消事实；核算明细抽屉逐员工 note/金额/3 指标只读可查 |
| 订单结算：2027-02 + 自动抵扣 | 3 条待结算合计确认 ¥10,500；预览显示责任人原待扣 ¥500、抵扣 ¥500、实发 ¥8,500，跟单 ¥1,480，接待 ¥20；本次实发合计 **¥10,000.00**；确认 201，after 待扣 0、已发放 ¥13,000；原结算 ¥13,500、调整 −¥500、净额 ¥13,000 的历史摘要一致 |
| 银行回款批次 | 2 张卡：导入批 `HR-20261218-990` 含 1 笔订单、已结 ¥3,000、状态“有调整”；单笔批 `RC-…` 含 1 笔、已结 ¥10,500、状态“已结算”；“查看本批待结算”带批次筛选到订单结算 |
| 历史/规则最终态 | 历史表 6 条原结算/调整/净额/状态正确，汇总结算记录 2 笔（JS-…，确认 3 条、抵扣、实发）；首笔结算后规则/管理人锁定（管理员选择禁用、提示“已固定”、无可编辑签单月） |
| 响应式 | 390×844 下依次打开五个视图：`documentElement.scrollWidth == clientWidth == 390`，无页面级横向溢出；表格转卡片列表，控制台无错误 |
| 浏览器端 | 全流程 `console error / pageerror / HTTP >=400` 记录为 **无**；完整页面文本日志 `tmp/perf-ui-flow.log` |

截图（运行时证据，仅存 `tmp/`，不入库）：

- `tmp/perf-live-initial.png`（空态）、`tmp/perf-live-rules.png`（首次规则保存）、`tmp/perf-live-rules-filled.png`（结算后锁定）
- `tmp/perf-live-points.png`（待结算）、`tmp/perf-live-points-callback.png`（取消回调/待扣）
- `tmp/perf-live-workbench.png`（1 月待结与预览）、`tmp/perf-live-workbench-offset.png`（2 月抵扣）、`tmp/perf-live-confirm-modal.png`
- `tmp/perf-live-calculation.png`（核算抽屉）、`tmp/perf-live-debt-modal.png`（原待扣明细）
- `tmp/perf-live-batches.png`、`tmp/perf-live-history.png`
- `tmp/perf-mobile-points.png`、`perf-mobile-workbench.png`、`perf-mobile-history.png`、`perf-mobile-rules.png`

## 4. 已知边界与未覆盖

- 本期按确认仅交付上述五个 PC 视图与绩效后端；**导出、绩效消息通知、微信小程序入口、工资代发、外部银行直连、撤销/批量删除、解锁/撤回锁定、回填历史/期初余额** 未做，不在范围内。
- 首次规则/管理人的旧版编辑语义遵循 055/056：未锁定生效月更新原版本、新月份新增版本；不提供删除版本或前移起点能力。无规则或更早签单月在规则页显示未开始/无适用规则。
- 本报告的真实栈证据使用本地开发库 + 临时假数据（已清理），页面截图不在版本库；自动化测试均为假数据。
- 未在生产环境、真实银行数据量或不确定的业务验收场景上执行；待业务验收后如需调整口径，先更新 055/056 与 Base，再改实现。
