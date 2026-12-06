"use client";

import Link from "next/link";

import { EmptyState } from "@/components/custom/empty-state";
import {
  formatCompanyRates,
  formatDay,
  formatMonthDay,
  formatPolicyValue,
  formatRate,
} from "@/components/custom/banks/bank-utils";
import type { BankRosterItem } from "@/lib/api/banks";

function RateCell({ value }: { value: string | null }) {
  return (
    <span
      className={
        value === null
          ? "text-[13.5px] text-text-faint"
          : "text-[13.5px] font-bold tabular-nums text-foreground"
      }
    >
      {formatRate(value)}
    </span>
  );
}

export function RosterTable({
  items,
  canUpdatePolicy,
  onUpdatePolicy,
  onClearFilters,
}: {
  items: BankRosterItem[];
  canUpdatePolicy: boolean;
  onUpdatePolicy: (branchId: number) => void;
  onClearFilters: () => void;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        variant="table"
        title="没有符合条件的机构"
        description="试试别的银行名，或清除左侧筛选。"
        action={
          <button
            type="button"
            onClick={onClearFilters}
            className="text-[11px] font-semibold text-primary-text hover:underline"
          >
            清除全部筛选
          </button>
        }
      />
    );
  }

  return (
    <div
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
      tabIndex={0}
      role="region"
      aria-label="机构名册表格"
    >
      <table className="w-full min-w-[900px] table-fixed border-collapse" aria-label="机构名册">
        <colgroup>
          <col className="w-[21%]" />
          <col className="w-[5.5%]" />
          <col className="w-[5.5%]" />
          <col className="w-[5.5%]" />
          <col className="w-[12.5%]" />
          <col className="w-[12.5%]" />
          <col className="w-[11.5%]" />
          <col className="w-[6%]" />
          <col className="w-[8.5%]" />
          <col className="w-[11.5%]" />
        </colgroup>
        <thead>
          <tr className="bg-primary/[0.05] text-left text-[9px] font-medium text-primary-text">
            <th scope="col" className="px-3.5 py-2.5">银行 · 机构</th>
            <th scope="col" className="px-2 py-2.5 text-right whitespace-nowrap">对公 ‰</th>
            <th scope="col" className="px-2 py-2.5 text-right whitespace-nowrap">对私 ‰</th>
            <th scope="col" className="px-2 py-2.5 text-right whitespace-nowrap">补贴 ‰</th>
            <th scope="col" className="px-2 py-2.5 whitespace-nowrap">公司结算 ‰</th>
            <th scope="col" className="px-2 py-2.5">阶段政策</th>
            <th scope="col" className="px-2 py-2.5">特别政策</th>
            <th scope="col" className="px-2 py-2.5 text-center">在职</th>
            <th scope="col" className="px-2 py-2.5">执行时间</th>
            <th scope="col" className="px-3.5 py-2.5 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr
              key={item.branch_id}
              className="border-t border-divider-users align-middle hover:bg-surface-raised"
            >
              <td className="px-3.5 py-2.5">
                <Link
                  href={`/banks/${item.branch_id}`}
                  className="group inline-flex max-w-full items-center gap-1.5"
                >
                  <span className="truncate text-[11.5px] font-semibold group-hover:text-primary-text">
                    {item.bank_name}
                  </span>
                  <span className="shrink-0 rounded-[3px] border border-divider-users bg-secondary px-1 py-px text-[8.5px] font-normal text-muted-foreground">
                    {item.branch_name}
                  </span>
                  {item.rate_tier_count > 0 ? (
                    <span
                      title={`按按揭金额分 ${item.rate_tier_count} 档，表格显示各档最高返点`}
                      className="shrink-0 rounded-[3px] border border-primary-border bg-primary-soft px-1 py-px text-[8.5px] font-normal text-primary-text"
                    >
                      分 {item.rate_tier_count} 档
                    </span>
                  ) : null}
                </Link>
                <div className="mt-1 text-[8.5px] tabular-nums text-text-faint">
                  {item.city} · {item.district} · 更新 {formatMonthDay(item.updated_at)}
                </div>
              </td>
              <td className="px-2 py-2.5 text-right"><RateCell value={item.pub_rate} /></td>
              <td className="px-2 py-2.5 text-right"><RateCell value={item.pri_rate} /></td>
              <td className="px-2 py-2.5 text-right"><RateCell value={item.sub_rate} /></td>
              <td className="px-2 py-2.5">
                <span className="text-[10px] tabular-nums text-status-production-foreground">
                  {formatCompanyRates(
                    item.company_pub_rate,
                    item.company_pri_rate,
                    item.company_sub_rate,
                  )}
                </span>
              </td>
              <td className="px-2 py-2.5">
                <p
                  className={
                    item.stage_mode
                      ? "text-[10px] leading-[1.45] font-semibold"
                      : "text-[10px] text-text-faint"
                  }
                >
                  {formatPolicyValue(item.stage_mode, item.stage_value)}
                </p>
                {item.stage_note ? (
                  <p className="mt-0.5 line-clamp-1 text-[8.5px] text-text-faint">
                    {item.stage_note}
                  </p>
                ) : null}
              </td>
              <td className="px-2 py-2.5">
                <p
                  className={
                    item.special_mode
                      ? "text-[10px] leading-[1.45] font-semibold"
                      : "text-[10px] text-text-faint"
                  }
                >
                  {formatPolicyValue(item.special_mode, item.special_value)}
                </p>
                {item.special_note ? (
                  <p className="mt-0.5 line-clamp-1 text-[8.5px] text-text-faint">
                    {item.special_note}
                  </p>
                ) : null}
              </td>
              <td className="px-2 py-2.5 text-center">
                <span
                  className={[
                    "tabular-nums",
                    item.officers_active === 0
                      ? "text-[10px] font-bold text-primary-text"
                      : "text-[10px] text-muted-foreground",
                  ].join(" ")}
                >
                  {item.officers_active}
                </span>
                {item.officers_left > 0 ? (
                  <span className="mt-0.5 block text-[8px] text-text-faint">
                    离职 {item.officers_left}
                  </span>
                ) : null}
              </td>
              <td className="px-2 py-2.5 text-[9px] tabular-nums text-muted-foreground">
                {formatDay(item.effective_from)}
              </td>
              <td className="px-2 py-2.5 text-right">
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-[10.5px]">
                  {canUpdatePolicy ? (
                    <button
                      type="button"
                      onClick={() => onUpdatePolicy(item.branch_id)}
                      className="font-semibold text-primary-text hover:underline"
                    >
                      更新
                    </button>
                  ) : null}
                  <span aria-hidden="true" className="text-text-faint">·</span>
                  <Link
                    href={`/banks/${item.branch_id}`}
                    className="font-semibold text-primary-text hover:underline"
                  >
                    详情
                  </Link>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
