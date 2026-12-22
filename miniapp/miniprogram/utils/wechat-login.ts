/** 小程序微信快捷登录：绑定状态、绑定/解绑与唯一文案口径。 */
import type { components } from "../../types/api";
import { request } from "./request";
export { toWechatLoginView, type WechatLoginView } from "./wechat-login-view";

export type WechatLoginBindingStatus =
  components["schemas"]["MiniappWechatBindingStatus"];

export function fetchWechatLoginStatus(): Promise<WechatLoginBindingStatus> {
  return request<WechatLoginBindingStatus>("/auth/wechat/binding");
}

export function bindWechatLogin(code: string): Promise<WechatLoginBindingStatus> {
  return request<WechatLoginBindingStatus>("/auth/wechat/binding", {
    method: "POST",
    data: { code },
  });
}

export function unbindWechatLogin(): Promise<WechatLoginBindingStatus> {
  return request<WechatLoginBindingStatus>("/auth/wechat/binding", {
    method: "DELETE",
  });
}
