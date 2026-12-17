import type { FinanceDueState, FinanceOrderListItem, FinanceOrderStatus } from "@/lib/api/finance";
import type { FinancePillTone } from "@/components/custom/finance/finance-ui";

/** 财务订单状态 → 文案 + 胶囊色（设计稿 V1.4：待放款灰、待结算琥珀、部分结算蓝、已结清绿）。 */
export const FINANCE_STATUS_META: Record<
  FinanceOrderStatus,
  { label: string; tone: FinancePillTone }
> = {
  wait_disburse: { label: "待放款", tone: "grey" },
  todo: { label: "待结算", tone: "amber" },
  partial: { label: "部分结算", tone: "blue" },
  done: { label: "已结清", tone: "green" },
};

export type FinanceDueLine = {
  kind: "应收" | "应付";
  text: string;
  tone: "over" | "soon" | "ok";
};

/**
 * 账本列表「到期提醒」两行：与设计稿 Main.dc.html dueLine 一致。
 * - settled → 已结清（绿/中性）
 * - pending 或无到期日 → 放款后起算（绿/中性）
 * - over → `MM-DD · 逾期 N 天`（红）
 * - soon（含今天）→ `MM-DD · 剩 N 天` / `今天到期`（橙）
 * - later → `MM-DD · 剩 N 天`（中性）
 */
export function buildDueLine(
  kind: "应收" | "应付",
  state: FinanceDueState,
  dueDate: string | null | undefined,
  note: string,
): FinanceDueLine {
  if (state === "settled") return { kind, text: "已结清", tone: "ok" };
  if (state === "pending" || !dueDate) return { kind, text: "放款后起算", tone: "ok" };
  const text = `${dueDate.slice(5, 10)} · ${note || (state === "over" ? "已逾期" : "待到期")}`;
  const tone = state === "over" ? "over" : state === "soon" ? "soon" : "ok";
  return { kind, text, tone };
}

export function dueToneClass(tone: FinanceDueLine["tone"]): string {
  if (tone === "over") return "text-danger-deep";
  if (tone === "soon") return "text-pill-orange-ink";
  return "text-muted-foreground";
}

/** 导出字段固定 21 列、四组（045 / 048）。总览与详情导出抽屉共用，禁止另写一套。 */
export const FINANCE_EXPORT_GROUPS = [
  {
    name: "订单信息",
    cols: [
      "财务订单号",
      "按揭订单号",
      "客户姓名",
      "签单机构",
      "签单日期",
      "放款日期",
      "放款商贷额（万元）",
      "销售人",
      "财务订单状态",
    ],
  },
  {
    name: "对银行应收（积分）",
    cols: ["应收合计（积分）", "已收合计（积分）", "未收合计（积分）", "应收到期日"],
  },
  {
    name: "对员工应付（积分）",
    cols: [
      "应付合计（积分）",
      "已付合计（积分）",
      "未付合计（积分）",
      "是否垫付",
      "垫付补贴（积分）",
      "应付到期日",
    ],
  },
  {
    name: "成本（不计入应收应付）",
    cols: ["成本金额（元）", "成本备注"],
    cost: true,
  },
] as const;

export const FINANCE_EXPORT_COL_COUNT = FINANCE_EXPORT_GROUPS.reduce(
  (sum, group) => sum + group.cols.length,
  0,
);

/** 列表/详情头部的成本徽标文案：有成本 ¥4,000.00 / 有成本 −¥500.00。 */
export function costBadgeText(item: Pick<FinanceOrderListItem, "has_cost" | "cost_amount">): string {
  if (!item.has_cost) return "";
  const numeric = Number(item.cost_amount);
  const abs = Math.abs(Number.isFinite(numeric) ? numeric : 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return numeric < 0 ? `有成本 −¥${abs}` : `有成本 ¥${abs}`;
}

/** 提醒/详情里「员工应付」是否可登记首款（前端禁用条件，同时后端兜底）。 */
export function canPay(item: Pick<FinanceOrderListItem, "disbursed" | "payable_out">): boolean {
  return item.disbursed && Number(item.payable_out) > 0;
}

export function canReceive(
  item: Pick<FinanceOrderListItem, "disbursed" | "receivable_out">,
): boolean {
  return item.disbursed && Number(item.receivable_out) > 0;
}
