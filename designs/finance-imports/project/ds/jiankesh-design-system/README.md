间客权证是上海房屋交易按揭业务的内部作业系统：一台电脑上的作业后台，加一部手机上的微信小程序双工作台。同一张订单从报单走到完结，可能上午在 PC 上派单、下午在小程序里确认签单。三个入口必须看起来像同一家公司，看起来像同一个人在操作同一件事。

系统的性格是「安静的账本 + 一个红色印章」：页面是暖纸白，外壳是黑色毛玻璃，红色只留给动作、当前状态和金额。不做彩色仪表盘，不做渐变装饰，不做圆角泡泡。

这里的 token 与组件是同一套规范的可视化品牌书；**实现口径以仓库根目录 `DESIGN.md` 为准**，两者冲突时按 `DESIGN.md` 与代码执行。小程序尺寸基线来自 035 审查（`docs/To-do/035-小程序可读性与触控间距审查.md`）。

## 三个入口，一套语言

| 入口 | 谁在用 | 画布 | 布局骨架 | 说明 |
| --- | --- | --- | --- | --- |
| PC 作业后台 | 跟单人、财务、管理员、销售查单 | 1440 起，容器 `container-max` 1400px | 毛玻璃侧栏 `shell-sidebar` 256px + 顶栏 `shell-header` 64px + 居中内容 | 表格密集，允许一屏多区块 |
| 小程序 · 报单人工作台 | 销售/报单人 | 750rpx（1rpx = 0.5px；画板按 `mp-viewport` 390pt 出图） | 自定义导航 `mp-nav` + 单列卡片 + 自定义 tabbar `mp-tabbar` | 一屏只推进一个动作，详情页带底部 `mp-action-bar` |
| 小程序 · 跟单人工作台 | 跟单人 | 同上 | 同上，首页换成待办队列 | 写操作（派单/签单确认/登记批复/登记放款）都在小程序完成；**财务操作只在 PC** |

断点与安全区、桌面控件到移动控件的对应关系见 *三端布局与适配*；小程序的页面骨架、表单、弹层与微信平台约束见 *小程序规范*。

## 声音与文案

- 中文、短句、动词开头。按钮 2–4 字：`提交报单`、`确认签单`、`登记放款`、`导出明细`；不用「确定」「提交」这类不带信息的词。
- 业务词一律用术语表的写法：`报单`、`派单`、`签单确认`、`贷款合同审批通过`、`银行放款`、`已完结`、`机构`、`签单门店`。不要用「支行」「下单」「审批完成」自造同义词。
- 状态词跟着角色变，但状态本身不变：同一张订单在跟单人端叫 `等签单`，在销售端叫 `等你确认`，底层状态仍是 `派单`。
- 数字写得比形容词多：「本月 12 单 · 应收 86.4 万」优于「业绩良好」。金额带单位，订单号带 `JK` 前缀。
- 禁止：感叹号、「亲」「哦」等口语助词、emoji 当图标、营销式承诺（「秒批」「包过」）。内部系统不承诺结果。
- 空态写下一步，不写情绪：`还没有报单` + `新建报单`；不要「空空如也~」。
- 错误写原因和出路：`缺少签单日期，补全后可提交`；不要「操作失败」「系统异常」单独出现。

## 色彩

三层结构，不要互相串位：

1. **中性层**：`background` 页面、`card` 卡片、`surface` / `surface-soft` 次级容器、`border` 分割线。正文永远 `foreground`，次要文字 `muted-foreground`。
2. **品牌层**：`primary` 只出现在主按钮、当前导航项、图表主柱、选中控件；`primary-strong` / `primary-deep` 只作 hover 与按压；`primary-soft` + `primary-text` 承载淡红底与红色文字；`primary-border` 是红色控件的描边。
3. **语义层**：`success` / `warning` / `danger` / `info` 只作为 5px 状态点和图标，不作文字色，也不作大面积填充。系统状态徽标用 `status-*-bg` / `status-*-fg`；小程序订单状态胶囊用 `pill-*-bg` / `pill-*-ink`。

规则：

- 红色是信号，不是背景。红色实底的面积超过一个按钮或一条 64px 顶栏时，先问「这里真的需要一个动作吗」。
- `primary-text`（#990000）而不是 `primary`（#cc0000）承载小字与链接——满饱和红在浅底上做小字会发飘。
- 深色主题只给 PC 外壳与暗场景，主场景永远是浅色。小程序**只有浅色**，不要给小程序做深色版。
- 彩色只用上面这些语义色；不要引入新的品牌色、渐变装饰或彩虹图表。图表顺序固定 `chart-1` → `chart-5`，红柱填充用 60% 不透明度。
- 一个数值的强调用字重和 `primary-text`，不用底色块。整卡红底只出现在登录页与首页 hero。

