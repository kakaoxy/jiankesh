# MPButton

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序按钮：主按钮 96rpx 渐变、次按钮描边、小按钮 72rpx 用于卡片内。

- 主：高 `mp-action-h`（96rpx = 48px）、`radius-mp-button` 12px（24rpx）、`linear-gradient(135deg, primary, primary-strong)`、白字 `mp-button` 15px（30rpx）/650、`shadow-mp-primary`。
- 按下（`hover-class`）：`opacity .88`。不做缩放、不换色。
- 次：`card` 底 + `mp-line-input` 描边 + `mp-text-2` 字，用于「保存草稿」「取消」。
- 小：高 `mp-small` 72rpx（36px）、padding 0 24rpx、圆角 16rpx、字 26rpx；`small-brand` 淡红底 + `primary-border` 描边（修改、复制编号），`small-plain` 白底描边（次要）。只用于卡片头与工具栏。
- 禁用/提交中：保持主色、`opacity .42`、去掉阴影；文案变成进行态（「提交中…」），并阻止重复点击。
- 宽度：底部操作栏内 `flex:1`，页面内块级全宽；两个按钮并排时各占一半，间距 24rpx。
- 文案：动词开头 2–4 字（提交报单 / 确认签单 / 登记放款 / 确认放款）。

消费者提供：文案、点击处理、禁用原因。加载态写在按钮文字里，不要另起 toast。

别做：一个页面两个主按钮；描边按钮用红色描边表达主次；把微信原生 `open-type` 按钮样式留在页面上。

Preview: `components/MPButton/preview.html`.
