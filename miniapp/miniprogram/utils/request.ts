import { API_BASE_URL } from "./env";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  data?: WechatMiniprogram.IAnyObject | string | ArrayBuffer;
  header?: Record<string, string>;
  /** 登录等公开接口传 true，不注入 token、401 不跳登录页。 */
  skipAuth?: boolean;
  /** 弱网重试幂等键：页面进入时生成，重试复用，成功后作废（032 §4.9）。 */
  idempotencyKey?: string;
}

interface ErrorBody {
  code?: number;
  message?: string;
  fieldErrors?: Record<string, string>;
}

export const TOKEN_KEY = "access_token";
export const USER_KEY = "auth_user";
export const WORKBENCH_KEY = "workbench";

let redirectingToLogin = false;

function authHeader(): Record<string, string> {
  const token = wx.getStorageSync<string>(TOKEN_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function assertReachableBaseUrl(): void {
  if (!API_BASE_URL) {
    throw new ApiError("未配置后端 API 地址", -1, 0);
  }
  if (API_BASE_URL.includes("127.0.0.1") && wx.getDeviceInfo().platform !== "devtools") {
    throw new ApiError(
      "真机无法访问 127.0.0.1：请用 MINIAPP_API_BASE_URL 生成局域网或生产地址（pnpm gen:config）",
      -1,
      0,
    );
  }
}

export class ApiError extends Error {
  readonly code: number;
  readonly statusCode: number;
  readonly fieldErrors: Record<string, string>;

  constructor(
    message: string,
    code: number,
    statusCode: number,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (isApiError(error)) {
    return error.message;
  }
  return "网络开小差了，再试一次";
}

/** 401 统一回登录页；多个并发请求只跳一次。 */
function handleUnauthorized(): void {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(USER_KEY);
  // 会话过期/401 同样属于退出：跨账号残留的工作台偏好、账本分段与改密标记一并清理。
  wx.removeStorageSync(WORKBENCH_KEY);
  wx.removeStorageSync("profile_ledger_tab");
  wx.removeStorageSync("must_change_password");
  if (redirectingToLogin) {
    return;
  }
  const pages = getCurrentPages();
  const current = pages[pages.length - 1];
  const route = current ? current.route : "";
  if (route === "pages/login/index") {
    return;
  }
  redirectingToLogin = true;
  wx.reLaunch({
    url: "/pages/login/index",
    complete() {
      redirectingToLogin = false;
    },
  });
}

function parseErrorBody(data: unknown): ErrorBody | undefined {
  if (typeof data === "string") {
    try {
      return JSON.parse(data) as ErrorBody;
    } catch {
      return undefined;
    }
  }
  if (data && typeof data === "object") {
    return data as ErrorBody;
  }
  return undefined;
}

export function request<TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> {
  try {
    assertReachableBaseUrl();
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "X-Client": "miniapp",
      ...(options.skipAuth ? {} : authHeader()),
      ...options.header,
    };
    if (options.idempotencyKey) {
      headers["Idempotency-Key"] = options.idempotencyKey;
    }
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method: (options.method ?? "GET") as WechatMiniprogram.RequestOption["method"],
      data: options.data,
      header: headers,
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data as TResponse);
          return;
        }

        const body = parseErrorBody(response.data);
        if (response.statusCode === 401 && !options.skipAuth) {
          handleUnauthorized();
        }
        reject(
          new ApiError(
            body?.message ?? `请求失败（${response.statusCode}）`,
            body?.code ?? response.statusCode * 100,
            response.statusCode,
            body?.fieldErrors ?? {},
          ),
        );
      },
      fail(error) {
        reject(new ApiError(error.errMsg || "网络开小差了，再试一次", -1, 0));
      },
    });
  });
}

interface UploadOptions {
  name?: string;
  formData?: Record<string, string>;
  header?: Record<string, string>;
}

/** 附件上传：multipart/form-data，鉴权头与 request 一致（032 §4.10）。 */
export function uploadFile<TResponse>(
  path: string,
  filePath: string,
  options: UploadOptions = {},
): Promise<TResponse> {
  try {
    assertReachableBaseUrl();
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${API_BASE_URL}${path}`,
      filePath,
      name: options.name ?? "file",
      formData: options.formData,
      header: {
        "X-Client": "miniapp",
        ...authHeader(),
        ...options.header,
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          const data = parseErrorBody(response.data);
          resolve((data ?? response.data) as TResponse);
          return;
        }
        const body = parseErrorBody(response.data);
        if (response.statusCode === 401) {
          handleUnauthorized();
        }
        reject(
          new ApiError(
            body?.message ?? `上传失败（${response.statusCode}）`,
            body?.code ?? response.statusCode * 100,
            response.statusCode,
            body?.fieldErrors ?? {},
          ),
        );
      },
      fail(error) {
        reject(new ApiError(error.errMsg || "网络开小差了，再试一次", -1, 0));
      },
    });
  });
}

/** 附件下载到临时文件：带 Bearer 头，禁止直连 OSS / 预签名（032 §4.10）。 */
export function downloadFile(path: string): Promise<string> {
  try {
    assertReachableBaseUrl();
  } catch (error) {
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url: `${API_BASE_URL}${path}`,
      header: {
        "X-Client": "miniapp",
        ...authHeader(),
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.tempFilePath);
          return;
        }
        if (response.statusCode === 401) {
          handleUnauthorized();
        }
        reject(new ApiError(`下载失败（${response.statusCode}）`, response.statusCode * 100, response.statusCode));
      },
      fail(error) {
        reject(new ApiError(error.errMsg || "下载失败，再试一次", -1, 0));
      },
    });
  });
}

/** 生成一次性幂等键（页面进入时生成，同表单重试复用）。 */
export function createIdempotencyKey(): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${random}`;
}
