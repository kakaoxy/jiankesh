import type { components } from "../../types/api";
import { getCachedUser } from "./auth";
import { request } from "./request";

export interface OptionItem {
  id: number;
  name: string;
  sub?: string;
  /** 银行简称（仅机构选项带，039 复制订单信息取用）。 */
  short?: string;
}

type MerchantStoreOption = components["schemas"]["MerchantStoreOption"];
type MerchantAgentResponse = components["schemas"]["MerchantAgentResponse"];
type BankOption = components["schemas"]["BankOption"];
type LoanOfficerResponse = components["schemas"]["LoanOfficerResponse"];
type OrderOption = components["schemas"]["OrderOption"];
type MerchantStoreResponse = components["schemas"]["MerchantStoreResponse"];

function toStoreOption(item: MerchantStoreOption): OptionItem {
  return { id: item.id, name: item.name };
}

export async function loadStores(): Promise<OptionItem[]> {
  const rows = await request<MerchantStoreOption[]>("/merchant/stores/options?status=active");
  return rows.map(toStoreOption);
}

export async function loadAgents(storeId: number): Promise<OptionItem[]> {
  if (!storeId) {
    return [];
  }
  const response = await request<{ items: MerchantAgentResponse[] }>(
    `/merchant/agents?store_id=${storeId}&status=active&page_size=100`,
  );
  return response.items.map((item) => ({
    id: item.id,
    name: item.name,
    sub: item.phone_masked ? "电话已脱敏" : item.phone || "",
  }));
}

export async function loadBanks(): Promise<OptionItem[]> {
  const rows = await request<BankOption[]>("/banks/options");
  return rows.map((item) => ({ id: item.id, name: item.short_name }));
}

/** 机构选择器：单级直选机构行（Base 第 14 条），行显全称 + 银行简称辅字。 */
export async function loadBranches(): Promise<OptionItem[]> {
  const response = await request<components["schemas"]["BankRosterResponse"]>("/banks/roster");
  return response.items
    .filter((item) => item.status === "active")
    .map((item) => ({
      id: item.branch_id,
      name: item.full_name,
      sub: `${item.bank_short_name} · ${item.district}`,
      short: item.bank_short_name || "",
    }));
}

export async function loadLoanOfficers(branchId: number): Promise<OptionItem[]> {
  if (!branchId) {
    return [];
  }
  const response = await request<{ items: LoanOfficerResponse[] }>(
    `/loan-officers?branch_id=${branchId}&status=active&page_size=100`,
  );
  return response.items.map((item) => ({
    id: item.id,
    name: item.name,
    sub: item.phone || "",
  }));
}

export async function loadSalesOptions(): Promise<OptionItem[]> {
  const rows = await request<OrderOption[]>("/orders/sales-options");
  return rows.map((item) => ({ id: item.id, name: item.name }));
}

/** 跟单人/接待人候选（后端 032 新增裁剪列表，仅 id/姓名）。 */
export async function loadFollowUpOptions(): Promise<OptionItem[]> {
  const rows = await request<OrderOption[]>("/orders/follow-up-options");
  return rows.map((item) => ({ id: item.id, name: item.name }));
}

export interface CreateStoreInput {
  name: string;
  address?: string;
}

/** 快速新建门店最小集：名称 + 地址；owner 固定当前登录人（013 口径）。 */
export async function createStore(input: CreateStoreInput): Promise<OptionItem> {
  const user = getCachedUser();
  if (!user) {
    throw new Error("未登录");
  }
  const response = await request<MerchantStoreResponse>("/merchant/stores", {
    method: "POST",
    data: {
      owner_id: user.id,
      name: input.name,
      address: input.address || null,
    },
  });
  return { id: response.id, name: response.name };
}

export interface CreateAgentInput {
  storeId: number;
  name: string;
  phone?: string;
}

/** 快速新建经纪人最小集：姓名 + 电话（D9）。 */
export async function createAgent(input: CreateAgentInput): Promise<OptionItem> {
  const response = await request<MerchantAgentResponse>("/merchant/agents", {
    method: "POST",
    data: {
      store_id: input.storeId,
      name: input.name,
      phone: input.phone || null,
    },
  });
  return { id: response.id, name: response.name };
}
