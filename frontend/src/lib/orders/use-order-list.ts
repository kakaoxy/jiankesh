"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { fetchOrderStats, fetchOrders, mapApiOrder, type ApiOrderStats } from "./api";
import {
  toOrderListQuery,
  toOrderStatsQuery,
  orderListStateKey,
  type OrderListState,
} from "./list-query";
import type { Order } from "./types";

export type LoadStatus = "loading" | "ready" | "error";

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "订单加载失败，请稍后重试。";
}

type ListData = { key: string; orders: Order[]; total: number };

/**
 * 列表查询状态机：URL 状态 -> 单次请求 -> {loading|ready|error}。
 * - status 由“已加载的查询键”派生，effect 内不做同步 setState；
 * - requestSeq 保证快速切 tab/翻页时旧响应不会覆盖新响应。
 */
export function useOrderList(state: OrderListState, scope?: "sales") {
  const key = orderListStateKey(state, scope);
  const [data, setData] = useState<ListData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  const loaded = data?.key === key;
  const status: LoadStatus = loaded ? "ready" : error && failedKey === key ? "error" : "loading";

  useEffect(() => {
    const current = ++seq.current;
    let cancelled = false;
    async function run() {
      try {
        const result = await fetchOrders(toOrderListQuery(state, scope));
        if (cancelled || current !== seq.current) return;
        setData({ key, orders: result.items.map(mapApiOrder), total: result.total });
        setError(null);
      } catch (cause) {
        if (cancelled || current !== seq.current) return;
        setError(errorMessage(cause));
        setFailedKey(key);
      }
    }
    void run();
    return () => {
      cancelled = true;
      seq.current += 1;
    };
    // key 已包含全部筛选值；state 对象每次渲染都是新字面量，不能作为依赖。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, scope]);

  const refresh = useCallback(async () => {
    const current = ++seq.current;
    setRefreshing(true);
    try {
      const result = await fetchOrders(toOrderListQuery(state, scope));
      if (current !== seq.current) return;
      setData({ key, orders: result.items.map(mapApiOrder), total: result.total });
      setError(null);
      setFailedKey(null);
    } catch (cause) {
      if (current !== seq.current) return;
      setError(errorMessage(cause));
      setFailedKey(key);
    } finally {
      if (current === seq.current) setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, scope]);

  return {
    orders: loaded ? data.orders : [],
    total: loaded ? data.total : 0,
    status,
    error,
    refreshing,
    refresh,
  };
}

/** 看板统计：与列表并行请求，失败不影响列表可用。 */
export function useOrderStats(state: OrderListState, scope?: "sales") {
  const queryKey = orderListStateKey(state, scope);
  const [data, setData] = useState<{ key: string; value: ApiOrderStats } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const seq = useRef(0);

  // 与列表同一条状态机：只有当前筛选键的数据/失败才参与展示，避免旧筛选的 KPI 冒充新结果。
  const loaded = data?.key === queryKey;
  const status: LoadStatus =
    error && failedKey === queryKey ? "error" : loaded ? "ready" : "loading";
  const stats = loaded ? data.value : null;

  useEffect(() => {
    const current = ++seq.current;
    let cancelled = false;
    async function run() {
      try {
        const result = await fetchOrderStats(toOrderStatsQuery(state, scope));
        if (cancelled || current !== seq.current) return;
        setData({ key: queryKey, value: result });
        setError(null);
        setFailedKey(null);
      } catch (cause) {
        if (cancelled || current !== seq.current) return;
        setError(errorMessage(cause));
        setFailedKey(queryKey);
      }
    }
    void run();
    return () => {
      cancelled = true;
      seq.current += 1;
    };
    // queryKey 已包含全部筛选值；state 每次渲染都是新对象。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, scope]);

  const refresh = useCallback(async () => {
    const current = ++seq.current;
    setRefreshing(true);
    try {
      const result = await fetchOrderStats(toOrderStatsQuery(state, scope));
      if (current !== seq.current) return;
      setData({ key: queryKey, value: result });
      setError(null);
      setFailedKey(null);
    } catch (cause) {
      if (current !== seq.current) return;
      setError(errorMessage(cause));
      setFailedKey(queryKey);
    } finally {
      if (current === seq.current) setRefreshing(false);
    }
    // queryKey 已包含全部筛选值；state 每次渲染都是新对象。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey, scope]);

  return { stats, status, error, refreshing, refresh };
}
