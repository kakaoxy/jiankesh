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
  createFinancePayment,
  type FinanceOrderDetailResponse,
} from "@/lib/api/finance";
import {
  amountToCents,
  formatAmount,
  parsePositiveAmount,
  sanitizeAmountInput,
  toAmountNumber,
} from "@/lib/finance/format";
import { cn } from "@/lib/utils";

import {
  createIdempotencyKey,
  DrawerSummary,
  FIELD_ERROR_CLASS,
  FIELD_HINT_CLASS,
  FORM_ERROR_CLASS,
  FORM_LABEL_CLASS,
  VoucherField,
  validateVoucherFile,
} from "./shared";

type AmountCheck =
  | { state: "valid"; cents: number; normalized: string }
  | { state: "invalid"; message: string; cents: number | null };

// 与后端 _AMOUNT_RE 对齐：格式合法的负数（含规范千分位）提示「需大于 0」，`+100`/非法分隔仍按格式错误。
const NEGATIVE_AMOUNT_RE = /^-(?:\d+|\d{1,3}(?:[ ,]\d{3})+)(?:\.\d{1,2})?$/;

function checkAmount(raw: string, maxCents: number): AmountCheck {
  if (NEGATIVE_AMOUNT_RE.test(raw)) {
    return { state: "invalid", message: "本次付款积分需大于 0", cents: null };
  }
  // raw 已经过 sanitizeAmountInput：只接受纯数字小数；千分位/全角已在清洗时按规范分组归一。
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { state: "invalid", message: "请输入正确的积分数值（最多两位小数）", cents: null };
  }
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) {
    return { state: "invalid", message: "请输入正确的积分数值（最多两位小数）", cents: null };
  }
  const parsed = parsePositiveAmount(raw);
  if (!parsed.ok) {
    return { state: "invalid", message: "本次付款积分需大于 0", cents: Math.round(numeric * 100) };
  }
  if (parsed.cents > maxCents) {
    return {
      state: "invalid",
      message: `本次付款不能超过未付积分 ${formatAmount(maxCents / 100)} 积分`,
      cents: parsed.cents,
    };
  }
  return { state: "valid", cents: parsed.cents, normalized: (parsed.cents / 100).toFixed(2) };
}

type FieldErrors = {
  amount?: string;
  paidDate?: string;
  remark?: string;
  voucher?: string;
};

type Props = {
  detail: FinanceOrderDetailResponse;
  onClose: () => void;
  onSuccess: (updated: FinanceOrderDetailResponse, message: string) => void;
  onRefresh: () => Promise<boolean>;
};

