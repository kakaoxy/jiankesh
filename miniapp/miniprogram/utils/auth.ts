import type { components } from "../../types/api";
import { ApiError, request } from "./request";
import {
  autoLogin,
  clearAuthStorage,
  getAuthEpoch,
  getCachedUser as readCachedUser,
  getToken as readToken,
  invalidateAuthAttempts,
  isAutoLoginPaused,
  redirectToLogin,
  setAutoLoginPaused,
  storeLoginResponse,
  USER_KEY,
  WORKBENCH_KEY,
  type LoginResponse,
  type LoginUser,
} from "./session";

export type { LoginResponse, LoginUser } from "./session";
export type MeResponse = components["schemas"]["MeResponse"];
export type Workbench = "sales" | "ops";
export type HomeTarget = Workbench | "policy";
/** 「我的」页账本分段（038：两段同页切换，替代独立页跳转）。 */
export type ProfileLedgerTab = "mine" | "merchant";

const PROFILE_LEDGER_TAB_KEY = "profile_ledger_tab";

export function hasPermission(user: LoginUser | null, key: string): boolean {
  return Boolean(user && user.permissions.indexOf(key) >= 0);
}

export function isAdmin(user: LoginUser | null): boolean {
  return Boolean(user && user.roles.some((role) => role.code === "admin"));
}

/** 纯财务角色：仅财务角色（管理员同时具备时不算）。 */
export function isFinanceOnly(user: LoginUser | null): boolean {
  if (!user || user.roles.length === 0) {
    return false;
  }
  return user.roles.every((role) => role.code === "finance");
}

export function canAccessSalesWorkbench(user: LoginUser | null): boolean {
  // D17：纯财务角色只落只读政策页，不展示双工作台入口。
  return !isFinanceOnly(user) && hasPermission(user, "order.appointment.view");
}

/** 纯销售身份（roles 全为 sales）：即使被直接授予跟单权限也仍按 sales-only 口径。 */
export function isSalesOnly(user: LoginUser | null): boolean {
  if (!user || user.roles.length === 0) {
    return false;
  }
  return user.roles.every((role) => role.code === "sales");
}

/**
 * 跟单工作台入口（032 §4.6 / D5 / AC-18）：排除纯财务与 sales-only 后，须具备
 * 跟单身份=order.dispatch.view，或同时具备 order.case.view + order.case.update。
 * 销售默认自带 order.case.view，仅凭它（或被直接授予跟单权限的纯销售）不得进入
 * 跟单工作台；跟单数据范围由后端 scope=ops 收敛为「未分配 + 本人跟单」。
 */
export function canAccessOpsWorkbench(user: LoginUser | null): boolean {
  if (!user || isFinanceOnly(user) || isSalesOnly(user)) {
    return false;
  }
  return (
    hasPermission(user, "order.dispatch.view") ||
    (hasPermission(user, "order.case.view") && hasPermission(user, "order.case.update"))
  );
}

export function resolveDefaultWorkbench(user: LoginUser | null): HomeTarget {
  if (canAccessSalesWorkbench(user)) {
    return "sales";
  }
  if (canAccessOpsWorkbench(user)) {
    return "ops";
  }
  return "policy";
}

export function getToken(): string {
  return readToken();
}

export function getCachedUser(): LoginUser | null {
  return readCachedUser();
}

export function setLoginSession(response: LoginResponse): LoginUser {
  storeLoginResponse(response);
  wx.setStorageSync(WORKBENCH_KEY, resolveDefaultWorkbench(response.user));
  setAutoLoginPaused(false);
  return response.user;
}

export function updateCachedUser(user: LoginUser): void {
  wx.setStorageSync(USER_KEY, user);
}

export function clearLoginSession(): void {
  clearAuthStorage();
}

/** 当前工作台：无缓存或权限变化时回默认台（D15 冷启动回默认）。 */
export function getWorkbench(): Workbench {
  const user = getCachedUser();
  const saved = wx.getStorageSync<string>(WORKBENCH_KEY);
  if (saved === "sales" && canAccessSalesWorkbench(user)) {
    return "sales";
  }
  if (saved === "ops" && canAccessOpsWorkbench(user)) {
    return "ops";
  }
  const fallback = resolveDefaultWorkbench(user);
  return fallback === "ops" ? "ops" : "sales";
}

