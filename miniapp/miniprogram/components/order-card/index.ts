import {
  displayName,
  formatDate,
  formatDateTime,
  formatWan,
  relativeDateTime,
} from "../../utils/format";
import { getCachedUser } from "../../utils/auth";
import {
  appointmentNoText,
  loanMethodShort,
  mainCommercialAmount,
  maintainedCount,
  orderDisplayNo,
  pillClass,
  resolvePhase,
  type Order,
} from "../../utils/order";

interface CardView {
  orderNo: string;
  appointmentText: string;
  pillText: string;
  pillClass: string;
  name: string;
  store: string;
  amountLabel: string;
  amountValue: string;
  subLine: string;
  footerLeft: string;
  footerAction: string;
  topLeft: string;
  detailLine: string;
  collaboration: boolean;
}

function buildSalesView(order: Order): CardView {
  const phase = resolvePhase(order, "sales");
  const name = displayName(order.customer_name);
  const store = order.store_name || "";
  const amount = mainCommercialAmount(order);
  const user = getCachedUser();
  const collaboration = Boolean(user && order.sales_id && order.sales_id !== user.id);
  const amountLabel = order.loan_method === "公积金" ? "公积金" : "商贷";
  const subParts = [
    order.intention_bank_short || order.bank_short_name || "",
    loanMethodShort(order.loan_method),
    formatDate(order.appointment_date),
  ].filter(Boolean);
  let footerLeft = "";
  if (phase.key === "business_pending" || phase.key === "approval_rejected") {
    footerLeft = `待业务确认 · ${formatDate(order.approval_date)} 审批通过`;
  } else if (phase.key === "disbursed" && maintainedCount(order) < 3) {
    footerLeft = `过户材料 已维护 ${maintainedCount(order)}/3`;
  } else if (order.stage === "dispatch") {
    footerLeft = `等派单 · 预约 ${relativeDateTime(order.appointment_date, order.appointment_time)}`;
  } else if (order.stage === "sign") {
    footerLeft = `等签单 · 预约 ${relativeDateTime(order.appointment_date, order.appointment_time)}`;
  } else if (order.stage === "approval") {
    footerLeft = order.approval_result === "approved" ? "审批通过 · 等业务确认" : "审批中";
  } else if (order.stage === "disbursed") {
    footerLeft = `已放款 · ${formatDate(order.disbursement_date)}`;
  } else if (order.stage === "done") {
    footerLeft = `已完结 · ${formatDate(order.completed_at)}`;
  } else {
    footerLeft = "已取消";
  }
  return {
    orderNo: orderDisplayNo(order),
    appointmentText: appointmentNoText(order),
    pillText: phase.label,
    pillClass: pillClass(phase.tone),
    name,
    store,
    amountLabel,
    amountValue: amount === null ? "—" : formatWan(amount),
    subLine: subParts.join(" · "),
    footerLeft,
    footerAction:
      !collaboration && phase.key === "disbursed" && maintainedCount(order) < 3
        ? "去补材料"
        : "查看详情",
    topLeft: "",
    detailLine: "",
    collaboration,
  };
}

function buildOpsView(order: Order): CardView {
  const phase = resolvePhase(order, "ops");
  const isSigned = Boolean(order.order_no);
  const method = loanMethodShort(order.loan_method);
  const fund = order.fund_loan_amount ? `公积金 ${formatWan(order.fund_loan_amount)} 万` : "纯商贷";
  const nameLine = `${displayName(order.customer_name)} · ${method} · ${fund}`;
  const areaLine = isSigned
    ? `签单 ${formatDate(order.sign_date)} · ${order.bank_full_name || order.bank_branch_name || ""} · ${order.officer_name || ""}`
    : `${order.store_name || ""} · 签单地址 ${order.appointment_address || "—"}`;
  let action = "查看详情";
  if (phase.key === "dispatch") {
    action = "去派单";
  } else if (phase.key === "sign") {
    action = "去签单";
  } else if (phase.key === "approval_pending") {
    action = "去更新";
  } else if (phase.key === "pending_disbursement") {
    action = "去登记";
  } else if (phase.key === "disbursed") {
    action = "去维护过户";
  }
  return {
    orderNo: orderDisplayNo(order),
    appointmentText: appointmentNoText(order),
    pillText: phase.label,
    pillClass: pillClass(phase.tone),
    name: nameLine,
    store: areaLine,
    amountLabel: "商贷",
    amountValue: order.commercial_loan_amount ? formatWan(order.commercial_loan_amount) : "—",
    subLine: "",
    footerLeft: isSigned
      ? `审批通过 ${formatDate(order.approval_date)}`
      : `报单 ${formatDate(order.created_at)} · ${order.sales_name || ""} · ${order.intention_bank_short || "—"}`,
    footerAction: action,
    topLeft: isSigned
      ? order.order_no || ""
      : relativeDateTime(order.appointment_date, order.appointment_time),
    detailLine: "",
    collaboration: false,
  };
}

Component({
  properties: {
    order: {
      type: Object,
      value: {} as Order,
    },
    mode: {
      type: String,
      value: "sales",
    },
  },
  data: {
    view: {} as CardView,
    isOps: false,
  },
  observers: {
    "order, mode"(order: Order, mode: string) {
      if (!order || !order.id) {
        return;
      }
      this.setData({
        isOps: mode === "ops",
        view: mode === "ops" ? buildOpsView(order) : buildSalesView(order),
      });
    },
  },
  methods: {
    onTap() {
      this.triggerEvent("tap", { id: this.data.view && (this.properties.order as Order).id });
    },
  },
});
