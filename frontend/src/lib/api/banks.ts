import { apiFetch } from "@/lib/api-client";
import type { components, operations } from "@/types/api";

export type BankRosterItem = components["schemas"]["BankRosterItem"];
export type BankRosterResponse = components["schemas"]["BankRosterResponse"];
export type BankRosterSummary = components["schemas"]["BankRosterSummary"];
export type BankResponse = components["schemas"]["BankResponse"];
export type BankCreate = components["schemas"]["BankCreate"];
export type BankUpdate = components["schemas"]["BankUpdate"];
export type BranchCreate = components["schemas"]["BranchCreate"];
export type BranchUpdate = components["schemas"]["BranchUpdate"];
export type BranchDetailResponse = components["schemas"]["BranchDetailResponse"];
export type PolicyVersionResponse = components["schemas"]["PolicyVersionResponse"];
export type PolicyRateTier = components["schemas"]["PolicyRateTier"];
export type PolicyPublishRequest = components["schemas"]["PolicyPublishRequest"];
export type PolicyResolveResponse = components["schemas"]["PolicyResolveResponse"];
export type BankPolicyListResponse = components["schemas"]["BankPolicyListResponse"];

export type BankRosterFilter = NonNullable<
  operations["get_roster_api_v1_banks_roster_get"]["parameters"]["query"]
>;

function toQuery(params: object): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function fetchRoster(params: BankRosterFilter = {}): Promise<BankRosterResponse> {
  return apiFetch<BankRosterResponse>(`/banks/roster${toQuery(params)}`);
}

export function fetchBank(id: number): Promise<BankResponse> {
  return apiFetch<BankResponse>(`/banks/${id}`);
}

export function createBank(payload: BankCreate): Promise<BankResponse> {
  return apiFetch<BankResponse>("/banks", { method: "POST", body: payload });
}

export function updateBank(id: number, payload: BankUpdate): Promise<BankResponse> {
  return apiFetch<BankResponse>(`/banks/${id}`, { method: "PATCH", body: payload });
}

export function fetchBranch(id: number): Promise<BranchDetailResponse> {
  return apiFetch<BranchDetailResponse>(`/banks/branches/${id}`);
}

export function createBranch(payload: BranchCreate): Promise<BranchDetailResponse> {
  return apiFetch<BranchDetailResponse>("/banks/branches", { method: "POST", body: payload });
}

export function updateBranch(id: number, payload: BranchUpdate): Promise<BranchDetailResponse> {
  return apiFetch<BranchDetailResponse>(`/banks/branches/${id}`, { method: "PATCH", body: payload });
}

export function fetchPolicies(branchId: number): Promise<BankPolicyListResponse> {
  return apiFetch<BankPolicyListResponse>(`/banks/branches/${branchId}/policies`);
}

export function publishPolicy(
  branchId: number,
  payload: PolicyPublishRequest,
): Promise<PolicyVersionResponse> {
  return apiFetch<PolicyVersionResponse>(`/banks/branches/${branchId}/policies`, {
    method: "POST",
    body: payload,
  });
}

export function resolvePolicy(
  branchId: number,
  signDate: string,
  minLoanAmount?: string,
): Promise<PolicyResolveResponse> {
  return apiFetch<PolicyResolveResponse>(
    `/banks/branches/${branchId}/policies/resolve${toQuery({
      sign_date: signDate,
      min_loan_amount: minLoanAmount,
    })}`,
  );
}
