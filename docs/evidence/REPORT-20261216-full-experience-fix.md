# 间客权证全角色体验报告问题核实与修复（2026-12-16/17）

- **来源报告**：[REPORT-20261216-full-experience.md](REPORT-20261216-full-experience.md)（2026-12-16 全角色全模块黑盒体验）
- **核实/修复时间**：2026-12-16 23:30 – 2026-12-17 00:15（Asia/Shanghai）
- **核实方式**：源码静态核对 + 本地开发栈实时接口（`http://127.0.0.1:8000`，开发库执行迁移 `20261216_0027`）+ PC 真实页面 Playwright（`http://localhost:3000`，1440×900）+ 微信开发者工具 CLI 运行时（`wechatide -c CodeBuddy`，`shenjh` 已登录）+ 自动化测试。**未删除开发库任何体验数据**；截图/脚本只在 `tmp/verify-20261216/`，未入库。
- **结论**：报告 §5 的 **5 项问题（P1-01、P1-02、P2-01、P2-02、P2-03）均核实属实，已全部修复并回归**；观察项中「重复 phase」与「商户账本 updated_at」一并修复，其余观察项按规格/范围保持或说明。后端全量 **508 passed / 1 skipped**，前端 typecheck/lint/test/build 通过，小程序 typecheck 通过，OpenAPI 双端类型已重生成。

## 1. 问题总览

| 编号 | 存在性 | 根因 | 修复概要 | 修复提交 |
|---|---|---|---|---|
| P1-01 高 | ✅ 属实 | `OPERATIONS_DEFAULTS` 仍含 `finance.order.view`（26 项），与 049 §6「operations/sales 不可用」及 048 D1「财务与管理员可用」冲突；旧 `docs/Done/003` 矩阵已归档 | 从运营默认移除该键（26→25）；新增幂等迁移 `20261216_0027` 回收既有 built-in operations 授权；权限键/矩阵结构/`finance`/`admin` 不变；加权限回归测试 | `a5d6e8b` |
| P1-02 高 | ✅ 属实 | 小程序跟单入口只看 `case.view`（销售默认自带），且后端无显式 ops scope：无 scope 请求对纯销售回落 sales 视图、详情无 mode/scope，导致销售在跟单台看到本人报单（跟单人为他人）并打开 `mode=ops` 详情 | 跟单入口收紧为实际跟单身份（排除纯财务/纯销售）；列表/统计/详情新增 `scope=ops` 跟单范围（未分配 + 本人；admin/finance 全量；纯销售与仅 `case.view` 403，不回落）；小程序跟单请求统一带 `scope=ops`、详情带 `scope=mode`，无权限直接退回；报单详情带 `scope=sales` 保持脱敏；无 scope 兼容口径保留 | `6201517` |
| P2-01 中 | ✅ 属实 | PC 订单详情/签单确认仍写「成本单笔计入财务订单『其他成本』」等旧口径，与 Base §7.1/业务规范 §28 及财务页「成本金额 · 不计入本财务订单」矛盾 | 三处文件 5 处文案改为「单笔登记于按揭订单，不计入本财务订单应收应付、不冲减余额，可填负数表示补贴或冲减，不参与返佣/返点计算」；订单详情「成本归属」改用值+提示；移除「两者共同构成销售利益分配口径」旧句 | `30da6d5` |
| P2-02 中 | ✅ 属实 | 小程序订单列表占位「搜姓名、门店、编号」宣称可搜门店，但后端 `keyword` 只匹配订单号/预约号/客户与联系人姓名/经纪人姓名（018 已定不扩门店搜索） | 占位改为「搜姓名、编号、经纪人」，只改文案不改查询；同步 018/032 口径 | `cde5003` |
| P2-03 中 | ✅ 属实 | 报单未填合同价时 `order.contract_amount=null`；签单页仍写「选填，默认带报单值」且前端留空不拦截，但后端要求提交值或报单值兜底、两者皆空 42232「合同价必须大于 0」 | 报单无值时合同价标必填 `*` + 提示「报单未填合同价，请在此补充」，前端同文案拦截（有报单值仍可选填兜底）；PC 签单确认合同价字段补 `*` 与既有非空校验一致；不改后端校验语义 | `30da6d5`（PC）/ `cde5003`（小程序） |
| 观察 2 | ✅ 属实（低） | 过户材料快捷入口带 `phase=disbursed&materials=1`，列表 `buildQuery` 又追加 `phase=disbursed` | 仅在未含 `phase=disbursed` 时追加；实测请求 `orders?page=1&page_size=20&scope=sales&phase=disbursed` 只一个 phase | `6201517` |
| 观察 3 | ✅ 属实（低） | 商户账本 `updated_at` 只在改政策时由 ORM `onupdate` 刷新，新增支付流水不改账本行 | `add_payment` 中同步刷新 `ledger.updated_at`；新增 DB 精度断言验证两次支付后时间递增 | `1de66b4` |

