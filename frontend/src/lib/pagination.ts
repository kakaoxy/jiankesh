/**
 * 分页纯函数：页码窗口与范围文案。
 * 单独抽出以便单测（阶段 5 §7.4「分页边界」）。
 */

export type PageToken = number | "ellipsis";

/** 超过 7 页时首末页常显、中间用省略号。 */
export function pageList(page: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (page <= 4) return [1, 2, 3, 4, 5, "ellipsis", totalPages];
  if (page >= totalPages - 3) {
    return [1, "ellipsis", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, "ellipsis", page - 1, page, page + 1, "ellipsis", totalPages];
}

/** 「显示 1–9 条，共 248 条记录」的起止下标；空结果为 0–0。 */
export function visibleRange(page: number, pageSize: number, total: number): { start: number; end: number } {
  if (total <= 0) return { start: 0, end: 0 };
  const start = (page - 1) * pageSize + 1;
  return { start, end: Math.min(page * pageSize, total) };
}

export function totalPagesOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
