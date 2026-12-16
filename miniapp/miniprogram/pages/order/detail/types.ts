import type { components } from "../../../../types/api";
import type { Order } from "../../../utils/order";
import { DISPATCH_SLOTS as ATTACHMENT_DISPATCH_SLOTS } from "../../../utils/attachments";

/** 订单详情页类型：接口字段均消费 OpenAPI 生成类型（MP-01）。 */

export type OrderReassignment = components["schemas"]["OrderReassignmentResponse"];

/** 订单详情仍以 OrderResponse 为唯一数据源（follow_up_phone 已由生成类型下发）。 */
export type OrderDetail = Order;

/** 商户账本：D3 新契约，直接使用生成类型。 */
export type MerchantLedger = components["schemas"]["MerchantLedgerResponse"];

export interface PolicyValues {
  points_rate: string;
  stage_enabled: boolean;
  stage_amount: string;
  special_enabled: boolean;
  special_amount: string;
  adjust_direction: "increase" | "decrease" | "none";
  adjust_amount: string;
}

export interface HouseForm {
  contract_wan: string;
  loan_count: "首套" | "二套" | "";
  multi_child: "是" | "否";
  supervision: "暂不确定" | "不监管" | "纯监管" | "带押过户" | "";
  supervision_agency: "置业担保" | "同策" | "其他" | "";
  supervision_agency_name: string;
}

export interface CustomerForm {
  customer_name: string;
  customer_phone: string;
  customer_id_card: string;
  marriage: "已婚" | "未婚" | "离异" | "";
  work_type: "上班族" | "企业主" | "灵活就业" | "其他" | "";
}

export interface CalcRow {
  key: string;
  label: string;
  note: string;
  value: string;
  total?: boolean;
}

export interface BasicRow {
  key: string;
  label: string;
  value: string;
  phone?: string;
  rawPhone?: string;
}

/** 046：第二销售人只读视图的销售人分配行。 */
export interface SalesAllocationRowView {
  key: string;
  initial: string;
  name: string;
  tag: string;
  hint: string;
  percent: string;
}

export interface PaymentRow {
  id: number;
  text: string;
}

export interface PolicyTagView {
  key: string;
  text: string;
  tone: "blue" | "purple" | "green" | "grey";
  applied: boolean;
}

/** 报单资料文件行（038：一类可多份，按分类分组展示）。 */
export interface AttachmentFileView {
  id: number;
  name: string;
  metaText: string;
}

export interface AttachmentGroup {
  category: string;
  label: string;
  files: AttachmentFileView[];
}

export interface AttachmentStats {
  categories: number;
  files: number;
}

export interface BarState {
  show: boolean;
  noteMain: string;
  noteSub: string;
  primaryText: string;
  action: string;
  /** 次按钮（取消/完结/申请改派等），可选。 */
  secondaryText?: string;
  secondaryAction?: string;
}

export interface ReassignmentView {
  id: number;
  branchName: string;
  officerName: string;
  reason: string;
  requestedBy: string;
  requestedAt: string;
  canReview: boolean;
}

export interface OpLogRow {
  id: number;
  time: string;
  title: string;
  detail: string;
}

export interface AmountPart {
  value: string;
  unit: string;
}

export interface HeaderAmounts {
  commercial: string | null;
  fund: string | null;
  total: string | null;
  totalLabel: string;
}

export interface TimelineStepView {
  label: string;
  state: string;
}

/** 报单资料分类：与上传/派单页共用 `utils/attachments.DISPATCH_SLOTS`，避免两处口径漂移（C3）。 */
export const DISPATCH_SLOTS: { key: string; label: string }[] = ATTACHMENT_DISPATCH_SLOTS.map(
  (slot) => ({ key: slot.category, label: slot.label }),
);

export const DISPATCH_SLOT_TOTAL = DISPATCH_SLOTS.length;
