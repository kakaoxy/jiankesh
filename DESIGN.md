---
# 间客权证视觉唯一来源。
# front matter 以机器可读的 YAML 描述 token；正文是实现口径。
# 可浏览的品牌书见 designs/jiankesh-design-system/，与本文件同源；两者冲突时以本文件与代码为准。
version: beta
name: 间客权证 (Jiankesh)
description: "温暖的纸白作业台：桌面是黑色毛玻璃外壳加深红信号，微信小程序是单列白卡与固定上下栏，红色只给动作、当前状态与金额。"
platforms:
  desktop:
    canvas: "≥1280px，内容容器 1400px"
    shell: "侧栏 256px / 顶栏 64px，黑色 70% + 12px 模糊"
  mini-program:
    canvas: "设计宽 750rpx，1rpx = 0.5px（375pt），画板 390×844"
    shell: "自定义导航 100rpx + tabbar 88rpx 或底部操作栏 96rpx"
colors:
  background: "#fcfaf7"
  on-background: "#423d38"
  surface: "#f3f4f6"
  surface-soft: "#edebe9"
  surface-elevated: "#ffffff"
  on-surface: "#423d38"
  on-surface-muted: "#797067"
  outline: "#e3e0dd"
  outline-strong: "#d1d5dc"
  primary: "#cc0000"
  primary-strong: "#8f0000"
  primary-deep: "#7a0000"
  primary-text: "#990000"
  primary-soft: "#fff1f1"
  primary-soft-strong: "#fde8e8"
  primary-border: "#f5b5b5"
  primary-warm: "#f2b8b8"
  primary-focus: "#a30000"
  on-primary: "#ffffff"
  shell-base: "#000000"
  on-shell: "#ffffff"
  shell-border: "#ffffff"
  success: "#00c758"
  warning: "#edb200"
  danger: "#fb2c36"
  info: "#3080ff"
  status-mock-bg: "#fef9c2"
  status-mock-fg: "#874b00"
  status-planned-bg: "#f3f4f6"
  status-planned-fg: "#364153"
  status-development-bg: "#dbeafe"
  status-development-fg: "#1447e6"
  status-integrated-bg: "#f3e8ff"
  status-integrated-fg: "#8200da"
  status-production-bg: "#dcfce7"
  status-production-fg: "#016630"
  pill-blue-bg: "#eaf1ff"
  pill-blue-fg: "#1447e6"
  pill-amber-bg: "#fff8e6"
  pill-amber-fg: "#8a5a00"
  pill-green-bg: "#e7f8ec"
  pill-green-fg: "#016630"
  pill-red-bg: "#fff1f1"
  pill-red-fg: "#990000"
  pill-grey-bg: "#f3f1ee"
  pill-grey-fg: "#5f5851"
  pill-plum-bg: "#f3e8ff"
  pill-plum-fg: "#6b21a8"
  pill-orange-bg: "#fff1e6"
  pill-orange-fg: "#9a4a00"
  mini-line: "#e3e0dd"
  mini-line-soft: "#f2eee9"
  mini-line-input: "#d1d5dc"
  mini-text-2: "#5f5851"
  mini-text-3: "#797067"
  mini-text-4: "#a49b93"
  dark-background: "#413830"
  dark-surface: "#4a423a"
  dark-on-surface: "#fafaf9"
  dark-on-surface-muted: "#b9b3ac"
