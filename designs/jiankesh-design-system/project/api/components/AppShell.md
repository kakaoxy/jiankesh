# AppShell

This component has no runtime bundle. Use its documented guidelines to implement it.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `groups` | `NavGroup[]` |  | 分组导航；≤960px（`bp-compact`）时整组隐藏。 |
| `current` | `string` |  | 当前项 href，用于 `sidebar-primary` 选中态。 |
| `breadcrumb?` | `string[]` |  | 面包屑，最后一级为当前页。 |
| `headerActions?` | `React.ReactNode` |  | 顶栏右侧动作（通知、头像），置于搜索框之后。 |
| `children?` | `React.ReactNode` |  | 内容区，自动套 1400 容器与 `container-padding`。 |

## Notes

毛玻璃外壳 + 居中文档：PC 后台每一页都套在这个骨架里，侧栏与顶栏永久固定，只有内容区滚动。

- **外壳**：`sidebar`（黑 70%）+ 12px blur + `sidebar-border` 1px。侧栏宽 `shell-sidebar` 256，折叠 `shell-sidebar-collapsed` 64；顶栏高 `shell-header` 64。
- **导航项**：34px 高、`radius-md`、文字 12.5px；默认 `rgba(255,255,255,.7)`，悬停 `sidebar-accent` + 白字，当前项 `sidebar-primary` + `sidebar-primary-foreground` + 600 字重。分组标签 9.5px、字距 `0.14em`、白 36%。
- **顶栏**：面包屑（最后一级白字）+ 全局搜索（`rgba(255,255,255,.1)` 底、36px 高）+ 头像。搜索框在 ≤640 收窄，快捷键提示隐藏。
- **内容区**：`container-max` 1400 居中，`container-padding` 32 横向，顶部 26、底部 `space-10`。页头一行：`headline-lg` 标题 + 一句摘要 + 一个 `primary` 动作。
- **窄屏**：≤960（`bp-compact`）侧栏变顶部横条、导航组隐藏、主区 padding 20；抽屉占满宽度。

消费者提供：导航数据（分组 + 项 + 当前项）、面包屑、顶部动作、页面内容。外壳本身不接收业务状态。

别做：在外壳里再套一层侧栏；给外壳加除红色当前项以外的彩色；把外壳做成全屏深色（工作区永远是浅色）。

Preview: `components/AppShell/preview.html`.
