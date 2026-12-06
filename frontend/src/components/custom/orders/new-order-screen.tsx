"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, Info } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";
import { LOAN_METHODS, WORK_TYPES } from "@/lib/orders/options";
import { formatWan } from "@/lib/orders/presentation";
import { createOrder, mapApiOrder, toYuan, type ApiOrderCreate } from "@/lib/orders/api";
import { useSubmission } from "@/lib/orders/use-submission";
import { FormSection, NewOrderAside, NewOrderSuccess, Segment } from "@/components/custom/orders/new-order-parts";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import type { LoanCount, LoanMethod, Marriage, Order, Supervision, WorkType } from "@/lib/orders/types";

const MARRIAGES: Marriage[] = ["已婚", "未婚", "离异"];

type StoreOption = {
  id: number;
  name: string;
  district: string | null;
  address: string | null;
};

type AgentOption = {
  id: number;
  store_id: number;
  name: string;
  phone: string;
};

type SalesOption = {
  id: number;
  name: string;
};

type BankOption = {
  id: number;
  short_name: string;
};

type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  storeId: number | null;
  agentId: number | null;
  salesId: number | null;
  contractAmount: string;
  amount: string;
  loanMethod: LoanMethod | "";
  loanCount: LoanCount | "";
  multiChild: boolean;
  intentBankId: string;
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage | "";
  work: WorkType | "";
  supervision: Supervision;
  agency: string;
  remark: string;
};

const INITIAL_FORM: FormState = {
  signDate: "",
  signTime: "",
  address: "",
  storeId: null,
  agentId: null,
  salesId: null,
  contractAmount: "",
  amount: "",
  loanMethod: "",
  loanCount: "",
  multiChild: false,
  intentBankId: "",
  clientName: "",
  clientIdCard: "",
  clientPhone: "",
  marriage: "",
  work: "",
  supervision: "暂不确定",
  agency: "",
  remark: "",
};

type FieldErrors = Partial<Record<keyof FormState, string>>;