typography:
  display-hero:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "6rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "-0.025em"
  headline-xl:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: "2.5rem"
    letterSpacing: "-0.025em"
  headline-lg:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: "2rem"
  title-md:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: "1.75rem"
  body-lg:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: "1.5rem"
  body-md:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  body-sm:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 700
    lineHeight: "1rem"
  label-md:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: "1.25rem"
  label-sm:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: "1rem"
    letterSpacing: "0.05em"
  code-sm:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: "1.25rem"
  mobile-caption:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.55
  mobile-label:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.55
  mobile-body:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  mobile-body-lg:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "15px"
    fontWeight: 650
    lineHeight: 1.4
  mobile-title-sm:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "16px"
    fontWeight: 650
    lineHeight: 1.4
  mobile-title:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "17px"
    fontWeight: 650
    lineHeight: 1.35
  mobile-number:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "20px"
    fontWeight: 650
    lineHeight: 1.25
  mobile-display:
    fontFamily: "ui-sans-serif, system-ui, -apple-system, \"PingFang SC\", \"Noto Sans SC\", sans-serif"
    fontSize: "38px"
    fontWeight: 650
    lineHeight: 1.05
  mobile-mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.25
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  pill: "9999px"
  mobile-card: "14px"
  mobile-button: "12px"
  mobile-input: "9px"
  mobile-sheet: "20px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  "2xl": "32px"
  "3xl": "40px"
  "4xl": "64px"
  container-padding: "32px"
  mobile-page: "32rpx / 16px"
  mobile-gap: "24rpx / 12px"
  mobile-card-padding: "28rpx / 14px"
  mobile-row: "96rpx / 48px"
  mobile-control: "88rpx / 44px"
  mobile-button: "96rpx / 48px"
  mobile-small: "72rpx / 36px"
layout:
  container-max: "1400px"
  shell-header-height: "64px"
  shell-sidebar-expanded: "256px"
  shell-sidebar-collapsed: "64px"
  breakpoint-compact: "960px"
  breakpoint-mobile: "640px"
  mini-rpx: "0.5px"
  mini-nav: "100rpx / 50px"
  mini-tabbar: "88rpx / 44px"
  mini-action-bar: "144rpx / 72px"
  mini-page-bottom-tabbar: "160rpx / 80px"
  mini-page-bottom-bar: "190rpx / 95px"
  mini-sheet-max: "88vh"
  mini-capsule-gutter: "87px"
motion:
  fast: "150ms"
  normal: "200ms"
  slow: "300ms"
  panel: "500ms"
  skeleton: "1400ms"
  easing-standard: "cubic-bezier(0.4, 0, 0.2, 1)"
elevation:
  shell-blur: "12px"
  shell-opacity: "0.70"
  shell-border-opacity: "0.10"
  chart-fill-opacity: "0.60"
shadows:
  subtle: "0 1px 3px rgba(0, 0, 0, 0.10), 0 1px 2px rgba(0, 0, 0, 0.06)"
  raised: "0 4px 12px rgba(0, 0, 0, 0.12)"
  dialog: "0 20px 25px rgba(0, 0, 0, 0.10), 0 8px 10px rgba(0, 0, 0, 0.04)"
  drawer: "-24px 0 64px rgba(0, 0, 0, 0.18)"
  mini-card: "0 2rpx 4rpx rgba(66, 61, 56, 0.04)"
  mini-primary: "0 11rpx 27rpx rgba(204, 0, 0, 0.18)"
  mini-hero: "0 19rpx 42rpx rgba(204, 0, 0, 0.18)"
