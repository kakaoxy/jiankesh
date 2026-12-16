"use client";

import { toWan } from "./money";
import { MISSING_CLIENT_NAME } from "./presentation";
import { formatSavedAt } from "./transfer-maintenance.ts";

export { MISSING_CLIENT_NAME };
import { apiErrorFromResponse, apiFetch, redirectToLogin } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { components, operations } from "@/types/api";
import type {
  ApprovalResult,
  AttachmentStage,
  Order,
  OrderAttachment,
  OrderStage,
  SalesPolicyDetail,
  TimelineItem,
  TransferGroupKey,
  TransferMaintenance,
} from "./types";
import type { OrderListQueryInput, OrderStatsQueryInput } from "./list-query";

export type ApiOrder = components["schemas"]["OrderResponse"];
export type ApiOrderList = components["schemas"]["OrderListResponse"];
export type ApiOrderStats = components["schemas"]["OrderStatsResponse"];
export type ApiOrderCreate = components["schemas"]["OrderCreate"];
export type ApiOrderCancel = components["schemas"]["OrderCancelRequest"];
export type ApiOrderDispatch = components["schemas"]["OrderDispatch"];
export type ApiOrderSignConfirm = components["schemas"]["OrderSignConfirm"];
export type ApiOrderNumberPreview = components["schemas"]["OrderNumberPreview"];
export type ApiOrderApproval = components["schemas"]["OrderApproval"];
export type ApiOrderDisbursement = components["schemas"]["OrderDisbursement"];
export type ApiOrderBusinessConfirm = components["schemas"]["OrderBusinessConfirm"];
export type ApiOrderSalesAllocationUpdate = components["schemas"]["OrderSalesAllocationUpdate"];
export type ApiSalesOption = components["schemas"]["OrderOption"];
export type ApiAttachment = components["schemas"]["AttachmentResponse"];
/** 026 §5.3.1：`OrderResponse.transfer_maintenance`（仅详情带关系时返回）。 */
export type ApiTransferMaintenance = NonNullable<ApiOrder["transfer_maintenance"]>;
export type OrderListQuery = NonNullable<
  operations["list_orders_api_v1_orders_get"]["parameters"]["query"]
>;

/** 后端客户姓名可空，列表与详情统一用该占位符展示；签单页据此判断需要补录。 */

function policySnapshotLabel(
  value: Record<string, unknown> | null | undefined,
): string | undefined {
  if (!value) return undefined;
  const version = value.version_no;
  if (typeof version !== "number" && typeof version !== "string") return undefined;
  const from = value.effective_from;
  const month = typeof from === "string" ? from.slice(0, 7) : "";
  return month ? `${month} · V${version}` : `V${version}`;
}

function toSalesPolicyDetail(api: ApiOrder): SalesPolicyDetail | undefined {
  if (
    !api.sales_policy_side ||
    api.sales_policy_rate === null ||
    api.sales_policy_amount === null
  ) {
    return undefined;
  }
  return {
    side: api.sales_policy_side,
    rate: Number(api.sales_policy_rate),
    stageMode: api.sales_stage_mode,
    stageValue: api.sales_stage_value === null ? null : Number(api.sales_stage_value),
    specialMode: api.sales_special_mode,
    specialValue:
      api.sales_special_value === null ? null : Number(api.sales_special_value),
    amount: Number(api.sales_policy_amount),
    versionNo: api.sales_policy_version_no,
    legacyPubSubsidyRate:
      api.sales_pub_subsidy && api.sales_pub_subsidy_rate !== null
        ? Number(api.sales_pub_subsidy_rate)
        : null,
  };
}

function shanghaiDay(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value.slice(0, 10);
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" });
}

function shortTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mi = String(date.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${mi}`;
}

function hhmm(value: string | null | undefined): string {
  if (!value) return "";
  const [hour = "", minute = ""] = value.split(":");
  return `${hour}:${minute}`;
}

function mapAttachment(item: ApiAttachment): OrderAttachment {
  return {
    id: item.id,
    stage: item.stage,
    category: item.category,
    fileName: item.original_name,
    contentType: item.content_type,
    sizeBytes: item.size_bytes,
    uploadedAt: item.uploaded_at,
    downloadUrl: item.download_url,
  };
}

/** 026 §5.3.1：把接口快照（详情内嵌或 PUT 返回）转成卡片视图，服务端字段一一对应。 */
function mapTransferMaintenanceSnapshot(raw: ApiTransferMaintenance): TransferMaintenance {
  return {
    maintainedCount: raw.maintained_count,
    groups: raw.groups.map((group) => {
      const slots: TransferMaintenance["groups"][number]["slots"] = {};
      for (const [category, attachment] of Object.entries(group.slots ?? {})) {
        if (attachment) slots[category] = mapAttachment(attachment);
      }
      return {
        key: group.key,
        name: group.name,
        state: group.state,
        date: group.date ?? "",
        savedAt: formatSavedAt(group.saved_at ?? ""),
        savedByName: group.saved_by_name ?? "",
        slots,
      };
    }),
  };
}

function mapTransferMaintenance(api: ApiOrder): TransferMaintenance | undefined {
  return api.transfer_maintenance ? mapTransferMaintenanceSnapshot(api.transfer_maintenance) : undefined;
}

export function mapApiOrder(api: ApiOrder): Order {
  const timeline: TimelineItem[] = (api.events ?? []).map((event) => ({
    title: event.title,
    description: event.description ?? "",
    at: shortTime(event.created_at),
  }));
  const stage = api.stage as OrderStage;
  const approvalResult = (api.approval_result ?? "pending") as ApprovalResult;
  return {
    id: api.id,
    bankBranchId: api.bank_branch_id ?? undefined,
    officerId: api.officer_id ?? undefined,
    followUpId: api.follow_up_id ?? undefined,
    receiverId: api.receiver_id ?? undefined,
    key: api.order_no ?? api.appointment_no,
    orderNo: api.order_no ?? undefined,
    appointmentNo: api.appointment_no,
    clientName: api.customer_name ?? MISSING_CLIENT_NAME,
    clientPhone: api.customer_phone ?? "",
    clientIdCard: api.customer_id_card ?? "",
    clientMarriage: api.marriage ?? undefined,
    clientWork: api.work_type ?? undefined,
    specialNote: api.special_note ?? undefined,
    store: api.store_name ?? "",
    storeId: api.store_id ?? undefined,
    agentId: api.agent_id ?? undefined,
    sales: api.sales_name ?? "",
    salesId: api.sales_id ?? undefined,
    salesAllocations: (api.sales_allocations ?? []).map((item) => ({
      salesId: item.sales_id,
      salesName: item.sales_name,
      role: item.role,
      contributionPercent: String(item.contribution_percent),
    })),
    salesContributionLockedAt: api.sales_contribution_locked_at
      ? formatDateTime(api.sales_contribution_locked_at)
      : undefined,
    agentName: api.agent_name ?? undefined,
    contactPhone: api.contact_phone ?? undefined,
    owner: api.follow_up_name ?? "",
    stage,
    businessConfirm: api.business_confirm,
    approvalResult,
    loanMethod: api.loan_method ?? undefined,
    loanCount: api.loan_count ?? undefined,
    contractAmount: toWan(api.contract_amount),
    amount: toWan(api.loan_amount),
    commercialAmount: api.commercial_loan_amount ? toWan(api.commercial_loan_amount) : undefined,
    fundAmount: api.fund_loan_amount ? toWan(api.fund_loan_amount) : undefined,
    approvalCommercialAmount: api.approval_commercial_amount
      ? toWan(api.approval_commercial_amount)
      : undefined,
    approvalFundAmount: api.approval_fund_amount ? toWan(api.approval_fund_amount) : undefined,
    disbursementCommercialAmount: api.disbursement_commercial_amount
      ? toWan(api.disbursement_commercial_amount)
      : undefined,
    disbursementFundAmount: api.disbursement_fund_amount
      ? toWan(api.disbursement_fund_amount)
      : undefined,
    multiChild: api.multi_child,

    approvedAmount: api.approval_amount ? toWan(api.approval_amount) : undefined,
    costAmount: api.cost_amount ? Number(api.cost_amount) : 0,
    costIncurred: api.has_cost,
    costNote: api.cost_note ?? undefined,
    appointmentDate: api.appointment_date ?? undefined,
    appointmentTime: hhmm(api.appointment_time) || undefined,
    signDate: api.sign_date ?? undefined,
    signTime: hhmm(api.sign_time) || undefined,
    address: api.appointment_address ?? api.sign_address ?? undefined,
    propertyAddress: api.property_address ?? undefined,
    bankShort: api.bank_short_name ?? undefined,
    branch: api.bank_branch_name ?? undefined,
    bankFull: api.bank_full_name ?? undefined,
    officer: api.officer_name ?? undefined,
    officerPhone: api.officer_phone ?? undefined,
    salesPolicy: api.sales_policy ?? undefined,
    salesPolicyDetail: toSalesPolicyDetail(api),
    policySnapshot: policySnapshotLabel(api.policy_snapshot),
    receiver: api.receiver_name ?? undefined,
    supervision: api.supervision ?? "暂不确定",
    agency: api.supervision_agency_name ?? api.supervision_agency ?? undefined,
    intentBank: api.intention_bank_short ?? api.intention_bank_name ?? undefined,
    intentBankId: api.intention_bank_id ?? undefined,
    financeOrderNo: api.finance_order_no ?? undefined,
    businessConfirmedAt: shortTime(api.business_confirmed_at) || undefined,
    businessConfirmedByName: api.business_confirmed_by_name ?? undefined,
    attachments: (api.attachments ?? []).map(mapAttachment),
    transferMaintenance: mapTransferMaintenance(api),
    updatedAt: shortTime(api.updated_at) || "—",
    createdAt: shortTime(api.created_at) || "—",
    createdOn: shanghaiDay(api.created_at),
    completedAt: shortTime(api.completed_at) || undefined,
    cancelledAt: shortTime(api.cancelled_at) || undefined,
    cancelReason: api.cancel_reason ?? undefined,
    approval: api.approval_date || approvalResult !== "pending" ? {
      date: api.approval_date ?? "",
      bank: api.approval_bank_name ?? "",
      amount: toWan(api.approval_amount),
      condition: api.disbursement_condition ?? undefined,
      note: api.approval_note ?? "",
      passed: approvalResult === "approved",
      result: approvalResult,
    } : undefined,
    disbursement: api.disbursement_date || api.disbursement_amount ? {
      date: api.disbursement_date ?? "",
      amount: toWan(api.disbursement_amount),
      note: api.disbursement_note ?? "",
      receiptNo: api.finance_order_no ?? "",
      checklist: [false, false, false],
    } : undefined,
    timeline,
    reassignments: (api.reassignments ?? []).map((item) => ({
      id: item.id,
      status: item.status,
      fromBranchName: item.from_branch_name ?? "—",
      toBranchName: item.to_branch_name,
      toOfficerName: item.to_officer_name,
      reason: item.reason,
      requestedByName: item.requested_by_name ?? "—",
    })),
  };
}

function query(params: OrderListQueryInput = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export async function fetchOrders(params: OrderListQueryInput = {}): Promise<ApiOrderList> {
  return apiFetch<ApiOrderList>(`/orders${query(params)}`);
}

export async function fetchOrderStats(params: OrderStatsQueryInput = {}): Promise<ApiOrderStats> {
  return apiFetch<ApiOrderStats>(`/orders/stats${query(params)}`);
}

export function cancelOrder(id: number, reason: string): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/cancel`, { method: "POST", body: { reason } });
}

