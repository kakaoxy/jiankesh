"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api-client";
import { fetchOrder, mapApiOrder } from "./api.ts";
import { messageForError } from "./submission.ts";
import type { Order } from "./types.ts";

export type OrderDetailStatus = "loading" | "ready" | "not_found" | "error";

export type OrderDetailState = {
  status: OrderDetailStatus;
  order: Order | null;
  error: string | null;
  refreshing: boolean;
};

export type OrderDetailController = OrderDetailState & {
  refresh: () => Promise<Order | undefined>;
};

/**
 * 操作页统一取单：按 key 直接 GET /orders/{key}，不再依赖列表 store。
 * - loading/not_found/error 三态互斥，首帧不再渲染“未找到”；
 * - status 由“已加载的 key”派生，effect 内不做同步 setState；
 * - 请求序号防止乱序覆盖；刷新时保留旧数据避免闪烁。
 */
export function useOrderDetail(key: string | undefined): OrderDetailController {
  const [data, setData] = useState<{ key: string; order: Order } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [notFoundKey, setNotFoundKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const requestSeq = useRef(0);

  const status: OrderDetailStatus = !key
    ? "not_found"
    : data?.key === key
      ? "ready"
      : notFoundKey === key
        ? "not_found"
        : error && errorKey === key
          ? "error"
          : "loading";

  useEffect(() => {
    const orderKey = key ?? "";
    if (!orderKey) return;
    const current = ++requestSeq.current;
    let cancelled = false;
    async function run() {
      try {
        const api = await fetchOrder(orderKey);
        if (cancelled || current !== requestSeq.current) return;
        setData({ key: orderKey, order: mapApiOrder(api) });
        setError(null);
        setNotFoundKey(null);
      } catch (cause) {
        if (cancelled || current !== requestSeq.current) return;
        if (cause instanceof ApiError && cause.status === 404) {
          setNotFoundKey(orderKey);
          setError(null);
          setData(null);
          return;
        }
        setError(messageForError(cause));
        setErrorKey(orderKey);
      }
    }
    void run();
    return () => {
      cancelled = true;
      requestSeq.current += 1;
    };
  }, [key]);

  const refresh = useCallback(async (): Promise<Order | undefined> => {
    if (!key) return undefined;
    const current = ++requestSeq.current;
    setRefreshing(true);
    try {
      const api = await fetchOrder(key);
      if (current !== requestSeq.current) return undefined;
      const order = mapApiOrder(api);
      setData({ key, order });
      setError(null);
      setNotFoundKey(null);
      return order;
    } catch (cause) {
      if (current !== requestSeq.current) return undefined;
      if (cause instanceof ApiError && cause.status === 404) {
        setNotFoundKey(key);
        setData(null);
      } else {
        setError(messageForError(cause));
        setErrorKey(key);
      }
      return undefined;
    } finally {
      if (current === requestSeq.current) setRefreshing(false);
    }
  }, [key]);

  return {
    status,
    order: data && data.key === key ? data.order : null,
    error,
    refreshing,
    refresh,
  };
}
