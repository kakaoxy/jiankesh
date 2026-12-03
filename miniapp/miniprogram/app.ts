import { API_BASE_URL } from "./config/env";

App<IAppOption>({
  globalData: {
    apiBaseUrl: API_BASE_URL,
  },
  onLaunch() {
    console.info(`[config] API_BASE_URL=${API_BASE_URL}`);
  },
});
