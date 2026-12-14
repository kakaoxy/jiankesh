# DataTable

This component has no runtime bundle. Use its documented guidelines to implement it.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `columns` | `Column<T>[]` |  |  |
| `rows` | `T[]` |  |  |
| `rowKey` | `(row: T) => string` |  | 行唯一键。 |
| `onRowClick?` | `(row: T) => void` |  | 行点击进详情；只挂一个动作。 |
| `sort?` | `{ key: string; dir: 'asc' \| 'desc' }` |  | 当前排序键与方向。 |
| `pagination?` | `{ page: number; pageSize: number; total: number; onChange: (page: number) => void }` |  | 表尾总数与分页；窄屏请改用卡片列表。 |
| `empty?` | `unknown` |  | 有值时代替表格渲染。 |
| `error?` | `unknown` |  |  |

## Notes

桌面数据表：表头 48px、行内悬停、数字右对齐。一屏内承载的是「可比较的记录」，不是内容卡片。

- **表头**：`rgba(204,0,0,.05)` 底 + `primary-text` 字 + `label-sm`（12px/600/字距 .05em），下描边 `border`。
- **单元格**：14px（`body-md`）、纵向 12px、`muted-foreground`；主标识列（客户/门店）用 `foreground` + 500。
- **数字列**：`mono` + `tabular-nums` + 右对齐，表头同样右对齐；金额单位跟数字同列，不另起一列。
- **状态列**：用 `StatusBadge` 或订单胶囊，宽度不换行；文字必须有，颜色只是辅助。
- **行悬停**：`surface-hover`，不位移、不加阴影；行可点进详情时整行 cursor pointer。
- **分隔**：行线用 `divider-soft`；最后一行去掉下边框。
- **表尾**：左侧「共 N 条 · 每页 M 条」，右侧分页（当前页 `primary` 实底白字，其余描边）。
- **空/错**：表格区域整体换成 `EmptyState` / `ErrorState`，不保留空表头；错误给重试。
- **窄屏**：≤640 一律转成卡片列表（见 *三端布局与适配*），不要横向滚动表格。

消费者提供：列定义（键、标题、对齐、宽度）、行数据、排序与分页状态、行点击。排序只用表头一次点击切换升降序，图标用 lucide `ArrowUpDown` 16px。

别做：斑马纹 + 悬停 + 边框三种分隔同时出现；给数值加千分位以外的小数装饰；把操作按钮塞进每一行（行内最多一个文字动作）。

Preview: `components/DataTable/preview.html`.
