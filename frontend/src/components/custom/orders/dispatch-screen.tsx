"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

import { useToast } from "@/components/custom/toast";
import {
  OrderLoadState,
  OrderScreenHeader,
  Pill,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import {
  primaryLoanAmount,
  pureLoanAmounts,
  resolveSplitAmounts,
  secondaryLoanHint,
  sumWan,
} from "@/lib/orders/presentation";
import { dispatchOrderRequest } from "@/lib/orders/api";
import { buildDispatchCopyText } from "@/lib/orders/dispatch-copy";
import { canPerform, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { LoanMethod } from "@/lib/orders/types";
import {
  FIELD_FOCUS,
  initialAssign,
  initialLoan,
  type AppointmentDraft,
  type AssignDraft,
  type DispatchBranch,
  type DispatchUnassignedBank,
  type FieldErrors,
  type LoanDraft,
} from "@/components/custom/orders/dispatch-types";
import {
  buildDispatchPayload,
  mapDispatchFieldErrors,
  validateDispatch,
} from "@/components/custom/orders/dispatch-validation";
import { DispatchReportPanel } from "@/components/custom/orders/dispatch-report-panel";
import { DispatchResultView } from "@/components/custom/orders/dispatch-readonly-view";
import { DispatchFormPanels } from "@/components/custom/orders/dispatch-form-panels";
import { DispatchAside } from "@/components/custom/orders/dispatch-aside";

export type { DispatchBranch, DispatchUnassignedBank } from "@/components/custom/orders/dispatch-types";

export function DispatchScreen({
  appointmentId,
  branches,
  unassignedBanks = [],
  officersError = false,
  currentUserName = "",
  owners = [],
  receivers = [],
  salesOptions = [],
  identityError = false,
  canUpload = false,
}: {
  appointmentId: string;
  branches: DispatchBranch[];
  unassignedBanks?: DispatchUnassignedBank[];
  officersError?: boolean;
  currentUserName?: string;
  owners?: { id: number; name: string }[];
  receivers?: { id: number; name: string }[];
  salesOptions?: { id: number; name: string }[];
  identityError?: boolean;
  canUpload?: boolean;
}) {
  const { status, order, error, refresh } = useOrderDetail(appointmentId);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();

  const [orgQuery, setOrgQuery] = useState("");
  const [orgId, setOrgId] = useState<string | null>(null);
  const [officerId, setOfficerId] = useState<string | null>(null);
  const [assignDraft, setAssignDraft] = useState<{ key: string; value: AssignDraft } | null>(null);
  const [appointmentDraft, setAppointmentDraft] = useState<{
    key: string;
    value: AppointmentDraft;
  } | null>(null);
  const [loanDraft, setLoanDraft] = useState<{ key: string; value: LoanDraft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dispatched, setDispatched] = useState(false);

  // 报单填了意向银行时，默认选中该银行下的第一个机构；已派单/已取消或无意向时回退到名册第一个机构。
  const intentDefaultBranch = useMemo(() => {
    if (!order || !canPerform(order, "dispatch")) return null;
    return (
      branches.find((item) => item.bankId === order.intentBankId) ??
      branches.find((item) => order.intentBank && item.shortName === order.intentBank) ??
      null
    );
  }, [branches, order]);
  const org = useMemo(
    () => branches.find((item) => item.id === orgId) ?? intentDefaultBranch ?? branches[0],
    [branches, orgId, intentDefaultBranch],
  );
  const salesChoices = useMemo(() => {
    if (!order) return salesOptions;
    if (order.salesId && !salesOptions.some((item) => item.id === order.salesId)) {
      return [...salesOptions, { id: order.salesId, name: order.sales }];
    }
    return salesOptions;
  }, [order, salesOptions]);
  const officer = org?.officers.find((item) => item.id === officerId) ?? org?.officers[0];
  const ownerOptions = owners;
  const dispatchable = order ? canPerform(order, "dispatch") : false;
  // 已完结/已取消订单不能再上传附件（后端 assert_action 会 40930），入口一并隐藏。
  const uploadAllowed = canUpload && order !== null && canPerform(order, "upload_attachment");
  const filteredOrgs = branches.filter((item) => {
    const keyword = orgQuery.trim().toLowerCase();
    if (!keyword) return true;
    return `${item.shortName} ${item.branch} ${item.fullName} ${item.region}`.toLowerCase().includes(keyword);
  });

  if (status !== "ready" || !order) {
    return (
      <OrderLoadState
        status={status === "ready" ? "not_found" : status}
        error={error}
        onRetry={() => void refresh()}
        backHref="/orders"
        notFoundTitle="未找到该预约单"
        notFoundDescription="预约单可能已被分配或取消，请返回名册查看最新状态。"
        loadingLabel="正在加载预约单信息…"
      />
    );
  }

  const orderId = order.id;
  const appointment: AppointmentDraft =
    appointmentDraft && appointmentDraft.key === order.key
      ? appointmentDraft.value
      : {
          date: order.appointmentDate ?? "",
          time: order.appointmentTime ?? "",
          address: order.address ?? "",
          salesId: order.salesId ?? 0,
        };
  const setAppointment = (next: Partial<AppointmentDraft>) =>
    setAppointmentDraft({ key: order.key, value: { ...appointment, ...next } });
  const assign: AssignDraft =
    assignDraft && assignDraft.key === order.key
      ? assignDraft.value
      : initialAssign(order, owners, currentUserName);
  const setAssign = (next: Partial<AssignDraft>) =>
    setAssignDraft({ key: order.key, value: { ...assign, ...next } });
  const needsAgency = assign.supervision === "纯监管" || assign.supervision === "带押过户";

  const editable = dispatchable && !dispatched;
  const loan: LoanDraft =
    loanDraft && loanDraft.key === order.key ? loanDraft.value : initialLoan(order);
  const setLoan = (next: Partial<LoanDraft>) =>
    setLoanDraft({ key: order.key, value: { ...loan, ...next } });
  const loanMethod = loan.loanMethod;
  const isCombo = loanMethod === "组合贷";
  const isCommercial = loanMethod === "商贷";
  const isFund = loanMethod === "公积金";
  const loanEditable = editable;
  const orderSplit = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  const orderAppliedCommercial = primaryLoanAmount(order.loanMethod, orderSplit, order.amount);
  const orderAppliedHint = secondaryLoanHint(orderSplit, order.amount);
  const orderAmount = order.amount;
  const commercialValue = Number(loan.commercialAmount) || 0;
  const fundValue = Number(loan.fundAmount) || 0;
  // 金额留空表示沿用订单现值（后端按订单总额补全对应项），汇总展示必须一起回退，避免显示 0 万。
  const draftCommercial = loan.commercialAmount.trim() === "" ? undefined : commercialValue;
  const draftFund = loan.fundAmount.trim() === "" ? undefined : fundValue;
  const loanTotal = isCombo
    ? draftCommercial === undefined && draftFund === undefined
      ? orderAmount
      : sumWan(draftCommercial ?? orderSplit.commercial ?? 0, draftFund ?? orderSplit.fund ?? 0)
    : isCommercial
      ? (draftCommercial ?? orderAmount)
      : isFund
        ? (draftFund ?? orderAmount)
        : orderAmount;

  function changeLoanMethod(next: LoanMethod) {
    if (next === "组合贷") {
      // 组合贷保留当前两项，由用户继续拆分；只有一项时另一项需补填。
      setLoan({ loanMethod: next });
    } else {
      // 切换纯贷时把当前两项合计归入目标方式，避免丢掉另一侧的金额。
      const amounts = pureLoanAmounts(
        next,
        commercialValue,
        fundValue,
        orderAmount > 0 ? orderAmount : undefined,
      );
      setLoan({ loanMethod: next, ...amounts });
    }
    setErrors((current) => ({
      ...current,
      loanMethod: undefined,
      commercialAmount: undefined,
      fundAmount: undefined,
    }));
  }

  /**
   * 039：复制派单信息。可编辑态取当前草稿（提交前即可发给对方），
   * 只读态取订单已保存值；对接人/合同价/婚姻/备注两态都取订单。
   */
  async function copyOrderInfo() {
    if (!order) {
      return;
    }
    const readonly = !editable;
    const text = buildDispatchCopyText({
      address: readonly ? (order.address ?? "") : appointment.address,
      contactName: order.agentName,
      contactPhone: order.contactPhone,
      appointmentDate: readonly ? (order.appointmentDate ?? "") : appointment.date,
      appointmentTime: readonly ? (order.appointmentTime ?? "") : appointment.time,
      contractWan: order.contractAmount,
      loanMethod: readonly ? (order.loanMethod ?? "") : loan.loanMethod,
      commercialWan: readonly ? orderSplit.commercial : (draftCommercial ?? orderSplit.commercial),
      fundWan: readonly ? orderSplit.fund : (draftFund ?? orderSplit.fund),
      marriage: order.clientMarriage,
      bankShort: readonly ? order.bankShort : org?.shortName,
      note: order.specialNote,
    });
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "订单信息已复制" });
    } catch {
      toast({
        title: "复制失败",
        description: "当前浏览器不允许自动复制，请手动选择。",
        variant: "error",
      });
    }
  }

  const lockedHint =
    order.stage === "cancelled"
      ? "该预约单已取消，派单信息只读。"
      : "该预约单已完成派单，派单信息已锁定；如需调整请在订单详情提交改派申请，或联系跟单主管。";

  if (!editable) {
    return (
      <DispatchResultView
        order={order}
        dispatched={dispatched}
        lockedHint={lockedHint}
        uploadAllowed={uploadAllowed}
        orderAppliedCommercial={orderAppliedCommercial}
        orderAppliedHint={orderAppliedHint}
        onRefresh={refresh}
        onCopyOrderInfo={copyOrderInfo}
      />
    );
  }

  if (!org) {
    return (
      <div className="rounded-[12px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">暂无可用签单机构</p>
        <p className="mt-1 text-[13px] text-muted-foreground">
          合作银行名册为空或加载失败；请确认已新增合作机构，并检查当前账号的银行查看权限。
        </p>
        <Link href="/banks" className="mt-3 inline-flex text-[13px] font-semibold text-primary-text underline">
          去合作银行配置
        </Link>
      </div>
    );
  }

  function focusField(key: keyof FieldErrors) {
    // 监管机构选“其他”时实际输入框是 dispatch-agency-name，错误挂在该输入框上。
    const id = key === "agency" && assign.agency === "其他" ? "dispatch-agency-name" : FIELD_FOCUS[key];
    window.setTimeout(() => {
      const target = document.getElementById(id);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      target.focus({ preventScroll: true });
      // 分段控件（贷款方式等）容器本身不可聚焦，退化为聚焦首个选项按钮。
      if (document.activeElement !== target) {
        target.querySelector<HTMLElement>("button, input, select, textarea")?.focus({ preventScroll: true });
      }
    }, 60);
  }

  /** 本地校验按错误对象插入顺序定位；服务端 422 按表单顺序定位。 */
  function focusFirstError(next: FieldErrors, formOrder = false) {
    const keys = formOrder
      ? (Object.keys(FIELD_FOCUS) as (keyof FieldErrors)[])
      : (Object.keys(next) as (keyof FieldErrors)[]);
    const first = keys.find((key) => next[key]);
    if (first) focusField(first);
  }

  function selectOrg(next: DispatchBranch) {
    if (next.id === org?.id) return;
    setOrgId(next.id);
    setOfficerId(next.officers[0]?.id ?? "");
    setErrors((current) => ({ ...current, org: undefined, officer: undefined }));
  }

  function clearErrors(keys: (keyof FieldErrors)[]) {
    if (keys.length === 0) return;
    setErrors((current) => {
      const next = { ...current };
      for (const key of keys) next[key] = undefined;
      return next;
    });
  }

  function updateAppointment(next: Partial<AppointmentDraft>, clear: (keyof FieldErrors)[]) {
    setAppointment(next);
    clearErrors(clear);
  }

  function updateLoan(next: Partial<LoanDraft>, clear: (keyof FieldErrors)[]) {
    setLoan(next);
    clearErrors(clear);
  }

  function updateAssign(next: Partial<AssignDraft>, clear: (keyof FieldErrors)[]) {
    setAssign(next);
    clearErrors(clear);
  }

  function changeOfficer(next: string) {
    setOfficerId(next);
    clearErrors(["officer"]);
  }

  async function submit() {
    const next = validateDispatch({
      org,
      officer,
      assign,
      ownerOptions,
      needsAgency,
      appointment,
      loanMethod,
      commercialValue,
      fundValue,
      loan,
    });
    setErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      return;
    }
    if (!org || !officer) return;

    const ownerId = ownerOptions.find((item) => item.name === assign.owner)?.id;
    if (!ownerId) {
      setErrors((current) => ({ ...current, owner: "跟单人不在可选名册中，请刷新名册后重试" }));
      focusField("owner");
      return;
    }
    const address = appointment.address.trim();
    const payload = buildDispatchPayload({
      org,
      officer,
      ownerId,
      assign,
      needsAgency,
      appointment,
      address,
      loan,
      isCombo,
      isCommercial,
      isFund,
    });
    const result = await run(() =>
      orderId ? dispatchOrderRequest(orderId, payload) : Promise.reject(new Error("预约单缺少内部编号，请刷新后重试。")),
    );
    if (result.ok) {
      setDispatched(true);
      await refresh();
      toast({ title: `派单完成：${org.shortName} · ${org.branch}`, description: "已同步销售端，状态更新为待签单确认。" });
      return;
    }
    if (result.reason === "busy") return;
    if (result.fieldErrors) {
      const mapped = mapDispatchFieldErrors(result.fieldErrors);
      setErrors(mapped);
      if (Object.keys(mapped).length > 0) focusFirstError(mapped, true);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="DISPATCH · 预约单分配"
        title="分配签单机构"
        badges={
          <>
            <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
            <span className="font-mono text-[13px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description="先确认预约日期、时间、地址与销售人，再选择签单机构、信贷员与内部交接人；分配后销售端即时可见。"
        meta={
          <>
            <span>{order.sales}</span>
            <span aria-hidden="true">·</span>
            <span>{order.store}</span>
            <span aria-hidden="true">·</span>
            <span>{order.createdAt}</span>
          </>
        }
        actions={
          <Link href={`/orders/${order.key}`} className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">查看原始报单</Link>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />


      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_348px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}
          <DispatchReportPanel
            order={order}
            orderAppliedCommercial={orderAppliedCommercial}
            orderAppliedHint={orderAppliedHint}
            uploadAllowed={uploadAllowed}
            onRefresh={refresh}
            onCopyOrderInfo={copyOrderInfo}
          />
          <DispatchFormPanels
            order={order}
            errors={errors}
            appointment={appointment}
            updateAppointment={updateAppointment}
            salesChoices={salesChoices}
            identityError={identityError}
            loan={loan}
            loanMethod={loanMethod}
            isCommercial={isCommercial}
            isFund={isFund}
            loanEditable={loanEditable}
            loanTotal={loanTotal}
            updateLoan={updateLoan}
            changeLoanMethod={changeLoanMethod}
            orgQuery={orgQuery}
            onOrgQueryChange={setOrgQuery}
            filteredOrgs={filteredOrgs}
            org={org}
            selectOrg={selectOrg}
            officersError={officersError}
            unassignedBanks={unassignedBanks}
            officer={officer}
            changeOfficer={changeOfficer}
            assign={assign}
            updateAssign={updateAssign}
            ownerOptions={ownerOptions}
            receivers={receivers}
            submitting={submitting}
            submit={submit}
          />
        </div>

        <DispatchAside
          order={order}
          org={org}
          appointment={appointment}
          salesChoices={salesChoices}
          assign={assign}
          uploadAllowed={uploadAllowed}
        />
      </div>
    </div>
  );
}