> 其余观察项（术语「返佣/返点」已知待 047 排期、双权限用户默认报单台按 032 D15、初始主数据为空属环境数据、消息/个人备忘/微信提醒等未上线）按原报告结论不变，不在本次代码修复范围。

## 2. 逐项核实、修复与复验

### 2.1 P1-01 跟单人（运营）可进入财务模块并看到写入口

**存在性核实（修复前，实时接口）**

- `linwq` 登录后 `/api/v1/auth/me`：`roles=['operations']`，权限含 `finance.order.view`；`GET /api/v1/finance/orders` → 200，`GET /api/v1/finance/reminders` → 200。
- 源码：`backend/app/core/business_permissions.py` 的 `OPERATIONS_DEFAULTS` 含 `finance.order.view`（26 项）；049 §6/§9 写「财务角色（finance，默认含该键）与管理员可用；operations/sales 不可用」，048 D1 写「财务与管理员可读写本模块」；冲突来自 `20261203_0003` 按已归档的 `docs/Done/003` 角色矩阵（运营「财务订单（只读）」）种下的默认授权。

**决策与修复**

- 现行 `docs/To-do/048/049` 是唯一需求约束；`docs/Done/003` 已归档不作约束。按 049 §6「operations/sales 不可用」修正：
  - `OPERATIONS_DEFAULTS` 移除 `finance.order.view`（26→25）；`FINANCE_DEFAULTS`、`SALES_DEFAULTS`、admin（`APPLICABLE_KEYS`）、权限键定义（55 项/可授予 42）与矩阵结构均未改。
  - 新增幂等迁移 `backend/alembic/versions/20261216_0027_operations_finance_access.py`：`upgrade` 仅删除 `roles.code='operations' AND is_builtin` 的 `finance.order.view`；`downgrade` 用 `ON CONFLICT DO NOTHING` 恢复；不触碰 finance/admin 及其他自定义角色。
  - 权限模型仍为「权限键 + 数据范围」：管理员若显式把 `finance.order.view` 授予某自定义/运营角色，仍可按该键访问；本次修正的是内置运营角色的默认授权（报告建议的「移除 operations 的 finance 权限」）。
  - 前端无需改动：导航、顶栏铃铛、`/finance/*` 页面守卫均按 `finance.order.view` 判断。

**复验**

- 开发库 `alembic upgrade head` → `20261216_0027 (head)`；重复 `upgrade head` 幂等无操作。
- `linwq` 旧会话再次 `/auth/me`：`roles=['operations']`，`perm_count=25`，`has_finance_order_view=False`。
- `linwq` 访问 `/api/v1/finance/orders`、`/finance/reminders`、`/finance/reminders/summary`、`/finance/orders/1` 与 `POST /finance/orders/advance-subsidy` 全部 **403 / code 40301「无访问权限」**，且无财务审计产生。
- 对照：财务 `zhouya`、管理员 `chenzx` 的 `GET /finance/orders` 仍 **200**；`finance` 默认权限用户回归测试通过。
- Playwright 真实页面：`linwq` 侧栏无「财务订单/银行结算/到期提醒」链接、无财务铃铛链接（1 个静态通知按钮）；打开 `/finance/orders` 显示「无访问权限」且无「导出 Excel」「保存设置」；`zhouya` 正常显示财务订单列表与财务导航。「绩效佣金」仍为既有占位入口（非财务数据入口，原报告观察 8），未纳入本次改动。
- 回归测试：`backend/tests/test_finance_access.py`（3 条：operations 被拒 + finance/admin 保留）与 `test_roles.py::test_business_defaults_match_spec`（operations=25、不含该键、finance 含该键）。

