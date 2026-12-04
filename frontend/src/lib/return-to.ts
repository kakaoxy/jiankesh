/**
 * 登录回跳地址必须限制为站内路径，避免开放重定向。
 * 服务端与客户端各校验一次。
 */
const FIXED_BASE = new URL("http://internal.invalid");
const MAX_DECODE_ROUNDS = 3;
// 所有 C0 控制字符（含 TAB，浏览器 URL 解析会静默剥离它）都不允许出现在回跳地址里。
const C0_CONTROL_CHARACTERS = /[\u0000-\u001F\u007F]/;

export function normalizeReturnTo(raw?: string | null): string {
  if (!raw) return "/";

  let value = raw;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round += 1) {
    try {
      const decoded = decodeURIComponent(value);
      if (decoded === value) break;
      value = decoded;
    } catch {
      return "/";
    }
  }

  if (C0_CONTROL_CHARACTERS.test(value)) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }

  try {
    const url = new URL(value, FIXED_BASE);
    // 固定 base 只用于解析；origin 变化说明 value 不是纯站内路径。
    if (url.origin !== FIXED_BASE.origin) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
