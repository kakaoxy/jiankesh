import { apiFetch } from "@/lib/api-client";
import type { components, operations } from "@/types/api";

export type MerchantStoreResponse = components["schemas"]["MerchantStoreResponse"];
export type MerchantStoreStats = components["schemas"]["MerchantStoreStats"];
export type PaginatedMerchantStores = components["schemas"]["PaginatedMerchantStores"];
export type MerchantStoreCreate = components["schemas"]["MerchantStoreCreate"];
export type MerchantStoreUpdate = components["schemas"]["MerchantStoreUpdate"];
export type MerchantStoreOption = components["schemas"]["MerchantStoreOption"];
export type MerchantOwnerOption = components["schemas"]["MerchantOwnerOption"];
export type MerchantAgentResponse = components["schemas"]["MerchantAgentResponse"];
export type MerchantAgentStats = components["schemas"]["MerchantAgentStats"];
export type PaginatedMerchantAgents = components["schemas"]["PaginatedMerchantAgents"];
export type MerchantAgentCreate = components["schemas"]["MerchantAgentCreate"];
export type MerchantAgentUpdate = components["schemas"]["MerchantAgentUpdate"];
export type DeleteStoreResponse = components["schemas"]["DeleteStoreResponse"];
export type DeleteAgentResponse = components["schemas"]["DeleteAgentResponse"];

export type StoreFilter = NonNullable<
  operations["list_stores_api_v1_merchant_stores_get"]["parameters"]["query"]
>;
export type AgentFilter = NonNullable<
  operations["list_agents_api_v1_merchant_agents_get"]["parameters"]["query"]
>;
export type StoreOptionFilter = NonNullable<
  operations["get_store_options_api_v1_merchant_stores_options_get"]["parameters"]["query"]
>;

export function toQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "" || value === "all") continue;
    if (value === false) continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export function fetchStores(params: StoreFilter = {}): Promise<PaginatedMerchantStores> {
  return apiFetch<PaginatedMerchantStores>(`/merchant/stores${toQuery(params)}`);
}

export function fetchStoreStats(): Promise<MerchantStoreStats> {
  return apiFetch<MerchantStoreStats>("/merchant/stores/stats");
}

export function fetchStore(id: number): Promise<MerchantStoreResponse> {
  return apiFetch<MerchantStoreResponse>(`/merchant/stores/${id}`);
}

export function createStore(payload: MerchantStoreCreate): Promise<MerchantStoreResponse> {
  return apiFetch<MerchantStoreResponse>("/merchant/stores", { method: "POST", body: payload });
}

export function updateStore(
  id: number,
  payload: MerchantStoreUpdate,
): Promise<MerchantStoreResponse> {
  return apiFetch<MerchantStoreResponse>(`/merchant/stores/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function deleteStore(id: number): Promise<DeleteStoreResponse> {
  return apiFetch<DeleteStoreResponse>(`/merchant/stores/${id}`, { method: "DELETE" });
}

export function fetchStoreOptions(params: StoreOptionFilter = {}): Promise<MerchantStoreOption[]> {
  return apiFetch<MerchantStoreOption[]>(`/merchant/stores/options${toQuery(params)}`);
}

export function fetchOwners(): Promise<MerchantOwnerOption[]> {
  return apiFetch<MerchantOwnerOption[]>("/merchant/owners");
}

export function fetchAgents(params: AgentFilter = {}): Promise<PaginatedMerchantAgents> {
  return apiFetch<PaginatedMerchantAgents>(`/merchant/agents${toQuery(params)}`);
}

export function fetchAgentStats(): Promise<MerchantAgentStats> {
  return apiFetch<MerchantAgentStats>("/merchant/agents/stats");
}

export function fetchAgent(id: number): Promise<MerchantAgentResponse> {
  return apiFetch<MerchantAgentResponse>(`/merchant/agents/${id}`);
}

export function createAgent(payload: MerchantAgentCreate): Promise<MerchantAgentResponse> {
  return apiFetch<MerchantAgentResponse>("/merchant/agents", { method: "POST", body: payload });
}

export function updateAgent(
  id: number,
  payload: MerchantAgentUpdate,
): Promise<MerchantAgentResponse> {
  return apiFetch<MerchantAgentResponse>(`/merchant/agents/${id}`, {
    method: "PATCH",
    body: payload,
  });
}

export function deleteAgent(id: number): Promise<DeleteAgentResponse> {
  return apiFetch<DeleteAgentResponse>(`/merchant/agents/${id}`, { method: "DELETE" });
}

/** 导出走独立 GET 接口，浏览器直接下载（服务端已按当前用户收窄范围）。 */
export function storeExportUrl(params: StoreFilter = {}): string {
  return `/api/v1/merchant/stores/export${toQuery(params)}`;
}

export function agentExportUrl(params: AgentFilter = {}): string {
  return `/api/v1/merchant/agents/export${toQuery(params)}`;
}