export function setWorkbench(workbench: Workbench): void {
  wx.setStorageSync(WORKBENCH_KEY, workbench);
}

/** switchTab 不能带参：切到「我的」页前写目标分段，进页后取用并清除。 */
export function setProfileLedgerTab(tab: ProfileLedgerTab): void {
  wx.setStorageSync(PROFILE_LEDGER_TAB_KEY, tab);
}

export function takeProfileLedgerTab(): ProfileLedgerTab | null {
  const tab = wx.getStorageSync<string>(PROFILE_LEDGER_TAB_KEY);
  if (!tab) {
    return null;
  }
  // 一律消费掉：非法值也清理，避免残键在之后任意一次进入「我的」时被误用。
  wx.removeStorageSync(PROFILE_LEDGER_TAB_KEY);
  return tab === "mine" || tab === "merchant" ? tab : null;
}

export function homePath(target: HomeTarget): string {
  if (target === "sales") {
    return "/pages/index/index";
  }
  if (target === "ops") {
    return "/pages/ops/index/index";
  }
  return "/pages/policy/index";
}

export function goHome(target?: HomeTarget): void {
  const user = getCachedUser();
  wx.reLaunch({ url: homePath(target ?? resolveDefaultWorkbench(user)) });
}

/** 启动/进页校验：读 token 调 /auth/me，无效 401 时 request 层已统一跳登录。 */
export async function fetchMe(): Promise<LoginUser> {
  const response = await request<MeResponse>("/auth/me");
  updateCachedUser(response.user);
  if (response.must_change_password) {
    wx.setStorageSync("must_change_password", true);
  } else {
    wx.removeStorageSync("must_change_password");
  }
  return response.user;
}

export async function ensureSession(): Promise<LoginUser> {
  if (!getToken()) {
    if (isAutoLoginPaused()) {
      redirectToLogin();
      throw new ApiError("请使用账号密码登录", 401, 401);
    }
    const epochBefore = getAuthEpoch();
    const result = await autoLogin();
    if (!result.ok) {
      const error = new ApiError(
        result.failure.message,
        result.failure.code,
        result.failure.statusCode,
      );
      if (result.failure.kind === "transient") {
        throw error;
      }
      clearLoginSession();
      redirectToLogin(result.failure.message);
      throw error;
    }
    if (getAuthEpoch() !== epochBefore || isAutoLoginPaused()) {
      throw new ApiError("登录状态已更新，请重试", 401, 401);
    }
    setLoginSession(result.response);
  }
  return fetchMe();
}

export async function login(account: string, password: string): Promise<LoginResponse> {
  // 显式密码登录优先于任何在途自动续期，避免旧续期晚到覆盖刚登录的账号。
  invalidateAuthAttempts();
  const response = await request<LoginResponse>("/auth/login", {
    method: "POST",
    skipAuth: true,
    data: { account, password, remember: false },
  });
  if (!response.access_token) {
    throw new ApiError("登录响应缺少会话凭证，请重试", -1, 0);
  }
  setLoginSession(response);
  return response;
}

/** 退出登录：通知后端撤销会话并解除本微信绑定；网络失败也不能阻塞本地退出。 */
export async function logout(): Promise<void> {
  const token = getToken();
  // 先同步清本地并写暂停标记：弱网/超时也不能让用户停留在已退出状态。
  clearLoginSession();
  setAutoLoginPaused(true);
  if (!token) {
    return;
  }
  try {
    await request("/auth/logout", {
      method: "POST",
      data: { unbind_wechat: true },
      skipAuth: true,
      skipAutoRenew: true,
      header: { Authorization: `Bearer ${token}` },
      timeout: 5000,
    });
  } catch {
    // 本地已清会话并暂停自动登录；服务端解绑失败不阻塞退出。
  }
}