export function PaymentDrawer({ detail, onClose, onSuccess, onRefresh }: Props) {
  const { toast } = useToast();
  const { payable } = detail;
  const amountId = React.useId();
  const amountHelpId = React.useId();
  const dateId = React.useId();
  const remarkId = React.useId();

  const maxCents = amountToCents(payable.payable_out);
  const initialAmount = toAmountNumber(payable.payable_out).toFixed(2);
  const [amountInput, setAmountInput] = React.useState(initialAmount);
  const [paidDate, setPaidDate] = React.useState(detail.today);
  const [voucher, setVoucher] = React.useState<File | null>(null);
  const [remark, setRemark] = React.useState("");
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [syncedMaxCents, setSyncedMaxCents] = React.useState(maxCents);
  const [conflictStale, setConflictStale] = React.useState(false);
  const idempotencyRef = React.useRef<{ key: string; signature: string } | null>(null);

  // 409/422 刷新详情后未付余额可能变化（尤其被并发付清）：重置默认金额并清掉旧金额错误，
  // 避免继续用旧金额算出「超过未付 0.00」与旧金额按钮。
  if (syncedMaxCents !== maxCents) {
    setSyncedMaxCents(maxCents);
    setAmountInput(maxCents > 0 ? (maxCents / 100).toFixed(2) : "");
    setErrors((prev) => ({ ...prev, amount: undefined }));
    setFormError(null);
    setConflictStale(false);
  }

  const amountCheck = checkAmount(amountInput, maxCents);
  const dateError =
    errors.paidDate ??
    (!paidDate
      ? "请选择付款日期"
      : paidDate > detail.today
        ? "付款日期不能晚于今天"
        : undefined);

  const dispositionMessage = !detail.disbursed
    ? "订单未放款，暂不能登记付款"
    : maxCents <= 0
      ? "本单应付已结清"
      : null;

  // 已结清/未放款时由 disposition 接管提示：不显示「超过未付 0.00」等按旧输入推导的金额错误与结果提示。
  const amountError = dispositionMessage
    ? undefined
    : (errors.amount ?? (amountCheck.state === "invalid" ? amountCheck.message : undefined));

  const resultHint =
    amountCheck.state === "valid" &&
    !dispositionMessage &&
    !errors.amount &&
    !conflictStale
      ? amountCheck.cents === maxCents
        ? "本次登记后本单员工应付全部付清，提醒自动关闭。"
        : `登记后仍有未付员工应付 ${formatAmount((maxCents - amountCheck.cents) / 100)} 积分，可继续分笔付款。`
      : null;

  const buttonAmount =
    amountCheck.state === "valid"
      ? amountCheck.cents / 100
      : amountCheck.cents !== null && amountCheck.cents > 0
        ? amountCheck.cents / 100
        : toAmountNumber(payable.payable_out);
  const submitLabel = submitting
    ? "正在登记…"
    : dispositionMessage
      ? detail.disbursed
        ? "本单应付已结清"
        : "订单未放款"
      : `确认付款 ${formatAmount(buttonAmount)} 积分`;

  function handleAmountChange(raw: string) {
    setAmountInput(sanitizeAmountInput(raw));
    setErrors((prev) => ({ ...prev, amount: undefined }));
    setFormError(null);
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
    if (amountCheck.state !== "valid") next.amount = amountCheck.message;
    if (!paidDate) next.paidDate = "请选择付款日期";
    else if (paidDate > detail.today) next.paidDate = "付款日期不能晚于今天";
    if (remark.trim().length > 200) next.remark = "备注不能超过 200 字";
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
    if (amountCheck.state !== "valid") return;
    const amountToSubmit = amountCheck.normalized;
    // 幂等键绑定表单内容：内容未变的重试（网络错误/409/422）复用同 key；任一字段变化生成新 key。
    const signature = JSON.stringify([
      amountToSubmit,
      paidDate,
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
      const updated = await createFinancePayment(
        detail.id,
        {
          amount: amountToSubmit,
          paid_date: paidDate,
          remark: remark.trim() || undefined,
          voucher,
        },
        idempotencyKey,
      );
      onSuccess(
        updated,
        `已登记员工付款 ${formatAmount(amountToSubmit)} 积分，只冲减应付总额`,
      );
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
        if (fieldErrors.amount) mapped.amount = fieldErrors.amount;
        if (fieldErrors.paid_date) mapped.paidDate = fieldErrors.paid_date;
        if (fieldErrors.remark) mapped.remark = fieldErrors.remark;
        if (fieldErrors.voucher) mapped.voucher = fieldErrors.voucher;
        setErrors(mapped);
        if (Object.keys(mapped).length === 0) setFormError(error.message);
        toast({ title: "登记付款失败", description: error.message, variant: "error" });
        if (error.status === 409 || mapped.amount) {
          // 409：未放款/已付清；422 fieldErrors.amount：并发登记后按锁内最新余额判定超付。
          // 两者都需拉取最新详情，避免抽屉继续展示旧的未付余额、上限与结果提示。
          const refreshed = await onRefresh();
          if (!refreshed) {
            // 刷新失败时无法确认最新余额：锁定提交并隐藏成功预测，等待用户重试刷新或关闭抽屉。
            setConflictStale(true);
          }
        }
      } else {
        setFormError("网络异常，请稍后重试。");
        toast({ title: "登记付款失败", description: "网络异常，请稍后重试。", variant: "error" });
      }
    } finally {
      setSubmitting(false);
    }
  }

  const alertMessage = dispositionMessage ?? formError;
  const submitDisabled =
    submitting ||
    conflictStale ||
    Boolean(dispositionMessage) ||
    Boolean(errors.amount) ||
    amountCheck.state !== "valid" ||
    Boolean(dateError);

  return (
    <FinanceDrawer
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="登记员工付款"
      description="登记本次实付积分，只冲减订单的应付总额与未付余额，不按销售政策/垫付补贴分项归集。"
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
            {submitLabel}
          </ActionButton>
        </>
      }
    >
      <DrawerSummary
        title={`${payable.sale_name || "—"} · 销售`}
        subtitle={
          <>
            {detail.finance_no} · {detail.client_name || "—"} ·{" "}
            {detail.advance_subsidy ? "已标记垫付" : "未标记垫付"} ·{" "}
            <span className="whitespace-nowrap">到期 {payable.due_date ?? "—"}</span>
          </>
        }
        asideLabel="未付员工应付"
        asideValue={`${formatAmount(payable.payable_out)} 积分`}
      />

      {alertMessage ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className={cn(FORM_ERROR_CLASS, "mb-0")} role="alert">
            {alertMessage}
          </p>
          {conflictStale ? (
            <ActionButton
              variant="secondary"
              size="xs"
              onClick={async () => {
                const refreshed = await onRefresh();
                if (refreshed) setConflictStale(false);
              }}
            >
              刷新详情
            </ActionButton>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3.5 min-[480px]:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={amountId} className={FORM_LABEL_CLASS}>
            <span>
              本次实付{" "}
              <em className="ml-1 text-[12px] font-medium not-italic text-primary-text">积分</em>
            </span>
          </label>
          <input
            id={amountId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={amountInput}
            disabled={submitting || Boolean(dispositionMessage)}
            aria-invalid={Boolean(amountError)}
            aria-describedby={amountHelpId}
            onChange={(event) => handleAmountChange(event.target.value)}
            className={cn(
              FINANCE_INPUT_CLASS,
              "font-mono tabular-nums",
              amountError && "border-danger focus:border-danger focus:ring-danger/20",
            )}
          />
          {amountError ? (
            <p id={amountHelpId} className={FIELD_ERROR_CLASS} role="alert">
              {amountError}
            </p>
          ) : (
            <p id={amountHelpId} className={FIELD_HINT_CLASS}>
              最多可登记 {formatAmount(payable.payable_out)} 积分，可一次或分笔付款
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={dateId} className={FORM_LABEL_CLASS}>
            <span>付款日期</span>
            <span className="text-[12px] leading-4 font-normal text-muted-foreground">
              必填 · 不晚于今天
            </span>
          </label>
          <input
            id={dateId}
            type="date"
            value={paidDate}
            max={detail.today}
            disabled={submitting}
            aria-invalid={Boolean(dateError)}
            aria-describedby={dateError ? `${dateId}-error` : undefined}
            onChange={(event) => {
              setPaidDate(event.target.value);
              setErrors((prev) => ({ ...prev, paidDate: undefined }));
            }}
            className={FINANCE_INPUT_CLASS}
          />
          {dateError ? (
            <p id={`${dateId}-error`} className={FIELD_ERROR_CLASS} role="alert">
              {dateError}
            </p>
          ) : null}
        </div>
      </div>

      <VoucherField
        label="付款附件"
        file={voucher}
        error={errors.voucher}
        disabled={submitting}
        emptyTitle="未上传附件"
        emptyHint="上传入口选填，不作付款前置条件"
        onChange={handleVoucher}
      />

      <div className="rounded-[8px] border border-border bg-surface-raised px-4 py-3">
        <b className="block text-[13px] leading-[18px] font-semibold text-foreground">
          本次付款只冲减应付总额
        </b>
        <p className="mt-1 mb-0 text-[12px] leading-[18px] text-muted-foreground">
          应付合计 {formatAmount(payable.payable_total)} 积分 · 累计已付{" "}
          {formatAmount(payable.payable_paid)} 积分 · 未付 {formatAmount(payable.payable_out)}{" "}
          积分。不把本次积分分配到对公/对私/阶段/特别/垫付等具体政策项。
        </p>
      </div>

      {resultHint ? (
        <p
          role="status"
          className={cn(
            "m-0 text-[12px] leading-[18px] font-medium",
            amountCheck.state === "valid" && amountCheck.cents === maxCents
              ? "text-pill-green-ink"
              : "text-foreground",
          )}
        >
          {resultHint}
        </p>
      ) : null}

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
          placeholder="例如：本次支付销售积分部分款项。"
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