## 字体

- 全站系统字体栈：`sans`（含 `PingFang SC` / `Noto Sans SC`，保证中文与数字同族）。**不引入 Web 字体**——加载速度优先于个性。
- 编号、金额列、ID 用 `mono`；桌面数字加 `font-variant-numeric: tabular-nums`，金额列右对齐后才能纵向比较。
- 字号阶梯：桌面 `headline-lg` 24 页面标题 → `title-md` 18 区块 → `body-md` 14 正文 → `label-sm` 12 表头。小程序从 `mp-title` 17 到 `mp-caption` 12 共 10 级，正文 `mp-body` 14（28rpx）。
- 桌面正文最小 13px（`body-md` 14 是常态，`body-sm` 13 只给外壳导航）。小程序正文 14px，最小 12px（`mp-caption`）；按 035 基线，全站不得出现低于 12px 的文字，胶囊与标签也走 12px。
- 字重只用 400 / 500 / 600 / 650 / 700。中文不用 800 以上，也不要用 300——笔画会发虚。
- 标题不用全大写、不用斜体、不加阴影。

## 间距、圆角与节奏

- 4px 节奏：`space-1` 4 / `space-2` 8 / `space-3` 12 / `space-4` 16 / `space-6` 24 / `space-8` 32 / `space-10` 40 / `space-16` 64。桌面页内区块纵向 24，卡片之间 16，表单元件之间 12。
- 卡片内边距 `card-padding` 24；小程序卡片 `mp-card-pad` 14（28rpx）；小程序页面左右 `mp-page-pad` 16（32rpx）；小程序纵向节奏只由 `.page-body` 的 `mp-gap` 12（24rpx）承担。
- 圆角：控件 8（`radius-md`），按钮与输入 6（`radius-sm`），卡片 12（`radius-lg`），大面板 16（`radius-xl`），徽标与 chip 全圆 `radius-pill`。小程序按 1rpx = 0.5px 折算：卡片 `radius-mp-card` 14（28rpx）、按钮 `radius-mp-button` 12（24rpx）、弹层 `radius-mp-sheet` 20（40rpx）、输入 `radius-mp-input` 9（18rpx）。
- 不要出现「大圆角 + 大阴影 + 彩色边框」的卡片；本系统的卡片靠 1px `border` 立住，阴影只在需要脱离文档流时出现（`shadow-raised`、`shadow-dialog`）。

## 深度与边框

- 两种深度策略，不混用：外壳用毛玻璃（`sidebar` 70% 黑 + 12px blur + `sidebar-border`），工作区用 1px 描边 + 极浅阴影（`shadow-subtle`）。
- 卡片默认 `card` + `border` + `shadow-subtle`；悬停只改 `border-hover`，不加位移与放大。
- 抽屉 `shadow-drawer`（560px 宽，右侧）、对话框 `shadow-dialog`、下拉 `shadow-raised`。
- 小程序几乎不用阴影：`shadow-mp-card` 只是 2rpx 的纸感；主按钮与 hero 才用带色阴影（`shadow-mp-primary`、`shadow-mp-hero`）。

## 动效

- 只解释状态变化，不做入场表演：`duration-fast` 150 悬停/按压、`duration-normal` 200 下拉、`duration-slow` 300 抽屉、`duration-panel` 500 整屏面板，统一 `easing-standard`。
- 骨架屏用 `duration-skeleton` 1400ms 流光，骨架块底 `muted`。
- 禁止回弹、视差、自动轮播、数字滚动。`prefers-reduced-motion: reduce` 下所有过渡降到 0.01ms（全局已有规则，新组件沿用）。

## 图标与品牌标记

- **品牌标记**：红底白字方形印章 `assets/Logos/logo-quanjianzhengke.png`（PC 32–40px，`radius-sm`；小程序导航 26px）与 `logo-miniapp.png`（同图，打包进小程序）。保持方形裁切与白字，不改色、不裁字、不描边、不放圆形容器里。
- **图标**：PC 用 lucide（shadcn `iconLibrary: "lucide"`），默认 16px、`stroke-width` 1.75、颜色 `currentColor`，与文字同色；按钮内图标 16px，仅图标按钮 20px。
- **小程序没有矢量图标库**：tab 用 `assets/Icons` 下的 8 张 PNG（灰色 `tab-*.png` / 选中红色 `tab-*-active.png`，35rpx），其余位置用文字符号（`›`、`✕`、`＋`、`✓`）。新增符号必须复用这套字符，不要引入 iconfont。
- 语义不只靠颜色：状态必须带文字，状态点只是辅助；`success` 与 `danger` 同时出现时，靠文字区分。

## 状态语义

