/** 我的账本（销售积分，032 §5.10）：数据装载与卡片/汇总映射，供 pages/profile 页内切换使用。 */
import { formatPoints, formatRate, formatWan, formatYuan } from "../../utils/format";
import { getCachedUser } from "../../utils/auth";
import type { Order } from "../../utils/order";
import { request } from "../../utils/request";

export interface SalesLedgerCard {
  id: number;
  orderNo: string;
  name: string;
  storeLine: string;
  tags: { text: string; tone: string }[];
  total: string;
  settled: string;
  pending: string;
  status: string;
  statusTone: "green" | "amber" | "grey";
  footLeft: string;
  canSettle: boolean;
  rawAmount: number;
}

export interface SalesLedgerSummary {
  total: number;
  settled: number;
  pending: number;
  totalText: string;
  settledText: string;
  pendingText: string;
  count: number;
  settledCount: number;
  pendingPaymentCount: number;
  pendingSettleCount: number;
  avg: string;
}

export function emptySalesSummary(): SalesLedgerSummary {
  return {
    total: 0,
    settled: 0,
    pending: 0,
    count: 0,
    settledCount: 0,
    pendingPaymentCount: 0,
    pendingSettleCount: 0,
    avg: "—",
    totalText: "0",
    settledText: "0",
    pendingText: "0",
  };
}

function buildTags(order: Order): { text: string; tone: string }[] {
  const tags: { text: string; tone: string }[] = [];
  if (order.sales_policy_side === "pub") {
    tags.push({ text: "对公", tone: "tag-purple" });
  } else if (order.sales_policy_side === "pri") {
    tags.push({ text: "对私", tone: "tag-blue" });
  }
  if (order.sales_pub_subsidy) {
    tags.push({
      text: `历史对公补贴 ${formatRate(order.sales_pub_subsidy_rate)}‰`,
      tone: "tag-green",
    });
  }
  if (order.sales_stage_value !== null && order.sales_stage_value !== undefined) {
    const value =
      order.sales_stage_mode === "ratio"
        ? `${formatRate(order.sales_stage_value)}‰`
        : formatPoints(order.sales_stage_value, { perOrder: true });
    tags.push({ text: `阶段 ${value}`, tone: "tag-green" });
  } else {
    tags.push({ text: "阶段 不享受", tone: "tag-grey" });
  }
  if (order.sales_special_value !== null && order.sales_special_value !== undefined) {
    const value =
      order.sales_special_mode === "ratio"
        ? `${formatRate(order.sales_special_value)}‰`
        : formatPoints(order.sales_special_value, { perOrder: true });
    tags.push({ text: `特别 ${value}`, tone: "tag-green" });
  } else {
    tags.push({ text: "特别 不享受", tone: "tag-grey" });
  }
  if (tags.length === 0) {
    tags.push({ text: "政策待解析", tone: "tag-grey" });
  }
  return tags;
}

/** 拉全本人已签单订单（最多 10 页 ×100），按签单日期倒序生成账本卡。 */
export async function loadSalesLedger(): Promise<{
  summary: SalesLedgerSummary;
  cards: SalesLedgerCard[];
}> {
  const orders: Order[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const response = await request<{ items: Order[]; total: number }>(
      `/orders?scope=sales&page=${page}&page_size=100`,
    );
    orders.push(...response.items);
    if (response.items.length < 100 || orders.length >= response.total) {
      break;
    }
  }
  const userId = getCachedUser()?.id;
  const signed = orders
    .filter(
      (order) =>
        Boolean(userId) &&
        order.sales_id === userId &&
        order.sales_policy_amount !== null &&
        order.sales_policy_amount !== undefined,
    )
    .sort((left, right) => (right.sign_date || "").localeCompare(left.sign_date || ""));
  const summary = emptySalesSummary();
  summary.count = signed.length;
  const cards: SalesLedgerCard[] = signed.map((order) => {
    const amount = Number(order.sales_policy_amount || 0);
    const settled = Boolean(order.personal_settled_at);
    const isDisbursed = order.stage === "disbursed" || order.stage === "done";
    const status = settled ? "已结算" : isDisbursed ? "待回款" : "待结算";
    const tone = settled ? "green" : isDisbursed ? "amber" : "grey";
    const sideText =
      order.sales_policy_side === "pub"
        ? "对公"
        : order.sales_policy_side === "pri"
          ? "对私"
          : "政策待解析";
    summary.total += amount;
    if (settled) {
      summary.settled += amount;
      summary.settledCount += 1;
    } else if (isDisbursed) {
      summary.pendingPaymentCount += 1;
    } else {
      summary.pendingSettleCount += 1;
    }
    return {
      id: order.id,
      orderNo: order.order_no || "还没编号",
      name: `${order.customer_name || "—"}`,
      storeLine: `${order.store_name || "—"} · ${order.bank_short_name || order.intention_bank_short || "—"}${order.loan_method || ""} · 商贷 ${formatWan(order.commercial_loan_amount)} 万`,
      tags: buildTags(order),
      total: formatYuan(amount),
      settled: settled ? formatYuan(amount) : "0",
      pending: settled ? "0" : formatYuan(amount),
      status,
      statusTone: tone,
      footLeft: `签单定的 · ${sideText}${settled ? " · 已到账" : isDisbursed ? " · 等回款" : ""}`,
      canSettle: !settled && isDisbursed,
      rawAmount: amount,
    };
  });
  summary.pending = summary.total - summary.settled;
  summary.totalText = formatYuan(summary.total);
  summary.settledText = formatYuan(summary.settled);
  summary.pendingText = formatYuan(summary.pending);
  summary.avg = summary.count > 0 ? formatYuan(summary.total / summary.count) : "—";
  return { summary, cards };
}
