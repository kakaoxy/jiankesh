# REPORT 2026-12-14 · 032 小程序订单模块落地证据

- 需求：[032 小程序订单模块-设计稿落地前端规格](../032-小程序订单模块-设计稿落地前端规格.md)
- 设计稿：`designs/miniapp-orders/`
- 本轮范围：Base 冲突修订、后端契约补齐、小程序双工作台 15 页全部落地、真机模拟器走查
- 结论：**实现完成，进入验收**；真机弱网/微信订阅消息等 C4 边界未覆盖（见 §5）

## 1. 交付清单

### 1.1 文档

| 文件 | 变更 |
|---|---|
| `AGENTS.md` | G2 改为移动端双工作台（跟单写操作上小程序，财务仍仅 PC） |
| `docs/Base/业务规范.md` | 销售端可见范围、跟单人数据范围、个人商户账本、个人备忘边界 |
| `docs/Base/项目基础信息.md` | 角色表/术语/银行模型/移动端能力/032 索引 |
| `docs/Base/字段清单-报单/银行/配单/签单确认/个人备忘.md` | 同步 032 决策 D1/D3/D5/D12/D16/D21 |
| `docs/To-do/032-…-规格.md` | 状态 → 🧪 验收中；§11 追加 2026-12-14 契约补齐与实现进度 |

### 1.2 后端（backend/）

- 新增迁移 `20261212_0022_merchant_ledger_personal_settlement.py`、`20261214_0023_idempotency.py`。
- 商户账本：`order_merchant_ledgers/payments/logs` 模型 + `GET/PUT /orders/{id}/merchant-ledger`、`POST …/payments`；Decimal 舍入与 §6.3 同口径。
- 个人结算：`mortgage_orders.personal_settled_*` + `POST /orders/{id}/personal-settlement`（仅本人、幂等、不可撤销）。
- 员工端政策裁剪：`GET /banks/policy-view`（无公司端字段、无机构全称）。
- 订单：`phase` 查询参（9 个阶段键）、stats 新增 `sales_total/sales_month_count/sales_month_commercial/missing_materials/phase_counts`、`GET /orders/follow-up-options`、`PATCH /orders/{id}/sales-fields`、`OrderResponse.follow_up_phone`。
- 数据范围：非管理员跟单人「未分配 + 本人」；销售仅本人；管理员全部（D5）。
- 权限：D20 过户写操作允许销售本人已批/已放款单（`order.appointment.update`）。
- 隐私：销售视图客户姓名/电话/证件号脱敏下发；`sales-fields` 拒绝掩码值回写覆盖明文。
- 幂等：`Idempotency-Key` 中间件 + `idempotency_records` 表；同键重试回放首次响应，失败删除占位（§4.9/AC-19 后端能力）。

### 1.3 小程序（miniapp/miniprogram/）

- 全局：`app.json` 15 页、自定义 TabBar（报单/跟单/财务只读政策三模式）、`app.wxss` 设计令牌与通用控件、`utils/{request,auth,format,order,options,attachments}.ts`。
- 报单工作台：登录、首页、订单列表、订单详情（标准/已放款）、新建报单、业务确认、过户文件、银行政策、我的账本、商户账本。
- 跟单工作台：首页、订单列表、订单详情（跟单视角）、派单、签单确认、登记批复、登记放款。
- 通用组件：`custom-tab-bar`、`app-tabbar`、`app-sheet`、`picker-sheet`、`order-card`、`empty-state`。
- 设计落地：390px×1.923 rpx 换算、组件 `styleIsolation: apply-shared` 确保全局 token 生效；金额万/元换算、脱敏、阶段映射 `utils/order.ts` 单点实现。
- 真实接口：所有页面无演示数据，数据全部来自 `/api/v1`；客户 PII 不进入代码。

## 2. 验证证据

### 2.1 后端

```bash
cd backend
uv run ruff check .          # All checks passed!
uv run ruff format --check . # 164 files already formatted
uv run pytest -q             # 368 passed, 1 skipped, 1 warning in 260.69s
./scripts/gen-api.sh         # openapi.json + frontend/src/types/api.ts + miniapp/types/api.d.ts 已重新生成
```

关键接口 curl 冒烟（本地 8001，假数据）：

