# 按揭订单管理系统 · 微信小程序

原生微信小程序（TypeScript），仅做展示与轻交互，业务逻辑与持久化全部在后端。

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

> AppID 当前为 `touristappid`（T1，仅限本地调试）。真机预览、订阅消息等能力需替换为企业真实 AppID，并完成微信审核与真机验证。

## 目录

```
miniapp/
├── project.config.json      # 微信开发者工具项目配置（TS 编译插件）
├── miniprogram/
│   ├── app.ts/json/wxss    # 全局入口与主题
│   ├── config/env.ts       # 自动生成，勿手改
│   ├── pages/              # 首页 / 订单 / 我的
│   ├── utils/request.ts    # wx.request 统一封装
│   └── assets/tab/         # tabBar 图标
├── scripts/gen-config.mjs  # 环境配置生成器
├── types/api.d.ts          # OpenAPI 生成类型，勿手改
└── types/global.d.ts
```

## 约定

- 不引入跨端框架（MP-03）。
- API 类型只能由 `pnpm gen:api` 生成，禁止手写或修改 `types/api.d.ts`（MP-01）。
- 页面数据使用假数据；真实客户姓名、手机号、身份证、合同、凭证禁止进入代码库（C2）。
- 当前页面为工程初始化占位，业务接口尚未接入。
