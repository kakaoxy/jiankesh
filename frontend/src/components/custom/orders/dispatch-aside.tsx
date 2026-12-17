"use client";

import { CheckCircle2, CircleAlert } from "lucide-react";

import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { RailCard, WarningBanner } from "@/components/custom/orders/order-ui";
import { cn } from "@/lib/utils";
import type { Order } from "@/lib/orders/types";
import type {
  AppointmentDraft,
  AssignDraft,
  DispatchBranch,
} from "@/components/custom/orders/dispatch-types";

export function DispatchAside({
  order,
  org,
  appointment,
  salesChoices,
  assign,
  uploadAllowed,
}: {
  order: Order;
  org: DispatchBranch;
  appointment: AppointmentDraft;
  salesChoices: { id: number; name: string }[];
  assign: AssignDraft;
  uploadAllowed: boolean;
}) {
  return (
    <aside className="flex min-w-0 flex-col gap-3.5">
      <RailCard title="机构实时数据" action={<span className="text-[12px] text-muted-foreground">合作银行名册</span>}>
        <div className="grid grid-cols-2 gap-2 text-[12px]">
          <MiniStat label="在册信贷员" value={`${org.officers.length} 人`} />
          <MiniStat label="所在区域" value={org.region} accent />
        </div>
        <p className="mt-2.5 border-t border-divider-users pt-2 text-[12px] leading-[1.5] text-muted-foreground">{org.fullName}</p>
      </RailCard>

      <RailCard title="派单检查">
        <ul className="space-y-2">
          <CheckRow
            ok={Boolean(appointment.date && appointment.time)}
            label={
              appointment.date && appointment.time
                ? "已登记预约日期与时间"
                : "预约日期或时间未填"
            }
            hint={
              appointment.date || appointment.time
                ? `${appointment.date} ${appointment.time}`.trim()
                : "请先与客户确认"
            }
          />
          <CheckRow
            ok={appointment.address.trim().length >= 2}
            label={appointment.address.trim() ? "已填写签单地址" : "签单地址未填"}
            hint={appointment.address.trim() || "请填写客户签单地址"}
          />
          <CheckRow
            ok={Boolean(appointment.salesId)}
            label={appointment.salesId ? "已指定销售人" : "销售人未指定"}
            hint={
              salesChoices.find((item) => item.id === appointment.salesId)?.name ??
              order.sales ??
              "请选择报单销售"
            }
          />
          <CheckRow
            ok={(order.attachments?.length ?? 0) > 0}
            label={`已上传附件 ${order.attachments?.length ?? 0} 份`}
            hint={(order.attachments?.length ?? 0) > 0 ? "可在本页报单资料查看" : uploadAllowed ? "可在本页报单资料补充" : "可在订单详情查看"}
          />
        </ul>
      </RailCard>

      <RailCard title="销售端可见">
        <div className="rounded-[8px] border border-border bg-surface-raised p-3">
          <div className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-text">
              {order.clientName.slice(0, 1)}
            </span>
            <div>
              <p className="text-[13px] font-semibold text-foreground">{order.clientName}</p>
              <p className="text-[12px] text-muted-foreground">{order.store}</p>
            </div>
          </div>
          <div className="mt-2.5 space-y-1 text-[12px] text-muted-foreground">
            <p className="flex justify-between gap-2">
              <span>签单机构</span>
              <span className="font-medium text-foreground">
                {org.shortName} · {org.branch}
              </span>
            </p>
            <p className="flex justify-between gap-2">
              <span>预约时间</span>
              <span className="font-medium text-foreground">{appointment.date ? `${appointment.date} ${appointment.time}`.trim() : "待确认"}</span>
            </p>
            <p className="flex justify-between gap-2">
              <span>跟单人</span>
              <span className="font-medium text-foreground">{assign.owner}</span>
            </p>
          </div>
        </div>
        <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
          销售端仅显示银行简称；机构全称、信贷员联系方式仅内部作业可见。
        </p>
      </RailCard>

      <RailCard title="操作记录">
        <ol className="space-y-2.5">
          {order.timeline.length > 0 ? (
            order.timeline.slice(-4).map((item, index) => (
              <li key={`${item.at}-${index}`} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] text-foreground">{item.title}</p>
                  <p className="text-[12px] text-muted-foreground">{item.description || item.at}</p>
                </div>
              </li>
            ))
          ) : (
            <li className="text-[12px] text-muted-foreground">暂无操作记录</li>
          )}
        </ol>
      </RailCard>

      <OrderAttachmentsRail order={order} />

      <WarningBanner>
        合作银行、机构与信贷员来自银行名册实时数据；派单结果写入订单服务。
      </WarningBanner>
    </aside>
  );
}

function MiniStat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-[8px] bg-surface-raised px-2.5 py-2">
      <p className="text-[12px] text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-[13px] font-semibold", accent ? "text-primary-text" : "text-foreground")}>{value}</p>
    </div>
  );
}

function CheckRow({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-pill-green-ink" />
      ) : (
        <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-pill-amber-ink" />
      )}
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        <p className="text-[12px] text-muted-foreground">{hint}</p>
      </div>
    </li>
  );
}
