import {
  canAccessOpsWorkbench,
  canAccessSalesWorkbench,
  getCachedUser,
  getWorkbench,
  type Workbench,
} from "../utils/auth";

function routeToKey(route: string): string {
  if (route.indexOf("pages/policy/index") >= 0) {
    return "policy";
  }
  if (route.indexOf("pages/orders/index") >= 0) {
    return "orders";
  }
  if (route.indexOf("pages/profile/index") >= 0) {
    return "profile";
  }
  return "home";
}

Component({
  data: {
    workbench: "sales" as Workbench | "policy",
    selected: "home",
  },
  lifetimes: {
    attached() {
      this.refresh();
    },
  },
  pageLifetimes: {
    show() {
      this.refresh();
    },
  },
  methods: {
    refresh() {
      const pages = getCurrentPages();
      const current = pages.length > 0 ? pages[pages.length - 1].route : "";
      const user = getCachedUser();
      const workbench: Workbench | "policy" =
        canAccessSalesWorkbench(user)
          ? getWorkbench()
          : canAccessOpsWorkbench(user)
            ? "ops"
            : "policy";
      this.setData({
        workbench,
        selected: routeToKey(current),
      });
    },
  },
});
