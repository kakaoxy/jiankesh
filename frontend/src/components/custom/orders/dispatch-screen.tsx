"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, CircleAlert, Phone } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input, SearchInput, Select } from "@/components/custom/form-controls";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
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
import { formatWan, todayISO } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import type { Supervision } from "@/lib/orders/types";
import { resolvePolicy, type PolicyResolveResponse } from "@/lib/api/banks";

type FieldErrors = Partial<Record<"org" | "officer" | "policy" | "owner" | "agency", string>>;

const SUPERVISION_TABS: Supervision[] = ["暂不确定", "不监管", "纯监管", "带押过户"];

export type DispatchBranch = {
  id: string;
  shortName: string;
  branch: string;
  fullName: string;
  region: string;
  pubRate: string | null;
  priRate: string | null;
  officers: { id: string; name: string; phone: string }[];
};

export type DispatchUnassignedBank = {
  id: number;
  name: string;
  shortName: string;
};

export function DispatchScreen({
  appointmentId,
  branches,
  unassignedBanks = [],
  officersError = false,
  currentUserName = "",
  owners = [],
  receivers = [],
}: {
  appointmentId: string;
  branches: DispatchBranch[];
  unassignedBanks?: DispatchUnassignedBank[];
  officersError?: boolean;
  currentUserName?: string;
  owners?: { id: number; name: string }[];
  receivers?: { id: number; name: string }[];
}) {
  const { getOrder, dispatchOrder } = useOrderStore();
  const order = getOrder(appointmentId);
  const { toast } = useToast();

  const [orgQuery, setOrgQuery] = useState("");
  const [orgId, setOrgId] = useState(branches[0]?.id ?? "");
  const [officerId, setOfficerId] = useState(branches[0]?.officers[0]?.id ?? "");
  const [policySide, setPolicySide] = useState<"pub" | "pri">("pub");
  const [policyState, setPolicyState] = useState<
    { status: "loading" } | { status: "ready"; data: PolicyResolveResponse } | { status: "error"; message: string }
  >({ status: "loading" });
  const [owner, setOwner] = useState(() => {
    if (order?.owner && owners.some((item) => item.name === order.owner)) return order.owner;
    if (owners.some((item) => item.name === currentUserName)) return currentUserName;
    return owners[0]?.name ?? "";
  });
  const [receiverId, setReceiverId] = useState<number | null>(order?.receiverId ?? null);
  const [supervision, setSupervision] = useState<Supervision>(order?.supervision ?? "暂不确定");
  const [agency, setAgency] = useState(order?.agency ?? "");
  const [agencyName, setAgencyName] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [dispatched, setDispatched] = useState(false);

  const org = useMemo(() => branches.find((item) => item.id === orgId) ?? branches[0], [branches, orgId]);
  const officer = org?.officers.find((item) => item.id === officerId) ?? org?.officers[0];
  const ownerOptions = owners;
  const policySignDate = order?.signDate || todayISO();

  useEffect(() => {
    if (!org || !order) return;
    let cancelled = false;
    resolvePolicy(Number(org.id), policySignDate, String(Math.round(order.amount * 10000)))
      .then((data) => {
        if (!cancelled) setPolicyState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPolicyState({
            status: "error",
            message: error instanceof Error ? error.message : "银行政策读取失败，请稍后重试。",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [org, order, policySignDate]);
  const filteredOrgs = branches.filter((item) => {
    const keyword = orgQuery.trim().toLowerCase();
    if (!keyword) return true;
    return `${item.shortName} ${item.branch} ${item.fullName} ${item.region}`.toLowerCase().includes(keyword);
  });

  if (!order) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">未找到该预约单</p>
        <p className="mt-1 text-[11px] text-muted-foreground">预约单可能已被分配或取消，请返回名册查看最新状态。</p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  if (order.stage !== "dispatch" && !dispatched) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">该预约单已完成派单</p>
        <p className="mt-1 text-[11px] text-muted-foreground">
          当前状态：{order.stage === "sign" ? "待签单确认" : "已进入后续流程"}，如需调整请联系跟单主管。
        </p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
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

  const orderKey = order.key;
  const receiver = receivers.find((item) => item.id === receiverId)?.name ?? "不指定";
  const needsAgency = supervision === "纯监管" || supervision === "带押过户";

  const resolved = policyState.status === "ready" ? policyState.data : null;
  const matched = resolved?.matched ?? null;
  const matchedTier = resolved?.matched_tier ?? null;
  const pubRate = matchedTier ? matchedTier.pub_rate : matched?.pub_rate ?? null;
  const priRate = matchedTier ? matchedTier.pri_rate : matched?.pri_rate ?? null;
  const selectedRate = policySide === "pub" ? pubRate : priRate;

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
  const policyReady = policyState.status === "ready" && Boolean(matched) && Boolean(selectedRate);

  function selectOrg(next: DispatchBranch) {
    setOrgId(next.id);
    setOfficerId(next.officers[0]?.id ?? "");
    setPolicyState({ status: "loading" });
    setErrors((current) => ({ ...current, org: undefined, officer: undefined, policy: undefined }));
  }

  async function submit() {
    const next: FieldErrors = {};
    if (!org) next.org = "请选择签单机构";
    if (!officer) next.officer = org.officers.length > 0 ? "请选择信贷员" : "该机构暂无在册信贷员，请先在信贷员名册新增";
    if (!policyReady) next.policy = policyHint || "请选择有效的给销售政策";
    if (!owner) next.owner = "请选择跟单人";
    else if (!ownerOptions.some((item) => item.name === owner)) {
      next.owner = "跟单人不在可选名册中，请刷新名册后重试";
    }
    if (needsAgency && !agency) next.agency = "请选择监管机构";
    if (needsAgency && agency === "其他" && !agencyName.trim()) next.agency = "请填写监管机构名称";
    setErrors(next);
    if (Object.keys(next).length > 0 || !org || !officer || !selectedRate) return;

    try {
      await dispatchOrder(orderKey, {
        bankBranchId: Number(org.id),
        officerId: Number(officer.id),
        ownerId: ownerOptions.find((item) => item.name === owner)?.id,
        receiverId: receiverId ?? undefined,
        bankShort: org.shortName,
        branch: org.branch,
        bankFull: org.fullName,
        officer: officer.name,
        officerPhone: officer.phone,
        salesPolicy: `${policySide === "pub" ? "对公" : "对私"} ${selectedRate}‰`,
        owner,
        supervision,
        agency: needsAgency ? (agency === "其他" ? agencyName.trim() : agency || undefined) : undefined,
      });
      setDispatched(true);
      toast({ title: `派单完成：${org.shortName} · ${org.branch}`, description: "已同步销售端，状态更新为待签单确认。" });
    } catch (cause) {
      toast({
        title: "派单失败",
        description: cause instanceof Error ? cause.message : "请稍后重试。",
        variant: "error",
      });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="DISPATCH · 预约单分配"
        title="分配签单机构"
        badges={
          <>
            <Pill tone="amber">待派单</Pill>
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

      {dispatched ? (
        <SuccessBanner
          title={`已分配 ${org.shortName} · ${org.branch}`}
          description={
            <>
              销售已可见，预约单状态更新为<strong className="font-semibold">待签单确认</strong>；订单编号将在签单确认时生成。
              跟单人 {owner}，接待人 {receiver}，信贷员 {officer?.name ?? "—"}（{officer?.phone ?? "—"}）。
            </>
          }
        >
          <Link href="/orders" className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong bg-card px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus">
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="给销售政策" htmlFor="dispatch-policy" required error={errors.policy}>
                  <div
                    id="dispatch-policy"
                    role="radiogroup"
                    aria-label="给销售政策"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={policySide === "pub"}
                      disabled={!pubRate || policyState.status !== "ready"}
                      onClick={() => {
                        setPolicySide("pub");
                        setErrors((current) => ({ ...current, policy: undefined }));
                      }}
                      className={cn(
                        "flex h-[38px] items-center justify-between rounded-[7px] border px-3 text-[11px] transition-colors",
                        policySide === "pub"
                          ? "border-primary-border bg-[#fffafa] font-semibold text-primary-text"
                          : "border-border-strong bg-card text-foreground hover:border-primary-border",
                        (!pubRate || policyState.status !== "ready") && "cursor-not-allowed opacity-45",
                      )}
                    >
                      <span>对公</span>
                      <span className="font-mono text-[12px]">{pubRate ? `${pubRate}‰` : "未配置"}</span>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={policySide === "pri"}
                      disabled={!priRate || policyState.status !== "ready"}
                      onClick={() => {
                        setPolicySide("pri");
                        setErrors((current) => ({ ...current, policy: undefined }));
                      }}
                      className={cn(
                        "flex h-[38px] items-center justify-between rounded-[7px] border px-3 text-[11px] transition-colors",
                        policySide === "pri"
                          ? "border-primary-border bg-[#fffafa] font-semibold text-primary-text"
                          : "border-border-strong bg-card text-foreground hover:border-primary-border",
                        (!priRate || policyState.status !== "ready") && "cursor-not-allowed opacity-45",
                      )}
                    >
                      <span>对私</span>
                      <span className="font-mono text-[12px]">{priRate ? `${priRate}‰` : "未配置"}</span>
                    </button>
                  </div>
                  <p className={cn("text-[9.5px] leading-[1.5]", policyReady ? "text-muted-foreground" : "text-[#a15c00]")}>{policyHint}</p>
                </Field>
                <Field label="跟单人" htmlFor="dispatch-owner" required error={errors.owner}>
                  <Select
                    id="dispatch-owner"
                    controlSize="form"
                    value={owner}
                    onChange={(event) => {
                      setOwner(event.target.value);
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
                    value={receiverId ?? ""}
                    onChange={(event) => setReceiverId(event.target.value ? Number(event.target.value) : null)}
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

              <div>
                <p className="mb-2 text-xs font-semibold text-foreground">监管情况</p>
                <div className="inline-flex max-w-full flex-wrap rounded-[7px] bg-[#f7f4f1] p-0.5" role="tablist" aria-label="监管情况">
                  {SUPERVISION_TABS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      role="tab"
                      aria-selected={supervision === item}
                      onClick={() => setSupervision(item)}
                      className={cn(
                        "h-9 rounded-[6px] px-3 text-[10px] whitespace-nowrap",
                        supervision === item
                          ? "border border-primary-border bg-card font-semibold text-primary-text"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item}
                    </button>
                  ))}
                </div>
                {needsAgency ? (
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    <Field label="监管机构" htmlFor="dispatch-agency" required error={errors.agency}>
                      <Select id="dispatch-agency" controlSize="form" value={agency} onChange={(event) => {
                        setAgency(event.target.value);
                        setErrors((current) => ({ ...current, agency: undefined }));
                      }} aria-invalid={Boolean(errors.agency)}>
                        <option value="">请选择</option>
                        {AGENCIES.map((item) => <option key={item} value={item}>{item}</option>)}
                        <option value="其他">其他</option>
                      </Select>
                    </Field>
                    {agency === "其他" ? (
                      <Field label="机构名称" htmlFor="dispatch-agency-name" required error={errors.agency}>
                        <Input id="dispatch-agency-name" value={agencyName} onChange={(event) => {
                          setAgencyName(event.target.value);
                          setErrors((current) => ({ ...current, agency: undefined }));
                        }} placeholder="填写监管机构名称" aria-invalid={Boolean(errors.agency)} />
                      </Field>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </OrderPanel>

          {dispatched ? (
            <div className="rounded-[9px] border border-border bg-card px-4 py-3 text-[10px] text-muted-foreground">
              分配结果已写入订单服务；销售端可见银行简称、预约时间与跟单人，不展示机构全称与信贷员电话。
            </div>
          ) : (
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
                <ActionButton onClick={submit}>确认分配</ActionButton>
              </div>
            </div>
          )}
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
                hint={(order.attachments?.length ?? 0) > 0 ? "可在订单详情查看" : "报单阶段未上传附件"}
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
                  <span className="font-medium text-foreground">{owner}</span>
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
