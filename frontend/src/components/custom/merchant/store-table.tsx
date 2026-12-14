"use client";

import Link from "next/link";

import { EmptyState } from "@/components/custom/empty-state";
import { StatusBadge } from "@/components/custom/status-badge";
import type { MerchantStoreResponse } from "@/lib/api/merchant";
import { formatUpdatedAt, storeCode } from "@/components/custom/merchant/merchant-utils";

export function StoreTable({
  items,
  canUpdate,
  busyId,
  onEdit,
  onToggle,
  onClearFilters,
}: {
  items: MerchantStoreResponse[];
  canUpdate: boolean;
  busyId: number | null;
  onEdit: (store: MerchantStoreResponse) => void;
  onToggle: (store: MerchantStoreResponse) => void;
  onClearFilters: () => void;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        variant="table"
        title="没有符合条件的门店"
        description="换个关键词、销售或区域试试。"
        action={
          <button
            type="button"
            onClick={onClearFilters}
            className="text-[13px] font-semibold text-primary-text hover:underline"
          >
            清除筛选
          </button>
        }
      />
    );
  }

  return (
    <div className="overflow-x-auto" tabIndex={0} aria-label="门店名册表格，可横向滚动">
      <table className="w-full min-w-[1120px] table-fixed border-collapse" aria-label="门店名册">
        <colgroup>
          <col className="w-[20%]" />
          <col className="w-[10%]" />
          <col className="w-[13%]" />
          <col className="w-[16%]" />
          <col className="w-[10%]" />
          <col className="w-[8%]" />
          <col className="w-[8%]" />
          <col className="w-[15%]" />
        </colgroup>
        <thead>
          <tr className="bg-primary-soft/40 text-left text-[12px] font-medium text-primary-text/80">
            <th scope="col" className="px-3.5 py-2">门店</th>
            <th scope="col" className="px-2 py-2">销售</th>
            <th scope="col" className="px-2 py-2">区域</th>
            <th scope="col" className="px-2 py-2">地址</th>
            <th scope="col" className="px-2 py-2">经纪人</th>
            <th scope="col" className="px-2 py-2">状态</th>
            <th scope="col" className="px-2 py-2">更新</th>
            <th scope="col" className="px-3.5 py-2 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((store) => {
            const missing = store.agent_active === 0;
            return (
              <tr key={store.id} className="border-t border-divider-users hover:bg-surface-raised">
                <td className="px-3.5 py-2.5">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={[
                        "flex size-[24px] shrink-0 items-center justify-center rounded-[6px] text-[12px] font-bold",
                        store.status === "active"
                          ? "bg-primary-soft-strong text-primary-text"
                          : "bg-secondary text-text-faint",
                      ].join(" ")}
                    >
                      {store.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/merchant/stores/${store.id}`}
                        className="block truncate text-[13px] font-semibold text-foreground hover:text-primary-text"
                      >
                        {store.name}
                      </Link>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[12px] tabular-nums text-text-faint">
                        <span>{storeCode(store.id)}</span>
                        {store.company ? (
                          <span className="max-w-[110px] truncate">{store.company}</span>
                        ) : null}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-2 py-2.5">
                  <p className="truncate text-[13px] font-medium">{store.owner_name}</p>
                  <p className="text-[12px] text-text-faint">归属销售</p>
                </td>
                <td className="px-2 py-2.5">
                  <p className="truncate text-[13px]" title={store.district ?? undefined}>
                    {store.district ?? "—"}
                  </p>
                  <p className="truncate text-[12px] text-text-faint" title={store.area ?? undefined}>
                    {store.area ?? "未填商圈"}
                  </p>
                </td>
                <td className="px-2 py-2.5">
                  <p className="truncate text-[12px] text-muted-foreground" title={store.address ?? undefined}>
                    {store.address ?? "—"}
                  </p>
                </td>
                <td className="px-2 py-2.5">
                  <p className="text-[13px] tabular-nums">
                    启用 {store.agent_active} / {store.agent_total}
                  </p>
                  {missing ? (
                    <span className="mt-0.5 inline-flex rounded-full bg-primary-soft px-1.5 py-px text-[12px] font-semibold text-primary-text">
                      待补经纪人
                    </span>
                  ) : store.agent_disabled > 0 ? (
                    <p className="text-[12px] text-text-faint">停用 {store.agent_disabled}</p>
                  ) : null}
                </td>
                <td className="px-2 py-2.5">
                  <StatusBadge status={store.status} />
                </td>
                <td className="px-2 py-2.5 text-[12px] tabular-nums text-muted-foreground">
                  {formatUpdatedAt(store.updated_at)}
                </td>
                <td className="px-3.5 py-2.5">
                  <div className="flex items-center justify-end gap-2.5 text-[12px] font-semibold">
                    <Link
                      href={`/merchant/stores/${store.id}`}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      详情
                    </Link>
                    {canUpdate ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(store)}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggle(store)}
                          disabled={busyId === store.id}
                          className="text-muted-foreground hover:text-primary-text disabled:opacity-50"
                        >
                          {store.status === "active" ? "停用" : "启用"}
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
