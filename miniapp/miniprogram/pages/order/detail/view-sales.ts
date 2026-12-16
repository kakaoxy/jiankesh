import { maskPhone, yuanToWanInput } from "../../../utils/format";
import { canBusinessConfirm, maintainedCount } from "../../../utils/order";
import type {
  BarState,
  BasicRow,
  CustomerForm,
  HouseForm,
  MerchantLedger,
  OrderDetail,
} from "./types";
import { DISPATCH_SLOT_TOTAL } from "./types";
import { appointmentLabel, dispatchCategoryCount, emptyBar, maskIdCard } from "./view-common";

/** 销售视角展示映射（032 §5.4 标准变体 + 已放款变体）。 */

export function buildBasicRows(order: OrderDetail, variant: string): BasicRow[] {
  const rows: BasicRow[] = [];
  const isEmpty = (value: string | null | undefined) =>
    !value || value === "未分配" || value.indexOf("未分配") === 0;
  const push = (key: string, label: string, value: string | null | undefined) => {
    if (!isEmpty(value)) {
      rows.push({ key, label, value: value as string });
    }
  };
  const pushPhone = (
    key: string,
    label: string,
    name: string | null | undefined,
    phone: string | null | undefined,
  ) => {
    if (isEmpty(name)) {
      return;
    }
    rows.push({
      key,
      label,
      value: name as string,
      phone: phone ? maskPhone(phone) : "",
      rawPhone: phone || "",
    });
  };
  push("store", "签单门店", order.store_name);
  push("agent", "经纪人", order.agent_name);
  if (variant !== "ledger") {
    push("sign_address", "签单地址", order.sign_address || order.appointment_address);
  }
  push("property_address", "物业地址", order.property_address);
  if (variant !== "ledger") {
    push("appointment", "签单时间", appointmentLabel(order));
  }
  push("sales", "业务员", order.sales_name);
  if (order.follow_up_id) {
    pushPhone("follow_up", "跟单人", order.follow_up_name, order.follow_up_phone || null);
    pushPhone("officer", "信贷员", order.officer_name, order.officer_phone);
  }
  push("intention_bank", "想办的银行", order.intention_bank_short || order.intention_bank_name);
  push("loan_method", "贷款方式", order.loan_method);
  return rows;
}

export function houseFormFromOrder(order: OrderDetail): HouseForm {
  return {
    contract_wan: order.contract_amount ? yuanToWanInput(order.contract_amount) : "",
    loan_count: order.loan_count || "",
    multi_child: order.multi_child ? "是" : "否",
    supervision: order.supervision || "",
    supervision_agency: order.supervision_agency || "",
    supervision_agency_name: order.supervision_agency_name || "",
  };
}

export function houseSummaryOf(form: HouseForm): string {
  const parts: string[] = [];
  if (form.contract_wan) {
    parts.push(`合同价 ${form.contract_wan} 万`);
  }
  if (form.loan_count) {
    parts.push(form.loan_count);
  }
  if (form.supervision) {
    parts.push(form.supervision);
  }
  return parts.length > 0 ? parts.join(" · ") : "选填，可后补";
}

export function customerSummaryOf(form: CustomerForm, order: OrderDetail): string {
  const parts: string[] = [];
  if (form.customer_name) {
    parts.push(form.customer_name);
  }
  if (form.customer_phone) {
    parts.push(maskPhone(form.customer_phone));
  }
  parts.push(`资料 ${dispatchCategoryCount(order)}/${DISPATCH_SLOT_TOTAL}`);
  return parts.join(" · ");
}

export function barForSales(
  order: OrderDetail,
  variant: string,
  ledger: MerchantLedger | null,
): BarState {
  if (variant === "ledger") {
    return {
      show: true,
      noteMain: ledger ? ledger.payment_status : "商户账本",
      noteSub: "员工账本 · 仅本人可见",
      primaryText: "返回账本",
      action: "ledger",
    };
  }
  if (canBusinessConfirm(order)) {
    return {
      show: true,
      noteMain: "等你确认",
      noteSub: "确认后钱就锁了",
      primaryText: "去确认",
      action: "business-confirm",
    };
  }
  const maintained = maintainedCount(order);
  if (order.stage === "disbursed" && maintained < 3) {
    return {
      show: true,
      noteMain: `过户材料 ${maintained}/3`,
      noteSub: "钱到了也能补",
      primaryText: "去补材料",
      action: "transfer",
    };
  }
  if (order.stage === "dispatch" || order.stage === "sign") {
    return {
      show: true,
      noteMain: order.stage === "dispatch" ? "预约单" : "等签单",
      noteSub: "取消后这单结束",
      primaryText: "",
      action: "",
      secondaryText: "取消预约",
      secondaryAction: "cancel",
    };
  }
  return emptyBar();
}

export function buildSalesPatch(order: OrderDetail, variant: string): WechatMiniprogram.IAnyObject {
  const houseForm = houseFormFromOrder(order);
  const customerIdCard = maskIdCard(order.customer_id_card);
  const customerForm: CustomerForm = {
    customer_name: order.customer_name || "",
    customer_phone: order.customer_phone || "",
    customer_id_card: customerIdCard,
    marriage: order.marriage || "",
    work_type: order.work_type || "",
  };
  return {
    basicRows: buildBasicRows(order, variant),
    salesAllocationRows: (order.sales_allocations ?? []).map((item) => ({
      key: `${item.role}-${item.sales_id}`,
      initial: item.sales_name.slice(0, 1) || "—",
      name: item.sales_name || "—",
      tag: item.role === "secondary" ? "第二销售人 · 我" : "报单人",
      hint:
        item.role === "secondary"
          ? "贡献比例用于销售人绩效提成计算基数"
          : "自动取得剩余比例",
      percent: String(item.contribution_percent),
    })),
    houseForm,
    houseSummary: houseSummaryOf(houseForm),
    customerForm,
    customerSummary: customerSummaryOf(customerForm, order),
    customerIdLocked: Boolean(customerIdCard),
    customerMasked:
      (order.customer_name || "").indexOf("*") >= 0 ||
      (order.customer_phone || "").indexOf("*") >= 0 ||
      (order.customer_id_card || "").indexOf("*") >= 0,
  };
}
