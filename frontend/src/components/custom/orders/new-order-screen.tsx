"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Info, Upload } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, Select, Textarea } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import { cn } from "@/lib/utils";
import { AGENTS, INTENT_BANKS, LOAN_METHODS, SALES_PEOPLE, SIGN_TIMES, STORES, SUPERVISIONS, WORK_TYPES } from "@/lib/orders/options";
import { bankName, formatWan } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import { FormSection, InlineAdd, NewOrderAside, NewOrderSuccess, Segment } from "@/components/custom/orders/new-order-parts";
import type { LoanCount, LoanMethod, Marriage, Order, Supervision, WorkType } from "@/lib/orders/types";

const DOCS = ["身份证", "户口本", "婚姻证明", "收入证明", "房产证"];
const MARRIAGES: Marriage[] = ["已婚", "未婚", "离异"];

type FormState = {
  signDate: string;
  signTime: string;
  address: string;
  store: string;
  sales: string;
  agent: string;
  contactPhone: string;
  contractAmount: string;
  amount: string;
  loanMethod: LoanMethod;
  loanCount: LoanCount;
  multiChild: boolean;
  intentBank: string;
  clientName: string;
  clientIdCard: string;
  clientPhone: string;
  marriage: Marriage;
  work: WorkType;
  docs: string[];
  supervision: Supervision;
  agency: string;
  remark: string;
};

const INITIAL_FORM: FormState = {
  signDate: "2026-12-05",
  signTime: "14:30",
  address: "浦东新区锦绣路 800 弄 12 号 1602",
  store: "陆家嘴门店",
  sales: "沈嘉禾",
  agent: "王*敏",
  contactPhone: "021-6288 3300",
  contractAmount: "620",
  amount: "480",
  loanMethod: "商贷",
  loanCount: "二套",
  multiChild: false,
  intentBank: "招商",
  clientName: "周*婷",
  clientIdCard: "310***********6420",
  clientPhone: "139****7712",
  marriage: "已婚",
  work: "上班族",
  docs: ["身份证", "户口本", "婚姻证明"],
  supervision: "暂不确定",
  agency: "置业担保",
  remark: "",
};

type FieldErrors = Partial<Record<keyof FormState | "loan", string>>;

