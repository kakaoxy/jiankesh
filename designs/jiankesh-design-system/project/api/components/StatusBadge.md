# StatusBadge

This component has no runtime bundle. Use its documented guidelines to implement it.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `status` | `StatusKind` |  | 决定底色与是否带状态点。 |
| `label?` | `string` |  | 覆盖默认文案（用业务词，如「已接入」）。 |
| `className?` | `string` |  |  |

## Notes

系统状态徽标（启用/停用/待激活/进行中/失败）。描述「一条配置或一次执行」的状态，不描述订单进度。

- 圆角 `radius-pill`、内边距 3px 8px、字 10px/600、行高 1.4。
- 状态点 5px：启用 `success`、待激活 `warning`、停用 `text-faint`、失败不用点。
- 配色固定：启用 `status-production-*`、待激活 `status-mock-*`、停用 `status-planned-*`、进行中 `status-development-*`、失败 `danger-soft` + `danger-deep`。
- 文字必须保留（「启用」「停用」），不要只给色点；同屏最多两种状态色。
- 订单进度用 `MPStatus` 的 `pill-*` 系列，两者不要混用——一套说配置，一套说业务。

消费者提供：状态枚举 + 可选自定义文案（业务词优先，如「已接入」覆盖「启用」）。

别做：给状态加边框或阴影；用状态色做整行底；给「成功」用绿色文字（绿是状态点色，不是文字色）。

Preview: `components/StatusBadge/preview.html`.
