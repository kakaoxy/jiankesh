import Image from "next/image";
import {
  ArrowUpRight,
  BookOpen,
  Monitor,
  Server,
  Smartphone,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const pillars = [
  {
    icon: Server,
    title: "后端 API",
    description: "FastAPI · PostgreSQL · Alembic",
    items: ["Router → Service → Model 分层", "OpenAPI 契约导出", "健康检查 /api/v1/health"],
  },
  {
    icon: Monitor,
    title: "PC 管理端",
    description: "Next.js App Router · shadcn/ui",
    items: ["Server Component 优先", "DESIGN.md 主题 token", "TypeScript 严格类型"],
  },
  {
    icon: Smartphone,
    title: "微信小程序",
    description: "原生小程序 · TypeScript",
    items: ["DevTools 原生 TS 编译", "统一请求封装", "OpenAPI 生成类型"],
  },
];

const nextSteps = [
  { step: "01", title: "确认页面 Demo", detail: "按需求文档先出可点击页面与字段 Demo。" },
  { step: "02", title: "落地业务模型", detail: "订单状态机、支行政策快照、财务应收应付优先。" },
  { step: "03", title: "接通三端接口", detail: "后端先行，重新生成类型后接入 PC 与小程序。" },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-50 flex h-16 items-center justify-between border-b border-white/10 bg-sidebar px-4 backdrop-blur-md md:px-8">
        <div className="flex items-center gap-3">
          <Image
            src="/brand/logo-quanjianzhengke.png"
            alt="间客权证"
            width={36}
            height={36}
            priority
            className="size-9 rounded-md object-cover"
          />
          <span className="text-sm font-semibold tracking-wide text-sidebar-foreground">
            间客权证
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden text-xs tracking-widest text-white/60 uppercase sm:inline">
            Engineering Baseline
          </span>
          <Badge className="rounded-full border-transparent bg-status-production text-status-production-foreground">
            已初始化
          </Badge>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] px-8 py-10">
        <section className="max-w-3xl">
          <p className="text-xs font-semibold tracking-[0.18em] text-primary-text uppercase">
            Scaffold / 工程状态
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-foreground">
            三端工程骨架已就绪
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            间客权证采用 PC 管理端、后端 API、原生微信小程序三端结构，
            共用一套 OpenAPI 契约。当前阶段仅完成工程初始化，业务页面与接口按需求文档逐步交付。
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild>
              <a href="http://127.0.0.1:8000/docs" target="_blank" rel="noreferrer">
                查看 API 文档
                <ArrowUpRight className="size-4" />
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href="https://nextjs.org/docs" target="_blank" rel="noreferrer">
                <BookOpen className="size-4" />
                Next.js 文档
              </a>
            </Button>
          </div>
        </section>

        <section className="mt-10 grid gap-4 md:grid-cols-3">
          {pillars.map(({ icon: Icon, title, description, items }) => (
            <Card key={title} className="border-border/80 shadow-sm">
              <CardHeader className="space-y-3">
                <span className="flex size-10 items-center justify-center rounded-md bg-primary-soft-strong text-primary">
                  <Icon className="size-5" />
                </span>
                <div>
                  <CardTitle>{title}</CardTitle>
                  <CardDescription className="mt-1">{description}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-sm text-muted-foreground">
                  {items.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                      {item}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </section>

        <section className="mt-10 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Card className="border-border/80 shadow-sm">
            <CardHeader>
              <CardTitle>下一步</CardTitle>
              <CardDescription>按 AGENTS.md 的落地顺序推进</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {nextSteps.map(({ step, title, detail }) => (
                <div key={step} className="flex gap-4">
                  <span className="font-mono text-sm font-semibold text-primary-text">{step}</span>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">{detail}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-surface-soft/50 shadow-sm">
            <CardHeader>
              <CardTitle>本地启动</CardTitle>
              <CardDescription>前端 3000 · 后端 8000 · PostgreSQL 仅本地容器</CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="overflow-x-auto rounded-md bg-foreground p-4 font-mono text-xs leading-6 text-background">
{`docker compose up -d db
cd backend && uv sync
uv run uvicorn app.main:app --reload
cd frontend && pnpm dev`}
              </pre>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
