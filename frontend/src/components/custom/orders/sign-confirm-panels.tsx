"use client";

import { PencilLine } from "lucide-react";

import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { InfoGrid, OrderPanel, SectionTitle, WarningBanner } from "@/components/custom/orders/order-ui";
import { OrderAttachmentSlots } from "@/components/custom/orders/order-attachment-slots";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import { AGENCIES, LOAN_COUNTS, LOAN_METHODS, MARRIAGES, WORK_TYPES } from "@/lib/orders/options";
import { MISSING_CLIENT_NAME } from "@/lib/orders/api";
import { formatWan, todayISO } from "@/lib/orders/presentation";
import type { LoanCount, LoanMethod, Marriage, Order, Supervision, WorkType } from "@/lib/orders/types";

export type FieldErrors = Partial<
  Record<
    | "date"
    | "address"
    | "orderNo"
    | "cost"
    | "agency"
    | "supervision"
    | "clientName"
    | "clientPhone"
    | "clientIdCard"
    | "contractAmount"
    | "loanMethod"
    | "loanCount"
    | "loanAmount"
    | "commercialAmount"
    | "fundAmount"
    | "policy"
    | "bank"
    | "officer"
    | "store"
    | "agent"
    | "sales",
    string
  >
>;

export type FormState = {
  signDate: string;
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
  contractAmount: string;
  loanMethod: LoanMethod | "";
  loanCount: LoanCount | "";
  loanAmount: string;
  commercialAmount: string;
  fundAmount: string;
  multiChild: boolean;
  storeId: number;
  agentId: number;
  salesId: number;
};

export const SERVER_FIELDS: Record<string, keyof FieldErrors> = {
  sign_date: "date",
  sign_address: "address",
  order_no: "orderNo",
  cost_amount: "cost",
  supervision: "supervision",
  supervision_agency: "agency",
  supervision_agency_name: "agency",
  customer_name: "clientName",
  customer_phone: "clientPhone",
  customer_id_card: "clientIdCard",
  contract_amount: "contractAmount",
  loan_method: "loanMethod",
  loan_count: "loanCount",
  loan_amount: "loanAmount",
  commercial_loan_amount: "commercialAmount",
  fund_loan_amount: "fundAmount",
};

export function initialForm(order: Order): FormState {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  return {
    signDate: order.signDate ?? "",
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
    contractAmount: order.contractAmount ? String(order.contractAmount) : "",
    loanMethod: order.loanMethod ?? "",
    loanCount: order.loanCount ?? "",
    loanAmount: order.amount ? String(order.amount) : "",
    commercialAmount: order.commercialAmount ? String(order.commercialAmount) : "",
    fundAmount: order.fundAmount ? String(order.fundAmount) : "",
    multiChild: order.multiChild ?? false,
    storeId: order.storeId ?? 0,
    agentId: order.agentId ?? 0,
    salesId: order.salesId ?? 0,
  };
}

