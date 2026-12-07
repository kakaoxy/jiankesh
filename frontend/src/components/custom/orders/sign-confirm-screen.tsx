"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, PencilLine, X } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Select } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  OrderLoadState,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel, calculateRebate, todayISO } from "@/lib/orders/presentation";
import {
  MISSING_CLIENT_NAME,
  fetchNextOrderNo,
  signConfirmRequest,
  toYuan,
  type ApiOrderSignConfirm,
} from "@/lib/orders/api";
import { isValidIdCard, isValidPhone, isOrderNo, orderNoMonth, yearMonthOf } from "@/lib/orders/order-no";
import { SIGN_SUPERVISIONS } from "@/lib/orders/options";
import { canPerform, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import { SignConfirmAside, SignConfirmDialog } from "@/components/custom/orders/sign-confirm-aside";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import { SignConfirmCostPanel } from "@/components/custom/orders/sign-confirm-cost-panel";
import {
  SignConfirmPolicyPanel,
  type SignPolicyForm,
} from "@/components/custom/orders/sign-confirm-policy-panel";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import { SignSuccess } from "@/components/custom/orders/sign-success";
import {
  CustomerInfoPanel,
  SERVER_FIELDS,
  SignInfoPanel,
  initialForm,
  type FieldErrors,
  type FormState,
} from "@/components/custom/orders/sign-confirm-panels";

export function SignConfirmScreen({
  orderKey,
  branches = [],
  officersError = false,
  stores = [],
  agents = [],
  salesOptions = [],
  identityError = false,
}: {
  orderKey: string;
  branches?: DispatchBranch[];
  officersError?: boolean;
  stores?: { id: number; name: string }[];
  agents?: { id: number; name: string; storeId: number }[];
  salesOptions?: { id: number; name: string }[];
  identityError?: boolean;
}) {
  const { status, order, error, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [draft, setDraft] = useState<{ key: string; form: FormState } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [selectedOfficerId, setSelectedOfficerId] = useState<string | null>(null);
  const [policyForm, setPolicyForm] = useState<SignPolicyForm>({
    side: "pri",
    pubSubsidy: false,
    stageApplied: false,
    specialApplied: false,
  });
  const [policyStatus, setPolicyStatus] = useState({ ready: false, hint: "请先读取销售政策" });

  const handlePolicyStatus = useCallback((next: { ready: boolean; hint: string }) => {
    setPolicyStatus(next);
  }, []);



  // 建议编号：进入页面或改签单日期时按后端最新编号生成；仅当编号为空或月份已变时覆盖。
  const savedOrderNo = order?.orderNo ?? "";
  const suggestionDate =
    (draft && order && draft.key === order.key ? draft.form.signDate : order?.signDate) ?? "";
  const suggestionMonth = yearMonthOf(suggestionDate);
  useEffect(() => {
    if (!suggestionDate || savedOrderNo) return;
    const controller = new AbortController();
    void fetchNextOrderNo(suggestionDate, controller.signal)
      .then((next) => {
        setDraft((current) => {
          if (!order) return current;
          const form = current && current.key === order.key ? current.form : initialForm(order);
          const currentNo = form.orderNo.trim();
          if (currentNo && orderNoMonth(currentNo) === suggestionMonth) return current;
          return { key: order.key, form: { ...form, orderNo: next } };
        });
        setErrors((current) => ({ ...current, orderNo: undefined }));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [suggestionDate, suggestionMonth, savedOrderNo, order]);

  if (status !== "ready" || !order) {
    return (
      <OrderLoadState
        status={status === "ready" ? "not_found" : status}
        error={error}
        onRetry={() => void refresh()}
        backHref="/orders"
      />
    );
  }

  const form = draft && draft.key === order.key ? draft.form : initialForm(order);
  const patch = (next: Partial<FormState>) =>
    setDraft({ key: order.key, form: { ...form, ...next } });
  const clearError = (key: keyof FieldErrors) =>
    setErrors((current) => ({ ...current, [key]: undefined }));
  function beginEdit() {
    if (!order) return;
    setSelectedBranchId(order.bankBranchId ? String(order.bankBranchId) : null);
    setSelectedOfficerId(order.officerId ? String(order.officerId) : null);
    const detail = order.salesPolicyDetail;
    setPolicyForm({
      side: detail?.side ?? "pri",
      pubSubsidy: detail?.pubSubsidy ?? false,
      stageApplied: detail?.stageValue !== null && detail?.stageValue !== undefined,
      specialApplied: detail?.specialValue !== null && detail?.specialValue !== undefined,
    });
    setPolicyStatus({ ready: false, hint: "正在读取该机构在签单日期的政策…" });
    setEditing(true);
  }

  function cancelEdit() {
    setDraft(null);
    setErrors({});
    setEditing(false);
  }

  const phase = orderPhase(order);
  const signed = Boolean(order.orderNo) && phase !== "sign" && phase !== "cancelled";
  const canSign = canPerform(order, "sign");
  const orderNo = order.orderNo ?? "提交后生成";
  const displayOrderNo = form.orderNo.trim() || "提交时按最新编号生成";
  const supervisionLabel = form.supervision || "待选择";
  const financeNo = order.financeOrderNo ?? "签单后生成";
  const policy = order.salesPolicy ?? "待补充";
  const rebate =
    order.salesPolicyDetail?.amount ?? calculateRebate(order.amount, order.salesPolicy);
  const costValue = form.costIncurred ? Number(form.costAmount) || 0 : 0;
  const contractValue = Number(form.contractAmount) || 0;
  const isCombo = form.loanMethod === "组合贷";
  const commercialValue = Number(form.commercialAmount) || 0;
  const fundValue = Number(form.fundAmount) || 0;
  const loanValue = isCombo ? commercialValue + fundValue : Number(form.loanAmount) || 0;
  const policyBaseValue = isCombo ? commercialValue : loanValue;
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const orderId = order.id;
  const bankBranchId = selectedBranchId ? Number(selectedBranchId) : (order.bankBranchId ?? null);
  const officerId = selectedOfficerId ? Number(selectedOfficerId) : (order.officerId ?? null);
  const selectedBranch = branches.find((item) => item.id === String(bankBranchId)) ?? null;
  const salesPolicy = order.salesPolicy ?? null;

  if (phase === "cancelled") {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">订单已取消</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {order.cancelReason ? `取消原因：${order.cancelReason}` : "该订单已取消，不能再进行签单确认。"}
        </p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  if (signed) {
    return (
      <SignSuccess
        order={order}
        orderNo={order.orderNo ?? orderNo}
        financeNo={financeNo}
        signDate={order.signDate ?? form.signDate}
        costIncurred={order.costIncurred ?? form.costIncurred}
        costValue={order.costAmount ?? costValue}
        address={order.address ?? form.address}
        supervision={order.supervision ?? form.supervision}
        agency={order.agency ?? form.agency}
        otherAgency={form.otherAgency}
        nextHref={canPerform(order, "register_approval") ? `/orders/${order.key}/approval` : `/orders/${order.key}`}
        nextLabel={canPerform(order, "register_approval") ? "下一步：登记审批" : "查看订单详情"}
      />
    );
  }

  if (phase !== "sign" || !canSign) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚未进入签单确认</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          当前订单处于「{phaseLabel(order)}」，请先完成派单或前往订单详情查看进度。
        </p>
        <Link
          href={`/orders/${order.key}`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          查看订单详情
        </Link>
      </div>
    );
  }

  function validate(): boolean {
    const next: FieldErrors = {};
    if (!form.signDate) next.date = "请选择签单日期";
    else if (form.signDate > todayISO()) next.date = "签单日期不得晚于今天";
    if (!form.address.trim()) next.address = "请填写签单地址";
    else if (form.address.trim().length < 2) next.address = "签单地址至少 2 个字";
    if (!form.contractAmount.trim() || !Number.isFinite(contractValue) || contractValue <= 0) {
      next.contractAmount = "合同价必须大于 0";
    }
    if (!form.loanMethod) next.loanMethod = "请选择贷款方式";
    if (!form.loanCount) next.loanCount = "请选择贷款套数";
    if (isCombo) {
      if (!form.commercialAmount.trim() || commercialValue <= 0) {
        next.commercialAmount = "组合贷商贷金额必须大于 0";
      }
      if (!form.fundAmount.trim() || fundValue <= 0) {
        next.fundAmount = "组合贷公积金金额必须大于 0";
      }
      if (contractValue > 0 && loanValue > contractValue) {
        next.commercialAmount = "商贷与公积金合计不能大于合同价";
      }
    } else if (!form.loanAmount.trim() || !Number.isFinite(loanValue) || loanValue <= 0) {
      next.loanAmount = "申请金额必须大于 0";
    } else if (contractValue > 0 && loanValue > contractValue) {
      next.loanAmount = "申请金额不能大于合同价";
    }
    const orderNoValue = form.orderNo.trim().toUpperCase();
    if (orderNoValue && !isOrderNo(orderNoValue)) {
      next.orderNo = "订单编号格式不正确，应为 JK+签单年月+至少 3 位序号";
    } else if (orderNoValue && orderNoMonth(orderNoValue) !== yearMonthOf(form.signDate)) {
      next.orderNo = "订单编号年月需与签单日期一致";
    }
    const name = form.clientName.trim();
    if (!name) next.clientName = "请填写主贷人姓名";
    else if (name.length < 2) next.clientName = "姓名至少 2 个字";
    else if (name.length > 50) next.clientName = "姓名不超过 50 个字";
    const phone = form.clientPhone.trim();
    if (phone && !isValidPhone(phone)) next.clientPhone = "请填写正确的手机号或固话";
    const idCard = form.clientIdCard.trim();
    if (idCard && !isValidIdCard(idCard)) {
      next.clientIdCard = "请填写 15/18 位身份证号（末位可为 X）";
    }
    if (!bankBranchId) next.bank = "请选择签单机构";
    if (!officerId) next.officer = "请选择信贷员";
    if (!policyStatus.ready) next.policy = policyStatus.hint || "请先选择可用的销售政策";
    if (!form.supervision) next.supervision = "请选择监管情况";
    if (form.costIncurred && costValue === 0) next.cost = "有支出时成本金额不能为 0";
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    if (needsAgency && form.agency === "其他机构" && !form.otherAgency.trim()) {
      next.agency = "请填写监管机构名称";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const focusId = next.date
        ? "sign-date"
        : next.address
          ? "sign-address"
            : next.contractAmount
              ? "sign-contract"
              : next.loanMethod
                ? "sign-loan-method"
                : next.loanCount
                  ? "sign-loan-count"
                  : next.commercialAmount
                    ? "sign-commercial"
                    : next.fundAmount
                      ? "sign-fund"
                      : next.loanAmount
                        ? "sign-loan-amount"
                    : next.orderNo
                      ? "sign-order-no"
                      : next.clientName
                ? "sign-client"
                : next.clientPhone
                  ? "sign-client-phone"
                  : next.clientIdCard
                    ? "sign-client-idcard"
                    : next.bank
                      ? "sign-bank"
                      : next.officer
                      ? "sign-officer"
                      : next.policy
                      ? "sign-policy"
                      : next.supervision
                      ? "sign-supervision"
                      : next.agency
                        ? form.agency === "其他机构"
                          ? "sign-agency-name"
                          : "sign-agency"
                        : "sign-cost";
      window.setTimeout(() => document.getElementById(focusId)?.focus(), 0);
      return false;
    }
    return true;
  }

  function openConfirm() {
    if (editing) return;
    if (validate()) setConfirmOpen(true);
  }

  async function confirmSign() {
    if (!form.loanMethod || !form.loanCount) return;
    if (!form.supervision) {
      setErrors((current) => ({ ...current, supervision: "请选择监管情况" }));
      window.setTimeout(() => document.getElementById("sign-supervision")?.focus(), 0);
      return;
    }
    const payload: ApiOrderSignConfirm = {
      order_no: form.orderNo.trim().toUpperCase() || null,
      sign_date: form.signDate,
      sign_address: form.address.trim(),
      contract_amount: toYuan(contractValue),
      loan_method: form.loanMethod,
      loan_amount: toYuan(loanValue),
      commercial_loan_amount: isCombo ? toYuan(commercialValue) : null,
      fund_loan_amount: isCombo ? toYuan(fundValue) : null,
      loan_count: form.loanCount,
      multi_child: form.multiChild,
      customer_name: form.clientName.trim(),
      customer_phone: form.clientPhone.trim() || null,
      customer_id_card: form.clientIdCard.trim().toUpperCase() || null,
      marriage: form.marriage || null,
      work_type: form.work || null,
      special_note: form.specialNote.trim() || null,
      bank_branch_id: bankBranchId,
      officer_id: officerId,
      sales_policy_side: policyForm.side,
      sales_pub_subsidy: policyForm.side === "pub" && policyForm.pubSubsidy,
      sales_stage_applied: policyForm.stageApplied,
      sales_special_applied: policyForm.specialApplied,
      sales_policy: salesPolicy,
      supervision: form.supervision,
      supervision_agency: needsAgency ? (form.agency === "其他机构" ? "其他" : (form.agency as "置业担保" | "同策")) : null,
      supervision_agency_name:
        needsAgency && form.agency === "其他机构" ? form.otherAgency.trim() : null,
      has_cost: form.costIncurred,
      cost_amount: form.costIncurred ? form.costAmount : "0",
      cost_note: form.costIncurred ? form.costNote || null : null,
    };
    const result = await run(() =>
      orderId ? signConfirmRequest(orderId, payload) : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setConfirmOpen(false);
      await refresh();
      toast({
        title: `签单确认已提交 · 订单编号 ${result.value.order_no ?? orderNo}`,
        description: "订单已成立，财务订单与政策快照已生成。",
      });
      return;
    }
    if (result.reason === "busy") return;
    setConfirmOpen(false);
    if (result.fieldErrors) {
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        const local = SERVER_FIELDS[field];
        if (local) mapped[local] = message;
      }
      setErrors(mapped);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="SIGNING · 签单确认"
        title="签单确认"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description={`${form.clientName || MISSING_CLIENT_NAME} · ${order.store || "签单门店未登记"} · ${order.bankShort || "银行未登记"}${order.branch ? ` ${order.branch}` : ""} · 预约 ${order.appointmentDate ? `${order.appointmentDate}${order.appointmentTime ? ` ${order.appointmentTime}` : ""}` : "未登记"}`}
        back={{ href: "/orders", label: "返回名册" }}
        actions={
          editing ? (
            <>
              <ActionButton variant="secondary" size="sm" onClick={cancelEdit} disabled={submitting}>
                <X aria-hidden="true" />
                取消
              </ActionButton>
              <ActionButton size="sm" onClick={() => setEditing(false)} disabled={submitting}>
                <Check aria-hidden="true" />
                完成修改
              </ActionButton>
            </>
          ) : (
            <ActionButton variant="secondary" size="sm" onClick={beginEdit} disabled={submitting}>
              <PencilLine aria-hidden="true" />
              修改
            </ActionButton>
          )
        }
      />

      <OrderStepper
        steps={[
          { label: "报单", hint: "预约已提交", state: "done" },
          { label: "派单", hint: "机构已分配", state: "done" },
          { label: "签单确认", hint: "待提交", state: "on" },
          { label: "贷款合同审批", hint: "待登记", state: "todo" },
          { label: "放款", hint: "待登记", state: "todo" },
          { label: "完结归档", hint: "待处理", state: "todo" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}

          <SignInfoPanel
            order={order}
            form={form}
            errors={errors}
            patch={patch}
            clearError={clearError}
            editable={editing}
            stores={stores}
            agents={agents}
            salesOptions={salesOptions}
            identityError={identityError}
          />

          <CustomerInfoPanel
            form={form}
            errors={errors}
            patch={patch}
            clearError={clearError}
            order={order}
            canUpload={canPerform(order, "upload_attachment")}
            onUploaded={() => {
              void refresh();
            }}
            editable={editing}
          />

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle
                index={3}
                title="签单机构"
                hint={editing ? "修改态可直接更换机构；换行后按新机构重新匹配政策" : "派单结果 · 点右上角「修改」可直接更换机构"}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-border bg-card p-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-[8px] bg-primary-soft text-[9px] font-semibold text-primary-text">
                    {selectedBranch?.shortName || order.bankShort || "—"}
                  </span>
                  <div>
                    <p className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                      {bankBranchLabel(
                        selectedBranch?.shortName || order.bankShort,
                        selectedBranch?.branch || order.branch,
                      )}
                      <Pill tone={editing ? "amber" : "green"}>{editing ? "修改中" : "已分配"}</Pill>
                    </p>
                    <p className="mt-0.5 text-[9px] text-muted-foreground">
                      {selectedBranch?.fullName || order.bankFull || "机构信息待补充"}
                    </p>
                  </div>
                </div>
                {editing ? (
                  <p className="text-[9px] text-muted-foreground">换行后信贷员需重新选择</p>
                ) : null}
              </div>
              {editing ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="签单机构" htmlFor="sign-bank" required error={errors.bank}>
                    <Select
                      id="sign-bank"
                      value={bankBranchId ? String(bankBranchId) : ""}
                      onChange={(event) => {
                        setSelectedBranchId(event.target.value || null);
                        setSelectedOfficerId(null);
                        setErrors((current) => ({ ...current, bank: undefined, officer: undefined }));
                      }}
                    >
                      <option value="">请选择支行</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {bankBranchLabel(branch.shortName, branch.branch)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="信贷员" htmlFor="sign-officer" required error={errors.officer}>
                    <Select
                      id="sign-officer"
                      value={selectedOfficerId ?? ""}
                      disabled={!selectedBranch}
                      onChange={(event) => {
                        setSelectedOfficerId(event.target.value || null);
                        setErrors((current) => ({ ...current, officer: undefined }));
                      }}
                    >
                      <option value="">{selectedBranch ? "请选择信贷员" : "请先选择支行"}</option>
                      {(selectedBranch?.officers ?? []).map((officer) => (
                        <option key={officer.id} value={officer.id}>
                          {officer.name}
                          {officer.phone ? ` · ${officer.phone}` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
              ) : null}
              {officersError ? (
                <WarningBanner>
                  机构或信贷员列表加载失败，暂时无法换行。可在银行配置页确认支行与信贷员状态后重试。
                </WarningBanner>
              ) : null}
              <InfoGrid
                columns={3}
                items={[
                  {
                    label: "信贷员",
                    value:
                      (selectedBranch?.officers ?? []).find((officer) => officer.id === String(officerId))?.name ??
                      order.officer ??
                      "未分配",
                  },
                  {
                    label: "信贷员电话",
                    value:
                      (selectedBranch?.officers ?? []).find((officer) => officer.id === String(officerId))?.phone ??
                      order.officerPhone ??
                      "—",
                  },
                  { label: "跟单人", value: order.owner || "未分配" },
                  { label: "接待人", value: order.receiver || "不指定" },
                  { label: "派单时间", value: order.updatedAt },
                ]}
              />
              <div className="border-t border-divider-users pt-4">
                {editing ? (
                  <SupervisionField
                    idPrefix="sign"
                    supervision={form.supervision}
                    agency={form.agency}
                    agencyName={form.otherAgency}
                    options={SIGN_SUPERVISIONS}
                    otherValue="其他机构"
                    error={{ supervision: errors.supervision, agency: errors.agency }}
                    required
                    onChange={(next) => {
                      patch({
                        ...(next.supervision !== undefined ? { supervision: next.supervision } : {}),
                        ...(next.agency !== undefined ? { agency: next.agency } : {}),
                        ...(next.agencyName !== undefined ? { otherAgency: next.agencyName } : {}),
                      });
                      setErrors((current) => ({
                        ...current,
                        supervision: undefined,
                        agency: undefined,
                      }));
                    }}
                    hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
                    emptyHint="不监管时不写入监管机构；财务订单仍保留监管情况字段，归档前需复核。"
                  />
                ) : (
                  <InfoGrid
                    columns={3}
                    items={[
                      { label: "监管情况", value: form.supervision || "待选择" },
                      { label: "监管机构", value: needsAgency ? (form.agency === "其他机构" ? form.otherAgency : form.agency) || "—" : "—" },
                    ]}
                  />
                )}
              </div>
            </div>
          </OrderPanel>

          <div id="sign-policy">
            <SignConfirmPolicyPanel
              key={`${bankBranchId ?? "none"}-${form.signDate}-${policyBaseValue.toFixed(2)}`}
              order={order}
              branchId={bankBranchId}
              policyDate={form.signDate}
              form={policyForm}
              editable={editing}
              baseAmountWan={policyBaseValue}
              error={errors.policy}
              onChange={(next) => {
                setPolicyForm((current) => ({ ...current, ...next }));
                setErrors((current) => ({ ...current, policy: undefined }));
              }}
              onStatus={handlePolicyStatus}
            />
          </div>

          <SignConfirmCostPanel
            form={form}
            errors={errors}
            patch={patch}
            clearError={clearError}
            editable={editing}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              提交后<strong className="font-semibold text-foreground">订单成立</strong>并生成编号与政策快照，签单信息将锁定。
            </p>
            <div className="flex gap-2">
              <ActionButton onClick={openConfirm} disabled={submitting || editing}>
                {editing ? "请先完成修改" : submitting ? "提交中…" : "提交并生成编号"}
              </ActionButton>
            </div>
          </div>
        </div>

        <SignConfirmAside
          order={order}
          orderNo={displayOrderNo}
          financeNo={financeNo}
          policy={policy}
          rebate={rebate}
          signDate={form.signDate}
          costIncurred={form.costIncurred}
          costValue={costValue}
          address={form.address}
          supervision={supervisionLabel}
          agency={needsAgency ? (form.agency === "其他机构" ? form.otherAgency : form.agency) : ""}
          loanAmount={loanValue}
          editable={editing && !order.orderNo}
        />
      </div>

      <SignConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        order={order}
        orderNo={displayOrderNo}
        signDate={form.signDate}
        clientName={form.clientName}
        costIncurred={form.costIncurred}
        costValue={costValue}
        onConfirm={confirmSign}
        submitting={submitting}
      />
    </div>
  );
}
