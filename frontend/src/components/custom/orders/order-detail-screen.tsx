"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUpRight, Copy, Lock } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import {
  InfoGrid,
  KV,
  OrderPanel,
  OrderScreenHeader,
  OrderStepper,
  Pill,
  RailCard,
  SectionTitle,
  WarningBanner,
} from "@/components/custom/orders/order-ui";
import { bankBranchLabel, bankName, financialOrderNo, formatWan, STAGE_LABELS } from "@/lib/orders/presentation";
import { requestReassignmentRequest, reviewReassignmentRequest, uploadAttachmentRequest } from "@/lib/orders/api";
import { fetchRoster, type BankRosterItem } from "@/lib/api/banks";
import { fetchLoanOfficers, type LoanOfficerResponse } from "@/lib/api/loan-officers";
import { useOrderStore } from "@/lib/orders/store";
import type { Order } from "@/lib/orders/types";
import { cn } from "@/lib/utils";
import type { StepperStep } from "@/components/custom/orders/order-ui";

export function OrderDetailScreen({ orderKey, canUpdate = true }: { orderKey: string; canUpdate?: boolean }) {
  const { getOrder, refreshOrder } = useOrderStore();
  const order = getOrder(orderKey);
  const { toast } = useToast();
  const [reassignOpen, setReassignOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [branches, setBranches] = useState<BankRosterItem[]>([]);
  const [officers, setOfficers] = useState<LoanOfficerResponse[]>([]);
  const [targetBranch, setTargetBranch] = useState("");
  const [targetOfficer, setTargetOfficer] = useState("");
  const [reason, setReason] = useState("");
  const [reassigning, setReassigning] = useState(false);

  async function openReassign() {
    setReassignOpen(true);
    try {
      const [roster, list] = await Promise.all([
        fetchRoster(),
        fetchLoanOfficers({ status: "active", page_size: 100 }),
      ]);
      setBranches(roster.items.filter((item) => item.status === "active"));
      setOfficers(list.items);
    } catch {
      toast({ title: "机构或信贷员加载失败", variant: "error" });
    }
  }

  async function reviewReassign(id: number, approve: boolean) {
    const current = order;
    if (!current || current.id === undefined) return;
    try {
      await reviewReassignmentRequest(current.id, id, approve, approve ? "同意改派" : "不同意改派");
      await refreshOrder(current.key);
      toast({ title: approve ? "改派已通过，请重新签单确认" : "改派已驳回" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派审批失败", variant: "error" });
    }
  }

  async function submitReassign() {
    const current = order;
    if (!current || current.id === undefined || !targetBranch || !targetOfficer || !reason.trim()) {
      toast({ title: "请选择新机构、新信贷员并填写原因", variant: "error" });
      return;
    }
    setReassigning(true);
    try {
      await requestReassignmentRequest(current.id, {
        to_branch_id: Number(targetBranch),
        to_officer_id: Number(targetOfficer),
        reason: reason.trim(),
      });
      await refreshOrder(current.key);
      setReassignOpen(false);
      setTargetBranch("");
      setTargetOfficer("");
      setReason("");
      toast({ title: "改派申请已提交，等待跟单主管审批" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "改派申请提交失败", variant: "error" });
    } finally {
      setReassigning(false);
    }
  }

  useEffect(() => {
    if (!order) return;
    // 列表响应不含附件明细，进入详情后补拉一次完整订单。
    void refreshOrder(order.key).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order?.id]);

  async function handleFile(file: File | undefined) {
    const orderId = order?.id;
    if (!file || !orderId) return;
    setUploading(true);
    try {
      await uploadAttachmentRequest(orderId, file);
      await refreshOrder(order.key);
      toast({ title: "附件已上传" });
    } catch (cause) {
      toast({ title: cause instanceof Error ? cause.message : "附件上传失败", variant: "error" });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  if (!order) {
    return (
      <div className="rounded-[10px] border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm font-semibold text-foreground">未找到该订单</p>
        <p className="mt-1 text-[11px] text-muted-foreground">订单可能已被取消，或演示数据已被重置。</p>
        <Link href="/orders" className="mt-3 inline-flex text-[11px] font-semibold text-primary-text underline">
          返回订单名册
        </Link>
      </div>
    );
  }

  const orderNo = order.orderNo ?? order.key;
  const approved = order.approvedAmount ?? order.approval?.amount ?? order.amount;
  const financeNo = financialOrderNo(orderNo);
  const confirmStatus = order.businessConfirm;
  const canReassign = Boolean(order.orderNo) && order.stage !== "done" && order.stage !== "cancelled";

  async function copyOrderNo() {
    try {
      await navigator.clipboard.writeText(orderNo);
      toast({ title: `订单编号 ${orderNo} 已复制` });
    } catch {
      toast({ title: `订单编号：${orderNo}`, description: "当前浏览器不允许自动复制，请手动选择。" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <OrderScreenHeader
        eyebrow="ORDER DETAIL · 订单详情"
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[23px]">{orderNo}</span>
            <button
              type="button"
              onClick={copyOrderNo}
              aria-label="复制订单编号"
              className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <Copy aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        }
        badges={
          <>
            <Pill tone={order.stage === "disbursed" ? "teal" : order.stage === "done" ? "green" : "violet"}>
              {STAGE_LABELS[order.stage]}
            </Pill>
            {confirmStatus === "pending" ? <Pill tone="red">业务确认待确认</Pill> : null}
            {confirmStatus === "rejected" ? <Pill tone="red">业务确认已驳回</Pill> : null}
            {confirmStatus === "confirmed" ? <Pill tone="green">业务确认已确认</Pill> : null}
          </>
        }
        description={
          <>
            {order.clientName} · {bankName(order.bankShort)}{order.branch ?? "浦东分行"} · 申请 {formatWan(order.amount)} 万 /
            审批 {formatWan(approved)} 万
          </>
        }
        meta={
          <>
            <span>跟单 {order.owner || "唐思远"}</span>
            <span aria-hidden="true">·</span>
            <span>签单 {order.signDate ?? "2026-12-03"} {order.signTime ?? "14:30"}</span>
            <span aria-hidden="true">·</span>
            <span>放款条件 {order.approval?.condition ?? "收件收据放款"}</span>
            <span aria-hidden="true">·</span>
            <span>财务单 {financeNo}</span>
          </>
        }
        actions={
          <>
            {canReassign ? (
              <ActionButton variant="secondary" size="sm" onClick={() => void openReassign()}>
                申请改派
              </ActionButton>
            ) : null}
            {order.approval && canUpdate ? (
              <Link
                href={`/orders/${order.key}/approval`}
                className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[12px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                审批记录
              </Link>
            ) : null}
            {order.stage === "approval" && canUpdate ? (
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="inline-flex h-[34px] items-center gap-1 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                登记放款
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </Link>
            ) : null}
          </>
        }
        back={{ href: "/orders", label: "返回名册" }}
      />

      <OrderStepper steps={detailSteps(order)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {confirmStatus ? <BusinessConfirmCard order={order} approved={approved} /> : null}

          <OrderPanel>
            <div className="flex flex-col gap-3">
              <SectionTitle index={1} title="案件进度" hint="贷款合同审批与放款" />
              {order.approval ? (
                <dl className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
                  <KV label="审批通过日期">{order.approval.date}</KV>
                  <KV label="再次确认银行">{order.approval.bank}</KV>
                  <KV label="实际审批金额">{formatWan(order.approval.amount)} 万</KV>
                  <KV label="放款条件">{order.approval.condition}</KV>
                  {order.disbursement ? <KV label="放款日期">{order.disbursement.date}</KV> : null}
                  {order.disbursement ? <KV label="放款金额">{formatWan(order.disbursement.amount)} 万</KV> : null}
                  <div className="sm:col-span-2">
                    <KV label="备注">{order.approval.note || "—"}</KV>
                  </div>
                </dl>
              ) : (
                <p className="rounded-[8px] border border-dashed border-border py-6 text-center text-[10px] text-muted-foreground">
                  尚未登记审批结果；签单确认后由跟单人登记。
                </p>
              )}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={2} title="签单信息" hint="订单成立时锁定" />
              <InfoGrid
                columns={3}
                items={[
                  { label: "签单日期 / 时间", value: `${order.signDate ?? "2026-12-03"} ${order.signTime ?? "14:30"}` },
                  { label: "签单地址", value: order.address ?? "—" },
                  { label: "报单门店", value: order.store },
                  { label: "销售人", value: order.sales },
                  { label: "贷款方式 · 套数", value: `${order.loanMethod} · ${order.loanCount}` },
                  { label: "合同价", value: `${formatWan(order.contractAmount)} 万` },
                  { label: "申请金额", value: `${formatWan(order.amount)} 万` },
                  {
                    label: "首付比例",
                    value: `${Math.round(((order.contractAmount - order.amount) / order.contractAmount) * 100)}%`,
                  },
                  { label: "订单编号", value: <span className="font-mono">{orderNo}</span> },
                ]}
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={3} title="签单机构" hint="派单结果 · 已签单" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-[8px] bg-primary-soft text-[9px] font-semibold text-primary-text">
                    {order.bankShort ?? "中国"}
                  </span>
                  <div>
                    <p className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                      {bankBranchLabel(order.bankShort, order.branch ?? "浦东分行")}
                      <Pill tone="green">已分配</Pill>
                    </p>
                    <p className="mt-0.5 text-[9px] text-muted-foreground">
                      {order.bankFull ?? "中国银行股份有限公司上海市浦东分行"}
                    </p>
                  </div>
                </div>
                {canReassign ? (
                  <button
                    type="button"
                    onClick={() => void openReassign()}
                    className="inline-flex h-8 items-center rounded-[6px] border border-border-strong px-2.5 text-[10px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
                  >
                    申请改派
                  </button>
                ) : null}
              </div>
              <InfoGrid
                columns={3}
                items={[
                  { label: "信贷员", value: order.officer ?? "周宁" },
                  { label: "信贷员电话", value: order.officerPhone ?? "021-5032 1188" },
                  { label: "给销售政策", value: order.salesPolicy ?? "待补充" },
                  { label: "跟单人", value: order.owner || "唐思远" },
                  { label: "接待人", value: order.receiver || "不指定" },
                  { label: "派单时间", value: order.key === "JK202612004" ? "12-02 15:20" : order.updatedAt },
                ]}
              />
              {(order.reassignments ?? []).filter((item) => item.status === "pending").map((item) => (
                <div key={item.id} className="rounded-[8px] border border-primary-border bg-primary-soft p-3">
                  <p className="text-[10px] font-semibold text-primary-text">
                    待审批改派：{item.fromBranchName} → {item.toBranchName} · {item.toOfficerName}
                  </p>
                  <p className="mt-1 text-[9px] leading-[1.5] text-muted-foreground">
                    申请人 {item.requestedByName}；原因：{item.reason}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <ActionButton onClick={() => void reviewReassign(item.id, true)}>通过改派</ActionButton>
                    <ActionButton variant="secondary" onClick={() => void reviewReassign(item.id, false)}>
                      驳回
                    </ActionButton>
                  </div>
                </div>
              ))}
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={4} title="成本信息" hint="其他成本 · 单笔归集" />
              <InfoGrid
                columns={3}
                items={[
                  { label: "是否有支出", value: order.costIncurred === false ? "无支出" : "有支出" },
                  { label: "成本金额", value: `${formatWan(order.costAmount ?? 0)} 元` },
                  { label: "成本归属", value: "其他成本 · 已归集" },
                  { label: "财务订单", value: <span className="font-mono">{financeNo}</span>, full: true },
                  { label: "成本备注", value: order.costNote ?? "—", full: true },
                ]}
              />
            </div>
          </OrderPanel>

          <OrderPanel>
            <div className="flex flex-col gap-4">
              <SectionTitle index={5} title="客户与资料" hint="敏感字段已脱敏" />
              <div className="grid gap-3 rounded-[8px] bg-[#fbf9f7] p-3 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <p className="text-[9px] text-muted-foreground">主贷人</p>
                  <p className="mt-0.5 text-[11px] font-semibold text-foreground">{order.clientName}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">证件号码</p>
                  <p className="mt-0.5 font-mono text-[10px] text-foreground">{order.clientIdCard}</p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">婚姻 / 工作</p>
                  <p className="mt-0.5 text-[10px] text-foreground">
                    {order.clientMarriage} · {order.clientWork}
                  </p>
                </div>
                <div>
                  <p className="text-[9px] text-muted-foreground">手机号码</p>
                  <p className="mt-0.5 font-mono text-[10px] text-foreground">{order.clientPhone}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[9px] text-muted-foreground">资料 {order.docs}/5：</span>
                {["身份证", "户口本", "婚姻证明", "收入证明", "房产证"].map((item, index) => (
                  <span
                    key={item}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[8.5px]",
                      index < order.docs
                        ? "border-[#b8e6c9] bg-[#e7f8ec] text-[#016630]"
                        : "border-border bg-secondary text-muted-foreground",
                    )}
                  >
                    {index < order.docs ? "✓" : "○"} {item}
                  </span>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(event) => void handleFile(event.target.files?.[0])}
                />
                <ActionButton variant="secondary" onClick={() => fileRef.current?.click()} disabled={uploading}>
                  {uploading ? "上传中…" : "上传附件"}
                </ActionButton>
                <span className="text-[9px] text-text-faint">支持 JPG/PNG/WebP/PDF，单文件 ≤10MB</span>
              </div>
              {(order.attachments?.length ?? 0) > 0 && (
                <ul className="mt-2 divide-y divide-border rounded-[8px] border border-border bg-card">
                  {(order.attachments ?? []).map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 text-[10px]">
                      <span className="min-w-0 truncate text-foreground">{item.fileName}</span>
                      <a
                        href={`/api/v1/orders/${order.id}/attachments/${item.id}`}
                        className="shrink-0 font-semibold text-primary-text hover:underline"
                      >
                        下载
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </OrderPanel>
        </div>

        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard title="当前状态">
            <div className="space-y-0">
              <KV label="业务确认">
                {confirmStatus === "confirmed" ? (
                  <span className="text-[#016630]">已确认</span>
                ) : confirmStatus === "rejected" ? (
                  <span className="text-[#990000]">已驳回 · 待修正</span>
                ) : (
                  <span className="text-[#8a5300]">待确认 · 沈嘉禾</span>
                )}
              </KV>
              <KV label="放款">
                {order.stage === "disbursed" || order.stage === "done"
                  ? `已放款 · ${order.disbursement?.date ?? "12-05"}`
                  : "未登记"}
              </KV>
              <KV label="归档">{order.stage === "done" ? "已归档" : confirmStatus === "confirmed" ? "待放款" : "未归档"}</KV>
              <KV label="财务结算">{confirmStatus === "confirmed" ? "已解锁" : "锁定中"}</KV>
            </div>
            {order.stage === "approval" && canUpdate ? (
              <Link
                href={`/orders/${order.key}/disbursement`}
                className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-[6px] bg-primary text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
              >
                登记放款
              </Link>
            ) : null}
            <p className="mt-2 text-[9px] leading-[1.5] text-muted-foreground">登记放款不依赖业务确认，业务确认仅阻塞归档、结算与绩效。</p>
          </RailCard>

          <RailCard title="财务与政策">
            <div className="space-y-0">
              <KV label="财务订单">
                <span className="font-mono">{financeNo}</span>
              </KV>
              <KV label="财务状态">已生成 · 待回款</KV>
              <KV label="政策快照">2026-12 · V3</KV>
              <KV label="给销售政策">{order.salesPolicy ?? "待补充"}</KV>
              <KV label="测算返点">{formatWan(Math.round(approved * 10))} 元</KV>
            </div>
            <p className="mt-2 text-[9px] leading-[1.5] text-muted-foreground">按实际审批金额测算，最终以回款与归档结果结算。</p>
          </RailCard>

          <RailCard title="订单动态">
            <ol className="space-y-3">
              {order.timeline.map((item, index) => (
                <li key={`${item.at}-${item.title}`} className="relative flex gap-2.5">
                  {index < order.timeline.length - 1 ? (
                    <span aria-hidden="true" className="absolute top-4 left-[3px] h-[calc(100%+4px)] w-px bg-border" />
                  ) : null}
                  <span aria-hidden="true" className="mt-1 size-1.5 shrink-0 rounded-full bg-primary-border" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[9.5px] font-medium text-foreground">{item.title}</p>
                    <p className="text-[9px] leading-[1.45] text-muted-foreground">{item.description}</p>
                  </div>
                  <span className="shrink-0 text-[8.5px] text-text-faint">{item.at}</span>
                </li>
              ))}
            </ol>
          </RailCard>

          <WarningBanner>订单、审批、放款与附件均来自订单服务；财务与绩效状态以服务端为准。</WarningBanner>
        </aside>
      </div>

      <OverlayPanel
        open={reassignOpen}
        onOpenChange={setReassignOpen}
        title="申请改派签单机构？"
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => setReassignOpen(false)}>
              取消
            </ActionButton>
            <ActionButton onClick={() => void submitReassign()} disabled={reassigning}>
              {reassigning ? "提交中…" : "提交改派申请"}
            </ActionButton>
          </>
        }
      >
        <div className="space-y-3 text-[11px]">
          <div className="space-y-1">
            <p className="text-[9px] text-muted-foreground">新签单机构 *</p>
            <select
              className="h-9 w-full rounded-[7px] border border-border bg-card px-2 text-[10px]"
              value={targetBranch}
              onChange={(event) => {
                setTargetBranch(event.target.value);
                setTargetOfficer("");
              }}
            >
              <option value="">请选择新机构</option>
              {branches.map((item) => (
                <option key={item.branch_id} value={item.branch_id}>
                  {item.bank_name} · {item.branch_name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <p className="text-[9px] text-muted-foreground">新信贷员 *</p>
            <select
              className="h-9 w-full rounded-[7px] border border-border bg-card px-2 text-[10px]"
              value={targetOfficer}
              onChange={(event) => setTargetOfficer(event.target.value)}
            >
              <option value="">请选择新信贷员</option>
              {officers
                .filter((item) => String(item.branch_id) === targetBranch)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.phone}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <p className="text-[9px] text-muted-foreground">改派原因 *</p>
            <textarea
              className="min-h-20 w-full rounded-[7px] border border-border bg-card px-2 py-2 text-[10px]"
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              placeholder="说明改派原因，提交后由跟单主管审批。"
            />
          </div>
          <KV label="订单编号">{orderNo}</KV>
          <KV label="当前机构">{order.bankFull ?? "—"}</KV>
          <KV label="当前状态">{STAGE_LABELS[order.stage]}</KV>
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-[8px] border border-primary-border bg-primary-soft px-3 py-2.5 text-[10px] leading-[1.6] text-[#7a4b00]">
          <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            已签单订单改派需跟单主管审批；改派后需重新确认签单信息与成本，已生成订单编号不变。审批通过后原放款条件与业务确认状态将被重置。
          </span>
        </div>
      </OverlayPanel>
    </div>
  );
}

function detailSteps(order: Order): StepperStep[] {
  const disbursed = order.stage === "disbursed" || order.stage === "done";
  const done = order.stage === "done";
  return [
    { label: "报单", hint: "预约已提交", state: "done" },
    { label: "派单", hint: "机构已分配", state: order.stage === "dispatch" ? "on" : "done" },
    { label: "签单确认", hint: "订单已成立", state: order.stage === "sign" ? "on" : order.stage === "dispatch" ? "todo" : "done" },
    {
      label: "贷款合同审批",
      hint: order.approval ? "已通过 · 待业务确认" : "待登记",
      state: order.stage === "approval" ? "done" : order.stage === "dispatch" || order.stage === "sign" ? "todo" : "done",
    },
    {
      label: "放款",
      hint: disbursed ? "已放款" : "待登记",
      state: disbursed ? "done" : order.stage === "approval" ? "on" : "todo",
    },
    { label: "完结归档", hint: done ? "已归档" : "待处理", state: done ? "done" : "todo" },
  ];
}

function BusinessConfirmCard({ order, approved }: { order: Order; approved: number }) {
  const status = order.businessConfirm;
  const diff = approved - order.amount;
  const rejected = status === "rejected";
  const confirmed = status === "confirmed";

  return (
    <section
      className={cn(
        "rounded-[10px] border bg-card",
        confirmed ? "border-[#b8e6c9] bg-[#f7fdf9]" : "border-primary-border bg-[#fffafa]",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-primary-border/60 px-[15px] py-3">
        <div>
          <p className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
            <span className={cn("flex size-4 items-center justify-center rounded-full text-[9px]", rejected ? "bg-[#fff1f1] text-[#990000]" : confirmed ? "bg-[#e7f8ec] text-[#016630]" : "bg-primary-soft text-primary-text")}>
              {confirmed ? "✓" : "!"}
            </span>
            {confirmed ? "业务确认 · 已确认" : rejected ? "业务确认 · 已驳回" : "业务确认 · 待报单人复核"}
          </p>
          <p className="mt-1 text-[9.5px] text-muted-foreground">
            {confirmed
              ? "销售已确认实际审批金额、放款条件与成本金额。"
              : rejected
                ? "销售已驳回，等待跟单人修正后重新提交。"
                : `提交于 2026-12-04 17:20 · 已等待 26 小时 · 复核人沈嘉禾`}
          </p>
        </div>
        <Pill tone={confirmed ? "green" : rejected ? "red" : "red"}>{confirmed ? "已确认" : rejected ? "已驳回" : "待确认"}</Pill>
      </div>
      <div className="grid gap-2 px-[15px] py-3 sm:grid-cols-3">
        <ReviewCell label="实际审批金额" value={`${formatWan(approved)} 万`} hint={`申请 ${formatWan(order.amount)} · 差额 ${diff > 0 ? "+" : ""}${formatWan(diff)}`} negative={diff < 0} />
        <ReviewCell label="放款条件" value={order.approval?.condition ?? "收件收据放款"} hint="放款前需补齐收件收据" />
        <ReviewCell label="成本金额" value={`${formatWan(order.costAmount ?? 0)} 元`} hint="评估费 3,000 + 登记公证 9,000" />
      </div>
      <div className="mx-[15px] rounded-[7px] bg-[#fff7f7] px-3 py-2 text-[9.5px] leading-[1.55] text-[#7a4b00]">
        {confirmed
          ? "业务确认已确认，归档、结算与绩效已解锁。"
          : rejected
            ? "驳回后不取消订单、不阻塞放款；跟单人修正后重新提交，销售需再次确认。"
            : "业务确认未完成不阻塞放款，但会阻塞归档、结算与绩效；销售端仅展示银行简称、实际审批金额、放款条件与成本。"}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-[15px] py-2.5">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-muted-foreground">
          <span>销售可见：{bankName(order.bankShort)}</span>
          <span>实际 {formatWan(approved)} 万</span>
          <span>成本 {formatWan(order.costAmount ?? 0)} 元</span>
        </div>
        <div className="flex gap-2">
          <ActionButton variant="secondary" size="sm" onClick={() => window.alert("已提醒沈嘉禾复核业务确认（演示）")}>
            提醒复核
          </ActionButton>
          <Link
            href={`/sales/orders/${order.key}`}
            className="inline-flex h-[34px] items-center rounded-[6px] border border-border-strong px-3 text-[11px] font-semibold text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            销售端预览
          </Link>
        </div>
      </div>
    </section>
  );
}

function ReviewCell({ label, value, hint, negative = false }: { label: string; value: string; hint: string; negative?: boolean }) {
  return (
    <div className="rounded-[7px] border border-border bg-card px-3 py-2.5">
      <p className="text-[9px] text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-[16px] font-semibold", negative ? "text-[#990000]" : "text-foreground")}>{value}</p>
      <p className={cn("mt-0.5 text-[8.5px]", negative ? "text-[#990000]" : "text-muted-foreground")}>{hint}</p>
    </div>
  );
}
