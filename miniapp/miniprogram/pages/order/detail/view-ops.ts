import { getCachedUser, hasPermission } from "../../../utils/auth";
import {
  formatDate,
  formatRate,
  formatShortDateTime,
  formatWanWithUnit,
  formatYuan,
  todayISO,
} from "../../../utils/format";
import type {
  BarState,
  BasicRow,
  OrderDetail,
  OrderReassignment,
  PolicyTagView,
  ReassignmentView,
} from "./types";
import {
  appointmentLabel,
  dispatchCategoryCount,
  emptyBar,
} from "./view-common";
import { DISPATCH_SLOT_TOTAL } from "./types";

/** 跟单视角展示映射（032 §5.12）。 */

export function buildOpsReportRows(order: OrderDetail): BasicRow[] {
  const rows: BasicRow[] = [];
  const push = (key: string, label: string, value: string | null | undefined) => {
    if (value) {
      rows.push({ key, label, value });
    }
  };
  push("sales", "报单人", order.sales_name);
  push("created", "报单日期", order.created_at ? formatDate(order.created_at, true) : "");
  push("store", "门店", order.store_name);
  push("agent", "经纪人", order.agent_name);
  push("intention_bank", "想办的银行", order.intention_bank_short || order.intention_bank_name);
  push("appointment", "预约签单", appointmentLabel(order));
  push("sign_address", "签单地址", order.sign_address || order.appointment_address);
  rows.push({
    key: "dispatch_files",
    label: "报单文件",
    value: `已传 ${dispatchCategoryCount(order)}/${DISPATCH_SLOT_TOTAL}`,
  });
  return rows;
}

export function buildOpsLoanRows(order: OrderDetail): BasicRow[] {
  const rows: BasicRow[] = [];
  if (order.loan_method) {
    rows.push({ key: "loan_method", label: "贷款方式", value: order.loan_method });
  }
  if (order.commercial_loan_amount) {
    rows.push({
      key: "commercial",
      label: "商贷金额",
      value: formatWanWithUnit(order.commercial_loan_amount),
    });
  }
  if (order.fund_loan_amount) {
    rows.push({
      key: "fund",
      label: "公积金",
      value: formatWanWithUnit(order.fund_loan_amount),
    });
  }
  if (order.loan_amount) {
    rows.push({ key: "total", label: "贷款总额", value: formatWanWithUnit(order.loan_amount) });
  }
  return rows;
}

export function buildPolicyTags(order: OrderDetail): PolicyTagView[] {
  const side = order.sales_policy_side;
  const rate = order.sales_policy_rate;
  if (!side && !rate && order.sales_policy_amount === null) {
    return [];
  }
  const tags: PolicyTagView[] = [];
  if (side && rate !== null) {
    tags.push({
      key: "side",
      text: `${side === "pub" ? "对公" : "对私"} ${formatRate(rate)}‰`,
      tone: side === "pub" ? "purple" : "blue",
      applied: true,
    });
  } else {
    tags.push({ key: "side", text: "政策待解析", tone: "grey", applied: false });
  }
  if (side === "pub" && order.sales_pub_subsidy && order.sales_pub_subsidy_rate !== null) {
    tags.push({
      key: "subsidy",
      text: `对公补贴 ${formatRate(order.sales_pub_subsidy_rate)}‰`,
      tone: "green",
      applied: true,
    });
  }
  const stageApplied = order.sales_stage_mode !== null && order.sales_stage_value !== null;
  tags.push({
    key: "stage",
    text: `阶段政策 ${
      stageApplied
        ? order.sales_stage_mode === "amount"
          ? `${formatYuan(order.sales_stage_value)} 元/单`
          : formatRate(order.sales_stage_value)
        : "不享受"
    }`,
    tone: stageApplied ? "green" : "grey",
    applied: stageApplied,
  });
  const specialApplied = order.sales_special_mode !== null && order.sales_special_value !== null;
  tags.push({
    key: "special",
    text: `特别政策 ${
      specialApplied
        ? order.sales_special_mode === "amount"
          ? `${formatYuan(order.sales_special_value)} 元/单`
          : formatRate(order.sales_special_value)
        : "不享受"
    }`,
    tone: specialApplied ? "green" : "grey",
    applied: specialApplied,
  });
  return tags;
}

