import { errorMessage, downloadFile, uploadFile } from "../../../utils/request";
import type { Attachment, MaterialCell } from "./helpers";

const ALLOWED_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];
const MAX_SIZE = 10 * 1024 * 1024;

export async function previewMaterial(cell: MaterialCell): Promise<void> {
  try {
    const separator = cell.downloadUrl.indexOf("?") >= 0 ? "&" : "?";
    const tempPath = await downloadFile(`${cell.downloadUrl}${separator}inline=1`);
    if (cell.contentType.indexOf("image/") === 0) {
      await wx.previewImage({ urls: [tempPath] });
    } else {
      await wx.openDocument({ filePath: tempPath, showMenu: true });
    }
  } catch (error) {
    wx.showToast({ title: errorMessage(error), icon: "none" });
  }
}

export interface MaterialUploadOptions {
  category: string;
  orderId: number;
  canUpload: boolean;
  onUploading: (category: string) => void;
  onUploaded: () => Promise<void>;
}

export async function pickAndUploadMaterial(options: MaterialUploadOptions): Promise<void> {
  if (!options.canUpload) {
    wx.showToast({ title: "没有上传报单资料的权限", icon: "none" });
    return;
  }
  try {
    const result = await wx.showActionSheet({ itemList: ["拍照", "从相册选择", "选择文件"] });
    if (result.tapIndex === 2) {
      const picked = await wx.chooseMessageFile({
        count: 1,
        type: "file",
        extension: ALLOWED_EXTENSIONS,
      });
      const file = picked.tempFiles[0];
      if (file) {
        await upload(options, file.path, file.name, file.size);
      }
      return;
    }
    const picked = await wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: [result.tapIndex === 0 ? "camera" : "album"],
      sizeType: ["original", "compressed"],
    });
    const file = picked.tempFiles[0];
    if (file) {
      await upload(options, file.tempFilePath, file.tempFilePath, file.size);
    }
  } catch {
    // 用户取消选择，不提示。
  }
}

async function upload(
  options: MaterialUploadOptions,
  filePath: string,
  fileName: string,
  size: number,
): Promise<void> {
  if (size > MAX_SIZE) {
    wx.showToast({ title: "文件别超 10MB", icon: "none" });
    return;
  }
  const dot = fileName.lastIndexOf(".");
  const extension = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  if (ALLOWED_EXTENSIONS.indexOf(extension) < 0) {
    wx.showToast({ title: "只支持 JPG/JPEG/PNG/WebP/PDF", icon: "none" });
    return;
  }
  options.onUploading(options.category);
  try {
    await uploadFile<Attachment>(`/orders/${options.orderId}/attachments`, filePath, {
      name: "file",
      formData: { stage: "dispatch", category: options.category },
    });
    await options.onUploaded();
    wx.showToast({ title: "传好了", icon: "success" });
  } catch (error) {
    wx.showToast({ title: errorMessage(error), icon: "none" });
  } finally {
    options.onUploading("");
  }
}
