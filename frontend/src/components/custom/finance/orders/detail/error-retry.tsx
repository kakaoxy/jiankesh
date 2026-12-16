"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { ErrorState } from "@/components/custom/empty-state";
import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import { cn } from "@/lib/utils";

/** 服务端取详情失败时的重试入口：客户端刷新当前服务端组件。 */
export function FinanceOrderDetailError() {
  const router = useRouter();
  return (
    <div className={cn(FINANCE_CARD_CLASS, "overflow-hidden")}>
      <ErrorState
        title="财务订单详情加载失败"
        description="暂时无法获取本单的应收、应付与结算记录，请稍后重试。"
        onRetry={() => router.refresh()}
      />
    </div>
  );
}
