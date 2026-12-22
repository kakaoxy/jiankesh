import { API_BASE_URL } from "./env";
import {
  autoLogin,
  getAuthEpoch,
  getToken,
  handleSessionLost,
} from "./session";
import { shouldRenewSession, type SessionFailure } from "./session-rules";

export { TOKEN_KEY } from "./session";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  data?: WechatMiniprogram.IAnyObject | string | ArrayBuffer;
  header?: Record<string, string>;
  /** 登录等公开接口传 true，不注入 token、401 不跳登录页。 */
  skipAuth?: boolean;
  /** 退出登录等动作传 true：401 不自动续期，由调用方自行清理。 */
  skipAutoRenew?: boolean;
  /** 覆盖微信请求超时（默认取 app.json networkTimeout）。 */
  timeout?: number;
  /** 弱网重试幂等键：页面进入时生成，重试复用，成功后作废（032 §4.9）。 */
  idempotencyKey?: string;
}

interface ErrorBody {
  code?: number;
  message?: string;
  fieldErrors?: Record<string, string>;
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

function isSessionExpired(statusCode: number, body: ErrorBody | undefined): boolean {
  return shouldRenewSession(statusCode, body?.code);
}

/** 下载失败时尽量读取响应体，只有 40101 才续期；读不到时沿用旧行为。 */
function downloadErrorBody(tempFilePath: string): ErrorBody | undefined {
  if (!tempFilePath) {
    return undefined;
  }
  try {
    return parseErrorBody(wx.getFileSystemManager().readFileSync(tempFilePath, "utf8"));
  } catch {
    return undefined;
  }
}

function renewFailure(failure: SessionFailure): ApiError {
  if (failure.kind !== "transient") {
    handleSessionLost(failure);
  }
  return new ApiError(failure.message, failure.code, failure.statusCode);
}

function sessionLostError(body: ErrorBody | undefined): ApiError {
  const failure: SessionFailure = {
    kind: "unbound",
    message: body?.message ?? "未登录或登录已过期",
    code: body?.code ?? 40101,
    statusCode: 401,
  };
  handleSessionLost(failure);
  return new ApiError(failure.message, failure.code, failure.statusCode);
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
  return sendRequest<TResponse>(path, options, true);
}

function sendRequest<TResponse>(
  path: string,
  options: RequestOptions,
  allowRenew: boolean,
): Promise<TResponse> {
  return new Promise((resolve, reject) => {
    const tokenUsed = options.skipAuth ? "" : getToken();
    const epochUsed = getAuthEpoch();
    const headers: Record<string, string> = {
      "content-type": "application/json",
      "X-Client": "miniapp",
      ...(tokenUsed ? { Authorization: `Bearer ${tokenUsed}` } : {}),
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
      ...(options.timeout ? { timeout: options.timeout } : {}),
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data as TResponse);
          return;
        }

        const body = parseErrorBody(response.data);
        if (
          isSessionExpired(response.statusCode, body) &&
          !options.skipAuth &&
          !options.skipAutoRenew
        ) {
          if (getAuthEpoch() !== epochUsed) {
            // 显式登录/退出已改变会话：不续期、不清新会话，让本次旧请求失败即可。
            reject(new ApiError("登录状态已更新，请重试", 401, 401));
            return;
          }
          if (!allowRenew) {
            reject(sessionLostError(body));
            return;
          }
          const currentToken = getToken();
          if (currentToken && currentToken !== tokenUsed) {
            // 其他并发 401 已完成续期：直接复用当前 token，避免晚到 401 再次换 code。
            sendRequest<TResponse>(path, options, false).then(resolve, reject);
            return;
          }
          void autoLogin().then((result) => {
            if (!result.ok) {
              reject(renewFailure(result.failure));
              return;
            }
            sendRequest<TResponse>(path, options, false).then(resolve, reject);
          });
          return;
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
  skipAutoRenew?: boolean;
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
  return sendUpload<TResponse>(path, filePath, options, true);
}

function sendUpload<TResponse>(
  path: string,
  filePath: string,
  options: UploadOptions,
  allowRenew: boolean,
): Promise<TResponse> {
  return new Promise((resolve, reject) => {
    const tokenUsed = getToken();
    const epochUsed = getAuthEpoch();
    wx.uploadFile({
      url: `${API_BASE_URL}${path}`,
      filePath,
      name: options.name ?? "file",
      formData: options.formData,
      header: {
        "X-Client": "miniapp",
        ...(tokenUsed ? { Authorization: `Bearer ${tokenUsed}` } : {}),
        ...options.header,
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          const data = parseErrorBody(response.data);
          resolve((data ?? response.data) as TResponse);
          return;
        }
        const body = parseErrorBody(response.data);
        if (
          isSessionExpired(response.statusCode, body) &&
          !options.skipAutoRenew
        ) {
          if (getAuthEpoch() !== epochUsed) {
            reject(new ApiError("登录状态已更新，请重试", 401, 401));
            return;
          }
          if (!allowRenew) {
            reject(sessionLostError(body));
            return;
          }
          const currentToken = getToken();
          if (currentToken && currentToken !== tokenUsed) {
            sendUpload<TResponse>(path, filePath, options, false).then(resolve, reject);
            return;
          }
          void autoLogin().then((result) => {
            if (!result.ok) {
              reject(renewFailure(result.failure));
              return;
            }
            sendUpload<TResponse>(path, filePath, options, false).then(resolve, reject);
          });
          return;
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
  return sendDownload(path, true);
}

function sendDownload(path: string, allowRenew: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const tokenUsed = getToken();
    const epochUsed = getAuthEpoch();
    wx.downloadFile({
      url: `${API_BASE_URL}${path}`,
      header: {
        "X-Client": "miniapp",
        ...(tokenUsed ? { Authorization: `Bearer ${tokenUsed}` } : {}),
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.tempFilePath);
          return;
        }
        if (response.statusCode === 401) {
          const body = downloadErrorBody(response.tempFilePath);
          if (body?.code !== undefined && body.code !== 40101) {
            reject(
              new ApiError(
                body.message ?? `下载失败（${response.statusCode}）`,
                body.code,
                response.statusCode,
              ),
            );
            return;
          }
          if (getAuthEpoch() !== epochUsed) {
            reject(new ApiError("登录状态已更新，请重试", 401, 401));
            return;
          }
          if (!allowRenew) {
            reject(sessionLostError(undefined));
            return;
          }
          const currentToken = getToken();
          if (currentToken && currentToken !== tokenUsed) {
            sendDownload(path, false).then(resolve, reject);
            return;
          }
          void autoLogin().then((result) => {
            if (!result.ok) {
              reject(renewFailure(result.failure));
              return;
            }
            sendDownload(path, false).then(resolve, reject);
          });
          return;
        }
        reject(
          new ApiError(
            `下载失败（${response.statusCode}）`,
            response.statusCode * 100,
            response.statusCode,
          ),
        );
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
