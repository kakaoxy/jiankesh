# MPCard

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序的信息卡：一个分组（客户信息、贷款信息、资料）一张卡，卡内是「键左值右」的信息行。

- 卡：`card` + `border` + `radius-mp-card` 14px（28rpx）+ `shadow-mp-card`。
- 卡头：序号方块 40rpx（`primary-soft` 底 + `primary-text` 字、圆角 12rpx、字 24rpx）+ 标题 `mp-body-lg`（30rpx / 650）+ 右侧附注 26rpx（「只读」「签单确认后锁定」）。
- 信息行：最小高 `mp-row-min` 96rpx（48px），padding 20rpx 28rpx，gap 20rpx；键 `mp-label`（26rpx `mp-text-3`）左，值 `mp-body`（28rpx / 600）右对齐、单行省略；行间 `mp-line-soft` 分割，首行不画线。
- 行尾可带箭头（16rpx 45° 双线，`mp-text-4`）表示可进入；可点的行整行热区 ≥ `mp-touch` 88rpx。
- 一张卡 3–6 行；超过 6 行拆成两张卡，或收进「更多资料」入口。
- 值是「无数据」时写 `—`，不要写「暂无」「未填写」。

消费者提供：标题、可选序号、附注、行数据（键、值、是否可点）。

别做：卡内嵌套卡片；给信息行加底色斑马；把长文本塞进右对齐值里（改左对齐并允许换行，最多两行）。

Preview: `components/MPCard/preview.html`.
