# Assets

## Logos

- `logo-quanjianzhengke.png` — 官方印章标记（222×222，红底白字 2×2 排布）。PC 侧栏 32px、登录页 40px，圆角 `radius-sm` 6px；小程序导航 26px、圆角 7px。保持方形裁切与白色书法字，不改色、不裁字、不加描边。
- `logo-miniapp.png` — 同一枚标记的小程序打包版，用途同上，按需替换为高清版本时保持同比例。
- 不要重绘、不要转成单色、不要放在圆形或彩色背景上；浅色底与深色外壳里都用原图。

- `assets/Logos/logo-quanjianzhengke.png`
- `assets/Logos/logo-miniapp.png`

## Icons

8 张 PNG，成对使用（灰色未选中 / 红色选中），35rpx 显示，不缩放、不染色：

- `home.png` / `home-active.png` — 首页（销售与跟单工作台共用）
- `orders.png` / `orders-active.png` — 订单
- `policy.png` / `policy-active.png` — 政策
- `profile.png` / `profile-active.png` — 我的

当前 `app.json` 的 tabBar 只启用首页、政策、我的三项，`orders` 与 `orders-active` 暂未挂载。新增 tab 必须同时补齐两套图标，不要用同一张图改色代替。

- `assets/Icons/home.png`
- `assets/Icons/home-active.png`
- `assets/Icons/orders.png`
- `assets/Icons/orders-active.png`
- `assets/Icons/policy.png`
- `assets/Icons/policy-active.png`
- `assets/Icons/profile.png`
- `assets/Icons/profile-active.png`