- 订单主链路：`报单（预约）` → `派单` → `签单确认` → `贷款合同审批通过` → `银行放款` → `已完结`。异常：`预约取消`、`取消/退单`、`拒单/需改派`、`转单`，用 `pill-grey-*` 或 `pill-red-*` 并写明原因。
- 小程序订单胶囊固定取色：进行中/审批中 `pill-blue`、等你确认/待办 `pill-amber`、已放款/已完结 `pill-green`、驳回/需关注 `pill-red`、已取消 `pill-grey`、特殊标记 `pill-plum`、待处理 `pill-orange`。
- PC 系统状态徽标（启用/停用/待激活/进行中/已接入）用 `status-*`，与订单状态色**不要混用**：一套描述系统配置，一套描述业务进度。

## 数据与隐私（硬约束）

- 任何预览、示例、截图只用假数据：`张伟`、`138****8888`、`JK202612006`。真实客户姓名、手机号、身份证、合同与凭证不得进入代码、演示与设计稿。
- 手机号在列表与详情默认脱敏（`138****8888`），销售端可点击直拨完整号码；不要在卡片上直接平铺完整号码。
- 销售端不展示公司端返点与机构全称；公司端字段（对公/对私/对公补贴的公司侧数值）不下发到小程序。
- 金额只读处必须视觉只读：用 `mp-text-2` + 无描边，不要做成可编辑输入框的样子。

## 无障碍

- 正文文字对比度 ≥ 4.5:1，大字（≥24px 或 19px 加粗）≥ 3:1。`muted-foreground` 在 `background`/`card` 上约 4.6–4.8:1，可用；`text-faint` 只有 ≈2.9:1，**不得承载正文与表单值**。
- 焦点必须可见：PC 用 `ring` 2px + offset 2px，外壳内用 `focus-inverse`；小程序用系统 `hover-class` 与按压态（`btn-primary-hover` 透明度 0.88），不要移除点击反馈。
- 触控目标：小程序 ≥ `mp-touch` 45.8px（88rpx ≈ 44pt），行高 ≥ `mp-row-min` 42.6px；PC 按钮高度 40px。
- 不靠颜色单独表意；状态有文字，必填有 `*` 与 `aria-required`，错误有文案与字段级提示。
- 支持系统大字号：小程序用 rpx，避免绝对高度；文字容器允许换行，不用 `overflow: hidden` 截断关键信息（金额、编号除外，截断时给完整值入口）。

## 不要做

- 不要用纯白 `#fff` 替换 `background`，也不要换成冷灰——暖纸白是识别点。
- 不要给小程序加侧栏、加多列布局、加 hover 态。
- 不要把 PC 的表格直接缩到手机上：≤640px 一律转成卡片列表（见 *三端布局与适配*）。
- 不要在红色按钮里放第二层红色（图标、边框、阴影都同样用 `primary-strong` 或白）。
- 不要自造状态色、自造圆角、自造阴影；缺什么先在本系统里找，找不到再加 token，并写清 usage。

<!-- open-artifacts:usage (generated, do not edit) -->
## Consuming this system (generated — do not edit)

Load the compiled tokens; every token is a CSS custom property and every text style a class:

```html
<link rel="stylesheet" href="tokens.css">
```

Themes: `light`, `dark`. The first applies by default; set `data-theme="<id>"` on any element to switch its subtree.

For example `var(--background)`, `var(--space-1)`, `var(--radius-xs)`.

Text styles are classes: `<h1 class="display-hero">`.


## Index (generated — do not edit)

- `api/tokens.md` — Tokens
- `api/assets.md` — Assets
- `api/assets/Logos.md` — Logos
- `api/assets/Icons.md` — Icons
- Guidelines (the rest of this brand book, a file each): `miniapp.md` · `platforms.md`
- `api/components/AppShell.md` — AppShell
- `api/components/Button.md` — Button
- `api/components/DataTable.md` — DataTable
- `api/components/LoginSplit.md` — LoginSplit
- `api/components/MPActionBar.md` — MPActionBar
- `api/components/MPButton.md` — MPButton
- `api/components/MPCalcBox.md` — MPCalcBox
- `api/components/MPCard.md` — MPCard
- `api/components/MPEmptyState.md` — MPEmptyState
- `api/components/MPField.md` — MPField
- `api/components/MPNavBar.md` — MPNavBar
- `api/components/MPNotice.md` — MPNotice
- `api/components/MPOrderCard.md` — MPOrderCard
- `api/components/MPPickerSheet.md` — MPPickerSheet
- `api/components/MPSheet.md` — MPSheet
- `api/components/MPStatus.md` — MPStatus
- `api/components/MPTabBar.md` — MPTabBar
- `api/components/MPUploadGrid.md` — MPUploadGrid
- `api/components/StatusBadge.md` — StatusBadge
- `api/README.md` — 间客权证设计系统 — agent reference
<!-- /open-artifacts:usage -->
