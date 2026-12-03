import type { components } from "../../../types/api";
import { request } from "../../utils/request";

type HealthResponse = components["schemas"]["HealthResponse"];

interface QuickAction {
  key: string;
  icon: string;
  label: string;
  description: string;
}

type BackendStatus = "检测中" | "已连接" | "未连接";

const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];

const now = new Date();

Page({
  data: {
    todayLabel: `${now.getMonth() + 1}月${now.getDate()}日 · 周${WEEKDAYS[now.getDay()]}`,
    backendStatus: "检测中" as BackendStatus,
    quickActions: [
      { key: "report", icon: "＋", label: "新增报单", description: "录入客户与房屋信息" },
      { key: "orders", icon: "单", label: "我的订单", description: "查看进度与节点" },
      { key: "contract", icon: "审", label: "合同确认", description: "处理待确认合同" },
      { key: "notifications", icon: "信", label: "消息通知", description: "审批与进度提醒" },
    ] satisfies QuickAction[],
  },

  onLoad() {
    this.checkBackend();
  },

  async checkBackend() {
    try {
      const health = await request<HealthResponse>("/health");
      this.setData({ backendStatus: health.status === "ok" ? "已连接" : "未连接" });
    } catch {
      this.setData({ backendStatus: "未连接" });
    }
  },

  onQuickAction(event: WechatMiniprogram.TouchEvent) {
    const { action } = event.currentTarget.dataset as { action?: string };

    if (action === "orders") {
      wx.switchTab({ url: "/pages/orders/index" });
      return;
    }

    if (action === "report") {
      wx.showToast({ title: "报单功能开发中", icon: "none" });
      return;
    }

    wx.showToast({ title: "功能开发中", icon: "none" });
  },

  onViewOrders() {
    wx.switchTab({ url: "/pages/orders/index" });
  },
});
