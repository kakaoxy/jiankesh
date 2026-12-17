"use client";

import { useRef, type KeyboardEvent } from "react";
import { Search } from "lucide-react";

import {
  FinanceSelect,
  FINANCE_INPUT_CLASS,
} from "@/components/custom/finance/finance-ui";
import type {
  FinanceAdvanceFilter,
  FinanceBankOption,
  FinanceCostFilter,
  FinanceOrderTab,
  FinanceOrderTabItem,
  FinanceRiskFilter,
} from "@/lib/api/finance";

export const FALLBACK_TABS: FinanceOrderTabItem[] = [
  { key: "all", label: "全部", count: 0 },
  { key: "wait_disburse", label: "待放款", count: 0 },
  { key: "todo", label: "待结算", count: 0 },
  { key: "partial", label: "部分结算", count: 0 },
  { key: "done", label: "已结清", count: 0 },
];

/** 页签受控内容区（orders-list-client.tsx）的固定 id，供 tab 的 aria-controls 与 tabpanel 对齐。 */
export const ORDERS_LIST_PANEL_ID = "orders-list-panel";

const RISK_OPTIONS: { value: FinanceRiskFilter; label: string }[] = [
  { value: "all", label: "全部提醒状态" },
  { value: "over", label: "有逾期" },
  { value: "soon", label: "7 天内到期" },
  { value: "clear", label: "无临期 / 逾期" },
];

const COST_OPTIONS: { value: FinanceCostFilter; label: string }[] = [
  { value: "all", label: "成本：全部" },
  { value: "has", label: "成本：有成本" },
  { value: "none", label: "成本：无成本" },
];

const ADVANCE_OPTIONS: { value: FinanceAdvanceFilter; label: string }[] = [
  { value: "all", label: "垫付补贴：全部" },
  { value: "marked", label: "垫付补贴：已标记" },
  { value: "unmarked", label: "垫付补贴：未标记" },
];

export function OrdersTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: FinanceOrderTabItem[];
  active: FinanceOrderTab;
  onChange: (tab: FinanceOrderTab) => void;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    if (next === null) return;
    event.preventDefault();
    onChange(tabs[next].key);
    tabRefs.current[next]?.focus();
  }

  return (
    <div
      className="mt-3 flex items-center gap-1 overflow-x-auto border-b border-border px-6"
      role="tablist"
      aria-label="按结算状态筛选"
    >
      {tabs.map((tab, index) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`orders-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={ORDERS_LIST_PANEL_ID}
            tabIndex={selected ? 0 : -1}
            onKeyDown={(event) => handleKeyDown(event, index)}
            onClick={() => onChange(tab.key)}
            className={[
              "inline-flex h-[46px] shrink-0 items-center gap-1.5 rounded-t-[4px] border-b-2 px-3 text-[14px] leading-5 whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary-focus",
              selected
                ? "border-primary font-semibold text-primary-text"
                : "border-transparent font-medium text-muted-foreground hover:text-foreground",
            ].join(" ")}
          >
            {tab.label}
            <span
              className={[
                "rounded-full px-1.5 text-[12px] leading-[18px] font-medium tabular-nums",
                selected
                  ? "bg-primary-soft text-primary-text"
                  : "bg-surface text-muted-foreground",
              ].join(" ")}
            >
              {tab.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function OrdersFilters({
  qInput,
  onQInputChange,
  onSearchSubmit,
  bankId,
  onBankChange,
  bankOptions,
  risk,
  onRiskChange,
  cost,
  onCostChange,
  advance,
  onAdvanceChange,
  filterSummary,
  busy,
}: {
  qInput: string;
  onQInputChange: (value: string) => void;
  onSearchSubmit: () => void;
  bankId: string;
  onBankChange: (value: string) => void;
  bankOptions: FinanceBankOption[];
  risk: FinanceRiskFilter;
  onRiskChange: (value: FinanceRiskFilter) => void;
  cost: FinanceCostFilter;
  onCostChange: (value: FinanceCostFilter) => void;
  advance: FinanceAdvanceFilter;
  onAdvanceChange: (value: FinanceAdvanceFilter) => void;
  filterSummary: string;
  busy?: boolean;
}) {
  const bankSelectOptions = [
    { value: "all", label: "全部签单机构" },
    ...bankOptions.map((bank) => ({ value: String(bank.bank_id), label: bank.bank_name })),
  ];

  return (
    <div
      className="flex flex-wrap items-center gap-2.5 border-b border-divider-soft px-6 py-3"
      aria-busy={busy ? "true" : undefined}
    >
      <label className="relative inline-flex w-full min-w-0 items-center min-[641px]:w-[250px]">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
        />
        <input
          type="search"
          aria-label="搜索财务订单"
          placeholder="搜索订单号、客户或销售"
          maxLength={64}
          value={qInput}
          onChange={(event) => onQInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onSearchSubmit();
            }
          }}
          className={`${FINANCE_INPUT_CLASS} w-full pl-8`}
        />
      </label>
      <FinanceSelect
        ariaLabel="按签单机构筛选"
        value={bankId}
        onChange={onBankChange}
        options={bankSelectOptions}
        className="[&_select]:min-w-[132px]"
      />
      <FinanceSelect
        ariaLabel="按提醒状态筛选"
        value={risk}
        onChange={(value) => onRiskChange(value as FinanceRiskFilter)}
        options={RISK_OPTIONS}
        className="[&_select]:min-w-[136px]"
      />
      <FinanceSelect
        ariaLabel="按是否有成本筛选"
        value={cost}
        onChange={(value) => onCostChange(value as FinanceCostFilter)}
        options={COST_OPTIONS}
        className="[&_select]:min-w-[124px]"
      />
      <FinanceSelect
        ariaLabel="按垫付补贴标记筛选"
        value={advance}
        onChange={(value) => onAdvanceChange(value as FinanceAdvanceFilter)}
        options={ADVANCE_OPTIONS}
        className="[&_select]:min-w-[138px]"
      />
      <span className="ml-auto text-[12px] leading-[18px] text-muted-foreground">
        {filterSummary}
      </span>
    </div>
  );
}
