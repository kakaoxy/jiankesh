"use client";

import { Copy } from "lucide-react";

import { OrderAttachmentSlots } from "@/components/custom/orders/order-attachment-slots";
import { InfoGrid, OrderPanel, SectionTitle } from "@/components/custom/orders/order-ui";
import { formatWan } from "@/lib/orders/presentation";
import type { Order } from "@/lib/orders/types";
import { REPORT_SLOTS } from "@/components/custom/orders/dispatch-types";

/** 039：复制入口固定在「报单摘要」卡右上角（可编辑态与只读态共用）。 */
function CopyOrderButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
    >
      <Copy aria-hidden="true" className="size-3.5" />
      复制订单信息
    </button>
  );
}

export function DispatchReportPanel({
  order,
  orderAppliedCommercial,
  orderAppliedHint,
  uploadAllowed,
  onRefresh,
  onCopyOrderInfo,
}: {
  order: Order;
  orderAppliedCommercial: number | undefined;
  orderAppliedHint: string;
  uploadAllowed: boolean;
  onRefresh: () => Promise<Order | undefined>;
  onCopyOrderInfo: () => void | Promise<void>;
}) {
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle
          index={1}
          title="报单摘要"
          hint="只读 · 来自销售报单"
          action={<CopyOrderButton onClick={() => void onCopyOrderInfo()} />}
        />
        <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
          <InfoGrid
            columns={3}
            items={[
              { label: "主贷人", value: `${order.clientName}${order.loanCount ? `（${order.loanCount}·${order.loanMethod ?? "—"}）` : ""}` },
              { label: "签单门店", value: order.store || "—" },
              { label: "销售 / 联系电话", value: `${order.sales} · ${order.clientPhone}` },
              { label: "意向银行", value: order.intentBank || "待定" },
              {
                label: "申请商贷",
                value: `${formatWan(orderAppliedCommercial)} 万`,
                hint: orderAppliedHint || undefined,
              },
              { label: "预约签单", value: order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "未预约" },
              { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
              { label: "签单地址", value: order.address ?? "未提供" },
              { label: "监管情况", value: order.supervision + (order.agency ? ` · ${order.agency}` : "") },
            ]}
          />
        </div>
        <div className="border-t border-divider-users pt-4">
          <OrderAttachmentSlots
            orderId={order.id}
            attachments={order.attachments}
            groups={[{ title: "报单资料", slots: REPORT_SLOTS }]}
            canUpload={uploadAllowed}
            onUploaded={() => {
              void onRefresh();
            }}
            hint="支持 JPG/PNG/WebP/PDF，单文件不超过 50MB；跟单可在此补充客户资料。"
          />
        </div>
      </div>
    </OrderPanel>
  );
}