export function relativeAppointment(order: OrderDetail): string {
  const iso = order.appointment_date || "";
  if (!iso) {
    return "";
  }
  const today = todayISO();
  const day = iso.slice(0, 10);
  const prefix = day === today ? "今天" : formatDate(day);
  return order.appointment_time ? `${prefix} ${order.appointment_time.slice(0, 5)}` : prefix;
}

export function buildReassignment(
  order: OrderDetail,
  pending: OrderReassignment | null,
): ReassignmentView | null {
  if (!pending) {
    return null;
  }
  return {
    id: pending.id,
    branchName: pending.to_branch_name,
    officerName: pending.to_officer_name,
    reason: pending.reason,
    requestedBy: pending.requested_by_name || "",
    requestedAt: formatShortDateTime(pending.requested_at),
    canReview: hasPermission(getCachedUser(), "order.dispatch.update"),
  };
}

export function barForOps(order: OrderDetail, pendingReassignment: boolean): BarState {
  if (order.stage === "done" || order.stage === "cancelled") {
    return emptyBar();
  }
  const appointment = order.appointment_date
    ? `签单时间${relativeAppointment(order)}`
    : "签单时间还没约";
  const needDisburse =
    order.stage === "approval" &&
    order.approval_result === "approved" &&
    order.business_confirm === "confirmed";
  if (pendingReassignment && needDisburse) {
    return {
      show: true,
      noteMain: "改派待审",
      noteSub: "审核通过后再登记放款",
      primaryText: "",
      action: "",
    };
  }
  if (order.stage === "dispatch") {
    return {
      show: true,
      noteMain: "待派单",
      noteSub: appointment,
      primaryText: "去派单",
      action: "dispatch",
      secondaryText: "反馈取消",
      secondaryAction: "cancel",
    };
  }
  if (order.stage === "sign") {
    return {
      show: true,
      noteMain: "待签单",
      noteSub: appointment,
      primaryText: "去签单",
      action: "sign-confirm",
      secondaryText: "反馈取消",
      secondaryAction: "cancel",
    };
  }
  if (order.stage === "approval" && order.approval_result !== "approved") {
    return {
      show: true,
      noteMain: "等更新",
      noteSub: order.sign_date ? `签单 ${formatDate(order.sign_date)}` : "签单日期待补",
      primaryText: "去更新",
      action: "approval",
      ...(pendingReassignment ? {} : { secondaryText: "申请改派", secondaryAction: "reassign" }),
    };
  }
  if (needDisburse) {
    return {
      show: true,
      noteMain: "等放款",
      noteSub: order.approval_date ? `审批通过 ${formatDate(order.approval_date)}` : "审批已通过",
      primaryText: "去登记",
      action: "disbursement",
      ...(pendingReassignment ? {} : { secondaryText: "申请改派", secondaryAction: "reassign" }),
    };
  }
  if (order.stage === "approval" && order.approval_result === "approved") {
    return {
      show: true,
      noteMain: order.business_confirm === "rejected" ? "已驳回" : "等业务确认",
      noteSub: order.approval_date ? `审批通过 ${formatDate(order.approval_date)}` : "审批已通过",
      primaryText: "",
      action: "",
      ...(pendingReassignment ? {} : { secondaryText: "申请改派", secondaryAction: "reassign" }),
    };
  }
  if (order.stage === "disbursed") {
    return {
      show: true,
      noteMain: "已放款",
      noteSub: order.disbursement_date ? `放款 ${formatDate(order.disbursement_date)}` : "放款已登记",
      primaryText: "去维护过户",
      action: "transfer",
      ...(order.business_confirm === "confirmed"
        ? { secondaryText: "完结", secondaryAction: "complete" }
        : {}),
    };
  }
  return emptyBar();
}

export function buildOpsPatch(order: OrderDetail): WechatMiniprogram.IAnyObject {
  const pending = (order.reassignments || []).find((item) => item.status === "pending") || null;
  const policyTags = buildPolicyTags(order);
  return {
    opsReportRows: buildOpsReportRows(order),
    opsLoanRows: buildOpsLoanRows(order),
    policyTags,
    hasLockedPolicy: policyTags.length > 0,
    policyTotalText:
      order.sales_policy_amount !== null
        ? formatYuan(order.sales_policy_amount, { symbol: true })
        : "—",
    policyVersionText: order.sales_policy_version_no ? `V${order.sales_policy_version_no}` : "",
    reassignment: buildReassignment(order, pending),
  };
}

export function hasPendingReassignment(order: OrderDetail): boolean {
  return (order.reassignments || []).some((item) => item.status === "pending");
}
