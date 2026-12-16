"use client";

import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Lock, PencilLine } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { RailCard, WarningBanner } from "@/components/custom/orders/order-ui";
import { OrderAttachmentsRail } from "@/components/custom/orders/order-attachment-slots";
import { SalesPolicyTags } from "@/components/custom/orders/sales-policy-tags";
import { cn } from "@/lib/utils";
import { formatMoney, formatWan } from "@/lib/orders/presentation";
import type { Order, SalesPolicyDetail } from "@/lib/orders/types";

export function SignConfirmAside({
  order,
  orderNo,
  financeNo,
  policy,
  policyTotal,
  policyDetail,
  signDate,
  clientName,
  costIncurred,
  costValue,
  address,
  propertyAddress,
  supervision,
  agency,
  loanAmount,
  commercialAmount,
  fundAmount,
  editable = false,
  policyEditing = false,
  onEditOrderNo,
}: {
  order: Order;
  orderNo: string;
  financeNo: string;
  policy: string;
  /** 政策未解析完成（ready=false）时传 undefined，显示「—」而不是伪造 0 元。 */
  policyTotal?: number;
  policyDetail?: SalesPolicyDetail;
  signDate: string;
  clientName: string;
  costIncurred: boolean;
  costValue: number;
  address: string;
  propertyAddress: string;
  supervision: string;
  agency: string;
  loanAmount?: number;
  commercialAmount?: number;
  fundAmount?: number;
  editable?: boolean;
  policyEditing?: boolean;
  onEditOrderNo?: () => void;
}) {
  const missingRequired = [
    !signDate && "签单日期",
    !address.trim() && "签约地址",
    !clientName.trim() && "主贷人姓名",
    !propertyAddress.trim() && "物业地址",
  ].filter(Boolean) as string[];

  return (
        <aside className="flex min-w-0 flex-col gap-3.5">
          <RailCard
            title="订单编号"
            className="border-primary-border bg-danger-row"
            action={
              editable ? (
                <button
                  type="button"
                  onClick={onEditOrderNo}
                  className="flex items-center gap-1 text-[12px] font-semibold text-primary hover:underline"
                >
                  <PencilLine aria-hidden="true" className="size-3" />
                  修改编号
                </button>
              ) : null
            }
          >
            <div className="rounded-[8px] border border-dashed border-primary-border bg-card px-3 py-3 text-center">
              <p className="text-[12px] text-muted-foreground">
                {editable ? "提交前可修改" : "签单确认后生成"}
              </p>
              <p className="mt-1 font-mono text-[18px] font-semibold tracking-[0.04em] text-primary-text">{orderNo}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">JK + 签单年月 + 至少 3 位序号</p>
            </div>
            <p className="mt-2 flex items-center gap-1 text-[12px] text-muted-foreground">
              <Lock aria-hidden="true" className="size-3" />
              {editable ? "确认提交后编号锁定，不可修改" : "提交后编号锁定，不可修改"}
            </p>
          </RailCard>

          <RailCard title="政策快照">
            <div className="space-y-2 text-[12px]">
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">锁定状态</span>
                <span className="font-semibold text-foreground">{policyEditing ? "提交后重算" : "签单后锁定"}</span>
              </p>
              <div className="border-t border-divider-users pt-2">
                <SalesPolicyTags
                  detail={policyEditing ? undefined : policyDetail}
                  fallback={policyEditing ? "按新机构重算" : policy}
                />
              </div>
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">销售政策合计</span>
                <span className="font-semibold text-foreground">{policyEditing || policyTotal === undefined ? "—" : `${formatMoney(policyTotal)} 元`}</span>
              </p>
              <p className="flex items-center gap-1 border-t border-divider-users pt-2 text-[12px] text-pill-green-ink">
                <CheckCircle2 aria-hidden="true" className="size-3" />
                {policyEditing ? "按当前机构、签单日期与商贷金额重新匹配" : `按签单日期 ${signDate || "（待填写）"} 匹配`}
              </p>
            </div>
          </RailCard>

          <RailCard title="财务订单">
            <div className="space-y-2 text-[12px]">
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">财务单号</span>
                <span className="font-mono font-semibold text-foreground">{financeNo}</span>
              </p>
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">商贷金额</span>
                <span className="font-semibold text-foreground">
                  {formatWan(commercialAmount ?? 0)} 万
                </span>
              </p>
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">贷款合计</span>
                <span className="font-medium text-muted-foreground">
                  {formatWan(loanAmount ?? order.amount)} 万
                </span>
              </p>
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">公积金</span>
                <span className="font-medium text-muted-foreground">
                  {formatWan(fundAmount ?? 0)} 万
                </span>
              </p>
              <p className="flex justify-between gap-2">
                <span className="text-muted-foreground">成本</span>
                <span className="font-semibold text-foreground">{costIncurred ? `${formatMoney(costValue)} 元` : "无支出"}</span>
              </p>
              <p className="text-[12px] leading-[1.5] text-muted-foreground">
                签单确认时同步生成，审批通过后进入回款与结算流程。
              </p>
            </div>
          </RailCard>

          <RailCard title="提交前检查">
            <ul className="space-y-2">
              <CheckLine
                ok={missingRequired.length === 0}
                label="必填信息完整"
                hint={
                  missingRequired.length > 0
                    ? `需补${missingRequired.join("、")}`
                    : "日期、签约地址、物业地址与主贷人姓名"
                }
              />
              <CheckLine ok={(order.attachments?.length ?? 0) > 0} label={`资料 ${order.attachments?.length ?? 0} 份`} hint={(order.attachments?.length ?? 0) > 0 ? "可在本页签单资料查看" : "暂无资料，可在本页补充"} />
              <CheckLine ok={supervision === "不监管" || Boolean(agency)} label="监管信息已确认" hint={supervision === "不监管" ? supervision : agency ? `${supervision} · ${agency}` : supervision} />
              <CheckLine
                ok={!costIncurred || costValue !== 0}
                label="成本金额有效"
                hint={costIncurred ? `${formatMoney(costValue)} 元` : "无支出"}
              />
            </ul>
          </RailCard>

          <OrderAttachmentsRail order={order} />

          <WarningBanner>
            提交即视为订单成立；签单日期与金额同步至财务订单，成本金额单笔登记于按揭订单、不计入本财务订单应收应付，不冲减余额；后续变更需走改派/更正审批。
          </WarningBanner>
        </aside>
  );
}

