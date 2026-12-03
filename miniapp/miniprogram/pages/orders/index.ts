interface OrderFilter {
  key: string;
  label: string;
}

Page({
  data: {
    activeFilter: "all",
    filters: [
      { key: "all", label: "全部" },
      { key: "processing", label: "进行中" },
      { key: "signing", label: "待签约" },
      { key: "done", label: "已完成" },
    ] satisfies OrderFilter[],
    summary: [
      { key: "processing", value: 0, label: "进行中" },
      { key: "signing", value: 0, label: "待签约" },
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
