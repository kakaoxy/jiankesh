import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ATTACHMENT_CATEGORIES,
  ATTACHMENT_CATEGORY_LABELS,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_STAGES,
  attachmentCategories,
  attachmentCategoryLabel,
  attachmentPreviewUrl,
  formatAttachmentSize,
  isImageAttachment,
  isPdfAttachment,
  validateAttachmentFile,
} from "./attachments.ts";

function fakeFile(size: number, type: string): File {
  return { size, type } as File;
}

test("阶段目录：四阶段顺序固定，分类值都有中文标签", () => {
  assert.deepEqual([...ATTACHMENT_STAGES], ["dispatch", "sign", "approval", "disbursed"]);
  for (const stage of ATTACHMENT_STAGES) {
    assert.ok(ATTACHMENT_CATEGORIES[stage].length > 0, `${stage} 必须有分类`);
    for (const category of ATTACHMENT_CATEGORIES[stage]) {
      assert.notEqual(ATTACHMENT_CATEGORY_LABELS[category], undefined, `${category} 缺标签`);
    }
  }
  assert.deepEqual(attachmentCategories("done"), []);
  assert.ok(attachmentCategories("unknown").includes("id_card"));
});

test("分类标签：未知分类回退为其他", () => {
  assert.equal(attachmentCategoryLabel("property_survey"), "产调");
  assert.equal(attachmentCategoryLabel("contract"), "买卖合同");
  assert.equal(attachmentCategoryLabel("not-exist"), "其他");
});

test("预览地址：下载地址追加 inline=1，已有查询串用 & 连接", () => {
  assert.equal(attachmentPreviewUrl("/api/v1/orders/1/attachments/2"), "/api/v1/orders/1/attachments/2?inline=1");
  assert.equal(attachmentPreviewUrl("/api/v1/orders/1/attachments/2?v=3"), "/api/v1/orders/1/attachments/2?v=3&inline=1");
  assert.equal(attachmentPreviewUrl(""), "");
});

test("附件校验：10MB 边界与允许类型", () => {
  assert.equal(validateAttachmentFile(fakeFile(ATTACHMENT_MAX_BYTES, "image/png")), null);
  assert.equal(validateAttachmentFile(fakeFile(ATTACHMENT_MAX_BYTES + 1, "image/png")), "附件不能超过 10MB");
  assert.equal(validateAttachmentFile(fakeFile(1024, "text/plain")), "仅支持 JPG/PNG/WebP/PDF");
  assert.equal(validateAttachmentFile(fakeFile(1024, "application/pdf")), null);
});

test("类型判断：图片与 PDF 只认明确的 content type", () => {
  assert.equal(isImageAttachment("image/jpeg"), true);
  assert.equal(isImageAttachment("application/pdf"), false);
  assert.equal(isPdfAttachment("application/pdf"), true);
  assert.equal(isPdfAttachment("application/octet-stream"), false);
});

test("文件大小：B/KB/MB 展示", () => {
  assert.equal(formatAttachmentSize(512), "512 B");
  assert.equal(formatAttachmentSize(2048), "2.0 KB");
  assert.equal(formatAttachmentSize(10 * 1024 * 1024), "10.0 MB");
});
