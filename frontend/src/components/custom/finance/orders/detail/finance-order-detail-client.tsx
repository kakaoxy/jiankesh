"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { FinanceFooterNote } from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import {
  ApiError,
  fetchFinanceOrderDetail,
  type FinanceOrderDetailResponse,
} from "@/lib/api/finance";

import { BankCard } from "./bank-card";
import { CostCard } from "./cost-card";
import { DetailHeader } from "./detail-header";
import { ExcerptCard } from "./excerpt-card";
import { ExportDrawer } from "./export-drawer";
import { PayableCard } from "./payable-card";
import { PaymentDrawer } from "./payment-drawer";
import { ReceiptDrawer } from "./receipt-drawer";
import { RecordsCard } from "./records-card";
import { TimelineCard } from "./timeline-card";

type DrawerKind = "receipt" | "payment" | "export";

const FOOTER_TEXT =
  "数据来源：签单确认的销售政策快照、银行政策快照与放款登记。本单应收、应付、回款、付款与补贴均以积分计（1 元 = 1 积分，数值不变）；合同价、贷款金额页面与导出按万元展示（存储与计算按元），成本金额仍以元展示。银行应收 = 对公 + 对私 + 对公补贴 + 阶段政策 + 特别政策全部计入，与销售政策选对公/对私无关；销售政策 = 对公/对私二选一 + 阶段 + 特别，财务标记垫付后按放款商贷额×0.3‰加计、不计入绩效内佣。银行回款以对账单批量导入为主，本单可单笔补录（所选结算项整项结清）；员工付款只冲减应付总额。成本金额与成本备注不计入本单，仅随订单导出显示；财务仅新增，改/删由管理员操作并留审计。";

export function FinanceOrderDetailClient({
  initialDetail,
}: {
  initialDetail: FinanceOrderDetailResponse;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [detail, setDetail] = React.useState(initialDetail);
  const [drawer, setDrawer] = React.useState<DrawerKind | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);

  const refreshDetail = React.useCallback(async (): Promise<boolean> => {
    setRefreshing(true);
    try {
      const updated = await fetchFinanceOrderDetail(initialDetail.id);
      setDetail(updated);
      // 顶栏铃铛与侧栏「到期提醒」角标由 (workspace)/layout.tsx 的 Server Component 取数；
      // 409 刷新出他人刚登记的回款/付款时提醒数也可能变化，刷新路由同步。
      router.refresh();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        router.refresh();
        return false;
      }
      toast({
        title: "刷新详情失败",
        description: error instanceof Error ? error.message : "请稍后重试。",
        variant: "error",
      });
      return false;
    } finally {
      setRefreshing(false);
    }
  }, [initialDetail.id, router, toast]);

  const scrollToRecords = React.useCallback(() => {
    document.getElementById("finance-records")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  const openDrawer = React.useCallback((next: DrawerKind) => {
    setDrawer(next);
  }, []);
  const closeDrawer = React.useCallback(() => setDrawer(null), []);

  const handleDrawerSuccess = React.useCallback(
    (updated: FinanceOrderDetailResponse, message: string) => {
      setDetail(updated);
      setDrawer(null);
      // 回款/付款会结清到期项并改变全局提醒数，需让 layout 重新取数同步铃铛与侧栏角标。
      router.refresh();
      toast({ title: message });
    },
    [router, toast],
  );

  const handleExported = React.useCallback(
    (filename: string) => {
      setDrawer(null);
      toast({ title: `已导出 ${detail.finance_no} 订单明细 · ${filename}` });
    },
    [detail.finance_no, toast],
  );

  return (
    <div className="flex flex-col gap-5" aria-busy={refreshing}>
      <DetailHeader detail={detail} busy={refreshing} onOpen={openDrawer} />

      <ExcerptCard detail={detail} />

      <div className="grid grid-cols-1 gap-4 min-[1101px]:grid-cols-[1.05fr_1fr]">
        <BankCard
          detail={detail}
          busy={refreshing}
          onOpenReceipt={() => openDrawer("receipt")}
          onViewRecords={scrollToRecords}
        />
        <PayableCard
          detail={detail}
          busy={refreshing}
          onOpenPayment={() => openDrawer("payment")}
          onViewRecords={scrollToRecords}
        />
      </div>

      <CostCard detail={detail} />
      <RecordsCard records={detail.records} />
      <TimelineCard detail={detail} />
      <FinanceFooterNote>{FOOTER_TEXT}</FinanceFooterNote>

      {drawer === "receipt" ? (
        <ReceiptDrawer
          detail={detail}
          onClose={closeDrawer}
          onSuccess={handleDrawerSuccess}
          onRefresh={refreshDetail}
        />
      ) : null}
      {drawer === "payment" ? (
        <PaymentDrawer
          detail={detail}
          onClose={closeDrawer}
          onSuccess={handleDrawerSuccess}
          onRefresh={refreshDetail}
        />
      ) : null}
      {drawer === "export" ? (
        <ExportDrawer detail={detail} onClose={closeDrawer} onSuccess={handleExported} />
      ) : null}
    </div>
  );
}