export function SignConfirmDialog({
  open,
  onOpenChange,
  order,
  orderNo,
  signDate,
  propertyAddress,
  clientName,
  costIncurred,
  costValue,
  loanAmount,
  commercialAmount,
  fundAmount,
  policyDetail,
  onConfirm,
  submitting = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  order: Order;
  orderNo: string;
  signDate: string;
  propertyAddress: string;
  clientName: string;
  costIncurred: boolean;
  costValue: number;
  loanAmount?: number;
  commercialAmount?: number;
  fundAmount?: number;
  policyDetail?: SalesPolicyDetail;
  onConfirm: () => void;
  submitting?: boolean;
}) {
  return (
      <OverlayPanel
        open={open}
        onOpenChange={onOpenChange}
        title="提交签单确认并生成订单编号？"
        submitting={submitting}
        icon={<AlertTriangle aria-hidden="true" className="size-[18px]" />}
        footer={
          <>
            <ActionButton variant="secondary" onClick={() => onOpenChange(false)} disabled={submitting}>
              返回检查
            </ActionButton>
            <ActionButton onClick={onConfirm} disabled={submitting}>
              {submitting ? "提交中…" : "确认提交"}
            </ActionButton>
          </>
        }
      >
        <div className="space-y-2 text-[13px]">
          <Row label="主贷人 / 机构" value={`${clientName || "未填写"} · ${order.bankShort || "未登记"}${order.branch ? ` ${order.branch}` : ""}`} />
          <Row label="签单日期" value={signDate} />
          <Row label="物业地址" value={propertyAddress || "—"} />
          <Row
            label="申请商贷"
            value={
              <>
                {commercialAmount === undefined ? "—" : `${formatWan(commercialAmount)} 万`}
                <span className="block text-[12px] font-normal text-muted-foreground">
                  公积金 {fundAmount === undefined ? "—" : `${formatWan(fundAmount)} 万`} · 合计{" "}
                  {formatWan(loanAmount ?? order.amount)} 万
                </span>
              </>
            }
          />
          <div className="rounded-[8px] border border-divider-users bg-surface-raised px-3 py-2.5">
            <SalesPolicyTags
              detail={policyDetail}
              fallback="政策待解析，请返回检查后重试"
              hint={
                policyDetail?.versionNo != null
                  ? `签单确认锁定 · V${policyDetail.versionNo}`
                  : "签单确认锁定"
              }
            />
            <p className="mt-2 flex items-baseline justify-between gap-3 border-t border-divider-users pt-2 text-[13px]">
              <span className="text-muted-foreground">销售政策合计</span>
              <span className="font-semibold text-foreground">
                {policyDetail ? `${formatMoney(policyDetail.amount)} 元` : "—"}
              </span>
            </p>
          </div>
          <Row label="成本金额" value={costIncurred ? `${formatMoney(costValue)} 元` : "无支出"} />
          <Row label="将生成编号" value={<span className="font-mono font-semibold text-primary-text">{orderNo}</span>} />
        </div>
        <div className="mt-4 flex items-start gap-2 rounded-[8px] bg-pill-amber px-3 py-2.5 text-[12px] leading-[1.6] text-pill-amber-ink">
          <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>
            提交后订单成立，编号、政策快照与财务订单同时锁定；签单信息如需更正，须由跟单主管发起变更审批。
          </span>
        </div>
      </OverlayPanel>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <p className="flex items-start justify-between gap-4 border-b border-divider-users pb-2 text-[13px]">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground">{value}</span>
    </p>
  );
}

function CheckLine({ ok, label, hint }: { ok: boolean; label: string; hint: string }) {
  return (
    <li className="flex items-start gap-2">
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border text-[12px]",
          ok ? "bg-pill-green text-pill-green-ink" : "bg-pill-amber text-pill-amber-ink",
        )}
      >
        {ok ? "✓" : "!"}
      </span>
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        <p className="text-[12px] text-muted-foreground">{hint}</p>
      </div>
    </li>
  );
}
