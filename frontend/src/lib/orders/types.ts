// 订单视图模型：字段由 `frontend/src/lib/orders/api.ts` 从后端 OrderResponse 映射。
// 刻意与 OpenAPI 生成类型分离，组件只依赖本文件的展示结构。

export type OrderStage = "dispatch" | "sign" | "approval" | "disbursed" | "done" | "cancelled";

export type BusinessConfirmStatus = "pending" | "confirmed" | "rejected";

export type ApprovalResult = "pending" | "approved" | "rejected";

export type LoanMethod = "组合贷" | "商贷" | "公积金";

export type LoanCount = "首套" | "二套";

export type Marriage = "已婚" | "未婚" | "离异";

export type WorkType = "上班族" | "企业主" | "灵活就业" | "其他";

export type Supervision = "暂不确定" | "不监管" | "纯监管" | "带押过户";

export type ApprovalCondition = "收件收据放款" | "新产证放款";

export type SalesPolicy = string;
export type SalesPolicySide = "pub" | "pri";
export type SalesPolicyMode = "amount" | "ratio";

export type SalesPolicyChoice = {
  side: SalesPolicySide;
  rate: number;
  stageMode: SalesPolicyMode | null;
  stageValue: number | null;
  specialMode: SalesPolicyMode | null;
  specialValue: number | null;
};

export type SalesPolicyDetail = SalesPolicyChoice & {
  amount: number;
  versionNo: number | null;
  /** 仅已签单历史订单可能带有已废止的员工端对公补贴，只读展示且不参与新单试算。 */
  legacyPubSubsidyRate: number | null;
};

/** 046：销售人分配读取项；比例由后端以两位小数字符串下发。 */
export type SalesAllocation = {
  salesId: number;
  salesName: string;
  role: "primary" | "secondary";
  contributionPercent: string;
};

export type AttachmentStage =
  | "dispatch"
  | "sign"
  | "approval"
  | "disbursed"
  | "done"
  | "unknown";

export type OrderAttachment = {
  id: number;
  stage: AttachmentStage;
  category: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** ISO8601（Asia/Shanghai）；历史数据可能为空。 */
  uploadedAt?: string;
  downloadUrl: string;
};

/** 026 过户资料维护：三组状态与设计稿 JS 一致（done = 日期 + 该组至少一份材料）。 */
export type MaintenanceState = "done" | "partial" | "none";

export type TransferGroupKey = "transfer" | "certificate" | "release";

export type TransferMaintenanceGroup = {
  key: TransferGroupKey;
  name: string;
  state: MaintenanceState;
  /** YYYY-MM-DD；空字符串表示未填。 */
  date: string;
  /** MM-DD HH:mm；空字符串表示尚未维护。 */
  savedAt: string;
  savedByName: string;
  /** 资料位分类 → 已上传文件（同分类多条取最新一条）。 */
  slots: Partial<Record<string, OrderAttachment>>;
};

/** 订单详情 `transfer_maintenance` 的前端视图；后端未实现前由本地 fallback 派生。 */
export type TransferMaintenance = {
  maintainedCount: number;
  groups: TransferMaintenanceGroup[];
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
  condition?: ApprovalCondition;
  note: string;
  passed: boolean;
  result: ApprovalResult;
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
  clientMarriage?: Marriage;
  clientWork?: WorkType;
  specialNote?: string;
  store: string;
  storeId?: number;
  agentId?: number;
  sales: string;
  salesId?: number;
  /** 046：报单人与可选的第二销售人及贡献比例；后端统一派生，前端不自行重算。 */
  salesAllocations?: SalesAllocation[];
  /** 非空表示已随绩效月度锁定，只读。 */
  salesContributionLockedAt?: string;
  agentName?: string;
  contactPhone?: string;
  owner: string;
  stage: OrderStage;
  businessConfirm?: BusinessConfirmStatus;
  approvalResult: ApprovalResult;
  loanMethod?: LoanMethod;
  loanCount?: LoanCount;
  contractAmount: number;
  amount: number;
  commercialAmount?: number;
  fundAmount?: number;
  approvalCommercialAmount?: number;
  approvalFundAmount?: number;
  disbursementCommercialAmount?: number;
  disbursementFundAmount?: number;
  multiChild?: boolean;
  approvedAmount?: number;
  costAmount?: number;
  costIncurred?: boolean;
  costNote?: string;
  appointmentDate?: string;
  appointmentTime?: string;
  signDate?: string;
  signTime?: string;
  address?: string;
  /** 029 物业地址：按揭房屋所在地址；历史已签单订单为空。 */
  propertyAddress?: string;
  bankShort?: string;
  branch?: string;
  bankFull?: string;
  officer?: string;
  officerPhone?: string;
  salesPolicy?: SalesPolicy;
  salesPolicyDetail?: SalesPolicyDetail;
  policySnapshot?: string;
  receiver?: string;
  supervision: Supervision;
  agency?: string;
  intentBank?: string;
  intentBankId?: number;
  financeOrderNo?: string;
  businessConfirmedAt?: string;
  businessConfirmedByName?: string;
  attachments?: OrderAttachment[];
  /** 026 过户资料维护；后端 `OrderResponse.transfer_maintenance` 落地前由本地 fallback 派生。 */
  transferMaintenance?: TransferMaintenance;
  reassignments?: {
    id: number;
    status: "pending" | "approved" | "rejected";
    fromBranchName: string;
    toBranchName: string;
    toOfficerName: string;
    reason: string;
    requestedByName: string;
  }[];
  updatedAt: string;
  createdAt: string;
  createdOn: string;
  completedAt?: string;
  cancelledAt?: string;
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
  supervision: Supervision;
  agency?: string;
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
  storeId?: number;
  agentId?: number;
  agentName?: string;
  clientName: string;
  clientPhone: string;
  clientIdCard: string;
  clientMarriage: Marriage;
  clientWork: WorkType;
  store: string;
  sales: string;
  salesId?: number;
  loanMethod: LoanMethod;
  loanCount: LoanCount;
  contractAmount: number;
  amount: number;
  intentBank: string;
  address: string;
  appointmentDate: string;
  appointmentTime: string;
  contactName: string;
  contactPhone: string;
  multiChild: boolean;
  remark: string;
};
