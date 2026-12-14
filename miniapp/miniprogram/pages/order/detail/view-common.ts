import { fileTypeLabel, formatFileSize } from "../../../utils/attachments";
import { formatDate, formatWan } from "../../../utils/format";
import { TIMELINE_STEPS, type PhaseInfo } from "../../../utils/order";
import type {
  AmountPart,
  AttachmentGroup,
  AttachmentStats,
  BarState,
  HeaderAmounts,
  OrderDetail,
  TimelineStepView,
} from "./types";
import { DISPATCH_SLOTS } from "./types";

/** 详情页通用展示映射：数字、头卡金额、时间线、日期与计数（032 §4.5/§4.7）。 */

export function emptyBar(): BarState {
  return { show: false, noteMain: "", noteSub: "", primaryText: "", action: "" };
}

export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") {
    return 0;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function amountPart(value: string | null | undefined): AmountPart {
  const text = formatWan(value);
  return text === "—" ? { value: "—", unit: "" } : { value: text, unit: "万" };
}

/** 身份证只回显前几位，已有掩码值原样展示（032 §4.5）。 */
export function maskIdCard(value: string | null | undefined): string {
  if (!value) {
    return "";
  }
  if (value.indexOf("*") >= 0) {
    return value;
  }
  if (value.length <= 10) {
    return value;
  }
  return `${value.slice(0, 6)}********${value.slice(-4)}`;
}

export function buildTimeline(phase: PhaseInfo): TimelineStepView[] {
  return TIMELINE_STEPS.map((label, index) => {
    if (phase.timelineDone.indexOf(index) >= 0) {
      return { label, state: "done" };
    }
    return { label, state: phase.timelineOn === index ? "on" : "" };
  });
}

export function appointmentLabel(order: OrderDetail): string {
  if (!order.appointment_date) {
    return "";
  }
  const time = order.appointment_time ? ` ${order.appointment_time.slice(0, 5)}` : "";
  return `${order.appointment_date.slice(0, 10)}${time}`;
}

export function dispatchCategoryCount(order: OrderDetail): number {
  const categories = new Set<string>();
  for (const attachment of order.attachments || []) {
    if (attachment.stage === "dispatch") {
      categories.add(attachment.category);
    }
  }
  return categories.size;
}

/** 报单资料按六类分组，每类保留全部文件（038）；后端已按上传时间倒序返回，前端不重排。 */
export function buildAttachmentGroups(order: OrderDetail): AttachmentGroup[] {
  const files = (order.attachments || []).filter((item) => item.stage === "dispatch");
  return DISPATCH_SLOTS.map((slot) => ({
    category: slot.key,
    label: slot.label,
    files: files
      .filter((item) => item.category === slot.key)
      .map((item) => ({
        id: item.id,
        name: item.original_name,
        metaText: `${fileTypeLabel(item.original_name)} · ${formatFileSize(item.size_bytes)}${item.uploaded_at ? ` · ${formatDate(item.uploaded_at)}` : ""}`,
      })),
  }));
}

export function attachmentStatsOf(groups: AttachmentGroup[]): AttachmentStats {
  let categories = 0;
  let files = 0;
  groups.forEach((group) => {
    if (group.files.length > 0) {
      categories += 1;
      files += group.files.length;
    }
  });
  return { categories, files };
}

export function headerAmountsOf(order: OrderDetail, mode: string, variant: string): HeaderAmounts {
  const approved = order.approval_result === "approved";
  let commercial: string | null = order.commercial_loan_amount;
  let fund: string | null = order.fund_loan_amount;
  if (order.loan_method === "公积金") {
    commercial = null;
  }
  if (order.stage === "disbursed") {
    commercial = order.disbursement_commercial_amount || order.approval_commercial_amount || commercial;
    fund = order.disbursement_fund_amount || order.approval_fund_amount || fund;
  } else if (approved) {
    commercial = order.approval_commercial_amount || commercial;
    fund = order.approval_fund_amount || fund;
  }
  // 纯贷锁定的另一项不显示 0，按 030 口径显示「—」。
  if (order.loan_method === "公积金") {
    commercial = null;
  } else if (order.loan_method === "商贷") {
    fund = null;
  }
  if (mode === "ops") {
    return { commercial, fund, total: order.loan_amount, totalLabel: "贷款总额" };
  }
  if (variant === "ledger" || approved) {
    return {
      commercial,
      fund,
      total: order.approval_amount || order.loan_amount,
      totalLabel: "审批总额",
    };
  }
  return { commercial, fund, total: order.loan_amount, totalLabel: "贷款总额" };
}

export function headerMetaOf(order: OrderDetail, mode: string, variant: string): string {
  if (mode === "ops") {
    if (order.bank_short_name) {
      return order.bank_short_name;
    }
    const intention = order.intention_bank_short || order.intention_bank_name;
    return intention ? `${intention} · 意向` : "";
  }
  const parts: string[] = [];
  const bank = order.bank_short_name || order.intention_bank_short || order.intention_bank_name;
  if (bank) {
    parts.push(bank);
  }
  if (order.loan_method) {
    parts.push(order.loan_method);
  }
  if (variant === "ledger" && order.disbursement_date) {
    parts.push(`${formatDate(order.disbursement_date)} 到账`);
  }
  return parts.join(" · ");
}
