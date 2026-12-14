/**
 * 服务号微信提醒（042）：绑定状态、一次性绑定链接、关注状态刷新。
 *
 * 绑定本身在 H5 完成（微信网页授权需要在微信内置浏览器里整页跳转），
 * 小程序只负责拿票据并打开 web-view，见 pages/webview/index。
 */
import type { components } from "../../types/api";
import { request } from "./request";

export type WechatBindingStatus = components["schemas"]["WechatBindingStatus"];
type WechatBindTicket = components["schemas"]["WechatBindTicketResponse"];
type WechatSubscribeRefresh = components["schemas"]["WechatSubscribeRefreshResponse"];

export interface WechatReminderView {
  /** 顶部状态词：已开启 / 待关注 / 未开启 / 暂未开放 */
  stateText: string;
  /** 状态色：ok / warn / off */
  tone: "ok" | "warn" | "off";
  note: string;
  actionText: string;
  action: "bind" | "refresh" | "";
}

export function fetchWechatStatus(): Promise<WechatBindingStatus> {
  return request<WechatBindingStatus>("/wechat/oa/status");
}

export function createBindTicket(): Promise<WechatBindTicket> {
  return request<WechatBindTicket>("/wechat/oa/bind-ticket", { method: "POST" });
}

export function refreshWechatSubscribe(): Promise<WechatSubscribeRefresh> {
  return request<WechatSubscribeRefresh>("/wechat/oa/refresh-status", { method: "POST" });
}

/** 状态 → 文案与唯一动作；页面不自行拼状态判断，避免两处口径不一致。 */
export function toReminderView(status: WechatBindingStatus | null): WechatReminderView {
  if (!status || !status.enabled || !status.template_ready) {
    return {
      stateText: "暂未开放",
      tone: "off",
      note: "服务号通知还在配置中，开通后会在这里提示绑定。",
      actionText: "",
      action: "",
    };
  }
  if (!status.bound) {
    return {
      stateText: "未开启",
      tone: "off",
      note: "绑定后，有新报单会通过微信马上提醒你。",
      actionText: "开启报单提醒",
      action: "bind",
    };
  }
  if (status.subscribe_status === "subscribed") {
    return {
      stateText: "已开启",
      tone: "ok",
      note: "新报单会推送到微信「服务通知」，可直接点开处理。",
      actionText: "",
      action: "",
    };
  }
  return {
    stateText: "待关注",
    tone: "warn",
    note: "微信只能把提醒发给关注了服务号的用户，请先关注再刷新。",
    actionText: "我已关注，刷新",
    action: "refresh",
  };
}

/** 绑定/重新绑定：拿一次性票据并在 web-view 里完成网页授权。 */
export async function openBindPage(): Promise<void> {
  const { url } = await createBindTicket();
  wx.navigateTo({
    url: `/pages/webview/index?url=${encodeURIComponent(url)}`,
  });
}
