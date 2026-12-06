"use client";

import { Building2 } from "lucide-react";

import type { BankRosterItem } from "@/lib/api/banks";
import {
  formatCompanyRates,
  formatMonthDay,
  formatRate,
} from "@/components/custom/banks/bank-utils";

function rateText(item: BankRosterItem): string {
  const hasEmployee = item.pub_rate !== null || item.pri_rate !== null || item.sub_rate !== null;
  const hasCompany =
    item.company_pub_rate !== null ||
    item.company_pri_rate !== null ||
    item.company_sub_rate !== null;
  if (!hasEmployee && !hasCompany) {
    return item.stage_mode || item.special_mode ? "仅阶段/特别政策" : "暂未设置口径";
  }
  const parts = [
    hasEmployee ? `员工 对公 ${formatRate(item.pub_rate)}` : null,
    hasEmployee ? `对私 ${formatRate(item.pri_rate)}` : null,
    hasCompany
      ? `公司 ${formatCompanyRates(
          item.company_pub_rate,
          item.company_pri_rate,
          item.company_sub_rate,
        )}`
      : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

export function InstitutionRail({
  items,
  selectedBranchId,
  onSelect,
  onCreateBank,
  onCreateBranch,
}: {
  items: BankRosterItem[];
  selectedBranchId: number | null;
  onSelect: (branchId: number | null) => void;
  onCreateBank?: () => void;
  onCreateBranch?: () => void;
}) {
  return (
    <aside
      aria-label="银行筛选"
      className="flex flex-col overflow-hidden rounded-[10px] border border-border bg-card"
    >
      <div className="flex items-center gap-2 border-b border-divider-users px-3.5 py-3">
        <h2 className="text-[12px] font-bold">机构列表</h2>
        <span className="text-[9px] text-text-faint">按银行归类</span>
        <span className="ml-auto rounded-full bg-secondary px-1.5 py-px text-[9px] tabular-nums text-muted-foreground">
          {items.length}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-[5px] overflow-y-auto p-2">
        {items.map((item) => {
          const active = selectedBranchId === item.branch_id;
          return (
            <button
              key={item.branch_id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(active ? null : item.branch_id)}
              className={[
                "flex w-full items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus",
                active
                  ? "border-primary-border bg-primary-soft"
                  : "border-transparent hover:border-divider-users hover:bg-surface-raised",
              ].join(" ")}
            >
              <span
                aria-hidden="true"
                className={[
                  "flex size-7 shrink-0 items-center justify-center rounded-[7px] border font-mono text-[10px] font-bold",
                  active
                    ? "border-primary-border bg-primary-soft-strong text-primary-text"
                    : "border-border bg-secondary text-muted-foreground",
                ].join(" ")}
              >
                {item.bank_short_name.slice(0, 1)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[11.5px] font-semibold">{item.bank_name}</span>
                  <span className="shrink-0 rounded-[3px] bg-secondary px-1 py-px text-[8.5px] text-muted-foreground">
                    {item.branch_name}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[9px] tabular-nums text-muted-foreground">
                  {rateText(item)}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span
                  className={[
                    "text-[9.5px] tabular-nums",
                    item.officers_active === 0
                      ? "font-bold text-primary-text"
                      : "text-muted-foreground",
                  ].join(" ")}
                >
                  {item.officers_active} 人
                </span>
                <span className="text-[8.5px] tabular-nums text-text-faint">
                  {formatMonthDay(item.updated_at)}
                </span>
              </span>
            </button>
          );
        })}
        {items.length === 0 ? (
          <p className="px-2 py-6 text-center text-[10.5px] text-muted-foreground">
            暂无合作机构
          </p>
        ) : null}
      </div>
      <div className="border-t border-divider-users px-3.5 py-2.5">
        <div className="flex items-center gap-1.5 text-[9px] text-text-faint">
          <Building2 aria-hidden="true" className="size-3" />
          <span>点击机构筛选右侧名册</span>
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="ml-auto text-[10.5px] font-semibold text-primary-text hover:underline focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            全部
          </button>
        </div>
        {onCreateBank || onCreateBranch ? (
          <div className="mt-1 flex items-center gap-3 text-[9.5px]">
            {onCreateBranch ? (
              <button
                type="button"
                onClick={onCreateBranch}
                className="font-semibold text-primary-text hover:underline"
              >
                ＋ 新建机构
              </button>
            ) : null}
            {onCreateBank ? (
              <button
                type="button"
                onClick={onCreateBank}
                className="font-semibold text-primary-text hover:underline"
              >
                ＋ 新建银行
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
