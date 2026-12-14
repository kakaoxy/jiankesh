interface TabItem {
  key: "home" | "policy" | "orders" | "profile";
  text: string;
  icon: string;
  activeIcon: string;
  url: string;
  tab: boolean;
}

const SALES_ITEMS: TabItem[] = [
  { key: "home", text: "首页", icon: "/assets/tab/home.png", activeIcon: "/assets/tab/home-active.png", url: "/pages/index/index", tab: true },
  { key: "policy", text: "政策", icon: "/assets/tab/policy.png", activeIcon: "/assets/tab/policy-active.png", url: "/pages/policy/index", tab: true },
  { key: "profile", text: "我的", icon: "/assets/tab/profile.png", activeIcon: "/assets/tab/profile-active.png", url: "/pages/profile/index", tab: true },
];

const POLICY_ITEMS: TabItem[] = [
  { key: "policy", text: "政策", icon: "/assets/tab/policy.png", activeIcon: "/assets/tab/policy-active.png", url: "/pages/policy/index", tab: true },
];

const OPS_ITEMS: TabItem[] = [
  { key: "home", text: "首页", icon: "/assets/tab/home.png", activeIcon: "/assets/tab/home-active.png", url: "/pages/ops/index/index", tab: true },
  { key: "orders", text: "订单", icon: "/assets/tab/orders.png", activeIcon: "/assets/tab/orders-active.png", url: "/pages/orders/index", tab: false },
  { key: "profile", text: "我的", icon: "/assets/tab/profile.png", activeIcon: "/assets/tab/profile-active.png", url: "/pages/profile/index", tab: true },
];

Component({
  properties: {
    workbench: {
      type: String,
      value: "sales",
    },
    selected: {
      type: String,
      value: "home",
    },
    allowReselect: {
      type: Boolean,
      value: false,
    },
  },
  data: {
    items: SALES_ITEMS,
  },
  observers: {
    workbench(value: string) {
      this.setData({ items: value === "ops" ? OPS_ITEMS : value === "policy" ? POLICY_ITEMS : SALES_ITEMS });
    },
  },
  lifetimes: {
    attached() {
      this.setData({
        items: this.data.workbench === "ops" ? OPS_ITEMS : this.data.workbench === "policy" ? POLICY_ITEMS : SALES_ITEMS,
      });
    },
  },
  methods: {
    onTap(event: WechatMiniprogram.TouchEvent) {
      const { key } = event.currentTarget.dataset as { key?: string };
      const item = this.data.items.find((entry) => entry.key === key);
      if (!item || (item.key === this.data.selected && !this.data.allowReselect)) {
        return;
      }
      if (item.tab) {
        wx.switchTab({ url: item.url });
        return;
      }
      wx.navigateTo({ url: item.url });
    },
  },
});