**证据**：[实时接口输出](test-output/20261216-experience-fix-live.txt)、[前端输出与 UI JSON](test-output/20261216-experience-fix-frontend.txt)、截图 `tmp/verify-20261216/pc-ops-home-after.png`、`pc-ops-finance-forbidden-after.png`。

### 2.2 P1-02 报单人可切到跟单工作台并看到分配给其他跟单人的订单

**存在性核实（修复前）**

- `shenjh`：`roles=['sales']`，权限含 `order.case.view`、`order.appointment.*`（真实 `SALES_DEFAULTS`）。
- 旧 `miniapp/miniprogram/utils/auth.ts::canAccessOpsWorkbench` = `order.dispatch.view || order.case.view` → 纯销售因 `case.view` 为 true，首页渲染「报单人 ⇄」。
- 旧跟单接口请求不带 scope：`GET /api/v1/orders?page=1&page_size=100`（模拟跟单台请求）→ **200、total=2**，两张单 `follow_up_id=2（林晚晴）`、`sales_id=4（沈嘉禾）`；`GET /api/v1/orders/1` → 200，返回销售脱敏视图（`customer_name=体**`、`bank_full_name=None`，但订单确属他人跟单）；小程序以 `mode=ops` 渲染跟单详情。
- 根因：① 入口条件过宽（`case.view` 是销售默认权限，仅用于本人报单可见性）；② 后端没有独立的 ops 工作台范围：无 scope 请求对 `sales-only` 走 sales 视图，导致跟单台拿到本人报单而非「未分配 + 本人跟单」；详情接口无 mode/scope，sales-only 仍可回落到销售参与人视图。

**修复**

- 入口（`miniapp/miniprogram/utils/auth.ts`）：新增 `isSalesOnly`；`canAccessOpsWorkbench = !isFinanceOnly && !isSalesOnly && (dispatch.view || (case.view && case.update))`。纯销售（含被直接授予跟单权限的纯 sales 角色）不再显示切换入口；`sales + operations/自定义跟单角色` 仍可切换。
- 后端（`backend/app/services/orders/common.py`、`queries.py`、`schemas/order/filters.py`、`api/routes/orders.py`）：
  - 新增 `can_access_ops_scope(current)`：先排除 `is_sales_only`，再允许 `admin/finance` 全量，其余需同时具备跟单身份（`order.dispatch.view` 或 `order.case.update`，即 `FOLLOW_UP_PERMISSION_KEYS`）与查看权限（`order.case.view` 或 `order.dispatch.view`）。
  - `GET /orders`、`GET /orders/stats` 的 `scope` 扩展为 `all|sales|ops`；`scope=ops` 准入失败 → 403 / 40301「无访问权限」；`sales_view` 仅由 `scope=sales` 或「无 scope 且 sales-only」触发，显式 ops 必走跟单视图。
  - `GET /orders/{key}` 新增可选 query `scope: sales|ops`：`sales` 需 `order.appointment.view` 且是销售参与人 → 销售脱敏视图；`ops` 走跟单准入与未分配/本人范围（admin/finance 全量），范围外 403 且**不回落**销售视图；不传 scope 保留既有 PC/旧调用口径。
  - 跟单数据范围保持 D5：非管理员跟单人 = 未分配单 + `follow_up_id=本人`；管理员/财务全量。
- 小程序请求：
  - 跟单首页四阶段列表、筛选列表、`/orders/stats` 全部带 `scope=ops`；
  - 订单列表 `buildQuery` 按工作台带 `scope=sales|ops`；`mode=ops` 但无跟单身份时直接退回可用工作台、不发 `scope=ops` 请求；
  - 订单详情请求带 `?scope=${mode}`（跟单页 ops、报单页 sales）；报单详情对双角色也保持销售脱敏；
  - 过户材料快捷入口修复重复 phase（只保留一个 `phase=disbursed`）。
