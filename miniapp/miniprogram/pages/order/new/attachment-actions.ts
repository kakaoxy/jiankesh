/**
 * 新建报单报单文件（032 §4.10/§5.3，038 改为同类多份）：
 * 先存页内存、创建成功后逐份上传；失败的份保留可重试。
 */
import {
  chooseAttachments,
  previewLocalFile,
  uploadAttachment,
  validatePickedFiles,
  type PickedFile,
} from "../../../utils/attachments";
import { errorMessage } from "../../../utils/request";
import {
  appendPickedFiles,
  attachmentStats,
  draftStatusText,
  removeDraftFile,
  type AttachmentSlotDraft,
  type DraftFileStatus,
} from "./helpers";

export interface AttachmentPage {
  data: {
    attachments: AttachmentSlotDraft[];
    /** 提交开始后草稿锁定：新增/移除都不再生效，避免上传任务列表与草稿错位。 */
    submitting: boolean;
  };
  setData(patch: Record<string, unknown>): void;
}

interface UploadTask {
  slotIndex: number;
  fileIndex: number;
}

function slotIndex(page: AttachmentPage, category: string): number {
  return page.data.attachments.findIndex((item) => item.category === category);
}

function syncAttachments(page: AttachmentPage, next: AttachmentSlotDraft[]): void {
  page.setData({ attachments: next, attachmentStats: attachmentStats(next) });
}

/** 追加一份或多份文件到同一分类（相册/文件可多选）。 */
export async function addAttachments(page: AttachmentPage, category: string): Promise<void> {
  if (page.data.submitting) {
    return;
  }
  const index = slotIndex(page, category);
  if (index < 0) {
    return;
  }
  const picked = await chooseAttachments();
  if (picked.length === 0) {
    return;
  }
  // 原生选择器回调可能晚于提交开始（蒙层之上仍可操作），落草稿前再判一次。
  if (page.data.submitting) {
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
  const next = page.data.attachments.slice();
  next[index] = appendPickedFiles(next[index], valid);
  syncAttachments(page, next);
}

/** 移除某一类里的某一份；已开始上传的份不允许移除（后端附件无法本地撤销）。 */
export function removeAttachment(
  page: AttachmentPage,
  category: string,
  tempId: string,
): void {
  if (page.data.submitting) {
    return;
  }
  const index = slotIndex(page, category);
  if (index < 0) {
    return;
  }
  const file = page.data.attachments[index].files.find((item) => item.tempId === tempId);
  if (!file || (file.status !== "ready" && file.status !== "failed")) {
    return;
  }
  const next = page.data.attachments.slice();
  next[index] = removeDraftFile(next[index], tempId);
  syncAttachments(page, next);
}

/** 预览某一类里的某一份暂存文件。 */
export function previewAttachment(
  page: AttachmentPage,
  category: string,
  tempId: string,
): void {
  const index = slotIndex(page, category);
  if (index < 0) {
    return;
  }
  const file = page.data.attachments[index].files.find((item) => item.tempId === tempId);
  if (!file) {
    return;
  }
  previewLocalFile(file.path, file.name);
}

function setFileStatus(
  page: AttachmentPage,
  task: UploadTask,
  status: DraftFileStatus,
  error: string,
): void {
  const slot = page.data.attachments[task.slotIndex];
  const file = slot && slot.files[task.fileIndex];
  if (!file) {
    return;
  }
  const next = page.data.attachments.slice();
  const files = next[task.slotIndex].files.slice();
  files[task.fileIndex] = {
    ...file,
    status,
    statusText: draftStatusText(status),
    error,
  };
  next[task.slotIndex] = { ...next[task.slotIndex], files };
  page.setData({ attachments: next });
}

/** 创建订单成功后逐份上传（顺序执行，避免多份大文件并发）；返回失败份数。 */
export async function uploadAllAttachments(page: AttachmentPage, orderId: number): Promise<number> {
  const tasks: UploadTask[] = [];
  page.data.attachments.forEach((slot, slotIndexValue) => {
    slot.files.forEach((file, fileIndexValue) => {
      if (file.status === "ready") {
        tasks.push({ slotIndex: slotIndexValue, fileIndex: fileIndexValue });
      }
    });
  });
  if (tasks.length === 0) {
    return 0;
  }
  let failed = 0;
  let done = 0;
  // 032 §5.3：上传期间 loading 显示进度；`finally` 保证异常时蒙层一定会撤掉。
  try {
    for (const task of tasks) {
      wx.showLoading({ title: `上传资料 ${done + failed + 1}/${tasks.length}`, mask: true });
      const slot = page.data.attachments[task.slotIndex];
      const file = slot && slot.files[task.fileIndex];
      if (!file) {
        failed += 1;
        continue;
      }
      setFileStatus(page, task, "uploading", "");
      try {
        const picked: PickedFile = { path: file.path, name: file.name, size: 0 };
        await uploadAttachment(orderId, "dispatch", slot.category, picked);
        setFileStatus(page, task, "done", "");
        done += 1;
      } catch (error) {
        failed += 1;
        setFileStatus(page, task, "failed", errorMessage(error));
      }
    }
  } finally {
    wx.hideLoading();
  }
  return failed;
}
