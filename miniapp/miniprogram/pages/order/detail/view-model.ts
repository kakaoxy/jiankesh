import { appointmentNoText, resolvePhase } from "../../../utils/order";
import { buildLedgerPatch } from "./ledger";
import {
  amountPart,
  attachmentStatsOf,
  buildAttachmentGroups,
  buildTimeline,
  headerAmountsOf,
  headerMetaOf,
} from "./view-common";
import { barForSales, buildSalesPatch } from "./view-sales";
import { buildOpsPatch, barForOps, hasPendingReassignment } from "./view-ops";
import type { MerchantLedger, OrderDetail } from "./types";
import { displayName } from "../../../utils/format";

/** 订单详情页视图模型：一次生成首屏渲染数据（032 §5.4/§5.12）。 */

export function buildOrderView(
  order: OrderDetail,
  mode: "sales" | "ops",
  variant: "standard" | "ledger",
  ledger: MerchantLedger | null,
): WechatMiniprogram.IAnyObject {
  const phase = resolvePhase(order, mode);
  const totals = headerAmountsOf(order, mode, variant);
  const attachmentGroups = buildAttachmentGroups(order);
  const modePatch = mode === "sales" ? buildSalesPatch(order, variant) : buildOpsPatch(order);
  const bar =
    mode === "sales"
      ? barForSales(order, variant, ledger)
      : barForOps(order, hasPendingReassignment(order));
  return {
    order,
    phase,
    timeline: buildTimeline(phase),
    headerNo: order.order_no || "还没编号",
    appointmentNo: appointmentNoText(order),
    headerName: displayName(order.customer_name),
    headerMeta: headerMetaOf(order, mode, variant),
    amountCommercial: amountPart(totals.commercial),
    amountFund: amountPart(totals.fund),
    amountTotal: amountPart(totals.total),
    amountTotalLabel: totals.totalLabel,
    attachmentGroups,
    attachmentStats: attachmentStatsOf(attachmentGroups),
    ...modePatch,
    bar,
  };
}

/** 账本加载成功后刷新变体底部栏（已放款账本变体第一行显示支付状态）。 */
export function buildLedgerBar(
  order: OrderDetail,
  variant: "standard" | "ledger",
  ledger: MerchantLedger,
): WechatMiniprogram.IAnyObject {
  return { bar: barForSales(order, variant, ledger) };
}

export { buildLedgerPatch };
