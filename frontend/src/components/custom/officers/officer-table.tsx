"use client";

import { EmptyState } from "@/components/custom/empty-state";
import { formatMonthDay, formatPhone } from "@/components/custom/banks/bank-utils";
import type { LoanOfficerResponse } from "@/lib/api/loan-officers";

export function OfficerTable({
  items,
  canEdit,
  onEdit,
  onClearFilters,
}: {
  items: LoanOfficerResponse[];
  canEdit: boolean;
  onEdit: (officer: LoanOfficerResponse) => void;
  onClearFilters: () => void;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        variant="table"
        title="没有符合条件的信贷员"
        description="换个姓名、电话或机构试试。"
        action={
          <button
            type="button"
            onClick={onClearFilters}
            className="text-[11px] font-semibold text-primary-text hover:underline"
          >
            清除筛选
          </button>
        }
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] table-fixed border-collapse" aria-label="信贷员名册">
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[20%]" />
          <col className="w-[17%]" />
          <col className="w-[20%]" />
          <col className="w-[8%]" />
          <col className="w-[8%]" />
          <col className="w-[7%]" />
        </colgroup>
        <thead>
          <tr className="text-left text-[9px] font-medium text-text-faint">
            <th scope="col" className="px-3.5 py-2">姓名</th>
            <th scope="col" className="px-2 py-2">银行 · 机构</th>
            <th scope="col" className="px-2 py-2">联系电话</th>
            <th scope="col" className="px-2 py-2">其他联系方式</th>
            <th scope="col" className="px-2 py-2">状态</th>
            <th scope="col" className="px-2 py-2">更新</th>
            <th scope="col" className="px-3.5 py-2 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((officer) => {
            const active = officer.status === "active";
            return (
              <tr
                key={officer.id}
                className="border-t border-divider-users hover:bg-surface-raised"
              >
                <td className="px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={[
                        "flex size-[22px] shrink-0 items-center justify-center rounded-full text-[9px] font-bold",
                        active
                          ? "bg-primary-soft-strong text-primary-text"
                          : "bg-secondary text-text-faint",
                      ].join(" ")}
                    >
                      {officer.name.slice(0, 1)}
                    </span>
                    <span className="truncate text-[11px] font-semibold">{officer.name}</span>
                  </div>
                </td>
                <td className="px-2 py-2.5">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[10px]">{officer.bank_name}</span>
                    <span className="shrink-0 rounded-[3px] border border-divider-users bg-secondary px-1 py-px text-[8px] text-muted-foreground">
                      {officer.branch_name}
                    </span>
                  </div>
                  {officer.leave_date ? (
                    <div className="mt-0.5 text-[8.5px] text-text-faint">
                      离职日 {officer.leave_date}
                    </div>
                  ) : null}
                </td>
                <td className="px-2 py-2.5 text-[10px] tabular-nums text-foreground">
                  {formatPhone(officer.phone)}
                </td>
                <td className="px-2 py-2.5">
                  <span className="line-clamp-1 text-[10px] text-muted-foreground">
                    {officer.other_contact || "—"}
                  </span>
                </td>
                <td className="px-2 py-2.5">
                  <span
                    className={[
                      "inline-flex rounded-[3px] px-1.5 py-px text-[9px]",
                      active
                        ? "bg-status-production text-status-production-foreground"
                        : "bg-secondary text-muted-foreground",
                    ].join(" ")}
                  >
                    {active ? "在职" : "离职"}
                  </span>
                </td>
                <td className="px-2 py-2.5 text-[9px] tabular-nums text-text-faint">
                  {formatMonthDay(officer.updated_at)}
                </td>
                <td className="px-3.5 py-2.5 text-right">
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => onEdit(officer)}
                      className="text-[10.5px] font-semibold text-primary-text hover:underline"
                    >
                      编辑
                    </button>
                  ) : (
                    <span className="text-[10.5px] text-text-faint">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
