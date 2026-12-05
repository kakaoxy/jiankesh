// T# 订单演示类型：后端订单 API 未实现，本文件仅服务于前端本地假数据与客户端状态。
// 接入真实订单接口后，应由 OpenAPI 生成类型替换本文件，禁止把演示类型当作契约。

export type OrderStage = "dispatch" | "sign" | "approval" | "disbursed" | "done" | "cancelled";

export type BusinessConfirmStatus = "pending" | "confirmed" | "rejected";

export type LoanMethod = "组合贷" | "商贷" | "公积金";

export type LoanCount = "首套" | "二套";

export type Marriage = "已婚" | "未婚" | "离异";

export type WorkType = "上班族" | "企业主" | "灵活就业" | "其他";

export type Supervision = "暂不确定" | "不监管" | "纯监管" | "带押过户";

export type ApprovalCondition = "收件收据放款" | "新产证放款";

export type SalesPolicy = string;

export type OrderAttachment = {
  id: number;
  category: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
};

export type TimelineItem = {
  title: string;
  description: string;
  at: string;
};

export type ApprovalInfo = {
  date: string;
  bank: string;
  amount: number;
  condition: ApprovalCondition;
  note: string;
  passed: boolean;
};

export type DisbursementInfo = {
  date: string;
  amount: number;
  note: string;
  receiptNo: string;
  checklist: [boolean, boolean, boolean];
};

export type Order = {
  id?: number;
  bankBranchId?: number;
  officerId?: number;
  followUpId?: number;
  receiverId?: number;
  key: string;
  orderNo?: string;
  appointmentNo?: string;
  clientName: string;
  clientPhone: string;
  clientIdCard: string;
  clientMarriage: Marriage;
  clientWork: WorkType;
  store: string;
  district: string;
  sales: string;
  owner: string;
  stage: OrderStage;
  businessConfirm?: BusinessConfirmStatus;
  loanMethod: LoanMethod;
  loanCount: LoanCount;
  contractAmount: number;
  amount: number;
  approvedAmount?: number;
  costAmount?: number;
  costIncurred?: boolean;
  costNote?: string;
  signDate?: string;
  signTime?: string;
  address?: string;
  bankShort?: string;
  branch?: string;
  bankFull?: string;
  officer?: string;
  officerPhone?: string;
  salesPolicy?: SalesPolicy;
  receiver?: string;
  supervision: Supervision;
  agency?: string;
  docs: number;
  attachments?: OrderAttachment[];
  reassignments?: {
    id: number;
    status: string;
    fromBranchName: string;
    toBranchName: string;
    toOfficerName: string;
    reason: string;
    requestedByName: string;
  }[];
  updatedAt: string;
  createdAt: string;
  cancelReason?: string;
  approval?: ApprovalInfo;
  disbursement?: DisbursementInfo;
  timeline: TimelineItem[];
};

export type DispatchResult = {
  bankBranchId?: number;
  officerId?: number;
  ownerId?: number;
  receiverId?: number;
  bankShort: string;
  branch: string;
  bankFull: string;
  officer: string;
  officerPhone: string;
  salesPolicy: SalesPolicy;
  owner: string;
  receiver: string;
  supervision: Supervision;
  agency?: string;
  note: string;
};

export type SignConfirmInput = {
  signDate: string;
  signTime: string;
  address: string;
  loanMethod: LoanMethod;
  supervision: Supervision;
  agency?: string;
  costIncurred: boolean;
  costAmount?: number;
  costNote?: string;
};

export type NewAppointmentInput = {
  clientName: string;
  clientPhone: string;
  clientIdCard: string;
  clientMarriage: Marriage;
  clientWork: WorkType;
  store: string;
  district: string;
  sales: string;
  loanMethod: LoanMethod;
  loanCount: LoanCount;
  contractAmount: number;
  amount: number;
  intentBank: string;
  supervision: Supervision;
  agency?: string;
  address: string;
  appointmentDate: string;
  appointmentTime: string;
  contactName: string;
  contactPhone: string;
  docs: number;
  attachments?: OrderAttachment[];
  reassignments?: {
    id: number;
    status: string;
    fromBranchName: string;
    toBranchName: string;
    toOfficerName: string;
    reason: string;
    requestedByName: string;
  }[];
  remark: string;
};
