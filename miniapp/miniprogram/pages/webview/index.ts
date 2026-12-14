/**
 * 通用内嵌页（042）：承载 H5 的微信服务号绑定页。
 *
 * 只接受同域（生产 jiankesh.net / 本地 127.0.0.1）地址，避免被拼出任意跳转；
 * web-view 需要在小程序后台配置「业务域名」（T#WX-OA-6）。
 */
const ALLOWED_PREFIXES = ["https://jiankesh.net/", "http://127.0.0.1:", "http://localhost:"];

/** 参数可能已被微信解码一次；非法百分号编码不能让页面直接抛错（否则白屏）。 */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}

Page({
  data: {
    url: "",
    invalid: false,
  },

  onLoad(options: Record<string, string | undefined>) {
    const raw = options.url ? safeDecode(options.url) : "";
    if (!raw || !ALLOWED_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
      this.setData({ invalid: true });
      return;
    }
    this.setData({ url: raw });
  },
});
