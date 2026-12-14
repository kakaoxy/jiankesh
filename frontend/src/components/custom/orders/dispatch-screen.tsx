"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CircleAlert, Copy, Phone } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, SearchInput, Select } from "@/components/custom/form-controls";
import {
  AddressField,
  MoneyField,
  SalesField,
} from "@/components/custom/orders/order-form-fields";
import { LoanMethodField } from "@/components/custom/orders/order-mortgage-fields";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  OrderLoadState,
  OrderPanel,
  OrderScreenHeader,
  Pill,
  RailCard,
  SectionTitle,
  SuccessBanner,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { cn } from "@/lib/utils";
import { AGENCIES } from "@/lib/orders/options";
import { ATTACHMENT_CATEGORIES } from "@/lib/orders/attachments";
import { OrderAttachmentSlots, OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { SupervisionField } from "@/components/custom/orders/supervision-field";
import {
  bankBranchLabel,
  formatWan,
  primaryLoanAmount,
  pureLoanAmounts,
  resolveSplitAmounts,
  secondaryLoanHint,
  sumWan,
} from "@/lib/orders/presentation";
import { dispatchOrderRequest, type ApiOrderDispatch } from "@/lib/orders/api";
import { buildDispatchCopyText } from "@/lib/orders/dispatch-copy";
import { optionalYuan } from "@/lib/orders/money";
import { canPerform, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { LoanMethod, Order, Supervision } from "@/lib/orders/types";

type FieldErrors = Partial<
  Record<
    | "org"
    | "officer"
    | "owner"
    | "agency"
    | "supervision"
    | "appointmentDate"
    | "appointmentTime"
    | "address"
    | "sales"
    | "loanMethod"
    | "commercialAmount"
    | "fundAmount",
    string
  >
>;

/** 表单错误键 → 控件 id；本地校验按错误对象键顺序取首错，服务端 422 按此顺序取首错。 */
const FIELD_FOCUS: Record<keyof FieldErrors, string> = {
  appointmentDate: "dispatch-appointment-date",
  appointmentTime: "dispatch-appointment-time",
  address: "dispatch-address",
  sales: "dispatch-sales",
  // 签单机构是卡片选择器，无独立可聚焦控件，错误时回退聚焦机构区的信贷员控件。
  org: "dispatch-officer",
  officer: "dispatch-officer",
  owner: "dispatch-owner",
  commercialAmount: "dispatch-commercial",
  fundAmount: "dispatch-fund",
  supervision: "dispatch-supervision",
  agency: "dispatch-agency",
  loanMethod: "dispatch-loan-method",
};

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

export type DispatchBranch = {
  id: string;
  bankId: number;
  shortName: string;
  branch: string;
  fullName: string;
  region: string;
  pubRate: string | null;
  priRate: string | null;
  status: string;
  bankStatus: string;
  officers: { id: string; name: string; phone: string; status: string }[];
};

export type DispatchUnassignedBank = {
  id: number;
  name: string;
  shortName: string;
};

type AssignDraft = {
  owner: string;
  receiverId: number | null;
  supervision: Supervision;
  agency: string;
  agencyName: string;
};

type AppointmentDraft = {
  date: string;
  time: string;
  address: string;
  salesId: number;
};

type LoanDraft = {
  loanMethod: LoanMethod | "";
  commercialAmount: string;
  fundAmount: string;
};

function initialLoan(order: Order): LoanDraft {
  const split = resolveSplitAmounts(
    order.loanMethod,
    order.amount,
    order.commercialAmount,
    order.fundAmount,
  );
  return {
    loanMethod: order.loanMethod ?? "",
    commercialAmount: split.commercial === undefined ? "" : String(split.commercial),
    fundAmount: split.fund === undefined ? "" : String(split.fund),
  };
}

function initialAssign(
  order: Order,
  owners: { id: number; name: string }[],
  currentUserName: string,
): AssignDraft {
  const savedAgency = order.agency ?? "";
  const known = (AGENCIES as readonly string[]).includes(savedAgency);
  const owner =
    order.owner && owners.some((item) => item.name === order.owner)
      ? order.owner
      : owners.some((item) => item.name === currentUserName)
        ? currentUserName
        : (owners[0]?.name ?? "");
  return {
    owner,
    receiverId: order.receiverId ?? null,
    supervision: order.supervision ?? "暂不确定",
    agency: known || !savedAgency ? savedAgency : "其他",
    agencyName: known ? "" : savedAgency,
  };
}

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
      <div className="flex flex-col gap-4">
        <OrderScreenHeader
          eyebrow="DISPATCH · 预约单分配"
          title="派单结果"
          badges={
            <>
              <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
              <span className="font-mono text-[13px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
            </>
          }
          description={lockedHint}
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
            <>
              <button
                type="button"
                onClick={copyOrderInfo}
                className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                <Copy aria-hidden="true" className="size-3.5" />
                复制订单信息
              </button>
              <Link
                href={`/orders/${order.key}`}
                className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                查看订单详情
              </Link>
            </>
          }
          back={{ href: "/orders", label: "返回名册" }}
        />

        {dispatched ? (
          <SuccessBanner
            title={`已分配 ${order.bankShort ?? "签单机构"}${order.branch ? ` · ${order.branch}` : ""}`}
            description={
              <>
                销售已可见，预约单状态更新为<strong className="font-semibold">待签单确认</strong>；订单编号将在签单确认时生成。
                跟单人 {order.owner || "未分配"}，接待人 {order.receiver || "不指定"}，信贷员 {order.officer ?? "—"}（
                {order.officerPhone ?? "—"}）。
              </>
            }
          >
            <Link
              href="/orders"
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong bg-card px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              返回名册
            </Link>
            <Link
              href={`/orders/${order.key}/sign-confirm`}
              className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              去签单确认
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </SuccessBanner>
        ) : null}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_348px]">
          <div className="flex min-w-0 flex-col gap-4">
            <OrderPanel>
              <div className="flex flex-col gap-4">
                <SectionTitle index={1} title="报单摘要" hint="只读 · 来自销售报单" />
                <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                  <InfoGrid
                    columns={3}
                    items={[
                      { label: "主贷人", value: `${order.clientName}${order.loanCount ? `（${order.loanCount}·${order.loanMethod ?? "—"}）` : ""}` },
                      { label: "签单门店", value: order.store || "—" },
                      { label: "销售 / 联系电话", value: `${order.sales} · ${order.clientPhone}` },
                      { label: "意向银行", value: order.intentBank || "待定" },
                      {
                        label: "申请商贷",
                        value: `${formatWan(orderAppliedCommercial)} 万`,
                        hint: orderAppliedHint || undefined,
                      },
                      { label: "预约签单", value: order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "未预约" },
                      { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
                      { label: "签单地址", value: order.address ?? "未提供" },
                      { label: "监管情况", value: order.supervision + (order.agency ? ` · ${order.agency}` : "") },
                    ]}
                  />
                </div>
                <div className="border-t border-divider-users pt-4">
                  <OrderAttachmentSlots
                    orderId={order.id}
                    attachments={order.attachments}
                    groups={[{ title: "报单资料", slots: REPORT_SLOTS }]}
                    canUpload={uploadAllowed}
                    onUploaded={() => {
                      void refresh();
                    }}
                    hint="支持 JPG/PNG/WebP/PDF，单文件不超过 50MB；跟单可在此补充客户资料。"
                  />
                </div>
              </div>
            </OrderPanel>

            <OrderPanel>
              <div className="flex flex-col gap-4">
                <SectionTitle index={2} title="派单结果" hint="只读 · 已写入订单服务" />
                <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                  <InfoGrid
                    columns={3}
                    items={[
                      {
                        label: "签单机构",
                        value: order.bankShort ? bankBranchLabel(order.bankShort, order.branch) : "未登记",
                      },
                      { label: "机构全称", value: order.bankFull || "—" },
                      { label: "信贷员", value: order.officer ?? "未分配" },
                      { label: "信贷员电话", value: order.officerPhone ?? "—" },
                      { label: "监管情况", value: `${order.supervision}${order.agency ? ` · ${order.agency}` : ""}` },
                      { label: "派单时间", value: order.updatedAt },
                    ]}
                  />
                </div>
              </div>
            </OrderPanel>

            <OrderPanel>
              <div className="flex flex-col gap-4">
                <SectionTitle index={3} title="内部交接" hint="派单后锁定" />
                <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                  <InfoGrid
                    columns={2}
                    items={[
                      { label: "跟单人", value: order.owner || "未分配" },
                      { label: "接待人", value: order.receiver || "不指定" },
                    ]}
                  />
                  <p className="mt-2 text-[12px] leading-[1.5] text-muted-foreground">
                    销售政策在签单确认时填写，派单环节不再录入。
                  </p>
                </div>
              </div>
            </OrderPanel>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
              <p className="text-[12px] text-muted-foreground">
                派单信息不可重复修改；如需调整请走改派流程。
              </p>
              <div className="flex gap-2">
                <Link
                  href="/orders"
                  className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                >
                  返回名册
                </Link>
                <Link
                  href={`/orders/${order.key}`}
                  className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3 text-[13px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                >
                  查看订单详情
                </Link>
              </div>
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-3.5">
            <RailCard title="当前状态">
              <div className="space-y-1.5 text-[12px]">
                <p className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">流程状态</span>
                  <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
                </p>
                <p className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">订单编号</span>
                  <span className="font-mono text-[12px] text-foreground">{order.orderNo ?? "签单后生成"}</span>
                </p>
                <p className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">下一步</span>
                  <span className="font-medium text-foreground">
                    {orderPhase(order) === "sign" ? "等待签单确认" : "查看订单详情"}
                  </span>
                </p>
              </div>
            </RailCard>
            <OrderAttachmentsRail order={order} />
            <WarningBanner>
              {order.stage === "cancelled"
                ? "该预约单已取消，本页不再允许修改派单信息。"
                : "该预约单已完成派单，本页不再允许修改派单信息；如需调整机构或信贷员，请在订单详情提交改派申请。"}
            </WarningBanner>
          </aside>
        </div>
      </div>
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

  async function submit() {
    const next: FieldErrors = {};
    if (!org) next.org = "请选择签单机构";
    else if (org.status !== "active" || org.bankStatus !== "active") {
      next.org = "机构或所属银行已停用，请刷新名册后重试";
    }
    if (!officer) next.officer = org.officers.length > 0 ? "请选择信贷员" : "该机构暂无在册信贷员，请先在信贷员名册新增";
    else if (officer.status !== "active") next.officer = "信贷员已离职，请刷新名册后重试";
    if (!assign.owner) next.owner = "请选择跟单人";
    else if (!ownerOptions.some((item) => item.name === assign.owner)) {
      next.owner = "跟单人不在可选名册中，请刷新名册后重试";
    }
    if (needsAgency && !assign.agency) next.agency = "请选择监管机构";
    if (needsAgency && assign.agency === "其他" && !assign.agencyName.trim()) next.agency = "请填写监管机构名称";
    if (!appointment.date) next.appointmentDate = "请选择预约日期";
    if (!appointment.time) next.appointmentTime = "请选择预约时间";
    const address = appointment.address.trim();
    if (!address) next.address = "请填写签单地址";
    else if (address.length < 2) next.address = "签单地址至少 2 个字";
    if (!appointment.salesId) next.sales = "请选择销售人";
    if (loanMethod === "组合贷") {
      const hasAny = loan.commercialAmount.trim() !== "" || loan.fundAmount.trim() !== "";
      if (hasAny) {
        if (!Number.isFinite(commercialValue) || commercialValue <= 0) {
          next.commercialAmount = "组合贷商贷金额必须大于 0";
        }
        if (!Number.isFinite(fundValue) || fundValue <= 0) {
          next.fundAmount = "组合贷公积金金额必须大于 0";
        }
      }
    } else if (loanMethod === "商贷") {
      if (
        loan.commercialAmount.trim() &&
        (!Number.isFinite(commercialValue) || commercialValue <= 0)
      ) {
        next.commercialAmount = "商贷金额必须大于 0";
      }
    } else if (loanMethod === "公积金") {
      if (loan.fundAmount.trim() && (!Number.isFinite(fundValue) || fundValue <= 0)) {
        next.fundAmount = "公积金金额必须大于 0";
      }
    }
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
    const payload: ApiOrderDispatch = {
      bank_branch_id: Number(org.id),
      officer_id: Number(officer.id),
      follow_up_id: ownerId,
      receiver_id: assign.receiverId ?? null,
      supervision: assign.supervision,
      supervision_agency: needsAgency
        ? assign.agency === "置业担保" || assign.agency === "同策"
          ? assign.agency
          : "其他"
        : null,
      supervision_agency_name:
        needsAgency && assign.agency !== "置业担保" && assign.agency !== "同策" ? assign.agencyName.trim() : null,
      appointment_date: appointment.date,
      appointment_time: appointment.time,
      appointment_address: address,
      sales_id: appointment.salesId,
      loan_method: loan.loanMethod || null,
      commercial_loan_amount: optionalYuan(loan.commercialAmount, isCombo || isCommercial),
      fund_loan_amount: optionalYuan(loan.fundAmount, isCombo || isFund),
    };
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
      const mapped: FieldErrors = {};
      for (const [field, message] of Object.entries(result.fieldErrors)) {
        if (field === "bank_branch_id") mapped.org = message;
        else if (field === "officer_id") mapped.officer = message;
        else if (field === "follow_up_id") mapped.owner = message;
        else if (field === "appointment_date") mapped.appointmentDate = message;
        else if (field === "appointment_time") mapped.appointmentTime = message;
        else if (field === "appointment_address") mapped.address = message;
        else if (field === "sales_id") mapped.sales = message;
        else if (field === "commercial_loan_amount") mapped.commercialAmount = message;
        else if (field === "fund_loan_amount") mapped.fundAmount = message;
        else if (field === "loan_method") mapped.loanMethod = message;
        else if (field === "supervision") mapped.supervision = message;
        else if (field.startsWith("supervision")) mapped.agency = message;
      }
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
          <>
            <button
              type="button"
              onClick={copyOrderInfo}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Copy aria-hidden="true" className="size-3.5" />
              复制订单信息
            </button>
            <Link href={`/orders/${order.key}`} className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">查看原始报单</Link>
          </>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />


      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_348px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}
          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="报单摘要" hint="只读 · 来自销售报单" />
              <div className="rounded-[8px] bg-surface-raised px-[14px] py-3">
                <InfoGrid
                  columns={3}
                  items={[
                    { label: "主贷人", value: `${order.clientName}${order.loanCount ? `（${order.loanCount}·${order.loanMethod ?? "—"}）` : ""}` },
                    { label: "签单门店", value: order.store || "—" },
                    { label: "销售 / 联系电话", value: `${order.sales} · ${order.clientPhone}` },
                    { label: "意向银行", value: order.intentBank || "待定" },
                    {
                      label: "申请商贷",
                      value: `${formatWan(orderAppliedCommercial)} 万`,
                      hint: orderAppliedHint || undefined,
                    },
                    { label: "预约签单", value: order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "未预约" },
                    { label: "合同价", value: `${formatWan(order.contractAmount)} 万`, muted: true },
                    { label: "签单地址", value: order.address ?? "未提供" },
                    { label: "监管情况", value: order.supervision + (order.agency ? ` · ${order.agency}` : "") },
                  ]}
                />
              </div>
              <div className="border-t border-divider-users pt-4">
                <OrderAttachmentSlots
                  orderId={order.id}
                  attachments={order.attachments}
                  groups={[{ title: "报单资料", slots: REPORT_SLOTS }]}
                  canUpload={uploadAllowed}
                  onUploaded={() => {
                    void refresh();
                  }}
                  hint="支持 JPG/PNG/WebP/PDF，单文件不超过 50MB；跟单可在此补充客户资料。"
                />
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="预约信息" hint="与客户确认后必填" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="预约日期"
                  htmlFor="dispatch-appointment-date"
                  required
                  error={errors.appointmentDate}
                >
                  <Input
                    id="dispatch-appointment-date"
                    type="date"
                    value={appointment.date}
                    onChange={(event) => {
                      setAppointment({ date: event.target.value });
                      setErrors((current) => ({ ...current, appointmentDate: undefined }));
                    }}
                    aria-invalid={Boolean(errors.appointmentDate)}
                  />
                </Field>
                <Field
                  label="预约时间"
                  htmlFor="dispatch-appointment-time"
                  required
                  error={errors.appointmentTime}
                >
                  <Input
                    id="dispatch-appointment-time"
                    type="time"
                    value={appointment.time}
                    onChange={(event) => {
                      setAppointment({ time: event.target.value });
                      setErrors((current) => ({ ...current, appointmentTime: undefined }));
                    }}
                    aria-invalid={Boolean(errors.appointmentTime)}
                  />
                </Field>
                <AddressField
                  id="dispatch-address"
                  value={appointment.address}
                  onChange={(value) => {
                    setAppointment({ address: value });
                    setErrors((current) => ({ ...current, address: undefined }));
                  }}
                  error={errors.address}
                  required
                  description="报单地址有误时可在此修正"
                />
                {salesChoices.length === 0 ? (
                  <Field
                    label="销售人"
                    htmlFor="dispatch-sales"
                    required
                    error={errors.sales}
                    description="销售名册加载失败，暂不能修改"
                  >
                    <Input id="dispatch-sales" value={order.sales} readOnly />
                  </Field>
                ) : (
                  <SalesField
                    id="dispatch-sales"
                    options={salesChoices}
                    value={appointment.salesId || null}
                    onChange={(salesId) => {
                      setAppointment({ salesId: salesId ?? 0 });
                      setErrors((current) => ({ ...current, sales: undefined }));
                    }}
                    error={errors.sales}
                    required
                    description="默认带出报单销售，可更换"
                  />
                )}
              </div>
              {identityError ? (
                <WarningBanner>
                  销售人名册加载失败，当前仅展示报单销售且不能修改；请检查权限后刷新页面，仍未恢复请联系管理员。
                </WarningBanner>
              ) : null}
              <p className="text-[12px] leading-[1.5] text-muted-foreground">
                预约日期、时间与地址随派单写入订单，销售端同步可见；签单确认仍可调整。
              </p>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="贷款金额" hint="商贷与公积金分别登记 · 万元" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <LoanMethodField
                  idPrefix="dispatch"
                  value={loan.loanMethod}
                  onChange={changeLoanMethod}
                  error={errors.loanMethod}
                />
                <MoneyField
                  id="dispatch-commercial"
                  label="商贷金额（万元）"
                  value={loan.commercialAmount}
                  onChange={(value) => {
                    setLoan({ commercialAmount: value });
                    setErrors((current) => ({
                      ...current,
                      commercialAmount: undefined,
                      loanMethod: undefined,
                    }));
                  }}
                  error={errors.commercialAmount}
                  disabled={!loanEditable || !loanMethod || isFund}
                />
                <MoneyField
                  id="dispatch-fund"
                  label="公积金金额（万元）"
                  value={loan.fundAmount}
                  onChange={(value) => {
                    setLoan({ fundAmount: value });
                    setErrors((current) => ({
                      ...current,
                      fundAmount: undefined,
                      loanMethod: undefined,
                    }));
                  }}
                  error={errors.fundAmount}
                  disabled={!loanEditable || !loanMethod || isCommercial}
                />
              </div>
              <p className="text-[12px] leading-[1.5] text-muted-foreground">
                贷款方式来自报单，可在派单页修正；未选择时也可在本页补选，不选仍可派单，签单确认会要求补齐。
              </p>
              <div className="rounded-[8px] bg-surface-raised px-3 py-2.5 text-[12px] leading-[1.6] text-muted-foreground">
                {loanMethod ? (
                  <>
                    <p className="font-semibold text-foreground">
                      贷款总额 {formatWan(loanTotal)} 万（自动汇总）
                    </p>
                    <p className="mt-1">
                      金额留空表示沿用报单金额；销售政策在签单确认时按商贷金额重算。
                    </p>
                  </>
                ) : (
                  <>选择贷款方式后可分别填写商贷/公积金金额；未选择时金额输入暂不启用。</>
                )}
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionTitle index={4} title="签单机构" hint="直接选择机构" />
                <SearchInput
                  label="搜索签单机构"
                  value={orgQuery}
                  onChange={(event) => setOrgQuery(event.target.value)}
                  onClear={() => setOrgQuery("")}
                  placeholder="搜索机构或支行"
                  className="w-full sm:w-[220px]"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="签单机构">
                {filteredOrgs.map((item) => {
                  const active = item.id === org.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => selectOrg(item)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-[8px] border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary-focus",
                        active ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover hover:bg-surface-hover",
                      )}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-card text-[12px] font-semibold text-primary-text">
                        {item.shortName.slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-foreground">
                            {item.shortName} · {item.branch}
                          </span>
                          {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">{item.fullName}</span>
                        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground">
                          <span>在册 {item.officers.length} 人</span>
                          <span>{item.region}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {filteredOrgs.length === 0 ? (
                <p className="rounded-[8px] border border-dashed border-border py-6 text-center text-[12px] text-muted-foreground">
                  没有匹配的签单机构，请调整搜索词。
                </p>
              ) : null}

              {officersError ? (
                <div className="rounded-[8px] border bg-pill-amber px-3.5 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
                  信贷员名册加载失败或当前账号无查看权限，暂不能选择信贷员；请检查权限或稍后重试。
                </div>
              ) : null}

              {unassignedBanks.length > 0 ? (
                <div className="rounded-[8px] border bg-pill-amber px-3.5 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
                  以下合作银行尚未配置机构，暂不能作为签单机构：{unassignedBanks.map((item) => item.name).join("、")}。
                  <Link href="/banks" className="ml-1 font-semibold underline">
                    去配置机构
                  </Link>
                </div>
              ) : null}

              {errors.org ? <p className="text-[13px] text-destructive">{errors.org}</p> : null}

              <div className="rounded-[8px] border border-primary-border bg-danger-row px-3.5 py-2.5 text-[12px] text-muted-foreground">
                <p className="font-semibold text-foreground">
                  已选：{org.shortName} · {org.branch}
                </p>
                <p className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  <span>全称：{org.fullName}</span>
                  <span>区域：{org.region}</span>
                  <span>在册信贷员：{org.officers.length} 人</span>
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px]">
                <Field label="信贷员" htmlFor="dispatch-officer" required error={errors.officer}>
                  <Select
                    id="dispatch-officer"
                    controlSize="form"
                    value={officer?.id ?? ""}
                    onChange={(event) => {
                      setOfficerId(event.target.value);
                      setErrors((current) => ({ ...current, officer: undefined }));
                    }}
                    aria-invalid={Boolean(errors.officer)}
                    disabled={org.officers.length === 0}
                  >
                    {org.officers.length === 0 ? <option value="">暂未配置在册信贷员</option> : null}
                    {org.officers.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="信贷员电话" htmlFor="dispatch-officer-phone" description="档案带出 · 只读">
                  <div className="relative">
                    <Phone aria-hidden="true" className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input id="dispatch-officer-phone" value={officer?.phone ?? ""} readOnly placeholder="—" className="pl-8" />
                  </div>
                </Field>
              </div>

              {org.officers.length === 0 && !officersError ? (
                <p className="text-[12px] leading-[1.5] text-pill-amber-ink">
                  该机构暂无在册信贷员，请先到
                  <Link href={`/officers?branch_id=${org.id}`} className="mx-1 font-semibold underline">
                    信贷员名册
                  </Link>
                  新增后再派单。
                </p>
              ) : null}

              <SupervisionField
                idPrefix="dispatch"
                supervision={assign.supervision}
                agency={assign.agency}
                agencyName={assign.agencyName}
                error={{ supervision: errors.supervision, agency: errors.agency }}
                onChange={(patch) => {
                  setAssign({
                    ...(patch.supervision !== undefined ? { supervision: patch.supervision } : {}),
                    ...(patch.agency !== undefined ? { agency: patch.agency } : {}),
                    ...(patch.agencyName !== undefined ? { agencyName: patch.agencyName } : {}),
                  });
                  setErrors((current) => ({ ...current, agency: undefined, supervision: undefined }));
                }}
                hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
                emptyHint="不监管或暂不确定时合同不写入监管机构。"
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={5} title="内部交接" hint="只填跟单人与接待人" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="跟单人" htmlFor="dispatch-owner" required error={errors.owner}>
                  <Select
                    id="dispatch-owner"
                    controlSize="form"
                    value={assign.owner}
                    onChange={(event) => {
                      setAssign({ owner: event.target.value });
                      setErrors((current) => ({ ...current, owner: undefined }));
                    }}
                  >
                    {ownerOptions.map((item) => (
                      <option key={item.id} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="接待人" htmlFor="dispatch-receiver" description="选填 · 来自用户列表">
                  <Select
                    id="dispatch-receiver"
                    controlSize="form"
                    value={assign.receiverId ?? ""}
                    onChange={(event) =>
                      setAssign({
                        receiverId: event.target.value ? Number(event.target.value) : null,
                      })
                    }
                  >
                    <option value="">不指定</option>
                    {receivers.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <p className="text-[12px] leading-[1.5] text-muted-foreground">
                销售政策与内部绩效不在派单环节填写；签单确认时按机构、签单日期和商贷金额计算。
              </p>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-4 py-3">
            <p className="text-[12px] text-muted-foreground">
              确认后预约单进入<strong className="font-semibold text-foreground">待签单确认</strong>，销售端即时可见。
            </p>
            <div className="flex gap-2">
              <Link
                href="/orders"
                className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[13px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                取消
              </Link>
              <ActionButton onClick={submit} disabled={submitting}>
                {submitting ? "提交中…" : "确认分配"}
              </ActionButton>
            </div>
          </div>
        </div>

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
      </div>
    </div>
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
