import { apiFetch } from "@/lib/api-client";
import type { components } from "@/types/api";

type Schemas = components["schemas"];

export type PerformanceOverview = Schemas["PerformanceOverviewResponse"];
export type PerformanceEmployeeOption = Schemas["PerformanceEmployeeOption"];
export type PerformanceFilterOption = Schemas["PerformanceFilterOption"];
export type PerformancePointRow = Schemas["PerformancePointRow"];
export type PerformancePendingRow = Schemas["PerformancePendingResponse"]["rows"][number];
export type PerformancePendingResponse = Schemas["PerformancePendingResponse"];
export type PerformancePreviewRequest = Schemas["PerformancePreviewRequest"];
export type PerformancePreviewResponse = Schemas["PerformancePreviewResponse"];
export type PerformanceSettlementConfirmRequest = Schemas["PerformanceSettlementConfirmRequest"];
export type PerformanceSettlementResponse = Schemas["PerformanceSettlementResponse"];
export type PerformanceHistoryResponse = Schemas["PerformanceHistoryResponse"];
export type PerformanceHistoryRow = Schemas["PerformanceHistoryResponse"]["rows"][number];
export type PerformanceDebtDetail = Schemas["PerformanceDebtDetailResponse"];
export type PerformanceCalculation = Schemas["PerformanceCalculationResponse"];
export type PerformanceReceiptBatches = Schemas["PerformanceReceiptBatchesResponse"];
export type PerformanceReceiptBatchCard = Schemas["PerformanceReceiptBatchCard"];
export type PerformanceRules = Schemas["PerformanceRulesResponse"];
export type PerformanceRuleData = Schemas["PerformanceRuleData"];
export type PerformanceRuleVersion = Schemas["PerformanceRuleVersionRow"];
export type PerformanceRuleUpdateRequest = Schemas["PerformanceRuleUpdateRequest"];
export type PerformanceManagerUpdateRequest = Schemas["PerformanceManagerUpdateRequest"];
export type PerformanceManagerBox = Schemas["PerformanceManagerBox"];

function toQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "" || value === "all") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function fetchPerformanceOverview(params: {
  employee_id?: number | null;
} = {}): Promise<PerformanceOverview> {
  return apiFetch<PerformanceOverview>(`/performance/overview${toQuery(params)}`);
}

export function fetchPerformancePending(params: {
  employee_id?: number | null;
  month?: string | null;
  batch_key?: string | null;
} = {}): Promise<PerformancePendingResponse> {
  return apiFetch<PerformancePendingResponse>(`/performance/pending${toQuery(params)}`);
}

export function previewPerformanceSettlement(
  selectedKeys: string[],
): Promise<PerformancePreviewResponse> {
  return apiFetch<PerformancePreviewResponse>("/performance/settlements/preview", {
    method: "POST",
    body: { selected_keys: selectedKeys },
  });
}

export function confirmPerformanceSettlement(
  input: PerformanceSettlementConfirmRequest,
  idempotencyKey: string,
): Promise<PerformanceSettlementResponse> {
  return apiFetch<PerformanceSettlementResponse>("/performance/settlements", {
    method: "POST",
    body: input,
    headers: { "Idempotency-Key": idempotencyKey },
  });
}

export function fetchPerformanceHistory(params: {
  employee_id?: number | null;
  month?: string | null;
} = {}): Promise<PerformanceHistoryResponse> {
  return apiFetch<PerformanceHistoryResponse>(`/performance/history${toQuery(params)}`);
}

export function fetchPerformanceDebt(personId: number): Promise<PerformanceDebtDetail> {
  return apiFetch<PerformanceDebtDetail>(`/performance/adjustments/debts/${personId}`);
}

export function fetchPerformanceCalculation(orderId: number): Promise<PerformanceCalculation> {
  return apiFetch<PerformanceCalculation>(`/performance/orders/${orderId}/calculation`);
}

export function fetchPerformanceReceiptBatches(): Promise<PerformanceReceiptBatches> {
  return apiFetch<PerformanceReceiptBatches>("/performance/receipt-batches");
}

export function fetchPerformanceRules(month?: string | null): Promise<PerformanceRules> {
  return apiFetch<PerformanceRules>(`/performance/rules${toQuery({ month })}`);
}

export function savePerformanceRule(
  effectiveMonth: string,
  payload: PerformanceRuleUpdateRequest,
): Promise<PerformanceRules> {
  return apiFetch<PerformanceRules>(`/performance/rules/${effectiveMonth}`, {
    method: "PUT",
    body: payload,
  });
}

export function savePerformanceManager(
  month: string,
  payload: PerformanceManagerUpdateRequest,
): Promise<PerformanceRules> {
  return apiFetch<PerformanceRules>(`/performance/managers/${month}`, {
    method: "PUT",
    body: payload,
  });
}
