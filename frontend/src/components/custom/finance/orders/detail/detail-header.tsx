"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  Download,
  Info,
  Landmark,
  Wallet,
} from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FinanceBanner,
  FinancePageHeader,
  FinancePill,
} from "@/components/custom/finance/finance-ui";
import {
  FINANCE_STATUS_META,
  canPay,
  canReceive,
} from "@/components/custom/finance/order-shared";
import type { FinanceDueState, FinanceOrderDetailResponse } from "@/lib/api/finance";
import { formatAmount, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

type DrawerKind = "receipt" | "payment" | "export";

type Props = {
  detail: FinanceOrderDetailResponse;
  busy: boolean;
  onOpen: (drawer: DrawerKind) => void;
};

function daysFromNote(note: string): number | null {
  const match = /(\d+)\s*天/.exec(note);
  return match ? Number(match[1]) : null;
}

const BANNER_ICON: Record<"primary" | "amber" | "neutral", React.ReactNode> = {
  primary: <AlertCircle aria-hidden="true" />,
  amber: <Clock3 aria-hidden="true" />,
  neutral: <Info aria-hidden="true" />,
};

function ReminderBanner({
  kind,
  state,
  dueDate,
  note,
  out,
  onOpen,
}: {
  kind: "payable" | "receivable";
  state: FinanceDueState;
  dueDate: string | null;
  note: string;
  out: string;
  onOpen: () => void;
}) {
  const subject = kind === "payable" ? "员工应付" : "银行应收";
  const balanceLabel = kind === "payable" ? "未付余额" : "未收余额";
  let title: string;
  let tone: "primary" | "amber" | "neutral";
  let titleTone: string;

  if (state === "over") {
    const days = daysFromNote(note);
    title = days !== null ? `${subject}已逾期 ${days} 天` : `${subject}已逾期`;
    tone = "primary";
    titleTone = "text-primary-text";
  } else if (state === "soon") {
    if (note.includes("今天")) {
      title = `${subject}今天到期`;
    } else {
      const days = daysFromNote(note);
      title = days !== null ? `${subject}将在 ${days} 天后到期` : `${subject}即将到期`;
    }
    tone = "amber";
    titleTone = "text-pill-orange-ink";
  } else if (state === "later") {
    const days = daysFromNote(note);
    title = days !== null ? `${subject}将在 ${days} 天后到期` : `${subject}尚未到期`;
    tone = "neutral";
    titleTone = "text-foreground";
  } else {
    title = `${subject}待确认到期日`;
    tone = "neutral";
    titleTone = "text-foreground";
  }

  const body = dueDate
    ? `到期日 ${dueDate}，当前${balanceLabel} ${formatAmount(out)} 积分。`
    : `到期日待确认，当前${balanceLabel} ${formatAmount(out)} 积分。`;

  return (
    <FinanceBanner
      tone={tone}
      icon={BANNER_ICON[tone]}
      role={state === "over" ? "alert" : "status"}
      action={
        <button
          type="button"
          onClick={onOpen}
          className="inline-flex h-8 items-center gap-1 rounded-[4px] px-1 text-[13px] leading-[18px] font-semibold whitespace-nowrap text-primary-text underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          {kind === "payable" ? "去登记付款" : "去单笔登记回款"}
          <span aria-hidden="true">→</span>
        </button>
      }
    >
      <b className={cn("font-bold tabular-nums", titleTone)}>{title}</b>
      <span> · {body}</span>
    </FinanceBanner>
  );
}

export function DetailHeader({ detail, busy, onOpen }: Props) {
  const statusMeta = FINANCE_STATUS_META[detail.status];
  const payableCan = canPay(detail);
  const receivableCan = canReceive(detail);
  const payableDisabledLabel = detail.disbursed ? "员工应付已结清" : "待放款后登记";
  const receivableDisabledLabel = detail.disbursed ? "银行应收已结清" : "待放款后登记";

  const client = detail.client_name || "—";
  const signText = detail.sign_date || "—";
  const disburseText = detail.disbursed
    ? `${detail.disbursement_date ?? "—"}（到期提醒 D0）`
    : "待放款（到期提醒待放款登记后起算）";

  const payableUnsettled = toAmountNumber(detail.payable_out) > 0;
  const receivableUnsettled = toAmountNumber(detail.receivable_out) > 0;
  const allSettled = detail.disbursed && !payableUnsettled && !receivableUnsettled;

  let reminders: React.ReactNode;
  if (!detail.disbursed) {
    reminders = (
      <FinanceBanner tone="neutral" icon={<Info aria-hidden="true" />}>
        <b className="font-bold text-foreground">本单待放款</b>
        <span>
          {" "}
          · 待放款登记后按签单机构与垫付规则起算到期日；未结时进入到期提醒队列，当前不显示到期倒计时。
        </span>
      </FinanceBanner>
    );
  } else if (allSettled) {
    reminders = (
      <FinanceBanner tone="green" icon={<CheckCircle2 aria-hidden="true" />}>
        <b className="font-bold">本单应收与应付均已结清</b>
        <span>
          {" "}
          · 已从到期提醒队列移出；到账与付款记录保留在本单内，供对账追溯。
        </span>
      </FinanceBanner>
    );
  } else {
    reminders = (
      <>
        {payableUnsettled ? (
          <ReminderBanner
            kind="payable"
            state={detail.payable_state}
            dueDate={detail.payable_due_date}
            note={detail.payable_note}
            out={detail.payable_out}
            onOpen={() => onOpen("payment")}
          />
        ) : null}
        {receivableUnsettled ? (
          <ReminderBanner
            kind="receivable"
            state={detail.receivable_state}
            dueDate={detail.receivable_due_date}
            note={detail.receivable_note}
            out={detail.receivable_out}
            onOpen={() => onOpen("receipt")}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      <FinancePageHeader
        className="[&>div:last-child]:max-w-full [&>div:last-child]:min-w-0"
        back={{ href: "/finance/orders", label: "返回财务订单" }}
        eyebrow="财务与绩效 · 财务订单"
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span>{detail.finance_no}</span>
            <FinancePill tone={statusMeta.tone}>{statusMeta.label}</FinancePill>
            {/* 未放款时状态徽标本身即灰色「待放款」，不再重复渲染同文案徽标。 */}
            {detail.disbursed ? <FinancePill tone="grey">已放款</FinancePill> : null}
            {detail.advance_subsidy ? (
              <FinancePill tone="amber">已标记垫付补贴</FinancePill>
            ) : null}
          </span>
        }
        description={
          <>
            {client} · 按揭单 {detail.order_no} · {detail.institution_name} · 签单确认{" "}
            {signText} · 放款登记 {disburseText}
          </>
        }
        actions={
          <>
            {busy ? (
              <span role="status" className="text-[12px] leading-4 text-muted-foreground">
                正在刷新详情…
              </span>
            ) : null}
            <ActionButton
              variant="secondary"
              size="lg"
              onClick={() => onOpen("export")}
              disabled={busy}
            >
              <Download aria-hidden="true" />
              导出明细
            </ActionButton>
            <ActionButton
              size="lg"
              onClick={() => onOpen("payment")}
              disabled={busy || !payableCan}
            >
              <Wallet aria-hidden="true" />
              {payableCan ? "登记员工付款" : payableDisabledLabel}
            </ActionButton>
            <ActionButton
              variant="secondary"
              size="lg"
              onClick={() => onOpen("receipt")}
              disabled={busy || !receivableCan}
            >
              <Landmark aria-hidden="true" />
              {receivableCan ? "单笔登记回款" : receivableDisabledLabel}
            </ActionButton>
          </>
        }
      />
      <div className="flex flex-col gap-2.5" aria-label="到期提醒">
        {reminders}
      </div>
    </div>
  );
}