components:
  shell-sidebar:
    backgroundColor: "rgba(0, 0, 0, 0.70)"
    textColor: "{colors.on-shell}"
    rounded: "0px"
    width: "{layout.shell-sidebar-expanded}"
    padding: "{spacing.lg}"
  shell-header:
    backgroundColor: "rgba(0, 0, 0, 0.70)"
    textColor: "{colors.on-shell}"
    rounded: "0px"
    height: "{layout.shell-header-height}"
    padding: "0 16px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "rgba(255, 255, 255, 0.70)"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  nav-item-active:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.md}"
    padding: "6px 12px"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.label-md}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-strong}"
    textColor: "{colors.on-primary}"
  button-ghost-shell:
    backgroundColor: "transparent"
    textColor: "rgba(255, 255, 255, 0.70)"
    typography: "{typography.label-md}"
    rounded: "{rounded.md}"
    height: "40px"
    width: "40px"
  input-shell:
    backgroundColor: "rgba(255, 255, 255, 0.10)"
    textColor: "{colors.on-shell}"
    typography: "{typography.body-md}"
    rounded: "{rounded.sm}"
    height: "36px"
    padding: "0 12px"
  card-panel:
    backgroundColor: "transparent"
    textColor: "{colors.on-background}"
    typography: "{typography.body-md}"
    rounded: "{rounded.lg}"
    padding: "{spacing.xl}"
  chart-bar:
    backgroundColor: "rgba(204, 0, 0, 0.60)"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.xs}"
  table-header:
    backgroundColor: "rgba(204, 0, 0, 0.05)"
    textColor: "{colors.primary-text}"
    typography: "{typography.label-sm}"
    height: "48px"
    padding: "0 16px"
  table-cell:
    backgroundColor: "transparent"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.body-md}"
    padding: "8px 8px"
  status-badge-mock:
    backgroundColor: "{colors.status-mock-bg}"
    textColor: "{colors.status-mock-fg}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  status-badge-planned:
    backgroundColor: "{colors.status-planned-bg}"
    textColor: "{colors.status-planned-fg}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  status-badge-development:
    backgroundColor: "{colors.status-development-bg}"
    textColor: "{colors.status-development-fg}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  status-badge-integrated:
    backgroundColor: "{colors.status-integrated-bg}"
    textColor: "{colors.status-integrated-fg}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  status-badge-production:
    backgroundColor: "{colors.status-production-bg}"
    textColor: "{colors.status-production-fg}"
    typography: "{typography.label-sm}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  login-panel:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "0px"
    padding: "{spacing.2xl}"
  login-card:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.md}"
    padding: "{spacing.2xl}"
  brand-mark:
    width: "40px"
    height: "40px"
    rounded: "{rounded.sm}"
    textColor: "{colors.on-primary}"
  mini-nav:
    backgroundColor: "rgba(252, 250, 247, 0.96)"
    textColor: "{colors.on-background}"
    typography: "{typography.mobile-title}"
    height: "100rpx"
    padding: "0 32rpx"
  mini-tabbar-item:
    backgroundColor: "transparent"
    textColor: "{colors.on-surface-muted}"
    typography: "{typography.mobile-caption}"
    height: "88rpx"
    padding: "8rpx 16rpx"
  mini-tabbar-item-active:
    backgroundColor: "transparent"
    textColor: "{colors.primary}"
    typography: "{typography.mobile-caption}"
    height: "88rpx"
  mini-card:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    rounded: "{rounded.mobile-card}"
    padding: "28rpx"
  mini-row:
    backgroundColor: "transparent"
    textColor: "{colors.on-surface}"
    typography: "{typography.mobile-body}"
    height: "96rpx"
    padding: "20rpx 28rpx"
  mini-button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.mobile-body-lg}"
    rounded: "{rounded.mobile-button}"
    height: "96rpx"
    padding: "0 32rpx"
  mini-input:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    typography: "{typography.mobile-body}"
    rounded: "{rounded.mobile-input}"
    height: "88rpx"
    padding: "0 24rpx"
  mini-pill:
    backgroundColor: "{colors.pill-blue-bg}"
    textColor: "{colors.pill-blue-fg}"
    typography: "{typography.mobile-caption}"
    rounded: "{rounded.pill}"
    height: "44rpx"
    padding: "0 16rpx"
  mini-chip:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.mini-text-2}"
    typography: "{typography.mobile-label}"
    rounded: "{rounded.pill}"
    height: "88rpx"
    padding: "14rpx 26rpx"
  mini-action-bar:
    backgroundColor: "rgba(252, 250, 247, 0.97)"
    textColor: "{colors.on-background}"
    padding: "24rpx 32rpx calc(24rpx + env(safe-area-inset-bottom))"
  mini-sheet:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.on-surface}"
    rounded: "40rpx 40rpx 0 0"
    maxHeight: "{layout.mini-sheet-max}"
  mini-hero:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.xl}"
    padding: "32rpx"
---

## 概览

间客权证是上海房屋交易按揭业务的内部作业系统。一张订单从**报单**（预约）走到**已完结**，要经过派单、签单确认、贷款合同审批通过、银行放款；同一张单可能上午在电脑上派单，下午在手机上确认签单。三个入口——PC 后台、小程序报单人工作台、小程序跟单人工作台——必须看起来像同一家公司、同一个人在操作同一件事。

视觉性格分两层。工作区是浅色、温暖、像文档的：暖纸白底、中性卡片、克制的描边、密集的作业内容。桌面端在它外面套一层深色毛玻璃外壳：黑色 70% + 12px 模糊 + 极淡的白色描边。小程序没有外壳——手机就是一列白卡铺在同一张暖纸上，上下各一条细导航、tabbar 或操作栏。

