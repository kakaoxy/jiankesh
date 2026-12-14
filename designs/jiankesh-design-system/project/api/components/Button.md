# Button

This component has no runtime bundle. Use its documented guidelines to implement it.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `variant?` | `'primary' \| 'secondary' \| 'ghost' \| 'danger' \| 'shell'` | `"secondary"` | primary 一屏最多一个；danger 仅用于删除/驳回。 |
| `size?` | `'md' \| 'sm'` | `"md"` | sm 32px 只用于工具栏与表格行内。 |
| `icon?` | `React.ReactNode` |  | 左侧 lucide 图标（16px）。 |
| `disabled?` | `boolean` |  | 禁用时保持底色 + opacity .42，文案说明原因。 |

## Notes

桌面按钮。主操作 `primary` 一屏最多一个，其余用描边或文字按钮。

- **主**：`primary` 底 + `primary-foreground` 字，40px 高、`radius-sm`、14px/500；悬停 `primary-strong`。
- **次**：`card` 底 + `border` 描边；悬停 `border-hover` + `surface-hover`。
- **文字**：透明底 + `primary-text` 字；悬停 `primary-soft` 底。用于表格行内动作（修改、复制编号）。
- **危险**：`destructive` 底 + `destructive-foreground`，只用于删除/驳回，必须二次确认。
- **外壳内**：`sidebar-border` 描边 + `sidebar-foreground` 字，悬停 `sidebar-accent`；焦点环用 `focus-inverse`。
- **小号**：32px 高、13px 字，只用于工具栏与表格行内，不用于流程提交。
- 禁用：主色底保持、`opacity .42`，文案说明原因（「提交中」而不是只变灰）。
- 焦点：`ring` 2px + offset 2px，任何主题都可见。

消费者提供：文案（动词开头，2–4 字）、点击处理、可选图标（lucide 16px，`currentColor`）。图标在左、文字在右，间距 `space-2`。

别做：按钮里放两行文字；用彩色描边表达主次；把「取消」做成主色按钮。

Preview: `components/Button/preview.html`.