- OpenAPI 重新生成：`frontend/src/types/api.ts`、`miniapp/types/api.d.ts` 仅出现 `scope` 枚举与详情可选 `scope` 差异。

**复验（实时接口 + 小程序运行时 + 测试）**

| 身份/请求 | `scope=ops` 列表/统计 | `scope=ops` 详情 | `scope=sales` | 无 scope（兼容） |
|---|---|---|---|---|
| `shenjh`（纯销售，带 `case.view`） | 403 / 40301 | 403（含本人单） | 200，仅本人、脱敏 | 200，仅本人、脱敏（不变） |
| 纯 `sales` + 被直接授予 `dispatch.view`/`case.update` | 403 | 403 | 200 本人脱敏 | 200 本人脱敏（不变） |
| 仅 `case.view` 自定义角色 | 403 | 403 | 需 `appointment.view`，否则 403 | 未分配 + 本人全量（不变） |
| `sales` + `dispatch.view` 双角色 | 未分配 + 本人跟单（全量） | 未分配/本人 200 全量；他人跟单、本人报单但他人跟单 403 | 200 仅本人、脱敏 | 跟单范围（不变） |
| `linwq`（operations） | 200，total=2（均 `follow_up_id=2` 本人） | 200 | 仅参与报单 | 未分配 + 本人（不变） |
| admin / finance | 200 全量 | 200 全量 | 仅参与报单、脱敏 | 全量（不变） |

- 实时接口（见 test-output live）：`shenjh` 的 `orders?scope=ops`、`orders/stats?scope=ops`、`orders/1?scope=ops` 均 403/40301；`scope=sales` 列表 2 条均脱敏、详情 `体** / 138****1216 / bank_full_name=None`；`linwq` `scope=ops` 列表 2 条、统计 total=2、详情 200；`chenzx` `scope=ops` total=2。
- 小程序运行时（`wechatide`，`shenjh` 已登录）：首页 `isDoubleRole=false`（旧为 true，右上「报单人 ⇄」消失，截图 `tmp/verify-20261216/miniapp-shenjh-home-after.jpg`）；直接 `reLaunch("/pages/orders/index?from=ops")` 被退回 `pages/index/index` 且网络无 `scope=ops` 请求；过户材料入口页面 `mode=sales / materialsOnly=true`，网络请求为 `GET /orders?page=1&page_size=20&scope=sales&phase=disbursed`（单一 phase、scope=sales）。
- 回归测试：`backend/tests/test_order_ops_scope.py` 7 条（纯销售真实默认、sales-only 直接授权边界、双角色、operations、admin/finance、无 scope 兼容、仅 case.view 自定义角色），全部通过；既有 `test_order_scope_review3.py`、`test_orders.py` 等全量 508 passed。

**说明 / 未覆盖**：其他跟单阶段页（派单/签单确认/登记批复/放款/过户）未改为显式 `scope=ops`，仍走旧详情口径；但写接口均有 `ensure_order_writable` 守卫，且入口/列表/详情已闭环。PC 列表不改、无 scope 兼容；双角色销售参与人在无 scope 详情仍有旧销售脱敏回落（仅 API 直连路径），小程序始终带 scope。

### 2.3 P2-01 按揭订单详情/签单确认仍写「成本计入财务订单『其他成本』」

**存在性核实**：修复前 `grep -rn "其他成本\|计入财务订单\|写入财务订单" frontend/src` 命中 5 处、3 个文件：`order-detail-screen.tsx`（成本归属值「其他成本 · 已归集」+ 口径段落）、`sign-confirm-policy-cost-panel.tsx`（2 处提示）、`sign-confirm-aside.tsx`（WarningBanner「签单日期、金额与成本将写入财务订单」）。与 Base §7.1/业务规范 §28 及财务页 `cost-card.tsx`「成本金额 · 不计入本财务订单」矛盾。