情绪目标是专注、技术、略带品质感，不是活泼。它既不是纯白企业软件，也不是霓虹赛博。中性色负责阅读和扫视，深红（#CC0000，取自官方印章）负责动作、当前状态、焦点和金额。

三个入口默认都是浅色。深色主题只给 PC；小程序只有浅色。

可浏览的品牌书（token、组件、预览）在 `designs/jiankesh-design-system/`；**本文件是实现口径**，两者冲突时以本文件与代码为准。

## 三端

| 入口 | 谁在用 | 画布 | 骨架 |
| --- | --- | --- | --- |
| PC 后台 | 跟单人、财务、管理员、销售查单 | ≥1280px，容器 1400px | 侧栏 256px + 顶栏 64px，黑色 70% + 模糊 |
| 小程序 · 报单人 | 销售 / 报单人 | 750rpx，1rpx = 0.5px | 自定义导航 100rpx + 单列卡片 + tabbar 88rpx |
| 小程序 · 跟单人 | 跟单人 | 同上 | 同上，首页换成待办队列；写操作都在这里 |

三端共同遵守：

- **同一套业务词。** 用 `docs/Base/项目基础信息.md` 的术语表：报单、派单、签单确认、贷款合同审批通过、银行放款、已完结、机构、签单门店。不要自造「支行」「下单」「审批完成」这类同义词。
- **同一状态，不同角色措辞。** 同一状态在跟单人端叫「等签单」，在销售端叫「等你确认」，底层状态不变。
- **财务只在 PC。** 结算、批量导入、回款匹配、绩效锁定在小程序没有任何入口，连只读页也不做。
- **响应式网页是桌面的收窄，不是第三套设计。** ≤960px 侧栏变顶部横条；≤640px 表格转卡片列表。不要再做一套移动 Web 设计。

## 色彩

调色板是一块暖中性色 + 一条取自官方印章的浓缩红带。

- **页面底色 `background #FCFAF7`**：所有端的页面画布。暖纸或浅石色，不是纯白。
- **次级面 `surface #F3F4F6` / `surface-soft #EDEBE9`**：应用底、弱化面板、表格填充、低强调容器。
- **正文 `foreground #423D38`**：主文案。偏棕的深灰而非炭黑，让界面更暖。
- **次要 `muted-foreground #797067`**：元信息、描述、次级标签、安静的表格文字。对 `background` 约 4.6:1，可承载正文。
- **最弱信息 `#9B948C`（桌面）/ `#A49B93`（小程序）**：单位、时间、可省读的注记。对 `#FCFAF7` 只有 2.8–2.9:1，**只作装饰，不承载正文与表单值**。这是一处已知的无障碍欠账（035 §7），不要扩大使用。
- **品牌红 `primary #CC0000`**：品牌信号。当前导航、CTA 填充、图表柱、选中控件、金额强调。取自 logo 的原色。
- **深红 `primary-strong #8F0000` / `primary-deep #7A0000`**：渐变终点、hover 与按压态。
- **红字 `primary-text #990000`**：白底或淡红底上的小字标签、链接、金额，避免满饱和红在浅底上发飘。
- **淡红 `primary-soft #FFF1F1` / `primary-soft-strong #FDE8E8`**：淡红底、选中行、图标胶囊、徽标背景。
- **红描边 `primary-border #F5B5B5`**：注意/破坏性组件的边框。
- **暖玫瑰 `primary-warm #F2B8B8`**：头像与装饰性填充，永不作主动作色。
- **焦点红 `primary-focus #A30000`**：焦点环与选中轮廓。
- **外壳黑（`#000000` 70%）**：只用于桌面侧栏与顶栏，必须带模糊。
- **语义色**：`success #00C758`、`warning #EDB200`、`danger #FB2C36`、`info #3080FF` 只做状态点与图标，不作文字色，也不做大面积填充。
- **系统状态徽标（`status-*`）**：浅黄（待激活）、灰（停用）、浅蓝（进行中）、淡紫（已接入）、浅绿（启用）。描述的是配置或一次执行结果。
- **订单状态胶囊（`pill-*`）**：小程序订单语汇——蓝「审批中/进行中」、琥珀「等你确认/待办」、绿「已放款/已完结」、红「驳回/需关注」、灰「已取消」、紫「特殊标记」、橙「待处理」。
- **组件面**：表头、行 hover、权限分组用 `#FAF9F7` / `#FBFAF8` / `#F1EFEC`。这是数据密集模块的实现中性色，不作页面底色。

