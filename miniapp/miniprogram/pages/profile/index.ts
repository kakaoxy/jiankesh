import { API_BASE_URL } from "../../config/env";

interface ProfileMenuItem {
  key: string;
  icon: string;
  label: string;
  description: string;
  badge?: string;
}

Page({
  data: {
    apiBaseUrl: API_BASE_URL,
    menuItems: [
      { key: "contract", icon: "审", label: "合同审批确认", description: "待我确认的合同", badge: "0" },
      { key: "commission", icon: "佣", label: "返佣 / 提成", description: "查看节点与明细" },
      { key: "notifications", icon: "信", label: "消息通知", description: "审批与进度提醒" },
      { key: "about", icon: "关", label: "关于系统", description: "版本与使用说明" },
    ] satisfies ProfileMenuItem[],
  },

  onMenuTap(event: WechatMiniprogram.TouchEvent) {
    const { label } = event.currentTarget.dataset as { label?: string };
    wx.showToast({ title: `${label ?? "该功能"}开发中`, icon: "none" });
  },
});
