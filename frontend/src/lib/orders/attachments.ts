import type { AttachmentStage } from "./types.ts";

/** 资料归档目录：与后端 `app/core/attachments.py` 的阶段×分类矩阵保持一致。 */
export const ATTACHMENT_STAGES = ["dispatch", "sign", "approval", "disbursed"] as const satisfies readonly AttachmentStage[];

export const ATTACHMENT_STAGE_LABELS: Record<AttachmentStage, string> = {
  dispatch: "报单",
  sign: "签单",
  approval: "审批通过",
  disbursed: "放款",
  done: "完结归档",
  unknown: "历史未分类",
};

export const ATTACHMENT_STAGE_HINTS: Record<Exclude<AttachmentStage, "unknown">, string> = {
  dispatch: "身份证、产证、产调、征信、交金信息",
  sign: "买卖合同、收入证明",
  approval: "登记证书、贷款合同",
  disbursed: "收件收据、新产证、产调、抵押证、撤押产调",
  done: "完结后只读归档",
};

export const ATTACHMENT_CATEGORIES: Record<Exclude<AttachmentStage, "unknown">, readonly string[]> = {
  dispatch: ["id_card", "property", "property_survey", "credit", "social_security", "other"],
  sign: ["contract", "income_proof", "other"],
  approval: ["mortgage_application", "loan_contract", "other"],
  disbursed: ["receipt", "new_property", "property_survey", "mortgage_certificate", "release_property_survey", "other"],
  done: [],
};

export const ATTACHMENT_CATEGORY_LABELS: Record<string, string> = {
  id_card: "身份证",
  property: "产证",
  property_survey: "产调",
  credit: "征信",
  social_security: "交金信息",
  other: "其他",
  contract: "买卖合同",
  income_proof: "收入证明",
  mortgage_application: "登记证书",
  loan_contract: "贷款合同",
  receipt: "收件收据",
  new_property: "新产证",
  mortgage_certificate: "抵押证",
  release_property_survey: "撤押产调",
};

export const ATTACHMENT_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";
/** 038：单文件上限 50MB，与后端 `ORDER_ATTACHMENT_MAX_BYTES`、小程序同口径。 */
export const ATTACHMENT_MAX_MB = 50;
export const ATTACHMENT_MAX_BYTES = ATTACHMENT_MAX_MB * 1024 * 1024;

const ATTACHMENT_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "pdf"];
const ATTACHMENT_MIME_TYPES = ATTACHMENT_ACCEPT.split(",");

export function attachmentCategoryLabel(category: string): string {
  return ATTACHMENT_CATEGORY_LABELS[category] ?? "其他";
}

export function attachmentPreviewUrl(downloadUrl: string): string {
  if (!downloadUrl) return downloadUrl;
  return `${downloadUrl}${downloadUrl.includes("?") ? "&" : "?"}inline=1`;
}

export function attachmentCategories(stage: AttachmentStage): readonly string[] {
  if (stage === "unknown") return Object.keys(ATTACHMENT_CATEGORY_LABELS);
  return ATTACHMENT_CATEGORIES[stage];
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isImageAttachment(contentType: string): boolean {
  return contentType.startsWith("image/");
}

export function isPdfAttachment(contentType: string): boolean {
  return contentType === "application/pdf" || contentType.endsWith("/pdf");
}

/** 与后端 `app/services/orders/attachments.py` 三重校验对齐：大小 → 扩展名 → 声明 MIME。 */
export function validateAttachmentFile(file: File): string | null {
  if (file.size > ATTACHMENT_MAX_BYTES) return `附件不能超过 ${ATTACHMENT_MAX_MB}MB`;
  // 取文件名后缀（大小写不敏感）；无后缀或以点开头的隐藏文件名均视为无扩展名。
  const dot = file.name.lastIndexOf(".");
  const extension = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  if (!ATTACHMENT_EXTENSIONS.includes(extension)) return "仅支持 JPG/PNG/WebP/PDF";
  // 浏览器可能不声明 MIME（空）或统一报 application/octet-stream，此时以扩展名为准。
  const mime = file.type.toLowerCase();
  if (mime && mime !== "application/octet-stream" && !ATTACHMENT_MIME_TYPES.includes(mime)) {
    return "仅支持 JPG/PNG/WebP/PDF";
  }
  return null;
}