红色要有存在感，但不铺满。产品成立的原因是大面积中性让红色承担状态、动效与强调。**红色实底超过一个按钮或一条 64px 顶栏时，先问一句「这里真的需要一个动作吗」。**

**输入描边两端统一 `#D1D5DC`**（`outline-strong`）：小程序 `--line-input` 改为该值，桌面 `input` 不变。最弱文字保留两端差异（桌面 `#9B948C`、小程序 `#A49B93`），但**只用于装饰**，凡必须读的信息一律 `#797067`。

## 字体

系统字体栈，不引 Web 字体。语气是实用、快、作业化的，不是编辑感的。

- **主字体**：Web 用 `ui-sans-serif, system-ui, sans-serif`；小程序用 `ui-sans-serif, system-ui, -apple-system, "PingFang SC", "Noto Sans SC", sans-serif`（点名中文字体，让中文与数字同族）。
- **等宽**：`ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`，用于订单编号、ID 列、金额列；纵向比较的数字加 `font-variant-numeric: tabular-nums`。
- **桌面字号**：`headline-lg` 24/32 粗体是页面标题（每页一个）；`title-md` 18 用于卡片与抽屉标题；`body-md` 14 是表格单元格与表单值；`label-sm` 12/字距 .05em 是表头与徽标；`label-md` 14 medium 是字段标签与按钮；`body-sm` 13 粗体只用于深色外壳内。
- **小程序字号（035 基线，取代画板时代的 9–13px 高密度）**：`mp-body` 28rpx（14px）是正文与输入值；`mp-label` 26rpx（13px）是行键名与链接；`mp-caption` 24rpx（12px）是**最小字号**——单位、时间、胶囊与标签；`mp-body-lg` 30rpx（15px）卡片标题；`mp-title-sm` 32rpx（16px）分组标题与金额输入；`mp-title` 34rpx（17px）导航与弹层标题；`mp-number` 40rpx（20px）订单金额；`mp-display` 76rpx（38px）首页 hero 数字，一屏一次。
- **任何端都不低于 12px。** 放不下就改文案，不要缩字。
- **字重**：400 / 500 / 600 / 650 / 700。不用 300（笔画发虚），不用 800 以上（中文会糊）。不用斜体、不用全大写、不加文字阴影。
- **行高**：Web `body-md` 20px；小程序根 1.55，标题 1.35–1.4，数字 1.05–1.25。

桌面字号只取七档：**12（`label-sm`）/ 13（`body-sm`、`label-md`）/ 14（`body-md`）/ 16（`body-lg`）/ 18（`title-md`）/ 24（`headline-lg`）/ 32（`headline-xl`）**；行高依次 16 / 18 / 20 / 24 / 28 / 32 / 40。KPI 大数字用 32，不另设档位。表头字距 0.05em；页眉小标（eyebrow）字距 0.12em。

字体首先要清晰易读。避免装饰字体、宽体展示字和圆润的消费品牌字体。

## 布局与间距

4px 节奏，但页面构成在桌面上像「外壳包着一份居中文档」，在手机上像「一列卡片」。

- **桌面容器**：1400px 居中，左右 32px，上 26px、下 40px；区块间距 24px，卡片之间 16px，表单元件之间 12px。
- **外壳比例**：顶栏 64px，侧栏展开 256px / 折叠 64px；外壳固定，只有内容区滚动。
- **表格密度**：表头 48px，单元格纵向 12px，表头 `label-sm` + `primary-text`。
- **抽屉**：从右 560px，≤960px 占满；抽屉里不再套抽屉。
- **断点**：960px 紧凑（侧栏变顶部横条、指标网格两列、工具栏换行），640px 单列（工具栏全宽、表格转卡片列表、分页隐藏页码）。不要自造断点。
- **小程序页面**：`.page` padding `32rpx 32rpx 48rpx`，**自身不设 gap**；纵向节奏只有一个来源——`.page-body { gap: 24rpx }`。卡片内 padding 28rpx，卡片列表间距 24rpx；有 tabbar 的页底部留 160rpx + 安全区，有操作栏的页留 190rpx + 安全区。
- **小程序行与控件**：信息行最小 96rpx（48px），padding `20rpx 28rpx`；输入框与金额框 88rpx；主按钮 96rpx；小按钮与分段项 72rpx；chip 88rpx，间距 16rpx。
- **小程序导航**：状态栏之下 100rpx 自定义导航，品牌标记 56rpx，标题居中且最大 420rpx，右侧永远留 87px 给微信胶囊。
- **触控**：任何可点目标至少 88rpx（44px），相邻目标至少相距 16rpx；文字链接靠加大 padding（`24rpx 12rpx` + 负 margin）扩热区，不缩字号。

