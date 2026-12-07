"use client";

import { useRef } from "react";
import { FileCheck2, PencilLine, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { InfoGrid, OrderPanel, SectionTitle } from "@/components/custom/orders/order-ui";
import { AGENCIES, MARRIAGES, WORK_TYPES } from "@/lib/orders/options";
import { MISSING_CLIENT_NAME } from "@/lib/orders/api";
import { formatWan, todayISO } from "@/lib/orders/presentation";
import type { Marriage, Order, Supervision, WorkType } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<
    | "date"
    | "time"
    | "address"
    | "orderNo"
    | "cost"
    | "agency"
    | "supervision"
    | "clientName"
    | "clientPhone"
    | "clientIdCard",
    string
  >
>;

export type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  orderNo: string;
  supervision: Supervision | "";
  agency: string;
  otherAgency: string;
  costIncurred: boolean;
  costAmount: string;
  costNote: string;
  clientName: string;
  clientPhone: string;
  clientIdCard: string;
  marriage: Marriage | "";
  work: WorkType | "";
  specialNote: string;
};

export const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  sign_date: "date",
  sign_time: "time",
  sign_address: "address",
  order_no: "orderNo",
  cost_amount: "cost",
  supervision: "supervision",
  supervision_agency: "agency",
  supervision_agency_name: "agency",
  customer_name: "clientName",
  customer_phone: "clientPhone",
  customer_id_card: "clientIdCard",
};

export function initialForm(order: Order): FormState {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  return {
    signDate: order.signDate ?? "",
    signTime: order.signTime ?? "",
    address: order.address ?? "",
    orderNo: order.orderNo ?? "",
    // 签单即成立，历史“暂不确定”视为未选，必须重新选择。
    supervision: order.supervision === "暂不确定" ? "" : (order.supervision ?? ""),
    agency: known || !savedAgency ? savedAgency : "其他机构",
    otherAgency: known ? "" : savedAgency,
    costIncurred: order.costIncurred ?? false,
    costAmount: order.costAmount ? String(order.costAmount) : "",
    costNote: order.costNote ?? "",
    clientName: order.clientName === MISSING_CLIENT_NAME ? "" : order.clientName,
    clientPhone: order.clientPhone,
    clientIdCard: order.clientIdCard,
    marriage: order.clientMarriage ?? "",
    work: order.clientWork ?? "",
    specialNote: order.specialNote ?? "",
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
        <SectionTitle index={1} title="签单信息" hint="带 * 为必填 · 日期不得早于报单、晚于今天" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="签单日期" htmlFor="sign-date" required error={errors.date}>
            <Input
              id="sign-date"
              type="date"
              value={form.signDate}
              min={order.createdOn || undefined}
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
          <Field
            label="订单编号"
            htmlFor="sign-order-no"
            required={false}
            error={errors.orderNo}
            description={
              form.signDate
                ? "系统建议值 · 可直接修改，提交后锁定"
                : "选择签单日期后自动带出建议值，也可直接输入"
            }
          >
            <div className="relative">
              <Input
                id="sign-order-no"
                value={form.orderNo}
                maxLength={20}
                spellCheck={false}
                className="pr-9 font-mono"
                placeholder="如 JK202612001"
                onChange={(event) => {
                  patch({ orderNo: event.target.value.toUpperCase() });
                  clearError("orderNo");
                }}
                aria-invalid={Boolean(errors.orderNo)}
              />
              <PencilLine
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
            </div>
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
            maxLength={200}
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
  form,
  errors,
  patch,
  clearError,
  uploading,
  onUpload,
}: {
  order: Order;
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
  uploading: boolean;
  onUpload: (file: File) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle
          index={2}
          title="客户信息"
          hint="报单未填时可在此补录 · 签单确认前可修正"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="主贷人姓名"
            htmlFor="sign-client"
            required
            error={errors.clientName}
            description="按证件填写；报单已填写时可更正"
          >
            <Input
              id="sign-client"
              value={form.clientName}
              onChange={(event) => {
                patch({ clientName: event.target.value });
                clearError("clientName");
              }}
              placeholder="按证件填写主贷人姓名"
              aria-invalid={Boolean(errors.clientName)}
            />
          </Field>
          <Field
            label="手机号码"
            htmlFor="sign-client-phone"
            error={errors.clientPhone}
            description="手机号或固话，可留空"
          >
            <Input
              id="sign-client-phone"
              inputMode="tel"
              value={form.clientPhone}
              maxLength={20}
              onChange={(event) => {
                patch({ clientPhone: event.target.value });
                clearError("clientPhone");
              }}
              placeholder="填写客户本人手机号"
              aria-invalid={Boolean(errors.clientPhone)}
            />
          </Field>
          <Field
            label="证件号码"
            htmlFor="sign-client-idcard"
            error={errors.clientIdCard}
            description="15/18 位身份证号（末位可为 X），可留空"
          >
            <Input
              id="sign-client-idcard"
              value={form.clientIdCard}
              maxLength={18}
              spellCheck={false}
              className="font-mono"
              onChange={(event) => {
                patch({ clientIdCard: event.target.value.toUpperCase() });
                clearError("clientIdCard");
              }}
              placeholder="按证件填写身份证号"
              aria-invalid={Boolean(errors.clientIdCard)}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="婚姻状况" htmlFor="sign-client-marriage">
              <Select
                id="sign-client-marriage"
                controlSize="form"
                value={form.marriage}
                onChange={(event) => patch({ marriage: event.target.value as Marriage | "" })}
              >
                <option value="">未填写</option>
                {MARRIAGES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="工作情况" htmlFor="sign-client-work">
              <Select
                id="sign-client-work"
                controlSize="form"
                value={form.work}
                onChange={(event) => patch({ work: event.target.value as WorkType | "" })}
              >
                <option value="">未填写</option>
                {WORK_TYPES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
        <Field
          label="特殊情况备注"
          htmlFor="sign-client-note"
          description={`最多 500 字 · ${form.specialNote.length}/500`}
        >
          <Textarea
            id="sign-client-note"
            rows={2}
            maxLength={500}
            value={form.specialNote}
            onChange={(event) => patch({ specialNote: event.target.value })}
            placeholder="如共借人、特殊审批要求等，便于跟单与审批核对"
          />
        </Field>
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
            <span className="text-muted-foreground">暂无附件，可直接上传</span>
          )}
          {(order.attachments?.length ?? 0) > 5 ? (
            <span className="text-muted-foreground">+{(order.attachments?.length ?? 0) - 5}</span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onUpload(file);
                event.target.value = "";
              }}
            />
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              <Upload aria-hidden="true" />
              {uploading ? "上传中…" : "上传附件"}
            </ActionButton>
          </div>
        </div>
        <p className="text-[9px] text-text-faint">
          支持 JPG/PNG/WebP/PDF，单文件 ≤10MB；上传后立即关联订单，并计入提交前检查。
        </p>
      </div>
    </OrderPanel>
  );
}