- `POST /auth/login`（`X-Client: miniapp`）→ Bearer token。
- `GET /orders?scope=sales&phase=disbursed` → 仅本人单。
- `PUT /orders/152/merchant-ledger` → payable `6700.00`；`POST …/payments` → `部分支付`。
- `POST /orders/129/personal-settlement` → `personal_settled_at` 有值。
- `GET /banks/policy-view` → 9 张机构卡，仅员工端字段。

### 2.2 小程序

```bash
cd miniapp
node node_modules/typescript/bin/tsc --noEmit   # exit 0
# 微信开发者工具 CLI
"/Applications/wechatwebdevtools.app/Contents/MacOS/cli" preview \
  --project "$PWD" --qr-format terminal          # ✔ preview
```

真机模拟器（miniprogram-automator + 微信开发者工具，连本地 8001 后端）已完成：

- 登录页：账号密码登录 → `/pages/index/index`。
- 报单首页：Hero「待确认 2 · 缺资料 3」与 KPI、最近订单、阶段/待办筛选渲染。
- 订单列表（待确认）：2 条数据、状态 pill、卡片金额/门店/银行。
- 订单详情（审批通过待业务确认）：头卡、6 步时间线、基本情况、纯公积金商贷显「—」、脱敏名、电话脱敏+直拨。
- 已放款账本变体：三张编号卡、商户政策计算盒、返回账本底部栏。
- 新建报单：必填提示、贷款方式 seg、金额汇总、底部提交栏。
- 业务确认/过户文件：页面加载、只读/可写态与底部栏。
- 我的账本：17 单、Hero 汇总、标签行、结算按钮；点击结算 → 二次确认 → 汇总实时更新（1→2 单，12,000→30,000 元）。
- 商户账本：4 单、Hero/KPI/公式/应付已付未付、支付状态；改用 `GET /orders/merchant-ledgers` 后端聚合（单次固定 4 条 SQL，无 N+1），summary 全量口径与列表同源。
- 银行政策：9 张机构卡、三项返点、阶段/特别政策与条件、空值「—/未提供」。
- 跟单首页（管理员）：四统计钮 93/14/10/1、待办卡两式、提示语。
- 派单：上下文卡、报单资料 0/6、机构/信贷员、过户方式、贷款金额、跟单默认本人、反馈取消/提交派单。
- 签单确认：编号建议、机构/信贷员、监管、合同价、贷款拆分、政策解析 `V5 · 商贷基数 300 万 / ¥15,000`。
- 派单：选机构/信贷员、跟单人默认本人后提交 → 订单 `stage=sign` 且机构/信贷员/跟单人落库。
- 签单确认：政策解析 `V5 / ¥15,000`，补物业地址/客户后提交 → 生成编号 `JK2026121023`，政策快照金额 15000.00 落库。
- 业务确认：选对接经纪人后点「没问题」→ `business_confirm=confirmed`，确认人与时间落库。
- 登记批复：通过/未通过 seg，默认带申请值 300 万，放款条件必选；实际提交 → 订单 `approval_result=approved`。
- 画布外动作：取消预约 → `cancelled`；完结 → `done`；改派申请 → `pending`；改派通过 → `approved` 且机构/信贷员更新。
- 登记放款：金额默认审批值 175 万、勾选前提交禁用；勾选提交 → 订单 `stage=disbursed`。
- 添加支付：弹层默认今天/未付校验；提交 100 元 → 已付 3,000→3,100，流水 1→2 行。
- 纯财务角色：登录落只读政策页，TabBar 仅「政策」，提示「财务账号：政策只读，业务处理请到 PC 端」。
- Tab 页导航：首页/跟单首页/银行政策/我的改为自定义导航（左品牌图 + 居中标题，系统胶囊保留）。
- 画布外动作：取消预约（sales）/反馈取消（ops）、完结归档、改派申请、改派通过均在详情页弹层/确认后走通。
- 跟单「我的」：个人页（姓名/脱敏手机/部门/退出登录/切换报单人）。

截图仅保存在本地 `/tmp/r2-*.png`（按仓库规则不入库）。

## 3. AC 对应（本轮证据）

