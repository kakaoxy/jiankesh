import { API_BASE_URL } from "../config/env";

type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  data?: WechatMiniprogram.IAnyObject | string | ArrayBuffer;
  header?: Record<string, string>;
}

interface ErrorBody {
  code?: number;
  message?: string;
  fieldErrors?: Record<string, string>;
}

const TOKEN_KEY = "access_token";

function authHeader(): Record<string, string> {
  const token = wx.getStorageSync<string>(TOKEN_KEY);
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function assertReachableBaseUrl(): void {
  if (!API_BASE_URL) {
    throw new ApiError("未配置后端 API 地址", -1, 0);
  }
  if (API_BASE_URL.includes("127.0.0.1") && wx.getDeviceInfo().platform !== "devtools") {
    throw new ApiError("真机无法访问 127.0.0.1，请配置可访问的后端地址", -1, 0);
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
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method: options.method ?? "GET",
      data: options.data,
      header: {
        "content-type": "application/json",
        "X-Client": "miniapp",
        ...authHeader(),
        ...options.header,
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data as TResponse);
          return;
        }

        const body = response.data as ErrorBody | undefined;
        if (response.statusCode === 401) {
          wx.removeStorageSync(TOKEN_KEY);
          wx.showModal({
            title: "登录已过期",
            content: "请重新登录后再试",
            showCancel: false,
          });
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
        reject(new ApiError(error.errMsg || "网络请求失败", -1, 0));
      },
    });
  });
}
