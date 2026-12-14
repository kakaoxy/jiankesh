# MPOrderCard

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

订单卡：小程序里每一单的基本形态。编号 + 状态 → 客户 + 金额 → 一行副信息 → 脚注 + 动作。

- 卡片：`card` 底、`border` 1px、`radius-mp-card` 14px（28rpx）、`shadow-mp-card`；padding 24rpx 28rpx 0。
- 第一行：订单编号 `mp-mono`（26rpx / `mp-text-3`）在左，状态胶囊在右（`MPStatus`，44rpx 高、字 24rpx）。
- 主行：客户名 `mp-body`（28rpx / 600）+ 门店/机构一行 `mp-label`（26rpx，`muted-foreground`，省略）；右侧金额 `mp-number`（40rpx / 650 `primary-text`），上方 24rpx 标签说明是「商贷」还是「放款商贷」。
- 副信息：26rpx `mp-text-2`，一行，写最能区分这张单的信息（预约时间、跟单人、待办项）。
- 脚注：整宽 `border-top` `mp-line-soft`，padding 18rpx 28rpx 22rpx；左侧说明（更新时间、返佣节点），右侧动作 `primary-text` 26rpx / 600（`查看详情 ›`、`去确认 ›`）。
- 整卡可点，但只允许一个主动作；点哪里都进同一详情页。
- 假数据：客户名用常见姓名，手机号 `138****8888`，编号 `JK2026xxxxx`。

消费者提供：订单数据 + 当前角色（销售/跟单决定状态文案与动作词）。

别做：卡内放两列以上表格；金额加红底；状态胶囊超过两个；把「删除」「取消」放进卡片。

Preview: `components/MPOrderCard/preview.html`.
