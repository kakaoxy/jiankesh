import {
  ApiError,
  apiErrorFromResponse,
  apiFetch,
  redirectToLogin,
} from "@/lib/api-client";
import type { components, paths } from "@/types/api";

type FinanceReceiptBody =
  components["schemas"]["Body_create_finance_receipt_api_v1_finance_orders__finance_order_id__receipts_post"];
type FinancePaymentBody =
  components["schemas"]["Body_create_finance_payment_api_v1_finance_orders__finance_order_id__payments_post"];
type FinanceOrderQuery = NonNullable<
  paths["/api/v1/finance/orders"]["get"]["parameters"]["query"]
>;
type FinanceExportQuery = NonNullable<
  paths["/api/v1/finance/orders/export"]["get"]["parameters"]["query"]
>;

export type FinanceOrderListResponse = components["schemas"]["FinanceOrderListResponse"];
export type FinanceOrderListItem = components["schemas"]["FinanceOrderListItem"];
export type FinanceOrderTabItem = components["schemas"]["FinanceOrderTabItem"];
export type FinanceOrderStats = components["schemas"]["FinanceOrderStats"];
export type FinanceBankOption = components["schemas"]["FinanceBankOption"];
export type FinanceSelectableIdsResponse =
  components["schemas"]["FinanceSelectableIdsResponse"];
export type FinanceOrderDetailResponse =
  components["schemas"]["FinanceOrderDetailResponse"];
export type FinanceReceivableItem = components["schemas"]["FinanceReceivableItem"];
export type FinancePayableItem = components["schemas"]["FinancePayableItem"];
export type FinanceBankCard = components["schemas"]["FinanceBankCard"];
export type FinancePayableCard = components["schemas"]["FinancePayableCard"];
export type FinanceOrderExcerpt = components["schemas"]["FinanceOrderExcerpt"];
export type FinanceSettlementRecord = components["schemas"]["FinanceSettlementRecord"];
export type FinanceTimelineItem = components["schemas"]["FinanceTimelineItem"];
export type FinanceAdvanceSubsidyRequest =
  components["schemas"]["FinanceAdvanceSubsidyRequest"];
export type FinanceAdvanceSubsidyResponse =
  components["schemas"]["FinanceAdvanceSubsidyResponse"];
export type FinanceAdvanceChangedItem =
  components["schemas"]["FinanceAdvanceChangedItem"];
export type FinanceAdvanceSkippedItem =
  components["schemas"]["FinanceAdvanceSkippedItem"];
export type FinanceBankSettlementsResponse =
  components["schemas"]["FinanceBankSettlementsResponse"];
export type FinanceBankSettlementStats =
  components["schemas"]["FinanceBankSettlementStats"];
export type FinanceBankSettlementGroup =
  components["schemas"]["FinanceBankSettlementGroup"];
export type FinanceBankSettlementOrder =
  components["schemas"]["FinanceBankSettlementOrder"];
export type FinanceBankReceipt = components["schemas"]["FinanceBankReceipt"];
export type FinanceEmployeeSettlementsResponse =
  components["schemas"]["FinanceEmployeeSettlementsResponse"];
export type FinanceEmployeeSettlementStats =
  components["schemas"]["FinanceEmployeeSettlementStats"];
export type FinanceEmployeeSettlementGroup =
  components["schemas"]["FinanceEmployeeSettlementGroup"];
export type FinanceEmployeeSettlementOrder =
  components["schemas"]["FinanceEmployeeSettlementOrder"];
export type FinanceEmployeePayment = components["schemas"]["FinanceEmployeePayment"];
export type FinanceRemindersResponse = components["schemas"]["FinanceRemindersResponse"];
export type FinanceReminderSettings = components["schemas"]["FinanceReminderSettings"];
export type FinanceBranchReminderSetting =
  components["schemas"]["FinanceBranchReminderSetting"];
export type FinanceReminderStats = components["schemas"]["FinanceReminderStats"];
export type FinanceReminderItem = components["schemas"]["FinanceReminderItem"];
export type FinanceReminderSummary = components["schemas"]["FinanceReminderSummary"];
export type FinanceReminderSettingsUpdate =
  components["schemas"]["FinanceReminderSettingsUpdate"];
export type FinanceBranchReminderUpdate =
  components["schemas"]["FinanceBranchReminderUpdate"];
export type FinanceImportBatchDetail = components["schemas"]["FinanceImportBatchDetail"];
export type FinanceImportBatchSummary = components["schemas"]["FinanceImportBatchSummary"];
export type FinanceImportListResponse = components["schemas"]["FinanceImportListResponse"];
export type FinanceImportRow = components["schemas"]["FinanceImportRowResponse"];
export type FinanceImportMatchedOrder = components["schemas"]["FinanceImportMatchedOrder"];
export type FinanceImportCandidate = components["schemas"]["FinanceImportCandidate"];
export type FinanceImportCandidateListResponse =
  components["schemas"]["FinanceImportCandidateListResponse"];
export type FinanceImportCaliber = components["schemas"]["FinanceImportBatchSummary"]["caliber"];
export type FinanceImportMatchRequest = components["schemas"]["FinanceImportMatchRequest"];
export type FinanceImportConfirmExpectedRow =
  components["schemas"]["FinanceImportConfirmExpectedRow"];