桌面控件高度：主按钮 40px、输入与工具栏控件 36px、小按钮 32px、表头 48px、表格内容行 ≥ 44px。密度可以下降，字号不可下调。

密度适中、节奏一致，绝不拥挤。

## 层次与阴影

两种深度策略，按层使用。

- **桌面外壳**：模糊 + 透明。像盖在工作区上的深色玻璃，不是哑光黑板。
- **工作区卡片**：细描边 + 很浅的阴影，安静，不油亮。
- **对话框、下拉、抽屉**：更强的阴影，仍在中性/红体系内。
- **图表**：红色填充用 60% 不透明度，不用满饱和。
- **小程序**：几乎不用阴影。卡片只有 `0 2rpx 4rpx rgba(66,61,56,0.04)` 的纸感；带色阴影只给主按钮（`0 11rpx 27rpx rgba(204,0,0,0.18)`）与 hero 卡（`0 19rpx 42rpx rgba(204,0,0,0.18)`）。底部弹层用顶部柔和阴影，不描边。

产品不该是平的，但深度克制：外壳用模糊，浮动面用软阴影，其余靠描边定义。

## 形状

圆角一致、略微柔和，但绝不「泡泡」。

- **控件默认**：Web 8px（`radius-md`）；小程序输入 9px / 18rpx（`radius-mp-input`）。
- **按钮**：Web 6px（`radius-sm`）；小程序 12px / 24rpx（`radius-mp-button`）。
- **卡片**：Web 12px（`radius-lg`）；小程序 14px / 28rpx（`radius-mp-card`）。
- **弹层与 hero**：弹层上圆角 20px / 40rpx（`radius-mp-sheet`），hero 卡 16px / 32rpx（`radius-mp-hero` / `radius-xl`）。
- **徽标与胶囊**：所有端全圆。
- **外壳面板**：宏观层面是直角，圆角只留给内部可交互元素。
- **桌面只取四档 + 胶囊**：4（标签、角标）/ 6（按钮、输入）/ 8（控件、分段）/ 12（卡片、面板）/ 999（胶囊）。十进位的 7px、9px、10px 一律不用。

## 组件

### 品牌标记
官方标记是红色方形印章（桌面 `frontend/public/brand/logo-quanjianzhengke.png`，小程序 `miniapp/miniprogram/assets/brand/logo.png`）。桌面 32–40px、圆角 6–10px；小程序导航 56rpx、登录页 52rpx。保持方形裁切与白色书法字，不改色、不裁字、不描边、不放在彩色圆底上。

### 外壳（桌面）
最强的视觉签名。侧栏与顶栏是 70% 黑 + 12px 模糊 + 极淡白描边；导航文字是降低透明度的白，当前项翻成实心 `#CC0000` + 白字。

### 按钮
桌面：主按钮饱和红 + 白字，40px 高，紧凑；外壳内幽灵按钮透明，悬停才出现底。小程序：主按钮 96rpx 渐变（`#CC0000 → #8F0000`）+ 带色阴影 + 15px/650 文字；次按钮白底 `#D9D3CC` 描边；小按钮 72rpx 高、13px 字，只用于卡头与工具栏。按压态是 `opacity .88`（小程序 `hover-class`），不做缩放、不换色。

### 输入
Web 有两种性格：外壳内半透明白底，卡片上是中性描边输入框。小程序只有一种：88rpx 高、`#D9D3CC` 描边、9px 圆角、14px 值、左右 24rpx。焦点是红描边 + 淡红光晕，不是发光。金额右对齐，单位写在框外；只读数值（销售政策合计、预计积分）无描边、`#990000` + 650，不能看起来像可编辑。

