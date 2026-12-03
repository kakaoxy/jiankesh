"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { cn } from "@/lib/utils";
import { pageList, visibleRange } from "@/lib/pagination";

export function DataPagination({
  page,
  pageSize,
  total,
  visibleCount,
  className,
  onNavigate,
  variant = "default",
}: {
  page: number;
  pageSize: number;
  total: number;
  /** 当前页实际行数；传入后底部文案改为「已显示 x / total 条记录」。 */
  visibleCount?: number;
  className?: string;
  /** 传入后由调用方接管翻页（需要过渡态时使用），不再内部改写 URL。 */
  onNavigate?: (page: number) => void;
  /**
   * `audit`：操作日志样式（阶段 5 §3.6）——28×28、圆角 5px、当前页浅红底、
   * 左侧文案为「显示 start–end 条，共 total 条记录」。
   */
  variant?: "default" | "audit";
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const audit = variant === "audit";
  const { start, end } = visibleRange(page, pageSize, total);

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
        "flex flex-wrap items-center justify-between gap-3 border-t border-divider-users py-3",
        audit ? "px-4" : "px-5",
        className,
      )}
    >
      <span className={cn("text-[11px] text-text-faint", audit && "text-[10.5px]")}>
        {audit ? (
          <>
            显示 {start}–{end} 条，共{" "}
            <span className="font-mono font-semibold text-foreground">
              {total.toLocaleString("zh-CN")}
            </span>{" "}
            条记录
          </>
        ) : visibleCount === undefined ? (
          `共 ${total.toLocaleString("zh-CN")} 条记录，第 ${page} / ${totalPages} 页`
        ) : (
          `已显示 ${visibleCount} / ${total.toLocaleString("zh-CN")} 条记录`
        )}
      </span>
      <nav aria-label="分页" className="flex items-center gap-1">
        <button
          type="button"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => goTo(page - 1)}
          className={cn(
            "flex size-7 items-center justify-center border border-border bg-card text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:border-border disabled:bg-background disabled:text-input",
            audit ? "rounded-[5px] text-muted-foreground" : "rounded-[6px]",
          )}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <span className="pagination-pages flex items-center gap-1">
          {pageList(page, totalPages).map((item, index) =>
            item === "ellipsis" ? (
              <span
                key={`e-${index}`}
                className={cn("px-1 text-text-faint", audit ? "text-[10.5px]" : "text-[11px]")}
              >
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
                  "flex size-7 items-center justify-center border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                  audit ? "rounded-[5px] text-[10.5px]" : "rounded-[6px] text-[11px]",
                  item === page
                    ? audit
                      ? "border-primary bg-primary-soft font-bold text-primary-text"
                      : "border-primary bg-primary font-semibold text-primary-foreground"
                    : cn(
                        "border-border bg-card hover:bg-surface-raised",
                        audit ? "text-muted-foreground" : "text-foreground",
                      ),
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
          className={cn(
            "flex size-7 items-center justify-center border border-border bg-card text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus disabled:border-border disabled:bg-background disabled:text-input",
            audit ? "rounded-[5px] text-muted-foreground" : "rounded-[6px]",
          )}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </nav>
    </div>
  );
}
