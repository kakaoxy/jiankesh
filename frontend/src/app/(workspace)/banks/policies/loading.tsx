// 版本矩阵首屏骨架：标题、查询条、版本列与行结构（FE-05）。
export default function PoliciesLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载政策版本矩阵</span>
      <div className="mb-2 h-[11px] w-[92px] animate-pulse rounded bg-secondary" />
      <div className="page-head">
        <div>
          <div className="mb-2 h-[10px] w-[150px] animate-pulse rounded bg-secondary" />
          <div className="h-[31px] w-[280px] animate-pulse rounded bg-secondary" />
          <div className="mt-[9px] h-[13px] w-[480px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
      </div>

      <div className="mt-3.5 flex gap-3 rounded-[10px] border border-border bg-card px-4 py-3">
        <div className="h-[42px] w-[210px] animate-pulse rounded bg-secondary" />
        <div className="h-[42px] w-[150px] animate-pulse rounded bg-secondary" />
        <div className="h-[42px] w-[190px] animate-pulse rounded bg-secondary" />
      </div>

      <div className="mt-3.5 overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex items-center gap-3 border-b border-divider-users px-4 py-3">
          <div className="h-[13px] w-[72px] animate-pulse rounded bg-secondary" />
          <div className="h-[14px] w-[120px] animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex">
          <div className="w-[132px] shrink-0 border-r border-divider-users bg-surface-raised" />
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex-1 border-r border-divider-users px-3 py-4 last:border-r-0">
              <div className="mx-auto h-[18px] w-[46px] animate-pulse rounded bg-secondary" />
              <div className="mx-auto mt-2 h-[11px] w-[120px] animate-pulse rounded bg-secondary" />
              <div className="mx-auto mt-2 h-[9px] w-[88px] animate-pulse rounded bg-secondary" />
            </div>
          ))}
        </div>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((row) => (
          <div key={row} className="flex border-t border-divider-users">
            <div className="w-[132px] shrink-0 border-r border-divider-users bg-surface-raised px-3 py-3">
              <div className="h-[10px] w-[56px] animate-pulse rounded bg-secondary" />
            </div>
            {[0, 1, 2, 3].map((cell) => (
              <div key={cell} className="flex-1 border-r border-divider-users px-3 py-3 last:border-r-0">
                <div className="mx-auto h-[12px] w-[64px] animate-pulse rounded bg-secondary" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