export function NewOrderScreen({
  salesId,
  salesName,
  salesPeople,
  salesOptionsFailed = false,
  stores,
  agents,
  banks,
  bankOptionsFailed = false,
  lookupFailed = false,
}: {
  salesId: number;
  salesName: string;
  salesPeople: SalesOption[];
  salesOptionsFailed?: boolean;
  stores: StoreOption[];
  agents: AgentOption[];
  banks: BankOption[];
  bankOptionsFailed?: boolean;
  lookupFailed?: boolean;
}) {
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [form, setForm] = useState<FormState>({ ...INITIAL_FORM, salesId });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState<Order | null>(null);

  const storeAgents = form.storeId === null ? [] : agents.filter((item) => item.store_id === form.storeId);
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const store = stores.find((item) => item.id === form.storeId);
  const selectedAgent = agents.find((item) => item.id === form.agentId) ?? null;
  const selectedSales = salesPeople.find((item) => item.id === form.salesId);
  const selectedBank = banks.find((item) => String(item.id) === form.intentBankId);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function changeStore(value: string) {
    const storeId = Number(value) || null;
    const nextStore = stores.find((item) => item.id === storeId);
    const firstAgent = agents.find((item) => item.store_id === storeId);
    setForm((current) => ({
      ...current,
      storeId,
      agentId: firstAgent?.id ?? null,
      address: current.address.trim() === "" ? (nextStore?.address ?? "") : current.address,
    }));
    setErrors((current) => ({ ...current, storeId: undefined, agentId: undefined }));
  }

  function changeAgent(value: string) {
    const agentId = Number(value) || null;
    setForm((current) => ({ ...current, agentId }));
    setErrors((current) => ({ ...current, agentId: undefined }));
  }

  async function submit() {
    const next: FieldErrors = {};
    const contractAmount = Number(form.contractAmount);
    const loanAmount = Number(form.amount);
    if (!form.storeId) next.storeId = "请选择报单门店";
    if (!form.agentId) next.agentId = "请选择对接经纪人";
    if (!form.salesId) next.salesId = "请选择销售人";
    if (!form.signDate) next.signDate = "请填写签单日期";
    if (!form.signTime) next.signTime = "请填写签单时间";
    if (!form.address.trim()) next.address = "请填写签单地址";
    if (!form.contractAmount.trim()) next.contractAmount = "请填写合同价";
    else if (!Number.isFinite(contractAmount) || contractAmount <= 0) next.contractAmount = "合同价必须大于 0";
    if (!form.amount.trim()) next.amount = "请填写贷款金额";
    else if (!Number.isFinite(loanAmount) || loanAmount <= 0) next.amount = "贷款金额必须大于 0";
    if (!form.loanMethod) next.loanMethod = "请选择贷款方式";
    if (!form.loanCount) next.loanCount = "请选择贷款套数";
    if (!form.clientName.trim()) next.clientName = "请填写主贷人姓名";
    if (!form.clientIdCard.trim()) next.clientIdCard = "请填写证件号码";
    else if (!/^\d{17}[\dXx]$/.test(form.clientIdCard.trim())) next.clientIdCard = "请填写 18 位身份证号（末位可为 X）";
    if (!form.clientPhone.trim()) next.clientPhone = "请填写手机号";
    else if (!/^1\d{10}$/.test(form.clientPhone.trim())) next.clientPhone = "请填写 11 位手机号";
    if (!form.marriage) next.marriage = "请选择婚姻状况";
    if (!form.work) next.work = "请选择工作性质";
    if (!next.contractAmount && !next.amount && loanAmount > contractAmount) {
      next.amount = "贷款金额不能超过合同价";
    }
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      toast({ title: "还有必填项未完成", description: "请按表单提示补充后再提交。", variant: "error" });
      return;
    }

    const agent = agents.find((item) => item.id === form.agentId);
    const payload: ApiOrderCreate = {
      appointment_date: form.signDate,
      appointment_time: form.signTime,
      appointment_address: form.address.trim(),
      sales_id: form.salesId,
      customer_name: form.clientName.trim(),
      customer_phone: form.clientPhone.trim(),
      customer_id_card: form.clientIdCard.trim().toUpperCase(),
      marriage: form.marriage as Marriage,
      work_type: form.work as WorkType,
      special_note: form.remark.trim() || null,
      store_id: form.storeId,
      store_name: store?.name ?? null,
      agent_id: form.agentId,
      agent_name: agent?.name ?? null,
      contract_amount: toYuan(contractAmount),
      loan_method: form.loanMethod as LoanMethod,
      loan_amount: toYuan(loanAmount),
      loan_count: form.loanCount as LoanCount,
      multi_child: form.multiChild,
      intention_bank_id: form.intentBankId ? Number(form.intentBankId) : null,
      merchant_policy: null,
      supervision: form.supervision,
      supervision_agency: needsAgency ? (form.agency as "置业担保" | "同策") : null,
      supervision_agency_name: null,
    };
    const result = await run(async () => mapApiOrder(await createOrder(payload)));
    if (result.ok) {
      setSubmitted(result.value);
      toast({ title: "报单已提交", description: `预约单 ${result.value.appointmentNo ?? result.value.key} 已生成，等待派单。` });
      return;
    }
    if (result.reason === "busy") return;
    const mapped: FieldErrors = {};
    for (const [field, message] of Object.entries(result.fieldErrors ?? {})) {
      if (field === "customer_name") mapped.clientName = message;
      else if (field === "customer_phone") mapped.clientPhone = message;
      else if (field === "customer_id_card") mapped.clientIdCard = message;
      else if (field === "contract_amount") mapped.contractAmount = message;
      else if (field === "loan_amount") mapped.amount = message;
      else if (field === "appointment_date") mapped.signDate = message;
      else if (field === "appointment_time") mapped.signTime = message;
      else if (field === "appointment_address") mapped.address = message;
      else if (field === "store_id") mapped.storeId = message;
      else if (field === "agent_id") mapped.agentId = message;
      else if (field === "sales_id") mapped.salesId = message;
      else if (field === "marriage") mapped.marriage = message;
      else if (field === "work_type") mapped.work = message;
      else if (field === "loan_method") mapped.loanMethod = message;
      else if (field === "loan_count") mapped.loanCount = message;
      else if (field === "supervision") mapped.supervision = message;
      else if (field === "supervision_agency") mapped.agency = message;
    }
    setErrors(mapped);
  }

  function reset() {
    setForm({ ...INITIAL_FORM, salesId });
    setErrors({});
    setSubmitted(null);
  }

  if (submitted) {
    return <NewOrderSuccess submitted={submitted} intentBank={selectedBank?.short_name ?? ""} onReset={reset} />;
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/sales/orders" className="mb-3 inline-flex h-7 items-center gap-1 rounded-[6px] pr-2 text-[10px] font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus">
          <ChevronLeft aria-hidden="true" className="size-3.5" />
          我的订单
        </Link>
        <p className="text-[9px] font-semibold tracking-[0.18em] text-primary-text uppercase">NEW REPORT · 报单</p>
        <div className="mt-2 flex flex-wrap items-center gap-2.5">
          <h1 className="text-[25px] leading-none font-semibold tracking-[-0.02em] text-foreground">新建报单</h1>
          <span className="inline-flex h-[21px] items-center gap-1 rounded-full bg-[#fdf3df] px-2 text-[9px] font-medium text-[#8a5300]">
            <span className="size-1 rounded-full bg-current" />预约单 · 未生成编号
          </span>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {selectedSales?.name ?? salesName} · {store?.name ?? "门店待选择"} · 提交后 2 小时内联系客户
        </p>
      </div>

      <div className="flex items-center gap-0 overflow-x-auto rounded-[9px] border border-border bg-card px-3.5 py-2">
        {["提交报单", "分配签单银行", "签单确认", "审批与业务确认", "放款与完结"].map((label, index) => (
          <div key={label} className="flex min-w-0 flex-1 items-center gap-2">
            <div className="flex min-w-[100px] items-start gap-1.5">
              <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[8px] font-semibold", index === 0 ? "bg-primary text-white" : "bg-secondary text-muted-foreground")}>
                {index + 1}
              </span>
              <span className={cn("text-[9.5px] leading-tight", index === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {label}
                <span className="mt-0.5 block text-[8px] font-normal text-muted-foreground">{index === 0 ? "进行中" : "待处理"}</span>
              </span>
            </div>
            {index < 4 ? <span className="h-px min-w-3 flex-1 bg-border" /> : null}
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3.5">
          {submitError ? (
            <p className="rounded-[7px] border border-primary-border bg-[#fff9f8] px-3 py-2 text-[10px] leading-[1.55] text-[#990000]">
              {submitError}
            </p>
          ) : null}
          <FormSection index={1} title="签单基础" hint="预约信息与销售归属">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="预计签单日期" htmlFor="new-sign-date" required error={errors.signDate}>
                <Input id="new-sign-date" type="date" value={form.signDate} onChange={(event) => update("signDate", event.target.value)} aria-invalid={Boolean(errors.signDate)} />
              </Field>
              <Field label="预计签单时间" htmlFor="new-sign-time" required error={errors.signTime}>
                <Input id="new-sign-time" type="time" value={form.signTime} onChange={(event) => update("signTime", event.target.value)} aria-invalid={Boolean(errors.signTime)} />
              </Field>
            </div>
            <Field label="签单地址" htmlFor="new-address" required error={errors.address}>
              <Input id="new-address" value={form.address} onChange={(event) => update("address", event.target.value)} placeholder="填写物业地址或签约地址" aria-invalid={Boolean(errors.address)} />
            </Field>
            {lookupFailed ? (
              <p className="rounded-[7px] border border-status-danger/30 bg-status-danger/5 px-3 py-2 text-[10px] text-status-danger">
                商户门店/经纪人数据加载失败，暂不能提交报单，请刷新后重试。
              </p>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="报单门店" htmlFor="new-store" required error={errors.storeId}>
                <Select id="new-store" controlSize="form" value={form.storeId ?? ""} onChange={(event) => changeStore(event.target.value)} aria-invalid={Boolean(errors.storeId)}>
                  <option value="">请选择门店</option>
                  {stores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
              <Field
                label="销售人"
                htmlFor="new-sales"
                required
                error={errors.salesId}
                description={salesOptionsFailed ? "员工列表加载失败，仅可选择本人" : "默认本人，可选择其他有报单权限的员工"}
              >
                <Select
                  id="new-sales"
                  controlSize="form"
                  value={form.salesId ?? ""}
                  onChange={(event) => update("salesId", Number(event.target.value) || null)}
                  aria-invalid={Boolean(errors.salesId)}
                >
                  {salesPeople.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="对接经纪人" htmlFor="new-agent" description="按门店联动" required error={errors.agentId}>
                <Select id="new-agent" controlSize="form" value={form.agentId ?? ""} onChange={(event) => changeAgent(event.target.value)} aria-invalid={Boolean(errors.agentId)}>
                  <option value="">{form.storeId === null ? "请先选择门店" : "请选择经纪人"}</option>
                  {storeAgents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
              <Field label="对接人电话" htmlFor="new-agent-phone" description="随经纪人档案自动更新">
                <Input id="new-agent-phone" value={selectedAgent?.phone ?? ""} placeholder={form.agentId ? "经纪人未维护电话" : "选择经纪人后带出"} readOnly aria-readonly />
              </Field>
            </div>
          </FormSection>

          <FormSection index={2} title="按揭需求" hint="金额为万元">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="合同价（万元）" htmlFor="new-contract" required error={errors.contractAmount}>
                <div className="flex items-stretch">
                  <Input id="new-contract" type="number" min={0} value={form.contractAmount} onChange={(event) => update("contractAmount", event.target.value)} className="rounded-r-none" aria-invalid={Boolean(errors.contractAmount)} />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">万</span>
                </div>
              </Field>
              <Field label="贷款金额（万元）" htmlFor="new-amount" required error={errors.amount}>
                <div className="flex items-stretch">
                  <Input id="new-amount" type="number" min={0} value={form.amount} onChange={(event) => update("amount", event.target.value)} className="rounded-r-none" aria-invalid={Boolean(errors.amount)} />
                  <span className="flex items-center rounded-r-[6px] border border-l-0 border-input bg-secondary px-3 text-[11px] text-muted-foreground">万</span>
                </div>
              </Field>
            </div>
            <div className="flex items-center justify-between gap-2 rounded-[8px] bg-[#fbf9f7] px-3 py-2 text-[10px]">
              <span className="text-muted-foreground">首付测算</span>
              <span className="font-semibold text-foreground">
                {formatWan(Math.max(0, Number(form.contractAmount) - Number(form.amount)))} 万 ·{" "}
                {Number(form.contractAmount) > 0 ? (((Number(form.contractAmount) - Number(form.amount)) / Number(form.contractAmount)) * 100).toFixed(1) : "0.0"}%
              </span>
            </div>
            <p className="flex items-start gap-1.5 text-[9px] text-muted-foreground">
              <Info aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
              首付 = 合同价 − 贷款金额，最终首付比例与可贷金额以银行审批为准。
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">贷款方式</p>
                <Segment options={LOAN_METHODS} value={form.loanMethod} onChange={(value) => update("loanMethod", value as LoanMethod)} />
                {errors.loanMethod ? <p className="mt-1 text-[9px] text-status-danger">{errors.loanMethod}</p> : null}
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">贷款套数</p>
                <Segment options={["首套", "二套"]} value={form.loanCount} onChange={(value) => update("loanCount", value as LoanCount)} />
                {errors.loanCount ? <p className="mt-1 text-[9px] text-status-danger">{errors.loanCount}</p> : null}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">多孩家庭</p>
                <Segment options={["是", "否"]} value={form.multiChild ? "是" : "否"} onChange={(value) => update("multiChild", value === "是")} />
              </div>
              <Field
                label="意向银行"
                htmlFor="new-intent"
                description={bankOptionsFailed ? "银行库加载失败，刷新页面重试；可先留空" : "选填 · 来自启用中的合作银行，最终以派单为准"}
              >
                <Select
                  id="new-intent"
                  controlSize="form"
                  value={form.intentBankId}
                  onChange={(event) => update("intentBankId", event.target.value)}
                  disabled={bankOptionsFailed}
                >
                  <option value="">
                    {bankOptionsFailed ? "银行库加载失败" : banks.length ? "请选择银行" : "暂无可选银行"}
                  </option>
                  {banks.map((item) => <option key={item.id} value={item.id}>{item.short_name}</option>)}
                </Select>
              </Field>
            </div>
            <SupervisionField
              idPrefix="new"
              supervision={form.supervision}
              agency={form.agency}
              allowOther={false}
              error={{ supervision: errors.supervision, agency: errors.agency }}
              onChange={(patch) => {
                setForm((current) => ({
                  ...current,
                  ...(patch.supervision !== undefined ? { supervision: patch.supervision } : {}),
                  ...(patch.agency !== undefined ? { agency: patch.agency } : {}),
                }));
                setErrors((current) => ({
                  ...current,
                  ...(patch.supervision !== undefined ? { supervision: undefined } : {}),
                  ...(patch.agency !== undefined ? { agency: undefined } : {}),
                }));
              }}
              hint="监管情况可在签单确认前补充；选择「纯监管」或「带押过户」后需指定监管机构。"
            />
          </FormSection>

          <FormSection index={3} title="客户信息" hint="按证件信息填写">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="主贷人姓名" htmlFor="new-client" required error={errors.clientName}>
                <Input id="new-client" value={form.clientName} onChange={(event) => update("clientName", event.target.value)} aria-invalid={Boolean(errors.clientName)} />
              </Field>
              <Field label="证件号码" htmlFor="new-idcard" required error={errors.clientIdCard}>
                <Input id="new-idcard" value={form.clientIdCard} onChange={(event) => update("clientIdCard", event.target.value)} placeholder="310***********0000" aria-invalid={Boolean(errors.clientIdCard)} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="手机号" htmlFor="new-phone" required error={errors.clientPhone}>
                <Input id="new-phone" value={form.clientPhone} onChange={(event) => update("clientPhone", event.target.value)} placeholder="139****0000" aria-invalid={Boolean(errors.clientPhone)} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="婚姻状况" htmlFor="new-marriage" required error={errors.marriage}>
                  <Select id="new-marriage" controlSize="form" value={form.marriage} onChange={(event) => update("marriage", event.target.value as Marriage)} aria-invalid={Boolean(errors.marriage)}>
                    <option value="">请选择</option>
                    {MARRIAGES.map((item) => <option key={item} value={item}>{item}</option>)}
                  </Select>
                </Field>
                <Field label="工作性质" htmlFor="new-work" required error={errors.work}>
                  <Select id="new-work" controlSize="form" value={form.work} onChange={(event) => update("work", event.target.value as WorkType)} aria-invalid={Boolean(errors.work)}>
                    <option value="">请选择</option>
                    {WORK_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
                  </Select>
                </Field>
              </div>
            </div>
          </FormSection>

          <FormSection index={4} title="备注" hint="选填">
            <Field label="特殊情况备注" htmlFor="new-remark" description={`选填 · ${form.remark.length}/200`}>
              <Textarea id="new-remark" maxLength={200} rows={3} value={form.remark} onChange={(event) => update("remark", event.target.value)} placeholder="例如：客户希望周末签约，或需要提前准备特定材料。" />
            </Field>
          </FormSection>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">提交后生成预约单，不生成正式订单编号；签单确认后才生成。</p>
            <ActionButton onClick={submit} disabled={submitting || lookupFailed}>
              {submitting ? "提交中…" : "提交报单"}
            </ActionButton>
          </div>
        </div>

        <NewOrderAside
          form={{
            clientName: form.clientName,
            contractAmount: form.contractAmount,
            amount: form.amount,
            loanMethod: form.loanMethod,
            loanCount: form.loanCount,
            intentBank: selectedBank?.short_name ?? "",
            supervision: form.supervision,
          }}
          storeName={store?.name ?? ""}
          salesName={selectedSales?.name ?? salesName}
        />
      </div>
    </div>
  );
}
