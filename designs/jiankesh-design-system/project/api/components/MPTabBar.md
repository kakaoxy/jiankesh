# MPTabBar

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序自定义 tabbar：3 项一级入口（首页 / 政策 / 我的），单项 88rpx，图标 40rpx，文字 24rpx。

- 容器：`padding: 8rpx 16rpx calc(12rpx + env(safe-area-inset-bottom))`，上描边 `border`，底 `rgba(252,250,247,.98)`，`z-tabbar`。
- 项：88rpx（44px）高、圆角 19rpx、图标在上文字在下，间距 4rpx。
- 未选中 `muted-foreground`；选中 `primary` + 650 字重。图标用 `assets/Icons` 的 `tab-*.png` / `tab-*-active.png` 成对切换。
- 页面若有 tabbar，内容底部必须留 `calc(160rpx + env(safe-area-inset-bottom))`（`mp-page-bottom-tabbar`）。
- 跟单人工作台的首页同为一级入口，第三项仍是「我的」；不要在 tabbar 里放「派单」这种流程动作。
- 与底部操作栏互斥：一级页用 tabbar，流程页用操作栏。

消费者提供：3 项以内的入口（路径、文案、两套图标）。切换不带动画，选中态即时生效。

别做：4 项以上；在 tabbar 上叠角标数字（消息走消息中心）；给未选中图标加彩色。

Preview: `components/MPTabBar/preview.html`.