export function NewOrderScreen({ salesName, storeName }: { salesName: string; storeName: string }) {
  const { addAppointment } = useOrderStore();
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>({ ...INITIAL_FORM, sales: salesName });
  const [stores, setStores] = useState(STORES);
  const [agents, setAgents] = useState(AGENTS);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState<Order | null>(null);

  const [storeAdding, setStoreAdding] = useState(false);
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreAddress, setNewStoreAddress] = useState("");
  const [storeError, setStoreError] = useState("");

  const [agentAdding, setAgentAdding] = useState(false);
  const [newAgentName, setNewAgentName] = useState("");
  const [newAgentPhone, setNewAgentPhone] = useState("");
  const [agentError, setAgentError] = useState("");

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function changeStore(name: string) {
    const store = stores.find((item) => item.name === name);
    const firstAgent = agents[name]?.[0];
    setForm((current) => ({
      ...current,
      store: name,
      agent: firstAgent?.name ?? "",
      contactPhone: firstAgent?.phone ?? "",
    }));
    setErrors((current) => ({ ...current, store: undefined }));
    void store;
  }

  function changeAgent(name: string) {
    const agent = agents[form.store]?.find((item) => item.name === name);
    setForm((current) => ({ ...current, agent: name, contactPhone: agent?.phone ?? current.contactPhone }));
  }

  function createStore() {
    if (!newStoreName.trim()) {
      setStoreError("请输入门店名称");
      return;
    }
    if (stores.some((item) => item.name === newStoreName.trim())) {
      setStoreError("门店已存在");
      return;
    }
    const name = newStoreName.trim();
    setStores((current) => [...current, { name, district: "浦东新区" }]);
    setAgents((current) => ({ ...current, [name]: [] }));
    setForm((current) => ({ ...current, store: name, agent: "", contactPhone: "" }));
    setStoreAdding(false);
    setNewStoreName("");
    setNewStoreAddress("");
    setStoreError("");
    toast({ title: "门店已新增并选中", description: `${name} · 仅保存在本机演示数据` });
  }

  function createAgent() {
    if (!newAgentName.trim() || !newAgentPhone.trim()) {
      setAgentError("姓名与手机号必填");
      return;
    }
    const name = newAgentName.trim();
    setAgents((current) => ({
      ...current,
      [form.store]: [...(current[form.store] ?? []), { name, phone: newAgentPhone.trim() }],
    }));
    setForm((current) => ({ ...current, agent: name, contactPhone: newAgentPhone.trim() }));
    setAgentAdding(false);
    setNewAgentName("");
    setNewAgentPhone("");
    setAgentError("");
    toast({ title: "经纪人已新增并选中", description: "仅保存在本机演示数据，未写入商户模块。" });
  }

  function toggleDoc(doc: string) {
    setForm((current) => ({
      ...current,
      docs: current.docs.includes(doc) ? current.docs.filter((item) => item !== doc) : [...current.docs, doc],
    }));
  }

  async function submit() {
    const next: FieldErrors = {};
    if (!form.signDate) next.signDate = "请填写签单日期";
    if (!form.address.trim()) next.address = "请填写签单地址";
    if (!form.contractAmount) next.contractAmount = "请填写合同价";
    if (!form.amount) next.amount = "请填写贷款金额";
    if (!form.clientName.trim()) next.clientName = "请填写主贷人姓名";
    if (!form.clientIdCard.trim()) next.clientIdCard = "请填写证件号码";
    if (!form.clientPhone.trim()) next.clientPhone = "请填写 11 位手机号";
    if (Number(form.amount) > Number(form.contractAmount)) next.amount = "贷款金额不能超过合同价";
    if (!/^1\d{10}$/.test(form.clientPhone) && form.clientPhone.includes("*") === false) next.clientPhone = "请填写 11 位手机号";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      toast({ title: "还有必填项未完成", description: "请按表单提示补充后再提交。", variant: "error" });
      return;
    }

    const store = stores.find((item) => item.name === form.store);
    const created = await addAppointment({
      clientName: form.clientName,
      clientPhone: form.clientPhone,
      clientIdCard: form.clientIdCard,
      clientMarriage: form.marriage,
      clientWork: form.work,
      store: form.store,
      district: store?.district ?? "浦东新区",
      sales: form.sales,
      loanMethod: form.loanMethod,
      loanCount: form.loanCount,
      contractAmount: Number(form.contractAmount),
      amount: Number(form.amount),
      intentBank: form.intentBank,
      supervision: form.supervision,
      agency: form.supervision === "纯监管" || form.supervision === "带押过户" ? form.agency : undefined,
      address: form.address,
      appointmentDate: form.signDate,
      appointmentTime: form.signTime,
      contactName: form.agent || form.sales,
      contactPhone: form.contactPhone,
      docs: form.docs.length,
      remark: form.remark,
    });
    setSubmitted(created);
    toast({ title: "报单已提交", description: `预约单 ${created.appointmentNo ?? created.key} 已生成，等待派单。` });
  }

  function reset() {
    setForm({ ...INITIAL_FORM, sales: salesName, store: form.store, agent: agents[form.store]?.[0]?.name ?? "", contactPhone: agents[form.store]?.[0]?.phone ?? "" });
    setErrors({});
    setSubmitted(null);
    setDocsReset();
  }

  function setDocsReset() {
    setForm((current) => ({ ...current, docs: ["身份证", "户口本", "婚姻证明"] }));
  }

  if (submitted) {
    return <NewOrderSuccess submitted={submitted} intentBank={form.intentBank} onReset={reset} />;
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
          {salesName} · {storeName} · 提交后 2 小时内联系客户 · 资料齐全可加快派单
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
          <FormSection index={1} title="签单基础" hint="预约信息与销售归属">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="预计签单日期" htmlFor="new-sign-date" required error={errors.signDate}>
                <Input id="new-sign-date" type="date" value={form.signDate} onChange={(event) => update("signDate", event.target.value)} aria-invalid={Boolean(errors.signDate)} />
              </Field>
              <Field label="预计签单时间" htmlFor="new-sign-time" required>
                <Select id="new-sign-time" controlSize="form" value={form.signTime} onChange={(event) => update("signTime", event.target.value)}>
                  {SIGN_TIMES.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="签单地址" htmlFor="new-address" required error={errors.address}>
              <Input id="new-address" value={form.address} onChange={(event) => update("address", event.target.value)} placeholder="填写物业地址或签约地址" aria-invalid={Boolean(errors.address)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="报单门店" htmlFor="new-store" required>
                <Select
                  id="new-store"
                  controlSize="form"
                  value={form.store}
                  onChange={(event) => {
                    if (event.target.value === "__add__") setStoreAdding(true);
                    else changeStore(event.target.value);
                  }}
                >
                  {stores.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                  <option value="__add__">＋ 新增门店…</option>
                </Select>
              </Field>
              <Field label="销售人" htmlFor="new-sales" required>
                <Select id="new-sales" controlSize="form" value={form.sales} onChange={(event) => update("sales", event.target.value)}>
                  {[salesName, ...SALES_PEOPLE.filter((item) => item !== salesName)].map((item) => (
                    <option key={item} value={item}>{item === salesName ? `${item}（本人）` : item}</option>
                  ))}
                </Select>
              </Field>
            </div>

            {storeAdding ? (
              <InlineAdd
                title="新增门店"
                fields={
                  <>
                    <Input aria-label="门店名称" value={newStoreName} onChange={(event) => { setNewStoreName(event.target.value); setStoreError(""); }} placeholder="门店名称 *" />
                    <Input aria-label="门店地址" value={newStoreAddress} onChange={(event) => setNewStoreAddress(event.target.value)} placeholder="门店地址（选填）" />
                  </>
                }
                error={storeError}
                onCancel={() => { setStoreAdding(false); setNewStoreName(""); setNewStoreAddress(""); setStoreError(""); }}
                onConfirm={createStore}
                confirmText="创建并选中"
              />
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="对接经纪人" htmlFor="new-agent" description="按门店联动">
                <Select
                  id="new-agent"
                  controlSize="form"
                  value={form.agent}
                  onChange={(event) => {
                    if (event.target.value === "__add__") setAgentAdding(true);
                    else changeAgent(event.target.value);
                  }}
                >
                  {(agents[form.store] ?? []).map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                  <option value="__add__">＋ 新增经纪人…</option>
                </Select>
              </Field>
              <Field label="对接人电话" htmlFor="new-agent-phone" description="自动带出 · 可修改">
                <Input id="new-agent-phone" value={form.contactPhone} onChange={(event) => update("contactPhone", event.target.value)} />
              </Field>
            </div>

            {agentAdding ? (
              <InlineAdd
                title="新增经纪人"
                fields={
                  <>
                    <Input aria-label="经纪人姓名" value={newAgentName} onChange={(event) => { setNewAgentName(event.target.value); setAgentError(""); }} placeholder="姓名 *" />
                    <Input aria-label="经纪人手机号" value={newAgentPhone} onChange={(event) => { setNewAgentPhone(event.target.value); setAgentError(""); }} placeholder="手机号 *" />
                  </>
                }
                error={agentError}
                onCancel={() => { setAgentAdding(false); setNewAgentName(""); setNewAgentPhone(""); setAgentError(""); }}
                onConfirm={createAgent}
                confirmText="创建并选中"
              />
            ) : null}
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
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">贷款套数</p>
                <Segment options={["首套", "二套"]} value={form.loanCount} onChange={(value) => update("loanCount", value as LoanCount)} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-foreground">多孩家庭</p>
                <Segment options={["是", "否"]} value={form.multiChild ? "是" : "否"} onChange={(value) => update("multiChild", value === "是")} />
              </div>
              <Field label="意向银行" htmlFor="new-intent" description="仅简称 · 最终以派单为准">
                <Select id="new-intent" controlSize="form" value={form.intentBank} onChange={(event) => update("intentBank", event.target.value)}>
                  {INTENT_BANKS.map((item) => <option key={item} value={item}>{item === "暂不确定" ? "暂不确定" : bankName(item)}</option>)}
                </Select>
              </Field>
            </div>
          </FormSection>

          <FormSection index={3} title="客户信息" hint="演示数据已脱敏">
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
                <Field label="婚姻状况" htmlFor="new-marriage">
                  <Select id="new-marriage" controlSize="form" value={form.marriage} onChange={(event) => update("marriage", event.target.value as Marriage)}>
                    {MARRIAGES.map((item) => <option key={item} value={item}>{item}</option>)}
                  </Select>
                </Field>
                <Field label="工作性质" htmlFor="new-work">
                  <Select id="new-work" controlSize="form" value={form.work} onChange={(event) => update("work", event.target.value as WorkType)}>
                    {WORK_TYPES.map((item) => <option key={item} value={item}>{item}</option>)}
                  </Select>
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-foreground">资料上传</p>
                <span className="text-[9px] text-muted-foreground">已上传 {form.docs.length}/5 · 选填</span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {DOCS.map((doc) => {
                  const uploaded = form.docs.includes(doc);
                  return (
                    <button
                      key={doc}
                      type="button"
                      onClick={() => toggleDoc(doc)}
                      aria-pressed={uploaded}
                      className={cn(
                        "flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-[7px] border border-dashed px-2 py-2 text-[9px] focus-visible:outline-2 focus-visible:outline-primary-focus",
                        uploaded ? "border-[#b8e6c9] bg-[#f7fdf9] text-[#016630]" : "border-border-strong bg-card text-muted-foreground hover:border-primary-border hover:text-primary-text",
                      )}
                    >
                      <span className={cn("flex size-6 items-center justify-center rounded-full", uploaded ? "bg-[#e7f8ec]" : "bg-secondary")}>
                        {uploaded ? <Check aria-hidden="true" className="size-3.5" /> : <Upload aria-hidden="true" className="size-3" />}
                      </span>
                      <span>{doc}</span>
                      <span className="text-[8px]">{uploaded ? "已上传" : "点击上传"}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[8.5px] text-muted-foreground">演示环境仅切换状态，不上传真实文件；正式环境资料走对象存储。</p>
            </div>
          </FormSection>

          <FormSection index={4} title="监管与备注" hint="选填">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-foreground">监管情况</p>
              <Segment options={SUPERVISIONS} value={form.supervision} onChange={(value) => update("supervision", value as Supervision)} />
              {form.supervision === "纯监管" || form.supervision === "带押过户" ? (
                <div className="mt-2.5 max-w-[240px]">
                  <Field label="监管机构" htmlFor="new-agency">
                    <Select id="new-agency" controlSize="form" value={form.agency} onChange={(event) => update("agency", event.target.value)}>
                      <option value="置业担保">置业担保</option>
                      <option value="同策">同策</option>
                    </Select>
                  </Field>
                </div>
              ) : null}
            </div>
            <Field label="特殊情况备注" htmlFor="new-remark" description={`选填 · ${form.remark.length}/200`}>
              <Textarea id="new-remark" maxLength={200} rows={3} value={form.remark} onChange={(event) => update("remark", event.target.value)} placeholder="例如：客户希望周末签约，或需要提前准备特定材料。" />
            </Field>
          </FormSection>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">提交后生成预约单，不生成正式订单编号；签单确认后才生成。</p>
            <div className="flex gap-2">
              <ActionButton variant="secondary" onClick={() => toast({ title: "草稿已保存（演示）", description: "草稿仅保存在本机浏览器。" })}>
                保存草稿
              </ActionButton>
              <ActionButton onClick={submit}>提交报单</ActionButton>
            </div>
          </div>
        </div>

        <NewOrderAside form={form} submitted={Boolean(submitted)} />
      </div>
    </div>
  );
}