export type FinanceImportConfirmRequest = components["schemas"]["FinanceImportConfirmRequest"];

export type FinanceOrderStatus = FinanceOrderListItem["status"];
export type FinanceOrderTab = FinanceOrderTabItem["key"];
export type FinanceRiskFilter = NonNullable<FinanceOrderQuery["risk"]>;
export type FinanceCostFilter = NonNullable<FinanceOrderQuery["cost"]>;
export type FinanceAdvanceFilter = NonNullable<FinanceOrderQuery["advance"]>;
export type FinanceExportScope = NonNullable<FinanceExportQuery["scope"]>;
export type FinanceDueState = FinanceOrderListItem["payable_state"];
export type FinanceGroupDueState =
  components["schemas"]["FinanceBankSettlementGroup"]["due_state"];

export type FinanceOrderListParams = NonNullable<
  paths["/api/v1/finance/orders"]["get"]["parameters"]["query"]
>;
export type FinanceSelectableIdsParams = Omit<
  FinanceOrderListParams,
  "page" | "page_size"
>;

function toQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

function omitListPaging(params: FinanceOrderListParams): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(params as Record<string, unknown>) };
  delete rest.page;
  delete rest.page_size;
  return rest;
}

export function fetchFinanceOrders(
  params: FinanceOrderListParams = {},
): Promise<FinanceOrderListResponse> {
  return apiFetch<FinanceOrderListResponse>(
    `/finance/orders${toQuery(params as Record<string, unknown>)}`,
  );
}

export function fetchFinanceSelectableIds(
  params: FinanceSelectableIdsParams = {},
): Promise<FinanceSelectableIdsResponse> {
  return apiFetch<FinanceSelectableIdsResponse>(
    `/finance/orders/selectable-ids${toQuery(params as Record<string, unknown>)}`,
  );
}

export function fetchFinanceOrderDetail(
  financeOrderId: number,
): Promise<FinanceOrderDetailResponse> {
  return apiFetch<FinanceOrderDetailResponse>(`/finance/orders/${financeOrderId}`);
}

export function advanceFinanceSubsidy(
  payload: FinanceAdvanceSubsidyRequest,
): Promise<FinanceAdvanceSubsidyResponse> {
  return apiFetch<FinanceAdvanceSubsidyResponse>("/finance/orders/advance-subsidy", {
    method: "POST",
    body: payload,
  });
}

// 字段名/必填性从 OpenAPI 生成的 multipart body 派生；仅把 OpenAPI 的 binary 字符串占位换成浏览器 File。
export type FinanceReceiptInput = Omit<FinanceReceiptBody, "voucher"> & {
  voucher?: File | null;
};

export type FinancePaymentInput = Omit<FinancePaymentBody, "voucher"> & {
  voucher?: File | null;
};

async function submitMultipart<T>(
  path: string,
  form: FormData,
  options: { method?: "POST" | "PUT"; idempotencyKey?: string } = {},
): Promise<T> {
  const { method = "POST", idempotencyKey } = options;
  const response = await fetch(`/api/v1${path}`, {
    method,
    body: form,
    credentials: "same-origin",
    headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : undefined,
  });
  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401) redirectToLogin();
    throw error;
  }
  return (await response.json()) as T;
}

export function createFinanceReceipt(
  financeOrderId: number,
  input: FinanceReceiptInput,
  idempotencyKey?: string,
): Promise<FinanceOrderDetailResponse> {
  const form = new FormData();
  for (const key of input.item_keys ?? []) form.append("item_keys", key);
  form.append("received_date", input.received_date);
  if (input.remark?.trim()) form.append("remark", input.remark.trim());
  if (input.voucher) form.append("voucher", input.voucher);
  return submitMultipart<FinanceOrderDetailResponse>(
    `/finance/orders/${financeOrderId}/receipts`,
    form,
    { idempotencyKey },
  );
}

export function createFinancePayment(
  financeOrderId: number,
  input: FinancePaymentInput,
  idempotencyKey?: string,
): Promise<FinanceOrderDetailResponse> {
  const form = new FormData();
  form.append("amount", input.amount);
  form.append("paid_date", input.paid_date);
  if (input.remark?.trim()) form.append("remark", input.remark.trim());
  if (input.voucher) form.append("voucher", input.voucher);
  return submitMultipart<FinanceOrderDetailResponse>(
    `/finance/orders/${financeOrderId}/payments`,
    form,
    { idempotencyKey },
  );
}

export function fetchFinanceBankSettlements(): Promise<FinanceBankSettlementsResponse> {
  return apiFetch<FinanceBankSettlementsResponse>("/finance/settlements/bank");
}

export function fetchFinanceEmployeeSettlements(): Promise<FinanceEmployeeSettlementsResponse> {
  return apiFetch<FinanceEmployeeSettlementsResponse>("/finance/settlements/employees");
}

export function fetchFinanceReminders(): Promise<FinanceRemindersResponse> {
  return apiFetch<FinanceRemindersResponse>("/finance/reminders");
}

