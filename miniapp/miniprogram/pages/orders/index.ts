import type { components } from "../../../types/api";
import {
  canAccessOpsWorkbench,
  canAccessSalesWorkbench,
  ensureSession,
  getWorkbench,
  type Workbench,
} from "../../utils/auth";
import { opsPhaseFilters, salesPhaseFilters, type Order, type PhaseFilter } from "../../utils/order";
import { errorMessage, request } from "../../utils/request";

type OrderListResponse = components["schemas"]["OrderListResponse"];

/** 筛选/分页请求序号：仅最后一次请求可写入页面，防止旧响应覆盖新筛选。 */
let loadSeq = 0;

interface PageQuery {
  from?: string;
  needs_confirm?: string;
  todo?: string;
  phase?: string;
  materials?: string;
  keyword?: string;
}

Page({
  data: {
    mode: "sales" as Workbench,
    loading: true,
    loadingMore: false,
    error: "",
    filters: [] as PhaseFilter[],
    activeFilter: "all",
    keywordInput: "",
    keyword: "",
    todoOnly: false,
    needsConfirm: false,
    materialsOnly: false,
    orders: [] as Order[],
    total: 0,
    page: 1,
    pageSize: 20,
    finished: false,
    searchFocused: false,
  },

  onLoad(query: PageQuery) {
    const workbench: Workbench =
      query.from === "sales" ? "sales" : query.from === "ops" ? "ops" : getWorkbench();
    const filters = workbench === "ops" ? opsPhaseFilters() : salesPhaseFilters();
    const keyword = (query.keyword || "").trim().slice(0, 64);
    let activeFilter = "all";
    if (query.phase) {
      const matched = filters.find((item) => item.phase === query.phase || item.key === query.phase);
      if (matched) {
        activeFilter = matched.key;
      }
    }
    this.setData(
      {
        mode: workbench,
        filters,
        activeFilter,
        todoOnly: query.todo === "1",
        needsConfirm: query.needs_confirm === "1",
        materialsOnly: query.materials === "1",
        keywordInput: keyword,
        keyword,
      },
      () => this.loadFirstPage(),
    );
  },

  onShow() {
    const tabBar = this.getTabBar && this.getTabBar();
    if (tabBar && typeof (tabBar as unknown as { refresh?: () => void }).refresh === "function") {
      (tabBar as unknown as { refresh: () => void }).refresh();
    }
  },

  onPullDownRefresh() {
    this.loadFirstPage().finally(() => wx.stopPullDownRefresh());
  },

  onReachBottom() {
    if (!this.data.finished && !this.data.loading && !this.data.loadingMore) {
      this.loadPage(this.data.page + 1);
    }
  },

  async loadFirstPage() {
    this.setData({ loading: true, error: "", page: 1, finished: false });
    await this.loadPage(1, true);
  },

  async loadPage(page: number, replace = false) {
    const seq = ++loadSeq;
    this.setData({ loadingMore: !replace });
    try {
      const user = await ensureSession();
      if (seq !== loadSeq) {
        return;
      }
      if (this.data.mode === "ops" && !canAccessOpsWorkbench(user)) {
        // 无跟单身份（如仅持 case.view 的纯销售）不请求 scope=ops，直接退回可用的工作台。
        this.setData({ loadingMore: false, loading: false });
        wx.reLaunch({
          url: canAccessSalesWorkbench(user) ? "/pages/index/index" : "/pages/policy/index",
        });
        return;
      }
      if (this.data.mode === "sales" && !canAccessSalesWorkbench(user)) {
        // 对称守卫：无报单查看权限的跟单/仅 case.view 角色不走 scope=sales，避免 403 死页。
        this.setData({ loadingMore: false, loading: false });
        wx.reLaunch({
          url: canAccessOpsWorkbench(user) ? "/pages/ops/index/index" : "/pages/policy/index",
        });
        return;
      }
      const query = this.buildQuery(page);
      const response = await request<OrderListResponse>(`/orders?${query}`);
      if (seq !== loadSeq) {
        return;
      }
      const items = response.items;
      const merged = replace ? items : this.data.orders.concat(items);
      this.setData({
        orders: merged,
        total: response.total,
        page: response.page,
        finished: items.length < response.page_size,
        loadingMore: false,
        loading: false,
      });
    } catch (error) {
      if (seq !== loadSeq) {
        return;
      }
      this.setData({ error: errorMessage(error), loadingMore: false, loading: false });
    }
  },

  buildQuery(page: number): string {
    const parts = [`page=${page}`, `page_size=${this.data.pageSize}`];
    if (this.data.mode === "sales") {
      parts.push("scope=sales");
    } else {
      parts.push("scope=ops");
    }
    const filter = this.data.filters.find((item) => item.key === this.data.activeFilter);
    if (filter && filter.phase) {
      parts.push(`phase=${filter.phase}`);
    }
    if (this.data.needsConfirm) {
      parts.push("needs_confirm=1");
    }
    if (this.data.todoOnly) {
      parts.push("todo=1");
    }
    if (this.data.materialsOnly) {
      parts.push("materials_missing=1");
    }
    if (this.data.keyword) {
      parts.push(`keyword=${encodeURIComponent(this.data.keyword)}`);
    }
    return parts.join("&");
  },

  onFilterTap(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: string };
    if (!key || key === this.data.activeFilter) {
      return;
    }
    // 用户主动切换阶段 chip 后退出「过户材料」快捷筛选语义，避免客户端过滤与新阶段冲突。
    this.setData({ activeFilter: key, materialsOnly: false }, () => this.loadFirstPage());
  },

  onClearQuickFilter() {
    if (!this.data.todoOnly && !this.data.needsConfirm && !this.data.materialsOnly) {
      return;
    }
    this.setData({ todoOnly: false, needsConfirm: false, materialsOnly: false }, () =>
      this.loadFirstPage(),
    );
  },

  onKeywordInput(event: WechatMiniprogram.Input) {
    this.setData({ keywordInput: event.detail.value });
  },

  onSearch() {
    this.setData({ keyword: this.data.keywordInput.trim() }, () => this.loadFirstPage());
  },

  onClearSearch() {
    this.setData({ keywordInput: "", keyword: "" }, () => this.loadFirstPage());
  },

  onOrderTap(event: WechatMiniprogram.CustomEvent<{ id: number }>) {
    const id = event.detail.id;
    if (!id) {
      return;
    }
    wx.navigateTo({ url: `/pages/order/detail/index?id=${id}&mode=${this.data.mode}` });
  },

  onRetry() {
    this.loadFirstPage();
  },

  onBack() {
    const pages = getCurrentPages();
    if (pages.length > 1) {
      wx.navigateBack();
      return;
    }
    wx.reLaunch({ url: this.data.mode === "ops" ? "/pages/ops/index/index" : "/pages/index/index" });
  },
});
