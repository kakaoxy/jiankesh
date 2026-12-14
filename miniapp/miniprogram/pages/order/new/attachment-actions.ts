/** 新建报单报单文件（032 §4.10/§5.3）：先存页内存、创建成功后并行上传；失败保留可重试。 */
import { chooseAttachment, uploadAttachment, validatePickedFile, type PickedFile } from "../../../utils/attachments";
import { errorMessage } from "../../../utils/request";
import { applyPickedFile, attachmentCount, type AttachmentDraft } from "./helpers";

export interface AttachmentPage {
  data: {
    attachments: AttachmentDraft[];
  };
  setData(patch: Record<string, unknown>): void;
}

export async function tapAttachment(page: AttachmentPage, category: string): Promise<void> {
  const index = page.data.attachments.findIndex((item) => item.category === category);
  if (index < 0) {
    return;
  }
  const draft = page.data.attachments[index];
  if (draft.status === "ready") {
    wx.showActionSheet({
      itemList: ["预览", "移除"],
      success: (result) => {
        if (result.tapIndex === 0) {
          previewLocal(draft);
        } else {
          clearAttachment(page, index);
        }
      },
    });
    return;
  }
  await pickAttachment(page, index);
}

export async function pickAttachment(page: AttachmentPage, index: number): Promise<void> {
  const file = await chooseAttachment();
  if (!file) {
    return;
  }
  const invalid = validatePickedFile(file);
  if (invalid) {
    wx.showToast({ title: invalid, icon: "none" });
    return;
  }
  const next = page.data.attachments.slice();
  next[index] = applyPickedFile(next[index], file);
  page.setData({ attachments: next, attachmentCount: attachmentCount(next) });
}

export function clearAttachment(page: AttachmentPage, index: number): void {
  const next = page.data.attachments.slice();
  next[index] = {
    ...next[index],
    status: "empty",
    filePath: "",
    fileName: "",
    sizeText: "",
    error: "",
  };
  page.setData({ attachments: next, attachmentCount: attachmentCount(next) });
}

export function previewLocal(draft: AttachmentDraft): void {
  const lower = draft.fileName.toLowerCase();
  if (lower.endsWith(".pdf")) {
    wx.openDocument({
      filePath: draft.filePath,
      fileType: "pdf",
      showMenu: false,
      fail: () => wx.showToast({ title: "打开失败，再试一次", icon: "none" }),
    });
    return;
  }
  wx.previewImage({ urls: [draft.filePath], current: draft.filePath });
}

export async function uploadAllAttachments(page: AttachmentPage, orderId: number): Promise<number> {
  const files = page.data.attachments.filter((item) => item.status === "ready");
  if (files.length === 0) {
    return 0;
  }
  let failed = 0;
  await Promise.all(
    files.map(async (draft) => {
      const index = page.data.attachments.findIndex((item) => item.category === draft.category);
      if (index < 0) {
        return;
      }
      page.setData({ [`attachments[${index}].status`]: "uploading" });
      try {
        const picked: PickedFile = { path: draft.filePath, name: draft.fileName, size: 0 };
        await uploadAttachment(orderId, "dispatch", draft.category, picked);
        page.setData({ [`attachments[${index}].status`]: "done" });
      } catch (error) {
        failed += 1;
        page.setData({
          [`attachments[${index}].status`]: "failed",
          [`attachments[${index}].error`]: errorMessage(error),
        });
      }
    }),
  );
  return failed;
}