export function completeOrder(id: number): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/complete`, { method: "POST" });
}

export async function fetchOrder(key: string): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${encodeURIComponent(key)}`);
}

export async function fetchSalesOptions(): Promise<ApiSalesOption[]> {
  return apiFetch<ApiSalesOption[]>("/orders/sales-options");
}

export async function updateSalesAllocation(
  orderId: number,
  payload: ApiOrderSalesAllocationUpdate,
): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${orderId}/sales-allocation`, { method: "PUT", body: payload });
}

export function createOrder(payload: ApiOrderCreate): Promise<ApiOrder> {
  return apiFetch<ApiOrder>("/orders", { method: "POST", body: payload });
}

export function dispatchOrderRequest(id: number, payload: ApiOrderDispatch): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/dispatch`, { method: "PATCH", body: payload });
}

export function signConfirmRequest(id: number, payload: ApiOrderSignConfirm): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/sign-confirm`, { method: "POST", body: payload });
}

/** 建议编号：只读预览，提交时由后端原子校验占用。 */
export async function fetchNextOrderNo(signDate: string, signal?: AbortSignal): Promise<string> {
  const preview = await apiFetch<ApiOrderNumberPreview>(
    `/orders/next-number?sign_date=${encodeURIComponent(signDate)}`,
    { signal },
  );
  return preview.order_no;
}

export function approvalRequest(id: number, payload: ApiOrderApproval): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/approval`, { method: "POST", body: payload });
}

