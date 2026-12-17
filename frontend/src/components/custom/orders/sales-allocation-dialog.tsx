"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { ActionButton } from "@/components/custom/action-button";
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
import { SalesAllocationCandidateField } from "@/components/custom/orders/sales-allocation-candidate-field";
import { SalesAllocationPreview } from "@/components/custom/orders/sales-allocation-preview";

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
  const [activeIndex, setActiveIndex] = useState(-1);
  const [percent, setPercent] = useState(
    secondary ? formatContributionPercent(secondary.contributionPercent) : "",
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const comboRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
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
      // 点击重试等会卸载自身节点的内部按钮时，event.target 已脱离 DOM；用事件路径判断是否仍在 combobox 内。
      if (
        comboRef.current &&
        (event.composedPath().includes(comboRef.current) ||
          comboRef.current.contains(event.target as Node))
      ) {
        return;
      }
      setListOpen(false);
      setActiveIndex(-1);
    }
    // 用 click 而不是 pointerdown：先让目标按钮完成点击，避免候选列表收起导致布局位移吞掉点击。
    // 延迟到本次点击派发结束再监听：避免「点击保存/输入框打开列表」的同一次点击立刻把列表收起。
    const timer = window.setTimeout(() => {
      document.addEventListener("click", onDocumentClick);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", onDocumentClick);
    };
  }, [listOpen]);

  // Radix Dialog 在 document 捕获阶段监听 Escape；窗口捕获先拦截，让第一次 Escape 只收起候选列表。
  useEffect(() => {
    if (!listOpen) return;
    function onWindowKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setListOpen(false);
      setActiveIndex(-1);
    }
    window.addEventListener("keydown", onWindowKeyDown, true);
    return () => window.removeEventListener("keydown", onWindowKeyDown, true);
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
  // 列表/输入变化后 activeIndex 可能越界：派生夹紧后的下标，保证 aria-activedescendant 不指向不存在的项。
  const activeOptionIndex =
    activeIndex >= 0 && activeIndex < visibleOptions.length ? activeIndex : -1;
  const activeOption = activeOptionIndex >= 0 ? visibleOptions[activeOptionIndex] : undefined;

  useEffect(() => {
    if (!listOpen || activeOptionIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeOptionIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [listOpen, activeOptionIndex]);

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

  function closeList() {
    setListOpen(false);
    setActiveIndex(-1);
  }

  function chooseCandidate(item: { id: number; name: string }) {
    setPicked({ id: item.id, name: item.name });
    setQuery(item.name);
    closeList();
    clearErrors();
  }

  function handleInputClick() {
    if (!listOpen) {
      setListOpen(true);
      setActiveIndex(-1);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setQuery(value);
    if (!picked || picked.name !== value) setPicked(null);
    setListOpen(true);
    setActiveIndex(-1);
    setErrors((current) => ({
      ...current,
      candidate: undefined,
      general: undefined,
    }));
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      // 列表打开时只收起列表并阻止冒泡；列表已关闭时交给 Radix Dialog 关闭弹层。
      if (listOpen) {
        event.preventDefault();
        event.stopPropagation();
        closeList();
      }
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (!listOpen) {
        setListOpen(true);
        setActiveIndex(
          visibleOptions.length === 0
            ? -1
            : step === 1
              ? 0
              : visibleOptions.length - 1,
        );
        return;
      }
      if (visibleOptions.length === 0) {
        setActiveIndex(-1);
        return;
      }
      setActiveIndex((index) => {
        if (index < 0 || index >= visibleOptions.length) {
          return step === 1 ? 0 : visibleOptions.length - 1;
        }
        return (index + step + visibleOptions.length) % visibleOptions.length;
      });
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      if (!listOpen || visibleOptions.length === 0) return;
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : visibleOptions.length - 1);
      return;
    }
    if (event.key === "Enter" && listOpen) {
      // active 缺失（刚展开/筛选后）时回退到首个可见候选，保持原 Enter 选择语义。
      const target = activeOption ?? visibleOptions[0];
      if (!target) return;
      event.preventDefault();
      chooseCandidate(target);
    }
  }

  function retryOptions() {
    setActiveIndex(-1);
    setReloadKey((value) => value + 1);
    // 重试按钮会随加载态卸载，先把焦点还给 combobox，键盘用户可继续方向键选人。
    inputRef.current?.focus();
  }

  function handlePercentChange(value: string) {
    setPercent(value);
    setErrors((current) => ({
      ...current,
      percent: undefined,
      general: undefined,
    }));
  }

  function requestClear() {
    setConfirmClear(true);
    closeList();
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
      setActiveIndex(-1);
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
          <SalesAllocationCandidateField
            candidateInputId={candidateInputId}
            candidateListId={candidateListId}
            comboRef={comboRef}
            inputRef={inputRef}
            listRef={listRef}
            query={query}
            listOpen={listOpen}
            picked={picked}
            activeOption={activeOption}
            activeOptionIndex={activeOptionIndex}
            visibleOptions={visibleOptions}
            optionsStatus={optionsStatus}
            selectableCandidateCount={selectableCandidates.length}
            candidateDescribedBy={candidateDescribedBy}
            error={errors.candidate}
            onInputClick={handleInputClick}
            onInputChange={handleInputChange}
            onInputKeyDown={handleInputKeyDown}
            onChooseCandidate={chooseCandidate}
            onSetActiveIndex={setActiveIndex}
            onRetry={retryOptions}
          />

          <SalesAllocationPreview
            percentInputId={percentInputId}
            percent={percent}
            percentDescribedBy={percentDescribedBy}
            percentError={errors.percent}
            remainder={remainder}
            previewPercent={previewPercent}
            primaryName={primaryName}
            picked={picked}
            generalError={errors.general}
            hasSecond={hasSecond}
            submitting={submitting}
            onPercentChange={handlePercentChange}
            onRequestClear={requestClear}
          />
        </div>
      )}
    </OverlayPanel>
  );
}
