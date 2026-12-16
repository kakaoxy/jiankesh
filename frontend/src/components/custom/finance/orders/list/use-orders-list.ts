"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { FALLBACK_TABS } from "@/components/custom/finance/orders/list/orders-toolbar";
import { useToast } from "@/components/custom/toast";
import type { AdvanceMode } from "@/components/custom/finance/orders/list/advance-dialog";
import type { ExportScope } from "@/components/custom/finance/orders/list/export-drawer";
import {
  advanceFinanceSubsidy,
  ApiError,
  fetchFinanceOrders,
  fetchFinanceOrdersExport,
  fetchFinanceSelectableIds,
  saveBlob,
  type FinanceAdvanceFilter,
  type FinanceCostFilter,
  type FinanceOrderListItem,
  type FinanceOrderListParams,
  type FinanceOrderListResponse,
  type FinanceOrderTab,
  type FinanceRiskFilter,
} from "@/lib/api/finance";
import { formatAmount, todayShanghai } from "@/lib/finance/format";

export const ORDERS_PAGE_SIZE = 8;

type FilterParams = Omit<FinanceOrderListParams, "page" | "page_size">;

type AdvanceState = {
  mode: AdvanceMode;
  targets: FinanceOrderListItem[];
  skippedCount: number;
};

type ResultState = {
  key: string;
  token: number;
  data: FinanceOrderListResponse;
  selectableIds: number[] | null; // 首屏尚未取，客户端刷新后补齐
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/** 全选当前筛选结果时，用 page_size=100 逐页补齐跨页订单快照（用于批量栏金额与逐单预览）。 */
async function fetchAllFilteredItems(params: FilterParams): Promise<FinanceOrderListItem[]> {
  const collected: FinanceOrderListItem[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const response = await fetchFinanceOrders({ ...params, page, page_size: 100 });
    collected.push(...response.items);
    if (collected.length >= response.total || response.items.length === 0) break;
  }
  return collected;
}

/**
 * 财务订单总览数据/交互状态（拆出 Client 以保持单文件 ≤500 行）。
 * 筛选/分页 -> listKey -> 单次请求；loading 由 key 与重试 token 派生，effect 内不同步 setState；
 * requestSeq + canceled 防旧响应覆盖；首屏先渲染服务端 initial，再客户端刷新补齐 selectable-ids。
 */
export function useOrdersList({
  initial,
  failed,
}: {
  initial: FinanceOrderListResponse | null;
  failed: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [tab, setTab] = useState<FinanceOrderTab>("all");
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [bankId, setBankId] = useState("all");
  const [risk, setRisk] = useState<FinanceRiskFilter>("all");
  const [cost, setCost] = useState<FinanceCostFilter>("all");
  const [advance, setAdvance] = useState<FinanceAdvanceFilter>("all");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [selectedMap, setSelectedMap] = useState<Map<number, FinanceOrderListItem>>(
    () => new Map(),
  );
  const [selectAllBusy, setSelectAllBusy] = useState(false);
  const [advanceState, setAdvanceState] = useState<AdvanceState | null>(null);
  const [advanceSubmitting, setAdvanceSubmitting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);

  const filterParams = useMemo<FilterParams>(
    () => ({
      tab,
      q: q || undefined,
      bank_id: bankId === "all" ? undefined : Number(bankId),
      risk,
      cost,
      advance,
    }),
    [tab, q, bankId, risk, cost, advance],
  );

  const listParams = useMemo<FinanceOrderListParams>(
    () => ({ ...filterParams, page, page_size: ORDERS_PAGE_SIZE }),
    [filterParams, page],
  );

  const listKey = useMemo(() => JSON.stringify(listParams), [listParams]);

  const [result, setResult] = useState<ResultState | null>(() =>
    initial ? { key: listKey, token: 0, data: initial, selectableIds: null } : null,
  );
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(() =>
    initial === null && failed
      ? { key: listKey, message: "财务订单加载失败，请稍后重试。" }
      : null,
  );
  const requestSeq = useRef(0);

  const hasCurrentResult = result?.key === listKey;
  const error = errorState && errorState.key === listKey ? errorState.message : null;
  const loading = !error && (!hasCurrentResult || result?.token !== reloadToken);
  const data = result?.data ?? null;
  const selectableIds = useMemo(
    () => (hasCurrentResult ? (result?.selectableIds ?? []) : []),
    [hasCurrentResult, result],
  );

  useEffect(() => {
    const current = ++requestSeq.current;
    const token = reloadToken;
    let cancelled = false;

    async function run() {
      try {
        const [list, ids] = await Promise.all([
          fetchFinanceOrders(listParams),
          fetchFinanceSelectableIds(filterParams),
        ]);
        if (cancelled || current !== requestSeq.current) return;
        setResult({ key: listKey, token, data: list, selectableIds: ids.ids });
        setErrorState(null);
      } catch (caught) {
        if (cancelled || current !== requestSeq.current) return;
        setErrorState({
          key: listKey,
          message: errorMessage(caught, "财务订单加载失败，请稍后重试。"),
        });
      }
    }

    void run();
    return () => {
      cancelled = true;
      requestSeq.current += 1;
    };
  }, [filterParams, listKey, listParams, reloadToken]);

  // 重新拉列表与可处理 ID；用于失败重试、批量垫付成功后的刷新。
  const reload = useCallback(() => {
    setErrorState(null);
    setReloadToken((current) => current + 1);
  }, []);

  useEffect(() => {
    const trimmed = qInput.trim();
    if (trimmed === q) return;
    const timer = window.setTimeout(() => {
      setSelectedMap(new Map());
      setPage(1);
      setQ(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [qInput, q]);

  const applyFilter = useCallback((apply: () => void) => {
    setSelectedMap(new Map());
    setPage(1);
    apply();
  }, []);

  const changeQInput = useCallback((value: string) => setQInput(value), []);

  const submitSearch = useCallback(() => {
    const trimmed = qInput.trim();
    if (trimmed !== q) {
      setSelectedMap(new Map());
      setPage(1);
      setQ(trimmed);
    }
  }, [qInput, q]);

  const resetFilters = useCallback(() => {
    setSelectedMap(new Map());
    setTab("all");
    setBankId("all");
    setRisk("all");
    setCost("all");
    setAdvance("all");
    setQInput("");
    setQ("");
    setPage(1);
  }, []);

  const changeTab = useCallback(
    (next: FinanceOrderTab) => applyFilter(() => setTab(next)),
    [applyFilter],
  );
  const changeBank = useCallback(
    (next: string) => applyFilter(() => setBankId(next)),
    [applyFilter],
  );
  const changeRisk = useCallback(
    (next: FinanceRiskFilter) => applyFilter(() => setRisk(next)),
    [applyFilter],
  );
  const changeCost = useCallback(
    (next: FinanceCostFilter) => applyFilter(() => setCost(next)),
    [applyFilter],
  );
  const changeAdvance = useCallback(
    (next: FinanceAdvanceFilter) => applyFilter(() => setAdvance(next)),
    [applyFilter],
  );
  const changePage = useCallback(
    (next: number) => {
      if (next === page || next < 1) return;
      setPage(next);
    },
    [page],
  );

  const selectedItems = useMemo(() => Array.from(selectedMap.values()), [selectedMap]);
  const selectedIds = useMemo(() => new Set(selectedMap.keys()), [selectedMap]);
  const selectedCount = selectedMap.size;
  const selectedPay = useMemo(
    () => selectedItems.reduce((sum, item) => sum + Number(item.payable_total || 0), 0),
    [selectedItems],
  );
  const selectedSubsidy = useMemo(
    () =>
      selectedItems.reduce((sum, item) => sum + Number(item.advance_subsidy_amount || 0), 0),
    [selectedItems],
  );
  const someSelected = selectedCount > 0;
  const allSelected = useMemo(
    () => selectableIds.length > 0 && selectableIds.every((id) => selectedMap.has(id)),
    [selectableIds, selectedMap],
  );
  const canMark = useMemo(
    () => selectedItems.some((item) => !item.advance_subsidy),
    [selectedItems],
  );
  const canUnmark = useMemo(
    () => selectedItems.some((item) => item.advance_subsidy),
    [selectedItems],
  );

  const toggleRow = useCallback(
    (item: FinanceOrderListItem) => {
      if (!item.selectable || loading) return;
      setSelectedMap((current) => {
        const next = new Map(current);
        if (next.has(item.id)) next.delete(item.id);
        else next.set(item.id, item);
        return next;
      });
    },
    [loading],
  );

  const toggleAll = useCallback(async () => {
    if (selectAllBusy || loading) return;
    if (allSelected) {
      setSelectedMap(new Map());
      return;
    }
    if (selectableIds.length === 0) return;
    setSelectAllBusy(true);
    try {
      const missing = selectableIds.filter((id) => !selectedMap.has(id));
      const next = new Map(selectedMap);
      if (missing.length > 0) {
        const allItems = await fetchAllFilteredItems(filterParams);
        const byId = new Map(allItems.map((item) => [item.id, item]));
        for (const id of selectableIds) {
          const item = byId.get(id);
          if (item?.selectable) next.set(id, item);
        }
      }
      setSelectedMap(next);
    } catch (caught) {
      toast({
        title: errorMessage(caught, "加载可处理订单失败，请稍后重试。"),
        variant: "error",
      });
    } finally {
      setSelectAllBusy(false);
    }
  }, [
    allSelected,
    filterParams,
    loading,
    selectAllBusy,
    selectableIds,
    selectedMap,
    toast,
  ]);

  const openAdvance = useCallback(
    (mode: AdvanceMode) => {
      const targets = selectedItems.filter((item) =>
        mode === "mark" ? !item.advance_subsidy : item.advance_subsidy,
      );
      if (targets.length === 0) {
        toast({
          title:
            mode === "mark"
              ? "所选订单均已标记垫付补贴，无需重复处理"
              : "所选订单均未标记垫付补贴",
        });
        return;
      }
      setAdvanceState({
        mode,
        targets,
        skippedCount: selectedItems.length - targets.length,
      });
    },
    [selectedItems, toast],
  );

  const closeAdvance = useCallback(() => {
    if (!advanceSubmitting) setAdvanceState(null);
  }, [advanceSubmitting]);

  const confirmAdvance = useCallback(async () => {
    if (!advanceState || advanceSubmitting) return;
    const { mode, targets } = advanceState;
    setAdvanceSubmitting(true);
    try {
      const response = await advanceFinanceSubsidy({
        mode,
        ids: targets.map((item) => item.id),
      });
      if (response.changed_count === 0) {
        // 竞态导致无可变更订单：不提示成功，保留后端跳过语义并刷新最新状态。
        const reason = response.skipped[0]?.reason;
        toast({
          title: "所选订单无需变更",
          description: reason ?? "订单状态可能已变化，已刷新最新列表。",
          variant: "error",
        });
      } else {
        const delta = formatAmount(response.delta_total.replace("-", ""));
        const estimateNote = response.changed.some((item) => item.is_estimate)
          ? "（含待放款订单，放款后按放款商贷额重算）"
          : "";
        const skippedNote =
          response.skipped_count > 0 ? `另有 ${response.skipped_count} 张已跳过` : "";
        toast({
          title:
            mode === "mark"
              ? `已为 ${response.changed_count} 张财务订单标记「垫付补贴」，新增 ${delta} 积分${estimateNote}`
              : `已取消 ${response.changed_count} 张财务订单的「垫付补贴」，调减 ${delta} 积分${estimateNote}`,
          description: skippedNote || undefined,
        });
      }
      setAdvanceState(null);
      setSelectedMap(new Map());
      reload();
      // 让 Server Component 的 AppShell 顶栏铃铛与侧栏提醒数重新取数。
      router.refresh();
    } catch (caught) {
      // 失败保留弹窗与勾选，不伪成功。
      toast({
        title: errorMessage(caught, "操作失败，请稍后重试。"),
        variant: "error",
      });
    } finally {
      setAdvanceSubmitting(false);
    }
  }, [advanceState, advanceSubmitting, reload, router, toast]);

  const searchPending = qInput.trim() !== q;

  const openExport = useCallback(() => {
    if (!data || loading || searchPending) return;
    setExportOpen(true);
  }, [data, loading, searchPending]);

  const closeExport = useCallback(() => {
    if (!exportBusy) setExportOpen(false);
  }, [exportBusy]);

  const runExport = useCallback(
    async (scope: ExportScope) => {
      if (exportBusy || !data || loading) return;
      setExportBusy(true);
      try {
        const res = await fetchFinanceOrdersExport({
          ...filterParams,
          scope,
          ids: scope === "selected" ? Array.from(selectedMap.keys()) : undefined,
        });
        saveBlob(res.blob, res.filename);
        setExportOpen(false);
        toast({
          title: `已导出 ${scope === "selected" ? selectedCount : data.total} 张财务订单 · ${res.filename}`,
        });
      } catch (caught) {
        // 导出失败保留抽屉，等待用户重试；不得伪提示成功。
        toast({
          title: errorMessage(caught, "导出失败，请稍后重试。"),
          description: "本次导出未完成，可关闭后重试或稍后再试。",
          variant: "error",
        });
      } finally {
        setExportBusy(false);
      }
    },
    [data, exportBusy, filterParams, loading, selectedCount, selectedMap, toast],
  );

  const activeFilters =
    (tab !== "all" ? 1 : 0) +
    (bankId !== "all" ? 1 : 0) +
    (risk !== "all" ? 1 : 0) +
    (cost !== "all" ? 1 : 0) +
    (advance !== "all" ? 1 : 0) +
    (q ? 1 : 0);

  const today = data?.today ?? todayShanghai();
  const [year, month] = today.split("-");
  const eyebrow = `财务与绩效 · ${year} 年 ${Number(month)} 月`;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const filterSummary =
    activeFilters > 0
      ? `已筛选 ${activeFilters} 项 · ${total} 张`
      : `全部 ${data?.total_orders ?? 0} 张`;
  const tabs = data?.tabs ?? FALLBACK_TABS;

  return {
    data,
    hasCurrentResult,
    loading,
    error,
    tab,
    qInput,
    bankId,
    risk,
    cost,
    advance,
    selectedIds,
    selectableIds,
    selectedCount,
    selectedPay,
    selectedSubsidy,
    allSelected,
    someSelected,
    canMark,
    canUnmark,
    selectAllBusy,
    advanceState,
    advanceSubmitting,
    exportOpen,
    exportBusy,
    activeFilters,
    filterSummary,
    eyebrow,
    today,
    items,
    total,
    tabs,
    searchPending,
    changeQInput,
    submitSearch,
    changeTab,
    changeBank,
    changeRisk,
    changeCost,
    changeAdvance,
    changePage,
    resetFilters,
    clearSelection: () => setSelectedMap(new Map()),
    toggleRow,
    toggleAll,
    openAdvance,
    closeAdvance,
    confirmAdvance,
    openExport,
    closeExport,
    runExport,
    retry: reload,
  };
}
