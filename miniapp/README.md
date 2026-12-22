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

2. 生成环境配置（按微信 `envVersion` 一次生成三档，`miniprogram/config/env.ts` 勿手改）：

   | `envVersion` | 场景 | 默认地址 |
   |---|---|---|
   | `develop` | 开发者工具 / 真机调试 / 预览 | `http://127.0.0.1:8000/api/v1` |
   | `trial` | 体验版 | `https://jiankesh.net/api/v1` |
   | `release` | 正式版 | `https://jiankesh.net/api/v1` |

   ```bash
   pnpm gen:config
   # 真机调试接局域网后端（develop 档）
   MINIAPP_API_BASE_URL=http://192.168.1.10:8000/api/v1 pnpm gen:config
   # 生产地址变更（体验版/正式版必须 HTTPS，且不能是本机地址）
   MINIAPP_API_BASE_URL_TRIAL=https://jiankesh.net/api/v1 \
   MINIAPP_API_BASE_URL_RELEASE=https://jiankesh.net/api/v1 pnpm gen:config
   ```

   生成器会校验 URL，不满足上述约束直接报错退出；运行时按 `wx.getAccountInfoSync().miniProgram.envVersion` 自动选档，启动日志打印 `[config] env=… API_BASE_URL=…`。

3. 生成 API 类型（后端需先生成 `backend/openapi.json`）：

   ```bash
   pnpm gen:api
   ```

4. 类型检查：

   ```bash
   pnpm typecheck
   ```

5. 用微信开发者工具导入本目录 `miniapp/`，`miniprogramRoot` 已指向 `miniprogram/`。

> 小程序 AppID 不入库：首次导入前在 `project.private.config.json` 写入 `{"appid": "<小程序 AppID>"}`
> （该文件已被 `.gitignore` 忽略，微信开发者工具会用它覆盖 `project.config.json` 的同名字段）。
> 真机预览、订阅消息等能力仍需完成微信审核与真机验证。

## 发布（体验版/正式版）

1. 微信公众平台 → 开发管理 → 开发设置 → 服务器域名：`request` / `uploadFile` / `downloadFile` 三处都填 `https://jiankesh.net`（域名需已 ICP 备案；开发者工具的「不校验合法域名」只对本地生效）。
2. `pnpm gen:config && pnpm typecheck`，确认输出里 `trial` / `release` 为生产地址。
3. 微信开发者工具上传 → 公众平台「版本管理」→ 设为体验版 → 真机扫码。启动日志应为 `[config] env=trial API_BASE_URL=https://jiankesh.net/api/v1`。
4. 预览码的 `envVersion` 是 `develop`，默认走本机地址；要用预览真机验证生产，临时设置 `MINIAPP_API_BASE_URL_DEVELOP=https://jiankesh.net/api/v1 pnpm gen:config`，验证完恢复默认重新生成。

生产 API 入口复用前端域名（`next.config.ts` 把 `/api/v1/*` 反代到后端），详见 [034](../docs/To-do/034-小程序生产环境地址与发布配置.md)。

## 目录

```
miniapp/
├── project.config.json          # 微信开发者工具项目配置（TS 编译插件）
├── project.private.config.json  # 本地私有配置（AppID 等），不入库
├── miniprogram/
│   ├── app.ts/json/wxss        # 全局入口、路由、设计令牌与通用控件
│   ├── config/env.ts           # 三档接口地址，自动生成勿手改
│   ├── custom-tab-bar/         # 原生自定义 TabBar（按工作台渲染）
│   ├── components/             # app-nav / app-sheet / picker-sheet / order-card / empty-state / app-tabbar
│   ├── pages/
│   │   ├── login/              # 登录与首次改密
│   │   ├── index/              # 报单首页
│   │   ├── ops/index/          # 跟单首页
│   │   ├── orders/             # 订单列表（双工作台共用）
│   │   ├── policy/             # 银行政策（员工端只读）
│   │   ├── profile/            # 我的（报单：我的账本/商户账本页内切换；跟单：个人页）
│   │   └── order/              # 新建/详情/业务确认/过户/派单/签单/批复/放款
│   ├── utils/                  # env（按 envVersion 选地址）、request、auth、format、order、options、attachments、dispatch-copy
│   └── assets/                 # 品牌图与 TabBar 图标
├── scripts/gen-config.mjs      # 环境配置生成器
├── types/api.d.ts              # OpenAPI 生成类型，勿手改
└── types/global.d.ts
```

## 约定

- 不引入跨端框架（MP-03）。
- API 类型只能由 `pnpm gen:api` 生成，禁止手写或修改 `types/api.d.ts`（MP-01）。
- 视觉令牌统一在 `miniprogram/app.wxss`，页面不写内联样式；设计基准 390px，按 750rpx 换算。
- 可读性与触控基线（正文 14px、最小 12px、正文行/输入/主按钮 ≥44px、chip 44px）以 [035](../docs/To-do/035-小程序可读性与触控间距审查.md) §3 为准；032 §4.1/§4.4 的 9–13px 字号与 28–41px 控件高度已由 035 取代。
- 客户 PII 只允许来自接口；代码、演示与测试数据禁止真实客户信息（C2）。
- 幂等键：写操作进入页面时生成 `Idempotency-Key`，失败重试复用、成功后作废（后端去重落地前为 Temporary）。
- 微信订阅消息/真机能力不本地模拟；条件缺失按 Temporary 处理并在需求文档标注（C4）。
