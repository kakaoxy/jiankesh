/** 会话续期与微信登录失败的纯判定，供请求层和单测共用。 */

export type SessionFailureKind = "unbound" | "must_change_password" | "transient" | "paused";

export interface SessionFailure {
  kind: SessionFailureKind;
  message: string;
  code: number;
  statusCode: number;
}

interface ErrorBody {
  code?: number;
  message?: string;
}

function parseBody(data: unknown): ErrorBody {
  if (typeof data === "string") {
    try {
      return JSON.parse(data) as ErrorBody;
    } catch {
      return {};
    }
  }
  if (data && typeof data === "object") {
    return data as ErrorBody;
  }
  return {};
}

export function shouldRenewSession(statusCode: number, code: number | undefined): boolean {
  return statusCode === 401 && code === 40101;
}

/** 只有未绑定/需改密才回登录页，网络与微信侧异常保留现场重试。 */
export function classifyWechatLoginFailure(statusCode: number, data: unknown): SessionFailure {
  const body = parseBody(data);
  const code = body.code ?? statusCode * 100;
  const message = body.message ?? "微信快捷登录暂不可用，请使用账号密码登录";
  if (statusCode === 401 && code === 40103) {
    return { kind: "unbound", message, code, statusCode };
  }
  if (statusCode === 403 && code === 40303) {
    return { kind: "must_change_password", message, code, statusCode };
  }
  return { kind: "transient", message, code, statusCode };
}
