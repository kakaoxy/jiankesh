export default function EmployeeSettlementsLoading() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="正在加载员工结算">
      <div className="flex flex-col gap-2">
        <div className="h-4 w-40 animate-pulse rounded-[4px] bg-surface-hover" />
        <div className="h-8 w-56 animate-pulse rounded-[6px] bg-surface-hover" />
        <div className="h-5 w-full max-w-[780px] animate-pulse rounded-[4px] bg-surface-hover" />
      </div>
      <div className="grid grid-cols-1 gap-4 min-[641px]:grid-cols-2 min-[1101px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="h-[142px] animate-pulse rounded-[12px] bg-surface-hover" />
        ))}
      </div>
      <div className="h-[320px] animate-pulse rounded-[12px] bg-surface-hover" />
      <div className="h-[260px] animate-pulse rounded-[12px] bg-surface-hover" />
    </div>
  );
}
