export default function Loading() {
  return (
    <div className="flex animate-pulse flex-col gap-3.5" aria-busy="true" aria-label="门店详情加载中">
      <div className="h-4 w-24 rounded-[4px] bg-surface" />
      <div className="h-12 w-64 rounded-[6px] bg-surface" />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[10px] border border-border bg-border sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-[64px] bg-card" />
        ))}
      </div>
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="h-[260px] rounded-[10px] border border-border bg-card" />
        <div className="h-[260px] rounded-[10px] border border-border bg-card" />
      </div>
      <div className="h-[320px] rounded-[10px] border border-border bg-card" />
    </div>
  );
}
