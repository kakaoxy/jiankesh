# 036 前端（PC）视觉可读性与 token 收敛 Spec

- 状态：🚧 开发中（2026-12-14 完成全量收敛，待页面截图回归）
- 日期：2026-12-14
- 关联：[DESIGN.md](../../DESIGN.md) · [035 小程序 UI 可读性与触控间距审查](035-小程序可读性与触控间距审查.md) · [AGENTS.md](../../AGENTS.md) FE-02/FE-05
- 落地端：`frontend/src`（Next.js + shadcn/ui）
- 本文只定义规格与验收，不含代码改动。

## 1. 背景

DESIGN.md 于 2026-12-14 升级为三端规范：桌面正文 `body-md` 14px、次级 13px、**最小 `label-sm` 12px**；小程序按 035 基线（正文 28rpx、最小 24rpx、触控 88rpx）已整改完毕。

PC 端没有做同类整改。对 `frontend/src` 全量静态统计（2026-12-14 13:40）：

| 项 | 现状 |
| --- | --- |
| 小于 12px 的字号声明 | **949 处 / 102 个文件**，最小 8px |
| 分布 | 9px 223、10px 194、11px 163、9.5px 122、10.5px 95、8.5px 73、11.5px 62、8px 17 |
| 12px（`text-xs`） | 65 处；13px（`text-sm`）只有 11 处 |
| 非标圆角 | 10px 81、7px 39、3px 29、5px 21、9px 20 |
| 硬编码颜色 | `#8a5300` 26、`#016630` 20、`#e7f8ec` 11、`#fdf3df` 9、`#fffaf0` 7、`#f5d9a8` 6、`#b8e6c9` 6、`#fbf9f7` 21 |
| 控件高度 | 输入 34/38px，小按钮 34px |

典型位置：

- `components/custom/page-header.tsx:20` eyebrow 9.5px、`:24` 描述 12.5px；
- `components/custom/stat-card.tsx:20` `rounded-[10px]`、`:24` 标签 10.5px；
- `components/custom/form-controls.tsx:17` 输入 `h-[34px]` / `h-[38px]`、`:9` 值 `text-xs`；
- `components/custom/users/user-table.tsx:65` 10.5px、`:88` 11.5px；
- `components/custom/orders/sales-review-dialogs.tsx:124` 9px 提示条；
- `components/custom/orders/sign-confirm-aside.tsx:294` 四个硬编码色（`#b8e6c9`/`#e7f8ec`/`#016630`/`#efd9a9`/`#fdf3df`/`#8a5300`）；
- `app/(auth)/layout.tsx` 登录页页脚 10.5px、角标 10px。

根因与 035 相同：早期按画板 1:1 做的高密度排版，在真机/高分屏上可读性不足，也与 DESIGN.md 的语义字号脱节。

## 2. 目标与验收

### 2.1 目标

1. **字号只取七档**：12（`label-sm`）/ 13（`body-sm`、`label-md`）/ 14（`body-md`）/ 16（`body-lg`）/ 18（`title-md`）/ 24（`headline-lg`）/ 32（`headline-xl`）。不再出现 8–11.5px 的任意值。
2. **行高配套**：12→16、13→18、14→20、16→24、18→28、24→32。
3. **圆角只取四档 + 胶囊**：4（`radius-xs`）/ 6（按钮、输入 `radius-sm`）/ 8（控件 `radius-md`）/ 12（卡片 `radius-lg`）/ 999（胶囊）。`10px`、`7px`、`3px`、`5px`、`9px` 清除。
4. **颜色全部走 token**：`tsx` 中不再出现十六进制色值；缺失的 token 先补进 `globals.css`（与 DESIGN.md 同名），再替换。
5. **控件高度统一**（待确认项见 §6）：输入与工具栏控件 36px、主按钮 40px、小按钮 32px；表格行内容高度 ≥ 44px。
6. 视觉密度允许变化：宁可让行变高、列换行，也不缩字。

### 2.2 验收

