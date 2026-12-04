"use client";

import Link from "next/link";

import { EmptyState } from "@/components/custom/empty-state";
import { StatusBadge } from "@/components/custom/status-badge";
import type { MerchantAgentResponse } from "@/lib/api/merchant";
import { formatUpdatedAt } from "@/components/custom/merchant/merchant-utils";

export function AgentTable({
  items,
  canUpdate,
  busyId,
  compact = false,
  onEdit,
  onToggle,
  onClearFilters,
}: {
  items: MerchantAgentResponse[];
  canUpdate: boolean;
  busyId: number | null;
  compact?: boolean;
  onEdit: (agent: MerchantAgentResponse) => void;
  onToggle: (agent: MerchantAgentResponse) => void;
  onClearFilters: () => void;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        variant="table"
        title="没有符合条件的经纪人"
        description="换个姓名、手机号或门店试试。"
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
    <div className="overflow-x-auto" tabIndex={0} aria-label="经纪人名册表格，可横向滚动">
      <table
        className={`w-full table-fixed border-collapse ${compact ? "min-w-[760px]" : "min-w-[1020px]"}`}
        aria-label="经纪人名册"
      >
        <colgroup>
          <col className={compact ? "w-[22%]" : "w-[17%]"} />
          <col className={compact ? "w-[15%]" : "w-[13%]"} />
          {compact ? null : (
            <>
              <col className="w-[19%]" />
              <col className="w-[10%]" />
            </>
          )}
          <col className={compact ? "w-[10%]" : "w-[8%]"} />
          <col className={compact ? "w-[18%]" : "w-[13%]"} />
          <col className={compact ? "w-[12%]" : "w-[9%]"} />
          <col className={compact ? "w-[23%]" : "w-[11%]"} />
        </colgroup>
        <thead>
          <tr className="bg-primary-soft/40 text-left text-[9px] font-medium text-primary-text/80">
            <th scope="col" className="px-3.5 py-2">经纪人</th>
            <th scope="col" className="px-2 py-2">手机号</th>
            {compact ? null : (
              <>
                <th scope="col" className="px-2 py-2">门店</th>
                <th scope="col" className="px-2 py-2">销售</th>
              </>
            )}
            <th scope="col" className="px-2 py-2">状态</th>
            <th scope="col" className="px-2 py-2">备注</th>
            <th scope="col" className="px-2 py-2">更新</th>
            <th scope="col" className="px-3.5 py-2 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((agent) => {
            const active = agent.status === "active";
            return (
              <tr key={agent.id} className="border-t border-divider-users hover:bg-surface-raised">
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
                      {agent.name.slice(0, 1)}
                    </span>
                    <span className="truncate text-[12px] font-semibold">{agent.name}</span>
                  </div>
                </td>
                <td className="px-2 py-2.5">
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    {agent.phone ?? "—"}
                  </span>
                </td>
                {compact ? null : (
                  <>
                    <td className="px-2 py-2.5">
                      <Link
                        href={`/merchant/stores/${agent.store_id}`}
                        className="block truncate text-[11px] text-foreground hover:text-primary-text"
                        title={agent.store_name}
                      >
                        {agent.store_name}
                      </Link>
                      {agent.store_status === "disabled" ? (
                        <p className="text-[9px] text-primary-text">门店已停用</p>
                      ) : null}
                    </td>
                    <td className="px-2 py-2.5">
                      <p className="truncate text-[11px]">{agent.owner_name}</p>
                    </td>
                  </>
                )}
                <td className="px-2 py-2.5">
                  <StatusBadge status={agent.status} />
                </td>
                <td className="px-2 py-2.5">
                  <p className="truncate text-[9.5px] text-muted-foreground" title={agent.remark ?? undefined}>
                    {agent.remark ?? "—"}
                  </p>
                </td>
                <td className="px-2 py-2.5 text-[10px] tabular-nums text-muted-foreground">
                  {formatUpdatedAt(agent.updated_at)}
                </td>
                <td className="px-3.5 py-2.5">
                  <div className="flex items-center justify-end gap-2.5 text-[10px] font-semibold">
                    {canUpdate ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(agent)}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggle(agent)}
                          disabled={busyId === agent.id}
                          className="text-muted-foreground hover:text-primary-text disabled:opacity-50"
                        >
                          {active ? "停用" : "启用"}
                        </button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