### 卡片
桌面分析内容放在中性卡片里：细边 + 浅阴影，先可读、再好看。小程序卡片一个分组一张（客户信息、贷款信息、资料），带序号卡头、15px 标题、可选右侧附注，3–6 行「键左值右」信息行，每行 96rpx：键 13px `#797067`，值 14px/600 右对齐省略。

### 表格
只有桌面有，两种写法：新页面用中性 shadcn 表；旧页面用红色表格（红边、红表头、淡红斑马）。优先中性表，红色语言只留给旧页面或高信号场景。数字列等宽、tabular、右对齐，并与表头对齐。≤640px 必须转卡片列表，绝不横向滚动表格。

### 订单卡（小程序）
手机上的主体对象：第一行订单编号（26rpx 等宽）+ 状态胶囊；编号下增加一行预约单号（24rpx、`--text-3`、等宽数字，签单前后都显示，061）；第二行客户名（28rpx/600）与金额（40rpx/650 `#990000`，单位小两号）；一行 26rpx 副信息；底部左侧上下文、右侧只放一个动作（`查看详情 ›`、`去确认 ›`）。整卡可点。

### 状态徽标与胶囊
系统徽标柔和可读：待激活浅黄、停用灰、进行中浅蓝、已接入淡紫、启用浅绿——桌面 10px/600，小程序 24rpx，总是带 5px（8rpx）圆点。订单胶囊用 `pill-*`，永远带文字；颜色不是唯一信号。

### 底部弹层（小程序）
从底部上滑，最大 88vh，白底、上圆角 40rpx、把手 72×8rpx、标题行带 80rpx 关闭钮、一个可滚动内容区、可选 88rpx 按钮的底栏。遮罩 `rgba(66,61,56,0.45)`。一次只开一层；弹层里的选择用选择器列表（搜索框、104rpx 行、选中 `✓`、可选「＋ 新建」），点选即回填并关闭，不需要确认按钮。

### 操作栏、tabbar 与导航（小程序）
一级页有 tabbar（88rpx 项、40rpx 图标、24rpx 文字）；流程页有操作栏（左侧两行上下文，右侧一个 96rpx 主按钮）——两者不同时出现。导航是 100rpx 自定义条，标题居中，微信胶囊区域永远留空。

### 空态、加载与异常
每个数据面都要有四态：骨架屏（不是转圈）、空态（结论 + 下一步 + 一个动作）、错误态（原因 + 重试）、无权限态（说明当前角色能看到什么，绝不伪装成「暂无数据」）。小程序骨架用 1.4s 流光，块高按真实卡片。

## 状态与语义

- **订单主链路**：报单（预约，无编号）→ 派单 → 签单确认 → 贷款合同审批通过 → 银行放款 → 已完结。异常：预约取消、取消/退单、拒单/需改派、转单——必须写明原因，并用 `pill-grey-*` 或 `pill-red-*`。
- **胶囊取色（小程序，固定）**：进行中/审批中 `pill-blue`；等你确认/待办 `pill-amber`；已放款/已完结 `pill-green`；驳回/需关注 `pill-red`；已取消 `pill-grey`；特殊标记 `pill-plum`；待处理 `pill-orange`。
- **系统徽标与订单胶囊不混用**：`status-*` 说配置（启用/停用/待激活/进行中/已接入），`pill-*` 说业务进度。同一屏不要两套并存。
- **阻塞与非阻塞**：业务确认阻塞归档、财务结算与绩效锁定，但**不阻塞放款**。被阻塞的动作要说清缺哪一步，并给出入口。

## 动效

动效只解释状态变化，不做表演。悬停与按压 150ms，下拉 200ms，抽屉 300ms，整屏面板 500ms，统一 `cubic-bezier(0.4, 0, 0.2, 1)`；骨架屏 1400ms 流光。禁止回弹、视差、自动轮播、数字滚动。`prefers-reduced-motion: reduce` 下所有过渡降到 0.01ms。

## 文案与语气