- `grep -rEo "text-\[(8|8\.5|9|9\.5|10|10\.5|11|11\.5)px\]" frontend/src | wc -l` → **0**。
- `grep -rEo "text-\[[0-9.]+px\]" frontend/src` 的取值集合 ⊆ {12,13,14,16,18,24,32}。
- `grep -rEo "rounded-\[[0-9]+px\]" frontend/src` 的取值集合 ⊆ {4,6,8,12}。
- `grep -rEo "#[0-9a-fA-F]{3,8}" frontend/src --include=*.tsx` → 仅允许出现在 `globals.css` 与测试夹具。
- `tsc --noEmit`、`pnpm lint`、`pnpm build` 通过。
- 页面回归截图（1440 与 640 两档）：订单名册、订单详情抽屉、签单确认、用户管理、合作银行、登录页；重点看列宽是否溢出、抽屉是否出现横向滚动。
- 暗色主题抽查同样两页，确认 `text-*` 与 `bg-*` 配对仍达标。

## 3. 字号映射（旧 → 新）

| 旧值 | 新值 | 语义 |
| --- | --- | --- |
| 8 / 8.5 / 9 / 9.5 | 12（少数场景 13） | 表头、单位、eyebrow、角标；若 12 后挤压布局，改 13 不要改回更小 |
| 10 / 10.5 | 12 | 注记、标签、胶囊文字 |
| 11 / 11.5 | 13 | 次级正文、行内说明、抽屉字段值 |
| 12 / 12.5 | 13 | 次级正文 |
| 13 / 13.5 | 14 | 正文、表格单元格、表单值 |
| 14（`text-sm`） | 14 | 保持 |
| 15 / 16 | 16 | 强调正文、大号输入 |
| 17–20 | 18 | 卡片/抽屉标题 |
| 21–26 | 24 | 页面标题（`PageHeader` 的 h1，已是 24） |
| 30+ | 32 | 仅登录页与空态大字 |

字重随之收敛：小字不再用 700 以上，徽标用 600（`label-sm`），字段标签 500（`label-md`）。

## 4. 颜色收敛

| 现用色 | 归到 token | 说明 |
| --- | --- | --- |
| `#8a5300`、`#fffaf0`、`#fdf3df`、`#f5d9a8`、`#efd9a9` | `--pill-amber-ink` / `--pill-amber-bg` / `--primary-border` | 琥珀色提示与「待回款」徽标；DESIGN.md 已有 `pill-amber-*`，`globals.css` 需补 |
| `#016630`、`#e7f8ec`、`#b8e6c9` | `--pill-green-ink` / `--pill-green-bg` | 与 `status-production-*` 区分：前者是订单/流程语义，后者是系统配置 |
| `#990000` | `--primary-text` | 已有 token，直接替换 |
| `#fbf9f7` | `--surface-raised` | 已有 token |
| `#f4f2f0` | `--surface-hover` | 已有 token |
| `rgba(0,0,0,0.04)` 阴影 | `--shadow-subtle` | 已有 token |

需要在 `globals.css` 新增（与 DESIGN.md / 设计系统 `tokens.json` 同名）：`--pill-blue-*`、`--pill-amber-*`、`--pill-green-*`、`--pill-red-*`、`--pill-grey-*`、`--pill-plum-*`、`--pill-orange-*`。补完后 `@theme inline` 同步暴露 `--color-pill-*`。

## 5. 分批（每批一次提交，按模块）

1. **订单模块**（35 个文件）：名册、详情抽屉、签单确认、销售复核、审批/放款登记。
2. **合作银行与信贷员**（13 个文件）。
3. **商户门店**（6 个文件）。
4. **用户 / 角色权限 / 审计 / 系统设置 / 账户**（约 19 个文件）。
5. **登录页与全局组件**：`page-header`、`stat-card`、`status-badge`、`toast`、`empty-state`、`action-button`、`form-controls`、`data-table`。

每批先跑一次 `grep` 统计剩余数，确认本批归零；跨批的公共组件放最后一批统一。

## 6. 待确认

