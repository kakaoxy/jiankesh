# 003 用户与权限管理模块与登录页 · 1:1 落地规格

- 文档状态：🔍 待确认（评审通过后转 ✅ 已确认，未确认前不进入开发）
- 版本：v1.0
- 日期：2026-12-03
- 需求来源：[001 按揭订单管理系统-需求说明-V0.2](001-按揭订单管理系统-需求说明-V0.2.md)
- 设计画布：[canvas.json](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/canvas.json)
- 视觉规范：[DESIGN.md](/Users/bugco/Desktop/jiankesh/DESIGN.md)
- 适用端：PC Web（Next.js + TypeScript + shadcn/ui）。本模块不涉及小程序与后端业务页面。

## 目录

0. [文档目的与验收定义](#0-文档目的与验收定义)
1. [信息架构与角色模型](#1-信息架构与角色模型)
2. [设计令牌](#2-设计令牌)
3. [App Shell 全局规范](#3-app-shell-全局规范)
4. [共享组件规格](#4-共享组件规格)
5. [登录页 `/login`](#5-登录页-login)
6. [用户管理 `/system/users`](#6-用户管理-systemusers)
7. [新建/编辑用户抽屉](#7-新建编辑用户抽屉-systemusersdrawercreateeditid)
8. [角色与权限 `/system/roles`](#8-角色与权限-systemroles)
9. [操作日志 `/system/audit`](#9-操作日志-systemaudit)
10. [全局交互与可访问性规则](#10-全局交互与可访问性规则)
11. [API 与数据模型契约](#11-api-与数据模型契约)
12. [前端落地映射](#12-前端落地映射nextjs)
13. [验收清单](#13-验收清单)
14. [变更记录](#14-变更记录)
15. [附录：画板文案与数据基线](#15-附录画板文案与数据基线)

## 0. 文档目的与验收定义

### 0.1 目的

把现有 5 个高保真画板转成可直接开发的实现规格。开发人员只读本文 + `DESIGN.md` + 画板 HTML，即可在不猜测间距、颜色、文案、状态和接口字段的情况下完成 1:1 页面。

### 0.2 “1:1 落地”的验收定义

1. **基准视口**：浏览器 1440px 宽、100% 缩放、默认 16px 根字号、`devicePixelRatio=1`。登录页按 1440×900 验收，其余四页按 1440×1024 验收。
2. **静态区块**：同一内容、同一视口下，主要区块的位置与尺寸误差 ≤ 2px；字体、颜色、圆角、边框、阴影必须使用本文指定值，不得“接近即可”。
3. **文案**：所有固定文案逐字一致，包含中文全角标点、空格、大小写、版本号与数字格式。
4. **动态数据**：列表行数、分页数量、统计值随真实数据变化；列宽、行高、空态高度不因数据变化。
5. **状态完整**：必须有 loading / empty / error / 无权限四类状态。设计稿只展示了有数据的默认态；本文第 6 节给出补充规范。
6. **响应式**：1440、1280、960、900、640 五个宽度必须无布局断裂；表格允许横向滚动，不允许压缩到文字重叠。
7. **可访问性**：键盘可完成全部操作，焦点可见，图标按钮有 `aria-label`，表单错误与输入框通过 `aria-describedby` 关联。
8. **真实性**：所有演示数据为假数据；页面打开时不得自动创建真实用户、发短信或写审计日志。

### 0.3 设计源与校验值

| 画板 | 文件 | 尺寸 | SHA-256（评审基线） |
|---|---|---|---|
| 登录页 | [Main.dc.html](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/Main.dc.html) | 1440×900 | `63cea064127984188d624354ddd2f012b7be9beb56a111abefe0fea6ebd7a7aa` |
| 用户管理 | [Users.dc.html](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/Users.dc.html) | 1440×1024 | `9c50fafb99627d36c7d1384071e01799acf77abb33f616d67b1b5dc75f69db3a` |
| 角色与权限 | [Roles.dc.html](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/Roles.dc.html) | 1440×1024 | `73be840fffcdd0b495081c1a872915f32620ba15570445ae999cd8f43ea37c89` |
| 新建用户抽屉 | [UserForm.dc.html](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/UserForm.dc.html) | 1440×1024 | `1d316c592fb5bebbef8b311feb6b88deee69f0fdf94681d66e1fd99ff88fcbf0` |
| 操作日志 | [Audit.dc.html](/Users/bugco/Desktop/jiankesh/designs/user-permission/project/Audit.dc.html) | 1440×1024 | `313672af2a40f69f7a7793d42888c882f2e85b56b222b3ea2b0599f4a0c51e37` |

### 0.4 不在范围

- 不实现销售报单、派单、订单、银行、商户、财务、绩效等业务模块；侧栏这些入口只做导航占位。
- 不实现小程序端登录、微信授权、短信模板、银行接口。需要外部条件的项按 `T#` 标记 Temporary，不得假完成。
- 不提供自助注册、自助找回密码、SSO、微信扫码登录；忘记密码仅提示联系管理员。
- 暗色模式按 `DESIGN.md` 与 `globals.css` 的 `.dark` 变量实现；不另行出画板，本模块以浅色画板做 1:1 验收，暗色仅做可读性验收，不得自行发明暗色 token。
- 不实现角色创建/编辑的完整权限设计器以外的业务规则配置；角色管理仅覆盖本模块所需字段。

## 1. 信息架构与角色模型

### 1.1 页面与路由

| 页面 | 路由 | 布局 | 主要组件 | 访问权限 |
|---|---|---|---|---|
| 登录页 | `/login` | 无 App Shell，全屏左右分栏 | 登录表单 | 未登录可见 |
| 用户管理 | `/system/users` | App Shell | 统计、筛选、用户表、分页、新建/编辑抽屉 | `system.user.view` |
| 角色与权限 | `/system/roles` | App Shell | 角色列表、数据范围、权限矩阵、成员 | `system.role.view` |
| 操作日志 | `/system/audit` | App Shell | 统计、筛选、日志表、详情抽屉 | `system.audit.view` |

根路径 `/` 为工作台占位页；已登录用户访问 `/login` 时重定向 `/`；未登录访问任一 App Shell 页面时重定向 `/login?returnTo=<当前路径>`。登录成功默认回 `/`，存在合法 `returnTo` 时回该站内路径。

### 1.2 角色与数据范围

系统内置四个角色，不允许删除或修改 `code`：

| 角色 code | 显示名 | 默认数据范围 | 说明 |
|---|---|---|---|
| `admin` | 管理员 | `all`（全量数据） | 全量功能与数据、系统配置 |
| `operations` | 跟单人（运营） | `all_orders`（全部订单） | 全部订单、配单、案件进度、银行基础数据与政策 |
| `finance` | 财务 | `finance`（财务数据 + 必要订单） | 财务订单、应收应付、结算、绩效锁定 |
| `sales` | 销售 / 报单人 | `self_store`（本人订单及本人维护门店） | 报单、预约、本人门店；销售端不展示支行全称、政策、信贷员、单量 |

- 一个用户可拥有多个角色；功能权限取并集，数据范围取并集。
- 用户基本信息的组织归属只到**归属部门**，不存在“归属门店”字段；门店是独立业务对象，销售与门店通过“本人维护门店”关系关联。
- 管理员看到的角色成员数允许重叠（同一人可有多个角色）；页面中的“36 名成员”为去重后的用户数，“3 + 8 + 5 + 24 = 40”为角色分配次数，不是用户总数。

### 1.3 功能权限码

本模块只定义与页面直接相关的权限；业务模块权限由后续订单/财务模块补全。

| 权限码 | 名称 | 页面表现 |
|---|---|---|
| `system.user.view` | 查看用户 | 可见用户管理菜单与页面 |
| `system.user.create` | 新建用户 | 显示“新建用户”按钮 |
| `system.user.update` | 编辑用户 | 行内“编辑”可用 |
| `system.user.disable` | 停用/启用用户 | “更多操作”中的启停项可用 |
| `system.user.reset_password` | 重置密码 | “更多操作”中的重置项可用 |
| `system.user.export` | 导出名单 | 显示“导出名单” |
| `system.role.view` | 查看角色 | 可见角色权限菜单与页面 |
| `system.role.create` | 新建角色 | 显示“新建角色” |
| `system.role.update` | 编辑角色 | 可修改角色名称、描述、数据范围、权限 |
| `system.role.delete` | 删除角色 | 非内置角色显示删除入口 |
| `system.audit.view` | 查看操作日志 | 可见操作日志菜单与页面 |
| `system.audit.export` | 导出日志 | 显示“导出日志” |

- UI 隐藏只是体验层；后端每个接口必须独立校验权限码与数据范围。
- 无页面权限时，前端显示 403 页；菜单项不渲染。
- 无操作权限时，按钮不渲染；后端收到越权请求返回 `403`。

## 2. 设计令牌

### 2.1 颜色

颜色唯一来源为 `DESIGN.md` 与 `frontend/src/app/globals.css`。本模块不得出现新的十六进制色值。

| Token | 值 | CSS 变量 / Tailwind | 使用位置 |
|---|---|---|---|
| `background` | `#FCFAF7` | `--background` / `bg-background` | 页面底色、登录左栏 |
| `foreground` | `#423D38` | `--foreground` / `text-foreground` | 主文字、表头外正文 |
| `surface` | `#F3F4F6` | `--surface` / `bg-surface` | 次级面板、禁用底 |
| `surface-soft` | `#EDEBE9` | `--surface-soft` / `bg-surface-soft` | 分隔、轨道 |
| `card` | `#FFFFFF` | `--card` / `bg-card` | 卡片、登录卡、抽屉 |
| `muted-foreground` | `#797067` | `--muted-foreground` / `text-muted-foreground` | 说明、次要列、placeholder 上级 |
| `outline` | `#E3E0DD` | `--border` / `border-border` | 卡片边框、分割线 |
| `outline-strong` | `#D1D5DC` | `--input` / `border-input` | 输入框、次级按钮边框 |
| `primary` | `#CC0000` | `--primary` / `bg-primary text-primary` | 主按钮、选中导航、勾选、关键数字 |
| `primary-strong` | `#8F0000` | `--primary-strong` | 主按钮 hover、渐变终点 |
| `primary-deep` | `#7A0000` | `--primary-deep` | 主按钮 active/链接 hover |
| `primary-text` | `#990000` | `--primary-text` / `text-primary-text` | 表头、eyebrow、小号红字 |
| `primary-soft` | `#FFF1F1` | `--primary-soft` / `bg-primary-soft` | 角色选中底、浅红提示 |
| `primary-soft-strong` | `#FDE8E8` | `--primary-soft-strong` | 角色标签、图标底 |
| `primary-border` | `#F5B5B5` | `--primary-border` | 重点边框、敏感标签 |
| `primary-warm` | `#F2B8B8` | `--primary-warm` | 头像底色 |
| `primary-focus` | `#A30000` | `--primary-focus` | 键盘焦点环（浅色） |
| `success` | `#00C758` | `--status-production-fg` 同源 | 启用状态点、成功结果 |
| `warning` | `#EDB200` | `--status-mock-fg` 同源 | 待激活状态点 |
| `danger` | `#FB2C36` | `--destructive` | 失败、危险操作 |

**透明度规范**：shell 底色 `rgba(0,0,0,0.70)`；shell 分隔线 `rgba(255,255,255,0.10)`；shell 次级文字 `rgba(255,255,255,0.70)`；shell 弱文字 `rgba(255,255,255,0.45)`；shell 输入底 `rgba(255,255,255,0.10)`；focus ring `rgba(204,0,0,0.12)`；遮罩 `rgba(20,16,12,0.45)`。

#### 2.1.1 画板实测辅助色（已回写 DESIGN.md）

下列值来自 5 个画板的实际 CSS，不属于新设计发明；已同步回写 `DESIGN.md` 的 Component surfaces / Weak metadata / Failure feedback 条目，开发必须按此实现，避免后续页面重复定义。

| 名称 | 值 | 用途 |
|---|---|---|
| `text-faint` | `#9B948C` | 辅助说明、单位、未登录时间、弱提示 |
| `surface-raised` | `#FAF9F7` | 表头浅底/角色矩阵表头/行 hover |
| `surface-input` | `#FCFAF7` | 数据范围继承卡 |
| `surface-group` | `#FBFAF8` | 权限矩阵分组行 |
| `divider-soft` | `#F1EFEC` | Roles/Audit 表格行分隔线 |
| `divider-users` | `#EDEBE9` | Users 表格行分隔线（页面级例外） |
| `surface-hover` | `#F3F1EE` | 次按钮 active |
| `avatar-blue` | `#E8EFFD` | 跟单人/普通成员头像底 |
| `danger-soft` | `#FFE2E2` | 失败结果胶囊底 |
| `danger-deep` | `#A3001B` | 失败结果胶囊文字 |
| `danger-row` | `#FFFBFA` | 审计失败行背景 |
| `border-hover` | `#B8B2AA` | 输入/次按钮 hover 边框、禁用文字 |
| `focus-inverse` | `#FFB3B3` | 深色 shell 内焦点环 |

> 实现映射：以上辅助色必须在 `frontend/src/app/globals.css` 中注册为语义变量（`--text-faint`、`--surface-raised`、`--surface-input`、`--surface-group`、`--divider-soft`、`--divider-users`、`--surface-hover`、`--avatar-blue`、`--danger-soft`、`--danger-deep`、`--danger-row`、`--border-hover`、`--focus-inverse`），组件禁止直接写十六进制。

#### 2.1.2 暗色模式 token（来自 `globals.css` `.dark`）

| 变量 | 值 |
|---|---|
| `--background` | `#413830` |
| `--foreground` | `#FAFAF9` |
| `--surface` / `--surface-soft` / `--card` | `#4A423A` |
| `--muted-foreground` | `#B9B3AC` |
| `--primary-text` | `#FFB3B3` |
| `--primary-soft` | `rgba(204,0,0,.18)` |
| `--primary-soft-strong` | `rgba(204,0,0,.28)` |
| `--primary-border` | `rgba(204,0,0,.44)` |
| `--primary-focus` | `#FF6B6B` |
| `--border` | `rgba(250,250,249,.12)` |
| `--input` | `rgba(250,250,249,.16)` |

- 暗色模式仅替换工作区，侧栏/顶栏仍为黑色 70% 玻璃；状态色沿用 `DESIGN.md` 的 success/warning/danger。
- 暗色不是画板基线：不得改变布局、字号、间距与信息层级。

### 2.2 模块内字号（Type Ramp）

全局字阶见 `DESIGN.md`。本模块为了 1:1 还原画板，允许以下“模块内字阶”；它们是对画板真实值的登记，不是新发明：

| 语义 | 字号 | 字重 | 行高 | 字距 | 用途 |
|---|---:|---:|---:|---:|---|
| `eyebrow` | 9.5px | 700 | 1.2 | 0.18em | 页面顶部英文标签 |
| `page-title` | 28px | 700 | 1.3 | -0.02em | 用户管理/角色/日志 H1 |
| `login-title` | 42px | 700 | 1.2 | -0.025em | 登录左侧主标题 |
| `section-title` | 18px | 700 | 1.4 | — | 抽屉标题、卡片标题 |
| `card-title` | 13px | 700 | 1.4 | — | 卡片内小标题 |
| `body` | 12.5px | 400 | 1.6 | — | 页面说明、正文 |
| `body-compact` | 12px | 400 | 1.4 | — | 表格正文、控件值 |
| `label` | 11px | 600 | 1.4 | — | 表单标签 |
| `table-head` | 11px | 600 | 1.2 | 0.03em | 表头（颜色 `primary-text`） |
| `caption` | 10.5px | 400 | 1.4 | — | 辅助说明、统计单位 |
| `micro` | 9.5px | 600 | 1.2 | 0.14em | 侧栏分组标题、shell 小标签 |

> 登记偏差：画板 H1 为 28px、Users 表头 42px（Audit/Roles 为 38px），`DESIGN.md` 的 `headline-lg` 为 24px、`table-header` 为 48px。本模块按画板执行；建议在视觉评审时把 `page-title` 与 `table-header-compact` 回写 `DESIGN.md`，避免后续页面各自为政。

### 2.3 间距、圆角、阴影

| 类别 | 值 | 用途 |
|---|---|---|
| 间距 | 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 64px | 全部布局只允许取这些值；页面级特殊值 18、22、26、28px 已在页面章节登记 |
| 控件圆角 | 6px | 输入、按钮、下拉、分页 |
| 卡片圆角 | 10px（统计卡）/ 12px（表格卡、面板） | 画板实测 |
| 抽屉圆角 | 0（右侧贴边） | 全高抽屉 |
| 标签圆角 | 9999px | 状态、角色、成员数 |
| 阴影 subtle | `0 1px 3px rgba(0,0,0,.10), 0 1px 2px rgba(0,0,0,.06)` | 卡片 |
| 阴影 raised | `0 4px 12px rgba(0,0,0,.12)` | 浮层 |
| 阴影 dialog | `0 20px 25px rgba(0,0,0,.10), 0 8px 10px rgba(0,0,0,.04)` | 登录卡、弹窗 |
| 抽屉阴影 | `-24px 0 64px rgba(0,0,0,.18)` | UserForm |
| 焦点环 | `0 0 0 3px rgba(204,0,0,.12)` | 输入 focus；键盘 focus 另用 `2px solid #A30000` |

### 2.4 动效

- 标准过渡：`150ms cubic-bezier(0.4, 0, 0.2, 1)`，用于 hover、focus、背景、边框。
- 抽屉：`240ms` 位移进入，`180ms` 退出；遮罩淡入 `150ms`。
- 弹窗：`200ms` fade+scale（0.98→1）。
- 加载：骨架屏 shimmer 1.4s 循环；`prefers-reduced-motion: reduce` 时全部改为无动画。
- 禁止弹跳、缩放超过 1.02、旋转超过 1 圈的装饰动效。

### 2.5 断点

| 断点 | 行为 |
|---|---|
| `≥1200px` | 基准桌面布局；侧栏 256px 常驻；表格完整显示 |
| `960–1199px` | 侧栏仍 256px；内容区收窄；表格 `overflow-x:auto`；工具栏允许换行 |
| `≤960px` | App Shell 改为纵向：侧栏 `width:100%`、`min-height:0`、padding `12px 16px`；隐藏 `.app-nav-groups` 与 `.app-account`；主区 padding `20px`；统计卡两列；`.page-head` 纵向；`.toolbar` 换行；抽屉 `width:100%`；角色布局单列 |
| `≤900px` | 仅登录页：隐藏左侧视觉区，右侧红面板满宽全高 |
| `<640px` | 非画板基线；按 §10.8 的窄屏规则实现，不得出现页面级横向滚动（表格自身滚动除外） |

## 3. App Shell 全局规范

### 3.1 结构

```
<div class="app-shell">
  <aside class="app-sidebar">…品牌 / 导航 / 账号…</aside>
  <div class="app-column">
    <header class="app-header">…面包屑 / 全局搜索 / 通知 / 头像…</header>
    <main class="app-main">…页面内容…</main>
  </div>
</div>
```

| 区域 | 尺寸/样式 |
|---|---|
| `.app-shell` | `display:flex; min-height:100vh; background:#FCFAF7; color:#423D38;` |
| `.app-sidebar` | `width:256px; flex-shrink:0; padding:18px 14px 16px; background:rgba(0,0,0,.70); backdrop-filter:blur(12px); border-right:1px solid rgba(255,255,255,.10);` |
| `.app-column` | `flex:1; min-width:0; display:flex; flex-direction:column;` |
| `.app-header` | `height:64px; flex-shrink:0; padding:0 28px; background:rgba(0,0,0,.70); backdrop-filter:blur(12px); border-bottom:1px solid rgba(255,255,255,.10);` |
| `.app-main` | `flex:1; width:100%; max-width:1400px; margin:0 auto; padding:26px 32px 40px;` |

### 3.2 侧栏品牌

- 容器：`display:flex; align-items:center; gap:10px; padding:4px 8px 18px;`
- Logo：34×34px，`border-radius:8px; object-fit:cover;`，`src="/brand/logo-quanjianzhengke.png"`，`alt="间客权证"`。
- 主标题：`间客权证`，12.5px/700，白色，单行。
- 副标题：`EVREGHEN · OPS`，8px/600，字距 0.16em，颜色 `rgba(255,255,255,.42)`。

### 3.3 导航

| 分组 | 菜单项 | 路由 |
|---|---|---|
| 总览 | 工作台 | `/` |
| 业务 | 报单预约 | `/appointments` |
| 业务 | 派单大厅 | `/dispatch` |
| 业务 | 按揭订单 | `/orders` |
| 业务 | 案件进度 | `/cases` |
| 基础数据 | 合作银行 | `/banks` |
| 基础数据 | 商户门店 | `/merchants` |
| 财务与绩效 | 财务订单 | `/finance/orders` |
| 财务与绩效 | 回款导入 | `/finance/imports` |
| 财务与绩效 | 绩效佣金 | `/performance` |
| 系统管理 | 用户管理 | `/system/users` |
| 系统管理 | 角色权限 | `/system/roles` |
| 系统管理 | 操作日志 | `/system/audit` |

- 分组标题：9.5px/600，字距 .14em，颜色 `rgba(255,255,255,.36)`；上间距 16px。
- 菜单项：高度 34px，左右 padding 10px，`gap:10px`，圆角 8px，字号 12.5px，默认颜色 `rgba(255,255,255,.70)`。
- hover：背景 `rgba(255,255,255,.10)`，文字 `#FFFFFF`。
- active：背景 `#CC0000`，文字 `#FFFFFF`，字重 600；`aria-current="page"`。
- 图标：15×15 SVG，`stroke-width:1.8`，`aria-hidden="true"`；不单独设置焦点。
- 用户管理 badge：当前用户总数，`margin-left:auto; font-size:10px; padding:2px 7px; background:rgba(255,255,255,.22); border-radius:9999px;`；数字变化由接口返回。
- 角色权限 badge：角色总数（画板为 `4`），样式同用户管理 badge；仅在有 `system.role.view` 时显示。
- 未实现的业务路由：仍保留菜单与视觉，点击进入占位页（同一 App Shell + 页面标题 + “该模块尚未上线”）；不得 404 或死链。占位页不属于本规格验收范围，但不得影响本模块。

### 3.4 账号区

- 位于侧栏底部：`margin-top:auto; padding-top:14px; border-top:1px solid rgba(255,255,255,.10);`
- 头像 32×32，圆角 9999，背景 `#F2B8B8`，文字 `#423D38`，12px/700，显示姓名首字。
- 姓名 11.5px/600 白色；角色 + 数据范围 10px，颜色 `rgba(255,255,255,.48)`。
- 右侧 14×14 上下箭头，`aria-label="账号菜单"`；点击打开菜单：`个人信息`（占位）、`退出登录`。退出需确认，成功后清 Cookie 并跳转 `/login`。

### 3.5 顶栏

- 左侧面包屑：12px；当前层级白色 600；父级 `rgba(255,255,255,.48)`；分隔符 `rgba(255,255,255,.24)`；当前页旁 `ADMIN` 胶囊（仅管理员显示）：9px/600，边框 `rgba(255,255,255,.18)`，文字 `rgba(255,255,255,.55)`，padding 2px 8px。
- 右侧从左到右：全局搜索、通知、分隔线、头像。
- 全局搜索：280×34px，底 `rgba(255,255,255,.10)`，边框 `rgba(255,255,255,.14)`，圆角 6px，placeholder `搜索订单、客户、用户`，右侧快捷键提示 `⌘K`。本模块只要求可输入并打开统一搜索面板；搜索结果页不在本迭代实现，按 `T#` 标 Temporary。
- 通知按钮：34×34，底 `rgba(255,255,255,.08)`，边框 `rgba(255,255,255,.14)`，圆角 8px；未读红点 5×5 位于右上 8/8；`aria-label="通知"`。
- 分隔线：1×20px，`rgba(255,255,255,.14)`。
- 头像：30×30，背景 `#F2B8B8`，文字 `#423D38`，11px/700；点击打开账号菜单。

### 3.6 页面标题区（三个管理页共用）

- 外层：`display:flex; align-items:flex-start; justify-content:space-between; gap:24px;`
- eyebrow：`SYSTEM / …`，9.5px/700，字距 .18em，颜色 `#990000`，下边距 8px。
- H1：28px/700，行高 1.3，字距 -.02em，颜色 `#423D38`。
- 页面说明：12.5px/400，行高 1.6，颜色 `#797067`，上边距 7px。
- 右侧动作按钮组：`display:flex; gap:8px; padding-top:4px; flex-shrink:0;`
- 按钮高度 36px，字号 12px/600，圆角 6px；主按钮红底白字，次按钮白底 `#D1D5DC` 边框、`#423D38` 文字。

## 4. 共享组件规格

### 4.1 Button

| 变体 | 背景 | 文字 | 边框 | 高度 | 使用场景 |
|---|---|---|---:|---:|---|
| primary | `#CC0000` | `#FFFFFF` | 无 | 36 / 40 / 44 | 新建、保存、登录 |
| secondary | `#FFFFFF` | `#423D38` | `1px #D1D5DC` | 36 / 40 / 44 | 导出、取消、重置 |
| ghost | transparent | `rgba(255,255,255,.70)` | 无 | 34 | shell 图标按钮 |
| danger-text | transparent | `#CC0000` | 无 | 34 | 重置筛选、危险文字 |

- padding：主/次按钮 `0 14px`；图标+文字 gap 7px；图标 14px。
- 状态：hover 主按钮 `#8F0000`；active `#7A0000`；focus-visible `outline:2px solid #A30000; outline-offset:2px`；disabled `opacity:.45; cursor:not-allowed`；loading 左侧 14px spinner + 文案保持原宽度，按钮禁用。
- 不允许仅用颜色区分 disabled，必须同时降低透明度。
- 图标按钮：正方形 34×34，`aria-label` 必填，tooltip 可选。

### 4.2 Input / Search / Select / Textarea

| 控件 | 高度 | 边框 | 圆角 | 字号 | placeholder |
|---|---:|---|---:|---:|---|
| 普通输入 | 38px（表单）/ 34px（筛选） | `1px #D1D5DC` | 6px | 12px | `#9B948C` |
| 搜索框 | 34px | `1px #D1D5DC` | 6px | 12px | `#9B948C` |
| 下拉选择 | 34px | `1px #D1D5DC` | 6px | 12px | 默认项不是 placeholder，必须有值 |
| 备注 textarea | 72px（3 行） | `1px #D1D5DC` | 6px | 12px | `#9B948C` |

- 内边距：左右 10px（搜索/输入），下拉 `0 30px 0 11px`。
- focus：`border-color:#CC0000; box-shadow:0 0 0 3px rgba(204,0,0,.12);`。
- 错误：边框 `#FB2C36`；下方 11px 错误文案，颜色 `#FB2C36`，`aria-describedby` 指向错误 id。
- 禁用：底 `#F3F4F6`，文字 `#9B948C`，边框 `#E3E0DD`。
- select 使用原生 `<select>` 或 shadcn Select；必须支持键盘上下/回车；自定义箭头 13×13，右 10px、top 10px。
- 搜索框左侧 14×14 放大镜图标，颜色 `#797067`；输入区无边框、无 outline。

### 4.3 Checkbox / Radio / Switch

- Checkbox：14×14（权限矩阵）/ 16×16（表单）；`accent-color:#CC0000`；未授权时 disabled + opacity .30。
- Radio：画板 Radio 14×14（角色数据范围/左栏模型卡）；表单内独立 radio 16×16；选中 `#CC0000`，未选中 `#D1D5DC`；与 label 间距 8px；整行可点击。
- Switch（UserForm）：轨道 38×22，圆角 9999，关闭 `#D1D5DC`，开启 `#CC0000`；白色圆球 18×18，左 2px，开启位移 16px；`focus-visible` 2px `#CC0000` 外轮廓；必须有 `role="switch"` 与 `aria-checked`。

### 4.4 Badge / Status Pill

| 类型 | 背景 | 文字 | 边框 | 使用 |
|---|---|---|---|---|
| 角色-管理员 | `#FDE8E8` | `#990000` | 无 | 管理员 |
| 角色-跟单人 | `#DBEAFE` | `#1447E6` | 无 | 跟单人（运营） |
| 角色-财务 | `#F3E8FF` | `#8200DA` | 无 | 财务 |
| 角色-销售 | `#F3F4F6` | `#364153` | 无 | 销售/报单人 |
| 状态-启用 | `#DCFCE7` | `#016630` | 无 | 5px 绿点 `#00C758` |
| 状态-停用 | `#F3F4F6` | `#364153` | 无 | 5px 灰点 `#9B948C` |
| 状态-待激活 | `#FEF9C2` | `#874B00` | 无 | 5px 黄点 `#EDB200` |
| 结果-成功 | `#DCFCE7` | `#016630` | 无 | 成功 |
| 结果-失败 | `#FFE2E2` | `#A3001B` | 无 | 失败 |
| 敏感操作 | `#FFF1F1` | `#990000` | `1px #F5B5B5` | 修改权限、停用账号 |
| 成员数 | `#DBEAFE` | `#1447E6` | 无 | 8 名成员 |

- 胶囊 padding：`3px 8px`（状态/角色）、`2px 8px`（ADMIN）、`2px 7px`（用户数）。
- 字号 10px/600；点直径 5px，gap 5px。
- 状态必须同时有文字，不允许只用颜色点。

### 4.5 卡片与统计卡

- 统计卡：白底，`1px solid #E3E0DD`，圆角 10px，padding `14px 18px`，阴影 `0 1px 3px rgba(0,0,0,.04)`；标签 10.5px/600 字距 .06em 颜色 `#797067`；数值 24px/700，单位 10.5px `#9B948C`；数值与标签间距 6px。
- 表格卡：白底，`1px solid #E3E0DD`，圆角 12px，阴影 `0 1px 3px rgba(0,0,0,.05)`，`overflow:hidden`。
- 面板内边距：24px；区块垂直间距 24px；统计卡与下方表格卡间距 16px。

### 4.6 数据表格

- 容器：`width:100%; overflow-x:auto;` 内部 `table { width:100%; min-width:1100px; border-collapse:collapse; table-layout:fixed; }`（各页 min-width 见页面章节）。
- 表头：高度 42px；背景 `rgba(204,0,0,.05)`；文字 11px/600，字距 .03em，颜色 `#990000`；左对齐，最后一列右对齐；padding `0 12px`，首列 `0 12px 0 20px`。
- 表体行：最小高度 56px；padding `12px`；分隔线 Users 用 `1px solid #EDEBE9`，Roles/Audit 用 `1px solid #F1EFEC`；最后一行无底边。
- 行 hover：背景 `#FAF9F7`；不改变行高。审计失败行固定 `#FFFBFA`，不受 hover 覆盖。
- 单元格字体：12px/400；次要列 11.5px/400，`#797067`。
- 空态：表头保留，表体显示占位行，高 240px。
- 表格必须使用语义 `<table> <thead> <tbody> <th scope="col">`；行操作按钮使用 `<button>`。
- 横向滚动条只在需要时显示；滚动容器 `tabindex="0"` 并带 `aria-label`。

### 4.7 分页

- 位于表格卡底部：`padding:12px 20px; border-top:1px solid #EDEBE9; display:flex; justify-content:space-between;`
- 左侧文字 11px `#9B948C`（Users 基准）；数字不额外加粗。
- 按钮 28×28，圆角 6px，1px `#E3E0DD`，白底；当前页红底白字；disabled 文字 `#D1D5DC`，上一页 disabled 底 `#FCFAF7`。
- 上一页/下一页为 28×28 图标按钮，`aria-label`；首页时上一页 disabled，末页下一页 disabled。
- 默认每页 9 条；用户 36 条 = 4 页；日志 248 条 = 28 页（末页 5 条）。
- Audit 页为独立分页变体，见 §9.6（圆角 5、当前页浅红底 `#FFF1F1`/字 `#990000`、左侧 10.5px `#9B948C`）。

### 4.8 抽屉（Sheet）

- 右侧抽屉宽 560px、高 100%，`position:fixed; top:0; right:0; bottom:0; z-index:50; background:#FFFFFF; box-shadow:-24px 0 64px rgba(0,0,0,.18);`
- 结构：固定头 + 可滚体 + 固定脚；头部 padding `22px 24px 18px`，底部 border `1px #EDEBE9`；体 `overflow-y:auto; padding:20px 24px 24px`；脚 `padding:14px 24px`。
- 遮罩：`position:fixed; inset:0; background:rgba(20,16,12,.45); backdrop-filter:blur(2px); z-index:40;`
- 打开：焦点移入首个输入；关闭：Esc、遮罩点击、关闭按钮；关闭前有未保存内容时确认。
- `role="dialog" aria-modal="true" aria-labelledby="drawer-title"`；Tab 循环限制在抽屉内；`body` 滚动锁定。
- 移动端 ≤960px：`width:100%`。

### 4.9 弹窗 / Toast / 空态

- 弹窗：最大宽 480px，白底，圆角 12px，padding 24px，阴影 dialog，遮罩同上；标题 18px/700，正文 12.5px/1.6，按钮右对齐。
- Toast：统一样式见 §10.5（深色底 `#423D38`、白字、最大宽 360px、padding 12px 14px、圆角 8px）；成功图标 `#00C758`，失败图标 `#FB2C36`；成功 3 秒、失败 5 秒自动关闭，可手动关闭；`role="status"`。
- 空态：图标 40px 灰红，标题 13px/700，副文案 11.5px `#797067`，主按钮可选；表格内最小高度 240px，页面级最小高度 360px。
- 错误态：图标 + 标题“加载失败” + 原因（安全文案）+ 重试按钮；不得展示堆栈或后端异常原文。

## 5. 登录页 `/login`

### 5.1 页面结构

- 全屏 `display:flex; min-height:100vh; background:#FCFAF7;`。
- 左栏 `.login-visual` 与右栏 `.login-panel` 各 `flex:1 1 50%`。
- 左栏：`padding:48px 64px 32px; background-color:#FCFAF7; background-image:radial-gradient(rgba(66,61,56,.10) 1px, transparent 1px); background-size:24px 24px;`
- 右栏：`padding:48px; background:linear-gradient(145deg,#CC0000 0%,#8F0000 100%); display:flex; align-items:center; justify-content:center; overflow:hidden; position:relative;`
- 右栏装饰：三个同心圆环，无填充，边框 `rgba(255,255,255,.14/.10/.07)`，尺寸 520/720/920px，分别定位 `right:-180/bottom:-120`、`right:-280/bottom:-220`、`right:-380/bottom:-320`；`pointer-events:none`。
- 右栏左上角小标签：6×6 白点（opacity .8）+ `INTERNAL SYSTEM · 仅限授权人员`，10px/600，字距 .16em，颜色 `rgba(255,255,255,.82)`，距左 40 / 上 32。

### 5.2 左栏内容（从上到下）

1. 品牌行：logo 40×40（圆角 10）+ `间客权证`（15px/700，`#423D38`）+ `EVREGHEN COMMAND · OPS`（9px/600，字距 .16em，`#797067`）。
2. 主内容居中，最大宽 560px，`padding:32px 0 12px`：
   - eyebrow：`SECURE WORKSPACE / 内部作业平台`，10px/700，字距 .18em，`#990000`。
   - H1：`从一张报单开始，`换行`让每笔按揭都有迹可循。`，42px/700，行高 1.2，字距 -.025em，`#423D38`，上边距 14px。
   - 描述：`销售报单、跟单配单、支行签约、审批放款、财务回款与绩效结算，在同一条业务链路上协同。`，13px/1.8，`#797067`，最大宽 470px，上边距 18px。
   - 6 步链路：每步 flex gap 14px；左侧 26×26 圆点（白底、`1px #E3E0DD`、数字 9.5px/700 `#990000`）；右侧文字区 `padding-bottom:18px`；标题 13px/600，描述 11.5px/1.5 `#797067`，描述上边距 3px；步骤间连接线 `1px #E3E0DD`，位于圆点下方；最后一步圆点为红底白字且 `border:1px solid #CC0000`，右侧文字无额外 padding-bottom。
   - 步骤文案（逐字）：
     | 序号 | 标题 | 描述 |
     |---:|---|---|
     | 1 | 报单预约 | 销售提交客户、房产、意向银行与预约签单时间 |
     | 2 | 派单配单 | 跟单人认领预约单，确定签单支行与信贷员 |
     | 3 | 签约立单 | 签署贷款合同，生成按揭订单编号与财务订单 |
     | 4 | 审批通过 | 登记实际审批金额，业务端确认或驳回 |
     | 5 | 银行放款 | 再次确认放款金额，应收确立、返佣触发 |
     | 6 | 回款结算 | 回款匹配、财务结算与绩效佣金锁定 |
3. 页脚：上方 1px `#E3E0DD`，padding-top 18px；左 `销售报单 · 运营跟单 · 财务结算 · 系统管理`，10.5px `#797067`；右 `© 2026`，10.5px `#9B948C`。

### 5.3 右栏登录卡

- 白色卡片：宽 400px，`border-radius:10px; padding:32px; box-shadow:0 20px 25px rgba(0,0,0,.10), 0 8px 10px rgba(0,0,0,.04);`
- 卡片顶部行：`display:flex; align-items:center; justify-content:space-between;`；左侧仅 logo 36×36（圆角 8），无品牌文字；右侧状态胶囊：白底，边框 `1px #E3E0DD`，padding `4px 10px`，圆角 9999，`系统正常` 10px/600 `#797067` + 5px 绿点 `#00C758`；仅在健康检查通过时显示，失败显示“服务异常”红点。
- H2：`登录工作台` 25px/700，行高 1.3，字距 -.02em，上边距 20px。
- 说明：`使用管理员分配的账号进入按揭作业台。` 12.5px/1.6 `#797067`，上边距 6px。
- 表单字段：
  - 登录账号：label `登录账号` 12px/600 `#423D38`；输入 44px 高，左侧用户图标 16px，placeholder `请输入账号或手机号`，`autocomplete="username"`，`inputmode="text"`；输入文字 13px；容器 padding `0 12px`、icon 与输入 gap 9px；错误文案“请输入登录账号”。支持登录账号或绑定手机号，不含“工号”字段。
  - 密码：label `密码` 12px/600；输入 44px 高，左侧锁图标 16px、右侧显示密码图标 16px，placeholder `请输入登录密码`，`type=password`，`autocomplete="current-password"`；错误文案“请输入密码”。
  - 记住此设备：复选框 14×14（accent `#CC0000`）+ 文案 12px `#423D38`；与“忘记密码？”同一行，左右分布；忘记密码是 `<button type="button">`，12px/600 `#990000`，点击打开弹窗“请联系系统管理员重置密码”，不发起网络请求。
- 登录按钮：44px 高，全宽，红底白字，14px/600，letter-spacing .02em，圆角 6px，右侧箭头 15px；默认文案 `登录`；loading 文案 `登录中…` + 15px spinner；disabled 时 opacity .6。
- 安全说明：卡片底部 `margin-top:24px; padding-top:16px; border-top:1px solid #EDEBE9;` 文案 `账号由管理员统一开通，所有操作将记录审计日志。首次登录请联系系统管理员。` 11px/1.6 `#797067`，左侧盾牌图标 14px，gap 8px。
- 右栏底部版本：`间客权证 v0.2.0 · Evreghen Command`，10.5px，字距 .04em，`rgba(255,255,255,.66)`，距底 24px。

### 5.4 交互与认证

1. 表单提交前 trim 账号；密码不 trim；账号为空/密码为空分别显示字段错误并聚焦第一个错误。
2. 提交 `POST /api/v1/auth/login`；请求中按钮 loading，输入禁用，避免重复提交。
3. 成功：写 HttpOnly Cookie（见 §11.1）；若 `must_change_password=true`，先在当前页打开 400px 强制改密弹窗（设计未出画板，工程补齐）：新密码 + 确认密码，提交 `POST /api/v1/auth/change-password`，成功后跳转 `returnTo` 或 `/`；弹窗不可 Esc/点遮罩关闭。否则直接跳转。
3a. 强制改密失败：新密码不符合规则或旧会话失效，保留弹窗并显示字段错误；不得把密码写入 URL/日志。
4. 失败：表单顶部 12px `#FB2C36` 文案“账号或密码错误”，不区分账号不存在/密码错误；密码字段清空并聚焦。
5. 连续失败 5 次：锁定 5 分钟（`T#AUTH-01` 可配置），显示“尝试次数过多，请 5 分钟后重试”；返回 `423/42301`。`429/42901` 仅用于 IP+账号维度的频率限制。
6. 记住此设备：勾选后 Cookie 有效期 30 天；未勾选为会话 Cookie。不得把 token 写 localStorage。
7. 会话过期：任一 API 返回 401，清空状态并跳转 `/login?returnTo=<当前路径>&reason=expired`，登录页显示“登录已过期，请重新登录”。
8. 健康状态：登录页加载只请求 `GET /api/v1/health`；不得请求 `GET /api/v1/auth/me`（未登录时必然 401，会触发全局会话过期拦截/登录页自跳转）。已登录用户访问 `/login` 由服务端会话判断后直接重定向，不依赖客户端 `/auth/me`。

### 5.5 响应式与状态

- ≤900px：隐藏 `.login-visual`；`.login-panel` 满宽、`min-height:100vh`、padding 32px 20px；登录卡宽度 `min(400px,100%)`。
- 登录页 loading：卡片保持尺寸，按钮 spinner；不做整页骨架，避免布局跳动。
- 登录页 error：字段级 + 顶部错误条；网络错误文案“网络异常，请稍后重试”。
- 登录页空态：无。
- 已登录访问：直接重定向，不闪登录卡。

## 6. 用户管理 `/system/users`

### 6.1 页面结构

```
页面标题区（eyebrow + H1 + 说明 + 导出/新建）
统计卡 × 4（gap 12）
表格卡（工具栏 + 表格 + 分页）
新建/编辑用户抽屉（按需打开）
```

- 主区：`max-width:1400px; padding:26px 32px 40px;`
- 页面标题区与统计卡间距 20px；统计卡与表格卡间距 16px。

### 6.2 页面标题区

- eyebrow：`SYSTEM / ACCESS CONTROL`
- H1：`用户管理`
- 说明：`管理账号、角色与数据范围。一人可多角色，权限按“功能权限 + 数据范围”计算。`
- 右侧动作：
  - `导出名单`：secondary，36px，下载图标 14px。
  - `新建用户`：primary，36px，加号 14px；无 `system.user.create` 权限时隐藏。

### 6.3 统计卡

| 顺序 | 标签 | 数值来源 | 单位 | 示例 |
|---:|---|---|---|---:|
| 1 | 用户总数 | `total_users` | 人 | 36 |
| 2 | 已启用 | `active_users` | 人 | 32 |
| 3 | 已停用 | `disabled_users` | 人 | 3 |
| 4 | 待激活 | `pending_users` | 人 | 1 |

- 四个数字必须满足 `active + disabled + pending = total`；由后端一次聚合返回，前端不得自行猜测。
- 卡宽 `(内容宽 - 3×12) / 4`；内容宽 1120px 时约 271px。

### 6.4 工具栏

容器：`padding:14px 18px; border-bottom:1px solid #EDEBE9; display:flex; align-items:center; gap:8px; flex-wrap:nowrap;`

| 控件 | 宽度 | 高度 | 说明 |
|---|---:|---:|---|
| 搜索 | 258px | 34px | `placeholder="搜索姓名 / 手机号 / 工号"`；左侧放大镜；输入 300ms 防抖 |
| 角色筛选 | 124px | 34px | 全部角色 / 管理员 / 跟单人 / 财务 / 销售/报单人 |
| 状态筛选 | 112px | 34px | 全部状态 / 启用 / 已停用 / 待激活 |
| 部门筛选 | 132px | 34px | 全部部门 / 运营中心 / 财务部 / 销售中心 / 总经办 |
| 重置 | auto | 34px | ghost/文字红；清除全部筛选与搜索 |
| 记录数 | auto | — | 右对齐 `margin-left:auto`；`共 {total} 条记录`，11px `#9B948C` |

- 演示态固定显示 `共 36 条记录`；生产显示 `共 {total} 条记录`，不得写死 36。
- 搜索、角色、状态、部门变化后从第 1 页重新请求；筛选状态同步到 URL query：`q`、`role`、`status`、`department`、`page`、`page_size`。
- 重置只清空筛选，不清空全局搜索。
- 空搜索框时按 `Enter` 不刷新页面；输入为空自动清空筛选。

### 6.5 表格列

`table { min-width:1100px; table-layout:fixed; }`

| 列 | 宽度 | 对齐 | 内容 |
|---|---:|---|---|
| 用户 | 210px | 左 | 32px 头像 + 姓名 12.5px/600 + 登录账号 10.5px mono `#9B948C` |
| 联系方式 | 128px | 左 | 脱敏手机号，11.5px mono `#797067` |
| 角色 | 178px | 左 | 角色胶囊，可多个横向排列，间距 4px |
| 数据范围 | 168px | 左 | 11.5px/500 `#423D38` |
| 归属部门 | 156px | 左 | 11.5px `#797067` |
| 状态 | 78px | 左 | 状态胶囊 |
| 最近登录 | 110px | 左 | 11px `#797067`；格式见 6.7 |
| 操作 | 72px | 右 | `编辑` 文字按钮 + `更多操作` 三点图标 |

- 角色到数据范围的映射：管理员=`全量数据`；跟单人=`全部订单`；财务=`财务数据 + 必要订单`；销售/报单人=`仅本人订单及维护门店`。多角色合并显示，如“全部订单 + 财务”。
- 停用行弱化：姓名由 12.5px/600 `#423D38` 改为 `#797067`；数据范围由 11.5px/500 `#423D38` 改为 11.5px/400 `#797067`；其余列保持。待激活行不弱化。
- 角色胶囊配色：
  - 管理员：底 `#FDE8E8`，字 `#990000`
  - 跟单人：底 `#DBEAFE`，字 `#1447E6`
  - 财务：底 `#F3E8FF`，字 `#8200DA`
  - 销售/报单人：底 `#F3F4F6`，字 `#364153`
- 头像：32×32，圆角 9999，12px/700。配色按首个角色：管理员 `#FDE8E8/#990000`；跟单人 `#E8EFFD/#1447E6`；财务 `#F3E8FF/#8200DA`；销售 `#EDEBE9/#423D38`；待激活用户 `#FEF9C2/#874B00`；停用用户 `#EDEBE9/#797067`。
- 姓名过长：最多 8 个汉字，超出省略号；账号最多 16 字符，超出省略号。
- 手机号脱敏：保留前 3 后 4，中间 4 个 `*`；后端只返回脱敏值，前端不再二次加工。

### 6.6 行操作

- `编辑`：文字按钮 11.5px/600，颜色 `#990000`；打开编辑抽屉；无 `system.user.update` 时隐藏。
- `更多操作`：三点图标 15px `#797067`，`aria-label="更多操作"`；点击弹出菜单，菜单宽 148px，白底，圆角 8px，阴影 raised，选项：
  - `重置密码`（需 `system.user.reset_password`）
  - `停用账号` / `启用账号`（需 `system.user.disable`；当前用户不能停用自己）
- 菜单项高度 32px，字号 12px；危险项文字 `#CC0000`；点击外部或 Esc 关闭。
- 停用确认弹窗：标题“停用账号”，正文“停用后该账号将无法登录，历史操作记录保留。确认停用 陈知行（chenzx）？”，按钮“取消”/“停用账号”。成功后行状态即时更新，Toast“已停用账号”。
- 重置密码：弹窗显示“将生成新的临时密码，请管理员线下告知 138****2046；用户首次登录需修改。”；确认后返回一次性临时密码（仅当次可见），不写入日志明文；`T#SMS-01` 未接入前不得显示“已发送”。

### 6.7 最近登录格式

| 时间 | 显示 |
|---|---|
| 今天 | `今日 HH:mm` |
| 昨天 | `昨日 HH:mm` |
| 今年内非今日/昨日 | `MM-DD HH:mm` |
| 跨年 | `YYYY-MM-DD` |
| 从未登录 | `未登录` |

- 时间基准为服务器 `Asia/Shanghai`，前端按该时区渲染，避免浏览器时区漂移。
- 表格中 9 行示例必须与画板一致；可作为 `?demo=1` 的静态演示数据，生产环境不得返回这些固定值。

### 6.8 分页与计数

- 每页 9 条；总 36 条 = 4 页。
- 底部左侧：`已显示 {visibleCount} / {total} 条记录`，`visibleCount` 为当前页实际行数。
- 分页文案按实际 `items.length / total` 动态渲染；演示态为 9 行，显示 `9 / 36`、4 页。画板已同步修正为 `9 / 36`。
- 分页按钮：上一页、1、2、3、4、下一页；当前页 1 红底白字。

### 6.9 数据请求与 URL 状态

- 首屏 Server Component 读取 `searchParams`，并行请求 `GET /users`、`GET /users/stats`、`GET /departments`、`GET /roles?scope=assignable`；不得串行。用户页只使用可分配角色接口（权限 `system.user.view`），不依赖 `system.role.view`。
- 之后筛选/翻页通过客户端路由更新 query，服务端重新取数；切换时保留旧表格并显示顶部 2px 红色进度条，避免整页闪烁。
- 刷新页面必须还原筛选、页码；浏览器后退恢复上一组条件。
- 导出：`GET /users/export?<当前筛选>`，返回 CSV 文件流；按钮 loading；导出动作写审计日志（`system.user.export`）。

### 6.10 页面状态

| 状态 | 呈现 |
|---|---|
| loading | 标题/统计/表头保留；统计数字显示 24px 骨架；表格 9 行骨架，每行 56px；分页禁用 |
| empty（无任何用户） | 表格区 240px 空态：图标 + `暂无用户` + `新建用户` 主按钮（有权限时） |
| empty（筛选无结果） | `没有符合条件的用户` + `清除筛选` 文字按钮 |
| error | 表格卡内 240px 错误态：`加载失败，请稍后重试` + `重试`；统计卡显示 `—` |
| 无权限 | 路由级 403 页面；不渲染用户表格 |
| 部分接口失败 | 统计失败不影响表格；表格失败时统计仍可显示；各区域独立错误 |

## 7. 新建/编辑用户抽屉 `/system/users?drawer=create|edit&id={id}`

### 7.1 打开方式与尺寸

- 新建：点击“新建用户”，URL 加 `drawer=create`；抽屉标题“新建用户”。
- 编辑：点击行内“编辑”，URL 加 `drawer=edit&id={id}`；标题“编辑用户”，其余结构一致。
- 宽 560px，全高，贴右；背景用户列表保留并加 `rgba(20,16,12,.45)` 遮罩 + `blur(2px)`。
- 头部：padding `22px 24px 18px`，底部边框 `1px #EDEBE9`；左侧 36×36 图标底 `#FDE8E8`（圆角 9）、图标 `#990000`；标题 18px/700、字距 -.015em；说明 11px/1.6 `#797067`；右上关闭 30×30（描边 `#E3E0DD`、圆角 6）。
- 体：`overflow-y:auto; padding:20px 24px 24px;`；脚：`padding:14px 24px; border-top:1px solid #EDEBE9; background:#FFFFFF;`。

### 7.2 表单结构

#### A. 基本信息

- 标题行：`基本信息` 12px/700 + 右侧注 `手机号用于登录与身份核验` 10px `#9B948C`；标题行与网格间距 12px。不提供自助找回密码，管理员重置入口见 §6.7。
- 网格：2 列，`gap:14px 12px`（行间距 14px、列间距 12px）。
- 字段顺序：
  1. 姓名 *：输入框 38px，placeholder `请输入真实姓名`，`maxlength=20`，`autocomplete="name"`，内边距 `0 11px`。
  2. 手机号 *：`type=tel`，placeholder `11 位手机号`，`inputmode=numeric`，`maxlength=11`。
  3. 登录账号 *：placeholder `建议使用姓名拼音`，`autocomplete="username"`；下方 9.5px `#9B948C` 提示 `创建后不可修改`。
  4. 初始密码 *：`type=password`，无 placeholder；右侧内嵌 32×32 显示密码图标按钮（图标 14px）；下方 9.5px/600 `#990000` 文字按钮 `生成随机密码`。
  5. 归属部门 *：**整行**（`grid-column:1/-1`），下拉选择，选项按顺序 `运营中心 / 财务部 / 销售中心 / 总经办`；默认不选中，placeholder `请选择归属部门`。
- 编辑模式：登录账号只读，初始密码区域替换为 `重置密码` 按钮；其余字段可编辑。
- 必填标签在文字后加红色 `*`（颜色 `#CC0000`，与文字间距 2px）；不写“必填”二字。

#### B. 角色与数据范围

- 标题 `角色与数据范围` 12px/700；右侧副说明 `可多选，权限取并集`（10px `#9B948C`）。
- 4 张角色卡 2×2，gap 10px，margin-top 10px；每张：
  - 高度自适应，内边距 11px；白底、1px `#E3E0DD`、圆角 8px；`text-align:left`，使用原生 `<button type="button" aria-pressed>`，不是 checkbox。
  - 顶部行：标题 11.5px/700 `#423D38`；右侧 14px 圆圈视觉（未选中 `1.5px #D1D5DC` 描边）。
  - 描述 9.5px/1.5 `#9B948C`；选中卡描述改 `#797067`。
  - 选中：边框 `#CC0000`、背景 `#FFF1F1`、右侧红色选中图标 15px；`aria-pressed="true"`。
  - 角色文案：
    - `管理员` / `全量功能与数据`
    - `跟单人（运营）` / `全部订单、配单与银行政策`
    - `财务` / `财务数据与结算`
    - `销售 / 报单人` / `本人订单与本人维护门店`
- 至少选择 1 个角色；未选时提交按钮 disabled，字段错误“请至少选择一个角色”。
- 角色卡下方“数据范围（自动继承）”卡片（margin-top 12px）：
  - 背景 `#FCFAF7`，1px `#E3E0DD`，圆角 8px，padding 12px；
  - 标题 `数据范围（自动继承）` 11px/600；右侧 badge 9.5px/600，底色 `#FDE8E8`、文字 `#990000`、padding `2px 8px`；
  - 说明 `由所选角色自动计算；多角色取并集。支行全称、政策与信贷员仅跟单、财务、管理员可见。` 10px/1.6 `#797067`，margin-top 6px。
  - 映射：管理员→`全量数据`；跟单人→`全部订单`；财务→`财务数据 + 必要订单`；销售→`本人订单及维护门店`；多角色用 ` + ` 连接，最多两行，超出省略。
- 支行全称、政策、信贷员、单量等敏感信息不在用户表单展示；由角色权限控制。

#### C. 账号状态

- 标题 `账号状态` 12px/700。
- 开关：默认开启；标签 `创建后立即启用` 11.5px/600；副文案 `首次登录需修改初始密码` 10px `#9B948C`。
- 编辑模式：若账号已停用，开关为关；切换需二次确认（停用影响登录，启用不发通知）。

#### D. 备注

- 标题 `备注` 12px/700。
- textarea 3 行 / 72px，padding `9px 11px`，line-height1.6，placeholder `可填写岗位、负责区域等说明，仅管理员可见`，maxlength 200；右下角字数 `0/200`（11px `#9B948C`）。

### E. 抽屉脚

- `display:flex; align-items:center; justify-content:space-between; gap:16px; padding:14px 24px; border-top:1px solid #EDEBE9; background:#FFFFFF;`
- 左侧提示：`创建成功后请管理员线下告知初始密码。` 9.5px/1.5 `#9B948C`，最大宽 260px。`T#SMS-01` 未接入，不显示“将发送/已发送”；见 D-12。
- 右侧按钮：`取消` 36px、padding `0 14px`、白底 `#D1D5DC` 边框；`创建用户` 36px、padding `0 16px`、红底白字；均 12px/600、圆角 6px、gap 8px。

### 7.3 字段校验

| 字段 | 规则 | 错误文案 |
|---|---|---|
| 姓名 | 必填；2–20 字符；中文、字母、空格、`·`；不得含数字 | `请输入 2–20 位姓名` |
| 手机号 | 必填；`^1[3-9]\d{9}$`；唯一 | `请输入有效的 11 位手机号` / `该手机号已被使用` |
| 登录账号 | 必填；`^[a-z][a-z0-9._-]{3,31}$`；唯一；创建后不可改 | `账号需以小写字母开头，4–32 位` / `该登录账号已存在` |
| 初始密码 | 必填（新建）；8–32 位；至少大写、小写、数字、符号中的 3 类 | `密码需 8–32 位，且包含大小写字母、数字或符号中的至少 3 类` |
| 归属部门 | 必填；必须是有效部门 id | `请选择归属部门` |
| 角色 | 至少 1 个 | `请至少选择一个角色` |
| 备注 | ≤200 字 | `备注不能超过 200 字` |

- 校验时机：失焦校验单字段；提交时全量校验并聚焦第一个错误；错误信息在字段下方 11px `#FB2C36`，并设置 `aria-invalid="true"`。
- 密码强度提示可显示四条规则勾选，但不得阻止粘贴；不得把密码写入日志/URL/localStorage。
- 手机号唯一性与登录账号唯一性由后端返回 409 做最终判定；前端只做即时提示。

### 7.4 提交行为

1. 点击 `创建用户`（新建）或 `保存修改`（编辑）：前端校验通过后，POST/PATCH。
2. 请求中按钮 loading + disabled，关闭按钮可点但会提示“正在提交，请稍候”。
3. 成功：关闭抽屉、清空表单、Toast `用户已创建` / `用户信息已更新`、刷新列表与统计；新建用户默认出现在第 1 页（按创建时间倒序）。
4. 失败：
   - 409 账号/手机号冲突：把错误绑定到对应字段，抽屉不关闭。
   - 422：显示后端 `message`，并保留已填内容。
   - 403：关闭抽屉，Toast `你没有权限执行该操作`。
   - 网络错误：底部错误条 `网络异常，请重试`，按钮恢复可点。
5. 关闭未保存：有任意字段变更时弹确认“放弃未保存的修改？”，确认后关闭并清理 URL。
6. 发送登录指引：`T#SMS-01` 外部短信服务未接入前，只在 UI 提示“创建成功，请管理员线下告知初始密码”，不得假装短信已发送。

### 7.5 编辑模式差异

- 标题 `编辑用户`；说明 `修改账号信息与角色分配`。
- 登录账号只读并显示锁图标；手机号可改；密码区改为 `重置密码` 按钮。
- 角色预选当前用户角色；数据范围 badge 自动计算。
- 保存文案 `保存修改`；成功后保持当前页，刷新该行。
- 不允许编辑自己的角色/状态（防止管理员自锁）；字段禁用并提示“不能修改自己的角色或状态”。

### 7.6 抽屉状态与响应式

- loading（编辑数据加载）：抽屉骨架 3 个区块，按钮禁用。
- error：抽屉内错误态 + 重试；表单不渲染。
- 网络断开：底部错误提示，保留表单。
- ≤960px：抽屉 `width:100%`；内容单列；角色卡 1 列；底部按钮全宽排列（主按钮在右）。
- 键盘：打开后焦点到姓名；Tab 顺序按 DOM；Esc 关闭（有改动先确认）；焦点返回触发按钮。

### 7.7 演示数据（仅 `?demo=1`）

| 字段 | 值 |
|---|---|
| 姓名 | 韩沐阳 |
| 手机号 | 138 0000 0000（占位假号，展示为 `13800000000`） |
| 登录账号 | hanmuyang |
| 初始密码 | `Jk@202612`（只用于静态演示，不得作为默认密码） |
| 归属部门 | 运营中心 |
| 角色 | 跟单人（运营） |
| 启用 | 是 |

- 演示模式必须在页面右上角显示黄色 `MOCK` 徽标，且路由参数不参与生产构建逻辑；生产环境访问 `?demo=1` 不生效。

## 8. 角色与权限 `/system/roles`

### 8.1 页面结构

```
页面标题区（eyebrow + H1 + 说明 + 变更记录/新建角色）
role-layout: grid 296px + minmax(0,1fr)，gap 16px，align-items:start
  左栏：角色列表卡 + 数据范围模型卡
  右栏：角色详情卡（角色头 + 页签 + 权限矩阵 + 底部保存条）
```

- 页面主区与用户管理一致：`max-width:1400px; padding:26px 32px 40px;`
- 页面标题区下边距 20px。

### 8.2 页面标题区

- eyebrow：`SYSTEM / ROLE MATRIX`
- H1：`角色与权限`
- 说明：`按角色配置功能权限与数据范围，成员通过角色继承；一人可多角色，权限取并集。`
- 右侧动作：
  - `变更记录`：secondary，36px，历史图标；点击打开变更日志抽屉（复用操作日志的只读样式，过滤 `模块=角色权限`）。
  - `新建角色`：primary，36px，加号；无 `system.role.create` 隐藏。

### 8.3 左栏：角色列表卡

- 卡片：白底，1px `#E3E0DD`，圆角 12px，阴影 subtle，`overflow:hidden`。
- 卡头：`padding:16px 16px 10px; display:flex; align-items:center; justify-content:space-between;`
  - 标题 `角色` 13px/700。
  - 副标题 `4 个角色 · 36 名成员` 10.5px `#9B948C`；数字由后端聚合，成员数为去重用户数。
  - 右上 `+` 图标按钮 28×28，1px `#E3E0DD`，圆角 6px，`aria-label="新建角色"`。
- 角色列表容器：`padding:0 8px 8px`（保证选中红框不贴卡片边缘）。
- 角色项：宽 100%，高度自适应（画板约 56px）；padding 12px 10px；圆角 8px；`display:flex; align-items:flex-start; gap:10px;`；默认透明、边框透明。
  - 图标块 30×30，圆角 8px；管理员 `#FDE8E8/#990000`，跟单人 `#CC0000/#FFFFFF`（选中态），财务 `#F3E8FF/#8200DA`，销售 `#EDEBE9/#423D38`。
  - 标题 12.5px/600；副标题 10.5px/1.5 `#9B948C`；右侧人数 10px `#9B948C`。
  - 选中：边框 `#CC0000`、背景 `#FFF1F1`、标题 700、右侧红 check 13px；`aria-pressed="true"`。
  - hover 未选中：背景 `#FAF9F7`。
- 四个角色文案必须逐字：
  - `管理员` / `内置` / `全量功能、全量数据与系统配置` / `3 人`
  - `跟单人（运营）` / `全部订单、配单、案件进度与银行政策` / `8 人`
  - `财务` / `财务订单、应收应付与绩效锁定` / `5 人`
  - `销售 / 报单人` / `本人订单、本人维护门店与业务确认` / `24 人`
- 新建角色按钮：外层容器 `padding:10px 16px 16px`；按钮虚线框 1px `#D1D5DC`，圆角 8px，36px 高，背景 `#FCFAF7`，文字 11.5px/600 `#797067`，图标 13px。

### 8.4 左栏：数据范围模型卡

- 卡片：白底，1px `#E3E0DD`，圆角 12px，padding 16px；与角色列表卡间距 16px。
- 卡头：26×26 图标块（底 `#F3F4F6`，圆角 7px）+ 标题 `数据范围模型` 13px/700。
- 说明：`功能权限与数据范围取交集；一人多角色时按并集计算。` 10.5px/1.6 `#9B948C`，上边距 8px、下边距 12px。
- 四个 radio 行，垂直 gap 10px：
  - `全部数据` / `全部订单、银行与财务数据`
  - `本部门及下属` / `按组织架构限定可见范围`
  - `本人及本人维护门店` / `销售 / 报单人默认范围`
  - `仅本人` / `个人数据与个人备忘`
- radio 14×14，`accent-color:#CC0000`；标题 11.5px/600，说明 10px `#9B948C`；整行可点击。
- 这 4 项是设计稿的模型说明，不是完整枚举；完整 6 个数据范围见 §8.7 与 §11.2 DataScope 表，避免角色详情无法表达“全部订单/财务数据 + 必要订单”。
- 底部提示：上方 1px `#EDEBE9`，padding-top 12px，图标 13px + `支行全称、政策、信贷员与单量仅跟单、财务、管理员可见。` 10px/1.6 `#797067`。
- 数据范围选择是角色属性；保存前只改本地状态，点击“保存变更”提交；切换角色时若未保存弹确认。

### 8.5 右栏：角色详情

- 卡片：白底，1px `#E3E0DD`，圆角 12px，阴影 subtle，`overflow:hidden`。
- 头部 `padding:18px 20px 0`：
  - 标题行：角色名 19px/700（跟单人（运营）），`可编辑` 胶囊（边框 `#E3E0DD`，9.5px `#797067`），`8 名成员` 胶囊（底 `#E8EFFD`，字 `#1447E6`，9.5px/600）。
  - 描述：11.5px/1.6 `#797067`，最大宽 560px。跟单人描述：`负责全部预约单的配单、签单支行与信贷员确定、案件进度更新，并维护银行基础数据与政策。`
  - 最近更新：10px `#9B948C`，`最近更新 2026-11-28 14:20 · 操作人 陈知行`。
  - 右上更多按钮 30×30。
- 页签行：`display:flex; gap:24px; margin-top:16px; border-bottom:1px solid #EDEBE9;`；页签 12px：
  - `功能权限` 选中：`border-bottom:2px solid #CC0000; font-weight:700; color:#423D38; padding-bottom:10px;`
  - `数据范围` 未选中：`color:#797067; font-weight:500;`
  - `成员 8` 未选中，数字 10px `#9B948C`。
- 页签内容切换不刷新页面；URL 可加 `?tab=permissions|scope|members`。

### 8.6 权限矩阵

- 表格 `min-width:768px`；列宽：功能模块 368px，查看/新增/编辑/删除/导出各 80px。
- 表头：38px 高，背景 `#FAF9F7`，文字 10.5px/600 `#797067`；功能模块左对齐，操作列居中。
- 分组行：背景 `#FBFAF8`，高度 32px；标题 10px/700，字距 .08em，颜色 `#797067`；占 6 列，padding `0 20px`；每组标题后显示组内功能数 `3 项` / `2 项`（9.5px `#9B948C`，margin-left 8px）。
- 功能行：高度 40px，分隔线 `1px #F1EFEC`；第一列 12px `#423D38`；`只读`/`无权限` 小标签 9.5px `#9B948C`。
- 权限项共 10 行×5 列=50 项：
  | 分组 | 功能 | 查看 | 新增 | 编辑 | 删除 | 导出 |
  |---|---|---:|---:|---:|---:|---:|
  | 订单管理 | 预约单与报单 | ✓ | ✓ | ✓ | — | ✓ |
  | 订单管理 | 派单配单 | ✓ | ✓ | ✓ | — | ✓ |
  | 订单管理 | 按揭订单与案件进度 | ✓ | — | ✓ | — | ✓ |
  | 银行与政策 | 合作银行与支行 | ✓ | ✓ | ✓ | — | — |
  | 银行与政策 | 信贷员 | ✓ | ✓ | ✓ | — | — |
  | 银行与政策 | 银行合作政策 | ✓ | ✓ | ✓ | — | ✓ |
  | 商户与经纪人 | 商户门店 | ✓ | — | — | — | — |
  | 商户与经纪人 | 门店经纪人 | ✓ | — | — | — | — |
  | 财务与绩效 | 财务订单（只读） | ✓ | — | — | — | — |
  | 财务与绩效 | 绩效佣金（无权限） | — | — | — | — | — |
- 计数：勾选合计 24/50；进度条 96×4px，底 `#EDEBE9`，填充 `#CC0000`，宽度 48%。底部文字 `已授予 24 / 50 项功能权限`，数字 700。
- 勾选规则：
  - 勾选任意“新增/编辑/删除/导出”时自动勾选“查看”；取消“查看”时同时取消该行全部操作。
  - 仅未授权单元格 disabled，`opacity:.30`，不允许点击，并显示 tooltip（`该角色无此项权限`）；已授予的 `finance.order.view` 必须保持可查看、可点击。
  - 修改后立即更新计数、进度条和“未保存变更”状态；不自动保存。
- 底部条：`padding:12px 20px; border-top:1px solid #EDEBE9; background:#FFFFFF; display:flex; justify-content:space-between;`
  - 左：计数 + 进度条。
  - 右：`恢复默认` secondary 34px；`保存变更` primary 34px，仅在 dirty 时启用。
- 保存：`PUT /api/v1/roles/{id}/permissions`，请求体 `{granted_keys: string[], data_scope: DataScope}`；`granted_keys` 是全部已勾选权限键（0–50 项，未列出即 false），后端不接受重复/未知 key（422）。成功后 Toast `权限已保存`，刷新审计日志；失败保留选择并显示错误。
- 切换角色：若有未保存变更，弹窗“有未保存的权限变更，切换后将丢失。”，按钮“取消”/“放弃并切换”。

### 8.7 数据范围页签

- 左栏的 4 个 radio 是设计稿的模型说明；角色数据范围页签必须覆盖 §11.2 的完整 6 个枚举，作为 6 个独立 radio/选项展示：
  1. `全部数据`（`all`）
  2. `全部订单`（`all_orders`）
  3. `财务数据 + 必要订单`（`finance`）
  4. `本部门及下属`（`department`）
  5. `本人及本人维护门店`（`self_store`）
  6. `仅本人`（`self`）
- 当前角色若为“跟单人（运营）”，选中 `全部订单`；财务选中 `财务数据 + 必要订单`；管理员选中 `全部数据`；销售选中 `本人及本人维护门店`。
- 术语固定：枚举 `all` 在**角色数据范围控件**中显示 `全部数据`，在**用户列表摘要列**沿用画板文案 `全量数据`，二者语义相同但不得在同一组件内混用；`self_store` 在控件中显示 `本人及本人维护门店`，在用户列表摘要显示 `仅本人订单及维护门店`。
- 每项说明与 §11.2 DataScope 表一致；切换选项立即标记 dirty，不自动保存。
- 下方说明卡：`数据范围与功能权限取交集；用户多角色时取并集。`
- 保存按钮与权限页共用底部条；保存文案 `保存数据范围`。
- 保存 `data_scope` 后，用户列表的“数据范围”列与 Topbar 当前用户信息需刷新。

### 8.8 成员页签

- 表格列：姓名、手机号、归属部门、状态、最近登录；每页 9 条。
- 数据来自 `GET /roles/{id}/members`；空态 `该角色暂无成员`；提供 `添加成员`（可选，若未设计则隐藏）。
- 成员移除入口放在行末 `更多操作`，需二次确认；移除角色不影响用户其他角色。
- 成员数量 badge 必须与接口返回 `member_count` 一致；页面标题“36 名成员”为全系统去重用户数，不随角色切换变化。

### 8.9 新建/编辑角色

- 新建角色弹窗（设计稿未展示，按统一弹窗规范补齐）：宽 480px；字段：
  - 角色名称 *（2–20 字）
  - 角色标识 code *（小写字母/数字/下划线，3–32 位，创建后不可改）
  - 描述（≤100 字）
  - 复制权限自（可选，默认“不复制”）
- 内置角色（管理员/跟单人/财务/销售）不可删除、不可修改 code；可修改名称、描述、权限与数据范围需谨慎，需二次确认。
- 保存后刷新角色列表并选中新角色；无权限时隐藏全部入口。

### 8.10 页面状态

- loading：左栏 4 个角色骨架、右栏矩阵 10 行骨架。
- empty：无角色（不应发生，系统至少 4 个内置角色）→ 错误态“角色数据缺失，请联系管理员”。
- error：左栏/右栏独立错误；矩阵加载失败显示重试。
- 无权限：403。
- 保存中：底部按钮 loading，矩阵 checkbox disabled，防止重复提交。
- 网络失败：顶部 Toast `保存失败，请重试`，保留当前选择。

## 9. 操作日志 `/system/audit`

### 9.1 页面结构

```
页面标题区（eyebrow + H1 + 说明 + 导出日志 + 保留 180 天 pill）
统计卡 × 3（margin-top 18，gap 12）
日志表格卡（margin-top 14；顶部筛选行 + 表格 + 分页）
日志只读提示（margin-top 12）
日志详情抽屉（点击“查看”打开）
```

- 主区同用户管理；页面标题区下边距 20px；统计卡与标题区间距 18px；统计卡与表格卡间距 14px；筛选行与表格同属一张白卡，不设独立筛选卡、且筛选行与表格之间无 12px 卡间距。

### 9.2 页面标题区

- eyebrow：`SYSTEM / AUDIT TRAIL`
- H1：`操作日志`
- 说明：`账号、权限与关键业务操作全程留痕；日志只读，保留 180 天。`
- 右侧：`导出日志` secondary 36px + 下载图标；无 `system.audit.export` 隐藏。
- 右上信息 pill：`保留 180 天`，36px 高，padding `0 11px`，1px `#E3E0DD`，圆角 6px，背景 `#FCFAF7`，文字 10.5px/400 `#797067`，左侧 13px 时钟图标；位于导出按钮右侧，gap 8px（不采用红色 pill）。

### 9.3 统计卡

| 标签 | 值 | 说明 |
|---|---|---:|
| 今日操作 | 48 | 绿色 `+12%`（与昨日对比；无对比数据时显示 `—`） |
| 敏感操作 | 6 | 副文案 `近 7 天 32 次`，`#990000` |
| 失败操作 | 2 | 副文案 `需关注`，`#A3001B` |

- 数值来源 `GET /audit-logs/stats?range=today`；敏感/失败使用后端聚合，不由前端从当前页计算。
- 卡样式：白底、1px `#E3E0DD`、圆角 10px、padding `14px 16px`，无阴影；标签 10.5px/400 `#797067`；数值 24px/700、等宽数字、上边距 5px。
- 右上副文案：今日操作 `+12%` 为 9.5px/600 `#016630` + 底 `#DCFCE7`、padding `2px 6px`、圆角 pill；敏感操作 `近 7 天 32 次` 9.5px `#990000`；失败操作 `需关注` 9.5px `#A3001B`。

### 9.4 筛选区

- 容器：白底，1px `#E3E0DD`，圆角 12px，padding `12px 16px`；单行 `display:flex; flex-wrap:wrap; gap:8px; align-items:center`（画板同一行容纳全部控件，窄屏换行）。
- 控件：
  - 时间范围：select `min-width:110px`，高34px，padding `0 9px`；`近 7 天`（默认）/`今天`/`近 30 天`/`自定义范围`。
  - 操作人：input `width:132px`，高34px，padding `0 10px`，placeholder `操作人`；支持姓名/账号模糊搜索。
  - 模块：select `min-width:116px`，padding `0 9px`；`全部模块/用户管理/角色权限/按揭订单/财务订单/报单预约/基础数据/系统管理`（画板只列前 5 项，但日志行出现后 3 类，按完整枚举实现，见 D-11）。
  - 动作：select `min-width:116px`，padding `0 9px`；`全部动作/创建/修改/更新/停用/启用/导入/提交/导出/登录`（画板只列 6 项，但日志行出现“更新进度/导入回款/提交报单/修改政策”，按完整动作表实现，见 D-11）。
  - 对象或订单号：input `flex:1; min-width:150px; max-width:240px`，高34px，padding `0 10px`，placeholder `对象 / 订单号`。
  - `查询` primary 34px，padding `0 14px`，11.5px/600；`重置` secondary 34px，padding `0 11px`，11.5px/600。
- 筛选变化不自动查询，点击“查询”提交；重置清空并立即请求默认近 7 天。
- 自定义范围：点击后显示两个日期选择器（开始/结束），格式 `YYYY-MM-DD`，最大范围 180 天；结束日期不得早于开始日期。
- 筛选状态同步 URL：`from`、`to`、`operator`、`module`、`action`、`object`、`page`、`page_size`。

### 9.5 日志表格

- `min-width:1020px; table-layout:fixed;`
- 列宽：时间 128、操作人 128、模块 112、动作 116、对象 auto、IP 120、结果 82、详情 66。
- 表头：38px，背景 `#FAF9F7`，文字 10.5px/600 `#797067`；首列 padding `0 16px`、其余 `0 12px`；最后一列右对齐 padding `0 16px`。
- 行高：`height:50px; padding:0 12px`；首/末列 padding `0 16px`；行分隔 `1px #F1EFEC`。
- 时间：`MM-DD HH:mm`（非跨年）；跨年 `YYYY-MM-DD HH:mm`；11px `#797067`，等宽数字，`white-space:nowrap`。
- 操作人：24px 头像 + 姓名 11.5px/600；头像底色按用户角色。
- 模块：11px `#797067`。
- 动作：11.5px/600 `#423D38`；敏感动作后加 8px 标签 `敏感`，边框 `#F5B5B5`，字 `#990000`，padding `0 3px`，圆角 3px，margin-left 5px。
- 对象：11px `#423D38`，单行省略；例如 `JK202612006 · 银行放款`。
- IP：10.5px mono `#9B948C`，`font-variant-numeric:tabular-nums`。
- 结果：9.5px/600 胶囊，成功 `#DCFCE7/#016630` + 4px 绿点，失败 `#FFE2E2/#A3001B`；失败行整行背景 `#FFFBFA`。
- 详情：文字按钮 `查看` 10.5px/600 `#990000`，点击打开详情抽屉。
- 日志只读：不提供编辑/删除；导出本身写审计。底部固定提示（逐字）：`日志不可编辑或删除；导出日志的操作本身也会被记录。涉及客户手机号、身份证等字段按角色脱敏展示。` 样式 10px/1.6 `#9B948C`，与表格卡间距 `margin-top:12px`。
- 空态/错误态下仍显示表头与底部只读提示。

### 9.6 分页

- 每页 9 条；总数 248 条 → 28 页（末页 5 条）。
- 左侧 `显示 1–9 条，共 248 条记录`，10.5px `#9B948C`；当前页范围动态计算 `start–end`。
- 分页按钮：28×28，圆角 5px，1px `#E3E0DD`；普通页白底、文字 10.5px `#797067`；当前页浅红底 `#FFF1F1`、字 `#990000`、边框 `#CC0000`、700，不是红底白字；省略号不可点；disabled 上一页底 `#FCFAF7`、字 `#D1D5DC`。
- 页面切换保留筛选条件。

### 9.7 日志详情抽屉（设计稿未展示，补齐规范）

- 右侧 480px，全高，白底，阴影同 UserForm；标题 `日志详情`。
- 头部：操作时间 14px/700；`只读` 灰胶囊。
- 字段分组：
  - 基本信息：日志 ID（mono）、操作时间、操作人（姓名 + 账号）、模块、动作、对象、IP、结果。
  - 变更内容：字段级 diff 表（字段 / 变更前 / 变更后），敏感字段显示 `***`。
  - 请求信息：request_id（mono，可复制）、user_agent（截断）。
  - 失败原因：仅失败日志显示，红色文本。
- 底部 `关闭` secondary；不提供任何编辑按钮。
- 抽屉打开时焦点到标题，Esc 关闭，焦点返回“查看”。

### 9.8 导出

- 点击 `导出日志`：先按当前筛选请求 `POST /api/v1/audit-logs/export`，后端异步生成 CSV；
- 前端按钮 loading；随后每 2 秒轮询 `GET /api/v1/audit-logs/export/{task_id}`（最多 60 秒）；`completed` 且有 `download_url` 时自动下载；`failed` 显示错误；超时显示 Toast `导出任务仍在处理中，请稍后在通知中心查看`（`T#NOTIFY-01` 未实现时显示“导出处理中，请稍后重试”，不假称已发送）。
- 导出文件包含当前筛选全部记录，不受分页限制；CSV 使用 UTF-8 BOM，字段含日志 ID、时间、操作人、模块、动作、对象、IP、结果、详情摘要。
- 导出行为本身写审计：模块 `系统管理`，动作 `导出日志`，对象 `操作日志（筛选条件摘要）`。

### 9.9 页面状态

- loading：统计卡数字骨架；表格 9 行骨架；导出按钮 disabled。
- empty：`暂无操作日志` + `调整时间范围或筛选条件`；若为默认近 7 天无数据，显示“近 7 天暂无操作日志”。
- error：统计/表格独立错误；重试。
- 无权限：403。
- 实时性：页面不自动轮询；画板未提供刷新按钮，查询操作即刷新数据，筛选条件保留。

## 10. 全局交互与可访问性规则

### 10.1 交互状态

所有可交互控件必须实现以下状态；不得只做默认态。

| 控件 | default | hover | active | focus-visible | disabled |
|---|---|---|---|---|---|
| 主按钮 primary | `#CC0000` 白字 | `#8F0000` | `#7A0000` | `#A30000` 外环 `0 0 0 3px rgba(204,0,0,.20)` | `#E3E0DD` 底 / `#9B948C` 字；cursor not-allowed |
| 次按钮 secondary | 白底 `#D1D5DC` 边框 `#423D38` 字 | `#FAF9F7`，边框 `#B8B2AA` | `#F3F1EE` | `#A30000` 外环 | `#F3F4F6` 底 / `#B8B2AA` 字 |
| 文字按钮 | `#990000` | `#CC0000` | `#7A0000` | 2px 外环 | `#B8B2AA` |
| 输入框 | 白底 `#D1D5DC` 边框 | 边框 `#B8B2AA` | — | `#CC0000` 边框 + `0 0 0 3px rgba(204,0,0,.12)` | `#F3F4F6` 底 / `#9B948C` 字 |
| 表格行 | 白底 | `#FAF9F7` | — | 2px inset `#CC0000` 左侧 | — |
| 侧栏菜单项 | `rgba(255,255,255,.70)` | `rgba(255,255,255,.10)` | `#CC0000` 实色 | 2px `#FFB3B3` 外环 | `.35` 透明 |

- 键盘焦点环统一：`outline:2px solid #A30000; outline-offset:2px;`（深色 shell 内用白/浅红 `#FFB3B3`）。
- 鼠标点击不显示 focus ring；仅 `:focus-visible` 显示。
- 按钮尺寸分三档：`lg` 36px（页面级主/次按钮、表单提交）；`sm` 34px（角色页“恢复默认/保存变更”、列表卡内操作）；`xs` 28px（仅分页箭头/页码，视觉例外）；图标按钮 30–34px。触屏目标 ≥44px 时用透明 padding 扩展，不改变视觉尺寸。

### 10.2 键盘操作

| 场景 | 按键 | 行为 |
|---|---|---|
| 全局 | `Tab` / `Shift+Tab` | 按 DOM 顺序移动焦点；不跳出打开的 modal/drawer |
| 全局 | `Esc` | 关闭最上层 popover → drawer → modal；有未保存变更时先确认 |
| 搜索 | `Enter` | 立即触发查询（跳过 300ms 防抖） |
| 更多操作菜单 | `↑`/`↓` | 在菜单项间移动；`Enter` 执行；`Esc` 关闭并回到触发按钮 |
| 抽屉/弹窗 | `Tab` | 焦点锁定在容器内；首焦点为标题或第一个输入框 |
| 分页 | `←`/`→` | 焦点在分页组时切换上一页/下一页 |
| 权限矩阵 | `Space` | 切换焦点所在 checkbox |
| 权限矩阵 | `Shift+Space` | 等同于点击行首“查看”以全选/全不选该行（可选增强，需在规格实现清单中标明） |

- 打开 modal/drawer 时记录触发元素，关闭后焦点返回；若触发元素已不可见，焦点回到页面 H1。
- 禁止使用 `tabindex > 0`；避免自动聚焦造成屏幕阅读器重复播报，除登录页账号输入框和抽屉首个字段。

### 10.3 表单通用行为

- 输入框 `font-size:12px`，禁止低于 16px 的移动端输入字号导致的自动放大（移动端使用 `font-size:16px` 覆盖）。
- 粘贴：允许粘贴手机号、账号、密码；不得阻止，不得记录剪贴板内容。
- 自动填充：登录页 `autocomplete="username"` / `"current-password"`；用户表单 `name` / `tel` / `username` / `new-password`。
- 清除按钮：搜索/文本输入有值时显示 14px × 图标，点击清空并聚焦。
- 日期选择：使用统一日期组件；键盘可输入 `YYYY-MM-DD`；不依赖仅鼠标的日历。
- 数字/手机号：`inputmode=numeric`，但保留可编辑文本以允许粘贴带空格号码；提交前去掉空格。
- 下拉：使用可搜索 select（角色/部门超过 8 项时）；键盘 `↑/↓/Enter/Esc` 完整支持。

### 10.4 未保存变更保护

- 抽屉/弹窗内任意字段与初始值不同 → dirty。
- 关闭 dirty 表单：modal 确认“放弃未保存的修改？”；按钮“继续编辑”/“放弃修改”。
- 浏览器刷新/关闭标签：使用 `beforeunload` 提示；仅在 dirty 时注册，离开后移除。
- 保存成功后 dirty 重置；失败保留 dirty。
- 角色矩阵切换角色、切换页签也视为 dirty 保护范围。

### 10.5 Toast / 通知

- 位置：视口右上，距顶 24px、右 24px；宽 `min(360px, calc(100vw - 48px))`；深色底 `#423D38` 白字，圆角 8px；成功左侧 3px `#00C758`，失败 `#FB2C36`。
- 自动消失：成功 3s，失败 5s；可手动关闭；同屏最多 3 条，后来的堆叠在上。
- 错误 Toast 必须含可读文案，禁止只显示 `Error`/状态码。
- 表格保存、账号停用、导出、权限保存均使用 Toast；破坏性操作（停用、删除成员）必须二次确认，不能用 Toast 代替确认。

### 10.6 时间、数字与文案

- 时区：`Asia/Shanghai`；后端 ISO 8601 UTC，前端统一格式化。
- 日期：`YYYY-MM-DD`；时间：`HH:mm`；日期时间：`YYYY-MM-DD HH:mm`。
- 数字：千分位用 `,`；百分比保留整数；金额保留 2 位（本模块仅日志/计数，无金额编辑）。
- 中文标点：正文使用全角逗号/句号；数字与中文之间不强制加空格；英文缩写前后按 DESIGN.md。
- 所有演示数据必须为假数据；生产接口不得返回设计稿中的姓名/手机号/IP 常量。

### 10.7 可访问性验收

- 每个页面有唯一 `<h1>`；标题层级不跳级（h1→h2→h3）。
- 表单每个输入有 `<label for>`；必填 `aria-required="true"`；错误用 `aria-describedby` 关联。
- 图标按钮有 `aria-label`；纯装饰图标 `aria-hidden="true"`。
- 颜色对比：正文 `#423D38` 于 `#FCFAF7` ≥ 7:1；次要文字 `#797067` ≥ 4.5:1；`#9B948C` 仅用于非关键辅助文字且 ≥ 3:1；红色按钮白字对比符合 AA。
- 状态不能只靠颜色：成功/失败同时有文字/图标；选中态同时有边框+背景+check。
- 表格使用 `<table><thead><th scope="col">`；排序按钮（如启用）用 `aria-sort`。
- 焦点可见：任何页面 Tab 一圈均可到达所有操作；drawer 打开时背景页面 `aria-hidden="true"`（或 `inert`）。
- 屏幕阅读器：页面切换后播报标题；异步加载区域 `aria-busy`；错误摘要 `role="alert"`。

### 10.8 响应式断点

| 断点 | 布局 |
|---|---|
| ≥1200px | 设计稿原样；侧栏 256px；表格完整列 |
| 961–1199px | 侧栏仍 256px；主区收窄；统计卡 4 列；表格可横向滚动；工具栏允许换行 |
| ≤960px | App Shell 纵向：侧栏 100%、padding 12px 16px；隐藏导航分组与账号区；主区 padding 20px；统计卡 2 列；page-head 纵向；工具栏换行；角色布局单列；表格横向滚动；抽屉 100% |
| ≤900px | 仅登录页隐藏左侧视觉区，右侧红面板满宽全高 |
| <640px | 非画板工程补齐：筛选控件全宽；分页简化（上一页/页码/下一页）；主操作按钮全宽；不新增第二套视觉 token |
- 设计稿只提供桌面 1440 画板；移动端规则为本规格新增，必须实现但不得改变桌面 1:1 布局。
- 打印：仅操作日志详情支持打印；隐藏侧栏/按钮，保留标题、时间、详情。

### 10.9 动效

- 页面初始淡入：200ms opacity 0→1；不移动布局。
- 抽屉：240ms `transform: translateX(100%)→0`，`cubic-bezier(.4,0,.2,1)`；关闭 180ms。
- Modal：200ms opacity + scale .98→1（与 §2.4 一致）。
- Toast：200ms slide+fade。
- 表格 loading：2px 顶部进度条，1.2s 循环；不使用整页 spinner。
- `prefers-reduced-motion: reduce` 时全部动画降为 0ms，直接显示终态。

## 11. API 与数据模型契约

### 11.1 通用约定

- 前缀：`/api/v1`；所有请求/响应 `Content-Type: application/json`（导出除外）。
- 认证：PC 使用 HttpOnly + Secure + SameSite=Lax 会话 Cookie（`jk_session`）；小程序使用 `Authorization: Bearer <token>`；后端中间件同时接受两种方式。
- 时间：ISO 8601 UTC，例 `2026-12-03T06:42:00Z`；前端显示为 Asia/Shanghai。
- 分页：`page` 从 1 开始，`page_size` 默认 9、最大 100；返回 `items`、`total`、`page`、`page_size`。
- 成功响应：直接返回 Pydantic 模型/字典；列表统一 `{items,total,page,page_size}`。
- 错误响应：`{"code": <非0整数>, "message": "<中文可读>"}`；HTTP 状态码语义标准（400/401/403/404/409/422/423/429/500）。
- 幂等：POST 创建接口接收可选 `Idempotency-Key`；重复提交返回同一条记录，不重复写审计。
- 字段命名：API 用 `snake_case`；前端生成类型后保持 snake_case，不手写转换层。
- PII：手机号 API 一律返回脱敏值 `phone_masked`；详情页无“查看完整手机号”入口（有权限的后台能力另行设计，不在本期）。

### 11.2 数据模型

#### User

| 字段 | 类型 | 必填 | 说明 |
|---|---|---:|---|
| id | integer | 是 | 主键 |
| name | string(20) | 是 | 姓名；列表显示 |
| account | string(32) | 是 | 登录账号，唯一，不可改 |
| phone_masked | string(11) | 是 | 如 `138****2046`；只读 |
| department_id | integer | 是 | 归属部门 |
| department | Department | 是 | 只读嵌套 |
| roles | RoleSummary[] | 是 | 可多角色 |
| effective_scopes | DataScope[] | 是 | 由角色计算的集合；UI 用 ` + ` 拼接为展示文案，见 11.4 |
| status | enum | 是 | `active`/`disabled`/`pending` |
| last_login_at | datetime\|null | 否 | 从未登录为 null |
| remark | string(200)\|null | 否 | 仅管理员可见 |
| created_at | datetime | 是 | — |
| updated_at | datetime | 是 | — |

#### Department

| 字段 | 类型 | 说明 |
|---|---|---|
| id | integer | 主键 |
| name | string(50) | 唯一；运营中心/财务部/销售中心/总经办 |
| parent_id | integer\|null | 组织树父级；支持“本部门及下属” |
| sort_order | integer | 显示顺序 |
| enabled | boolean | 停用部门不可选 |

#### Role

| 字段 | 类型 | 说明 |
|---|---|---|
| id | integer | 主键 |
| code | string(32) | 唯一，如 `admin`/`operations`/`finance`/`sales` |
| name | string(20) | 显示名 |
| description | string(100)\|null | 描述 |
| is_builtin | boolean | 内置角色不可删/不可改 code |
| data_scope | enum | `all`/`all_orders`/`finance`/`department`/`self_store`/`self` |
| member_count | integer | 角色分配数（可重叠） |
| permissions | PermissionGrant[] | 仅详情返回 |
| updated_at | datetime | — |
| updated_by | UserSummary\|null | — |

#### DataScope

| 值 | 显示名 | 语义 |
|---|---|---|
| `all` | 全部数据 | 全部订单、银行与财务数据 |
| `all_orders` | 全部订单 | 全部订单、配单、案件进度与银行政策 |
| `finance` | 财务数据 + 必要订单 | 财务订单、应收应付、结算与绩效锁定；可读必要订单 |
| `department` | 本部门及下属 | 按组织架构限定可见范围 |
| `self_store` | 本人及本人维护门店 | 销售/报单人默认范围 |
| `self` | 仅本人 | 个人数据与个人备忘 |

- 左栏数据范围模型卡只展示 4 个说明性选项，不构成完整枚举；角色数据范围页签必须提供上述 6 个选项，否则无法表达“全部订单”“财务数据 + 必要订单”两类内置角色。
- `effective_scopes` 按角色集合去重；展示顺序 `all`→`all_orders`→`finance`→`department`→`self_store`→`self`。

#### PermissionGrant

| 字段 | 类型 | 说明 |
|---|---|---|
| key | string | 如 `order.appointment.view`；共 50 个 |
| granted | boolean | 是否授予 |

`PermissionUpdate`（请求体，仅写接口使用）：

| 字段 | 类型 | 说明 |
|---|---|---|
| granted_keys | string[] | 已勾选权限键集合，0–50 项；未列出视为 false；重复/未知 key 422 |
| data_scope | DataScope | 角色的数据范围，必须为六枚举之一 |

#### AuditLog

| 字段 | 类型 | 说明 |
|---|---|---|
| id | integer | 主键 |
| occurred_at | datetime | 操作时间 |
| actor | UserSummary\|null | 系统操作时 null；name 快照保留 |
| module | string | `用户管理`/`角色权限`/`按揭订单`/`财务订单`/`系统管理`/`报单预约`/`基础数据` |
| action | string | 动作文本，如 `创建用户`、`修改权限` |
| action_code | string | 机器码，如 `user.create` |
| sensitive | boolean | 是否敏感操作 |
| object_type | string\|null | 对象类型 |
| object_id | string\|null | 对象 ID |
| object_name | string\|null | 对象展示名 |
| ip | string | IPv4/IPv6；仅管理员可见 |
| result | enum | `success`/`failure` |
| detail_summary | string\|null | 详情摘要 |
| request_id | string | 追踪 ID |
| before_json | object\|null | 变更前快照（脱敏） |
| after_json | object\|null | 变更后快照（脱敏） |

**action_code → 文案映射（筛选下拉与行展示共用同一字典）：**

| action_code | 文案 | 默认敏感 |
|---|---|---|
| `user.create` | 创建用户 | false |
| `user.update` | 编辑用户 | false |
| `user.disable` | 停用账号 | true |
| `user.enable` | 启用账号 | true |
| `user.reset_password` | 重置密码 | true |
| `role.permission.update` | 修改权限 | true |
| `role.create` | 创建角色 | false |
| `order.progress.update` | 更新进度 | false |
| `finance.payment.import` | 导入回款 | false |
| `finance.statement.export` | 导出对账单 | false |
| `appointment.submit` | 提交报单 | false |
| `bank.policy.update` | 修改政策 | false |
| `auth.login` | 登录 | false |
| `auth.login_failed` | 登录失败 | false |
| `audit.export` | 导出日志 | false |

- 筛选下拉的“全部动作”之外，选项按上表 `文案` 去重展示；`module` 筛选同样以 AuditLog.module 全枚举为准，不得只写画板当前可见值。
- 日志表追加写，不提供 UPDATE/DELETE API；保留 180 天由定时清理任务执行，清理任务本身写系统审计（系统内部日志表）。
- 密码、完整手机号、身份证等不得进入 `before_json`/`after_json`，只记录 `***`。

### 11.3 端点

#### 认证

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| POST | `/auth/login` | 登录；body `{account,password,remember}`；`account` 为登录账号或绑定手机号；成功设置 cookie；返回 `{user, expires_at, must_change_password}` | 公开 |
| POST | `/auth/change-password` | 首次登录/主动改密；body `{current_password,new_password}`；成功后 `must_change_password=false` | 登录用户 |
| POST | `/auth/logout` | 注销并清 cookie | 登录用户 |
| GET | `/auth/me` | 当前用户 + 角色 + 权限集合 + 数据范围 | 登录用户 |
| GET | `/health` | 健康检查；返回 `{status:"ok"}` | 公开 |

#### 用户与部门

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| GET | `/users/stats` | 4 个统计数 | `system.user.view` |
| GET | `/users` | 列表；query `q,role,status,department,page,page_size` | `system.user.view` |
| POST | `/users` | 创建；body `UserCreate` | `system.user.create` |
| GET | `/users/{id}` | 详情（编辑用） | `system.user.view` |
| PATCH | `/users/{id}` | 更新；body `UserUpdate`；账号不可改 | `system.user.update` |
| POST | `/users/{id}/disable` | 停用 | `system.user.disable` |
| POST | `/users/{id}/enable` | 启用 | `system.user.disable` |
| POST | `/users/{id}/reset-password` | 重置密码并返回一次性临时密码 | `system.user.reset_password` |
| GET | `/users/export` | 导出当前筛选 CSV | `system.user.export` |
| GET | `/departments` | 部门树/列表 | 登录用户 |
| GET | `/roles?scope=assignable` | 可分配角色列表 | `system.user.view` |

#### 角色与权限

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| GET | `/permissions` | 50 项权限定义（分组、名称、`applicable_actions`），用于渲染矩阵；`applicable_actions` 缺失时前端按禁用处理 | `system.role.view` |
| GET | `/roles` | 角色列表 + member_count | `system.role.view` |
| POST | `/roles` | 新建角色 | `system.role.create` |
| GET | `/roles/{id}` | 角色详情 + 50 项权限 | `system.role.view` |
| PATCH | `/roles/{id}` | 仅改名称/描述（不含 data_scope） | `system.role.update` |
| PUT | `/roles/{id}/permissions` | 保存 `granted_keys` + `data_scope`（唯一权限/范围写入口） | `system.role.update` |
| DELETE | `/roles/{id}` | 删除非内置角色；有成员时 409 | `system.role.delete` |
| GET | `/roles/{id}/members` | 角色成员分页 | `system.role.view` |
| DELETE | `/roles/{id}/members/{user_id}` | 移除成员角色 | `system.role.update` |

#### 操作日志

| 方法 | 路径 | 说明 | 权限 |
|---|---|---|---|
| GET | `/audit-logs/stats` | 今日/敏感/失败统计 | `system.audit.view` |
| GET | `/audit-logs` | 列表；query `from,to,operator,module,action,object,page,page_size` | `system.audit.view` |
| GET | `/audit-logs/{id}` | 日志详情（含 diff） | `system.audit.view` |
| POST | `/audit-logs/export` | 异步导出；返回 `{task_id,status,download_url?}` | `system.audit.export` |
| GET | `/audit-logs/export/{task_id}` | 查询导出任务；返回 `{task_id,status,download_url?,error?}`，`status` ∈ `pending / processing / completed / failed` | `system.audit.export` |

### 11.4 权限与数据范围计算

- 权限键 = `模块.资源.动作`；矩阵中每个 checkbox 唯一对应一个权限键；共 50 个。
- 有效功能权限：用户所有角色的 `permissions.granted=true` 并集。
- 有效数据范围：按权限键分别计算——某权限键的可见范围 = 所有授予该键的角色 `data_scope` 的并集（例如同时有跟单人+财务，订单查看可为 `全部订单`，财务数据查看为 `财务数据 + 必要订单`）。`effective_scopes` 返回用户所有角色 scope 的去重集合，仅用于展示。
- 展示排序（不改变权限计算）：`all > all_orders > finance > department > self_store > self`；多个 scope 用 ` + ` 连接，如“全部订单 + 财务数据 + 必要订单”。
- 后端必须在查询层按权限键应用 scope 过滤，不得只返回一个全局 scope 再让前端过滤。
- 页面访问：路由级要求至少一个页面查看权限；无权限显示 403，不渲染空壳。
- 敏感字段（支行全称、政策、信贷员、单量、完整手机号、IP）由后端按角色裁剪，前端不做条件隐藏的“假安全”。
- 任何前端隐藏都必须同时有后端 403 校验；不得只依赖按钮隐藏。
- `system.user.*` 权限只能由管理员角色拥有；`system.role.*` 同理；`system.audit.*` 可授予财务负责人（待业务确认）。

### 11.5 主要请求/响应示例

`POST /api/v1/users`

```json
{
  "name": "韩沐阳",
  "phone": "13800000000",
  "account": "hanmuyang",
  "initial_password": "Jk@202612",
  "department_id": 1,
  "role_ids": [2],
  "enabled": true,
  "remark": "运营中心 · 按揭跟单"
}
```

成功 `201`：

```json
{
  "id": 37,
  "name": "韩沐阳",
  "account": "hanmuyang",
  "phone_masked": "138****0000",
  "department": {"id": 1, "name": "运营中心"},
  "roles": [{"id": 2, "name": "跟单人（运营）", "code": "operations"}],
  "effective_scopes": ["all_orders"],
  "status": "active",
  "last_login_at": null,
  "created_at": "2026-12-03T06:42:00Z",
  "updated_at": "2026-12-03T06:42:00Z"
}
```

错误 `409`：

```json
{"code": 40901, "message": "该登录账号已存在"}
```

`PUT /api/v1/roles/2/permissions`

```json
{
  "data_scope": "all_orders",
  "granted_keys": [
    "order.appointment.view",
    "order.appointment.create",
    "order.appointment.update",
    "order.appointment.delete",
    "order.dispatch.view",
    "order.dispatch.create",
    "order.dispatch.update",
    "order.dispatch.delete",
    "order.case.view",
    "order.case.update",
    "order.case.export",
    "bank.branch.view",
    "bank.branch.create",
    "bank.branch.update",
    "bank.loan_officer.view",
    "bank.loan_officer.create",
    "bank.loan_officer.update",
    "bank.policy.view",
    "bank.policy.create",
    "bank.policy.update",
    "bank.policy.delete",
    "merchant.store.view",
    "merchant.agent.view",
    "finance.order.view"
  ]
}
```

- 示例数组为跟单人默认的 24 项；`granted_keys` 允许 0–50 项（未列出即 false），后端按 50 项权限字典校验，重复/未知 key 返回 422。响应中的 `permissions` 仍返回完整 50 项 `{key, granted}` 供矩阵渲染。
- 保存后写审计：模块“角色权限”、动作“修改权限”、敏感 true；`before_json/after_json` 只记录权限 key 差异。

### 11.6 错误码

| HTTP | code | 场景 |
|---:|---:|---|
| 400 | 40001 | 请求格式错误 |
| 401 | 40101 | 未登录/会话过期 |
| 401 | 40102 | 账号或密码错误（不区分账号是否存在） |
| 403 | 40301 | 无功能权限 |
| 403 | 40302 | 数据范围不足 |
| 404 | 40401 | 用户/角色/日志不存在 |
| 409 | 40901 | 登录账号重复 |
| 409 | 40902 | 手机号重复 |
| 409 | 40903 | 角色仍被成员使用，不能删除 |
| 422 | 42201 | 字段校验失败；`message` 为第一条错误 |
| 423 | 42301 | 账号停用/锁定 |
| 429 | 42901 | 登录/重置请求过于频繁 |
| 500 | 50000 | 未预期服务器错误；不得泄露堆栈 |

- 登录失败统一返回 `40102`，防止账号枚举；账号停用返回 `42301`（仅在密码正确后）。
- 前端按 `code` 做字段级错误映射；未知 code 展示 `message` 并上报日志。
- 审计写失败不得阻断主业务（异步/事务外补偿），但必须记录到应用日志并告警。

## 12. 前端落地映射（Next.js）

### 12.1 路由与文件

| 路由 | 文件 | 渲染模式 |
|---|---|---|
| `/login` | `frontend/src/app/(auth)/login/page.tsx` | Server Component + 登录表单 Client Component |
| `/system/users` | `frontend/src/app/(workspace)/system/users/page.tsx` | Server Component 取首屏；筛选/抽屉客户端 |
| `/system/roles` | `frontend/src/app/(workspace)/system/roles/page.tsx` | Server Component 取角色；矩阵客户端 |
| `/system/audit` | `frontend/src/app/(workspace)/system/audit/page.tsx` | Server Component 取日志；筛选/详情客户端 |
| `/` | `frontend/src/app/page.tsx` | 保留现有工程骨架页作为工作台占位；已登录可见，未登录重定向 `/login` |

- `(workspace)/layout.tsx`：校验会话、加载当前用户与权限、渲染 `AppShell`；无会话重定向 `/login?returnTo=<path>`。
- `(auth)/login/layout.tsx`：已登录访问 `/login` 时直接重定向，不闪登录卡。
- 不在本次范围新增 `/system` 首页；面包屑固定链接到对应列表页。

### 12.2 组件拆分

`frontend/src/components/custom/`（禁止改 `components/ui/`）：

| 组件 | 职责 | 关键 props / 说明 |
|---|---|---|
| `brand-mark.tsx` | 官方 logo 图 | `size=40`、`alt=权间证客`、圆角 8–10；使用 `next/image` |
| `app-shell.tsx` | 深色侧栏 + 顶栏 + 主区 | `currentUser`、`permissions`；Client 部分仅导航高亮与菜单 |
| `page-header.tsx` | eyebrow/H1/说明/右侧动作 | `eyebrow`、`title`、`description`、`actions` |
| `stat-card.tsx` | 统计卡 | `label`、`value`、`hint`、`tone`（default/danger/success） |
| `status-badge.tsx` | 状态胶囊 | `status`：active/disabled/pending/success/failed |
| `role-badge.tsx` | 角色胶囊 | `role.code` 决定配色；最多显示 3 个，超出 `+N` |
| `user-avatar.tsx` | 姓名首字头像 | `name`、`roleCode`、`status`、`size=32/24` |
| `filter-bar.tsx` | 筛选容器 | 桌面单行/两行；移动端换行 |
| `data-pagination.tsx` | 分页 | `page`、`pageSize`、`total`；生成 1…N 省略 |
| `users/user-table.tsx` | 用户表格 | 行操作、更多菜单、权限判断 |
| `users/user-drawer.tsx` | 新建/编辑抽屉 | `mode=create\|edit`、`userId?`；React Hook Form + Zod |
| `users/user-stats.tsx` | 四统计卡 | `stats`；数字骨架 |
| `roles/role-list.tsx` | 角色列表 | 选中角色、新建入口 |
| `roles/permission-matrix.tsx` | 50 项矩阵 | `role`、`onDirtyChange`、`onSave` |
| `roles/role-members.tsx` | 成员页签 | 分页、移除成员确认 |
| `audit/audit-log-table.tsx` | 日志表 | 只读；查看详情 |
| `audit/audit-detail-drawer.tsx` | 日志详情 | `logId`；diff 只读 |
| `confirm-dialog.tsx` | 通用确认 | 标题、正文、确认/取消、danger |
| `empty-state.tsx` | 空/错/加载 | `variant`、`title`、`description`、`action` |

- 单文件超过 500 行必须继续拆分子组件；禁止一个页面文件包含全部实现。
- 表格使用 `components/ui/table`，按钮使用 `components/ui/button`，弹窗使用 `components/ui/dialog`/`sheet`；只通过 `className`/`cn()` 覆盖样式，不改 `ui/` 源码（FE-02）。

### 12.3 数据获取

- 浏览器统一请求同源 `/api/v1/*`；`next.config.ts` 配置 rewrites：
  - `/api/v1/:path*` → `${BACKEND_API_URL}/api/v1/:path*`
  - 生产同域由 Nginx 反代到后端，前端代码不出现 `localhost:8000`。
- Server Component：
  - `const cookieStore = await cookies();` 把 `jk_session` 转发给后端。
  - `Promise.all([getUsers(), getStats(), getDepartments(), getAssignableRoles()])` 并行（FE-01）；`getAssignableRoles()` 使用 `GET /roles?scope=assignable`，禁止顺序 await。
  - 动态页面 `export const dynamic = "force-dynamic"` 或使用 `fetch(..., {cache:"no-store"})`。
- Client Component 变更：
  - `fetch("/api/v1/users", {method:"POST", credentials:"include", headers:{"Content-Type":"application/json"}, body})`
  - 使用统一 `apiFetch` 包装：解析错误体、401 跳登录、403 Toast、422 返回字段错误。
- 表单：`react-hook-form` + `zodResolver`；Zod schema 字段与后端 Pydantic `UserCreate/UserUpdate` 对齐；提交前 `safeParse`。
- 类型：`frontend/src/types/api.ts` 由 OpenAPI 生成；组件只能引用生成类型，禁止手写 `User` 接口（FE-03）。新增后端 Pydantic 模型后先启动后端重新生成，再提交生成物。
- 缓存失效：创建/更新/停用/权限保存后 `router.refresh()`；列表筛选使用 URL 状态，不用全局 store。
- 无瀑布：页面首屏并列请求；只有依赖当前用户权限的请求才串行。

### 12.4 状态与 URL

| 页面 | URL 状态 | 本地状态 |
|---|---|---|
| 用户列表 | `q,role,status,department,page,page_size` | 抽屉开关、更多菜单 |
| 用户抽屉 | `drawer=create\|edit,id` | 表单值、dirty、提交中 |
| 角色页 | `roleId,tab` | 权限选择、dirty、保存中 |
| 审计 | `from,to,operator,module,action,object,page,page_size` | 详情抽屉 id、导出中 |
| 登录 | `returnTo` | 表单值、字段错误、提交中 |

- URL query 使用 `useSearchParams` + `router.replace`；不得整页刷新。
- `returnTo` 参数必须校验为站内相对路径，禁止开放重定向。
- `roleId` 必须是当前用户可见角色 ID；非法/已删除时回退第一个角色并用 `replace` 清除参数。`tab` 仅接受 `permissions|data_scope|members`，缺省 `permissions`。
- 角色新建/编辑弹窗如后续补齐，使用 `roleModal=create|edit&id&reason?`；`reason` 仅作为审计备注，不参与权限计算。本期画板未展示，不纳入像素验收。
- 关闭抽屉用 `router.back()`（保留列表 URL）或删除 drawer 参数；不要重置整个 query。

### 12.5 样式实现

- 所有颜色使用 `globals.css` 的 CSS 变量或 Tailwind 语义类：`bg-primary`、`text-primary-text`、`bg-primary-soft`、`border-primary-border` 等。
- 设计稿中的精确像素优先用 Tailwind 任意值（如 `h-[34px]`）但必须与本文一致；不得引入未在 `DESIGN.md`/本文出现的新颜色。
- 表格、卡片、按钮的圆角/边框/阴影按 §3；`box-shadow` 通过 `shadow-[...]` 或语义类。
- 不使用内联 `style`；动态进度条宽度用 CSS 变量 `style={{"--progress": "48%"}}` 是唯一例外（或按 shadcn Progress value）。
- 暗色模式：`dark` class 下使用 §2 的暗色 token；画板未提供暗色稿，以 DESIGN.md 为准；所有页面必须通过暗色对比检查。
- 字体：不引入新字体；使用系统字体栈。

### 12.6 静态资源

- Logo：`frontend/public/brand/logo-quanjianzhengke.png`（222×222，5358 bytes），`next/image` 指定宽高，避免布局抖动；不得在 CSS 里重复 base64。
- favicon：`frontend/src/app/icon.png`（Next 自动生成 `<link rel="icon">`），不再使用 `icon.svg`。
- 空态/错误图标使用 lucide-react 线性图标，stroke 1.5；红色仅用于危险/失败。
- 登录页背景点阵用 CSS `radial-gradient` 实现，不引入大图。

### 12.7 Demo 与生产开关

- `NEXT_PUBLIC_DEMO_MODE=true` 时允许 `/login?demo=1`、`/system/users?demo=1` 返回画板静态数据，并在页面右上显示黄色 `MOCK` 徽标。
- 生产构建必须 `NEXT_PUBLIC_DEMO_MODE` 未设置或 `false`；`?demo=1` 不生效。
- Demo 数据放在 `frontend/src/mocks/`，不得包含真实客户 PII；不得被打包进生产 API 响应。

## 13. 验收清单

### 13.1 视觉验收（1440 桌面）

| ID | 检查项 | 通过标准 |
|---|---|---|
| V-01 | 登录页左右比例 | 两栏各 50%，右栏渐变 `#CC0000→#8F0000`，登录卡 400px 居中 |
| V-02 | 登录页 6 步链路 | 顺序/文案/第 6 步红底与画板一致 |
| V-03 | App Shell | 侧栏 256、header 64、主区 1400/32 padding；导航分组与当前项红底一致 |
| V-04 | 用户统计卡 | 4 卡等宽 gap12，数值/标签一致 |
| V-05 | 用户表格 | 8 列宽 210/128/178/168/156/78/110/72；9 行示例与画板一致 |
| V-06 | 用户表头 | 42px、`rgba(204,0,0,.05)` 底、`#990000` 字 |
| V-07 | 角色页布局 | 左栏 296px，右栏自适应，gap16 |
| V-08 | 权限矩阵 | 10 行×5 列，24/50、48%，分组与禁用态一致 |
| V-09 | 新建用户抽屉 | 560px、遮罩、四段结构、部门整行、角色 2×2 |
| V-10 | 操作日志 | 3 统计卡、表格卡顶部单行筛选、8 列、9 行、248 条/28 页 |
| V-11 | 语义令牌 | 页面无旧橙色；主色仅 `#CC0000`；边框/圆角/阴影符合 §3 |
| V-12 | 响应式 | 960/640 断点按 §10.8 重排，无水平溢出（表格内部滚动除外） |
| V-13 | 暗色 | 所有页面切换 `dark` 后文字/边框/状态可读，无白底黑字突兀 |

- 视觉验收使用 1440×900/1024 截图与画板逐像素比对；至少覆盖 5 个画板对应路由 + 320/768 两种移动宽度。
- 任何与画板不一致的像素必须归入 §13.5 的“已知差异”，否则视为缺陷。

### 13.2 功能验收

| ID | 场景 | 通过标准 |
|---|---|---|
| F-01 | 登录成功 | 正确账号/密码 → 合法 `returnTo` 否则 `/`；cookie HttpOnly；刷新仍登录 |
| F-02 | 登录失败 | 错误密码提示“账号或密码错误”；不泄露账号是否存在；连续失败按 §5.4/§11.6 锁定（423/42301） |
| F-03 | 登录校验 | 空账号/空密码/格式错误有字段级错误；按钮 loading 防重复 |
| F-04 | 已登录访问登录页 | 直接重定向到 `/`（或合法 `returnTo`），不闪登录卡 |
| F-05 | 用户筛选 | 搜索/角色/状态/部门组合正确过滤；URL 可复制还原；空结果空态 |
| F-06 | 用户分页 | 9 条/页，36 条 4 页；页码/上一页/下一页正确；筛选后回第 1 页 |
| F-07 | 新建用户 | 必填校验、唯一性 409 映射、成功后列表首行/统计刷新 |
| F-08 | 编辑用户 | 账号只读；保存后行更新；不能改自己角色/状态 |
| F-09 | 停用/启用 | 二次确认；成功 Toast；不能停用自己；停用后登录被拒 |
| F-10 | 重置密码 | 返回一次性临时密码；首次登录强制修改（本规格已定义 §5.4 弹窗 + API） |
| F-11 | 角色切换 | 切换角色加载对应权限/成员；dirty 时确认 |
| F-12 | 权限保存 | 勾选联动查看；24/50 计数/进度实时；保存后刷新仍保持 |
| F-13 | 数据范围 | 六个选项保存并回显；多角色有效范围按并集计算 |
| F-14 | 审计筛选 | 时间/操作人/模块/动作/对象组合过滤；重置恢复近 7 天 |
| F-15 | 审计分页 | 9 条/页，248 条 28 页，末页 5 条 |
| F-16 | 审计详情 | 打开抽屉显示字段 diff；敏感字段 `***`；只读 |
| F-17 | 导出 | 导出当前筛选全部记录；按钮 loading；导出动作写审计 |
| F-18 | 未保存保护 | 关闭 dirty 抽屉/切换 role 弹确认；确认后丢弃 |
| F-19 | 错误态 | 表格/统计独立失败可重试；网络错误有中文提示 |
| F-20 | 权限控制 | 无权限按钮隐藏 + 直接访问 API 403；前端不能绕过 |

### 13.3 安全与合规验收

| ID | 检查项 | 通过标准 |
|---|---|---|
| S-01 | 密码存储 | 后端 bcrypt/argon2 哈希；日志/响应/URL 无明文密码 |
| S-02 | 会话 | Cookie HttpOnly/Secure/SameSite=Lax；退出后失效；固定超时 |
| S-03 | 账号枚举 | 登录错误统一文案“账号或密码错误”；忘记密码不发起网络请求、不暴露账号是否存在 |
| S-04 | PII | API 只返回脱敏手机号；日志 before/after 无完整 PII；测试数据全假 |
| S-05 | 权限校验 | 每个接口后端校验；用户/角色/日志跨范围访问返回 403/404 |
| S-06 | 审计 | 创建/修改/停用/重置/权限/导出/登录成功失败均留痕；日志只读 |
| S-07 | 开放重定向 | `returnTo` 仅站内相对路径；拒绝 `http://`、`//`、`javascript:` |
| S-08 | 速率限制 | 登录/重置接口按 IP+账号限流；返回 429 且不泄露内部信息 |
| S-09 | XSS | 所有用户输入 React 转义；富文本无 `dangerouslySetInnerHTML` |
| S-10 | CSRF | SameSite=Lax + 同源校验；跨站 POST 拒绝 |

### 13.4 自动化测试

- 后端单元测试：
  - 权限并集/数据范围并集算法（至少 8 个组合用例）。
  - 用户创建/更新校验、账号/手机号唯一冲突。
  - 角色权限保存：`granted_keys` 24 项默认值、0 项清空、未知/重复 key 422；响应矩阵回显 24/50。
  - 审计写入与只读保护、导出筛选。
- 前端测试：
  - Zod schema 与 Pydantic 字段一致性（生成/契约测试）。
  - 用户表单必填/手机号/密码规则。
  - 权限矩阵 24/50 计数、勾选联动。
  - URL query 解析/序列化与分页边界（第 1 页/最后页）。
- E2E（Playwright，假数据）：
  1. 登录→用户列表→筛选→新建用户→编辑→停用；
  2. 角色→切换角色→修改权限→保存→刷新校验；
  3. 审计→筛选→查看详情→导出。
- 视觉回归：5 张画板 1440 基线 + 2 个移动断点；允许 0 像素差异（字体渲染除外，需固定 font-family）。
- 测试命令：`pnpm lint && pnpm typecheck && pnpm build`；后端 `ruff check . && ruff format --check . && pytest -q`。CI 以仓库工作流为准。

### 13.5 已知设计差异与裁决

| ID | 画板现象 | 裁决 |
|---|---|---|
| D-01 | 用户页分页文案与表格行数曾不一致（8 vs 9） | 画板已改为 `9 / 36`；实现按实际 `items.length / total` 动态显示；4 页 |
| D-02 | 角色页 3+8+5+24=40，但写“36 名成员” | 40 为角色分配数（可重叠）；36 为去重用户数；两处文案分别标注 |
| D-03 | UserForm 背景表格为 6 列旧版 | 背景仅为装饰；真实列表以 Users 8 列为准 |
| D-04 | Roles 与 Audit 表头 38px 灰底，Users 表头 42px 红底 | 按各画板保留；Roles/Audit 统一 `#FAF9F7`/10.5px `#797067`，Users 用 `rgba(204,0,0,.05)`/11px `#990000` |
| D-05 | 权限矩阵 24/50 与 48% 进度条 | 24/50=48% 一致；保存后按实际计算 |
| D-06 | Audit 248 条/每页 9 条 | 28 页，末页 5 条；动态计算 |
| D-07 | 登录页“忘记密码”无后续页面 | 点击仅打开提示弹窗“请联系系统管理员重置密码”，不发网络请求（与 §0.4 不做自助找回一致） |
| D-08 | 新建/编辑角色、审计详情抽屉未设计 | 按 §8.9/§9.7 补齐；上线前需设计确认 |
| D-09 | 移动端无画板 | 按 §10.8 实现；需设计走查确认 |
| D-10 | 用户表“最近登录”未登录显示 `未登录` | 按 §6.7；不显示 `—` |
| D-11 | 审计筛选的模块/动作下拉未覆盖日志行出现的全部值 | 按 §11.2 AuditLog.module 与动作表补全选项；画板默认收起态不变 |
| D-12 | 短信服务未接入，画板原“将向手机号发送登录指引与初始密码”会造成假承诺 | 画板与规格统一改为“创建成功后请管理员线下告知初始密码”，代码侧标 `T#SMS-01`，不显示“已发送/将发送”；首次登录强制改密使用工程补齐弹窗（§5.4），不新增画板 |

### 13.6 风险与待确认

| ID | 事项 | 当前处理 | 需要谁确认 |
|---|---|---|---|
| Q-01 | 登录失败锁定阈值（当前按 5 次/5 分钟实现） | 标 `T#AUTH-01`，阈值配置化；是否延长时间待安全评审 | 安全/业务 |
| Q-02 | 短信服务（登录指引/重置密码）未接入 | 标 `T#SMS-01`；UI 提示线下告知，不假发送 | 业务/运维 |
| Q-03 | 角色删除策略（有成员时 409 还是级联移除） | 当前 409，需二次确认 | 业务 |
| Q-04 | 审计导出异步任务的通知中心未实现 | 标 `T#NOTIFY-01`，当前轮询/提示稍后重试 | 产品 |
| Q-05 | 财务负责人是否可查看操作日志 | 权限码预留 `system.audit.view`，默认仅管理员 | 业务 |
| Q-06 | 用户手机号是否需要“查看完整”能力 | 本期不提供，API 仅脱敏 | 业务/安全 |
| Q-07 | 角色权限 50 项的业务命名是否最终 | 以画板 10 行为基线，后端权限字典待评审 | 业务 |
| Q-08 | 多角色数据范围并集是否会造成过度授权 | 采用“按权限键取最宽范围”；需安全评审 | 安全 |

### 13.7 交付检查

- [ ] `docs/To-do/003-用户与权限管理模块与登录页-UI-Spec.md` 已评审并转为 ✅ 已确认。
- [ ] OpenAPI 已先改 Pydantic，再生成 `frontend/src/types/api.ts`、`miniapp/types/api.d.ts`。
- [ ] 5 个画板 1440 基线截图归档，视觉回归通过。
- [ ] `pnpm lint`、`pnpm typecheck`、`pnpm build` 通过。
- [ ] 后端 `ruff check .`、`ruff format --check .`、`pytest -q` 通过。
- [ ] 权限/数据范围/审计关键路径 E2E 通过。
- [ ] 无真实客户 PII 进入代码库、测试数据、日志、截图。
- [ ] `T#` 项已登记，未完成项在验收结论中明确列出。

## 14. 变更记录

| 日期 | 版本 | 变更 | 作者 |
|---|---|---|---|
| 2026-12-03 | v1.0 | 首版：基于 5 个设计画板输出 1:1 落地规格；覆盖登录、用户管理、创建用户、角色权限、操作日志、API、前端映射与验收 | 设计/研发 |

## 15. 附录：画板文案与数据基线

- 画板源文件与 SHA-256 见 §0.3；本文各页章节已登记全部固定文案与演示数据，实现时以画板源文件为最终视觉依据。
- 演示用户 9 行、角色 4 个、权限 50 项、日志 9 行/248 条均来自画板；生产环境必须由 API 返回，不得硬编码。
- 本规格中所有尺寸单位为 CSS px；1px 边框按 devicePixelRatio 渲染，不放大为 2px。

### 15.1 权限键完整清单（50 项）

权限键格式固定为 `模块.资源.动作`；下列 10 个资源 × 5 个动作 = 50 个键。矩阵中每个 checkbox 与一个键一一对应；动作列不存在时也必须显示禁用 checkbox，保持 50 格。

| 功能 | 查看 | 新增 | 编辑 | 删除 | 导出 | 跟单人（运营）初始授予 |
|---|---|---|---|---|---|---|
| 预约单与报单 | `order.appointment.view` | `order.appointment.create` | `order.appointment.update` | `order.appointment.delete` | `order.appointment.export` | view / create / update / export |
| 派单配单 | `order.dispatch.view` | `order.dispatch.create` | `order.dispatch.update` | `order.dispatch.delete` | `order.dispatch.export` | view / create / update / export |
| 按揭订单与案件进度 | `order.case.view` | `order.case.create` | `order.case.update` | `order.case.delete` | `order.case.export` | view / update / export |
| 合作银行与支行 | `bank.branch.view` | `bank.branch.create` | `bank.branch.update` | `bank.branch.delete` | `bank.branch.export` | view / create / update |
| 信贷员 | `bank.loan_officer.view` | `bank.loan_officer.create` | `bank.loan_officer.update` | `bank.loan_officer.delete` | `bank.loan_officer.export` | view / create / update |
| 银行合作政策 | `bank.policy.view` | `bank.policy.create` | `bank.policy.update` | `bank.policy.delete` | `bank.policy.export` | view / create / update / export |
| 商户门店 | `merchant.store.view` | `merchant.store.create` | `merchant.store.update` | `merchant.store.delete` | `merchant.store.export` | view |
| 门店经纪人 | `merchant.agent.view` | `merchant.agent.create` | `merchant.agent.update` | `merchant.agent.delete` | `merchant.agent.export` | view |
| 财务订单 | `finance.order.view` | `finance.order.create` | `finance.order.update` | `finance.order.delete` | `finance.order.export` | view |
| 绩效佣金 | `performance.commission.view` | `performance.commission.create` | `performance.commission.update` | `performance.commission.delete` | `performance.commission.export` | 无 |

- 校验：跟单人初始 4+4+3+3+3+4+1+1+1+0 = 24 项；与画板 24/50、48% 一致。
- `system.*` 权限不属于角色矩阵的 50 项，单独由系统权限控制：`system.user.view/create/update/disable/reset_password/export`、`system.role.view/create/update/delete`、`system.audit.view/export`。其中 `system.role.*` 与 `system.user.*` 仅管理员；`system.audit.*` 默认仅管理员，财务负责人是否可授予见 Q-05。
- 权限码一旦发布不可重命名；新增功能只能追加新键，废弃键保留为不可授予的历史键。

### 15.2 用户管理演示数据（9 行，全部为假数据）

| 用户 | 登录账号 | 联系方式 | 角色 | 数据范围 | 归属部门 | 状态 | 最近登录 |
|---|---|---|---|---|---|---|---|
| 陈知行 | chenzx | 138****2046 | 管理员 | 全量数据 | 运营中心 | 启用 | 今日 09:42 |
| 林晚晴 | linwq | 139****7810 | 跟单人 | 全部订单 | 运营中心 | 启用 | 今日 09:18 |
| 周予安 | zhouya | 136****5521 | 财务 | 财务数据 + 必要订单 | 财务部 | 启用 | 今日 08:56 |
| 沈嘉禾 | shenjh | 158****3307 | 销售/报单人 | 仅本人订单及维护门店 | 销售中心 | 启用 | 昨日 18:20 |
| 许文澜 | xuwl | 137****9042 | 销售/报单人 | 仅本人订单及维护门店 | 销售中心 | 停用 | 11-28 16:04 |
| 顾清和 | guqh | 135****6619 | 跟单人 + 财务 | 全部订单 + 财务 | 运营中心 | 启用 | 昨日 17:36 |
| 陆时雨 | lusy | 186****2275 | 销售/报单人 | 仅本人订单及维护门店 | 销售中心 | 待激活 | 未登录 |
| 宋知远 | songzy | 150****8430 | 跟单人 | 全部订单 | 运营中心 | 启用 | 11-30 10:12 |
| 韩沐阳 | hanmy | 133****7088 | 财务 | 财务数据 + 必要订单 | 财务部 | 启用 | 11-29 14:08 |

- 画板页脚已修正为“已显示 9 / 36 条记录”；生产按实际 `items.length / total` 动态显示，见 D-01。
- 姓名、手机号、账号全部为虚构；不得替换为真实客户或员工信息（C2）。

### 15.3 操作日志演示数据（9 行，全部为假数据）

| 时间 | 操作人 | 模块 | 动作 | 对象 | IP | 结果 |
|---|---|---|---|---|---|---|
| 12-03 14:42 | 陈知行 | 用户管理 | 创建用户 | 韩沐阳（hanmuyang） | 10.20.14.6 | 成功 |
| 12-03 14:20 | 陈知行 | 角色权限 | 修改权限 `敏感` | 跟单人（运营）· 新增导出权限 | 10.20.14.6 | 成功 |
| 12-03 13:58 | 林晚晴 | 按揭订单 | 更新进度 | JK202612006 · 银行放款 | 10.20.18.22 | 成功 |
| 12-03 13:12 | 周予安 | 财务订单 | 导入回款 | 回款批量导入（68 条） | 10.20.22.31 | 成功 |
| 12-03 11:47 | 陈知行 | 用户管理 | 停用账号 `敏感` | 顾清和（guqinghe） | 10.20.14.6 | 成功 |
| 12-03 10:35 | 沈嘉禾 | 报单预约 | 提交报单 | 城南支行合作门店 · 预约单 | 10.20.31.9 | 成功 |
| 12-03 09:58 | 系统 | 系统管理 | 登录失败 | 未知账号（liuwei） | 10.20.44.2 | 失败（整行 `#FFFBFA`） |
| 12-02 17:24 | 周予安 | 财务订单 | 导出对账单 | 2026-11 对账单 | 10.20.22.31 | 成功 |
| 12-02 16:05 | 许文澜 | 基础数据 | 修改政策 | 工商银行城东支行 · 政策快照 | 10.20.18.19 | 成功 |

- 页脚固定演示 `显示 1–9 条，共 248 条记录`；生产必须由 API 分页返回，不得把 248 写死。
