export type ApiErrorPayload = {
  code: number;
  message: string;
  fieldErrors?: Record<string, string>;
};

export class ApiError extends Error {
  code: number;
  status: number;
  fieldErrors?: Record<string, string>;

  constructor(payload: ApiErrorPayload, status: number) {
    super(payload.message);
    this.name = "ApiError";
    this.code = payload.code;
    this.status = status;
    this.fieldErrors = payload.fieldErrors;
  }
}

type ApiFetchOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  redirectOn401?: boolean;
};

function normalizeFieldErrors(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const result: Record<string, string> = {};
  for (const [key, message] of Object.entries(value)) {
    if (key && typeof message === "string" && message) result[key] = message;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function toFieldErrors(detail: unknown): Record<string, string> | undefined {
  if (!Array.isArray(detail)) return undefined;
  const result: Record<string, string> = {};
  for (const item of detail) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as { loc?: unknown; msg?: unknown };
    const key = Array.isArray(record.loc) ? String(record.loc.at(-1) ?? "") : "";
    if (key && typeof record.msg === "string") result[key] = record.msg;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** 统一 401 处理：带上当前地址回登录页，登录后原路返回。 */
export function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  const returnTo = `${window.location.pathname}${window.location.search}`;
  // 统一请求层不在 React 组件内，401 时必须硬跳转清空客户端状态。
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?returnTo=${encodeURIComponent(returnTo)}&reason=expired`);
}

/** 把非 2xx 响应转成 ApiError（含 code/中文 message/fieldErrors），供表单与上传复用。 */
export async function apiErrorFromResponse(response: Response): Promise<ApiError> {
  let payload: ApiErrorPayload = { code: response.status, message: "请求失败，请稍后重试。" };
  try {
    const json = (await response.json()) as {
      code?: number;
      message?: string;
      detail?: unknown;
      fieldErrors?: unknown;
    };
    payload = {
      code: typeof json.code === "number" ? json.code : response.status,
      message:
        json.message ??
        (response.status === 401 ? "登录状态已失效，请重新登录。" : "请求失败，请稍后重试。"),
      fieldErrors: normalizeFieldErrors(json.fieldErrors) ?? toFieldErrors(json.detail),
    };
  } catch {
    // 保留默认安全文案，禁止展示后端异常原文。
  }
  return new ApiError(payload, response.status);
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { body, redirectOn401 = true, headers, ...rest } = options;
  const response = await fetch(`/api/v1${path}`, {
    ...rest,
    credentials: "same-origin",
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401 && redirectOn401) {
      redirectToLogin();
    }
    throw error;
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
