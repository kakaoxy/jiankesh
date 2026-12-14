import { API_BASE_URLS } from "../config/env";
import type { MiniProgramEnvVersion } from "../config/env";

/**
 * 当前环境版本（MP-02 环境配置统一生成，见 docs/To-do/034）：
 * develop=开发者工具/真机调试/预览，trial=体验版，release=正式版。
 * 旧基础库读取失败时按 develop 兜底，请求层仍会拦真机回环地址。
 */
function currentEnvVersion(): MiniProgramEnvVersion {
  try {
    const version = wx.getAccountInfoSync().miniProgram.envVersion;
    return version === "trial" || version === "release" ? version : "develop";
  } catch {
    return "develop";
  }
}

export const ENV_VERSION = currentEnvVersion();
export const API_BASE_URL = API_BASE_URLS[ENV_VERSION];
