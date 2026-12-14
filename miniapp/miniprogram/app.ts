import { clearLoginSession, ensureSession, homePath, resolveDefaultWorkbench } from "./utils/auth";
import { API_BASE_URL, ENV_VERSION } from "./utils/env";
import { TOKEN_KEY } from "./utils/request";

App<IAppOption>({
  globalData: {
    apiBaseUrl: API_BASE_URL,
  },
  onLaunch() {
    console.info(`[config] env=${ENV_VERSION} API_BASE_URL=${API_BASE_URL}`);
    const token = wx.getStorageSync<string>(TOKEN_KEY);
    if (!token) {
      return;
    }
    // 启动校验登录态：token 有效则直达默认工作台，无效时 request 层统一回登录页（032 §4.9）。
    ensureSession()
      .then((user) => {
        const pages = getCurrentPages();
        const current = pages.length > 0 ? pages[pages.length - 1].route : "";
        if (current === "pages/login/index" || current === "") {
          wx.reLaunch({ url: homePath(resolveDefaultWorkbench(user)) });
        }
      })
      .catch(() => {
        clearLoginSession();
      });
  },
});
