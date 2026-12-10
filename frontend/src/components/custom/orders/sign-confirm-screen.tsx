"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { ActionButton } from "@/components/custom/action-button";
import { useToast } from "@/components/custom/toast";
import {
  OrderLoadState,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { todayISO } from "@/lib/orders/presentation";
import { fetchNextOrderNo, signConfirmRequest } from "@/lib/orders/api";
import { isValidIdCard, isValidPhone, isOrderNo, orderNoMonth, yearMonthOf } from "@/lib/orders/order-no";
import { canPerform, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import { SignConfirmAside, SignConfirmDialog } from "@/components/custom/orders/sign-confirm-aside";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
import { SignConfirmBasicPanel } from "@/components/custom/orders/sign-confirm-basic-panel";
import { SignConfirmLoanPanel } from "@/components/custom/orders/sign-confirm-loan-panel";
import { SignConfirmCustomerPanel } from "@/components/custom/orders/sign-confirm-customer-panel";
import { SignConfirmInstitutionPanel } from "@/components/custom/orders/sign-confirm-institution-panel";
import { SignConfirmPolicyCostPanel } from "@/components/custom/orders/sign-confirm-policy-cost-panel";
import { SignSuccess } from "@/components/custom/orders/sign-success";
import type { AgentOption, StoreOption } from "@/lib/orders/store-options";
import {
  BLOCK_ORDER,
  FIELD_BLOCK,
  FIELD_FOCUS,
  SERVER_FIELDS,
  firstIncompleteBlock,
  initialForm,
  type EditBlock,
  type FieldErrors,
  type SignFormState,
  type SignPolicyForm,
  type SignPolicyStatus,
} from "@/lib/orders/sign-form";
import { buildSignConfirmPayload } from "@/lib/orders/sign-payload";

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
  stores?: StoreOption[];
  agents?: AgentOption[];
  salesOptions?: { id: number; name: string }[];
  identityError?: boolean;
}) {
  const { status, order, error, refresh } = useOrderDetail(orderKey);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();
  const [draft, setDraft] = useState<{ key: string; form: SignFormState } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<EditBlock | null>(null);
  const [snapshot, setSnapshot] = useState<{
    form: SignFormState;
    branchId: number | null;
    officerId: number | null;
    policyForm: SignPolicyForm;
    // 由“缺必填自动展开”的区块完成后，继续展开下一块缺填区块。
    chain: boolean;
  } | null>(null);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [selectedOfficerId, setSelectedOfficerId] = useState<string | null>(null);
  const [policyForm, setPolicyForm] = useState<SignPolicyForm>({
    side: "pri",
    pubSubsidy: false,
    stageApplied: false,
    specialApplied: false,
  });
  const [policyStatus, setPolicyStatus] = useState<SignPolicyStatus>({ ready: false, hint: "请先读取销售政策" });
  const initializedKey = useRef<string | null>(null);

  const handlePolicyStatus = useCallback((next: SignPolicyStatus) => {
    setPolicyStatus(next);
  }, []);

  const updatePolicy = useCallback((next: Partial<SignPolicyForm>) => {
    setPolicyForm((current) => ({ ...current, ...next }));
    setErrors((current) => ({ ...current, policy: undefined }));
  }, []);

  const savedOrderNo = order?.orderNo ?? "";
  const suggestionDate =
    (draft && order && draft.key === order.key ? draft.form.signDate : order?.signDate) ?? "";
  const suggestionMonth = yearMonthOf(suggestionDate);

  // 建议编号：进入页面或改签单日期时按后端最新编号生成；仅当编号为空或月份已变时覆盖。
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

  // 机构与政策初始值只在切换订单时重置；签单资料上传后的 refresh 不覆盖用户修改。
  useEffect(() => {
    if (!order || initializedKey.current === order.key) return;
    initializedKey.current = order.key;
    setSelectedBranchId(order.bankBranchId ? String(order.bankBranchId) : null);
    setSelectedOfficerId(order.officerId ? String(order.officerId) : null);
    const detail = order.salesPolicyDetail;
    const nextPolicyForm: SignPolicyForm = {
      side: detail?.side ?? "pri",
      pubSubsidy: detail?.pubSubsidy ?? false,
      stageApplied: detail?.stageValue !== null && detail?.stageValue !== undefined,
      specialApplied: detail?.specialValue !== null && detail?.specialValue !== undefined,
    };
    setPolicyForm(nextPolicyForm);
    // 有必填项缺失时先展开最靠前的区块，减少“只读态不知道先补什么”的困惑。
    const branchId = order.bankBranchId ?? null;
    const officerId = order.officerId ?? null;
    const initial = initialForm(order);
    const incomplete = firstIncompleteBlock(initial, { branchId, officerId });
    if (incomplete) {
      // 等本次渲染提交后再展开，避免在 effect 体内同步级联 setState。
      queueMicrotask(() => {
        setSnapshot({ form: initial, branchId, officerId, policyForm: nextPolicyForm, chain: true });
        setEditingBlock(incomplete);
      });
    }
  }, [order]);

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

  const currentOrder = order;
  const form = draft && draft.key === currentOrder.key ? draft.form : initialForm(currentOrder);
  const patch = (next: Partial<SignFormState>) =>
    setDraft({ key: currentOrder.key, form: { ...form, ...next } });
  const clearError = (key: keyof FieldErrors) =>
    setErrors((current) => ({ ...current, [key]: undefined }));

  const phase = orderPhase(currentOrder);
  const signed = Boolean(currentOrder.orderNo) && phase !== "sign" && phase !== "cancelled";
  const canSign = canPerform(currentOrder, "sign");
  const orderNo = currentOrder.orderNo ?? "提交后生成";
  const displayOrderNo = form.orderNo.trim() || "提交时按最新编号生成";
  const supervisionLabel = form.supervision || "待选择";
  const financeNo = currentOrder.financeOrderNo ?? "签单后生成";
  const policy = currentOrder.salesPolicy ?? "待补充";
  const costValue = form.costIncurred ? Number(form.costAmount) || 0 : 0;
  const contractValue = Number(form.contractAmount) || 0;
  const isCombo = form.loanMethod === "组合贷";
  const commercialValue = Number(form.commercialAmount) || 0;
  const fundValue = Number(form.fundAmount) || 0;
  const loanValue = isCombo ? commercialValue + fundValue : Number(form.loanAmount) || 0;
  const signCommercialValue = isCombo
    ? commercialValue
    : form.loanMethod === "商贷"
      ? loanValue
      : form.loanMethod === "公积金"
        ? 0
        : undefined;
  const signFundValue = isCombo
    ? fundValue
    : form.loanMethod === "公积金"
      ? loanValue
      : form.loanMethod === "商贷"
        ? 0
        : undefined;
  const nonComboAmountLabel =
    form.loanMethod === "商贷"
      ? "商贷金额"
      : form.loanMethod === "公积金"
        ? "公积金金额"
        : "申请金额";
  // 销售政策以商贷金额为基数；纯公积金没有商贷金额，基数按 0（政策合计为 0）。
  const policyBaseValue = form.loanMethod === "公积金" ? 0 : isCombo ? commercialValue : loanValue;
  // 028：返佣取签单锁定的销售政策合计；草稿态用政策面板实时金额，未解析时回退锁定值。
  const policyTotal = currentOrder.salesPolicyDetail?.amount ?? 0;
  const needsAgency = form.supervision === "纯监管" || form.supervision === "带押过户";
  const orderId = currentOrder.id;
  const bankBranchId = selectedBranchId ? Number(selectedBranchId) : (currentOrder.bankBranchId ?? null);
  // 换机构后旧机构的信贷员已失效：不能回退到订单原信贷员，否则校验通过但提交必被 40424 拒绝。
  const branchChanged = bankBranchId !== (currentOrder.bankBranchId ?? null);
  const officerId = selectedOfficerId
    ? Number(selectedOfficerId)
    : branchChanged
      ? null
      : (currentOrder.officerId ?? null);
  const salesPolicy = currentOrder.salesPolicy ?? null;
  const policyEditing = editingBlock !== null;

  function focusField(key: keyof FieldErrors) {
    const id = FIELD_FOCUS[key];
    if (!id) return;
    window.setTimeout(() => document.getElementById(id)?.focus(), 60);
  }

  function openErrorBlock(next: FieldErrors) {
    const first = (Object.keys(FIELD_FOCUS) as (keyof FieldErrors)[]).find((key) => next[key]);
    if (!first) return;
    const block = FIELD_BLOCK[first];
    if (editingBlock !== block) {
      beginBlock(block);
    }
    focusField(first);
  }

  function blockErrors(block: EditBlock): FieldErrors {
    const next: FieldErrors = {};
    if (block === "basic") {
      if (!form.signDate) next.date = "请选择签单日期";
      else if (form.signDate > todayISO()) next.date = "签单日期不得晚于今天";
      if (!form.address.trim()) next.address = "请填写签单地址";
      else if (form.address.trim().length < 2) next.address = "签单地址至少 2 个字";
      if (!form.propertyAddress.trim()) next.propertyAddress = "请填写物业地址";
      else if (form.propertyAddress.trim().length < 2) {
        next.propertyAddress = "物业地址至少 2 个字";
      }
      if (!form.storeId) next.store = "请选择签单门店";
      if (!form.salesId) next.sales = "请选择销售人";
      const orderNoValue = form.orderNo.trim().toUpperCase();
      if (orderNoValue && !isOrderNo(orderNoValue)) {
        next.orderNo = "订单编号格式不正确，应为 JK+签单年月+至少 3 位序号";
      } else if (orderNoValue && orderNoMonth(orderNoValue) !== yearMonthOf(form.signDate)) {
        next.orderNo = "订单编号年月需与签单日期一致";
      }
    }
    if (block === "loan") {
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
        next.loanAmount = `${nonComboAmountLabel}必须大于 0`;
      } else if (contractValue > 0 && loanValue > contractValue) {
        next.loanAmount = `${nonComboAmountLabel}不能大于合同价`;
      }
    }
    if (block === "customer") {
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
    }
    if (block === "institution") {
      if (!bankBranchId) next.bank = "请选择签单机构";
      if (!officerId) next.officer = "请选择信贷员";
      if (!form.supervision) next.supervision = "请选择监管情况";
      if (needsAgency && !form.agency) next.agency = "请选择监管机构";
      if (needsAgency && form.agency === "其他机构" && !form.otherAgency.trim()) {
        next.agency = "请填写监管机构名称";
      }
    }
    if (block === "policy" && form.costIncurred && costValue === 0) {
      next.cost = "有支出时成本金额不能为 0";
    }
    return next;
  }

  function beginBlock(block: EditBlock) {
    if (editingBlock) return;
    // 手动打开“本来就不缺必填”的区块时不做连续补填，避免完成一次无关修改后被带走。
    const chain = Object.keys(blockErrors(block)).length > 0;
    setSnapshot({ form, branchId: bankBranchId, officerId, policyForm, chain });
    setEditingBlock(block);
  }

  function cancelBlock() {
    if (!snapshot) return;
    setDraft({ key: currentOrder.key, form: snapshot.form });
    setSelectedBranchId(snapshot.branchId === null ? null : String(snapshot.branchId));
    setSelectedOfficerId(snapshot.officerId === null ? null : String(snapshot.officerId));
    setPolicyForm(snapshot.policyForm);
    setErrors({});
    setSnapshot(null);
    setEditingBlock(null);
  }

  // 「完成」先校验本区块：必填/格式/组合贷金额不通过时留在编辑态并聚焦首个错误，
  // 避免用户以为已经填完、提交时才发现缺失。
  function saveBlock() {
    if (!editingBlock) return;
    const next = blockErrors(editingBlock);
    setErrors((current) => ({ ...current, ...next }));
    if (Object.keys(next).length > 0) {
      const first = (Object.keys(next) as (keyof FieldErrors)[]).find((key) => next[key]);
      if (first) focusField(first);
      return;
    }
    // 自动展开的缺填区块完成后，继续打开后面最近的一个缺填区块，形成连续补填；
    // 手动打开且本无缺填的区块完成时不跳转。
    const following = snapshot?.chain
      ? firstIncompleteBlock(form, { branchId: bankBranchId, officerId }, { after: editingBlock })
      : null;
    if (following) {
      setSnapshot({ form, branchId: bankBranchId, officerId, policyForm, chain: true });
      setEditingBlock(following);
      return;
    }
    setSnapshot(null);
    setEditingBlock(null);
  }

  function validate(): boolean {
    const next: FieldErrors = {};
    for (const block of BLOCK_ORDER) {
      Object.assign(next, blockErrors(block));
    }
    if (!policyStatus.ready) next.policy = policyStatus.hint || "请先选择可用的销售政策";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      openErrorBlock(next);
      return false;
    }
    return true;
  }

  function beginSign() {
    if (editingBlock) return;
    if (!validate()) return;
    setConfirmOpen(true);
  }

  async function confirmSign() {
    if (!currentOrder.id) {
      toast({ title: "无法提交", description: "订单内部编号缺失，请刷新后重试。" });
      return;
    }
    if (!form.loanMethod || !form.loanCount) {
      toast({ title: "请先补全按揭需求", description: "贷款方式与贷款套数必填。" });
      return;
    }
    const payload = buildSignConfirmPayload({
      order: currentOrder,
      form,
      bankBranchId,
      officerId,
      policyForm,
      salesPolicy,
      contractValue,
      loanValue,
      commercialValue,
      fundValue,
      isCombo,
      needsAgency,
    });
    const result = await run(() =>
      orderId
        ? signConfirmRequest(orderId, payload)
        : Promise.reject(new Error("订单缺少内部编号，请刷新后重试。")),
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
    if (result.reason === "busy") {
      toast({ title: "正在提交，请稍候" });
      return;
    }
    setConfirmOpen(false);
    if (result.fieldErrors) {
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        const local = SERVER_FIELDS[field];
        if (local) mapped[local] = message;
      }
      setErrors(mapped);
      if (Object.keys(mapped).length > 0) {
        openErrorBlock(mapped);
        return;
      }
    }
    // 40931（订单编号冲突）等非字段错误此前只写页面顶部横幅，弹窗关闭后容易被当成“没反应”。
    toast({
      title: "签单确认未提交",
      description: result.message || "请稍后重试，或刷新页面后再提交。",
    });
  }

  if (phase === "cancelled") {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">订单已取消</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          {currentOrder.cancelReason ? `取消原因：${currentOrder.cancelReason}` : "该订单已取消，不能再进行签单确认。"}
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
        order={currentOrder}
        orderNo={currentOrder.orderNo ?? orderNo}
        financeNo={financeNo}
        signDate={currentOrder.signDate ?? form.signDate}
        costIncurred={currentOrder.costIncurred ?? form.costIncurred}
        costValue={currentOrder.costAmount ?? costValue}
        address={currentOrder.address ?? form.address}
        propertyAddress={currentOrder.propertyAddress ?? form.propertyAddress}
        supervision={currentOrder.supervision ?? form.supervision}
        agency={currentOrder.agency ?? form.agency}
        otherAgency={form.otherAgency}
        nextHref={canPerform(currentOrder, "register_approval") ? `/orders/${currentOrder.key}/approval` : `/orders/${currentOrder.key}`}
        nextLabel={canPerform(currentOrder, "register_approval") ? "下一步：登记审批" : "查看订单详情"}
      />
    );
  }

  if (phase !== "sign" || !canSign) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚未进入签单确认</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          当前订单处于「{phaseLabel(currentOrder)}」，请先完成派单或前往订单详情查看进度。
        </p>
        <Link
          href={`/orders/${currentOrder.key}`}
          className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline"
        >
          查看订单详情
        </Link>
      </div>
    );
  }

  const sectionProps = (block: EditBlock) => ({
    editing: editingBlock === block,
    disabled: editingBlock !== null && editingBlock !== block,
    onEdit: () => {
      setErrors({});
      beginBlock(block);
    },
    onCancel: cancelBlock,
    onSave: saveBlock,
  });

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="SIGNING · 签单确认"
        title="签单确认"
        badges={
          <>
            <Pill tone={phaseTone(currentOrder)}>{phaseLabel(currentOrder)}</Pill>
            <span className="font-mono text-[11px] text-muted-foreground">{currentOrder.appointmentNo ?? currentOrder.key}</span>
          </>
        }
        description={`${form.clientName || "未填写"} · ${currentOrder.store || "签单门店未登记"} · ${currentOrder.bankShort || "银行未登记"}${currentOrder.branch ? ` ${currentOrder.branch}` : ""} · 预约 ${currentOrder.appointmentDate ? `${currentOrder.appointmentDate}${currentOrder.appointmentTime ? ` ${currentOrder.appointmentTime}` : ""}` : "未登记"}`}
        back={{ href: "/orders", label: "返回名册" }}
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

          <SignConfirmBasicPanel
            form={form}
            errors={errors}
            {...sectionProps("basic")}
            stores={stores}
            agents={agents}
            salesOptions={salesOptions}
            identityError={identityError}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmLoanPanel
            form={form}
            errors={errors}
            {...sectionProps("loan")}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmCustomerPanel
            order={currentOrder}
            form={form}
            errors={errors}
            {...sectionProps("customer")}
            canUpload={canPerform(currentOrder, "upload_attachment")}
            onUploaded={() => {
              void refresh();
            }}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmInstitutionPanel
            order={currentOrder}
            form={form}
            errors={errors}
            {...sectionProps("institution")}
            branches={branches}
            selectedBranchId={selectedBranchId}
            selectedOfficerId={selectedOfficerId}
            onBranchChange={(next) => {
              setSelectedBranchId(next);
              setSelectedOfficerId(null);
              setErrors((current) => ({ ...current, bank: undefined, officer: undefined }));
            }}
            onOfficerChange={(next) => {
              setSelectedOfficerId(next);
              setErrors((current) => ({ ...current, officer: undefined }));
            }}
            officersError={officersError}
            patch={patch}
            clearError={clearError}
          />

          <SignConfirmPolicyCostPanel
            key={`${bankBranchId ?? "none"}-${form.signDate}`}
            branchId={bankBranchId}
            policyDate={form.signDate}
            policyForm={policyForm}
            onPolicyChange={updatePolicy}
            policyError={errors.policy}
            onStatus={handlePolicyStatus}
            form={form}
            errors={errors}
            {...sectionProps("policy")}
            baseAmountWan={policyBaseValue}
            patch={patch}
            clearError={clearError}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              提交后<strong className="font-semibold text-foreground">订单成立</strong>并生成编号与政策快照，签单信息将锁定。
            </p>
            <div className="flex gap-2">
              <ActionButton onClick={beginSign} disabled={submitting || editingBlock !== null}>
                {editingBlock ? "请先完成当前区块修改" : submitting ? "提交中…" : "提交并生成编号"}
              </ActionButton>
            </div>
          </div>
        </div>

        <SignConfirmAside
          order={currentOrder}
          orderNo={displayOrderNo}
          financeNo={financeNo}
          policy={policyStatus.label ?? policy}
          policyTotal={policyStatus.amount !== undefined ? policyStatus.amount : policyTotal}
          policyDetail={policyStatus.detail}
          signDate={form.signDate}
          costIncurred={form.costIncurred}
          costValue={costValue}
          address={form.address}
          propertyAddress={form.propertyAddress}
          supervision={supervisionLabel}
          agency={needsAgency ? (form.agency === "其他机构" ? form.otherAgency : form.agency) : ""}
          loanAmount={loanValue}
          commercialAmount={signCommercialValue}
          fundAmount={signFundValue}
          editable={!currentOrder.orderNo}
          policyEditing={policyEditing}
          onEditOrderNo={() => {
            beginBlock("basic");
            focusField("orderNo");
          }}
        />
      </div>

      <SignConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        order={currentOrder}
        orderNo={displayOrderNo}
        signDate={form.signDate}
        propertyAddress={form.propertyAddress}
        clientName={form.clientName}
        costIncurred={form.costIncurred}
        costValue={costValue}
        loanAmount={loanValue}
        commercialAmount={signCommercialValue}
        fundAmount={signFundValue}
        policyDetail={policyStatus.detail}
        onConfirm={confirmSign}
        submitting={submitting}
      />
    </div>
  );
}
