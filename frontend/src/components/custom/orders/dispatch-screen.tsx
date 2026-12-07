"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CircleAlert, Phone } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Checkbox, Field, Input, SearchInput, Select } from "@/components/custom/form-controls";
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
  formatMoney,
  formatRate,
  formatWan,
  salesPolicyBreakdown,
  salesPolicyOptionLabel,
  salesPolicyTotal,
  todayISO,
} from "@/lib/orders/presentation";
import { dispatchOrderRequest, type ApiOrderDispatch } from "@/lib/orders/api";
import { canPerform, orderPhase, phaseLabel, phaseTone } from "@/lib/orders/lifecycle";
import { useOrderDetail } from "@/lib/orders/use-order-detail";
import { useSubmission } from "@/lib/orders/use-submission";
import type { Order, SalesPolicyChoice, Supervision } from "@/lib/orders/types";
import { resolvePolicy, type PolicyResolveResponse } from "@/lib/api/banks";

type FieldErrors = Partial<Record<"org" | "officer" | "policy" | "owner" | "agency", string>>;

const REPORT_SLOTS = ATTACHMENT_CATEGORIES.dispatch.map((category) => ({
  stage: "dispatch" as const,
  category,
}));

export type DispatchBranch = {
  id: string;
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
  canUpload = false,
}: {
  appointmentId: string;
  branches: DispatchBranch[];
  unassignedBanks?: DispatchUnassignedBank[];
  officersError?: boolean;
  currentUserName?: string;
  owners?: { id: number; name: string }[];
  receivers?: { id: number; name: string }[];
  canUpload?: boolean;
}) {
  const { status, order, error, refresh } = useOrderDetail(appointmentId);
  const { toast } = useToast();
  const { submitting, error: submitError, run } = useSubmission();

  const [orgQuery, setOrgQuery] = useState("");
  const [orgId, setOrgId] = useState(branches[0]?.id ?? "");
  const [officerId, setOfficerId] = useState(branches[0]?.officers[0]?.id ?? "");
  const [policySide, setPolicySide] = useState<"pub" | "pri">("pri");
  const [pubSubsidy, setPubSubsidy] = useState(false);
  const [stageApplied, setStageApplied] = useState(false);
  const [specialApplied, setSpecialApplied] = useState(false);
  const [policyState, setPolicyState] = useState<
    { status: "loading" } | { status: "ready"; data: PolicyResolveResponse } | { status: "error"; message: string }
  >({ status: "loading" });
  const [assignDraft, setAssignDraft] = useState<{ key: string; value: AssignDraft } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dispatched, setDispatched] = useState(false);

  const org = useMemo(() => branches.find((item) => item.id === orgId) ?? branches[0], [branches, orgId]);
  const officer = org?.officers.find((item) => item.id === officerId) ?? org?.officers[0];
  const ownerOptions = owners;
  const policySignDate = order?.appointmentDate || todayISO();
  const dispatchable = order ? canPerform(order, "dispatch") : false;

  useEffect(() => {
    if (!org || !order || !dispatchable) return;
    let cancelled = false;
    resolvePolicy(Number(org.id), policySignDate, String(Math.round(order.amount * 10000)))
      .then((data) => {
        if (!cancelled) setPolicyState({ status: "ready", data });
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setPolicyState({
            status: "error",
            message: cause instanceof Error ? cause.message : "银行政策读取失败，请稍后重试。",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [org, order, policySignDate, dispatchable]);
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
  const appointmentTime = order.appointmentTime ?? null;
  const assign: AssignDraft =
    assignDraft && assignDraft.key === order.key
      ? assignDraft.value
      : initialAssign(order, owners, currentUserName);
  const setAssign = (next: Partial<AssignDraft>) =>
    setAssignDraft({ key: order.key, value: { ...assign, ...next } });
  const needsAgency = assign.supervision === "纯监管" || assign.supervision === "带押过户";

  const resolved = policyState.status === "ready" ? policyState.data : null;
  const matched = resolved?.matched ?? null;
  const matchedTier = resolved?.matched_tier ?? null;
  const pubRate = matchedTier?.pub_rate ?? matched?.pub_rate ?? null;
  const priRate = matchedTier?.pri_rate ?? matched?.pri_rate ?? null;
  const subsidyRate = matchedTier?.sub_rate ?? matched?.sub_rate ?? null;
  const selectedRate = policySide === "pub" ? pubRate : priRate;
  const stageMode = matched?.stage_mode ?? null;
  const stageValue = matched?.stage_value ? Number(matched.stage_value) : null;
  const specialMode = matched?.special_mode ?? null;
  const specialValue = matched?.special_value ? Number(matched.special_value) : null;
  const policyChoice: SalesPolicyChoice = {
    side: policySide,
    rate: selectedRate ? Number(selectedRate) : 0,
    pubSubsidy: policySide === "pub" && pubSubsidy,
    pubSubsidyRate:
      policySide === "pub" && pubSubsidy && subsidyRate ? Number(subsidyRate) : null,
    stageMode: stageApplied ? stageMode : null,
    stageValue: stageApplied ? stageValue : null,
    specialMode: specialApplied ? specialMode : null,
    specialValue: specialApplied ? specialValue : null,
  };
  const policyParts = salesPolicyBreakdown(order.amount, policyChoice);
  const policyTotal = salesPolicyTotal(order.amount, policyChoice);
  const chooseSide = (next: "pub" | "pri") => {
    setPolicySide(next);
    if (next === "pri") setPubSubsidy(false);
  };

  let policyHint = "";
  if (policyState.status === "loading") {
    policyHint = "正在读取该机构在签单日期的基础政策…";
  } else if (policyState.status === "error") {
    policyHint = policyState.message;
  } else if (!matched) {
    policyHint = resolved?.message ?? "该机构在签单日期暂无可用的给销售政策。";
  } else if (!pubRate && !priRate) {
    policyHint = "该机构政策未配置对公/对私返点，暂不能派单。";
  } else {
    const tierText = matchedTier ? ` · 命中 ≥${formatWan(Number(matchedTier.min_amount) / 10000)} 万档` : " · 不分档";
    policyHint = `V${matched.version_no} · 贷款 ${formatWan(order.amount)} 万${tierText}`;
  }
  const optionsReady =
    (!pubSubsidy || (policySide === "pub" && Boolean(subsidyRate))) &&
    (!stageApplied || (stageMode !== null && stageValue !== null)) &&
    (!specialApplied || (specialMode !== null && specialValue !== null));
  const policyReady =
    policyState.status === "ready" &&
    Boolean(matched) &&
    Boolean(selectedRate) &&
    optionsReady;
  const editable = dispatchable && !dispatched;
  const sp = order.salesPolicyDetail;
  const spSide = sp?.side === "pub" ? "对公" : sp?.side === "pri" ? "对私" : null;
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
              <span className="font-mono text-[11px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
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
            <Link
              href={`/orders/${order.key}`}
              className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              查看订单详情
            </Link>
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
              className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
            >
              返回名册
            </Link>
            <Link
              href={`/orders/${order.key}/sign-confirm`}
              className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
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
                <div className="rounded-[8px] bg-[#fbf9f7] px-[14px] py-3">
                  <InfoGrid
                    columns={3}
                    items={[
                      { label: "主贷人", value: `${order.clientName}${order.loanCount ? `（${order.loanCount}·${order.loanMethod ?? "—"}）` : ""}` },
                      { label: "报单门店", value: order.store || "—" },
                      { label: "销售 / 联系电话", value: `${order.sales} · ${order.clientPhone}` },
                      { label: "意向银行", value: order.intentBank || "待定" },
                      { label: "申请金额", value: `${formatWan(order.amount)} 万` },
                      { label: "预约签单", value: order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "未预约" },
                      { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
                      { label: "物业地址", value: order.address ?? "未提供" },
                      { label: "监管情况", value: order.supervision + (order.agency ? ` · ${order.agency}` : "") },
                    ]}
                  />
                </div>
                <div className="border-t border-divider-users pt-4">
                  <OrderAttachmentSlots
                    orderId={order.id}
                    attachments={order.attachments}
                    groups={[{ title: "报单资料", slots: REPORT_SLOTS }]}
                    canUpload={canUpload}
                    onUploaded={() => {
                      void refresh();
                    }}
                    hint="支持 JPG/PNG/WebP/PDF，单文件不超过 10MB；跟单可在此补充客户资料。"
                  />
                </div>
              </div>
            </OrderPanel>

            <OrderPanel>
              <div className="flex flex-col gap-4">
                <SectionTitle index={2} title="派单结果" hint="只读 · 已写入订单服务" />
                <div className="rounded-[8px] bg-[#fbf9f7] px-[14px] py-3">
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
                <SectionTitle
                  index={3}
                  title="销售政策与内部绩效"
                  hint="涉及财务对账与内部绩效 · 派单后锁定"
                />
                <div className="rounded-[8px] bg-[#fbf9f7] px-[14px] py-3">
                  <InfoGrid
                    columns={3}
                    items={[
                      {
                        label: "给销售政策",
                        value:
                          sp && spSide
                            ? `${spSide} ${formatRate(sp.rate)}`
                            : order.salesPolicy ?? "待补充",
                      },
                      {
                        label: "对公补贴",
                        value:
                          sp?.pubSubsidy && sp.pubSubsidyRate !== null
                            ? formatRate(sp.pubSubsidyRate)
                            : "不享受",
                      },
                      {
                        label: "阶段政策",
                        value: salesPolicyOptionLabel(
                          sp?.stageMode ?? null,
                          sp?.stageValue ?? null,
                        ),
                      },
                      {
                        label: "特别政策",
                        value: salesPolicyOptionLabel(
                          sp?.specialMode ?? null,
                          sp?.specialValue ?? null,
                        ),
                      },
                      {
                        label: "销售政策合计",
                        value: sp ? `${formatMoney(sp.amount)} 元` : "—",
                      },
                      {
                        label: "政策版本",
                        value: sp?.versionNo ? `V${sp.versionNo}` : "—",
                      },
                      { label: "跟单人", value: order.owner || "未分配" },
                      { label: "接待人", value: order.receiver || "不指定" },
                    ]}
                  />
                  {!sp ? (
                    <p className="mt-2 text-[9.5px] leading-[1.5] text-muted-foreground">
                      历史派单仅记录文本，未回填可选项与合计。
                    </p>
                  ) : null}
                </div>
              </div>
            </OrderPanel>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
              <p className="text-[10px] text-muted-foreground">
                派单信息不可重复修改；如需调整请走改派流程。
              </p>
              <div className="flex gap-2">
                <Link
                  href="/orders"
                  className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                >
                  返回名册
                </Link>
                <Link
                  href={`/orders/${order.key}`}
                  className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
                >
                  查看订单详情
                </Link>
              </div>
            </div>
          </div>

          <aside className="flex min-w-0 flex-col gap-3.5">
            <RailCard title="当前状态">
              <div className="space-y-1.5 text-[10px]">
                <p className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">流程状态</span>
                  <Pill tone={phaseTone(order)}>{phaseLabel(order)}</Pill>
                </p>
                <p className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">订单编号</span>
                  <span className="font-mono text-[10px] text-foreground">{order.orderNo ?? "签单后生成"}</span>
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
                : "该预约单已完成派单，本页不再允许修改派单信息；如需调整机构、信贷员或政策，请在订单详情提交改派申请。"}
            </WarningBanner>
          </aside>
        </div>
      </div>
    );
  }

  if (!org) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">暂无可用签单机构</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          合作银行名册为空或加载失败；请确认已新增合作机构，并检查当前账号的银行查看权限。
        </p>
        <Link href="/banks" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          去合作银行配置
        </Link>
      </div>
    );
  }

  function selectOrg(next: DispatchBranch) {
    if (next.id === orgId) return;
    setOrgId(next.id);
    setOfficerId(next.officers[0]?.id ?? "");
    setPolicyState({ status: "loading" });
    setPolicySide("pri");
    setPubSubsidy(false);
    setStageApplied(false);
    setSpecialApplied(false);
    setErrors((current) => ({ ...current, org: undefined, officer: undefined, policy: undefined }));
  }

  async function submit() {
    const next: FieldErrors = {};
    if (!org) next.org = "请选择签单机构";
    else if (org.status !== "active" || org.bankStatus !== "active") {
      next.org = "机构或所属银行已停用，请刷新名册后重试";
    }
    if (!officer) next.officer = org.officers.length > 0 ? "请选择信贷员" : "该机构暂无在册信贷员，请先在信贷员名册新增";
    else if (officer.status !== "active") next.officer = "信贷员已离职，请刷新名册后重试";
    if (!policyReady) next.policy = policyHint || "请选择有效的给销售政策";
    if (!assign.owner) next.owner = "请选择跟单人";
    else if (!ownerOptions.some((item) => item.name === assign.owner)) {
      next.owner = "跟单人不在可选名册中，请刷新名册后重试";
    }
    if (needsAgency && !assign.agency) next.agency = "请选择监管机构";
    if (needsAgency && assign.agency === "其他" && !assign.agencyName.trim()) next.agency = "请填写监管机构名称";
    setErrors(next);
    if (Object.keys(next).length > 0 || !org || !officer || !policyReady) return;

    const ownerId = ownerOptions.find((item) => item.name === assign.owner)?.id;
    if (!ownerId) {
      setErrors((current) => ({ ...current, owner: "跟单人不在可选名册中，请刷新名册后重试" }));
      return;
    }
    const payload: ApiOrderDispatch = {
      bank_branch_id: Number(org.id),
      officer_id: Number(officer.id),
      follow_up_id: ownerId,
      receiver_id: assign.receiverId ?? null,
      sales_policy_side: policySide,
      sales_pub_subsidy: policyChoice.pubSubsidy,
      sales_stage_applied: stageApplied,
      sales_special_applied: specialApplied,
      supervision: assign.supervision,
      supervision_agency: needsAgency
        ? assign.agency === "置业担保" || assign.agency === "同策"
          ? assign.agency
          : "其他"
        : null,
      supervision_agency_name:
        needsAgency && assign.agency !== "置业担保" && assign.agency !== "同策" ? assign.agencyName.trim() : null,
      appointment_time: appointmentTime,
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
        else if (field === "sales_policy" || field.startsWith("sales_")) mapped.policy = message;
        else if (field.startsWith("supervision")) mapped.agency = message;
      }
      setErrors(mapped);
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
            <span className="font-mono text-[11px] text-muted-foreground">{order.appointmentNo ?? order.key}</span>
          </>
        }
        description="选择签单机构、信贷员与给销售政策，分配后销售端即时可见；订单编号在签单确认时生成。"
        meta={
          <>
            <span>{order.sales}</span>
            <span aria-hidden="true">·</span>
            <span>{order.store}</span>
            <span aria-hidden="true">·</span>
            <span>{order.createdAt}</span>
          </>
        }
        actions={<Link href={`/orders/${order.key}`} className="inline-flex h-7 items-center rounded-[6px] border border-border-strong bg-card px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus">查看原始报单</Link>}
        back={{ href: "/orders", label: "返回名册" }}
      />


      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_348px]">
        <div className="flex min-w-0 flex-col gap-4">
          {submitError ? <WarningBanner>{submitError}</WarningBanner> : null}
          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={1} title="报单摘要" hint="只读 · 来自销售报单" />
              <div className="rounded-[8px] bg-[#fbf9f7] px-[14px] py-3">
                <InfoGrid
                  columns={3}
                  items={[
                    { label: "主贷人", value: `${order.clientName}${order.loanCount ? `（${order.loanCount}·${order.loanMethod ?? "—"}）` : ""}` },
                    { label: "报单门店", value: order.store || "—" },
                    { label: "销售 / 联系电话", value: `${order.sales} · ${order.clientPhone}` },
                    { label: "意向银行", value: order.intentBank || "待定" },
                    { label: "申请金额", value: `${formatWan(order.amount)} 万` },
                    { label: "预约签单", value: order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "未预约" },
                    { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
                    { label: "物业地址", value: order.address ?? "未提供" },
                    { label: "监管情况", value: order.supervision + (order.agency ? ` · ${order.agency}` : "") },
                  ]}
                />
              </div>
              <div className="border-t border-divider-users pt-4">
                <OrderAttachmentSlots
                  orderId={order.id}
                  attachments={order.attachments}
                  groups={[{ title: "报单资料", slots: REPORT_SLOTS }]}
                  canUpload={canUpload}
                  onUploaded={() => {
                    void refresh();
                  }}
                  hint="支持 JPG/PNG/WebP/PDF，单文件不超过 10MB；跟单可在此补充客户资料。"
                />
              </div>
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionTitle index={2} title="签单机构" hint="直接选择机构" />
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
                        "flex items-start gap-2.5 rounded-[9px] border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary-focus",
                        active ? "border-primary bg-primary-soft/40" : "border-border bg-card hover:border-border-hover hover:bg-[#fffaf8]",
                      )}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-card text-[9px] font-semibold text-primary-text">
                        {item.shortName.slice(0, 2)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[11.5px] font-semibold text-foreground">
                            {item.shortName} · {item.branch}
                          </span>
                          {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[9px] text-muted-foreground">{item.fullName}</span>
                        <span className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[9px] text-muted-foreground">
                          <span>在册 {item.officers.length} 人</span>
                          <span>{item.region}</span>
                          <span className="text-primary-text">
                            对公 {item.pubRate ? `${item.pubRate}‰` : "—"} · 对私 {item.priRate ? `${item.priRate}‰` : "—"}
                          </span>
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {filteredOrgs.length === 0 ? (
                <p className="rounded-[8px] border border-dashed border-border py-6 text-center text-[10px] text-muted-foreground">
                  没有匹配的签单机构，请调整搜索词。
                </p>
              ) : null}

              {officersError ? (
                <div className="rounded-[8px] border border-[#f0d9a8] bg-[#fdf8ec] px-3.5 py-2.5 text-[9.5px] leading-[1.6] text-[#8a5300]">
                  信贷员名册加载失败或当前账号无查看权限，暂不能选择信贷员；请检查权限或稍后重试。
                </div>
              ) : null}

              {unassignedBanks.length > 0 ? (
                <div className="rounded-[8px] border border-[#f0d9a8] bg-[#fdf8ec] px-3.5 py-2.5 text-[9.5px] leading-[1.6] text-[#8a5300]">
                  以下合作银行尚未配置机构，暂不能作为签单机构：{unassignedBanks.map((item) => item.name).join("、")}。
                  <Link href="/banks" className="ml-1 font-semibold underline">
                    去配置机构
                  </Link>
                </div>
              ) : null}

              {errors.org ? <p className="text-[11px] text-destructive">{errors.org}</p> : null}

              <div className="rounded-[8px] border border-primary-border bg-[#fffafa] px-3.5 py-2.5 text-[9.5px] text-muted-foreground">
                <p className="font-semibold text-foreground">
                  已选：{org.shortName} · {org.branch}
                </p>
                <p className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                  <span>全称：{org.fullName}</span>
                  <span>区域：{org.region}</span>
                  <span>在册信贷员：{org.officers.length} 人</span>
                  <span>对公 / 对私：{org.pubRate ? `${org.pubRate}‰` : "—"} / {org.priRate ? `${org.priRate}‰` : "—"}</span>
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
                <p className="text-[9.5px] leading-[1.5] text-[#8a5300]">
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
                error={{ agency: errors.agency }}
                required
                onChange={(patch) => {
                  setAssign({
                    ...(patch.supervision !== undefined ? { supervision: patch.supervision } : {}),
                    ...(patch.agency !== undefined ? { agency: patch.agency } : {}),
                    ...(patch.agencyName !== undefined ? { agencyName: patch.agencyName } : {}),
                  });
                  setErrors((current) => ({ ...current, agency: undefined }));
                }}
                hint="监管机构将写入合同与财务订单；带押过户需同时确认原贷款结清方式。"
                emptyHint="不监管或暂不确定时合同不写入监管机构。"
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle
                index={3}
                title="销售政策与内部绩效"
                hint="涉及财务对账与内部绩效 · 派单后锁定"
              />

              <Field
                label="销售政策"
                htmlFor="dispatch-policy"
                required
                error={errors.policy}
                description="对公取员工端对公费率，对私取对私费率；未配置的选项不可选。"
              >
                <div
                  id="dispatch-policy"
                  role="radiogroup"
                  aria-label="销售政策"
                  className="grid grid-cols-2 gap-2"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={policySide === "pub"}
                    disabled={!pubRate || policyState.status !== "ready"}
                    onClick={() => {
                      chooseSide("pub");
                      setErrors((current) => ({ ...current, policy: undefined }));
                    }}
                    className={cn(
                      "flex h-[38px] items-center justify-between rounded-[7px] border px-3 text-[11px] transition-colors",
                      policySide === "pub"
                        ? "border-primary-border bg-[#fffafa] font-semibold text-primary-text"
                        : "border-border-strong bg-card text-foreground hover:border-primary-border",
                      (!pubRate || policyState.status !== "ready") &&
                        "cursor-not-allowed opacity-45",
                    )}
                  >
                    <span>对公</span>
                    <span className="font-mono text-[12px]">
                      {pubRate ? formatRate(Number(pubRate)) : "未配置"}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={policySide === "pri"}
                    disabled={!priRate || policyState.status !== "ready"}
                    onClick={() => {
                      chooseSide("pri");
                      setErrors((current) => ({ ...current, policy: undefined }));
                    }}
                    className={cn(
                      "flex h-[38px] items-center justify-between rounded-[7px] border px-3 text-[11px] transition-colors",
                      policySide === "pri"
                        ? "border-primary-border bg-[#fffafa] font-semibold text-primary-text"
                        : "border-border-strong bg-card text-foreground hover:border-primary-border",
                      (!priRate || policyState.status !== "ready") &&
                        "cursor-not-allowed opacity-45",
                    )}
                  >
                    <span>对私</span>
                    <span className="font-mono text-[12px]">
                      {priRate ? formatRate(Number(priRate)) : "未配置"}
                    </span>
                  </button>
                </div>
                <p
                  className={cn(
                    "text-[9.5px] leading-[1.5]",
                    policyReady ? "text-muted-foreground" : "text-[#a15c00]",
                  )}
                >
                  {policyHint}
                </p>
              </Field>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label
                  className={cn(
                    "flex items-start gap-2 rounded-[8px] border border-border-strong bg-card px-3 py-2.5",
                    (policySide !== "pub" || !subsidyRate) && "opacity-55",
                  )}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={pubSubsidy}
                    disabled={policySide !== "pub" || !subsidyRate}
                    onChange={(event) => {
                      setPubSubsidy(event.target.checked);
                      setErrors((current) => ({ ...current, policy: undefined }));
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-foreground">对公补贴</span>
                      <span className="font-mono text-[10.5px] text-foreground">
                        {subsidyRate ? formatRate(Number(subsidyRate)) : "未配置"}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[9.5px] leading-[1.5] text-muted-foreground">
                      仅对公可选 · 按贷款金额计算
                    </span>
                  </span>
                </label>

                <label
                  className={cn(
                    "flex items-start gap-2 rounded-[8px] border border-border-strong bg-card px-3 py-2.5",
                    (stageMode === null || stageValue === null) && "opacity-55",
                  )}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={stageApplied}
                    disabled={stageMode === null || stageValue === null}
                    onChange={(event) => {
                      setStageApplied(event.target.checked);
                      setErrors((current) => ({ ...current, policy: undefined }));
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-foreground">阶段政策</span>
                      <span className="font-mono text-[10.5px] text-foreground">
                        {stageMode && stageValue !== null
                          ? salesPolicyOptionLabel(stageMode, stageValue)
                          : "未配置"}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[9.5px] leading-[1.5] text-muted-foreground">
                      对公/对私均可选 · 按单次计入
                    </span>
                  </span>
                </label>

                <label
                  className={cn(
                    "flex items-start gap-2 rounded-[8px] border border-border-strong bg-card px-3 py-2.5",
                    (specialMode === null || specialValue === null) && "opacity-55",
                  )}
                >
                  <Checkbox
                    className="mt-0.5"
                    checked={specialApplied}
                    disabled={specialMode === null || specialValue === null}
                    onChange={(event) => {
                      setSpecialApplied(event.target.checked);
                      setErrors((current) => ({ ...current, policy: undefined }));
                    }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-foreground">特别政策</span>
                      <span className="font-mono text-[10.5px] text-foreground">
                        {specialMode && specialValue !== null
                          ? salesPolicyOptionLabel(specialMode, specialValue)
                          : "未配置"}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-[9.5px] leading-[1.5] text-muted-foreground">
                      对公/对私均可选 · 按贷款金额计算
                    </span>
                  </span>
                </label>
              </div>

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

              <div className="rounded-[9px] border border-primary-border/60 bg-primary-soft/40 px-4 py-3">
                <div className="space-y-1.5 text-[10.5px]">
                  <p className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">
                      基础 {formatWan(order.amount)} 万 × {formatRate(policyChoice.rate)}
                    </span>
                    <span className="font-mono text-foreground">{formatMoney(policyParts.base)}</span>
                  </p>
                  {policyParts.subsidy > 0 ? (
                    <p className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">
                        对公补贴 {formatWan(order.amount)} 万 ×{" "}
                        {formatRate(policyChoice.pubSubsidyRate ?? 0)}
                      </span>
                      <span className="font-mono text-foreground">
                        {formatMoney(policyParts.subsidy)}
                      </span>
                    </p>
                  ) : null}
                  {policyParts.stage > 0 ? (
                    <p className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">阶段政策</span>
                      <span className="font-mono text-foreground">{formatMoney(policyParts.stage)}</span>
                    </p>
                  ) : null}
                  {policyParts.special > 0 ? (
                    <p className="flex items-center justify-between gap-3">
                      <span className="text-muted-foreground">特别政策</span>
                      <span className="font-mono text-foreground">
                        {formatMoney(policyParts.special)}
                      </span>
                    </p>
                  ) : null}
                  <p className="flex items-center justify-between gap-3 border-t border-primary-border/40 pt-2 text-[12px] font-semibold text-foreground">
                    <span>销售政策合计（元）</span>
                    <span className="font-mono text-primary-text">{formatMoney(policyTotal)}</span>
                  </p>
                </div>
              </div>
              <p className="text-[9.5px] leading-[1.5] text-muted-foreground">
                合计按“贷款金额×基础费率 + 对公补贴 + 阶段政策 + 特别政策”计算，保留 2
                位小数；派单后锁定，签单确认不重算。
              </p>
            </div>
          </OrderPanel>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[9px] border border-border bg-card px-4 py-3">
            <p className="text-[10px] text-muted-foreground">
              确认后预约单进入<strong className="font-semibold text-foreground">待签单确认</strong>，销售端即时可见。
            </p>
            <div className="flex gap-2">
              <Link
                href="/orders"
                className="inline-flex h-9 items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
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
          <RailCard title="机构实时数据" action={<span className="text-[9px] text-muted-foreground">合作银行名册</span>}>
            <div className="grid grid-cols-2 gap-2 text-[10px]">
              <MiniStat label="在册信贷员" value={`${org.officers.length} 人`} />
              <MiniStat label="对公返点" value={org.pubRate ? `${org.pubRate}‰` : "—"} />
              <MiniStat label="对私返点" value={org.priRate ? `${org.priRate}‰` : "—"} />
              <MiniStat label="所在区域" value={org.region} accent />
            </div>
            <p className="mt-2.5 border-t border-divider-users pt-2 text-[9px] leading-[1.5] text-muted-foreground">{org.fullName}</p>
          </RailCard>

          <RailCard title="派单检查">
            <ul className="space-y-2">
              <CheckRow
                ok={Boolean(order.appointmentDate)}
                label={order.appointmentDate ? "已登记预约时间" : "尚未登记预约时间"}
                hint={order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "请先与客户确认"}
              />
              <CheckRow
                ok={(order.attachments?.length ?? 0) > 0}
                label={`已上传附件 ${order.attachments?.length ?? 0} 份`}
                hint={(order.attachments?.length ?? 0) > 0 ? "可在本页报单资料查看" : canUpload ? "可在本页报单资料补充" : "可在订单详情查看"}
              />
            </ul>
          </RailCard>

          <RailCard title="销售端可见">
            <div className="rounded-[8px] border border-border bg-[#fbf9f7] p-3">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-[10px] font-semibold text-primary-text">
                  {order.clientName.slice(0, 1)}
                </span>
                <div>
                  <p className="text-[11px] font-semibold text-foreground">{order.clientName}</p>
                  <p className="text-[9px] text-muted-foreground">{order.store}</p>
                </div>
              </div>
              <div className="mt-2.5 space-y-1 text-[9.5px] text-muted-foreground">
                <p className="flex justify-between gap-2">
                  <span>签单机构</span>
                  <span className="font-medium text-foreground">
                    {org.shortName} · {org.branch}
                  </span>
                </p>
                <p className="flex justify-between gap-2">
                  <span>预约时间</span>
                  <span className="font-medium text-foreground">{order.appointmentDate ? `${order.appointmentDate} ${order.appointmentTime ?? ""}` : "待确认"}</span>
                </p>
                <p className="flex justify-between gap-2">
                  <span>跟单人</span>
                  <span className="font-medium text-foreground">{assign.owner}</span>
                </p>
              </div>
            </div>
            <p className="mt-2 text-[9px] leading-[1.5] text-muted-foreground">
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
                      <p className="text-[9.5px] text-foreground">{item.title}</p>
                      <p className="text-[8.5px] text-muted-foreground">{item.description || item.at}</p>
                    </div>
                  </li>
                ))
              ) : (
                <li className="text-[9.5px] text-muted-foreground">暂无操作记录</li>
              )}
            </ol>
          </RailCard>

          <OrderAttachmentsRail order={order} />

          <WarningBanner>
            合作银行、机构、信贷员与政策来自银行名册实时数据；派单结果写入订单服务。
          </WarningBanner>
        </aside>
      </div>
    </div>
  );
}

function MiniStat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-[7px] bg-[#fbf9f7] px-2.5 py-2">
      <p className="text-[8.5px] text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-[12px] font-semibold", accent ? "text-primary-text" : "text-foreground")}>{value}</p>
    </div>
  );
}

function CheckRow({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2">
      {ok ? (
        <CheckCircle2 aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[#059669]" />
      ) : (
        <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[#c98a00]" />
      )}
      <div className="min-w-0">
        <p className="text-[10px] font-medium text-foreground">{label}</p>
        <p className="text-[9px] text-muted-foreground">{hint}</p>
      </div>
    </li>
  );
}
