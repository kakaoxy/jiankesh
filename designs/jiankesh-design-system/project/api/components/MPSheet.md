# MPSheet

This component has no runtime bundle. Use its documented guidelines to implement it.

## Notes

小程序底部弹层：从底部上滑，最大 88vh，用于表单、确认、选择。

- 遮罩 `rgba(66,61,56,.45)`（`z-sheet-mask` 90）；面板 `card` 底、上圆角 `radius-mp-sheet` 20px（40rpx）、`max-height: 88%`（`mp-sheet-max`）、`z-sheet` 91。
- 结构：把手（72×8rpx `mp-line-input`）→ 标题行（`mp-title` 34rpx / 650 + 可选副标题 26rpx + 右侧 80rpx 关闭圆钮，`mp-soft` 底）→ 内容区（唯一可滚动区，padding 0 32rpx 24rpx）→ 可选底部按钮区（`border-top` `mp-line-soft`，按钮各占一半，高 88rpx）。
- 关闭：点遮罩、点关闭钮、下滑；提交中禁止关闭，并禁用遮罩点击。
- 内容区 padding 0 32rpx；列表行最小高 104rpx、`mp-line-soft` 分割，选中项文字 `primary-text` + `✓`。
- 一次只开一层；弹层内再需要选择时，换页内 `chip` / 分段控件。
- 键盘弹起时弹层整体上移，输入框用 `cursor-spacing` 保证可见，不要让弹层被键盘盖住。

消费者提供：标题、副标题、内容、底部按钮（可选）。关闭与提交的回调必须都处理。

别做：全屏遮罩 + 居中弹窗（移动端用底部弹层）；弹层里再弹弹层；把长表单放进弹层（超过 3 屏改用整页）。

Preview: `components/MPSheet/preview.html`.
