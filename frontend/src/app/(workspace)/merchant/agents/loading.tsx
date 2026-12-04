export default function Loading() {
  return (
    <div className="flex animate-pulse flex-col gap-3.5" aria-busy="true" aria-label="经纪人名册加载中">
      <div className="h-12 w-64 rounded-[6px] bg-surface" />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[10px] border border-border bg-border sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="h-[64px] bg-card" />
        ))}
      </div>
      <div className="h-[440px] rounded-[10px] border border-border bg-card" />
    </div>
  );
}
