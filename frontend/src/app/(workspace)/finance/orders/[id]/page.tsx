import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SearchX } from "lucide-react";

import { ForbiddenState } from "@/components/custom/forbidden-state";
import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import { FinanceOrderDetailError } from "@/components/custom/finance/orders/detail/error-retry";
import { FinanceOrderDetailClient } from "@/components/custom/finance/orders/detail/finance-order-detail-client";
import type { FinanceOrderDetailResponse } from "@/lib/api/finance";
import { serverGet } from "@/lib/server-api";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

// 会话与订单详情按请求在服务端读取，不参与预渲染。
export const instant = false;

export const metadata: Metadata = {
  title: "财务订单详情 · 间客权证",
};

// finance_orders.id 为数据库 int4；越界数字 id 后端查询会 500，这里按「不存在」处理，
// 与 049「Path int；不存在 → 404」一致，避免把无效链接渲染成可重试的服务错误。
const MAX_FINANCE_ORDER_ID = 2_147_483_647;

function parseFinanceOrderId(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_FINANCE_ORDER_ID) return null;
  return parsed;
}

function FinanceOrderNotFound() {
  return (
    <div
      className={cn(
        FINANCE_CARD_CLASS,
        "flex min-h-[420px] flex-col items-center justify-center gap-3 px-6 text-center",
      )}
    >
      <span
        aria-hidden="true"
        className="flex size-11 items-center justify-center rounded-full bg-primary-soft text-primary-text"
      >
        <SearchX className="size-5" strokeWidth={1.6} />
      </span>
      <h1 className="m-0 text-[18px] leading-7 font-bold text-foreground">财务订单不存在</h1>
      <p className="m-0 max-w-[420px] text-[13px] leading-5 text-muted-foreground">
        该财务订单可能已被删除，或链接中的编号有误。请返回财务订单列表重新选择。
      </p>
      <Link
        href="/finance/orders"
        className="mt-2 inline-flex h-10 items-center justify-center rounded-[6px] bg-primary px-4 text-[14px] leading-5 font-semibold text-primary-foreground transition-colors hover:bg-primary-strong active:bg-primary-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      >
        返回财务订单
      </Link>
    </div>
  );
}

export default async function FinanceOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;

  const session = await getCurrentUser();
  if (!session) {
    redirect(`/login?returnTo=${encodeURIComponent(`/finance/orders/${rawId}`)}`);
  }
  if (!session.user.permissions.includes("finance.order.view")) {
    return <ForbiddenState />;
  }

  const id = parseFinanceOrderId(rawId);
  if (id === null) return <FinanceOrderNotFound />;

  const result = await serverGet<FinanceOrderDetailResponse>(`/finance/orders/${id}`);
  if (result.ok) {
    return <FinanceOrderDetailClient key={result.data.id} initialDetail={result.data} />;
  }
  if (result.status === 404) return <FinanceOrderNotFound />;
  return <FinanceOrderDetailError />;
}
