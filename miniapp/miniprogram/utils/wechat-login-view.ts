/** 微信快捷登录卡片文案：页面不自行拼状态判断。 */
import type { components } from "../../types/api";

type WechatLoginBindingStatus =
  components["schemas"]["MiniappWechatBindingStatus"];

export interface WechatLoginView {
  tone: "ok" | "warn" | "off";
  stateText: string;
  note: string;
  actionText: string;
  action: "bind" | "unbind" | "";
}

export function toWechatLoginView(
  status: WechatLoginBindingStatus | null,
): WechatLoginView {
  if (!status) {
    return {
      tone: "off",
      stateText: "暂不可用",
      note: "微信快捷登录暂未开通，账号密码登录不受影响。",
      actionText: "",
      action: "",
    };
  }
  if (!status.available) {
    return {
      tone: "off",
      stateText: status.bound ? "已绑定" : "暂不可用",
      note: status.bound
        ? "微信快捷登录暂不可用；可先解除绑定，恢复后再重新绑定。"
        : "微信快捷登录暂未开通，账号密码登录不受影响。",
      actionText: status.bound ? "解除绑定" : "",
      action: status.bound ? "unbind" : "",
    };
  }
  if (status.bound) {
    return {
      tone: "ok",
      stateText: "已绑定",
      note: "登录过期后会自动使用当前微信登录。退出登录、修改密码或解除绑定后需重新登录。",
      actionText: "解除绑定",
      action: "unbind",
    };
  }
  return {
    tone: "off",
    stateText: "未绑定",
    note: "绑定当前微信后，登录过期会自动续上，不用再输密码。",
    actionText: "绑定当前微信",
    action: "bind",
  };
}
