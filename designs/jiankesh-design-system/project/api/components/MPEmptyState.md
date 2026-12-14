# MPEmptyState

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序的空态与骨架屏：告诉用户「现在没有」和「下一步做什么」，加载时用骨架而不是转圈。

- 空态：96rpx（48px）圆底图标（`surface-hover` 底、`mp-text-4` 字、40rpx）+ 标题 30rpx / 600 + 一句说明 26rpx `mp-text-3` + 可选主按钮（360×88rpx，渐变，`radius-mp-button`）。
- 结构放在卡片内时为整卡上下 80rpx 留白；整页空态居中于内容区。
- 文案：标题一句结论（「还没有报单」），说明写条件（「选择门店与经纪人后即可提交」），按钮写动作（「新建报单」）。不用感叹号、不用颜文字。
- 骨架：`linear-gradient(90deg, #f3f1ee 25%, #faf8f5 37%, #f3f1ee 63%)` + `background-size: 400% 100%` + `duration-skeleton` 1400ms，圆角 28rpx；块高与真实卡片一致，首屏至少 3 块。
- 权限空态与数据空态要分开：无权限写「当前角色看不到该门店的订单」，不要显示成「暂无数据」。

消费者提供：标题、说明、可选按钮、图标（用文字符号或 lucide 同款描边图标，不用 emoji）。

别做：纯文字「暂无数据」；在空态里放两个按钮；骨架用红色；加载超过 3 秒仍只有一个转圈。

Preview: `components/MPEmptyState/preview.html`.
