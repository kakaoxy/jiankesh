# 小程序规范

原生微信小程序（不引入跨端框架）。这里的尺寸基线是 2026-12-14 的 **035 审查**（`docs/To-do/035-小程序可读性与触控间距审查.md`），它取代了 032 按 390px 画板 1:1 换算出来的 9–13px 高密度排版。通用色彩/字体/文案看品牌首页，桌面→移动的控件对照看 *三端布局与适配*。

## 尺寸体系：750rpx

- 设计稿 750rpx 宽，`1rpx = 屏宽 / 750`。本系统按 **1rpx = 0.5px（375pt 基准）** 折算，与 035 的 rpx/px 对照表一致；括号里是设计稿的 rpx。
- 文字一律用 rpx，不用 px：28rpx = 14px，24rpx = 12px，随屏缩放。
- 根字号 28rpx（14px）、行高 1.55；不再出现低于 24rpx（12px）的文字。
- 固定高度（导航、tabbar、按钮）也用 rpx，但顶部状态栏、底部安全区必须读环境值（`statusBarHeight`、`env(safe-area-inset-bottom)`）。

| 名称 | rpx | px | 用途 |
| --- | --- | --- | --- |
| `mp-page-pad` | 32 | 16 | 页面左右与顶部内边距 |
| `mp-page-bottom` | 48 | 24 | 页面底部内边距 |
| `mp-gap` | 24 | 12 | `.page-body` 纵向节奏（唯一来源） |
| `mp-card-pad` | 28 | 14 | 卡片内边距 |
| `mp-row-min` | 96 | 48 | 信息行最小高度 |
| `mp-control` | 88 | 44 | 输入框 / 金额框高度 |
| `mp-touch` | 88 | 44 | 最小热区 |
| `mp-action-h` | 96 | 48 | 主按钮与操作栏按钮高度 |
| `mp-small` | 72 | 36 | 小按钮、分段项高度 |
| `mp-chip` | 88 | 44 | chip 最小高度 |
| `mp-nav` | 100 | 50 | 自定义导航条 |
| `mp-tabbar` | 88 | 44 | tabbar 单项高度 |

## 字号阶梯

| 名称 | rpx | px | 用途 |
| --- | --- | --- | --- |
| `mp-caption` | 24 | 12 | 单位、时间、胶囊与标签文字、字段提示 |
| `mp-label` | 26 | 13 | 行键名、附注、链接、说明 |
| `mp-body` | 28 | 14 | 正文、输入值、行值 |
| `mp-body-lg` | 30 | 15 | 卡片标题、区块标题 |
| `mp-title-sm` | 32 | 16 | 表单分组标题、金额输入 |
| `mp-title` | 34 | 17 | 导航标题、弹层标题 |
| `mp-number` | 40 | 20 | 订单金额、KPI 数字 |
| `mp-display` | 76 | 38 | 首页 hero 主数字 |
| `mp-button` | 30 | 15 | 主按钮文字 |
| `mp-mono` | 26 | 13 | 订单编号 |

## 页面骨架

从上到下四段，固定元素用 fixed：

1. **导航**：`app-nav` 自定义导航，100rpx 高，背景 `rgba(252, 250, 247, 0.96)` + 1px `mp-line-soft` 底边。左侧品牌标记 56rpx（28px），标题 34rpx 居中，右侧留 `mp-capsule` 87px 给微信胶囊。标题超宽省略，不换行。
2. **内容**：`.page` padding `32rpx 32rpx 48rpx`，**不设 gap**；纵向节奏只由 `.page-body` 的 24rpx gap 承担。有 tabbar 或操作栏时改底部留白。
3. **tabbar**（一级页）或**操作栏**（流程页）：fixed 底部，见下。

`app.json` 的 `window.navigationBarBackgroundColor` 固定 `#fcfaf7`、`navigationBarTextStyle: black`——原生导航只在没有自定义导航的页面出现，两者不要同页叠加。

## tabbar

- 自定义 tabbar（`custom: true`），3 项：首页、政策、我的；跟单人工作台首页同结构，入口换待办。
- 容器 `padding: 8rpx 16rpx calc(12rpx + env(safe-area-inset-bottom))`，底 `rgba(252,250,247,.98)` + `border` 上边线。
- 单项 88rpx 高，图标 40rpx，文字 24rpx；未选中 `muted-foreground`，选中 `primary` + 650 字重。
- 页面切换不带动画，选中态立即切换；tabbar 上不放角标数字（消息走消息中心）。

## 操作栏（`.bar`）

- 高度 `mp-action-h` 96rpx + 上下 24rpx；上边线 `border`，底 `rgba(252,250,247,.97)`；`z-bar` 20。
- 结构：左侧最多两行备注（主行 26rpx / 600，副行 26rpx `muted-foreground`，最大 42% 宽），右侧一个主按钮。两个动作时，次要动作用 `btn-small-plain` 放在备注上，主按钮仍独占右侧。
- 只放「推进流程」的动作：提交报单、确认签单、登记放款。返回、取消一律放导航栏。

## 表单