- 中文、短句、动词开头，按钮 2–4 字：提交报单、确认签单、登记放款、导出明细。不要单用「确定」「提交」。
- 数字多于形容词：「本月 12 单 · 应收 86.4 万」优于「业绩良好」。金额一定带单位；订单编号一定以 `JK` 开头。
- 空态指向下一步（「还没有报单」+「新建报单」），不表达情绪。错误说清缺什么、怎么补（「缺少签单日期，补全后可提交」），不要只说「操作失败」。
- 不用感叹号，不用 emoji 当图标，不做营销承诺（「秒批」「包过」）。这是内部系统，不承诺结果。
- 手机号脱敏（`138****8888`），只有销售本人订单可点击直拨。

## 无障碍

- 正文对所在底色 ≥ 4.5:1，大字（≥24px 或 ≥19px 加粗）≥ 3:1。`muted-foreground #797067` 在 `background`/`card` 上达标；`#9B948C` / `#A49B93` 不达标，只作装饰。
- 焦点必须可见：Web 用 2px `#A30000` 焦点环 + 2px 偏移，外壳内用 `#FFB3B3`；小程序用按压反馈（`opacity .88`、`hover-class`），不许移除。
- 触控目标 ≥ 44px（`88rpx`）；桌面按钮 40px 高。
- 不靠颜色单独表意：状态带文字，必填带 `*` 与 `aria-required`，错误带字段级文案。
- 不要截断用户必须据以操作的信息（金额、订单编号）；确实要截断，必须给出看完整值的入口。

## 数据与隐私（硬约束）

- 所有预览、原型、截图只用假数据：`张伟`、`138****8888`、`JK202612006`。真实客户姓名、手机号、身份证、合同与凭证不得进入代码、测试、演示与设计稿。
- 销售端不展示公司端积分比例与机构全称，只看到银行简称 + 区域。
- 计算得到的积分（销售政策合计、预计积分）在视觉与行为上都是只读：无描边、无编辑入口，并写一行说明「放款后按放款商贷额重算」。

## 该做与不该做

- 该做：主体验保持浅色、温暖、作业化。
- 该做：深色毛玻璃外壳只作桌面取景框，手机上不存在。
- 该做：让红色承担动作、悬停、焦点、遥测与品牌强调。
- 该做：小程序守住 14px 正文 / 12px 最小 / 44px 触控，035 基线是硬要求。
- 该做：≤640px 与手机上把表格转成卡片列表。
- 该做：每个数据面都给骨架、空、错误、无权限四态。
- 该做：分析卡片保持安静，让图表、标签和结论自己跳出来。

- 不该做：用纯白和冷灰替换暖中性色。
- 不该做：在既定红与语义色之外引入新的饱和品牌色。
- 不该做：把整个产品做成深色仪表盘，只有桌面外壳是玻璃。
- 不该做：为了塞下布局把字缩到 12px 以下，或把可点区域缩到 44px 以下。
- 不该做：给小程序加侧栏、多列布局或悬停态。
- 不该做：自造状态色、圆角、阴影；缺什么先写进本文件。

## 规范判定记录（2026-12-14）

执行 036/037 时遇到的模糊点，按以下结论落地；后续修订以这里为准。

| # | 问题 | 结论 |
| --- | --- | --- |
| 1 | 桌面小按钮高度 | 32px（主按钮 40、输入 36） |
| 2 | 桌面表头字距 | 0.05em；页眉小标 0.12em（仅 `PageHeader` 使用） |
| 3 | 输入描边两端不一致 | 统一 `#D1D5DC`，小程序 `--line-input` 改用它 |
| 4 | 最弱文字是否加深 | 不整体加深：装饰保留 `#9B948C`/`#A49B93`，必读信息换 `#797067` |
| 5 | 大数字档位 | KPI 与金额用 32px（`headline-xl`），不新增档位 |
| 6 | 卡片圆角 | 12px，`10px` 归入 12；标签角标 4px |
| 7 | 卡片阴影 | 统一 `shadow-subtle`（`rgba(0,0,0,0.06)` 起），不用 `rgba(0,0,0,0.04)` 另起一套 |
| 8 | `pill-orange` / `pill-plum` | 保留：`pill-orange` 用于待处理，`pill-plum` 用于特殊标记（如已标记、加急） |
| 9 | 小程序卡片序号方块 | 圆角 16rpx |
