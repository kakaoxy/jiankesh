"use client";

import * as React from "react";

import { ActionButton } from "@/components/custom/action-button";
import {
  FINANCE_INPUT_CLASS,
  FINANCE_TEXTAREA_CLASS,
  FinanceDrawer,
} from "@/components/custom/finance/finance-ui";
import { useToast } from "@/components/custom/toast";
import {
  ApiError,
  createFinanceReceipt,
  type FinanceOrderDetailResponse,
} from "@/lib/api/finance";
import { amountToCents, formatAmount, toAmountNumber } from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  CHECK_ROW_CLASS,
  createIdempotencyKey,
  DrawerSummary,
  FIELD_ERROR_CLASS,
  FORM_ERROR_CLASS,
  FORM_LABEL_CLASS,
  VoucherField,
  validateVoucherFile,
} from "./shared";

type FieldErrors = {
  items?: string;
  receivedDate?: string;
  remark?: string;
  voucher?: string;
};

type Props = {
  detail: FinanceOrderDetailResponse;
  onClose: () => void;
  onSuccess: (updated: FinanceOrderDetailResponse, message: string) => void;
  onRefresh: () => Promise<boolean>;
};

export function ReceiptDrawer({ detail, onClose, onSuccess, onRefresh }: Props) {
  const { toast } = useToast();
  const { bank } = detail;
  const dateId = React.useId();
  const remarkId = React.useId();
  const summaryId = React.useId();

  const [selected, setSelected] = React.useState<string[]>([]);
  const [receivedDate, setReceivedDate] = React.useState(detail.today);
  const [voucher, setVoucher] = React.useState<File | null>(null);
  const [remark, setRemark] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const idempotencyRef = React.useRef<{ key: string; signature: string } | null>(null);

  const selectableItems = React.useMemo(
    () => bank.items.filter((item) => !item.settled),
    [bank.items],
  );
  const selectableKeys = React.useMemo(
    () => new Set(selectableItems.map((item) => item.key)),
    [selectableItems],
  );
  // 刷新后若所选结算项已被结清，自动从本次选择中剔除，避免重复入账。
  const selectedKeys = React.useMemo(
    () => selected.filter((key) => selectableKeys.has(key)),
    [selected, selectableKeys],
  );
  const selectedItems = React.useMemo(
    () => selectableItems.filter((item) => selectedKeys.includes(item.key)),
    [selectableItems, selectedKeys],
  );
  const selectedCents = React.useMemo(
    () => selectedItems.reduce((sum, item) => sum + amountToCents(item.total), 0),
    [selectedItems],
  );
  const outCents = amountToCents(bank.receivable_out);
  const remainingCents = Math.max(0, outCents - selectedCents);

  const dispositionMessage = !detail.disbursed
    ? "订单未放款，暂不能登记回款"
    : toAmountNumber(bank.receivable_out) <= 0
      ? "本单应收已结清"
      : selectableItems.length === 0
        ? "本单暂无可结清的应收结算项，请刷新后重试"
        : null;

  function toggleItem(key: string) {
    if (submitting || dispositionMessage) return;
    setErrors((prev) => ({ ...prev, items: undefined }));
    setFormError(null);
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  }

  function handleVoucher(next: File | null) {
    if (!next) {
      setVoucher(null);
      setErrors((prev) => ({ ...prev, voucher: undefined }));
      return;
    }
    const message = validateVoucherFile(next);
    if (message) {
      setVoucher(null);
      setErrors((prev) => ({ ...prev, voucher: message }));
      return;
    }
    setVoucher(next);
    setErrors((prev) => ({ ...prev, voucher: undefined }));
  }

  function validate(): FieldErrors | null {
    const next: FieldErrors = {};
    if (selectedKeys.length === 0) {
      next.items = "请勾选本次结清的应收结算项（整项结清）";
    }
    if (!receivedDate) {
      next.receivedDate = "请选择到账日期";
    } else if (receivedDate > detail.today) {
      next.receivedDate = "到账日期不能晚于今天";
    }
    if (remark.trim().length > 200) {
      next.remark = "备注不能超过 200 字";
    }
    if (voucher) {
      const message = validateVoucherFile(voucher);
      if (message) next.voucher = message;
    }
    return Object.keys(next).length > 0 ? next : null;
  }

  async function handleSubmit() {
    if (submitting) return;
    if (dispositionMessage) {
      setFormError(dispositionMessage);
      return;
    }
    setFormError(null);
    const nextErrors = validate();
    if (nextErrors) {
      setErrors(nextErrors);
      return;
    }
    // 幂等键绑定表单内容：内容未变的重试（网络错误/409/422）复用同 key；任一字段变化生成新 key。
    const signature = JSON.stringify([
      [...selectedKeys].sort(),
      receivedDate,
      remark.trim(),
      voucher ? [voucher.name, voucher.size, voucher.lastModified] : null,
    ]);
    if (!idempotencyRef.current || idempotencyRef.current.signature !== signature) {
      idempotencyRef.current = { key: createIdempotencyKey(), signature };
    }
    const idempotencyKey = idempotencyRef.current.key;
    setErrors({});
    setSubmitting(true);
    try {
      const updated = await createFinanceReceipt(
        detail.id,
        {
          item_keys: selectedKeys,
          received_date: receivedDate,
          remark: remark.trim() || undefined,
          voucher,
        },
        idempotencyKey,
      );
      const count = selectedKeys.length;
      const total = formatAmount(selectedCents / 100);
      onSuccess(updated, `已按 ${count} 个应收结算项登记到账 ${total} 积分（整项结清）`);
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 40934) {
          // 同键首个请求仍在处理中：给出可见提示并刷新详情；保留表单与 key，稍后重试会回放首个结果。
          const message = "上一次提交仍在处理中，请稍候重试；如已入账请刷新订单核对。";
          setFormError(message);
          toast({ title: "请求处理中", description: message, variant: "error" });
          await onRefresh();
          return;
        }
        const fieldErrors = error.fieldErrors ?? {};
        const mapped: FieldErrors = {};
        if (fieldErrors.item_keys) mapped.items = fieldErrors.item_keys;
        if (fieldErrors.received_date) mapped.receivedDate = fieldErrors.received_date;
        if (fieldErrors.remark) mapped.remark = fieldErrors.remark;
        if (fieldErrors.voucher) mapped.voucher = fieldErrors.voucher;
        setErrors(mapped);
        if (Object.keys(mapped).length === 0) setFormError(error.message);
        toast({ title: "登记回款失败", description: error.message, variant: "error" });
        if (error.status === 409) {
          const refreshed = await onRefresh();
          if (refreshed) {
            // 已按最新详情剔除已结清项/更新了 disposition：旧的「请刷新后重试」与 item_keys 错误随之清除。
            setFormError(null);
            setErrors((prev) => ({ ...prev, items: undefined }));
          }
        }
      } else {
        setFormError("网络异常，请稍后重试。");
        toast({ title: "登记回款失败", description: "网络异常，请稍后重试。", variant: "error" });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const alertMessage = dispositionMessage ?? formError;
  const submitDisabled = submitting || Boolean(dispositionMessage) || selectedKeys.length === 0;

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="单笔登记银行回款"
      description="回款以银行对账单批量导入为主；本单仅补录单笔到账。选择本次结清的应收结算项，整项结清，不拆半。"
      submitting={submitting}
      footer={
        <>
          <ActionButton
            variant="secondary"
            size="lg"
            onClick={onClose}
            disabled={submitting}
          >
            取消
          </ActionButton>
          <ActionButton size="lg" onClick={handleSubmit} disabled={submitDisabled}>
            {submitting
              ? "正在登记…"
              : `确认到账 ${formatAmount(selectedCents / 100)} 积分`}
          </ActionButton>
        </>
      }
    >
      <DrawerSummary
        title={`${detail.finance_no} · ${detail.client_name || "—"}`}
        subtitle={
          <>
            {detail.institution_name} · 签单机构（管理主体） · 到账 D0{" "}
            <span className="whitespace-nowrap">{detail.disbursement_date ?? "—"}</span>
          </>
        }
        asideLabel="未结应收"
        asideValue={`${formatAmount(bank.receivable_out)} 积分`}
      />

      {alertMessage ? (
        <p className={FORM_ERROR_CLASS} role="alert">
          {alertMessage}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3.5 min-[480px]:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={dateId} className={FORM_LABEL_CLASS}>
            <span>到账日期</span>
            <span className="text-[12px] leading-4 font-normal text-muted-foreground">
              必填 · 不晚于今天
            </span>
          </label>
          <input
            id={dateId}
            type="date"
            value={receivedDate}
            max={detail.today}
            disabled={submitting}
            aria-invalid={Boolean(errors.receivedDate)}
            aria-describedby={errors.receivedDate ? `${dateId}-error` : undefined}
            onChange={(event) => {
              setReceivedDate(event.target.value);
              setErrors((prev) => ({ ...prev, receivedDate: undefined }));
            }}
            className={FINANCE_INPUT_CLASS}
          />
          {errors.receivedDate ? (
            <p id={`${dateId}-error`} className={FIELD_ERROR_CLASS} role="alert">
              {errors.receivedDate}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${dateId}-institution`} className={FORM_LABEL_CLASS}>
            <span>签单机构</span>
            <span className="text-[12px] leading-4 font-normal text-muted-foreground">
              只读
            </span>
          </label>
          <input
            id={`${dateId}-institution`}
            type="text"
            readOnly
            value={detail.institution_name}
            className={cn(
              FINANCE_INPUT_CLASS,
              "cursor-default bg-surface text-muted-foreground focus:border-input focus:ring-0",
            )}
          />
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className={FORM_LABEL_CLASS}>本次结清的应收结算项</span>
          <span className="text-[12px] leading-[18px] text-muted-foreground">
            勾选整项 · 不支持部分结清
          </span>
        </div>
        <div
          className="mt-2 flex flex-col gap-2"
          role="group"
          aria-label="本次结清的应收结算项"
          aria-describedby={errors.items ? summaryId : undefined}
        >
          {bank.items.length === 0 ? (
            <p className="m-0 rounded-[8px] border border-dashed border-border bg-surface-raised px-3 py-2.5 text-[13px] leading-[18px] text-muted-foreground">
              本单暂无应收结算项
            </p>
          ) : (
            bank.items.map((item) => {
              const checked = selectedKeys.includes(item.key);
              const rowDisabled =
                item.settled || submitting || Boolean(dispositionMessage);
              return (
                <label
                  key={item.key}
                  className={cn(
                    CHECK_ROW_CLASS,
                    item.settled
                      ? "cursor-not-allowed border-border bg-surface-raised"
                      : "cursor-pointer hover:border-border-hover",
                    checked && "border-primary-border bg-primary-soft/50",
                    rowDisabled && !item.settled && "cursor-not-allowed opacity-60",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={rowDisabled}
                    onChange={() => toggleItem(item.key)}
                    className="size-4 shrink-0 accent-primary disabled:cursor-not-allowed"
                  />
                  <span className="min-w-0 flex-1">
                    <b
                      className={cn(
                        "block text-[13px] leading-[18px] font-semibold",
                        item.settled ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      {item.name}
                    </b>
                    <span
                      className={cn(
                        "block text-[12px] leading-[18px] tabular-nums",
                        item.settled
                          ? "text-pill-green-ink"
                          : "text-muted-foreground",
                      )}
                    >
                      {item.settled
                        ? "已结清"
                        : `未结 · 整项 ${formatAmount(item.total)} 积分`}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] leading-[18px] text-muted-foreground">
                    {item.tag || "公司端"}
                  </span>
                </label>
              );
            })
          )}
        </div>
        {errors.items ? (
          <p id={summaryId} className={cn(FIELD_ERROR_CLASS, "mt-1.5")} role="alert">
            {errors.items}
          </p>
        ) : null}
      </div>

      <div className="rounded-[8px] border border-border bg-surface-raised px-3.5 py-3">
        <div className="flex items-center justify-between gap-3 text-[13px] leading-[18px]">
          <span className="text-muted-foreground">本次到账积分（按所选结算项汇总）</span>
          <span className="font-mono font-semibold whitespace-nowrap text-foreground tabular-nums">
            {formatAmount(selectedCents / 100)} 积分
          </span>
        </div>
        <p className="mt-2 mb-0 text-[12px] leading-[18px] text-muted-foreground">
          {selectedKeys.length === 0
            ? "请选择本次结清的应收结算项；所选结算项整项结清，不支持拆半。"
            : remainingCents <= 0
              ? "本次登记后本单应收全部结清，提醒自动关闭。"
              : `登记后仍有未结应收 ${formatAmount(remainingCents / 100)} 积分，可继续分批到账。`}
        </p>
      </div>

      <VoucherField
        label="批次/到账凭证"
        file={voucher}
        error={errors.voucher}
        disabled={submitting}
        emptyTitle="未上传凭证"
        emptyHint="不强制；批量回款可在导入批次上传批次凭证"
        onChange={handleVoucher}
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={remarkId} className={FORM_LABEL_CLASS}>
          <span>
            备注 <span className="ml-1 text-[12px] font-normal text-muted-foreground">选填</span>
          </span>
          <span className="text-[12px] leading-4 font-normal text-muted-foreground tabular-nums">
            {remark.length}/200
          </span>
        </label>
        <textarea
          id={remarkId}
          value={remark}
          maxLength={200}
          disabled={submitting}
          aria-invalid={Boolean(errors.remark)}
          aria-describedby={errors.remark ? `${remarkId}-error` : undefined}
          placeholder="例如：银行结款，财务根据对账明细单笔补录。"
          onChange={(event) => {
            setRemark(event.target.value);
            setErrors((prev) => ({ ...prev, remark: undefined }));
          }}
          className={FINANCE_TEXTAREA_CLASS}
        />
        {errors.remark ? (
          <p id={`${remarkId}-error`} className={FIELD_ERROR_CLASS} role="alert">
            {errors.remark}
          </p>
        ) : null}
      </div>
    </FinanceDrawer>
  );
}
