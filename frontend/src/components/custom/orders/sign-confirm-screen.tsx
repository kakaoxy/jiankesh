"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { useToast } from "@/components/custom/toast";
import { OrderLoadState } from "@/components/custom/orders/order-ui";
import { fetchNextOrderNo, signConfirmRequest } from "@/lib/orders/api";
import { orderNoMonth, yearMonthOf } from "@/lib/orders/order-no";
import { canPerform, orderPhase, phaseLabel } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { DispatchBranch } from "@/components/custom/orders/dispatch-screen";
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
import { getSignBlockErrors } from "@/components/custom/orders/sign-confirm-validation";
import { SignConfirmContent } from "@/components/custom/orders/sign-confirm-content";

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
    return getSignBlockErrors(block, {
      form,
      bankBranchId,
      officerId,
      needsAgency,
      costValue,
      contractValue,
      loanValue,
      commercialValue,
      fundValue,
      isCombo,
      nonComboAmountLabel,
    });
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
      <div className="rounded-[12px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">订单已取消</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {currentOrder.cancelReason ? `取消原因：${currentOrder.cancelReason}` : "该订单已取消，不能再进行签单确认。"}
        </p>
        <Link href="/orders" className="mt-3 inline-flex text-[13px] font-semibold text-primary-text underline">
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
      <div className="rounded-[12px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">尚未进入签单确认</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          当前订单处于「{phaseLabel(currentOrder)}」，请先完成派单或前往订单详情查看进度。
        </p>
        <Link
          href={`/orders/${currentOrder.key}`}
          className="mt-3 inline-flex text-[13px] font-semibold text-primary-text underline"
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
    <SignConfirmContent
      order={currentOrder}
      form={form}
      errors={errors}
      submitting={submitting}
      submitError={submitError}
      stores={stores}
      agents={agents}
      salesOptions={salesOptions}
      identityError={identityError}
      branches={branches}
      officersError={officersError}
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
      patch={patch}
      clearError={clearError}
      policyForm={policyForm}
      onPolicyChange={updatePolicy}
      policyError={errors.policy}
      onPolicyStatus={handlePolicyStatus}
      baseAmountWan={policyBaseValue}
      sectionProps={sectionProps}
      editingBlock={editingBlock}
      beginSign={beginSign}
      canUpload={canPerform(currentOrder, "upload_attachment")}
      onUploaded={() => {
        void refresh();
      }}
      bankBranchId={bankBranchId}
      policyStatus={policyStatus}
      displayOrderNo={displayOrderNo}
      financeNo={financeNo}
      policy={policy}
      costValue={costValue}
      loanValue={loanValue}
      signCommercialValue={signCommercialValue}
      signFundValue={signFundValue}
      supervisionLabel={supervisionLabel}
      needsAgency={needsAgency}
      policyEditing={policyEditing}
      onEditOrderNo={() => {
        beginBlock("basic");
        focusField("orderNo");
      }}
      confirmOpen={confirmOpen}
      onConfirmOpenChange={setConfirmOpen}
      confirmSign={confirmSign}
    />
  );
}
