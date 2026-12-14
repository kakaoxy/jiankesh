# MPPickerSheet

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

选择器弹层：在 `MPSheet` 里做「搜索 + 单选列表 + 快速新建」，用于门店、经纪人、机构、信贷员、日期。

- 外层复用 `MPSheet`：把手、标题（「选择签单门店」34rpx）、关闭钮 80rpx。
- 搜索框：88rpx 高、`mp-line-input` 描边、字 28rpx，带 72rpx 清除热区；`maxlength` 与后端同值。
- 列表行：最小高 104rpx，主名 30rpx / 600 + 副信息 26rpx（区域、经纪人数、政策版本）；选中行主名 `primary-text` + 650，右侧 `✓` 32rpx。
- 列表最大 50vh，内部滚动；空结果给一行 26rpx `mp-text-4` 文案（「没有匹配的门店」），不要空着。
- 底部可选「＋ 新建门店」入口：`primary-text` 26rpx / 600，padding 24rpx 0，`border-top` `mp-line-soft`；新建后自动选中并回填。
- 日期选择：保留原生 `picker` 能力，但外观套同一套行样式；不要让原生 picker 直接弹出。

消费者提供：选项数据、是否可搜索、是否允许新建、当前值。选中即回填并关闭，不需要「确认」按钮。

别做：多选（用 chip）；分页（一次取全量，过多加搜索）；在弹层里再开二级弹层。

Preview: `components/MPPickerSheet/preview.html`.
