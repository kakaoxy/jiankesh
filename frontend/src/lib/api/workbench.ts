import { apiFetch } from "@/lib/api-client";
import type { components, operations } from "@/types/api";

type Schemas = components["schemas"];

export type WorkbenchSigningResponse = Schemas["WorkbenchSigningResponse"];
export type WorkbenchFinanceResponse = Schemas["WorkbenchFinanceResponse"];
export type WorkbenchGroupsResponse = Schemas["WorkbenchGroupsResponse"];
export type WorkbenchPeriodStat = Schemas["WorkbenchPeriodStat"];
export type WorkbenchPeriodStats = Schemas["WorkbenchPeriodStats"];
export type WorkbenchPersonRow = Schemas["WorkbenchPersonRow"];
export type WorkbenchPeopleGroup = Schemas["WorkbenchPeopleGroup"];
export type WorkbenchBankRow = Schemas["WorkbenchBankRow"];
export type WorkbenchGroupItem = Schemas["WorkbenchGroupItem"];
export type WorkbenchGroupCandidate = Schemas["WorkbenchGroupCandidate"];
export type WorkbenchGroupCreate = Schemas["WorkbenchGroupCreate"];
export type WorkbenchGroupUpdate = Schemas["WorkbenchGroupUpdate"];

type SigningQuery = NonNullable<
  operations["get_workbench_signing_api_v1_workbench_signing_get"]["parameters"]["query"]
>;
type FinanceQuery = NonNullable<
  operations["get_workbench_finance_api_v1_workbench_finance_get"]["parameters"]["query"]
>;

function monthQuery(month: SigningQuery["month"] | FinanceQuery["month"]): string {
  if (!month) return "";
  return `?month=${encodeURIComponent(month)}`;
}

export function fetchWorkbenchSigning(
  month?: SigningQuery["month"],
  options?: { signal?: AbortSignal },
): Promise<WorkbenchSigningResponse> {
  return apiFetch<WorkbenchSigningResponse>(`/workbench/signing${monthQuery(month)}`, {
    signal: options?.signal,
  });
}

export function fetchWorkbenchFinance(
  month?: FinanceQuery["month"],
  options?: { signal?: AbortSignal },
): Promise<WorkbenchFinanceResponse> {
  return apiFetch<WorkbenchFinanceResponse>(`/workbench/finance${monthQuery(month)}`, {
    signal: options?.signal,
  });
}

export function fetchWorkbenchGroups(): Promise<WorkbenchGroupsResponse> {
  return apiFetch<WorkbenchGroupsResponse>("/workbench/groups");
}

export function createWorkbenchGroup(
  payload: WorkbenchGroupCreate,
): Promise<WorkbenchGroupsResponse> {
  return apiFetch<WorkbenchGroupsResponse>("/workbench/groups", {
    method: "POST",
    body: payload,
  });
}

export function updateWorkbenchGroup(
  groupId: number,
  payload: WorkbenchGroupUpdate,
): Promise<WorkbenchGroupsResponse> {
  return apiFetch<WorkbenchGroupsResponse>(`/workbench/groups/${groupId}`, {
    method: "PATCH",
    body: payload,
  });
}

export function deleteWorkbenchGroup(groupId: number): Promise<WorkbenchGroupsResponse> {
  return apiFetch<WorkbenchGroupsResponse>(`/workbench/groups/${groupId}`, {
    method: "DELETE",
  });
}
