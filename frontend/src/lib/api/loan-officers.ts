import { apiFetch } from "@/lib/api-client";
import type { components } from "@/types/api";

export type LoanOfficerResponse = components["schemas"]["LoanOfficerResponse"];
export type LoanOfficerStats = components["schemas"]["LoanOfficerStats"];
export type PaginatedLoanOfficers = components["schemas"]["PaginatedLoanOfficers"];
export type LoanOfficerCreate = components["schemas"]["LoanOfficerCreate"];
export type LoanOfficerUpdate = components["schemas"]["LoanOfficerUpdate"];

export type LoanOfficerFilter = {
  q?: string;
  bank_id?: number | string;
  branch_id?: number | string;
  status?: "active" | "left" | "all";
  page?: number;
  page_size?: number;
};

function toQuery(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "" || value === "all") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function fetchLoanOfficers(params: LoanOfficerFilter = {}): Promise<PaginatedLoanOfficers> {
  return apiFetch<PaginatedLoanOfficers>(`/loan-officers${toQuery(params)}`);
}

export function fetchLoanOfficerStats(params: { branch_id?: number | string } = {}): Promise<LoanOfficerStats> {
  return apiFetch<LoanOfficerStats>(`/loan-officers/stats${toQuery(params)}`);
}

export function fetchLoanOfficer(id: number): Promise<LoanOfficerResponse> {
  return apiFetch<LoanOfficerResponse>(`/loan-officers/${id}`);
}

export function createLoanOfficer(payload: LoanOfficerCreate): Promise<LoanOfficerResponse> {
  return apiFetch<LoanOfficerResponse>("/loan-officers", { method: "POST", body: payload });
}

export function updateLoanOfficer(
  id: number,
  payload: LoanOfficerUpdate,
): Promise<LoanOfficerResponse> {
  return apiFetch<LoanOfficerResponse>(`/loan-officers/${id}`, { method: "PATCH", body: payload });
}