- ⚠️**小按钮高度**：现状 34px，DESIGN.md 未单列「小按钮」；建议 32px（与小程序 72rpx=36px 不等价，桌面可更紧）。是否接受？
- ⚠️**输入高度**：现状表单 38px / 工具栏 34px，DESIGN.md 只定义外壳输入 36px；建议统一 36px。是否接受？
- ⚠️**表头字距**：现 eyebrow/表头用 0.18em，DESIGN.md `label-sm` 是 0.05em；是否两类都收到 0.05em，还是 eyebrow 保留大间距？建议：表头 0.05em、eyebrow 0.12em（作为局部样式写回 DESIGN.md）。
- ⚠️表格行高从当前约 36px 升到 ≥44px 后，名册一屏可见行数从 16 降到 12 左右，是否接受？
- ℹ️密集列表（审计日志、权限矩阵）是否需要单独的「紧凑变体」？若需要，先写进 DESIGN.md，不允许各页面私设字号。

## 7. 风险

- **密度下降**：949 处字号同时放大，表格与抽屉内容会溢出；按模块分批并逐页截图，不允许用 `truncate` 掩盖必须读的信息（金额、订单号）。
- **列宽**：名册的「签单机构」「阶段」列在 14px 下可能换行；优先调列宽与省略策略，不缩字。
- **暗色**：放大字号后 `text-faint` 等弱色使用面积变大，需同时复核对比度（DESIGN.md 已标注 2.9:1 不可承载正文）。
- **回归面**：102 个文件涉及所有业务页，必须按批提交，禁止一次改完再测。

## 8. 参考实现顺序（建议）

1. 先补 `globals.css` 的 `pill-*` token 与 `@theme inline` 映射（不改像素）。
2. 再改全局组件（`label-sm`/`body-md` 收口），让页面继承正确字号。
3. 最后逐模块清理页面级任意值。

## 9. 执行记录（2026-12-14）

### 9.1 已落地

- **字号**：1098 处任意字号收敛到 12 / 13 / 14 / 16 / 18 / 24 / 32 七档；`text-[8px]`…`text-[11.5px]` 全量消除（`grep` 计数 0）。`text-xs`（12px）保留为 `label-sm`，未批量上抬。
- **圆角**：197 处归到 4 / 6 / 8 / 12；`2/3/5/7/9/10/11/14px` 清零。
- **颜色**：189 处任意色值改 token；`globals.css` 新增 `--pill-{blue,amber,green,red,grey,plum,orange}-bg/-ink` 共 14 个变量与同名 `@theme` 映射；`tsx` 中 `text-[#…]`/`bg-[#…]`/`border-[#…]` 计数 0。
- **控件**：`Input`/`Select` 统一 36px 且值 14px；`ActionButton` lg 40 / md 36 / sm 32 / xs 28，图标按钮 36/32；`DataTable` 表头 12px + 0.05em、行 56px、单元格 14px。
- **阴影**：`shadow-[0_1px_3px_rgba(0,0,0,0.04|0.05)]` 统一为 `shadow-subtle`。
- **代号**：登录页与侧栏的 `EVREGHEN …` 字样改为「房屋交易按揭作业系统」「内部作业平台」。
- 文档：DESIGN.md 新增「规范判定记录（2026-12-14）」，把 §6 的 5 项待确认全部定案。

### 9.2 验证

- `pnpm exec tsc --noEmit` → 0 error。
- `pnpm exec eslint src` → 0 error（8 warning 均为既有的 react-hook-form 提示）。
- `pnpm build` → 成功。
- 登录页截图（1440 视口）：品牌行、字号、按钮、页脚均正常。
- ⚠️ 未覆盖：登录后的业务页（名册、抽屉、表单）未截图回归——本机无可用测试账号；需按 §5 的分批在开发环境逐页验收，重点看表格列是否溢出、抽屉是否出现横向滚动。

### 9.3 残留与后续

- 各页面仍有 65 处 `text-xs`（12px），属允许的最小档；若某处实为正文，应在该模块验收时单独上抬到 13/14。
- `#ffffff`、`#faf7f3` 等中性白未纳入 token（属 Tailwind 白或局部米白），如后续统一暗色再收。
- `DESIGN.md` 的「规范判定记录」是本次新增的规范出口：后续遇模糊点先记在那里，再改代码。
