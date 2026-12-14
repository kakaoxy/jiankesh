# LoginSplit

This component has no runtime bundle. Use its documented guidelines to implement it.

## Props

| Prop | Type | Default | Description |
|---|---|---|---|
| `tagline` | `string` |  | 左侧一句话定位，建议不超过 14 字。 |
| `description?` | `string` |  | 一句话补充，13px `muted-foreground`。 |
| `stats?` | `{ value: string; label: string }[]` |  | 左侧底部指标（≤3 组）。 |
| `title?` | `string` |  | 登录卡标题，默认「登录」。 |
| `children?` | `React.ReactNode` |  | 表单与提交按钮。 |
| `error?` | `string` |  | 卡片内错误提示（账号或密码错误），不用 toast。 |

## Notes

登录页：左右各 50%，左侧纸白 + 点阵，右侧 `primary → primary-strong` 红渐变，上面浮一张白卡。全站唯一允许大面积红底的场景。

- **左侧**：`background` + 24px 点阵（`rgba(66,61,56,.1)`）；顶部品牌锁定（标记 40px + 名称 15px/650）；中部 `headline-xl` 一句话（不超过两行）；底部三组指标（数值 18px `tabular-nums` + 12px 说明）。
- **右侧**：`linear-gradient(145deg, primary, primary-strong)`；三个同心圆环（白 14%/10%/7%）做纹理，从右下溢出，不进登录卡区域。
- **登录卡**：`card` 底、`radius-md`、`shadow-dialog`、24px 内边距、300px 宽；标题 `title-md`，说明 12px `muted-foreground`，输入 38px 高（`surface-input` + `input` 描边），主按钮 40px 全宽。
- **窄屏**：≤900 隐藏左侧视觉，只留红色面板，上下留 `space-8`。
- **错误**：字段级错误写在输入下方 12px，`primary` 红；账号密码错误用卡片内提示条，不用 toast。

消费者提供：品牌标记与名称、一句话定位、指标、登录表单字段与提交处理。

别做：给登录卡加阴影以外的装饰；左侧放插画或人像；右红左灰的镜像版本。

Preview: `components/LoginSplit/preview.html`.
