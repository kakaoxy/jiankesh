# MPUploadGrid

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序资料上传格：3 列网格，一格一份资料，状态用格内小字表达。

- 3 列（`mp-upload-cols`）、gap 16rpx（8px）；格最小高 160rpx（80px）、`radius-mp-input` 18rpx、padding 16rpx。
- 待传：虚线 `mp-line-input` 描边 + `mp-soft-2` 底 + 48rpx 圆形「＋」（`surface-hover` 底、`mp-text-4`）。
- 已传：实线 `border` + `card` 底 + 44rpx 绿色 `✓` 圆点（`pill-green-bg` / `pill-green-ink`），主名 26rpx、状态「已上传」24rpx。
- 上传中：环形进度（`border` 底 + `primary` 顶）+ 状态「上传中 40%」。
- 失败：`primary-border` 描边 + `primary-soft` 底，状态「重试」`primary` 色，整格可点重试。
- 文件名单行省略；预览与删除走整格点击后的预览页。
- 一格只放一份资料；分组用卡头（「报单资料 · 4 份」）区分阶段：报单、签单、审批通过、放款。

消费者提供：资料槽位定义（名称、是否必填）、上传/删除处理、进度与错误状态。上传走后端签名直传对象存储，前端不拼 URL。

别做：格子内放多个小按钮；上传失败只弹 toast 不标格；用彩色缩略图填充格子（本系统不展示图片墙）。

Preview: `components/MPUploadGrid/preview.html`.
