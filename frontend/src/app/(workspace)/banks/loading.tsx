// 首屏取数期间的骨架：保留标题、KPI、筛选栏与表头结构，避免整页白屏（FE-05）。
export default function BanksLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载合作银行名册</span>

      <div className="page-head flex items-start justify-between gap-6">
        <div>
          <div className="mb-2 h-[10px] w-[132px] animate-pulse rounded bg-secondary" />
          <div className="h-[31px] w-[120px] animate-pulse rounded bg-secondary" />
          <div className="mt-[9px] h-[13px] w-[460px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-9 w-[104px] animate-pulse rounded-[7px] bg-secondary" />
          ))}
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <div key={index} className="rounded-[10px] border border-border bg-card px-4 py-[11px]">
            <div className="h-[11px] w-[56px] animate-pulse rounded bg-secondary" />
            <div className="mt-2 h-5 w-[72px] animate-pulse rounded bg-secondary" />
          </div>
        ))}
      </div>

      <div className="mt-3.5 grid gap-3 lg:grid-cols-[296px_minmax(0,1fr)]">
        <div className="space-y-1.5 rounded-[10px] border border-border bg-card p-2">
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
            <div key={index} className="h-[50px] animate-pulse rounded-[8px] bg-secondary/70" />
          ))}
        </div>
        <div className="overflow-hidden rounded-[10px] border border-border bg-card">
          <div className="flex gap-2 px-4 py-3">
            <div className="h-[22px] w-[92px] animate-pulse rounded bg-secondary" />
            <div className="h-[24px] w-[240px] animate-pulse rounded bg-secondary" />
          </div>
          <div className="h-8 bg-primary/[0.05]" />
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => (
            <div
              key={index}
              className="flex h-14 items-center gap-3 border-t border-divider-users px-4"
            >
              <div className="h-[11px] w-[120px] animate-pulse rounded bg-secondary" />
              <div className="h-[11px] w-[36px] animate-pulse rounded bg-secondary" />
              <div className="h-[11px] w-[36px] animate-pulse rounded bg-secondary" />
              <div className="ml-auto h-[11px] w-[120px] animate-pulse rounded bg-secondary" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