export function disbursementRequest(id: number, payload: ApiOrderDisbursement): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/disbursement`, { method: "POST", body: payload });
}

export function businessConfirmRequest(id: number, payload: ApiOrderBusinessConfirm): Promise<ApiOrder> {
  return apiFetch<ApiOrder>(`/orders/${id}/business-confirm`, { method: "POST", body: payload });
}

export { toWan, toYuan } from "./money";


export async function uploadAttachmentRequest(
  orderId: number,
  file: File,
  stage: AttachmentStage,
  category: string,
): Promise<void> {
  const form = new FormData();
  form.set("file", file);
  form.set("stage", stage);
  form.set("category", category);
  const response = await fetch(`/api/v1/orders/${orderId}/attachments`, {
    method: "POST",
    body: form,
    credentials: "same-origin",
  });
  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401) {
      redirectToLogin();
    }
    throw error;
  }
}

/**
 * 保存单组过户资料日期（026 §5.3.2）：`PUT` 覆盖式更新，返回整份维护快照。
 * 失败时 `ApiError.fieldErrors?.date` 携带 42245 的中文文案，由卡片提示到日期字段。
 */
export async function saveTransferMaintenanceRequest(
  orderId: number,
  group: TransferGroupKey,
  payload: { date: string | null },
): Promise<TransferMaintenance> {
  const snapshot = await apiFetch<components["schemas"]["TransferMaintenanceResponse"]>(
    `/orders/${orderId}/transfer-maintenance/${group}`,
    { method: "PUT", body: payload },
  );
  return mapTransferMaintenanceSnapshot(snapshot);
}

/** 移除资料（026 §5.3.4 复用既有接口；后端需把 DELETE 允许阶段扩展到 disbursed）。 */
export async function deleteAttachmentRequest(
  orderId: number,
  attachmentId: number,
): Promise<void> {
  await apiFetch(`/orders/${orderId}/attachments/${attachmentId}`, { method: "DELETE" });
}

export async function requestReassignmentRequest(
  orderId: number,
  payload: { to_branch_id: number; to_officer_id: number; reason: string },
): Promise<void> {
  await apiFetch(`/orders/${orderId}/reassignments`, { method: "POST", body: payload });
}

export async function reviewReassignmentRequest(
  orderId: number,
  reassignmentId: number,
  approve: boolean,
  note?: string,
): Promise<void> {
  await apiFetch(`/orders/${orderId}/reassignments/${reassignmentId}/${approve ? "approve" : "reject"}`, {
    method: "POST",
    body: { note: note || null },
  });
}
