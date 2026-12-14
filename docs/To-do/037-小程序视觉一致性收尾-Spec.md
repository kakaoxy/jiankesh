# 037 小程序视觉一致性收尾 Spec

- 状态：🚧 开发中（2026-12-14 颜色/圆角/弱文字已收敛，待 DevTools 截图回归）
- 日期：2026-12-14
- 关联：[035 小程序 UI 可读性与触控间距审查](035-小程序可读性与触控间距审查.md) · [DESIGN.md](../../DESIGN.md) · [AGENTS.md](../../AGENTS.md) MP-01/MP-02
- 落地端：`miniapp/miniprogram`
- 本文只定义规格与验收，不含代码改动。

## 1. 背景

035 已把字号（24–76rpx，无低于 24rpx）、纵向节奏（`.page-body` 单一 gap 24rpx）、触控（88/96rpx）整改完毕，小程序在“可读性”上已与 DESIGN.md 对齐。

DESIGN.md 同日升级为三端规范后，还剩四类**一致性**问题：

| 问题 | 现状（2026-12-14 13:45） |
| --- | --- |
| 颜色未 token 化 | `wxss` 中硬编码色值 **548 处**，而 `var(--…)` 只有 33 处。`page` 上明明声明了 `--brand`/`--text`/`--line`，页面仍写 `#990000`、`#797067`、`#fff1f1` 等 |
| 非标圆角 | 10 处落在六档之外：`12rpx`（app.wxss:136 `.card-no`、transfer:102 `.gn`）、`14rpx`（app.wxss:370 `.seg-item`、merchant:48 与 profile:127 的分段项）、`17rpx`（dispatch:158 上下文行容器）、`19rpx`（app-tabbar:22 单个 tab）、`21rpx`（merchant:69 与 profile:148 的分段容器）、`27rpx`（detail:109 时间线容器） |
| 弱文字被用于必读信息 | `#a49b93` 出现 **31 次 / 12 个文件**，其中订单卡的「商贷 / 放款商贷」金额标签属于必须读的信息，而该色对白底仅约 2.9:1 |
| 输入描边两端不一致 | 小程序 `#D9D3CC`（`--line-input`），桌面 `#D1D5DC`（`--input`）；DESIGN.md 已记为已知漂移，尚未决策 |

另外两项属于确认类，不改代码或只改注释：

- **四态覆盖**：15 个页面中骨架屏 14 个（仅登录页无，合理）；空态 10 个，缺的 5 个是 approval / disbursement / dispatch / sign-confirm / login —— 都是表单页或登录页，**不需要空态**，把这条写进规范即可。
- **胶囊语义**：`pill-*` 七色已定义，`order.ts` 的 tone 映射与类名一致；但 `pill-orange`、`pill-plum` 当前无调用方，需要确认保留还是删除。

## 2. 目标与验收

### 2.1 目标

1. **颜色全部走变量**：`pages/**/*.wxss`、`components/**/*.wxss` 中不再出现十六进制色值（`page { --* }` 声明块除外）；`box-shadow` 中的 rgba 也收进变量或复用 app.wxss。
2. **圆角只取六档**：16 / 18 / 24 / 28 / 32 / 40rpx（对应 8 / 9 / 12 / 14 / 16 / 20px）；胶囊用 `999rpx`。
3. **弱文字只作装饰**：`#a49b93` 仅用于单位、时间、可省读注记；金额标签、状态说明等必读信息改用 `#797067`（≈4.6:1）或 `#5f5851`。
4. **描边收敛**（待决策，见 §6）：两端统一一个输入描边值，写回 DESIGN.md 与小程序变量。
5. 不改变信息结构、业务逻辑与接口。

### 2.2 验收

- `grep -rE "border-radius: (12|14|17|19|21|27)rpx" miniapp/miniprogram --include=*.wxss` → **0**。
- `grep -rE "#[0-9a-fA-F]{6}" miniapp/miniprogram/pages miniapp/miniprogram/components --include=*.wxss | wc -l` → **0**；`app.wxss` 中仅剩 `page {}` 变量声明块。
- `grep -rn "#a49b93" --include=*.wxss miniapp/miniprogram | wc -l` 逐条复核：命中处不得是金额、状态、字段值。
- `cd miniapp && pnpm typecheck` 通过。
- 微信开发者工具截图：订单列表、订单详情、订单卡、弹层、登录页；与改动前对比，圆角与颜色差异在允许范围内。
- 035 §7 的真机项（字体缩放、320px 窄屏、gap 与自定义组件宿主）一并在本轮补齐或明确标注 ⚠️未覆盖。

## 3. 颜色映射（现状 → 变量）

| 现值 | 变量 | 次数 |
| --- | --- | --- |
| `#797067` | `var(--text-3)` | 89 |
| `#990000` | `var(--brand-text)` | 59 |
| `#423d38` | `var(--text)` | 52 |
| `#5f5851` | `var(--text-2)` | 42 |
| `#ffffff` | `var(--card)` | 37 |
| `#a49b93` | `var(--text-4)`（仅装饰） | 31 |
| `#f2eee9` | `var(--line-soft)` | 27 |
| `#e3e0dd` | `var(--line)` | 23 |
| `#fff1f1` | `var(--brand-soft)` | 21 |
| `#f3f1ee` | 新增 `--surface-hover`（与桌面同名） | 20 |
| `#cc0000` / `#8f0000` | `var(--brand)` / `var(--brand-strong)` | — |
| `#f5b5b5` | `var(--brand-border)` | — |
| `#d9d3cc` | `var(--line-input)` | — |