- 行式表单：键左值右，`mp-row-min` 96rpx 高，padding `20rpx 28rpx`，分割线 `mp-line-soft`；必填在键后加 `*`（`primary`），不要只靠占位符。
- 输入框 `mp-control` 88rpx 高、`mp-line-input` 描边、圆角 18rpx、左右 24rpx、字 28rpx；焦点态描边换 `primary-border`，不要发光。
- 金额输入：右侧对齐 + 32rpx 字号，单位「万/元」用 24rpx 放在输入框右侧，不进输入框。
- 只读金额（销售政策合计、预计返佣）：`mp-text-2`、无描边、右对齐 32rpx，并注明「自动计算，不可修改」。
- 校验：字段级错误写在行下方（26rpx，`primary` 红），提交失败滚动到第一个错误字段；不要只弹 toast。
- 日期/机构/门店/经纪人一律走 `MPPickerSheet`，不要在页面里堆原生 picker。
- 键盘：`confirm-type="next"` 串起连续输入，最后一个字段 `done`；`cursor-spacing` 不小于 20。

## 弹层（Sheet）

- 遮罩 `rgba(66, 61, 56, 0.45)`（`z-sheet-mask` 90），面板白色、上圆角 40rpx（20px）、`max-height: 88vh`（`mp-sheet-max`），`z-sheet` 91。
- 结构：把手 72×8rpx → 标题行（标题 34rpx + 可选副标题 26rpx + 右侧 80rpx 关闭圆钮）→ 内容区（padding 0 32rpx 24rpx，唯一滚动区）→ 可选底部按钮区（按钮高 88rpx）。
- 关闭方式：点遮罩、点关闭钮、下滑；处理中（提交中）不允许关闭。
- 选择器（`MPPickerSheet`）：搜索框 88rpx + 列表行最小 104rpx（主名 30rpx + 副信息 26rpx + 选中 `✓`）+ 底部「＋ 新建」入口（padding 24rpx）。
- 弹层里不再弹弹层；二选一用页面内的 `seg` 或 `chip`。

## 卡片与列表

- 卡片：`card` 底、`border` 1px、圆角 28rpx、`shadow-mp-card`；头部 `24rpx 28rpx 16rpx`，标题 30rpx，右侧附注 26rpx。
- 订单卡（`MPOrderCard`）：编号（26rpx mono）与状态胶囊同一行 → 客户名 28rpx + 金额 40rpx（单位 24rpx）→ 副信息 26rpx → 底部脚注（padding `18rpx 28rpx 22rpx`）+ 动作 26rpx `primary-text`。
- 列表卡片的点击反馈用 `hover-class`（背景 `surface-hover`），不做整卡缩放。
- 长文本省略：单行 `ellipsis`，两行 `line-clamp-2`；编号与金额允许省略但必须能进详情看完整值。

## 状态胶囊与标签

- 胶囊：高 44rpx、`radius-pill`、24rpx 字、前面 8rpx 圆点；一屏不超过 2 个胶囊。
- 标签（tag）：44rpx 高、24rpx 字、无圆点；用于分类（贷款方式、首套/二套）。
- chip：88rpx 高、padding `14rpx 26rpx`、26rpx 字、间距 16rpx，可点、单选/多选；选中 `primary-soft` 底 + `primary-border` 边 + `primary-text` 字。横向可滑，不换行。
- 分段控件（`seg`）：`surface` 底 + `border` 描边，项高 72rpx、26rpx 字，选中项白底 + `primary-text` + `primary-border` 内描边。

## 上传资料

- 3 列网格（`mp-upload-cols`），格最小高 160rpx，gap 16rpx，虚线描边 `mp-line-input`，底 `mp-soft-2`；已上传改实线 + 白底 + 44rpx `✓` 圆点（`pill-green-bg` / `pill-green-ink`）。
- 每个格子只放文件名（省略）+ 状态（24rpx）；预览与删除在格子上长按菜单或进入预览页，不做格子内小按钮。
- 上传中显示环形进度或骨架；失败格标红并给「重试」。
- 附件只通过对象存储上传，前端不拼 URL。

## 状态、空态与异常

- 骨架屏：`.skeleton` 流光，圆角 28rpx，块高按真实内容高度；列表首屏至少 3 块。
- 空态（`MPEmptyState`）：96rpx 圆底图标 + 标题 30rpx + 一句说明 26rpx（`mp-text-3`）+ 可选主按钮（360×88rpx）。
- 失败：整页失败用空态变体 + 重试；局部失败用 `notice` 条（`primary-soft` 底 + `primary-border` 边框 + `primary-text` 字）。警示条用 `notice-warn`（`#fff8e6` / `#8a5a00`）。
- 提交成功用轻提示（居中 toast，1.5s），不弹对话框；需要后续动作时跳转页面。
- 不出现「加载中…」纯文字页；不用系统 `wx.showLoading` 遮盖整屏超过 3s。

## 与 PC 的差异（必须遵守）

- 财务操作（结算、批量导入、回款匹配、绩效锁定）**只在 PC**，小程序不提供入口，也不提供只读的财务明细页。
- 小程序不显示机构全称、公司端返点；只显示银行简称 + 区域。
- 小程序不做多选批量操作、不做列排序、不做导出。
- 手机号脱敏展示，销售端本人订单可点击直拨；跟单人端不展示完整号码。

## 微信平台约束

- 订阅消息/模板消息需要审核，审核与真机行为无法本地模拟：未配置时按 Temporary 处理，代码打 `T#` 标，不得假装已发送。
- 导航栏、tabbar、胶囊的最终位置以真机为准：iOS/Android 状态栏高度不同，必须用 `getWindowInfo()`，不接受写死值。
- rpx 不随微信「字体大小」设置缩放；真机字体缩放与 DevTools 渲染差异需真机抽查（035 §7 已列为未覆盖项）。
- 分享、扫码、支付、客服会话等能力未接入前，界面上不要出现对应按钮或置灰假按钮。
- 提审版本不得含真实客户数据；测试环境接口与生产接口分离（生产域名配置见 034）。
