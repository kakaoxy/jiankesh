# MPNavBar

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序自定义导航：状态栏占位 + 100rpx 导航条，标题 34rpx 居中，右侧给微信胶囊留 87px。

- 高度 `mp-nav`（100rpx ≈ 50px）+ `getWindowInfo().statusBarHeight`，用 `padding-top` 顶开，页面内容再用等高占位块，避免内容被盖。
- 底 `rgba(252,250,247,.96)` + 1px `mp-line-soft` 下边线；左右 `mp-page-pad`（32rpx）；标题 `mp-title`（34rpx ≈ 17px / 650），`max-width` 420rpx，超宽省略。
- 一级页：左侧品牌标记 56rpx（28px，圆角 16rpx），标题绝对居中。
- 流程页：右侧换 `‹ 返回`，标题仍居中；不要放「取消」以外的第二个文字动作。
- 右侧 87px（`mp-capsule`）永远留给微信胶囊，标题的可用宽度按「屏宽 − 2×87」算。
- 原生导航与自定义导航不要同页出现；`app.json` 的 `navigationBarBackgroundColor` 固定 `#fcfaf7`。

消费者提供：`title`、是否显示返回、可选右侧动作。真机上必须实测 iOS/Android 状态栏高度。

别做：把标题做成左对齐式导航；在导航里放搜索框；写死 44px 状态栏。

Preview: `components/MPNavBar/preview.html`.
