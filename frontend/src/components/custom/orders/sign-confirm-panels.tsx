"use client";

import { FileCheck2 } from "lucide-react";

import { Field, Input } from "@/components/custom/form-controls";
import { InfoGrid, OrderPanel, SectionTitle } from "@/components/custom/orders/order-ui";
import { AGENCIES } from "@/lib/orders/options";
import { MISSING_CLIENT_NAME } from "@/lib/orders/api";
import { formatWan, todayISO } from "@/lib/orders/presentation";
import type { Order, Supervision } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<"date" | "time" | "address" | "cost" | "agency" | "clientName", string>
>;

export type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  supervision: Supervision;
  agency: string;
  otherAgency: string;
  costIncurred: boolean;
  costAmount: string;
  costNote: string;
  clientName: string;
};

export const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  sign_date: "date",
  sign_time: "time",
  sign_address: "address",
  cost_amount: "cost",
  supervision: "agency",
  supervision_agency: "agency",
  supervision_agency_name: "agency",
  customer_name: "clientName",
};

export function initialForm(order: Order): FormState {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  return {
    signDate: order.signDate ?? "",
    signTime: order.signTime ?? "",
    address: order.address ?? "",
    supervision: order.supervision ?? "暂不确定",
    agency: known || !savedAgency ? savedAgency : "其他机构",
    otherAgency: known ? "" : savedAgency,
    costIncurred: order.costIncurred ?? false,
    costAmount: order.costAmount ? String(order.costAmount) : "",
    costNote: order.costNote ?? "",
    clientName: order.clientName === MISSING_CLIENT_NAME ? "" : order.clientName,
  };
}

export function SignInfoPanel({
  order,
  form,
  errors,
  patch,
  clearError,
}: {
  order: Order;
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
}) {
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle index={1} title="签单信息" hint="带 * 为必填 · 日期不得晚于今天" />
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="签单日期" htmlFor="sign-date" required error={errors.date}>
            <Input
              id="sign-date"
              type="date"
              value={form.signDate}
              max={todayISO()}
              onChange={(event) => {
                patch({ signDate: event.target.value });
                clearError("date");
              }}
              aria-invalid={Boolean(errors.date)}
            />
          </Field>
          <Field label="签单时间" htmlFor="sign-time" required error={errors.time}>
            <Input
              id="sign-time"
              type="time"
              value={form.signTime}
              onChange={(event) => {
                patch({ signTime: event.target.value });
                clearError("time");
              }}
              aria-invalid={Boolean(errors.time)}
            />
          </Field>
          <Field label="报单门店" htmlFor="sign-store" description="来自报单 · 只读">
            <Input id="sign-store" value={order.store} readOnly />
          </Field>
        </div>
        <Field label="签单地址" htmlFor="sign-address" required error={errors.address}>
          <Input
            id="sign-address"
            value={form.address}
            onChange={(event) => {
              patch({ address: event.target.value });
              clearError("address");
            }}
            placeholder="填写本次签约的详细地址"
            aria-invalid={Boolean(errors.address)}
          />
        </Field>

        <div className="rounded-[8px] bg-[#fbf9f7] px-3.5 py-3">
          <InfoGrid
            columns={3}
            items={[
              { label: "销售人", value: order.sales },
              { label: "贷款方式", value: order.loanMethod ?? "—" },
              { label: "贷款套数", value: order.loanCount ?? "—" },
              { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
              { label: "申请金额", value: `${formatWan(order.amount)} 万` },
              {
                label: "首付比例",
                value: `${Math.round(((order.contractAmount - order.amount) / order.contractAmount) * 100)}%`,
              },
            ]}
          />
        </div>
      </div>
    </OrderPanel>
  );
}

export function CustomerInfoPanel({
  order,
  clientName,
  error,
  onClientNameChange,
}: {
  order: Order;
  clientName: string;
  error?: string;
  onClientNameChange: (value: string) => void;
}) {
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle index={2} title="客户信息" hint="报单未填时可在此补录 · 其余按权限脱敏" />
        <Field
          label="主贷人姓名"
          htmlFor="sign-client"
          required
          error={error}
          description="签单确认前必填；报单已填写时可在此更正"
        >
          <Input
            id="sign-client"
            value={clientName}
            onChange={(event) => onClientNameChange(event.target.value)}
            placeholder="按证件填写主贷人姓名"
            aria-invalid={Boolean(error)}
          />
        </Field>
        <div className="grid gap-3 rounded-[8px] bg-[#fbf9f7] p-3.5 sm:grid-cols-2 xl:grid-cols-3">
          <div>
            <p className="text-[9px] text-muted-foreground">证件号码</p>
            <p className="mt-1 font-mono text-[11px] text-foreground">{order.clientIdCard || "—"}</p>
          </div>
          <div>
            <p className="text-[9px] text-muted-foreground">婚姻 / 工作</p>
            <p className="mt-1 text-[11px] text-foreground">
              {order.clientMarriage ?? "—"} · {order.clientWork ?? "—"}
            </p>
          </div>
          <div>
            <p className="text-[9px] text-muted-foreground">手机号码</p>
            <p className="mt-1 font-mono text-[11px] text-foreground">{order.clientPhone || "—"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <FileCheck2 aria-hidden="true" className="size-3.5 text-[#059669]" />
          <span className="font-semibold text-foreground">附件 {order.attachments?.length ?? 0} 份</span>
          {(order.attachments ?? []).length > 0 ? (
            (order.attachments ?? []).slice(0, 5).map((item) => (
              <span
                key={item.id}
                className="rounded-[4px] border border-[#b8e6c9] bg-[#e7f8ec] px-1.5 py-0.5 text-[8.5px] text-[#016630]"
              >
                {item.fileName}
              </span>
            ))
          ) : (
            <span className="text-muted-foreground">暂无附件，可在订单详情补充</span>
          )}
        </div>
      </div>
    </OrderPanel>
  );
}
