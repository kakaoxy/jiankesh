// 机构详情首屏骨架：保留返回链、身份头部、返点卡与双栏结构（FE-05）。
export default function BranchDetailLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载机构详情</span>

      <div className="mb-3 h-[11px] w-[92px] animate-pulse rounded bg-secondary" />
      <div className="flex items-center gap-3.5">
        <div className="size-[46px] animate-pulse rounded-[11px] bg-secondary" />
        <div className="flex-1">
          <div className="h-[25px] w-[260px] animate-pulse rounded bg-secondary" />
          <div className="mt-2 h-[11px] w-[420px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex gap-2">
          {[0, 1, 2].map((index) => (
            <div key={index} className="h-9 w-[96px] animate-pulse rounded-[7px] bg-secondary" />
          ))}
        </div>
      </div>

      <div className="mt-3.5 overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="h-[42px] border-b border-divider-users px-4 py-3">
          <div className="h-[12px] w-[120px] animate-pulse rounded bg-secondary" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="border-r border-divider-users px-4 py-3 last:border-r-0">
              <div className="h-[9px] w-[64px] animate-pulse rounded bg-secondary" />
              <div className="mt-3 h-7 w-[88px] animate-pulse rounded bg-secondary" />
              <div className="mt-2 h-[9px] w-[120px] animate-pulse rounded bg-secondary" />
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3.5 grid gap-3.5 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,1fr)]">
        <div className="overflow-hidden rounded-[10px] border border-border bg-card">
          <div className="flex gap-3 border-b border-divider-users px-4 py-3">
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-[14px] w-[64px] animate-pulse rounded bg-secondary" />
            ))}
          </div>
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex gap-3 border-b border-divider-users px-4 py-3 last:border-b-0">
              <div className="size-8 animate-pulse rounded-[7px] bg-secondary" />
              <div className="flex-1">
                <div className="h-[12px] w-[60%] animate-pulse rounded bg-secondary" />
                <div className="mt-2 h-[9px] w-[45%] animate-pulse rounded bg-secondary" />
              </div>
            </div>
          ))}
        </div>
        <div className="space-y-3">
          <div className="h-[220px] animate-pulse rounded-[10px] border border-border bg-card" />
          <div className="h-[88px] animate-pulse rounded-[10px] border border-border bg-card" />
        </div>
      </div>
    </div>
  );
}
