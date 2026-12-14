# MPNotice

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序提示条：页面级的错误回显与流程提醒，不遮挡操作。

- 红（需处理）：`primary-soft` 底 + `primary-border` 描边 + `primary-text` 字，标题 26rpx / 650 + 一句说明 26rpx / 1.5。
- 黄（提醒）：`#fff8e6` 底 + `#f0d9a8` 描边 + `#8a5a00` 字，用于「政策即将到期」这类不阻断的提醒。
- 位置：卡片上方或对应区块内，宽度与卡片同宽，圆角 `radius-mp-input`，padding 20rpx 24rpx。
- 一条只讲一件事；标题写结论（「业务确认被驳回」），正文写原因与下一步（「实际审批商贷金额与合同不一致，请核对后重新提交」）。
- 不自动消失；问题解决后由数据驱动消失，不要做「关闭」按钮。
- 全局失败（接口 500）仍用整页错误态；`notice` 只承载与当前页面数据相关的提示。

消费者提供：级别（红/黄）、标题、正文。文案里的字段名与术语必须与业务文档一致。

别做：把它做成 toast；用红色提示非错误信息；同时出现两条 red notice（合并成一条）。

Preview: `components/MPNotice/preview.html`.
