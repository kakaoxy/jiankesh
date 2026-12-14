# MPCalcBox

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序的计算结果盒：几行分项 + 一行合计，金额一律只读。

- 容器：`mp-soft` 底 + `mp-line-soft` 描边 + 24rpx 圆角（12px），溢出裁切。
- 行：左右分布、padding 14rpx 24rpx、字 26rpx / `mp-text-2`；数值右对齐 + `tabular-nums`。
- 合计行：上描边 `#e9e2d9`、字重 650、数值 32rpx（16px）`primary-text`。
- 上方有小标题 24rpx / `mp-text-4`，写明这是哪个口径：「销售政策 · 预估」「组合贷拆分」。
- 下方说明一行 24rpx `muted-foreground`，写清规则：按机构 + 签单日期 + 商贷金额匹配，放款后按放款商贷额重算。
- 金额格式：元用两位小数（`8,595.00`），万用一位小数（`286.5`）；同一盒内不混用单位。

消费者提供：分项（标签 + 数值）、合计标签、说明文案。计算在后端与前端共用同一口径，**盒子只展示，不参与计算**。

别做：把合计做成可编辑输入；用绿色表示「赚了」；在盒子里放除金额以外的信息（机构、日期放到卡片行里）。

Preview: `components/MPCalcBox/preview.html`.
