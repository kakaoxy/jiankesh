interface OrderFilter {
  key: string;
  label: string;
}

Page({
  data: {
    activeFilter: "all",
    filters: [
      { key: "all", label: "全部" },
      { key: "dispatch", label: "待派单" },
      { key: "sign", label: "待签约" },
      { key: "approval", label: "审批中" },
      { key: "disbursed", label: "已放款" },
      { key: "done", label: "已完成" },
    ] satisfies OrderFilter[],
    summary: [
      { key: "dispatch", value: 0, label: "待派单" },
      { key: "sign", value: 0, label: "待签约" },
      { key: "approval", value: 0, label: "审批中" },
      { key: "disbursed", value: 0, label: "已放款" },
      { key: "done", value: 0, label: "已完成" },
    ],
  },

  onFilterTap(event: WechatMiniprogram.TouchEvent) {
    const { key } = event.currentTarget.dataset as { key?: string };
    if (key) {
      this.setData({ activeFilter: key });
    }
  },

  onCreate() {
    wx.showToast({ title: "报单功能开发中", icon: "none" });
  },
});
