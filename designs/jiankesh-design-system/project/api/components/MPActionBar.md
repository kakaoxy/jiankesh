# MPActionBar

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序底部操作栏：左侧一行结论，右侧一个主按钮，固定在最下方。

- 容器：`border-top` `border`、底 `rgba(252,250,247,.97)`、`z-bar` 20、padding 24rpx 32rpx；外层再加 `env(safe-area-inset-bottom)`。
- 左侧备注：最大 42% 宽，主行 26rpx / 600（「可提交」「合计 346.5 万」），副行 26rpx `muted-foreground`（「提交后生成订单编号」「核对金额一致后确认」）。
- 右侧按钮：`flex:1`、高 `mp-action-h` 96rpx（48px）、主按钮样式；文案用流程动词。
- 只放推进流程的动作；返回、取消、编辑一律放导航栏或页面内。
- 页面内容底部留白 `calc(190rpx + env(safe-area-inset-bottom))`（`mp-page-bottom-bar`），否则最后一张卡会被盖住。
- 提交中：按钮转「提交中…」并禁用，备注换成进度说明；不要弹全屏 loading。
- 与 tabbar 互斥：有操作栏的页面不显示 tabbar。

消费者提供：备注两行文案、按钮文案与提交处理、禁用原因。

别做：放两个以上按钮；把备注做成可点；用透明底让内容透出来（会与卡片糊在一起）。

Preview: `components/MPActionBar/preview.html`.
