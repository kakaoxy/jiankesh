// 首屏取数期间的骨架：保留标题/统计/表头结构，避免整页白屏（03-用户管理.md §3.9）。
export default function UsersLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载用户列表</span>

      <div className="page-head flex items-start justify-between gap-6">
        <div>
          <div className="mb-2 h-[10px] w-[168px] animate-pulse rounded bg-secondary" />
          <div className="h-[31px] w-[120px] animate-pulse rounded bg-secondary" />
          <div className="mt-[9px] h-[13px] w-[420px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1">
          <div className="h-9 w-[104px] animate-pulse rounded-[7px] bg-secondary" />
          <div className="h-9 w-[104px] animate-pulse rounded-[7px] bg-secondary" />
        </div>
      </div>

      <div className="metric-grid mt-5 grid grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="rounded-[10px] border border-border bg-card px-[18px] py-[14px] shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
          >
            <div className="h-[11px] w-[56px] animate-pulse rounded bg-secondary" />
            <div className="mt-[8px] h-6 w-[48px] animate-pulse rounded bg-secondary" />
          </div>
        ))}
      </div>

      <div className="mt-5 overflow-hidden rounded-[10px] border border-border bg-card shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex items-center gap-2 border-b border-divider-users px-[18px] py-[14px]">
          <div className="h-[34px] w-[258px] animate-pulse rounded-[7px] bg-secondary" />
          <div className="h-[34px] w-[124px] animate-pulse rounded-[7px] bg-secondary" />
          <div className="h-[34px] w-[112px] animate-pulse rounded-[7px] bg-secondary" />
          <div className="h-[34px] w-[132px] animate-pulse rounded-[7px] bg-secondary" />
        </div>

        <table className="w-full table-fixed border-collapse" style={{ minWidth: 1100 }}>
          <thead>
            <tr className="h-12 bg-primary/[0.05]">
              {["用户", "联系方式", "角色", "数据范围", "归属部门", "状态", "最近登录", "操作"].map(
                (header) => (
                  <th
                    key={header}
                    scope="col"
                    className="px-3 text-left text-[11px] font-semibold tracking-[0.03em] text-primary-text whitespace-nowrap"
                  >
                    {header}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
              <tr key={row} className="h-14 border-b border-divider-users last:border-b-0">
                {[0, 1, 2, 3, 4, 5, 6, 7].map((cell) => (
                  <td key={cell} className="px-3 py-3">
                    <div className="h-[11px] w-full max-w-[120px] animate-pulse rounded bg-secondary" />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-center justify-between border-t border-divider-users px-5 py-3">
          <div className="h-[11px] w-[120px] animate-pulse rounded bg-secondary" />
          <div className="flex items-center gap-1">
            {[0, 1, 2, 3, 4].map((index) => (
              <div key={index} className="size-7 animate-pulse rounded-[6px] bg-secondary" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
