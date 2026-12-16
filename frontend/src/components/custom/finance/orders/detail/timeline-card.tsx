"use client";

import * as React from "react";
import Link from "next/link";

import { FINANCE_CARD_CLASS } from "@/components/custom/finance/finance-ui";
import type {
  FinanceOrderDetailResponse,
  FinanceTimelineItem,
} from "@/lib/api/finance";
import { cn } from "@/lib/utils";

import { CARD_PAD_CLASS, INLINE_LINK_CLASS } from "./shared";

const TIMELINE_TONE: Record<
  FinanceTimelineItem["state"],
  { dot: string; date: string; title: string }
> = {
  done: {
    dot: "bg-pill-green-ink",
    date: "text-foreground",
    title: "text-foreground",
  },
  today: {
    dot: "bg-primary-text ring-2 ring-primary-border",
    date: "text-primary-text",
    title: "text-primary-text",
  },
  soon: {
    dot: "border-2 border-pill-orange-ink bg-card",
    date: "text-pill-orange-ink",
    title: "text-pill-orange-ink",
  },
  over: {
    dot: "bg-primary-text ring-2 ring-primary-border",
    date: "text-primary-text",
    title: "text-primary-text",
  },
  pending: {
    dot: "border-2 border-muted-foreground/40 bg-card",
    date: "text-muted-foreground",
    title: "text-muted-foreground",
  },
};

const STATE_LABEL: Record<FinanceTimelineItem["state"], string> = {
  done: "已完成",
  today: "今天",
  soon: "临期",
  over: "逾期",
  pending: "待定",
};

export function TimelineCard({ detail }: { detail: FinanceOrderDetailResponse }) {
  const { timeline } = detail;
  const advanceText = detail.advance_subsidy ? "已标记垫付" : "未标记垫付";
  return (
    <section
      className={cn(FINANCE_CARD_CLASS, CARD_PAD_CLASS)}
      aria-labelledby="finance-timeline-title"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[480px]">
          <h2
            id="finance-timeline-title"
            className="m-0 text-[16px] leading-6 font-bold text-foreground"
          >
            关键日期
          </h2>
          <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            到期提醒从确认放款的放款日（D0）起算，按自然日；到账与付款不重置起算日，结清后自动移出提醒。
          </p>
        </div>
        <Link href="/finance/reminders" className={INLINE_LINK_CLASS}>
          查看提醒规则
          <span aria-hidden="true">→</span>
        </Link>
      </div>

      {timeline.length > 0 ? (
        <div className="relative mt-5">
          <div
            aria-hidden="true"
            className="absolute top-[4px] right-4 left-4 hidden h-px bg-border min-[901px]:block"
          />
          <ol className="relative m-0 grid list-none grid-cols-1 gap-x-6 gap-y-4 p-0 min-[901px]:grid-cols-5">
            {timeline.map((node, index) => {
              const tone = TIMELINE_TONE[node.state];
              return (
                <li
                  key={`${node.title}-${node.date ?? "pending"}-${index}`}
                  className="flex min-w-0 items-start gap-3 min-[901px]:block"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "relative z-[1] mt-1 block size-[10px] shrink-0 rounded-full min-[901px]:mb-2.5 min-[901px]:mt-0",
                      tone.dot,
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        "m-0 text-[13px] leading-[18px] font-semibold tabular-nums",
                        tone.date,
                      )}
                    >
                      {node.date ?? "待定"}
                      <span className="sr-only">（{STATE_LABEL[node.state]}）</span>
                    </p>
                    <p
                      className={cn(
                        "mt-1 mb-0 text-[13px] leading-[18px] font-semibold",
                        tone.title,
                      )}
                    >
                      {node.title}
                    </p>
                    <p className="mt-1 mb-0 text-[12px] leading-[18px] break-words text-muted-foreground">
                      {node.note}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <p className="mt-4 mb-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-4 py-3 text-[13px] leading-5 text-muted-foreground">
          暂无关键日期
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-divider-soft pt-4">
        <p className="m-0 min-w-0 flex-1 basis-[520px] text-[12px] leading-[18px] text-muted-foreground">
          当前规则：员工付款按是否垫付取全局默认两档（本单{advanceText}）；银行回款按签单机构配置（
          {detail.institution_name}）；确认放款日 + 配置天数，未结时进入右上角提醒小铃铛。
        </p>
        <Link
          href="/finance/reminders"
          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[6px] border border-input bg-card px-3.5 text-[13px] leading-[18px] font-semibold text-foreground transition-colors hover:border-border-hover hover:bg-surface-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
        >
          查看提醒规则
        </Link>
      </div>
    </section>
  );
}