export function SignInfoPanel({
  order,
  form,
  errors,
  patch,
  clearError,
  editable,
  stores = [],
  agents = [],
  salesOptions = [],
  identityError = false,
}: {
  order: Order;
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
  editable?: boolean;
  stores?: { id: number; name: string }[];
  agents?: { id: number; name: string; storeId: number }[];
  salesOptions?: { id: number; name: string }[];
  identityError?: boolean;
}) {
  const storeName = stores.find((store) => store.id === form.storeId)?.name ?? order.store;
  const agentName = agents.find((agent) => agent.id === form.agentId)?.name ?? order.agentName ?? "—";
  const salesName = salesOptions.find((option) => option.id === form.salesId)?.name ?? (order.sales || "—");
  if (!editable) {
    return (
      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={1} title="签单信息" hint="只读 · 点击右上角“修改”进入编辑" />
          <InfoGrid
            columns={3}
            items={[
              { label: "签单日期", value: form.signDate || "—" },
              { label: "签单门店", value: storeName || "—" },
              { label: "经纪人", value: agentName },
              { label: "订单编号", value: form.orderNo || "提交时生成" },
              { label: "签单地址", value: form.address || "—", full: true },
              { label: "销售人", value: salesName },
              { label: "贷款方式", value: form.loanMethod || "—" },
              { label: "贷款套数", value: form.loanCount || "—" },
              { label: "合同价", value: `${formatWan(Number(form.contractAmount))} 万` },
              {
                label: "申请金额",
                value:
                  form.loanMethod === "组合贷"
                    ? `商贷 ${formatWan(Number(form.commercialAmount))} 万 / 公积金 ${formatWan(Number(form.fundAmount))} 万（合计 ${formatWan(Number(form.commercialAmount) + Number(form.fundAmount))} 万）`
                    : `${formatWan(Number(form.loanAmount))} 万`,
              },
              {
                label: "首付比例",
                value: `${
                  Number(form.contractAmount) > 0
                    ? Math.round(((Number(form.contractAmount) - Number(form.loanAmount)) / Number(form.contractAmount)) * 100)
                    : 0
                }%`,
              },
            ]}
          />
        </div>
      </OrderPanel>
    );
  }
  return (
    <OrderPanel>
      <div className="flex flex-col gap-4">
        <SectionTitle index={1} title="签单信息" hint="带 * 为必填 · 签单日期不得晚于今天" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
          <Field label="签单门店" htmlFor="sign-store" error={errors.store} description="默认带出报单门店，修改态可更换">
            <Select
              id="sign-store"
              controlSize="form"
              value={form.storeId ? String(form.storeId) : ""}
              onChange={(event) => {
                patch({ storeId: Number(event.target.value) || 0, agentId: 0 });
                clearError("store");
                clearError("agent");
              }}
              aria-invalid={Boolean(errors.store)}
            >
              <option value="">未指定门店</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </Select>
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="经纪人" htmlFor="sign-agent" error={errors.agent} description="按所选门店筛选，可不指定">
            <Select
              id="sign-agent"
              controlSize="form"
              value={form.agentId ? String(form.agentId) : ""}
              onChange={(event) => {
                patch({ agentId: Number(event.target.value) || 0 });
                clearError("agent");
              }}
              aria-invalid={Boolean(errors.agent)}
            >
              <option value="">不指定经纪人</option>
              {agents
                .filter((agent) => !form.storeId || agent.storeId === form.storeId)
                .map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="销售人" htmlFor="sign-sales" error={errors.sales} description="默认报单销售，修改后按新销售人归属">
            <Select
              id="sign-sales"
              controlSize="form"
              value={form.salesId ? String(form.salesId) : ""}
              onChange={(event) => {
                patch({ salesId: Number(event.target.value) || 0 });
                clearError("sales");
              }}
              aria-invalid={Boolean(errors.sales)}
            >
              <option value="">未指定销售人</option>
              {salesOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {identityError ? (
          <WarningBanner>门店、经纪人或销售人列表加载失败，暂不能修改归属信息；可先完成其他修改。</WarningBanner>
        ) : null}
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

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Field label="合同价（万元）" htmlFor="sign-contract" required error={errors.contractAmount}>
            <Input
              id="sign-contract"
              type="number"
              min={0}
              step={1}
              value={form.contractAmount}
              onChange={(event) => {
                patch({ contractAmount: event.target.value });
                clearError("contractAmount");
              }}
              aria-invalid={Boolean(errors.contractAmount)}
            />
          </Field>
          <Field label="贷款方式" htmlFor="sign-loan-method" required error={errors.loanMethod}>
            <Select
              id="sign-loan-method"
              controlSize="form"
              value={form.loanMethod}
              onChange={(event) => {
                patch({ loanMethod: event.target.value as LoanMethod | "" });
                clearError("loanMethod");
              }}
              aria-invalid={Boolean(errors.loanMethod)}
            >
              <option value="">请选择</option>
              {LOAN_METHODS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="贷款套数" htmlFor="sign-loan-count" required error={errors.loanCount}>
            <Select
              id="sign-loan-count"
              controlSize="form"
              value={form.loanCount}
              onChange={(event) => {
                patch({ loanCount: event.target.value as LoanCount | "" });
                clearError("loanCount");
              }}
              aria-invalid={Boolean(errors.loanCount)}
            >
              <option value="">请选择</option>
              {LOAN_COUNTS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          {form.loanMethod === "组合贷" ? (
            <>
              <Field label="商贷金额（万元）" htmlFor="sign-commercial" required error={errors.commercialAmount}>
                <Input
                  id="sign-commercial"
                  type="number"
                  min={0}
                  step={1}
                  value={form.commercialAmount}
                  onChange={(event) => {
                    patch({ commercialAmount: event.target.value });
                    clearError("commercialAmount");
                  }}
                  aria-invalid={Boolean(errors.commercialAmount)}
                />
              </Field>
              <Field label="公积金金额（万元）" htmlFor="sign-fund" required error={errors.fundAmount}>
                <Input
                  id="sign-fund"
                  type="number"
                  min={0}
                  step={1}
                  value={form.fundAmount}
                  onChange={(event) => {
                    patch({ fundAmount: event.target.value });
                    clearError("fundAmount");
                  }}
                  aria-invalid={Boolean(errors.fundAmount)}
                />
              </Field>
              <p className="text-[10px] text-muted-foreground sm:col-span-2">
                合计 {formatWan(Number(form.commercialAmount || 0) + Number(form.fundAmount || 0))} 万，自动生成申请总额
              </p>
            </>
          ) : (
            <Field label="申请金额（万元）" htmlFor="sign-loan-amount" required error={errors.loanAmount}>
              <Input
                id="sign-loan-amount"
                type="number"
                min={0}
                step={1}
                value={form.loanAmount}
                onChange={(event) => {
                  patch({ loanAmount: event.target.value });
                  clearError("loanAmount");
                }}
                aria-invalid={Boolean(errors.loanAmount)}
              />
            </Field>
          )}
          <Field label="是否多孩家庭" htmlFor="sign-multi-child" description="影响公积金贷款额度，可按实际调整">
            <Select
              id="sign-multi-child"
              controlSize="form"
              value={form.multiChild ? "true" : "false"}
              onChange={(event) => patch({ multiChild: event.target.value === "true" })}
            >
              <option value="false">否</option>
              <option value="true">是</option>
            </Select>
          </Field>
        </div>

      </div>
    </OrderPanel>
  );
}

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));
const SIGN_SLOTS = ATTACHMENT_CATEGORIES.sign.map((category) => ({
  stage: "sign" as const,
  category,
}));

export function CustomerInfoPanel({
  form,
  errors,
  patch,
  clearError,
  order,
  canUpload,
  onUploaded,
  editable,
}: {
  form: FormState;
  errors: FieldErrors;
  patch: (next: Partial<FormState>) => void;
  clearError: (key: keyof FieldErrors) => void;
  order: Order;
  canUpload: boolean;
  onUploaded: () => void;
  editable?: boolean;
}) {
  const attachments = (
    <div className="border-t border-divider-users pt-4">
      <p className="mb-3 text-[9px] font-medium tracking-[0.06em] text-muted-foreground">客户资料</p>
      <OrderAttachmentSlots
        orderId={order.id}
        attachments={order.attachments}
        groups={[
          { title: "报单资料（可补充）", slots: REPORT_SLOTS },
          { title: "签单资料", slots: SIGN_SLOTS },
        ]}
        canUpload={canUpload}
        onUploaded={onUploaded}
        hint="支持 JPG/PNG/WebP/PDF，单文件不超过 10MB；报单阶段资料可在此补充。"
      />
    </div>
  );
  if (!editable) {
    return (
      <OrderPanel>
        <div className="flex flex-col gap-4">
          <SectionTitle index={2} title="客户信息" hint="只读 · 点击右上角“修改”进入编辑" />
          <InfoGrid
            columns={3}
            items={[
              { label: "主贷人姓名", value: form.clientName || "—" },
              { label: "手机号码", value: form.clientPhone || "—" },
              { label: "证件号码", value: form.clientIdCard || "—" },
              { label: "婚姻状况", value: form.marriage || "—" },
              { label: "工作情况", value: form.work || "—" },
              { label: "特殊情况备注", value: form.specialNote || "—", full: true },
            ]}
          />
          {attachments}
        </div>
      </OrderPanel>
    );
  }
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
        {attachments}
      </div>
    </OrderPanel>
  );
}