**修复**（`30da6d5`）：
- 成本归属：`未生成财务订单`（无财务单时保留原语义）/`单笔登记于按揭订单` + hint `不计入本财务订单应收应付，不冲减余额`；
- 订单详情口径段：`…成本金额单笔登记于按揭订单，不计入本财务订单应收应付、不冲减余额，可填负数表示补贴或冲减，不参与返佣计算。政策快照按签单日期锁定，最终以回款与归档结果结算。`（删除「两者共同构成销售利益分配口径」旧句）；
- 签单确认政策与成本面板两处提示改为「单笔登记于按揭订单，不计入本财务订单应收应付、不冲减余额…可填负数表示补贴或冲减…不参与返点计算」；侧栏 WarningBanner 改为「签单日期与金额同步至财务订单，成本金额单笔登记于按揭订单、不计入本财务订单应收应付，不冲减余额」。
- 「预计返佣/返点」术语保留（047 仅财务模块落地，原报告列为已知待排期，不在本任务扩散）。

**复验**：`grep -rnE "其他成本|成本归属.*其他|计入财务订单|写入财务订单" frontend/src` → 0 命中；`grep -rn "两者共同构成销售利益分配口径" frontend/src` → 0 命中。Playwright 打开 `/orders/1`（A-1001，含成本 500 的体验单）：页面出现「单笔登记于按揭订单」「不计入本财务订单应收应付」，无「其他成本」「计入财务订单」「写入财务订单」「两者共同构成…」。

### 2.4 P2-02 小程序订单搜索占位「搜门店」但门店名搜不到

**存在性核实**：修复前 `miniapp/miniprogram/pages/orders/index.wxml:9` placeholder=`搜姓名、门店、编号`；实时接口 `GET /orders?scope=sales&keyword=体验门店` → total=0、`keyword=体验门店1216` → 0；`keyword=体验客户` → 2、`keyword=A-1001` → 1。后端 `queries.py` 的 keyword 仅匹配 `order_no`、`appointment_no`、`contact_name`、客户姓名、经纪人姓名；018 决策明确「不恢复门店/机构搜索，只改文案」。

**修复**（`cde5003`）：placeholder 改为「搜姓名、编号、经纪人」；不改后端搜索。同步 032 §5.17 与 018 决策记录。

**复验**：`grep "搜姓名、门店、编号" miniapp` 0 命中；`搜姓名、编号、经纪人` 1 处；实时接口门店关键词仍 0（符合 018 不扩搜索）、客户名 2、编号 1；`pnpm typecheck` 通过。

### 2.5 P2-03 小程序签单确认合同价「选填」留空却 422「必须大于 0」

**存在性核实**：报单阶段合同价为选填（`OrderCreate.contract_amount` 可空）；体验单 A-1001 报单时合同价为空（签单确认时 `form.contractWan=""`）。签单页旧标签「合同价 选填，默认带报单值」；旧 `validateSignForm` 仅在填了值时校验 `>0`，留空直接提交；后端 `sign_confirm.py`：`contract_amount = payload.contract_amount or order.contract_amount`，两者皆空 → 42232「合同价必须大于 0」。即报单未填时该字段实际必填，但页面未标识、前端未拦截（与 032/033「以提交值或报单值兜底、两者皆空才 42232」口径不一致的是提示与本地校验，不是后端规则）。

**修复**（`cde5003` 小程序 / `30da6d5` PC）：
- 小程序 `loader.ts` 按订单计算 `contractRequired = !(Number(order.contract_amount ?? 0) > 0)`；`index.wxml` 标签：`contractRequired` 时显示必填 `*` + 「报单未填合同价，请在此补充」，否则保留「选填，默认带报单值」。
- `form.ts::validateSignForm`：留空且报单无有效合同价 → `errors.contract_amount="合同价必须大于 0"`（与后端同文案）；显式填 0/0.00 仍报该错；格式非法仍报「合同价格式不正确（最多 4 位小数）」；留空但报单合同价 >0 仍按报单值兜底通过；`loan_amount` 比价逻辑复用同一兜底值。
- PC 签单确认：`ContractAmountField` 支持 `required` 并传给 `MoneyField`，`SignConfirmLoanPanel` 传入 `required`（PC 原有校验本就要求非空且 >0，补星号与校验一致）。
- 后端 42232 规则、字段清单必填口径未改。

