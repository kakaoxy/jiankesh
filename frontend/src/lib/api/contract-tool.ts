import { apiErrorFromResponse, apiFetch, redirectToLogin } from "@/lib/api-client";
import type { components } from "@/types/api";

/** 合同工具文件目录响应：只使用 OpenAPI 生成类型（FE-03）。 */
export type ContractToolFileCatalogResponse = components["schemas"]["ContractToolFileCatalogResponse"];
export type ContractToolFileGroup = components["schemas"]["ContractToolFileGroupResponse"];
export type ContractToolFileItem = components["schemas"]["ContractToolFileResponse"];

export function fetchContractToolFiles(): Promise<ContractToolFileCatalogResponse> {
  return apiFetch<ContractToolFileCatalogResponse>("/contract-tool/files");
}

function downloadHref(downloadUrl: string): string {
  // 后端返回的 download_url 已带 /api/v1 前缀（060 §3.2）；仍兼容只给路径的实现。
  return downloadUrl.startsWith("/api/v1") ? downloadUrl : `/api/v1${downloadUrl}`;
}

/**
 * 通过受控下载接口取 Blob，并用目录 download_name 触发保存。
 * 401 走统一 redirectToLogin；其他失败抛 ApiError（message 供「下载失败：{message}」使用）。
 */
export async function downloadContractToolFile(downloadUrl: string, downloadName: string): Promise<void> {
  const response = await fetch(downloadHref(downloadUrl), { credentials: "same-origin" });
  if (!response.ok) {
    const error = await apiErrorFromResponse(response);
    if (response.status === 401) redirectToLogin();
    throw error;
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = downloadName;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