| AC | 状态 | 证据 |
|---|---|---|
| AC-01 登录/权限/默认工作台 | ✅ 已验证 | 报单/跟单/财务三账号登录走查；财务落只读政策页 |
| AC-02 TabBar/导航 | ✅ 已验证 | 报单/跟单/财务三模式截图；政策图标两态已生成；Tab 页自定义导航品牌图+居中标题已截图 |
| AC-03 换算/适配 | ✅ 静态审计 + 390 截图 | 布局均为 rpx（固定 px 仅状态栏高度），320–360 无固定宽度溢出项；未做逐页 pixel diff |
| AC-04 筛选映射 | ✅ 接口级 | `phase` 九键与计数接口测试；页面筛选走查 |
| AC-05 新建报单 | ⚠️ 部分 | 页面渲染/校验逻辑+创建接口已有测试；附件真实上传未在模拟器验证 |
| AC-06 订单详情（标准） | ✅ 已验证 | 页面走查、电话脱敏、计算盒、支付置灰/新增 |
| AC-07 业务确认 | ✅ 已验证 | 选对接经纪人后点「没问题」→ 订单 `business_confirm=confirmed`、确认人/时间落库；驳回弹层已实现 |
| AC-08 过户文件 | ⚠️ 部分 | 页面加载/三组/守卫；D20 后端测试通过，UI 保存未点通 |
| AC-09 银行政策 | ✅ 已验证 | 9 卡截图 + 接口裁剪测试 |
| AC-10 商户账本+支付 | ✅ 已验证 | 计算与流水接口测试；UI 添加支付端到端；列表改后端聚合（分页+全量 summary） |
| AC-11 我的账本 | ✅ 已验证 | UI 结算二次确认与汇总连动 |
| AC-12 跟单首页 | ✅ 已验证 | 四数/提示语/待办卡截图 |
| AC-13 派单 | ✅ 已验证 | 选机构→信贷员→跟单人默认本人→提交 → 订单 `stage=sign`，机构/信贷员/跟单人落库 |
| AC-14 签单确认 | ✅ 已验证 | 政策解析 `V5 / ¥15,000`；补物业地址/客户后提交 → 生成编号、`sales_policy_amount=15000.00` 落库 |
| AC-15 登记批复 | ✅ 已验证 | UI 提交 → approved；未通过分支有接口测试 |
| AC-16 登记放款 | ✅ 已验证 | UI 勾选提交 → disbursed |
| AC-17 画布外动作 | ✅ 已验证（UI） | 取消预约（原因弹层）→ cancelled；完结确认 → done；改派申请 → pending；改派通过 → approved 并刷新机构/信贷员 |
| AC-18 数据范围 | ✅ 接口级 | pytest：销售本人/跟单未分配+本人/管理员全量 |
| AC-19 弱网/幂等 | ✅ 后端已实现 | 幂等中间件 + pytest 同键回放；真机弱网未测（C4） |
| AC-20 工程校验 | ✅ 已验证 | tsc / ruff / 生成类型；未执行 git commit |

## 4. 已知遗留（⚠️）

1. **真机未验证**：弱网重试、`wx.chooseMedia/chooseMessageFile`、PDF `openDocument`、拨号、真机安全区需真机复验（C4）。
2. **附件部分失败闭环**：新建报单创建成功但附件失败时跳详情并提示，暂存临时文件随页面卸载丢失，未做失败格原位重试（规格 §5.3 与 D19 冲突，按 D19/017 不作销售补传）。
3. **商户账本列表**：已改用 `GET /orders/merchant-ledgers` 后端聚合接口（分页 + 全量 summary），N+1 已消除。
4. **订单详情 403 账本**：已改为非本人整组隐藏并提示「商户账本仅本人可见」。
5. **消息通知**：订阅消息/模板审核属 C4，本期仅站内待办计数，无独立通知页（符合 §3.2 非目标）。
6. **画布外动作**：取消/完结/改派申请/改派通过已走通；改派驳回弹层与反馈取消的 UI 仅代码级，未逐页截图。

## 5. 环境与可复现

- 本机 8000 被其他项目占用，验证时临时在 8001 起后端并 `MINIAPP_API_BASE_URL=http://127.0.0.1:8001/api/v1 pnpm gen:config`；提交前已恢复默认 8000。
- 后端测试库 `jiankesh_test`（5433），开发库 `jiankesh`（5433）；测试数据全部为虚构。
- 自动化脚本位于 `/tmp/mpauto`，未入库。