**复验**：`pnpm typecheck`（frontend/miniapp）通过；用真实 `validateSignForm` 的临时脚本验证：报单无值 + 留空 → 合同价错误；报单 0/负数 + 留空 → 错误；报单正数 + 留空 → 无合同价错误；报单正数 + 显式 0/0.00 → 错误；报单正数 + 150 → 通过；非法格式 → 格式错误。体验单 A-1001 现已填 150 万（原报告记录留空提交被 42232 阻断），此为业务数据现状非缺陷。

## 3. 观察项与范围外说明

1. **重复 phase（已修）**：`miniapp/miniprogram/pages/orders/index.ts::buildQuery` 在 `materialsOnly` 且已含 `phase=disbursed` 时不再重复追加；运行时网络已验证单一 `phase=disbursed`，同时请求带 `scope=sales`。
2. **商户账本 `updated_at`（已修）**：`backend/app/services/orders/ledger.py::add_payment` 在新增流水后 `ledger.updated_at = datetime.now(UTC)`；`test_miniapp_order_contracts.py` 改为 DB 精度断言（响应序列化截断到秒，同一秒内两次支付响应字符串可能相同，不能作为判定）。界面未展示该字段，仍无 UI 变化。
3. **`linwq` 默认落报单台**：032 D15 明确双权限用户首次登录默认报单台，保持；不属缺陷。
4. **术语「返佣/返点」**：047 仅财务范围已改，其他模块待排期，保持。
5. **初始主数据为空**：环境/演示数据基线建议，不属功能缺陷，本次未改。
6. **其他未上线/范围外**：消息中心、个人备忘、微信提醒、全局搜索、绩效佣金占位、回款导入、管理员改删收付款等维持原状。
7. **运营显式授权**：本次仅回收内置 operations 默认授权；管理员通过角色管理显式授予自定义/运营角色 `finance.order.view` 时该键仍生效（权限模型本意）。

## 4. 校验与证据

### 4.1 全量校验

| 检查 | 命令 | 结果 | 证据 |
|---|---|---|---|
| 后端 lint | `cd backend && ./.venv/bin/ruff check .` | All checks passed | [backend.txt](test-output/20261216-experience-fix-backend.txt) |
| 后端 format | `./.venv/bin/ruff format --check .` | 226 files already formatted | 同上 |
| 后端测试 | `./.venv/bin/pytest -q` | **508 passed, 1 skipped**（新增 10 条） | 同上 |
| 前端类型 | `cd frontend && pnpm typecheck` | 通过 | [frontend.txt](test-output/20261216-experience-fix-frontend.txt) |
| 前端 lint | `pnpm lint` | 0 errors（8 条既有 warning） | 同上 |
| 前端单测 | `pnpm test` | 100 passed / 0 failed | 同上 |
| 前端构建 | `pnpm build` | exit 0，38 静态页 | 同上 |
| 小程序类型 | `cd miniapp && pnpm typecheck` | 通过 | [miniapp.txt](test-output/20261216-experience-fix-miniapp.txt) |
| OpenAPI 类型 | `backend/.venv/bin/python scripts/export_openapi.py` + 两端 `pnpm gen:api` | 仅 scope 差异，无漂移 | [frontend.txt](test-output/20261216-experience-fix-frontend.txt) |
| 迁移 | `alembic upgrade head`（开发库） | `20261216_0027 (head)`，重复执行幂等；独立 scratch 库 upgrade/downgrade 幂等已验证 | [live.txt](test-output/20261216-experience-fix-live.txt) |
| 实时接口 | 本地开发栈（见 live.txt） | P1-01/P1-02/P2-02 全部符合 | [live.txt](test-output/20261216-experience-fix-live.txt) |
| PC 页面 | Playwright `tmp/verify-20261216/ui-verify.mjs` | 成本新文案存在、旧文案 0；运营无财务导航/铃铛/权限页；财务正常 | [frontend.txt](test-output/20261216-experience-fix-frontend.txt) |
| 小程序运行时 | `wechatide -c CodeBuddy`（shenjh） | `isDoubleRole=false`；ops 路由退回；材料请求单一 phase + scope=sales | [miniapp.txt](test-output/20261216-experience-fix-miniapp.txt) |

