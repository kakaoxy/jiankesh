"use client";

import { useState } from "react";
import { Info, LoaderCircle } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { FinanceDrawer } from "@/components/custom/finance/finance-ui";
import {
  FINANCE_EXPORT_COL_COUNT,
  FINANCE_EXPORT_GROUPS,
} from "@/components/custom/finance/order-shared";
import type { FinanceExportScope } from "@/lib/api/finance";

export type ExportScope = FinanceExportScope;

export function OrdersExportDrawer({
  open,
  onOpenChange,
  filteredCount,
  selectedCount,
  activeFilters,
  exportDate,
  busy,
  onExport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filteredCount: number;
  selectedCount: number;
  activeFilters: number;
  exportDate: string;
  busy: boolean;
  onExport: (scope: ExportScope) => void;
}) {
  // 抽屉由父组件在打开时挂载：默认范围在挂载时确定（有勾选默认已勾选，否则当前筛选）。
  const [scope, setScope] = useState<ExportScope>(() =>
    selectedCount > 0 ? "selected" : "filtered",
  );

  const selectedDisabled = selectedCount === 0;
  const effectiveScope: ExportScope =
    scope === "selected" && !selectedDisabled ? "selected" : "filtered";
  const exportCount = effectiveScope === "selected" ? selectedCount : filteredCount;
  const dateCompact = exportDate.replaceAll("-", "");
  const filename =
    effectiveScope === "selected"
      ? `财务订单_已选${selectedCount}单_${dateCompact}.xlsx`
      : `财务订单_${dateCompact}.xlsx`;

  return (
    <FinanceDrawer
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
      title="导出财务订单"
      description="生成 Excel 工作簿（.xlsx），用于银行对账与内部核对。每张财务订单一行的汇总表，固定列、不按分页拆表。"
      submitting={busy}
      footer={
        <>
          <ActionButton
            variant="secondary"
            size="md"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            取消
          </ActionButton>
          <ActionButton
            size="md"
            onClick={() => onExport(effectiveScope)}
            disabled={busy || exportCount === 0}
          >
            {busy ? (
              <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            ) : null}
            {busy ? "导出中…" : `导出 Excel · ${exportCount} 张`}
          </ActionButton>
        </>
      }
    >
      <section className="flex flex-col gap-2" aria-label="导出范围">
        <div className="flex items-center justify-between gap-3">
          <h3 className="m-0 text-[14px] leading-5 font-bold text-foreground">导出范围</h3>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            按订单当前口径导出
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2" role="radiogroup" aria-label="导出范围">
          <label
            className={[
              "flex cursor-pointer items-start gap-2.5 rounded-[8px] border px-3.5 py-3 transition-colors",
              effectiveScope === "filtered"
                ? "border-primary-border bg-primary-soft"
                : "border-border bg-card hover:border-border-hover",
            ].join(" ")}
          >
            <input
              type="radio"
              name="finance-export-scope"
              className="mt-[3px] size-4 accent-primary"
              checked={effectiveScope === "filtered"}
              disabled={busy}
              onChange={() => setScope("filtered")}
            />
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
                当前筛选结果 · {filteredCount} 张
              </b>
              <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
                {activeFilters > 0
                  ? `按当前筛选条件导出全部结果，不受当前分页限制 · 已筛选 ${activeFilters} 项`
                  : "按当前筛选条件导出全部结果，不受当前分页限制 · 当前为全部订单"}
              </span>
            </span>
          </label>
          <label
            className={[
              "flex items-start gap-2.5 rounded-[8px] border px-3.5 py-3 transition-colors",
              selectedDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
              effectiveScope === "selected"
                ? "border-primary-border bg-primary-soft"
                : "border-border bg-card hover:border-border-hover",
            ].join(" ")}
          >
            <input
              type="radio"
              name="finance-export-scope"
              className="mt-[3px] size-4 accent-primary"
              checked={effectiveScope === "selected"}
              disabled={selectedDisabled || busy}
              onChange={() => setScope("selected")}
            />
            <span className="min-w-0 flex-1">
              <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
                已勾选订单 · {selectedCount} 张
              </b>
              <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
                {selectedDisabled
                  ? "先勾选订单后再导出已勾选范围"
                  : "仅导出本次勾选的订单，与当前筛选无关"}
              </span>
            </span>
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-[8px] border border-border bg-surface-raised px-4 py-3">
        <div className="min-w-0">
          <b className="block text-[14px] leading-5 font-semibold text-foreground">
            本次导出 {exportCount} 张财务订单
          </b>
          <span className="mt-0.5 block text-[12px] leading-[18px] text-muted-foreground">
            状态、积分、到期日取导出时点的订单数据
          </span>
        </div>
        <div className="shrink-0 text-right">
          <span className="block text-[12px] leading-[18px] text-muted-foreground">文件名</span>
          <span className="mt-0.5 block max-w-[260px] font-mono text-[13px] leading-[18px] break-all text-foreground">
            {filename}
          </span>
        </div>
      </div>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="m-0 text-[14px] leading-5 font-bold text-foreground">
            导出字段 · 固定 {FINANCE_EXPORT_COL_COUNT} 列
          </h3>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            含成本金额与成本备注
          </span>
        </div>
        <div className="flex flex-col gap-2.5">
          {FINANCE_EXPORT_GROUPS.map((group) => (
            <div
              key={group.name}
              className="rounded-[8px] border border-border bg-card px-3 py-2.5"
            >
              <b className="block text-[12px] leading-[18px] font-semibold text-foreground">
                {group.name}
              </b>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {group.cols.map((col) => (
                  <span
                    key={col}
                    className={[
                      "inline-flex items-center rounded-[4px] border px-1.5 py-0.5 text-[12px] leading-[18px]",
                      "cost" in group && group.cost
                        ? "border-pill-amber-ink/25 bg-pill-amber text-pill-amber-ink"
                        : "border-border bg-surface-raised text-muted-foreground",
                    ].join(" ")}
                  >
                    {col}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="flex items-start gap-2 rounded-[8px] border border-border bg-surface-raised px-3.5 py-3 text-[12px] leading-[18px] text-muted-foreground">
        <Info aria-hidden="true" className="mt-[2px] size-4 shrink-0 text-primary-text" />
        <p className="m-0">
          <b className="font-semibold text-foreground">积分与金额口径：</b>
          对银行应收、对员工应付各列以 积分 列示（1 元 = 1 积分，数值不变，保留 2 位小数）；
          放款商贷额以万元列示，成本金额仍以元列示。成本金额与成本备注取自签单确认「政策与成本」，
          仅随订单导出显示，不计入本单对银行应收 / 对员工应付，也不冲减余额。日期为 YYYY-MM-DD；
          待放款订单的应收应付为签单预估、到期日留空。导出范围遵循当前账号在财务订单的数据权限；
          「已勾选订单」仅导出勾选行，不受当前筛选影响。
        </p>
      </div>
    </FinanceDrawer>
  );
}
