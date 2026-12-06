"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

import {
  orderListStateToSearch,
  type OrderListState,
} from "@/lib/orders/list-query";

/**
 * 订单列表的 URL 状态控制器：
 * - URL 是查询状态唯一来源，外部导航时把关键词输入框同步回 URL；
 * - 关键词输入防抖 300ms 后写回 URL。
 */
export function useOrderListUrlState(state: OrderListState) {
  const router = useRouter();
  const pathname = usePathname();
  const [keywordDraft, setKeywordDraft] = useState(state.keyword);

  // 同步外部导航（前进/后退/点 tab）到本地输入草稿。
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 同步 URL 查询值到输入框
    setKeywordDraft(state.keyword);
  }, [state.keyword]);

  const update = useCallback(
    (patch: Partial<OrderListState>) => {
      const query = orderListStateToSearch({ ...state, ...patch });
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, state],
  );

  // 关键词输入防抖：URL 是唯一查询状态源，刷新/返回都能还原。
  useEffect(() => {
    if (keywordDraft === state.keyword) return;
    const timer = window.setTimeout(() => {
      update({ keyword: keywordDraft.trim(), page: 1 });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [keywordDraft, state.keyword, update]);

  return { keywordDraft, setKeywordDraft, update };
}
