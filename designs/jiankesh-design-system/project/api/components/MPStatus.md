# MPStatus

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序的状态与选择件：订单状态胶囊、分类标签、chip 筛选、分段控件。四者尺寸不同，含义不能互换。

- **胶囊**（状态）：高 44rpx（22px）、`radius-pill`、字 24rpx / 650、前置 8rpx 圆点；一屏最多两个。
  取色固定：审批中/进行中 `pill-blue`、等你确认/待办 `pill-amber`、已放款/已完结 `pill-green`、驳回/需关注 `pill-red`、已取消 `pill-grey`、特殊标记 `pill-plum`、待处理 `pill-orange`。
- **标签**（分类）：高 44rpx、字 24rpx、无圆点，用于贷款方式、首套/二套、多孩家庭。
- **chip**（筛选/多选）：最小高 88rpx（44px）、padding 14rpx 26rpx、字 26rpx、间距 16rpx、`mp-line-input` 描边；选中 `primary-soft` 底 + `primary-border` 边 + `primary-text` 字 + 650；禁用 `surface-hover` 底 + `#b3aba1` 字。横向可滑，不换行。
- **分段**（二选一）：`surface-hover` 底 + `border` 描边，项高 72rpx（36px）、字 26rpx；选中项白底 + `primary-text` + `primary-border` 内描边。
- 状态文案跟着角色走（跟单人「等签单」/ 销售「等你确认」），颜色仍按阶段取。

消费者提供：状态枚举、角色、当前选中项。颜色只是辅助，文字必须出现。

别做：用胶囊表达可点筛选；给同一状态两种颜色；把四个以上状态并排成一行。

Preview: `components/MPStatus/preview.html`.