### 4.2 说明

- 首次全量 pytest 恰跨零点（23:55–00:02）：`tests/test_orders.py` 模块级 `TODAY=date.today()` 仍为 12-16，而后端 `today_shanghai()` 已到 12-17，3 条日期用例（`test_invalid_transitions_and_validation`、`test_disbursement_date_must_be_between_approval_and_today`、`test_sign_date_allows_past_but_not_future`）失败；过零点后单跑 3 条通过，全量复跑 508 passed。另 1 条失败是商户账本 `updated_at` 断言在修改落盘前被旧进程加载（旧断言还存在响应秒级截断问题），改写为 DB 精度断言后通过。**均非本轮代码回归**。
- `./scripts/gen-api.sh` 中 `uv run` 因本机 `~/.cache/uv` 在此执行环境只读报错；改用等价步骤 `backend/.venv/bin/python scripts/export_openapi.py` + `frontend pnpm gen:api` + `miniapp pnpm gen:api`，未修改脚本；生成文件未手改。
- `tmp/verify-20261216/` 含脚本/截图/原始输出，均未入库；`docs/evidence/test-output/20261216-experience-fix-*.txt` 为归档的裁剪输出。

## 5. 修复提交

| 提交 | 内容 |
|---|---|
| `a5d6e8b` | `fix(finance): 回收运营默认财务权限并新增幂等迁移` — `OPERATIONS_DEFAULTS` 26→25、迁移 `20261216_0027`、`test_roles.py`、`test_finance_access.py` |
| `6201517` | `fix(order): 收紧跟单工作台数据范围并修复列表重复 phase` — `scope=ops` 后端准入与详情校验、小程序入口/请求/详情 scope、重复 phase、OpenAPI 双端类型、`test_order_ops_scope.py` |
| `30da6d5` | `fix(order): 修正成本归属文案并对齐合同价必填标识` — PC 订单详情/签单确认成本文案、PC 合同价 `*` |
| `cde5003` | `fix(miniapp): 对齐订单搜索占位与签单合同价必填校验` — 搜索占位、小程序合同价必填标识/前端校验 |
| `1de66b4` | `fix(order): 刷新商户账本支付后的更新时间` — 支付后 `updated_at` 与 DB 精度回归 |
| 本次 `docs` 提交 | 回写 018/032/048/049/Base 变更记录、本报告、证据索引与 test-output；原体验报告加修复链接 |

## 6. 剩余 / 未覆盖（如实声明）

1. **小程序签单确认 UI 未在模拟器中逐屏点验**：合同价标签/提示与校验逻辑通过 `tsc --noEmit`、真实 `validateSignForm` 临时脚本、静态核对验证；未构造“报单无合同价”的新体验单在开发者工具中截图（避免污染保留数据）。
2. **其他跟单阶段页未显式带 `scope=ops`**（派单/签单确认/登记批复/放款/过户/业务确认详情读取），沿用无 scope 兼容口径；后端写接口有 `ensure_order_writable` 守卫与权限依赖，入口/列表/详情已闭环。后续可统一补 `scope=ops`。
3. **`linwq` 的跟单台运行时界面未重新登录点验**：通过实时接口（`scope=ops` 列表/统计/详情）与自动化测试（operations 范围）验证；`shenjh` 侧已做运行时复验。
4. **迁移 downgrade** 仅在独立 scratch 库验证，未在开发库回滚（避免误恢复运营财务权限）；开发库已验证 upgrade 幂等。
5. **PC 签单确认合同价星号** 未做浏览器截图（当前保留数据无待签单订单）；组件与校验通过 typecheck/build 与源码核对。
