"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";

import { ActionButton } from "@/components/custom/action-button";
import { Field, Input } from "@/components/custom/form-controls";
import { OverlayPanel } from "@/components/custom/overlay-panel";
import { useToast } from "@/components/custom/toast";
import { ApiError } from "@/lib/api-client";
import { fetchSalesOptions, updateSalesAllocation, type ApiSalesOption } from "@/lib/orders/api";
import {
  contributionRemainder,
  formatContributionPercent,
  salesAllocationSchema,
  validateContributionPercent,
} from "@/lib/orders/sales-allocation";
import type { Order, SalesAllocation } from "@/lib/orders/types";
import { cn } from "@/lib/utils";

type FieldErrors = { candidate?: string; percent?: string; general?: string };

/** 财务维护第二销售人的弹层：可搜索下拉选人、录入比例、清除与确认。 */
export function SalesAllocationDialog({
  order,
  primaryName,
  secondary,
  onClose,
  onUpdated,
}: {
  order: Order;
  primaryName: string;
  secondary?: SalesAllocation;
  onClose: () => void;
  onUpdated: () => void | Promise<unknown>;
}) {
  const { toast } = useToast();
  const hasSecond = Boolean(secondary);
  const [confirmClear, setConfirmClear] = useState(false);
  const [options, setOptions] = useState<ApiSalesOption[]>([]);
  const [optionsStatus, setOptionsStatus] = useState<"loading" | "ready" | "error">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const [picked, setPicked] = useState<{ id: number; name: string } | null>(
    secondary ? { id: secondary.salesId, name: secondary.salesName } : null,
  );
  const [query, setQuery] = useState(secondary?.salesName ?? "");
  const [listOpen, setListOpen] = useState(false);
  const [percent, setPercent] = useState(
    secondary ? formatContributionPercent(secondary.contributionPercent) : "",
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const comboRef = useRef<HTMLDivElement>(null);
  const candidateInputId = useId();
  const candidateListId = useId();
  const percentInputId = useId();

  useEffect(() => {
    let active = true;
    async function load() {
      await Promise.resolve();
      if (!active) return;
      setOptionsStatus("loading");
      try {
        const items = await fetchSalesOptions();
        if (!active) return;
        setOptions(items);
        setOptionsStatus("ready");
      } catch {
        if (!active) return;
        setOptionsStatus("error");
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    if (!listOpen) return;
    function onDocumentClick(event: MouseEvent) {
      if (comboRef.current && !comboRef.current.contains(event.target as Node)) {
        setListOpen(false);
      }
    }
    // 用 click 而不是 pointerdown：先让目标按钮完成点击，避免候选列表收起导致布局位移吞掉点击。
    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, [listOpen]);

  const candidates = [...options];
  if (
    secondary &&
    !candidates.some((item) => item.id === secondary.salesId) &&
    secondary.salesId !== order.salesId
  ) {
    candidates.push({ id: secondary.salesId, name: secondary.salesName });
  }
  const selectableCandidates = candidates.filter((item) => item.id !== order.salesId);
  const queryText = query.trim();
  const visibleOptions =
    !queryText || (picked && queryText === picked.name)
      ? selectableCandidates
      : selectableCandidates.filter((item) => item.name.includes(queryText));

  const remainder = contributionRemainder(percent);
  const previewPercent = validateContributionPercent(percent)
    ? "—"
    : formatContributionPercent(percent.trim());
  const candidateDescribedBy = errors.candidate
    ? `${candidateInputId}-error`
    : `${candidateInputId}-description`;
  const percentDescribedBy = errors.percent
    ? `${percentInputId}-error`
    : `${percentInputId}-description`;

  function clearErrors() {
    setErrors({});
  }

  function applyServerError(error: unknown, fallback: string) {
    if (error instanceof ApiError) {
      const fieldErrors = error.fieldErrors ?? {};
      const next: FieldErrors = {
        candidate: fieldErrors.secondary_sales_id,
        percent: fieldErrors.contribution_percent,
        general:
          fieldErrors.secondary_sales_id || fieldErrors.contribution_percent
            ? undefined
            : error.message,
      };
      setErrors(next);
      if (error.status === 409) {
        // 锁定/取消等状态冲突：父级刷新后卡片会收起本弹层，用 toast 保留失败原因。
        toast({ title: error.message, variant: "error" });
        void onUpdated();
      }
      return;
    }
    setErrors({ general: fallback });
  }

  async function save() {
    if (submitting || !order.id) return;
    if (!picked) {
      setErrors({ candidate: "请选择第二销售人" });
      setListOpen(true);
      return;
    }
    const parsed = salesAllocationSchema.safeParse({
      secondarySalesId: picked.id,
      contributionPercent: percent,
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "secondarySalesId") next.candidate ??= issue.message;
        if (field === "contributionPercent") next.percent ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setSubmitting(true);
    setErrors({});
    try {
      const updated = await updateSalesAllocation(order.id, {
        secondary_sales_id: parsed.data.secondarySalesId,
        contribution_percent: parsed.data.contributionPercent,
      });
      const savedSecondary = updated.sales_allocations?.find(
        (item) => item.role === "secondary",
      );
      const savedRemainder =
        savedSecondary?.contribution_percent != null
          ? contributionRemainder(String(savedSecondary.contribution_percent))
          : null;
      onClose();
      toast({
        title: "销售人分配已保存",
        description: `报单人 ${savedRemainder ?? "—"}% · 第二销售人 ${picked.name} ${formatContributionPercent(parsed.data.contributionPercent)}%`,
      });
      await onUpdated();
    } catch (error) {
      applyServerError(error, "保存失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  async function clearAllocation() {
    if (submitting || !order.id) return;
    setSubmitting(true);
    setErrors({});
    try {
      await updateSalesAllocation(order.id, {
        secondary_sales_id: null,
        contribution_percent: null,
      });
      onClose();
      toast({
        title: "已清除第二销售人",
        description: "报单人恢复 100.00%，该员工不再能查看此订单。",
      });
      await onUpdated();
    } catch (error) {
      applyServerError(error, "清除失败，请稍后重试。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <OverlayPanel
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={confirmClear ? "清除第二销售人？" : hasSecond ? "修改销售人分配" : "设置第二销售人"}
      description={
        confirmClear
          ? "清除后报单人恢复 100.00%；该第二销售人将立即失去本单的只读查看资格。"
          : `报单人固定为${primaryName}，自动取得剩余比例；保存后第二销售人立即获得本单只读查看资格。`
      }
      submitting={submitting}
      widthClassName="w-[min(520px,calc(100vw-32px))]"
      footer={
        confirmClear ? (
          <>
            <ActionButton
              variant="secondary"
              disabled={submitting}
              onClick={() => setConfirmClear(false)}
            >
              暂不
            </ActionButton>
            <ActionButton disabled={submitting} onClick={() => void clearAllocation()}>
              {submitting ? "正在清除…" : "确认清除"}
            </ActionButton>
          </>
        ) : (
          <>
            <ActionButton
              variant="secondary"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </ActionButton>
            <ActionButton disabled={submitting} onClick={() => void save()}>
              {submitting ? "正在保存…" : "保存分配"}
            </ActionButton>
          </>
        )
      }
    >
      {confirmClear ? (
        <>
          <div className="rounded-[8px] border border-border bg-surface-group px-3.5 py-3 text-[13px] leading-[1.7] text-foreground">
            <p className="font-semibold">将清除 {secondary?.salesName ?? "第二销售人"} 的分配记录</p>
            <p className="mt-1 text-muted-foreground">
              报单人 {primaryName} 恢复为 100.00%。此操作会写入操作审计，且不可恢复原分配比例。
            </p>
          </div>
          {errors.general ? (
            <p role="alert" className="mt-3 text-[13px] text-danger-deep">
              {errors.general}
            </p>
          ) : null}
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <Field
            label="第二销售人"
            htmlFor={candidateInputId}
            required
            error={errors.candidate}
            description="输入姓名搜索并选择；仅展示在职且具备报单权限的销售人。"
          >
            <div ref={comboRef} className="relative">
              <div
                className={cn(
                  "flex h-9 items-center gap-2 rounded-[6px] border border-input bg-card px-[10px] focus-within:border-primary focus-within:ring-[3px] focus-within:ring-primary/12",
                  errors.candidate && "border-destructive",
                )}
              >
                <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  id={candidateInputId}
                  role="combobox"
                  aria-expanded={listOpen}
                  aria-controls={candidateListId}
                  aria-autocomplete="list"
                  aria-required="true"
                  aria-describedby={candidateDescribedBy}
                  aria-invalid={errors.candidate ? true : undefined}
                  autoComplete="off"
                  value={query}
                  placeholder="搜索并选择第二销售人"
                  onFocus={(event) => {
                    if (picked) event.currentTarget.select();
                  }}
                  onClick={() => setListOpen(true)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setQuery(value);
                    if (!picked || picked.name !== value) setPicked(null);
                    setListOpen(true);
                    setErrors((current) => ({
                      ...current,
                      candidate: undefined,
                      general: undefined,
                    }));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setListOpen(false);
                      event.stopPropagation();
                    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      // 标准 combobox：方向键展开候选；Enter 选择首个可见候选，避免键盘用户无法展开。
                      event.preventDefault();
                      setListOpen(true);
                    } else if (event.key === "Enter" && listOpen && visibleOptions.length > 0) {
                      event.preventDefault();
                      const first = visibleOptions[0];
                      setPicked({ id: first.id, name: first.name });
                      setQuery(first.name);
                      setListOpen(false);
                      clearErrors();
                    }
                  }}
                  className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] text-foreground outline-none placeholder:text-text-faint"
                />
              </div>
              {listOpen ? (
                <div
                  id={candidateListId}
                  role="listbox"
                  aria-label="第二销售人候选"
                  className="mt-1.5 overflow-hidden rounded-[8px] border border-border bg-card shadow-raised"
                >
                  {optionsStatus === "loading" && selectableCandidates.length === 0 ? (
                    <p className="px-3 py-3 text-[12px] text-muted-foreground">
                      正在加载销售人…
                    </p>
                  ) : null}
                  {optionsStatus === "error" ? (
                    <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-[12px] text-danger-deep">
                      <span>销售人列表加载失败</span>
                      <button
                        type="button"
                        className="font-semibold text-primary-text underline-offset-2 hover:underline"
                        onClick={() => setReloadKey((value) => value + 1)}
                      >
                        重试
                      </button>
                    </div>
                  ) : null}
                  {visibleOptions.length > 0 ? (
                    <div className="max-h-[200px] overflow-y-auto p-1">
                      {visibleOptions.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={picked?.id === item.id}
                          onClick={() => {
                            setPicked({ id: item.id, name: item.name });
                            setQuery(item.name);
                            setListOpen(false);
                            clearErrors();
                          }}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary-focus",
                            picked?.id === item.id && "bg-primary-soft",
                          )}
                        >
                          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-[12px] font-semibold text-primary-text">
                            {item.name.slice(0, 1)}
                          </span>
                          <span className="text-foreground">{item.name}</span>
                          {picked?.id === item.id ? (
                            <span className="ml-auto text-[12px] font-semibold text-primary-text">
                              已选
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {optionsStatus !== "loading" &&
                  optionsStatus !== "error" &&
                  visibleOptions.length === 0 ? (
                    <p className="px-3 py-3 text-[12px] text-muted-foreground">
                      没有匹配的在职销售人，请更换关键词。
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </Field>

          <Field
            label="第二销售人贡献比例"
            htmlFor={percentInputId}
            required
            error={errors.percent}
            description="按百分数录入，最多 2 位小数，范围 0.01%–99.99%。"
          >
            <div className="flex">
              <Input
                id={percentInputId}
                inputMode="decimal"
                autoComplete="off"
                value={percent}
                placeholder="如 30 或 12.5"
                aria-required="true"
                aria-describedby={percentDescribedBy}
                aria-invalid={errors.percent ? true : undefined}
                onChange={(event) => {
                  setPercent(event.target.value);
                  setErrors((current) => ({
                    ...current,
                    percent: undefined,
                    general: undefined,
                  }));
                }}
                className="rounded-r-none"
              />
              <span className="flex h-9 items-center rounded-r-[6px] border border-l-0 border-input bg-surface-group px-3 text-[13px] text-muted-foreground">
                %
              </span>
            </div>
          </Field>

          <div className="rounded-[8px] border border-border bg-surface-group px-3.5 py-3">
            <p className="text-[12px] text-muted-foreground">保存后的分配预览</p>
            <div className="mt-2 flex flex-col gap-1.5 text-[13px]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-foreground">报单人 · {primaryName}（自动取剩余）</span>
                <span className="font-semibold tabular-nums">{remainder ? `${remainder}%` : "—"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-foreground">第二销售人 · {picked?.name ?? "未选择"}</span>
                <span className="font-semibold tabular-nums">
                  {picked ? `${previewPercent}%` : "—"}
                </span>
              </div>
            </div>
          </div>

          {errors.general ? (
            <p role="alert" className="text-[13px] text-danger-deep">
              {errors.general}
            </p>
          ) : null}

          {hasSecond ? (
            <div className="flex justify-end">
              <ActionButton
                variant="dangerText"
                size="sm"
                disabled={submitting}
                onClick={() => {
                  setConfirmClear(true);
                  setListOpen(false);
                  setErrors({});
                }}
              >
                清除第二销售人
              </ActionButton>
            </div>
          ) : null}
        </div>
      )}
    </OverlayPanel>
  );
}
