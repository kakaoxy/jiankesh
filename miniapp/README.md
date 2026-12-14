# 间客权证 · 微信小程序

原生微信小程序（TypeScript），只做展示与轻交互，业务逻辑与持久化全部在后端；接口类型由后端 OpenAPI 生成（MP-01）。

当前已按 [032 小程序订单模块-设计稿落地前端规格](../docs/To-do/032-小程序订单模块-设计稿落地前端规格.md) 与 `designs/miniapp-orders/` 实现双工作台：

- 报单工作台：登录、首页、新建报单、订单列表、订单详情（标准/已放款）、业务确认、过户文件、银行政策、商户账本、添加支付、我的账本。
- 跟单工作台：首页、订单列表、订单详情（跟单视角）、派单、签单确认、登记批复、登记放款。
- 自定义 TabBar 按当前工作台渲染（报单：首页/政策/我的；跟单：首页/订单/我的），财务角色只落只读政策页。

## 本地开发

1. 安装依赖：

   ```bash
   cd miniapp
   pnpm install
   ```

2. 生成环境配置（默认 `http://127.0.0.1:8000/api/v1`）：

   ```bash
   pnpm gen:config
   # 或指定后端地址
   MINIAPP_API_BASE_URL=http://192.168.1.10:8000/api/v1 pnpm gen:config
   ```

3. 生成 API 类型（后端需先生成 `backend/openapi.json`）：

   ```bash
   pnpm gen:api
   ```

4. 类型检查：

   ```bash
   pnpm typecheck
   ```

5. 用微信开发者工具导入本目录 `miniapp/`，`miniprogramRoot` 已指向 `miniprogram/`。

> 小程序 AppID 已配置为 `wx3bbcc87eec1c452a`。真机预览、订阅消息等能力仍需完成微信审核与真机验证。

## 目录

```
miniapp/
├── project.config.json          # 微信开发者工具项目配置（TS 编译插件）
├── miniprogram/
│   ├── app.ts/json/wxss        # 全局入口、路由、设计令牌与通用控件
│   ├── config/env.ts           # 自动生成，勿手改
│   ├── custom-tab-bar/         # 原生自定义 TabBar（按工作台渲染）
│   ├── components/             # app-nav / app-sheet / picker-sheet / order-card / empty-state / app-tabbar
│   ├── pages/
│   │   ├── login/              # 登录与首次改密
│   │   ├── index/              # 报单首页
│   │   ├── ops/index/          # 跟单首页
│   │   ├── orders/             # 订单列表（双工作台共用）
│   │   ├── policy/             # 银行政策（员工端只读）
│   │   ├── profile/            # 我的（报单：我的账本；跟单：个人页）
│   │   ├── ledger/merchant/    # 商户账本
│   │   └── order/              # 新建/详情/业务确认/过户/派单/签单/批复/放款
│   ├── utils/                  # request、auth、format、order、options、attachments
│   └── assets/                 # 品牌图与 TabBar 图标
├── scripts/gen-config.mjs      # 环境配置生成器
├── types/api.d.ts              # OpenAPI 生成类型，勿手改
└── types/global.d.ts
```

## 约定

- 不引入跨端框架（MP-03）。
- API 类型只能由 `pnpm gen:api` 生成，禁止手写或修改 `types/api.d.ts`（MP-01）。
- 视觉令牌统一在 `miniprogram/app.wxss`，页面不写内联样式；设计基准 390px，按 750rpx 换算。
- 客户 PII 只允许来自接口；代码、演示与测试数据禁止真实客户信息（C2）。
- 幂等键：写操作进入页面时生成 `Idempotency-Key`，失败重试复用、成功后作废（后端去重落地前为 Temporary）。
- 微信订阅消息/真机能力不本地模拟；条件缺失按 Temporary 处理并在需求文档标注（C4）。
