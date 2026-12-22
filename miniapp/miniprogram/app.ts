import { ensureSession, getToken, homePath, resolveDefaultWorkbench } from "./utils/auth";
import { API_BASE_URL, ENV_VERSION } from "./utils/env";

App<IAppOption>({
  globalData: {
    apiBaseUrl: API_BASE_URL,
  },
  onLaunch() {
    console.info(`[config] env=${ENV_VERSION} API_BASE_URL=${API_BASE_URL}`);
    if (!getToken()) {
      // 无 token 时由登录页/页面自己的 ensureSession 尝试微信静默登录，避免重复取 code。
      return;
    }
    // 启动校验登录态：token 过期时由请求层续期。
    ensureSession()
      .then((user) => {
        const pages = getCurrentPages();
        const current = pages.length > 0 ? pages[pages.length - 1].route : "";
        if (wx.getStorageSync("must_change_password")) {
          // 初始改密未完成：留在登录页弹层；从其他入口启动则回登录页，不能直进工作台。
          if (current !== "pages/login/index") {
            wx.reLaunch({ url: "/pages/login/index" });
          }
          return;
        }
        if (current === "pages/login/index" || current === "") {
          wx.reLaunch({ url: homePath(resolveDefaultWorkbench(user)) });
        }
      })
      .catch(() => {
        // 终止态已由 ensureSession/请求层统一回登录页；暂时失败留给页面展示重试。
      });
  },
});