需要新增到 `page {}` 的变量（与 DESIGN.md / `tokens.json` 同名）：

- `--pill-blue-bg/-ink`、`--pill-amber-*`、`--pill-green-*`、`--pill-red-*`、`--pill-grey-*`、`--pill-plum-*`、`--pill-orange-*`（当前 `.pill-*` 类直接写死色值）；
- `--surface-hover`、`--danger-soft`、`--danger-deep`（若后续用到）；
- `--shadow-card`、`--shadow-primary`、`--shadow-hero`（把三处 box-shadow 收口）。

## 4. 圆角清单（逐处）

| 文件 | 现值 | 建议 | 位置 |
| --- | --- | --- | --- |
| `app.wxss:136` | 12rpx | 16rpx | `.card-no` 序号方块（2 倍 `radius-xs`） |
| `app.wxss:370` | 14rpx | 16rpx | `.seg-item` 分段项 |
| `components/app-tabbar/index.wxss:22` | 19rpx | 18rpx | 单个 tab 项 |
| `pages/order/dispatch/index.wxss:158` | 17rpx | 18rpx | 上下文行容器 |
| `pages/order/transfer/index.wxss:102` | 12rpx | 16rpx | `.gn` 序号角标 |
| `pages/order/detail/index.wxss:109` | 27rpx | 28rpx | 6 列时间线容器 |
| `pages/ledger/merchant/index.wxss:48` | 14rpx | 16rpx | 分段项 |
| `pages/ledger/merchant/index.wxss:69` | 21rpx | 24rpx | 分段容器 |
| `pages/profile/index.wxss:127` | 14rpx | 16rpx | 分段项 |
| `pages/profile/index.wxss:148` | 21rpx | 24rpx | 分段容器 |

## 5. 分批

1. **全局层**：`app.wxss`（变量补全 + `.pill-*`/`.tag-*` 走变量 + 圆角归位）+ 6 个组件（app-nav / app-sheet / picker-sheet / empty-state / order-card / app-tabbar）。
2. **订单模块 9 页**：new / detail / dispatch / sign-confirm / approval / business-confirm / transfer / disbursement / orders。
3. **首页与工作台**：index、ops/index、policy、profile。
4. **商户账本与登录**：ledger/merchant、login。

每批提交前跑一次 §2.2 的 grep，记录残留数。

## 6. 待确认

- ⚠️**输入描边终值**：统一到 `#D9D3CC`（改桌面 1 个 token）还是 `#D1D5DC`（改小程序 1 个变量）？建议统一到桌面 `#D1D5DC`，因为桌面 `outline-strong` 与 shadcn `input` 都以它为准。
- ⚠️**弱文字**：`#a49b93` 是否整体加深到桌面 `#9B948C`？两者都不达 4.5:1，只是更接近；建议**不整体换**，只把必读处换 `#797067`，装饰处保留，并在 DESIGN.md 注明使用边界。
- ⚠️**`pill-orange` / `pill-plum`**：当前无调用方。保留（为「待处理/特殊标记」预留）还是删除？建议保留并在 `order.ts` 注释里写明用途。
- ℹ️`.card-no` 序号方块 12rpx → 16rpx 还是 18rpx？视觉上是小方块，建议 16rpx（`radius-xs` 的 2 倍）。

## 7. 风险

- 548 处色值替换是机械操作，容易在 `app.wxss` 的变量声明块里误替换（声明块本身必须保留十六进制），脚本必须排除 `page { }` 与 `.pill-*` 定义行。
- 圆角变化会轻微改变卡片与图标的观感，需与设计稿/真机对比后确认。
- 微信开发者工具与真机渲染存在差异（035 §7 未覆盖），本轮必须补截图证据。

## 8. 执行记录（2026-12-14）

### 8.1 已落地

- **颜色 token 化**：`pages/**`、`components/**` 的十六进制沉淀为 `var(--*)`，这两个目录现在 **0 处十六进制**；`app.wxss` 仅在 `page {}` 声明块保留 42 个变量定义（自我引用），块外只剩 `.sheet-bar` 的 `#d9d3cc`（弹层把手，不是输入描边，刻意保留）。
- **app.wxss 变量**：新增 `--surface`、`--surface-hover`、`--on-brand`、`--danger-row`、`--text-disabled`、`--text-placeholder`、`--notice-blue-*`、`--notice-warn-border` 与 14 个 `--pill-*`；`--line-input` 改为 `#d1d5dc`（DESIGN 判定 #3）。
- **圆角**：10 处非标圆角全部归位（16/18/24/28rpx），`grep` 无残留。
- **弱文字**：12 处必读信息从 `--text-4` 提升到 `--text-3`（金额标签、上传状态、表单占位、部门名等），19 处装饰性弱文字保留。
- **组件样式隔离**：`components/app-nav/index.json` 补 `"styleIsolation": "apply-shared"`，与其余 5 个组件一致，避免导航依赖的自定义属性被隔离。

### 8.2 验证

- `cd miniapp && pnpm typecheck` → 0 error。
- `grep -rE "border-radius: (12|14|17|19|21|27)rpx"` → 无命中。
- `grep -rE "#[0-9a-fA-F]{6}" pages components` → 0。
- ⚠️ 未覆盖：微信开发者工具截图与真机验证（035 §7 的同一缺口），需要开发环境人工复核导航栏、弹层与订单卡。

### 8.3 后续

- `.sheet-bar` 的 `#d9d3cc` 与输入描边现值 `#d1d5dc` 有极微色差，若确需统一再定。
- 小程序目前只有浅色，`--on-brand` 暂等价于白；若未来支持深色需重新取值。
