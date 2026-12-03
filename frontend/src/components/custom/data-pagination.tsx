"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";

function pageList(page: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (page <= 4) return [1, 2, 3, 4, 5, "ellipsis", totalPages];
  if (page >= totalPages - 3) {
    return [1, "ellipsis", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }
  return [1, "ellipsis", page - 1, page, page + 1, "ellipsis", totalPages];
}

export function DataPagination({
  page,
  pageSize,
  total,
  visibleCount,
  className,
  onNavigate,
}: {
  page: number;
  pageSize: number;
  total: number;
  /** 当前页实际行数；传入后底部文案改为「已显示 x / total 条记录」。 */
  visibleCount?: number;
  className?: string;
  /** 传入后由调用方接管翻页（需要过渡态时使用），不再内部改写 URL。 */
  onNavigate?: (page: number) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function goTo(nextPage: number) {
    if (onNavigate) {
      onNavigate(nextPage);
      return;
    }
    const params = new URLSearchParams(searchParams.toString());
    if (nextPage <= 1) params.delete("page");
    else params.set("page", String(nextPage));
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 border-t border-divider-users px-5 py-3",
        className,
      )}
    >
      <span className="text-[11px] text-text-faint">
        {visibleCount === undefined
          ? `共 ${total.toLocaleString("zh-CN")} 条记录，第 ${page} / ${totalPages} 页`
          : `已显示 ${visibleCount} / ${total.toLocaleString("zh-CN")} 条记录`}
      </span>
      <nav aria-label="分页" className="flex items-center gap-1">
        <button
          type="button"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => goTo(page - 1)}
          className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:border-border disabled:bg-background disabled:text-input"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <span className="pagination-pages flex items-center gap-1">
          {pageList(page, totalPages).map((item, index) =>
            item === "ellipsis" ? (
              <span key={`e-${index}`} className="px-1 text-[11px] text-text-faint">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                aria-label={`第 ${item} 页`}
                aria-current={item === page ? "page" : undefined}
                onClick={() => goTo(item)}
                className={cn(
                  "flex size-7 items-center justify-center rounded-[6px] border text-[11px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                  item === page
                    ? "border-primary bg-primary font-semibold text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-surface-raised",
                )}
              >
                {item}
              </button>
            ),
          )}
        </span>
        <button
          type="button"
          aria-label="下一页"
          disabled={page >= totalPages}
          onClick={() => goTo(page + 1)}
          className="flex size-7 items-center justify-center rounded-[6px] border border-border bg-card text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:border-border disabled:bg-background disabled:text-input"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </nav>
    </div>
  );
}
