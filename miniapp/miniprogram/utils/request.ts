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
}

export class ApiError extends Error {
  readonly code: number;
  readonly statusCode: number;

  constructor(message: string, code: number, statusCode: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function request<TResponse>(
  path: string,
  options: RequestOptions = {},
): Promise<TResponse> {
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}${path}`,
      method: options.method ?? "GET",
      data: options.data,
      header: {
        "content-type": "application/json",
        ...options.header,
      },
      success(response) {
        if (response.statusCode >= 200 && response.statusCode < 300) {
          resolve(response.data as TResponse);
          return;
        }

        const body = response.data as ErrorBody | undefined;
        reject(
          new ApiError(
            body?.message ?? `请求失败（${response.statusCode}）`,
            body?.code ?? response.statusCode * 100,
            response.statusCode,
          ),
        );
      },
      fail(error) {
        reject(new ApiError(error.errMsg || "网络请求失败", -1, 0));
      },
    });
  });
}
