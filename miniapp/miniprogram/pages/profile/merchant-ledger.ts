/** 商户账本（032 §5.8）：后端聚合接口分页装载与卡片/汇总映射，供 pages/profile 页内切换使用。 */
import type { components } from "../../../types/api";
import { formatDate, formatRate, formatWan, formatYuan } from "../../utils/format";
import { resolvePhaseState } from "../../utils/order";
import { request } from "../../utils/request";

type LedgerItem = components["schemas"]["MerchantLedgerListItem"];
type LedgerListResponse = components["schemas"]["MerchantLedgerListResponse"];

export const MERCHANT_PAGE_SIZE = 20;

export interface MerchantLedgerCard {
  id: number;
  orderNo: string;
  name: string;
  storeLine: string;
  pillText: string;
  pillTone: string;
  pointsText: string;
  stageText: string;
  specialText: string;
  adjustText: string;
  payable: string;
  paid: string;
  unpaid: string;
  footText: string;
}

export interface MerchantLedgerSummary {
  payable: number;
  paid: number;
  unpaid: number;
  payableText: string;
  paidText: string;
  unpaidText: string;
  count: number;
  paidOff: number;
  partial: number;
  unpaidCount: number;
  avg: string;
}

export function emptyMerchantSummary(): MerchantLedgerSummary {
  return {
    payable: 0,
    paid: 0,
    unpaid: 0,
    payableText: "0",
    paidText: "0",
    unpaidText: "0",
    count: 0,
    paidOff: 0,
    partial: 0,
    unpaidCount: 0,
    avg: "—",
  };
}

export function buildMerchantCard(item: LedgerItem): MerchantLedgerCard {
  const ledger = item.ledger;
  const payable = Number(ledger.payable);
  const base =
    payable -
    (ledger.stage_enabled ? Number(ledger.stage_amount) : 0) -
    (ledger.special_enabled ? Number(ledger.special_amount) : 0) -
    (ledger.adjust_direction === "increase" ? Number(ledger.adjust_amount) : 0) +
    (ledger.adjust_direction === "decrease" ? Number(ledger.adjust_amount) : 0);
  const adjust =
    ledger.adjust_direction === "none" || Number(ledger.adjust_amount) === 0
      ? "手动调整 0"
      : `手动调整 ${ledger.adjust_direction === "increase" ? "+" : "-"}${formatYuan(
          ledger.adjust_amount,
        )}`;
  const phase = resolvePhaseState(
    item.stage,
    item.approval_result,
    item.business_confirm,
    null,
    "sales",
  );
  let footText = `${phase.label} · 账本已记录`;
  if (
    item.stage === "approval" &&
    item.approval_result === "approved" &&
    item.business_confirm === "pending"
  ) {
    footText = `${formatDate(item.approval_date)} 审批通过 · 待业务确认`;
  } else if (item.stage === "disbursed" || item.stage === "done") {
    footText = `${formatDate(item.disbursement_date)} 已放款到账`;
  } else if (item.stage === "dispatch") {
    footText = "待派单 · 账本已记录";
  }
  return {
    id: item.order_id,
    orderNo: item.order_no || "还没编号",
    name: item.customer_name || "—",
    storeLine: `${item.store_name || "—"} · ${item.bank_short_name || "—"}${
      item.loan_method || ""
    } · 商贷 ${
      item.loan_method === "公积金" ? "—" : `${formatWan(item.commercial_loan_amount)} 万`
    }`,
    pillText: ledger.payment_status,
    pillTone:
      ledger.payment_status === "已付清"
        ? "green"
        : ledger.payment_status === "部分支付"
          ? "amber"
          : "red",
    pointsText: `点数 ${formatRate(ledger.points_rate)}‰（基础 ${formatYuan(base)} 元）`,
    stageText: ledger.stage_enabled
      ? `阶段 +${formatYuan(ledger.stage_amount)} 元`
      : "阶段 不享受",
    specialText: ledger.special_enabled
      ? `特别 +${formatYuan(ledger.special_amount)} 元`
      : "特别 不享受",
    adjustText: adjust,
    payable: formatYuan(payable),
    paid: formatYuan(ledger.paid),
    unpaid: formatYuan(ledger.unpaid),
    footText,
  };
}

export function buildMerchantSummary(response: LedgerListResponse): MerchantLedgerSummary {
  const summary = emptyMerchantSummary();
  summary.payable = Number(response.summary.payable);
  summary.paid = Number(response.summary.paid);
  summary.unpaid = Number(response.summary.unpaid);
  summary.count = response.summary.count;
  summary.paidOff = response.summary.paid_count;
  summary.partial = response.summary.partial_count;
  summary.unpaidCount = response.summary.unpaid_count;
  summary.payableText = formatYuan(summary.payable);
  summary.paidText = formatYuan(summary.paid);
  summary.unpaidText = formatYuan(summary.unpaid);
  summary.avg = summary.count > 0 ? formatYuan(summary.payable / summary.count) : "—";
  return summary;
}

export async function loadMerchantLedger(page: number): Promise<{
  summary: MerchantLedgerSummary;
  cards: MerchantLedgerCard[];
  total: number;
  page: number;
}> {
  const response = await request<LedgerListResponse>(
    `/orders/merchant-ledgers?page=${page}&page_size=${MERCHANT_PAGE_SIZE}`,
  );
  const cards = response.items.map(buildMerchantCard);
  return {
    summary: buildMerchantSummary(response),
    cards,
    total: response.total,
    page: response.page,
  };
}
