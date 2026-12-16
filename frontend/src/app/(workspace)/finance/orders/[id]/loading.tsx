export default function FinanceOrderDetailLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="正在加载财务订单详情">
      <div className="flex flex-col gap-2">
        <div className="h-4 w-32 animate-pulse rounded-[4px] bg-surface-hover" />
        <div className="h-8 w-64 animate-pulse rounded-[6px] bg-surface-hover" />
        <div className="h-5 w-full max-w-[720px] animate-pulse rounded-[4px] bg-surface-hover" />
      </div>
      <div className="h-[88px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="h-[260px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="grid grid-cols-1 gap-4 min-[1101px]:grid-cols-2">
        <div className="h-[520px] animate-pulse rounded-[12px] bg-surface-hover" />
        <div className="h-[520px] animate-pulse rounded-[12px] bg-surface-hover" />
      </div>
      <div className="h-[96px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="h-[300px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="h-[240px] animate-pulse rounded-[12px] bg-surface-hover" />
    </div>
  );
}
