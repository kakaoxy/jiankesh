import type { BankRosterItem } from "@/lib/api/banks";

/** 机构覆盖：9 格，0 在职的机构整卡标红，与服务端名册同源。 */
export function CoverageGrid({ items }: { items: BankRosterItem[] }) {
  return (
    <section aria-labelledby="coverage-title">
      <div className="mb-2 flex items-baseline gap-2">
        <h2 id="coverage-title" className="text-[12px] font-bold">
          机构覆盖
        </h2>
        <span className="text-[9.5px] text-text-faint">
          每个合作机构是否已有在职信贷员；0 人机构无法参与报单
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2.5 max-[960px]:grid-cols-2 max-[640px]:grid-cols-1">
        {items.map((item) => {
          const empty = item.officers_active === 0;
          return (
            <div
              key={item.branch_id}
              className={[
                "flex items-center gap-2.5 rounded-[8px] border px-3 py-2.5",
                empty
                  ? "border-primary-border bg-primary-soft"
                  : "border-divider-users bg-card",
              ].join(" ")}
            >
              <span
                aria-hidden="true"
                className={[
                  "size-2 shrink-0 rounded-full",
                  empty ? "bg-primary" : "bg-[#00c758]",
                ].join(" ")}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[10.5px] font-semibold">{item.bank_name}</span>
                  <span className="shrink-0 rounded-[3px] bg-secondary px-1 py-px text-[8px] text-muted-foreground">
                    {item.branch_name}
                  </span>
                </div>
                <p className="mt-0.5 text-[9px] text-text-faint">
                  在职 {item.officers_active} · 离职 {item.officers_left}
                  {item.officers_left === 0 ? " · 无离职" : ""}
                </p>
              </div>
              <span
                className={[
                  "shrink-0 text-[11px] font-bold tabular-nums",
                  empty ? "text-primary-text" : "text-foreground",
                ].join(" ")}
              >
                {item.officers_active} 人
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
