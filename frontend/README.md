# 按揭订单管理系统 · PC 管理端

Next.js 16 App Router + TypeScript + Tailwind CSS v4 + shadcn/ui。

## 本地开发

```bash
pnpm install
pnpm dev
```

打开 <http://localhost:3000>。后端默认运行在 `http://127.0.0.1:8000`。

## 校验

```bash
pnpm lint
pnpm typecheck
pnpm build
```

## API 类型

API 类型由 OpenAPI 生成，禁止手写或修改 `src/types/api.ts`：

```bash
# 仓库根目录
./scripts/gen-api.sh

# 或在前端目录（需 backend/openapi.json 已更新）
pnpm gen:api
```

## 目录

```
src/
├── app/                 # App Router 页面与全局样式
├── components/ui/       # shadcn/ui 官方组件，禁止改源码
├── components/custom/   # 业务组件（按需创建）
├── lib/utils.ts         # cn()
└── types/api.ts         # OpenAPI 生成物，勿手改
```

## 视觉规范

所有颜色、圆角、字体与交互状态以根目录 `DESIGN.md` 为唯一来源，禁止临场发明 token。业务页面开发前先按需求文档出可点击 Demo。
