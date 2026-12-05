"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Info,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";

import { SearchInput, Select } from "@/components/custom/form-controls";
import { OrderScreenHeader } from "@/components/custom/orders/order-ui";
import { OrdersTable, PAGE_SIZE } from "@/components/custom/orders/orders-table";
import { cn } from "@/lib/utils";
import { totalApproved } from "@/lib/orders/presentation";
import { useOrderStore } from "@/lib/orders/store";
import type { OrderStage } from "@/lib/orders/types";

type TabKey = "all" | OrderStage;
type TabDef = { key: TabKey; label: string };

const TABS: TabDef[] = [
  { key: "all", label: "全部" },
  { key: "dispatch", label: "待派单" },
  { key: "sign", label: "待签单确认" },
  { key: "approval", label: "贷款合同审批通过" },
  { key: "disbursed", label: "已放款" },
  { key: "done", label: "已完结" },
  { key: "cancelled", label: "已取消" },
];

function normalizeTab(raw: string | undefined): TabKey {
  if (raw === "pending") return "dispatch";
  return TABS.some((tab) => tab.key === raw) ? (raw as TabKey) : "all";
}






export function OrdersBoard({ initialTab = "all" }: { initialTab?: string }) {
  const { orders, refresh } = useOrderStore();
  const [tab, setTab] = useState<TabKey>(normalizeTab(initialTab));
  const [keyword, setKeyword] = useState("");
  const [bank, setBank] = useState("all");
  const [owner, setOwner] = useState("all");
  const [assignedOnly, setAssignedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [noticeVisible, setNoticeVisible] = useState(true);
  const [confirmOnly, setConfirmOnly] = useState(false);

  const counts = useMemo(() => {
    const byStage = (stage: OrderStage) => orders.filter((order) => order.stage === stage).length;
    return {
      all: orders.length,
      dispatch: byStage("dispatch"),
      sign: byStage("sign"),
      approval: byStage("approval"),
      disbursed: byStage("disbursed"),
      done: byStage("done"),
      cancelled: byStage("cancelled"),
    } satisfies Record<TabKey, number>;
  }, [orders]);

  const pendingConfirm = orders.filter(
    (order) =>
      (order.stage === "approval" || order.stage === "disbursed") &&
      order.businessConfirm === "pending",
  ).length;
  const rejectedCount = orders.filter(
    (order) =>
      (order.stage === "approval" || order.stage === "disbursed") &&
      order.businessConfirm === "rejected",
  ).length;
  const signedTotal = totalApproved(orders);
  const earliestDispatch = orders
    .filter((order) => order.stage === "dispatch" && order.appointmentDate)
    .sort((a, b) => `${a.appointmentDate} ${a.appointmentTime ?? ""}`.localeCompare(`${b.appointmentDate} ${b.appointmentTime ?? ""}`))[0];
  const signedCount = orders.filter(
    (order) => order.stage === "approval" || order.stage === "disbursed" || order.stage === "done",
  ).length;

  const banks = useMemo(
    () => Array.from(new Set(orders.map((order) => order.bankShort).filter((item): item is string => Boolean(item)))),
    [orders],
  );
  const owners = useMemo(
    () => Array.from(new Set(orders.map((order) => order.owner).filter((item): item is string => Boolean(item)))),
    [orders],
  );

  const filtered = useMemo(() => {
    const normalized = keyword.trim().toLowerCase();
    return orders.filter((order) => {
      if (confirmOnly) {
        const needsReview =
          (order.stage === "approval" || order.stage === "disbursed") &&
          order.businessConfirm !== "confirmed";
        if (!needsReview) return false;
      } else if (tab !== "all" && order.stage !== tab) return false;
      if (assignedOnly && (order.stage === "dispatch" || order.stage === "cancelled")) return false;
      if (bank !== "all" && order.bankShort !== bank) return false;
      if (owner !== "all" && order.owner !== owner) return false;
      if (!normalized) return true;
      const haystack = [
        order.orderNo,
        order.appointmentNo,
        order.clientName,
        order.store,
        order.bankShort,
        order.branch,
        order.owner,
        order.sales,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [orders, tab, assignedOnly, bank, owner, keyword, confirmOnly]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function resetFilters() {
    setBank("all");
    setOwner("all");
    setAssignedOnly(false);
    setKeyword("");
    setPage(1);
  }

  return (
    <div className="flex flex-col gap-[18px]">
      <OrderScreenHeader
        eyebrow="MORTGAGE ORDERS · 订单作业"
        title="按揭订单"
        description="从报单预约到放款归档的唯一作业台。派单、签单与案件进度在同一处推进，所有变更实时同步销售端。"
        actions={
          <Link
            href="/sales/new"
            className="inline-flex h-[34px] items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[12px] font-semibold text-white hover:bg-primary-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-focus"
          >
            新建报单
          </Link>
        }
      />

      {noticeVisible && pendingConfirm + rejectedCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-[10px] border border-[#f5d0d0] bg-primary-soft px-[14px] py-[10px] text-[10.5px] leading-[1.6] text-[#7f1d1d]">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <p className="min-w-0 flex-1">
            <strong className="font-semibold">{pendingConfirm + rejectedCount} 笔订单等待报单人复核</strong>
            ，其中 {rejectedCount} 笔被驳回。未确认会阻塞归档、结算与绩效，但不影响放款登记。
          </p>
          <button
            type="button"
            className="shrink-0 font-semibold underline decoration-[#d99a9a] underline-offset-2 hover:text-primary-text focus-visible:outline-2 focus-visible:outline-primary-focus"
            onClick={() => {
              setConfirmOnly(true);
              setTab("all");
              setPage(1);
            }}
          >
            查看待确认 →
          </button>
          <button
            type="button"
            aria-label="关闭提示"
            className="shrink-0 text-[#a46a6a] hover:text-primary-text"
            onClick={() => setNoticeVisible(false)}
          >
            ×
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatBlock
          label="待派单"
          value={counts.dispatch}
          unit="笔"
          hint={earliestDispatch ? `最早预约 ${earliestDispatch.appointmentDate} ${earliestDispatch.appointmentTime ?? ""}` : "暂无待派单"}
          onClick={() => {
            setConfirmOnly(false);
            setTab("dispatch");
            setPage(1);
          }}
        />
        <StatBlock
          label="待签单确认"
          value={counts.sign}
          unit="笔"
          hint="已分配机构 · 待线下确认"
          onClick={() => {
            setConfirmOnly(false);
            setTab("sign");
            setPage(1);
          }}
        />
        <StatBlock
          label="待业务确认"
          value={pendingConfirm}
          unit="笔"
          hint={`${rejectedCount} 笔驳回待修正 · 含已放款订单`}
          hot
          onClick={() => {
            setConfirmOnly(true);
            setTab("all");
            setPage(1);
          }}
        />
        <StatBlock
          label="签单金额"
          value={signedTotal}
          unit="万"
          hint={`签单 ${signedCount} 笔 · 已放款 ${counts.disbursed} 笔`}
        />
      </div>

      <section className="overflow-hidden rounded-[10px] border border-border bg-card">
        <div className="flex flex-wrap items-start justify-between gap-2 px-4 pt-[14px]">
          <div>
            <h2 className="text-[13px] font-semibold text-foreground">
              订单名册 <span className="text-[10px] font-normal text-muted-foreground">{counts.all} 笔 · 按最近更新排序</span>
            </h2>
          </div>
          {confirmOnly ? (
            <button
              type="button"
              onClick={() => setConfirmOnly(false)}
              className="rounded-full border border-[#f5d0d0] bg-primary-soft px-2 py-0.5 text-[9px] font-semibold text-[#7f1d1d] hover:border-primary-border"
            >
              仅看待确认 / 驳回 · 清除筛选
            </button>
          ) : (
            <span className="text-[9.5px] text-muted-foreground">数据来自订单服务</span>
          )}
        </div>

        <div role="tablist" aria-label="订单状态筛选" className="mt-2 flex overflow-x-auto border-b border-border px-2">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => {
                setConfirmOnly(false);
                setTab(item.key);
                setPage(1);
              }}
              className={cn(
                "relative flex h-[38px] shrink-0 items-center gap-1.5 px-3 text-[11px] whitespace-nowrap",
                tab === item.key
                  ? "font-semibold text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
              <span className="rounded-full bg-[#f4f2f0] px-1.5 py-px text-[9px] text-muted-foreground">
                {counts[item.key]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-[10px]">
          <SearchInput
            label="搜索订单"
            value={keyword}
            onChange={(event) => {
              setKeyword(event.target.value);
              setPage(1);
            }}
            onClear={() => {
              setKeyword("");
              setPage(1);
            }}
            placeholder="搜索订单编号、客户、门店或机构"
            className="w-full sm:w-[240px]"
          />
          <Select
            aria-label="全部银行"
            value={bank}
            onChange={(event) => {
              setBank(event.target.value);
              setPage(1);
            }}
            className="w-[120px]"
          >
            <option value="all">全部银行</option>
            {banks.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          <Select
            aria-label="全部跟单人"
            value={owner}
            onChange={(event) => {
              setOwner(event.target.value);
              setPage(1);
            }}
            className="w-[120px]"
          >
            <option value="all">全部跟单人</option>
            {owners.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </Select>
          <button
            type="button"
            aria-pressed={assignedOnly}
            onClick={() => {
              setAssignedOnly((current) => !current);
              setPage(1);
            }}
            className={cn(
              "inline-flex h-[34px] items-center gap-1.5 rounded-[7px] border border-dashed px-2.5 text-[10px] whitespace-nowrap",
              assignedOnly
                ? "border-primary-border bg-primary-soft font-semibold text-primary-text"
                : "border-border-strong text-muted-foreground hover:border-border-hover hover:text-foreground",
            )}
          >
            <SlidersHorizontal aria-hidden="true" className="size-3" />
            只看已分配
          </button>
          <div className="ml-auto flex items-center gap-2">
            <span className="text-[9.5px] text-muted-foreground">全部在办订单</span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 text-[10px] text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <RotateCcw aria-hidden="true" className="size-3" />
              重置
            </button>
          </div>
        </div>
        <OrdersTable
          visible={visible}
          filteredCount={filtered.length}
          page={currentPage}
          totalPages={totalPages}
          onPageChange={setPage}
          onResetFilters={resetFilters}
        />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[9px] text-text-faint">
        <p className="flex items-center gap-1.5">
          <Info aria-hidden="true" className="size-3" />
          数据来自订单服务，变更实时同步；刷新可获取最新状态。
        </p>
        <button type="button" onClick={() => void refresh()} className="hover:text-foreground">
          刷新数据
        </button>
      </div>
    </div>
  );
}

function StatBlock({
  label,
  value,
  unit,
  hint,
  hot = false,
  onClick,
}: {
  label: string;
  value: number;
  unit?: string;
  hint: string;
  hot?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <p className="text-[10.5px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-[23px] leading-none font-semibold tracking-[-0.02em] text-foreground">
        {value.toLocaleString("zh-CN")}
        {unit ? <span className="ml-1 text-[10px] font-normal text-muted-foreground">{unit}</span> : null}
      </p>
      <p className="mt-auto pt-3 text-[9px] text-muted-foreground">{hint}</p>
    </>
  );
  const classes = cn(
    "flex min-h-[120px] flex-col rounded-[10px] border bg-card px-4 py-3.5 text-left",
    hot ? "border-primary-border bg-[#fffafa]" : "border-border",
    onClick && "transition-colors hover:border-primary-border hover:bg-[#fffaf8] focus-visible:outline-2 focus-visible:outline-primary-focus",
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {content}
      </button>
    );
  }
  return <div className={classes}>{content}</div>;
}