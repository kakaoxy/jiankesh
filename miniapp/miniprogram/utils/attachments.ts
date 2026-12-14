import type { components } from "../../types/api";
import { downloadFile, uploadFile } from "./request";

export type Attachment = components["schemas"]["AttachmentResponse"];
export type AttachmentCategory =
  | "id_card"
  | "property"
  | "property_survey"
  | "credit"
  | "social_security"
  | "other"
  | "contract"
  | "income_proof"
  | "mortgage_application"
  | "loan_contract"
  | "receipt"
  | "new_property"
  | "mortgage_certificate"
  | "release_property_survey";

export interface AttachmentSlot {
  category: AttachmentCategory;
  label: string;
}

export const DISPATCH_SLOTS: AttachmentSlot[] = [
  { category: "id_card", label: "身份证" },
  { category: "property", label: "产证" },
  { category: "property_survey", label: "产调" },
  { category: "credit", label: "征信" },
  { category: "social_security", label: "交金信息" },
  { category: "other", label: "其他" },
];

export const NEW_PROPERTY_SLOTS: AttachmentSlot[] = [
  { category: "new_property", label: "产证" },
  { category: "property_survey", label: "产调" },
  { category: "mortgage_certificate", label: "抵押证" },
];

/** 038：单文件上限放宽到 50MB，三端与后端同口径（docs/Base/字段清单-资料归档.md）。 */
export const MAX_ATTACHMENT_MB = 50;
export const MAX_ATTACHMENT_SIZE = MAX_ATTACHMENT_MB * 1024 * 1024;
/** 相册/文件一次最多选的份数，避免一次拉入过多大文件。 */
export const CHOOSE_ATTACHMENT_LIMIT = 9;
export const ALLOWED_ATTACHMENT_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];

export interface PickedFile {
  path: string;
  name: string;
  size: number;
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

/** 文件大小展示（列表行用）。 */
export function formatFileSize(size: number): string {
  if (size >= 1024 * 1024) {
    return `${(size / 1024 / 1024).toFixed(1)}MB`;
  }
  return `${Math.max(1, Math.round(size / 1024))}KB`;
}

/** 由文件名取类型标签（PDF / JPG / 其他后缀大写 / 文件）。 */
export function fileTypeLabel(name: string): string {
  const extension = extensionOf(name);
  if (!extension) {
    return "文件";
  }
  return extension.toUpperCase() === "JPEG" ? "JPG" : extension.toUpperCase();
}

/** 前端只做大小与扩展名预检，类型判定以后端三重校验为准（032 §4.10）。 */
export function validatePickedFile(file: PickedFile): string {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    return `文件超过 ${MAX_ATTACHMENT_MB}MB`;
  }
  if (ALLOWED_ATTACHMENT_EXTENSIONS.indexOf(extensionOf(file.name)) < 0) {
    return "只支持 JPG/JPEG/PNG/WebP/PDF";
  }
  return "";
}

/** 多选后逐份预检：合法项照常加入，非法项只返回原因（同类原因只留一条）。 */
export function validatePickedFiles(files: PickedFile[]): {
  valid: PickedFile[];
  invalid: string[];
} {
  const valid: PickedFile[] = [];
  const invalid: string[] = [];
  files.forEach((file) => {
    const error = validatePickedFile(file);
    if (error) {
      if (invalid.indexOf(error) < 0) {
        invalid.push(error);
      }
      return;
    }
    valid.push(file);
  });
  return { valid, invalid };
}

/** 拍照 / 相册 / 文件三入口（规格 §4.10）；相册与文件可多选。返回 [] 表示用户取消。 */
export function chooseAttachments(limit = CHOOSE_ATTACHMENT_LIMIT): Promise<PickedFile[]> {
  return new Promise((resolve) => {
    wx.showActionSheet({
      itemList: ["拍照", "从相册选择", "选择文件"],
      success(result) {
        if (result.tapIndex === 2) {
          wx.chooseMessageFile({
            count: limit,
            type: "file",
            extension: [...ALLOWED_ATTACHMENT_EXTENSIONS],
            success(response) {
              resolve(
                response.tempFiles.map((file) => ({
                  path: file.path,
                  name: file.name,
                  size: file.size,
                })),
              );
            },
            fail() {
              resolve([]);
            },
          });
          return;
        }
        const fromCamera = result.tapIndex === 0;
        wx.chooseMedia({
          count: fromCamera ? 1 : limit,
          mediaType: ["image"],
          sourceType: [fromCamera ? "camera" : "album"],
          success(response) {
            resolve(
              response.tempFiles.map((file) => ({
                path: file.tempFilePath,
                name: file.tempFilePath.split("/").pop() || "image.jpg",
                size: file.size,
              })),
            );
          },
          fail() {
            resolve([]);
          },
        });
      },
      fail() {
        resolve([]);
      },
    });
  });
}

/** 单文件入口（过户资料维护等单资料位仍用单份）。返回 null 表示用户取消。 */
export async function chooseAttachment(): Promise<PickedFile | null> {
  const files = await chooseAttachments(1);
  return files[0] || null;
}

export async function uploadAttachment(
  orderId: number,
  stage: string,
  category: AttachmentCategory,
  file: PickedFile,
): Promise<Attachment> {
  return uploadFile<Attachment>(`/orders/${orderId}/attachments`, file.path, {
    name: "file",
    formData: { stage, category },
  });
}

/** 本地暂存文件预览（尚未上传的草稿）。 */
export function previewLocalFile(path: string, name: string): void {
  if (name.toLowerCase().endsWith(".pdf")) {
    wx.openDocument({
      filePath: path,
      fileType: "pdf",
      showMenu: false,
      fail: () => wx.showToast({ title: "打开失败，再试一次", icon: "none" }),
    });
    return;
  }
  wx.previewImage({ urls: [path], current: path });
}

/**
 * 图片预览 / PDF 打开；下载走附件接口并带鉴权头（禁止直连存储）。
 * 038：唯一服务端预览入口——路径由 orderId+id 生成，不再直接拼后端 download_url，
 * 避免 `/api/v1` 前缀被请求层重复拼接导致 404；大文件下载期间给 loading。
 */
export async function previewAttachment(
  orderId: number,
  attachment: Attachment,
): Promise<void> {
  const path = `/orders/${orderId}/attachments/${attachment.id}?inline=1`;
  wx.showLoading({ title: "加载中…", mask: true });
  let tempFilePath = "";
  try {
    tempFilePath = await downloadFile(path);
  } finally {
    wx.hideLoading();
  }
  const contentType = (attachment.content_type || "").toLowerCase();
  if (contentType.indexOf("pdf") >= 0) {
    wx.openDocument({
      filePath: tempFilePath,
      fileType: "pdf",
      showMenu: false,
      fail() {
        wx.showToast({ title: "打开失败，再试一次", icon: "none" });
      },
    });
    return;
  }
  wx.previewImage({ urls: [tempFilePath], current: tempFilePath });
}
