import {
  advanceFinanceSubsidy,
  ApiError,
  fetchFinanceOrders,
  type FinanceAdvanceFilter,
  type FinanceAdvanceChangedItem,
  type FinanceAdvanceSkippedItem,
  type FinanceCostFilter,
  type FinanceOrderListItem,
  type FinanceOrderListParams,
  type FinanceOrderListResponse,
  type FinanceOrderTab,
  type FinanceRiskFilter,
} from "@/lib/api/finance";
import { amountToCents } from "@/lib/finance/format";

import type { AdvanceMode } from "@/components/custom/finance/orders/list/advance-dialog";

export const ORDERS_PAGE_SIZE = 8;

/** 后端 advance-subsidy 单次最多 500 个 ids；全选超过 500 时顺序分批，聚合语义与单次一致。 */
export const ADVANCE_BATCH_LIMIT = 500;

export type FilterParams = Omit<FinanceOrderListParams, "page" | "page_size">;

export type AdvanceState = {
  mode: AdvanceMode;
  targets: FinanceOrderListItem[];
  skippedCount: number;
};

export type ResultState = {
  key: string;
  token: number;
  data: FinanceOrderListResponse;
  selectableIds: number[] | null; // 首屏尚未取，客户端刷新后补齐
};

export type AdvanceBatchOutcome = {
  changed: FinanceAdvanceChangedItem[];
  skipped: FinanceAdvanceSkippedItem[];
  changedCount: number;
  skippedCount: number;
  deltaCents: number;
  completedBatches: number;
};

export type AdvanceBatchResult =
  | { ok: true; completedBatches: number; outcome: AdvanceBatchOutcome }
  | {
      ok: false;
      completedBatches: number;
      outcome: AdvanceBatchOutcome;
      error: unknown;
    };

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** 生效筛选项数量：状态页签 + 机构 + 提醒 + 成本 + 垫付 + 搜索，各算 1 项。 */
export function countActiveFilters(filters: {
  tab: FinanceOrderTab;
  bankId: string;
  risk: FinanceRiskFilter;
  cost: FinanceCostFilter;
  advance: FinanceAdvanceFilter;
  q: string;
}): number {
  return (
    (filters.tab !== "all" ? 1 : 0) +
    (filters.bankId !== "all" ? 1 : 0) +
    (filters.risk !== "all" ? 1 : 0) +
    (filters.cost !== "all" ? 1 : 0) +
    (filters.advance !== "all" ? 1 : 0) +
    (filters.q ? 1 : 0)
  );
}

/** 批量栏汇总：仅用于展示（最终金额以后端响应为准）。 */
export function sumSelectedPayable(items: FinanceOrderListItem[]): number {
  return items.reduce((sum, item) => sum + Number(item.payable_total || 0), 0);
}

export function sumSelectedSubsidy(items: FinanceOrderListItem[]): number {
  return items.reduce((sum, item) => sum + Number(item.advance_subsidy_amount || 0), 0);
}

/** 全选当前筛选结果时，用 page_size=100 逐页补齐跨页订单快照（用于批量栏金额与逐单预览）。 */
export async function fetchAllFilteredItems(params: FilterParams): Promise<FinanceOrderListItem[]> {
  const collected: FinanceOrderListItem[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const response = await fetchFinanceOrders({ ...params, page, page_size: 100 });
    collected.push(...response.items);
    if (collected.length >= response.total || response.items.length === 0) break;
  }
  return collected;
}

/**
 * 顺序分批调用批量垫付接口（每批 ≤500 个 ids），聚合 changed/skipped/delta_total。
 * 任一批失败即停止，返回已成功批次的聚合结果；调用方据此刷新列表并如实提示已生效部分。
 */
export async function runFinanceAdvanceBatches(
  mode: AdvanceMode,
  ids: number[],
): Promise<AdvanceBatchResult> {
  const outcome: AdvanceBatchOutcome = {
    changed: [],
    skipped: [],
    changedCount: 0,
    skippedCount: 0,
    deltaCents: 0,
    completedBatches: 0,
  };
  for (let start = 0; start < ids.length; start += ADVANCE_BATCH_LIMIT) {
    try {
      const response = await advanceFinanceSubsidy({
        mode,
        ids: ids.slice(start, start + ADVANCE_BATCH_LIMIT),
      });
      outcome.changed.push(...response.changed);
      outcome.skipped.push(...response.skipped);
      outcome.changedCount += response.changed_count;
      outcome.skippedCount += response.skipped_count;
      outcome.deltaCents += amountToCents(response.delta_total);
      outcome.completedBatches += 1;
    } catch (error) {
      return { ok: false, completedBatches: outcome.completedBatches, outcome, error };
    }
  }
  return { ok: true, completedBatches: outcome.completedBatches, outcome };
}
