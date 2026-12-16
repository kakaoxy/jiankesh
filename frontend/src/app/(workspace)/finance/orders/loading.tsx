export default function FinanceOrdersLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="正在加载财务订单">
      <div className="h-[92px] w-full animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[1380px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-[142px] animate-pulse rounded-[12px] bg-surface-hover" />
        ))}
      </div>
      <div className="h-[560px] animate-pulse rounded-[12px] bg-surface-hover" />
    </div>
  );
}
