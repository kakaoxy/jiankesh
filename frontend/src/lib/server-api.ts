import { cookies } from "next/headers";

const BACKEND_API_URL = process.env.BACKEND_API_URL ?? "http://127.0.0.1:8000";

export type ServerResult<T> = { ok: true; data: T } | { ok: false; status: number };

/**
 * 服务端取数统一入口：带上会话 Cookie，不缓存。
 * 失败不抛错，由调用方决定各区域独立降级（阶段 3 §3.9 部分接口失败）。
 */
export async function serverGet<T>(path: string): Promise<ServerResult<T>> {
  const store = await cookies();
  const token = store.get("jk_session")?.value;
  if (!token) return { ok: false, status: 401 };

  try {
    const response = await fetch(`${BACKEND_API_URL}/api/v1${path}`, {
      headers: { cookie: `jk_session=${token}` },
      cache: "no-store",
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}
