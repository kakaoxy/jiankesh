// 首屏取数期间的骨架：保留标题/统计/筛选/表头结构，避免整页白屏（05-操作日志.md §3.9）。
export default function AuditLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载操作日志</span>

      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="mb-2 h-[10px] w-[168px] animate-pulse rounded bg-secondary" />
          <div className="h-[31px] w-[104px] animate-pulse rounded bg-secondary" />
          <div className="mt-[9px] h-[13px] w-[360px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1">
          <div className="h-9 w-[104px] animate-pulse rounded-[6px] bg-secondary" />
          <div className="h-9 w-[104px] animate-pulse rounded-[6px] bg-secondary" />
        </div>
      </div>

      <div className="mt-[18px] grid grid-cols-3 gap-3 max-[960px]:grid-cols-1">
        {[0, 1, 2].map((index) => (
          <div key={index} className="rounded-[10px] border border-border bg-card px-4 py-[14px]">
            <div className="h-[11px] w-[56px] animate-pulse rounded bg-secondary" />
            <div className="mt-[8px] h-6 w-[48px] animate-pulse rounded bg-secondary" />
          </div>
        ))}
      </div>

      <div className="mt-[14px] overflow-hidden rounded-[12px] border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-divider-users px-4 py-3">
          {["w-[110px]", "w-[132px]", "w-[116px]", "w-[116px]", "w-[200px]"].map(
            (widthClassName, index) => (
              <div
                key={index}
                className={`h-[34px] animate-pulse rounded-[6px] bg-secondary ${widthClassName}`}
              />
            ),
          )}
          <div className="h-[34px] w-[64px] animate-pulse rounded-[6px] bg-secondary" />
          <div className="h-[34px] w-[60px] animate-pulse rounded-[6px] bg-secondary" />
        </div>

        <table className="w-full min-w-[1020px] table-fixed border-collapse">
          <thead>
            <tr className="h-12 bg-surface-raised">
              {["时间", "操作人", "模块", "动作", "对象", "IP", "结果", "详情"].map((header) => (
                <th
                  key={header}
                  scope="col"
                  className="px-3 text-left text-[10.5px] font-semibold tracking-[0.02em] whitespace-nowrap text-muted-foreground"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
              <tr key={row} className="h-[50px] border-t border-divider-soft">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((cell) => (
                  <td key={cell} className="px-3">
                    <div className="h-[11px] w-full max-w-[120px] animate-pulse rounded bg-secondary" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-center justify-between border-t border-divider-users px-4 py-3">
          <div className="h-[11px] w-[160px] animate-pulse rounded bg-secondary" />
          <div className="flex items-center gap-1">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="size-7 animate-pulse rounded-[5px] bg-secondary" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
