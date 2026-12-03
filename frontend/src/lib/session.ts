import { cookies } from "next/headers";

import type { components } from "@/types/api";

export type SessionUser = components["schemas"]["LoginUser"];
export type SessionInfo = components["schemas"]["MeResponse"];

const BACKEND_API_URL = process.env.BACKEND_API_URL ?? "http://127.0.0.1:8000";

/**
 * 服务端读取并校验当前会话。失败一律视为未登录，由调用方决定跳转。
 * `(workspace)/layout.tsx` 是唯一需要它的业务入口。
 */
export async function getCurrentUser(): Promise<SessionInfo | null> {
  const store = await cookies();
  const token = store.get("jk_session")?.value;
  if (!token) return null;

  try {
    const response = await fetch(`${BACKEND_API_URL}/api/v1/auth/me`, {
      headers: { cookie: `jk_session=${token}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as SessionInfo;
  } catch {
    return null;
  }
}
