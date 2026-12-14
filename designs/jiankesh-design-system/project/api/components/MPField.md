# MPField

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序的输入行：键在左、控件在右，88rpx 高，金额右对齐，只读金额不带描边。

- 行：最小高 `mp-row-min` 96rpx；键 `mp-label` 26rpx `mp-text-3`，必填在键后加 `*`（`primary`）。
- 输入：高 `mp-control` 88rpx（44px）、`mp-line-input` 描边、`radius-mp-input` 9px（18rpx）、左右 24rpx、字 28rpx；聚焦描边换 `primary-border` + 3px `primary-soft` 光晕（不是发光）。
- 金额：容器内数字右对齐 32rpx / 600 + `tabular-nums`，单位「万/元」在容器右侧 24rpx `muted-foreground`；不要在输入框里塞单位。
- 只读金额（销售政策合计、预计返佣）：无描边、`primary-text`、650 字重、32rpx，下方 24rpx 说明「按商贷金额自动计算，不可修改」。
- 错误：行下 `primary` 26rpx 文案（「签单日期不能为空」），输入描边同时变 `primary`；提交失败滚动到第一个错误字段。
- 文本域：最小高 140rpx、28rpx / 1.55、`mp-text-2`，用于成本备注、驳回原因。
- 提示：`mp-text-4` 24rpx，写在字段下方，一条以内。

消费者提供：字段定义（键、值、必填、只读、类型、校验文案）、变更处理。

别做：用 placeholder 代替标签；把错误只做成 toast；数字输入允许中文与全角符号；把只读金额做成可点的输入框。

Preview: `components/MPField/preview.html`.
