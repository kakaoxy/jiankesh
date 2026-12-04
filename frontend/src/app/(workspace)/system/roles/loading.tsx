// 首屏取数期间的骨架：保留标题、角色列表与右侧详情的结构，避免整页白屏（04-角色与权限.md §3.10）。
export default function RolesLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="sr-only">正在加载角色与权限</span>

      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="mb-2 h-[10px] w-[168px] animate-pulse rounded bg-secondary" />
          <div className="h-[31px] w-[128px] animate-pulse rounded bg-secondary" />
          <div className="mt-[9px] h-[13px] w-[420px] max-w-full animate-pulse rounded bg-secondary" />
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-1">
          <div className="h-9 w-[104px] animate-pulse rounded-[6px] bg-secondary" />
          <div className="h-9 w-[104px] animate-pulse rounded-[6px] bg-secondary" />
        </div>
      </div>

      <div className="role-layout mt-5">
        <section className="overflow-hidden rounded-[12px] border border-border bg-card shadow-subtle">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="flex h-[64px] items-center gap-3 border-b border-divider-soft px-4 last:border-b-0"
            >
              <span className="size-8 animate-pulse rounded-[8px] bg-secondary" />
              <span className="flex-1">
                <span className="block h-[12px] w-[120px] animate-pulse rounded bg-secondary" />
                <span className="mt-[6px] block h-[10px] w-[88px] animate-pulse rounded bg-secondary" />
              </span>
            </div>
          ))}
        </section>

        <section className="min-w-0 overflow-hidden rounded-[12px] border border-border bg-card shadow-subtle">
          <div className="px-5 pt-[18px]">
            <div className="h-[24px] w-[160px] animate-pulse rounded bg-secondary" />
            <div className="mt-3 h-[11px] w-[280px] max-w-full animate-pulse rounded bg-secondary" />
            <div className="mt-4 flex gap-5">
              {[0, 1, 2].map((index) => (
                <span key={index} className="h-[11px] w-[64px] animate-pulse rounded bg-secondary" />
              ))}
            </div>
          </div>

          <div className="mt-4 border-t border-divider-soft">
            {[0, 1, 2, 3, 4, 5].map((index) => (
              <div
                key={index}
                className="flex h-[44px] items-center gap-3 border-b border-divider-soft px-5 last:border-b-0"
              >
                <span className="h-[11px] flex-1 animate-pulse rounded bg-secondary" />
                {[0, 1, 2, 3].map((cell) => (
                  <span key={cell} className="size-[14px] animate-pulse rounded bg-secondary" />
                ))}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-divider-soft px-5 py-3">
            <div className="h-[11px] w-[180px] animate-pulse rounded bg-secondary" />
            <div className="h-[34px] w-[96px] animate-pulse rounded-[6px] bg-secondary" />
          </div>
        </section>
      </div>
    </div>
  );
}
