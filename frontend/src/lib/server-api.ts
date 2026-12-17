import { cookies } from "next/headers";

const BACKEND_API_URL = process.env.BACKEND_API_URL ?? "http://127.0.0.1:8000";

/** 服务端取数默认超时：超时按失败降级，避免慢接口挂住整页。 */
const DEFAULT_SERVER_GET_TIMEOUT_MS = 8000;

type ServerResult<T> = { ok: true; data: T } | { ok: false; status: number };

/**
 * 服务端取数统一入口：带上会话 Cookie，不缓存。
 * 失败不抛错，由调用方决定各区域独立降级（阶段 3 §3.9 部分接口失败）。
 */
export async function serverGet<T>(
  path: string,
  options?: { timeoutMs?: number },
): Promise<ServerResult<T>> {
  const store = await cookies();
  const token = store.get("jk_session")?.value;
  if (!token) return { ok: false, status: 401 };

  const timeoutMs = options?.timeoutMs ?? DEFAULT_SERVER_GET_TIMEOUT_MS;
  try {
    const response = await fetch(`${BACKEND_API_URL}/api/v1${path}`, {
      headers: { cookie: `jk_session=${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return { ok: false, status: response.status };
    return { ok: true, data: (await response.json()) as T };
  } catch {
    return { ok: false, status: 0 };
  }
}
