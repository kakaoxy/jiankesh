// 订单列表的 URL 状态机：tab/page/关键词/筛选全部由 URL 驱动，
// 刷新、返回、分享都能还原同一视图；解析与序列化是纯函数，便于单测。

export type OrderTab = "all" | "dispatch" | "sign" | "approval" | "disbursed" | "done" | "cancelled";

export type OrderListState = {
  tab: OrderTab;
  page: number;
  keyword: string;
  bankBranchId?: number;
  followUpId?: number;
  assignedOnly: boolean;
  needsConfirm: boolean;
};

export const ORDER_PAGE_SIZE = 8;

export const DEFAULT_ORDER_LIST_STATE: OrderListState = {
  tab: "all",
  page: 1,
  keyword: "",
  assignedOnly: false,
  needsConfirm: false,
};

const TABS: OrderTab[] = ["all", "dispatch", "sign", "approval", "disbursed", "done", "cancelled"];

function positiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

export function normalizeTab(raw: string | null | undefined): OrderTab {
  if (raw === "pending") return "dispatch";
  if (raw === "signed") return "sign";
  return TABS.includes(raw as OrderTab) ? (raw as OrderTab) : "all";
}

export function parseOrderListState(params: Pick<URLSearchParams, "get">): OrderListState {
  const state: OrderListState = {
    tab: normalizeTab(params.get("tab")),
    page: positiveInt(params.get("page")) ?? 1,
    keyword: (params.get("q") ?? "").slice(0, 64),
    assignedOnly: params.get("assigned") === "1",
    needsConfirm: params.get("confirm") === "1",
  };
  const bankBranchId = positiveInt(params.get("bank"));
  if (bankBranchId) state.bankBranchId = bankBranchId;
  const followUpId = positiveInt(params.get("owner"));
  if (followUpId) state.followUpId = followUpId;
  return state;
}

export function orderListStateToSearch(state: OrderListState): string {
  const params = new URLSearchParams();
  if (state.tab !== "all") params.set("tab", state.tab);
  if (state.page > 1) params.set("page", String(state.page));
  if (state.keyword) params.set("q", state.keyword);
  if (state.bankBranchId) params.set("bank", String(state.bankBranchId));
  if (state.followUpId) params.set("owner", String(state.followUpId));
  if (state.assignedOnly) params.set("assigned", "1");
  if (state.needsConfirm) params.set("confirm", "1");
  return params.toString();
}

/** 同一份筛选必须产生同一个请求键，避免对象字面量导致的无限刷新。 */
export function orderListStateKey(state: OrderListState, scope?: "sales"): string {
  return [state.tab, state.page, state.keyword, state.bankBranchId ?? "", state.followUpId ?? "", state.assignedOnly ? 1 : 0, state.needsConfirm ? 1 : 0, scope ?? ""].join("|");
}

export type OrderListQueryInput = {
  stage?: Exclude<OrderTab, "all">;
  keyword?: string;
  bank_branch_id?: number;
  follow_up_id?: number;
  only_assigned?: boolean;
  needs_confirm?: boolean;
  page?: number;
  page_size?: number;
  scope?: "sales";
};

export type OrderStatsQueryInput = Omit<OrderListQueryInput, "page" | "page_size">;

/** 后端只接受单个 stage；tab=all 时不下发 stage。 */
export function toOrderListQuery(state: OrderListState, scope?: "sales"): OrderListQueryInput {
  return {
    stage: state.tab === "all" ? undefined : state.tab,
    keyword: state.keyword || undefined,
    bank_branch_id: state.bankBranchId,
    follow_up_id: state.followUpId,
    only_assigned: state.assignedOnly || undefined,
    needs_confirm: state.needsConfirm || undefined,
    page: state.page,
    page_size: ORDER_PAGE_SIZE,
    scope,
  };
}

/** 统计与列表共用同一组筛选，但不分页；否则看板数字和列表结果对不上。 */
export function toOrderStatsQuery(
  state: OrderListState,
  scope?: "sales",
): OrderStatsQueryInput {
  const query = toOrderListQuery(state, scope);
  delete query.page;
  delete query.page_size;
  return query;
}
