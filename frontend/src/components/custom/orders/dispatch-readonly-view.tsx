"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { DispatchReportPanel } from "@/components/custom/orders/dispatch-report-panel";
import {
  InfoGrid,
  OrderPanel,
  OrderScreenHeader,
  Pill,
  RailCard,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel } from "@/lib/orders/presentation";
import { orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import type { Order } from "@/lib/orders/types";

export function DispatchResultView({
  order,
  dispatched,
  lockedHint,
  uploadAllowed,
  orderAppliedCommercial,
  orderAppliedHint,
  onRefresh,
  onCopyOrderInfo,
}: {
  order: Order;
  dispatched: boolean;
  lockedHint: string;
  uploadAllowed: boolean;
  orderAppliedCommercial: number | undefined;
  orderAppliedHint: string;
  onRefresh: () => Promise<Order | undefined>;
  onCopyOrderInfo: () => void | Promise<void>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="DISPATCH · 预约单分配"
        title="派单结果"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[13px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description={lockedHint}
        meta={
          <>
            <span>{order.sales}</span>
            <span aria-hidden="true">·</span>
            <span>{order.store}</span>
            <span aria-hidden="true">·</span>
            <span>{order.createdAt}</span>
          </>
        }
        actions={
          <Link
            href={`/orders/${order.key}`}
            className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            查看订单详情
          </Link>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />

      {dispatched ? (
        <SuccessBanner
          title={`已分配 ${order.bankShort ?? "签单机构"}${order.branch ? ` · ${order.branch}` : ""}`}
          description={
            <>
              销售已可见，预约单状态更新为<strong className="font-semibold">待签单确认</strong>；订单编号将在签单确认时生成。
              跟单人 {order.owner || "未分配"}，接待人 {order.receiver || "不指定"}，信贷员 {order.officer ?? "—"}（
              {order.officerPhone ?? "—"}）。
            </>
          }
        >
          <Link
            href="/orders"
            className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong bg-card px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            返回名册
          </Link>
          <Link
            href={`/orders/${order.key}/sign-confirm`}
            className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            去签单确认
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </SuccessBanner>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_348px]">
        <div className="flex min-w-0 flex-col gap-4">
          <DispatchReportPanel
            order={order}
            orderAppliedCommercial={orderAppliedCommercial}
            orderAppliedHint={orderAppliedHint}
            uploadAllowed={uploadAllowed}
            onRefresh={onRefresh}
            onCopyOrderInfo={onCopyOrderInfo}
          />

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="派单结果" hint="只读 · 已写入订单服务" />
              <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                <InfoGrid
                  columns={3}
                  items={[
                    {
                      label: "签单机构",
                      value: order.bankShort ? bankBranchLabel(order.bankShort, order.branch) : "未登记",
                    },
                    { label: "机构全称", value: order.bankFull || "—" },
                    { label: "信贷员", value: order.officer ?? "未分配" },
                    { label: "信贷员电话", value: order.officerPhone ?? "—" },
                    { label: "监管情况", value: `${order.supervision}${order.agency ? ` · ${order.agency}` : ""}` },
                    { label: "派单时间", value: order.updatedAt },
                  ]}
                />
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="内部交接" hint="派单后锁定" />
              <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                <InfoGrid
                  columns={2}
                  items={[
                    { label: "跟单人", value: order.owner || "未分配" },
                    { label: "接待人", value: order.receiver || "不指定" },
                  ]}
                />
                <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
                  销售政策在签单确认时填写，派单环节不再录入。
                </p>
              </div>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
            <p className="text-[12px] text-muted-foreground">
              派单信息不可重复修改；如需调整请走改派流程。
            </p>
            <div className="flex gap-2">
              <Link
                href="/orders"
                className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                返回名册
              </Link>
              <Link
                href={`/orders/${order.key}`}
                className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                查看订单详情
              </Link>
            </div>
          </div>
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="当前状态">
            <div className="space-y-1.5 text-[12px]">
              <p className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">流程状态</span>
                <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">订单编号</span>
                <span className="font-mono text-[12px] text-foreground">{order.orderNo ?? "签单后生成"}</span>
              </p>
              <p className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">下一步</span>
                <span className="font-medium text-foreground">
                  {orderPhase(order) === "sign" ? "等待签单确认" : "查看订单详情"}
                </span>
              </p>
            </div>
          </RailCard>
          <OrderAttachmentsRail order={order} />
          <WarningBanner>
            {order.stage === "cancelled"
              ? "该预约单已取消，本页不再允许修改派单信息。"
              : "该预约单已完成派单，本页不再允许修改派单信息；如需调整机构或信贷员，请在订单详情提交改派申请。"}
          </WarningBanner>
        </aside>
      </div>
    </div>
  );
}
