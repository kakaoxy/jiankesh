import { formatMonthDay } from "@/components/custom/banks/bank-utils";

/** 门店编码仅用于展示，由主键生成，不落库（003 §5.1）。 */
export function storeCode(id: number): string {
  return `MS-${String(id).padStart(4, "0")}`;
}

/** 画板密度：更新列显示「12-04 10:20」，避免整行日期挤占列宽。 */
export function formatUpdatedAt(value: string | null | undefined): string {
  if (!value) return "—";
  const day = formatMonthDay(value);
  const time = value.slice(11, 16);
  return day === "—" ? day : `${day} ${time}`;
}

export const STORE_STATUS_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "active", label: "启用" },
  { value: "disabled", label: "停用" },
] as const;

export function merchantStatusLabel(status: string): string {
  return status === "active" ? "启用" : "停用";
}
