import type { FinanceImportBatchDetail, FinanceImportCaliber, FinanceImportRow } from "@/lib/api/finance";
import { formatAmount } from "@/lib/finance/format";
import type { FinancePillTone } from "@/components/custom/finance/finance-ui";

export type ImportDrawerKind = "template" | "upload" | "match" | "confirm" | "close" | null;
export type ImportBatchStatus = FinanceImportBatchDetail["status"];

export type CaliberOption = {
  value: FinanceImportCaliber;
  label: string;
  seal: string;
  hint: string;
};

export const CALIBER_OPTIONS: CaliberOption[] = [
  { value: "company_pub", label: "对公", seal: "公", hint: "只核销对公未结项" },
  { value: "company_pri", label: "对私", seal: "私", hint: "只核销对私未结项" },
  { value: "company_sub", label: "对公补贴", seal: "补贴", hint: "只核销对公补贴未结项" },
  { value: "stage", label: "阶段政策", seal: "阶段", hint: "只核销阶段政策未结项" },
  { value: "special", label: "特别政策", seal: "特别", hint: "只核销特别政策未结项" },
];

export function caliberSeal(value: string): string {
  return CALIBER_OPTIONS.find((option) => option.value === value)?.seal ?? "";
}

export const BATCH_STATUS_TONE: Record<ImportBatchStatus, FinancePillTone> = {
  pending_parse: "blue",
  parsing: "blue",
  parse_failed: "red",
  pending_review: "blue",
  partial_posted: "amber",
  posted: "green",
  closed: "grey",
  cancelled: "grey",
};

export function formatImportFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatImportWanFromYuan(value: string | null | undefined): string {
  if (!value) return "—";
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return `${formatAmount(numeric / 10000)} 万元`;
}

function fallback(raw: string | null | undefined): string {
  return raw && raw.trim() ? raw : "—";
}

export function displayClient(row: FinanceImportRow): string {
  if (row.raw_client_name && row.raw_client_name.trim()) return row.raw_client_name;
  return row.client_name?.trim() || "—";
}

export function displayLoanAmount(row: FinanceImportRow): string {
  return row.loan_amount != null ? formatAmount(row.loan_amount) : fallback(row.raw_loan_amount);
}

export function displaySettlementAmount(row: FinanceImportRow): string {
  return row.settlement_amount != null
    ? formatAmount(row.settlement_amount)
    : fallback(row.raw_settlement_amount);
}

export function displayBranch(row: FinanceImportRow): string {
  if (row.raw_branch_name && row.raw_branch_name.trim()) return row.raw_branch_name;
  return row.branch_name?.trim() || "—";
}

export function displayDate(row: FinanceImportRow): string {
  return row.received_date ?? fallback(row.raw_received_date);
}

export function candidateHint(row: FinanceImportRow): string {
  if (row.candidate_count > 0 && row.candidate_order_nos.length > 0) {
    const shown = row.candidate_order_nos.slice(0, 2).join("、");
    const rest = row.candidate_count > 2 ? ` 等 ${row.candidate_count} 张` : "";
    return `候选：${shown}${rest}`;
  }
  if (row.exception_code === "multiple_candidates" && row.candidate_count > 0) {
    return `命中 ${row.candidate_count} 张候选订单，候选已失效或不可用`;
  }
  if (row.exception_code === "order_unavailable") return "原匹配订单已失效，请人工匹配";
  if (row.exception_code === "branch_ambiguous") return "支行匹配到多个机构";
  if (row.exception_code === "branch_unresolved") return "支行无法匹配到唯一机构";
  return "该支行下无同名订单";
}

export const VOUCHER_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp";
const VOUCHER_EXTENSIONS = ["pdf", "jpg", "jpeg", "png", "webp"];
const VOUCHER_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

/** 仅作前端即时提示，最终以后端 fieldErrors 为准。 */
export function validateImportVoucherFile(file: File): string | null {
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  const extension = dot > 0 ? lower.slice(dot + 1) : "";
  if (!VOUCHER_EXTENSIONS.includes(extension)) return "仅支持 PDF/JPG/PNG/WebP 格式";
  if (file.size > 10 * 1024 * 1024) return "文件不能超过 10MB";
  const mime = file.type.toLowerCase();
  if (mime && mime !== "application/octet-stream" && !VOUCHER_MIMES.includes(mime)) {
    return "仅支持 PDF/JPG/PNG/WebP 格式";
  }
  return null;
}

export function validateImportExcelFile(file: File, maxBytes: number): string | null {
  if (!file.name.toLowerCase().endsWith(".xlsx")) return "仅支持 .xlsx 文件";
  if (file.size <= 0) return "上传文件不能为空";
  if (file.size > maxBytes) return `文件不能超过 ${Math.round(maxBytes / (1024 * 1024))}MB`;
  return null;
}
