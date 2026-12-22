import { cache } from "react";
import { cookies } from "next/headers";

import type { components } from "@/types/api";

export type SessionUser = components["schemas"]["LoginUser"];
export type SessionInfo = components["schemas"]["MeResponse"];

/**
 * 合同工具授权角色（063）：管理员恒可用，其余员工须持内置「签约员」角色。
 * 与 `backend/app/core/business_permissions.py` 的 `CONTRACT_SIGNER_ROLE_CODE` 同值；
 * 角色代码不进入 OpenAPI，故此处手写常量而非生成类型。
 */
export const CONTRACT_SIGNER_ROLE_CODE = "contract_signer";

const BACKEND_API_URL = process.env.BACKEND_API_URL ?? "http://127.0.0.1:8000";

/**
 * 服务端读取并校验当前会话。仅 401 视为未登录；5xx/网络异常必须向上抛出，
 * 避免把后端故障误判为会话过期并强制用户重新登录。
 *
 * 使用 React `cache()` 做请求级去重：嵌套 layout 与 page 多次调用只会请求一次。
 */
export const getCurrentUser = cache(async (): Promise<SessionInfo | null> => {
  const store = await cookies();
  const token = store.get("jk_session")?.value;
  if (!token) return null;

  const response = await fetch(`${BACKEND_API_URL}/api/v1/auth/me`, {
    headers: { cookie: `jk_session=${token}` },
    cache: "no-store",
  });

  if (response.status === 401) return null;
  if (!response.ok) {
    console.error(`[session] getCurrentUser failed with HTTP ${response.status}`);
    throw new Error(`加载会话失败（HTTP ${response.status}）`);
  }
  return (await response.json()) as SessionInfo;
});
