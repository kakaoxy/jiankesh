/**
 * 登录回跳地址必须限制为站内路径，避免开放重定向。
 * 服务端与客户端各校验一次。
 */
export function normalizeReturnTo(raw?: string | null): string {
  if (!raw) return "/";
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return "/";
  }
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n]/.test(value)) {
    return "/";
  }
  return value;
}
