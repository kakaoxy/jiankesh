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

export const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];

export interface PickedFile {
  path: string;
  name: string;
  size: number;
}

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

/** 前端只做大小与扩展名预检，类型判定以后端三重校验为准（032 §4.10）。 */
export function validatePickedFile(file: PickedFile): string {
  if (file.size > MAX_ATTACHMENT_SIZE) {
    return `${file.name} 超过 10MB`;
  }
  if (ALLOWED_EXTENSIONS.indexOf(extensionOf(file.name)) < 0) {
    return "只支持 JPG/JPEG/PNG/WebP/PDF";
  }
  return "";
}

/** 拍照 / 相册 / 文件三入口（规格 §4.10）。返回 null 表示用户取消。 */
export function chooseAttachment(): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    wx.showActionSheet({
      itemList: ["拍照", "从相册选择", "选择文件"],
      success(result) {
        if (result.tapIndex === 2) {
          wx.chooseMessageFile({
            count: 1,
            type: "file",
            success(response) {
              const file = response.tempFiles[0];
              if (!file) {
                resolve(null);
                return;
              }
              resolve({ path: file.path, name: file.name, size: file.size });
            },
            fail() {
              resolve(null);
            },
          });
          return;
        }
        wx.chooseMedia({
          count: 1,
          mediaType: ["image"],
          sourceType: [result.tapIndex === 0 ? "camera" : "album"],
          success(response) {
            const file = response.tempFiles[0];
            if (!file) {
              resolve(null);
              return;
            }
            const name = file.tempFilePath.split("/").pop() || "image.jpg";
            resolve({ path: file.tempFilePath, name, size: file.size });
          },
          fail() {
            resolve(null);
          },
        });
      },
      fail() {
        resolve(null);
      },
    });
  });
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

/** 图片预览 / PDF 打开；下载走附件接口并带鉴权头（禁止直连存储）。 */
export async function previewAttachment(orderId: number, attachment: Attachment): Promise<void> {
  const path = `/orders/${orderId}/attachments/${attachment.id}?inline=1`;
  const tempFilePath = await downloadFile(path);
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