export function fetchFinanceReminderSummary(): Promise<FinanceReminderSummary> {
  return apiFetch<FinanceReminderSummary>("/finance/reminders/summary");
}

export function updateFinanceReminderSettings(
  payload: FinanceReminderSettingsUpdate,
): Promise<FinanceRemindersResponse> {
  return apiFetch<FinanceRemindersResponse>("/finance/reminders/settings", {
    method: "PUT",
    body: payload,
  });
}

export type FinanceOrdersExportParams = FinanceOrderListParams & {
  scope: FinanceExportScope;
  ids?: number[];
};

function decodeContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8?.[1]) {
    try {
      return decodeURIComponent(utf8[1].trim());
    } catch {
      // fall through to plain filename
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1]?.trim() ?? null;
}

async function fetchXlsx(
  url: string,
  fallbackFilename: string,
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401) redirectToLogin();
    throw error;
  }
  const blob = await response.blob();
  const filename =
    decodeContentDispositionFilename(response.headers.get("content-disposition")) ??
    fallbackFilename;
  return { blob, filename };
}

/** 导出财务订单：返回真实 xlsx 与响应头文件名；调用方再触发浏览器保存。 */
export function fetchFinanceOrdersExport(
  params: FinanceOrdersExportParams,
): Promise<{ blob: Blob; filename: string }> {
  const { scope, ids, ...filters } = params;
  const query: Record<string, unknown> = {
    ...omitListPaging(filters as FinanceOrderListParams),
    scope,
  };
  if (ids && ids.length > 0) query.ids = ids.join(",");
  const fallback = "财务订单.xlsx";
  return fetchXlsx(`/api/v1/finance/orders/export${toQuery(query)}`, fallback);
}

export function fetchFinanceOrderExport(
  financeOrderId: number,
): Promise<{ blob: Blob; filename: string }> {
  return fetchXlsx(
    `/api/v1/finance/orders/${financeOrderId}/export`,
    `订单明细.xlsx`,
  );
}

export function fetchFinanceImports(): Promise<FinanceImportListResponse> {
  return apiFetch<FinanceImportListResponse>("/finance/imports");
}

export function fetchFinanceImportBatch(batchId: number): Promise<FinanceImportBatchDetail> {
  return apiFetch<FinanceImportBatchDetail>(`/finance/imports/${batchId}`);
}

export function uploadFinanceImport(
  caliber: FinanceImportCaliber,
  file: File,
): Promise<FinanceImportBatchDetail> {
  const form = new FormData();
  form.append("caliber", caliber);
  form.append("file", file);
  return submitMultipart<FinanceImportBatchDetail>("/finance/imports", form);
}

export function retryFinanceImportBatch(batchId: number): Promise<FinanceImportBatchDetail> {
  return apiFetch<FinanceImportBatchDetail>(`/finance/imports/${batchId}/retry`, {
    method: "POST",
  });
}

export function fetchFinanceImportCandidates(
  batchId: number,
  query?: string,
): Promise<FinanceImportCandidateListResponse> {
  return apiFetch<FinanceImportCandidateListResponse>(
    `/finance/imports/${batchId}/candidates${toQuery({ q: query })}`,
  );
}

export function manualMatchFinanceImportRow(
  batchId: number,
  rowId: number,
  payload: FinanceImportMatchRequest,
): Promise<FinanceImportBatchDetail> {
  return apiFetch<FinanceImportBatchDetail>(
    `/finance/imports/${batchId}/rows/${rowId}/match`,
    { method: "POST", body: payload },
  );
}

export function confirmFinanceImportBatch(
  batchId: number,
  expectedRows: FinanceImportConfirmExpectedRow[],
): Promise<FinanceImportBatchDetail> {
  const payload: FinanceImportConfirmRequest = { expected_rows: expectedRows };
  return apiFetch<FinanceImportBatchDetail>(`/finance/imports/${batchId}/confirm`, {
    method: "POST",
    body: payload,
  });
}

export function uploadFinanceImportVoucher(
  batchId: number,
  file: File,
): Promise<FinanceImportBatchDetail> {
  const form = new FormData();
  form.append("voucher", file);
  return submitMultipart<FinanceImportBatchDetail>(`/finance/imports/${batchId}/voucher`, form);
}

export function closeFinanceImportBatch(batchId: number): Promise<FinanceImportBatchDetail> {
  return apiFetch<FinanceImportBatchDetail>(`/finance/imports/${batchId}/close`, {
    method: "POST",
  });
}

export function fetchFinanceImportTemplate(): Promise<{ blob: Blob; filename: string }> {
  return fetchXlsx("/api/v1/finance/imports/template", "回款导入模板.xlsx");
}

export function fetchFinanceImportErrors(
  batchId: number,
  batchNo: string,
): Promise<{ blob: Blob; filename: string }> {
  return fetchXlsx(
    `/api/v1/finance/imports/${batchId}/errors`,
    `回款导入异常明细_${batchNo}.xlsx`,
  );
}

/** 触发浏览器保存 blob；先同步创建 anchor，避免 Safari 等丢失用户手势。 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export { ApiError };
