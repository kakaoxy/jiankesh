import { NextResponse, type NextRequest } from "next/server";

// /wx 是服务号绑定 H5（042）：微信内置浏览器里没有 PC 会话 Cookie，鉴权靠一次性票据，
// 漏掉它会被下面的预检重定向到 /login，整条绑定链路（含回调回跳）直接不可用。
const PUBLIC_PREFIXES = ["/login", "/design-system", "/_next", "/brand", "/api", "/wx"];

/**
 * Cookie 存在性预检 + 注入当前路径，真正的会话校验在 (workspace)/layout.tsx。
 * Next.js 16 起 proxy 取代 middleware 文件约定（同一个文件只允许导出一个 proxy 函数）。
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-current-path", `${pathname}${search}`);

  const isPublic = PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
  if (!isPublic && !request.cookies.has("jk_session")) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("returnTo", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
