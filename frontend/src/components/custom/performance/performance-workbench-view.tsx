"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import { EmptyState, ErrorState } from "@/components/custom/empty-state";
import {
  FinanceModal,
  FinanceSelect,
  FINANCE_TABLE_CLASS,
  FINANCE_TH_CLASS,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import {
  confirmPerformanceSettlement,
  fetchPerformancePending,
  previewPerformanceSettlement,
  type PerformancePendingResponse,
  type PerformancePreviewResponse,
} from "@/lib/api/performance";
import { cn } from "@/lib/utils";

import {
  FilterField,
  PendingMobileRow,
  PendingRow,
  PreviewBody,
  type PerformanceWorkbenchProps,
  workbenchErrorMessage as messageOf,
} from "./performance-workbench-parts";
import {
  batchFilterOptions,
  employeeOptions,
  formatSignedYuan,
  formatYuan,
  makeIdempotencyKey,
  monthOptions,
  optionValueToId,
} from "./performance-shared";
import {
  CardSub,
  CardTitle,
  DataCard,
  PerformanceNotice,
} from "./performance-ui";

/** 确认弹层关闭后，若原按钮已因选择清空而禁用，把焦点交给当前页签。 */
function focusActiveViewTab() {
  if (typeof window === "undefined") return;
  window.requestAnimationFrame(() => {
    const tab = document.querySelector<HTMLElement>(
      'nav[aria-label="绩效佣金视图"] button[aria-current="page"]',
    );
    tab?.focus();
  });
}

export function PerformanceWorkbenchView({
  employeeFilter,
  monthFilter,
  batchFilter,
  onEmployeeFilter,
  onMonthFilter,
  onBatchFilter,
  epoch,
  onOpenDebt,
  onOpenCalculation,
  onDataChanged,
}: PerformanceWorkbenchProps) {
  const { toast } = useToast();
  const [data, setData] = React.useState<PerformancePendingResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [dataNonce, setDataNonce] = React.useState(0);
  const [selectedKeys, setSelectedKeys] = React.useState<string[]>([]);
  const [preview, setPreview] = React.useState<PerformancePreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = React.useState(0);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [confirmError, setConfirmError] = React.useState<string | null>(null);
  const confirmKeyRef = React.useRef("");
  const selectedKeysRef = React.useRef<string[]>([]);

  React.useEffect(() => {
    selectedKeysRef.current = selectedKeys;
  }, [selectedKeys]);

  React.useEffect(() => {
    let cancelled = false;
    // 筛选/结算成功/手动重试会开启新一轮请求，先进入加载态并清掉旧错误。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(null);
    fetchPerformancePending({
      employee_id: optionValueToId(employeeFilter),
      month: monthFilter === "all" ? null : monthFilter,
      batch_key: batchFilter === "all" ? null : batchFilter,
    })
      .then((next) => {
        if (cancelled) return;
        // 新数据到达后把选中修剪为当前筛选仍存在的 key，避免对隐藏旧行继续预览/确认。
        const validKeys = new Set(next.rows.map((row) => row.key));
        const current = selectedKeysRef.current;
        const pruned = current.filter((key) => validKeys.has(key));
        if (pruned.length !== current.length) {
          selectedKeysRef.current = pruned;
          if (pruned.length === 0) {
            setPreview(null);
            setPreviewError(null);
            setPreviewLoading(false);
          } else {
            // 选中被裁剪后必须重新预览，期间禁止拿旧预览确认。
            setPreviewLoading(true);
            setPreviewError(null);
          }
          setSelectedKeys(pruned);
        }
        setData(next);
      })
      .catch((caught) => {
        if (!cancelled) setError(messageOf(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeFilter, monthFilter, batchFilter, epoch, dataNonce]);

  React.useEffect(() => {
    if (selectedKeys.length === 0) return;
    let cancelled = false;
    previewPerformanceSettlement(selectedKeys)
      .then((next) => {
        if (!cancelled) {
          setPreview(next);
          setPreviewError(null);
        }
      })
      .catch((caught) => {
        if (!cancelled) {
          setPreview(null);
          setPreviewError(messageOf(caught));
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedKeys, previewNonce]);

  const rows = React.useMemo(() => data?.rows ?? [], [data]);
  const selectedSet = React.useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const selectedOrderCount = React.useMemo(() => {
    const orderIds = new Set<number>();
    for (const row of rows) {
      if (selectedSet.has(row.key)) orderIds.add(row.order_id);
    }
    return orderIds.size;
  }, [rows, selectedSet]);
  const updateSelection = (next: string[]) => {
    selectedKeysRef.current = next;
    if (next.length === 0) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
    } else {
      setPreviewLoading(true);
      setPreviewError(null);
    }
    setSelectedKeys(next);
  };
  const toggle = (key: string) => {
    if (loading || error) return;
    const current = selectedKeysRef.current;
    updateSelection(
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };
  const changeEmployee = (value: string) => {
    updateSelection([]);
    onEmployeeFilter(value);
  };
  const changeMonth = (value: string) => {
    updateSelection([]);
    onMonthFilter(value);
  };
  const changeBatch = (value: string) => {
    updateSelection([]);
    onBatchFilter(value);
  };
  const resetFilters = () => {
    updateSelection([]);
    onEmployeeFilter("all");
    onMonthFilter("all");
    onBatchFilter("all");
  };
  const retryPreview = () => {
    if (selectedKeysRef.current.length === 0) return;
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewNonce((value) => value + 1);
    // 先刷新待结算行，再按最新可结集合重算预览，避免失效 key 反复 40960。
    setDataNonce((value) => value + 1);
  };
  const refreshAfterStale = () => {
    setDataNonce((value) => value + 1);
    if (selectedKeysRef.current.length > 0) {
      setPreviewLoading(true);
      setPreviewError(null);
      setPreviewNonce((value) => value + 1);
    }
  };

  const employeeSelect = employeeOptions(
    (data?.employees ?? []).map((item) => ({
      value: item.value,
      label: `${item.label} · ${item.roles.join("、")}`,
    })),
  );
  const monthSelect = monthOptions(data?.months ?? []);
  const batchSelect = batchFilterOptions(data?.batches ?? []);
  const employeeLabel =
    employeeSelect.find((item) => item.value === employeeFilter)?.label ?? "全部人员";
  const monthLabel =
    monthSelect.find((item) => item.value === monthFilter)?.label ?? "全部签单月";
  const batchLabel =
    batchSelect.find((item) => item.value === batchFilter)?.label ?? "全部回款批";
  const filterSummary = `${employeeLabel} · ${monthLabel} · ${batchLabel}`;

  function openConfirm() {
    if (
      !preview ||
      loading ||
      error ||
      previewLoading ||
      confirming ||
      selectedKeys.length === 0 ||
      preview.selected_count !== selectedKeys.length
    ) {
      return;
    }
    confirmKeyRef.current = makeIdempotencyKey();
    setConfirmError(null);
    setConfirmOpen(true);
  }

  async function handleConfirm() {
    if (
      !preview ||
      confirming ||
      loading ||
      error ||
      preview.selected_count !== selectedKeys.length
    ) {
      return;
    }
    setConfirming(true);
    setConfirmError(null);
    try {
      const response = await confirmPerformanceSettlement(
        { selected_keys: selectedKeys, preview_token: preview.preview_token },
        confirmKeyRef.current,
      );
      setConfirmOpen(false);
      updateSelection([]);
      onDataChanged();
      toast({
        title: `已记录汇总结算 ${response.batch.batch_no}`,
        description: "原结算保留，回调只生成差额。已刷新结算数据。",
      });
      focusActiveViewTab();
    } catch (caught) {
      const message = messageOf(caught);
      if (caught instanceof ApiError && caught.code === 40960) {
        setConfirmOpen(false);
        toast({ title: "绩效数据已变化", description: message, variant: "error" });
        refreshAfterStale();
        focusActiveViewTab();
      } else {
        setConfirmError(message);
      }
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-4">
        <DataCard padded>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle small="可跨签单月、跨结清批">筛选待结算订单</CardTitle>
              <CardSub>
                先筛员工，再勾选该员工的订单；系统按员工月点数分月汇总。一个回款批可以同时出现不同签单月的计佣行。
              </CardSub>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => updateSelection(rows.map((row) => row.key))}
                disabled={rows.length === 0 || loading || Boolean(error)}
              >
                全选当前筛选
              </ActionButton>
              <ActionButton
                variant="secondary"
                size="sm"
                onClick={() => updateSelection([])}
                disabled={selectedKeys.length === 0}
              >
                清空
              </ActionButton>
              <ActionButton
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:bg-surface hover:text-foreground"
                onClick={resetFilters}
                disabled={loading}
              >
                重置筛选
              </ActionButton>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-x-3.5 gap-y-3 border-t border-divider-soft pt-3">
            <FilterField label="员工">
              <FinanceSelect
                value={employeeFilter}
                onChange={changeEmployee}
                options={employeeSelect}
                ariaLabel="筛选待结算员工"
                className="min-w-[160px]"
                disabled={loading}
              />
            </FilterField>
            <FilterField label="签单月">
              <FinanceSelect
                value={monthFilter}
                onChange={changeMonth}
                options={monthSelect}
                ariaLabel="筛选待结算签单月"
                className="min-w-[150px]"
                disabled={loading}
              />
            </FilterField>
            <FilterField label="回款批次">
              <FinanceSelect
                value={batchFilter}
                onChange={changeBatch}
                options={batchSelect}
                ariaLabel="筛选待结算回款批次"
                className="min-w-[200px]"
                disabled={loading}
              />
            </FilterField>
            <span className="ml-auto text-[12px] leading-[18px] text-muted-foreground">
              当前筛选：{filterSummary}
            </span>
          </div>
        </DataCard>

        <DataCard className="overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
            <div>
              <CardTitle small={loading ? "加载中…" : `${rows.length} 条 · ${data?.order_count ?? 0} 笔订单`}>
                待结算 · 员工订单
              </CardTitle>
              <CardSub>
                每条是一个员工在某笔订单上的佣金：签单月点数、本单应计和回款批在同一行。
              </CardSub>
            </div>
          </div>
          {error ? (
            <ErrorState
              title="待结算订单加载失败"
              description={error}
              onRetry={() => setDataNonce((value) => value + 1)}
            />
          ) : loading ? (
            <div
              role="status"
              className="grid min-h-[220px] place-items-center text-[13px] text-muted-foreground"
            >
              正在加载待结算订单…
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title="当前筛选下没有待结算订单"
              description="换一个员工或清掉筛选；订单需已做业务确认、完成对公积分结算后才会成为待结算。"
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto min-[641px]:block">
                <table
                  className={cn(FINANCE_TABLE_CLASS, "min-w-[1120px]")}
                  aria-label="待结算员工订单"
                >
                  <colgroup>
                    <col className="w-[4%]" />
                    <col className="w-[15%]" />
                    <col className="w-[14%]" />
                    <col className="w-[23%]" />
                    <col className="w-[11%]" />
                    <col className="w-[11%]" />
                    <col className="w-[14%]" />
                    <col className="w-[8%]" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col" className={cn(FINANCE_TH_CLASS, "pl-5")}>
                        <span className="sr-only">选择</span>
                      </th>
                      <th scope="col" className={FINANCE_TH_CLASS}>订单 / 签单日</th>
                      <th scope="col" className={FINANCE_TH_CLASS}>员工 / 角色</th>
                      <th scope="col" className={FINANCE_TH_CLASS}>签单月点数</th>
                      <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>本单签单额</th>
                      <th scope="col" className={cn(FINANCE_TH_CLASS, "text-right")}>本单应结</th>
                      <th scope="col" className={FINANCE_TH_CLASS}>银行回款批</th>
                      <th scope="col" className={cn(FINANCE_TH_CLASS, "pr-5 text-right")}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <PendingRow
                        key={row.key}
                        row={row}
                        selected={selectedSet.has(row.key)}
                        disabled={loading || Boolean(error)}
                        onToggle={() => toggle(row.key)}
                        onOpenCalculation={() => onOpenCalculation(row.order_id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-col gap-3 p-4 min-[641px]:hidden">
                {rows.map((row) => (
                  <PendingMobileRow
                    key={`${row.key}-mobile`}
                    row={row}
                    selected={selectedSet.has(row.key)}
                    disabled={loading || Boolean(error)}
                    onToggle={() => toggle(row.key)}
                    onOpenCalculation={() => onOpenCalculation(row.order_id)}
                  />
                ))}
              </div>
              <p className="m-0 border-t border-divider-soft px-4 py-3 text-[12px] leading-[18px] text-muted-foreground">
                这里只列“未取消、业务确认已解锁计佣、对公积分已结清且尚未结算”的计佣行。其他订单仍计入签单月点数，取消后可能改变整月点数并形成回调。
              </p>
            </>
          )}
        </DataCard>
      </div>

      <aside className="min-w-0" aria-label="汇总结算预览">
        <DataCard className="px-5 py-5">
          <CardTitle>汇总结算预览</CardTitle>
          <CardSub>
            已选 {selectedKeys.length} 条 · {preview?.order_count ?? selectedOrderCount} 笔订单。按员工、签单月、点数分组；同一个人跨月不混用点数。
          </CardSub>
          {selectedKeys.length === 0 ? (
            <div className="px-2 pt-7 pb-[18px] text-center text-[13px] leading-5 text-muted-foreground">
              <b className="block text-[14px] font-semibold text-foreground">还没有选待结算订单</b>
              在左侧按员工筛选后勾选订单，或点“全选当前筛选”。
            </div>
          ) : previewLoading ? (
            <div className="grid min-h-[160px] place-items-center text-[13px] text-muted-foreground">
              正在计算汇总结算预览…
            </div>
          ) : previewError ? (
            <div role="alert" className="mt-3 rounded-[8px] bg-primary-soft px-3 py-3 text-[13px] leading-5 text-primary-text">
              {previewError}
              <div className="mt-2">
                <ActionButton
                  size="sm"
                  variant="secondary"
                  onClick={retryPreview}
                >
                  重试预览
                </ActionButton>
              </div>
            </div>
          ) : preview ? (
            <PreviewBody preview={preview} onOpenDebt={onOpenDebt} />
          ) : null}
          <div className="mt-4 flex flex-col gap-2">
            <ActionButton
              onClick={openConfirm}
              disabled={
                !preview ||
                previewLoading ||
                loading ||
                Boolean(error) ||
                selectedKeys.length === 0 ||
                Boolean(previewError) ||
                preview.selected_count !== selectedKeys.length
              }
              className="w-full"
            >
              确认汇总结算
            </ActionButton>
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => updateSelection([])}
              disabled={selectedKeys.length === 0}
              className="w-full border-transparent bg-transparent text-muted-foreground hover:bg-surface"
            >
              清空本次勾选
            </ActionButton>
          </div>
          <p className="mt-3 mb-0 text-[12px] leading-[18px] text-muted-foreground">
            确认后生成一笔汇总结算记录；如果该员工有以前取消产生的回调，会在本次实发前自动抵扣。原结算记录不会被修改。
          </p>
        </DataCard>
      </aside>

      <FinanceModal
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!confirming) setConfirmOpen(open);
        }}
        title="确认汇总结算"
        description="把所选订单的待结佣金按员工、签单月点数汇总；如果本人有以前取消的回调，先抵扣再实发。原结算记录不会被修改。"
        submitting={confirming}
        footer={
          <>
            <ActionButton
              variant="secondary"
              onClick={() => setConfirmOpen(false)}
              disabled={confirming}
            >
              返回查看
            </ActionButton>
            <ActionButton onClick={() => void handleConfirm()} disabled={confirming || !preview}>
              {confirming ? "正在确认…" : "确认结算"}
            </ActionButton>
          </>
        }
      >
        {preview ? (
          <>
            <div className="border-t border-border">
              {preview.people.map((person) => (
                <div
                  key={person.person_id}
                  className="flex items-start justify-between gap-3 border-b border-divider-soft py-2.5 text-[13px]"
                >
                  <span>
                    <b className="block font-semibold">{person.person_name}</b>
                    <span className="text-[12px] text-muted-foreground">
                      确认 {formatSignedYuan(person.delta_amount)} · 抵扣{" "}
                      {formatYuan(person.withheld_amount)}
                    </span>
                  </span>
                  <span className="font-mono font-semibold whitespace-nowrap">
                    实发 {formatYuan(person.paid_amount)}
                  </span>
                </div>
              ))}
              <div className="flex justify-between gap-3 py-2.5 text-[13px] font-semibold">
                <b>本次合计</b>
                <span className="font-mono">{formatYuan(preview.totals.paid_amount)}</span>
              </div>
            </div>
            <div className="mt-3">
              <PerformanceNotice tone="amber">
                确认后按本次预览写入结算记录；如数据已变化，需要重新核对后再提交。
              </PerformanceNotice>
            </div>
            {confirmError ? (
              <p role="alert" className="mt-3 mb-0 rounded-[6px] bg-primary-soft px-3 py-2 text-[12px] leading-[18px] text-primary-text">
                {confirmError}
              </p>
            ) : null}
          </>
        ) : null}
      </FinanceModal>
    </div>
  );
}
