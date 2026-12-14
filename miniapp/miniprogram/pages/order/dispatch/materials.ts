/** 派单页报单资料：多选、逐份上传（038）。预览统一走 utils/attachments.previewAttachment。 */
import {
  chooseAttachments,
  uploadAttachment,
  validatePickedFiles,
  type AttachmentCategory,
} from "../../../utils/attachments";
import { errorMessage } from "../../../utils/request";

export interface MaterialUploadOptions {
  category: AttachmentCategory;
  orderId: number;
  canUpload: boolean;
  /** 上传进度文案（空串表示结束），用于入口条与分类行提示。 */
  onProgress: (text: string) => void;
  onUploaded: () => Promise<void>;
}

export async function pickAndUploadMaterials(options: MaterialUploadOptions): Promise<void> {
  if (!options.canUpload) {
    wx.showToast({ title: "没有上传报单资料的权限", icon: "none" });
    return;
  }
  const picked = await chooseAttachments();
  if (picked.length === 0) {
    return;
  }
  const { valid, invalid } = validatePickedFiles(picked);
  const dropped = picked.length - valid.length;
  if (dropped > 0) {
    wx.showToast({
      title: `已跳过 ${dropped} 份：${invalid[0]}`,
      icon: "none",
    });
  }
  if (valid.length === 0) {
    return;
  }
  let uploaded = 0;
  let failed = 0;
  let firstError = "";
  for (const file of valid) {
    options.onProgress(`上传中 ${uploaded + failed + 1}/${valid.length}`);
    try {
      await uploadAttachment(options.orderId, "dispatch", options.category, file);
      uploaded += 1;
    } catch (error) {
      failed += 1;
      if (!firstError) {
        firstError = errorMessage(error);
      }
    }
  }
  options.onProgress("");
  if (uploaded > 0) {
    try {
      await options.onUploaded();
    } catch {
      // 上传已成功，刷新失败不能报成“上传失败”，否则会被重复上传；
      // 本页没有下拉刷新，提示改为可操作的“返回重进”，并直接结束（不再叠成功 toast）。
      wx.showToast({
        title: `已上传 ${uploaded} 份，列表未刷新，请返回重进`,
        icon: "none",
      });
      return;
    }
    wx.showToast({
      title: failed > 0 ? `传好 ${uploaded} 份，${failed} 份没传上` : `传好 ${uploaded} 份`,
      icon: "none",
    });
    return;
  }
  wx.showToast({ title: firstError || "没传上，再试一次", icon: "none" });
}
