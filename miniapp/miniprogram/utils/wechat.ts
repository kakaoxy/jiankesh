/**
 * 服务号微信提醒（042）：绑定状态、扫码绑定二维码、关注状态刷新。
 *
 * 绑定走「服务号带参二维码 + 关注/扫码事件」：后端生成二维码（scene=一次性票据），
 * 用户在小程序里长按识别二维码关注服务号，微信把 subscribe/SCAN 事件推给后端完成绑定；
 * 小程序轮询 /status 看到 bound+subscribed 即关闭二维码。
 *
 * 网页授权只能在微信内置浏览器里做（小程序 web-view 打不开 open.weixin.qq.com），
 * 所以不再在小程序里用 web-view 打开授权页。
 */
import type { components } from "../../types/api";
import { request } from "./request";

export type WechatBindingStatus = components["schemas"]["WechatBindingStatus"];
type WechatBindQrcode = components["schemas"]["WechatBindQrcodeResponse"];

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

export function fetchBindQrcode(): Promise<WechatBindQrcode> {
  return request<WechatBindQrcode>("/wechat/oa/qrcode", { method: "POST" });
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
    note: "扫一扫绑定过但还没关注服务号，重新扫码关注即可。",
    actionText: "重新扫码绑定",
    action: "bind",
  };
}
