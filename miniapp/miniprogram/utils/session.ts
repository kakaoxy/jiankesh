/**
 * 小程序会话与微信快捷登录。
 *
 * token 过期时用 wx.login 的一次性 code 换新会话；这里不依赖 request.ts，
 * 避免“请求层调用续期、续期又调用请求层”的循环。底层请求只认后端返回的
 * openid 绑定结果，客户端不保存、不上传 openid。
 */
import type { components } from "../../types/api";
import { API_BASE_URL } from "./env";
import {
  classifyWechatLoginFailure,
  type SessionFailure,
  type SessionFailureKind,
} from "./session-rules";
import { singleFlight } from "./single-flight";

export const TOKEN_KEY = "access_token";
export const USER_KEY = "auth_user";
export const WORKBENCH_KEY = "workbench";
export const AUTO_LOGIN_PAUSED_KEY = "wechat_auto_login_paused";
const LOGIN_NOTICE_KEY = "login_notice";

export type LoginResponse = components["schemas"]["LoginResponse"];
export type LoginUser = components["schemas"]["LoginUser"];

export type AutoLoginResult =
  | { ok: true; response: LoginResponse }
  | { ok: false; failure: SessionFailure };

let redirectingToLogin = false;
/** 会话代次：显式登录/退出/清会话时自增，用于丢弃在途的自动续期结果。 */
let authEpoch = 0;

export function getAuthEpoch(): number {
  return authEpoch;
}

export function invalidateAuthAttempts(): void {
  authEpoch += 1;
}

export function getToken(): string {
  return wx.getStorageSync<string>(TOKEN_KEY) || "";
}

export function getCachedUser(): LoginUser | null {
  const cached = wx.getStorageSync<LoginUser>(USER_KEY);
  return cached && cached.id ? cached : null;
}

export function storeLoginResponse(response: LoginResponse): void {
  if (response.access_token) {
    wx.setStorageSync(TOKEN_KEY, response.access_token);
  }
  wx.setStorageSync(USER_KEY, response.user);
  if (response.must_change_password) {
    wx.setStorageSync("must_change_password", true);
  } else {
    wx.removeStorageSync("must_change_password");
  }
  wx.removeStorageSync(LOGIN_NOTICE_KEY);
}

export function clearAuthStorage(): void {
  invalidateAuthAttempts();
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(USER_KEY);
  wx.removeStorageSync(WORKBENCH_KEY);
  // 这些是跨账号状态：会话失效后不能让下一个账号继承。
  wx.removeStorageSync("profile_ledger_tab");
  wx.removeStorageSync("must_change_password");
}

export function isAutoLoginPaused(): boolean {
  return Boolean(wx.getStorageSync(AUTO_LOGIN_PAUSED_KEY));
}

export function setAutoLoginPaused(paused: boolean): void {
  if (paused) {
    wx.setStorageSync(AUTO_LOGIN_PAUSED_KEY, true);
  } else {
    wx.removeStorageSync(AUTO_LOGIN_PAUSED_KEY);
  }
}

export function takeLoginNotice(): string {
  const notice = wx.getStorageSync<string>(LOGIN_NOTICE_KEY) || "";
  if (notice) {
    wx.removeStorageSync(LOGIN_NOTICE_KEY);
  }
  return notice;
}

export function redirectToLogin(notice?: string): void {
  if (notice) {
    wx.setStorageSync(LOGIN_NOTICE_KEY, notice);
  }
  if (redirectingToLogin) {
    return;
  }
  const pages = getCurrentPages();
  const current = pages[pages.length - 1];
  if (current && current.route === "pages/login/index") {
    return;
  }
  redirectingToLogin = true;
  wx.reLaunch({
    url: "/pages/login/index",
    complete() {
      redirectingToLogin = false;
    },
  });
}

export function handleSessionLost(failure: SessionFailure): void {
  clearAuthStorage();
  redirectToLogin(failure.message);
}

function failure(
  kind: SessionFailureKind,
  message: string,
  code: number,
  statusCode: number,
): AutoLoginResult {
  return { ok: false, failure: { kind, message, code, statusCode } };
}

export function getWechatLoginCode(): Promise<string> {
  return new Promise((resolve, reject) => {
    wx.login({
      success(result) {
        if (result.code) {
          resolve(result.code);
          return;
        }
        reject(new Error("微信未返回登录凭证"));
      },
      fail() {
        reject(new Error("微信登录不可用"));
      },
    });
  });
}

function postWechatLogin(code: string): Promise<{ statusCode: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    if (!API_BASE_URL) {
      reject(new Error("未配置后端 API 地址"));
      return;
    }
    wx.request({
      url: `${API_BASE_URL}/auth/wechat/login`,
      method: "POST",
      data: { code },
      timeout: 10000,
      header: {
        "content-type": "application/json",
        "X-Client": "miniapp",
      },
      success(result) {
        resolve({ statusCode: result.statusCode, data: result.data });
      },
      fail() {
        reject(new Error("网络开小差了，再试一次"));
      },
    });
  });
}

async function performAutoLogin(): Promise<AutoLoginResult> {
  const epoch = authEpoch;
  let code: string;
  try {
    code = await getWechatLoginCode();
  } catch (error) {
    return failure(
      "transient",
      error instanceof Error ? error.message : "微信登录不可用",
      -1,
      0,
    );
  }
  try {
    const { statusCode, data } = await postWechatLogin(code);
    if (statusCode >= 200 && statusCode < 300) {
      const body = data as Partial<LoginResponse>;
      if (body.access_token && body.user) {
        if (epoch !== authEpoch || isAutoLoginPaused()) {
          // 续期期间发生了退出/重新登录：丢弃晚到的会话，不能把 token 写回覆盖新状态。
          return failure("transient", "登录状态已更新，请重试", -1, 0);
        }
        storeLoginResponse(body as LoginResponse);
        return { ok: true, response: body as LoginResponse };
      }
      return failure("transient", "微信登录返回异常，请重试", -1, statusCode);
    }
    return { ok: false, failure: classifyWechatLoginFailure(statusCode, data) };
  } catch (error) {
    return failure(
      "transient",
      error instanceof Error ? error.message : "网络开小差了，再试一次",
      -1,
      0,
    );
  }
}

const runAutoLogin = singleFlight(performAutoLogin);

/** 静默登录/续期共用同一个在途 Promise，并发 401 只换一次 code。 */
export function autoLogin(): Promise<AutoLoginResult> {
  if (isAutoLoginPaused()) {
    return Promise.resolve(failure("paused", "请使用账号密码登录", 401, 401));
  }
  return runAutoLogin();
}
