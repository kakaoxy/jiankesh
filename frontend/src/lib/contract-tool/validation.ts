import { amountError } from "./amount.ts";
import type { ClauseForm, PaymentForm, SupplementForm, TextTabId, ValidationErrors } from "./types.ts";

export const PAYMENT_ERROR_ORDER = [
  "mortgage",
  "buyerLoan",
  "hasTail",
  "tailRetained",
  "custodian",
  "custodianCompany",
  "deposit",
  "downPayment",
  "downPaymentTotal",
  "secondPayment",
  "tailAmount",
  "downPaymentTime",
  "secondPaymentTime",
  "handoverTimeWithTail",
  "handoverTimeNoTail",
] as const;

export const SUPPLEMENT_ERROR_ORDER = [
  "propertyFee",
  "household",
  "relocation",
  "buyerCount",
  "householdMoveOutDate",
] as const;

export const CLAUSE_ERROR_ORDER = ["selected"] as const;

export function validatePayment(f: PaymentForm): ValidationErrors {
  const e: ValidationErrors = {};
  if (f.mortgage == null) e.mortgage = "请选择上家抵押情况";
  if (f.buyerLoan == null) e.buyerLoan = "请选择下家贷款情况";
  if (f.hasTail == null) e.hasTail = "请选择是否有尾款";
  if (f.hasTail === true && f.tailRetained == null) e.tailRetained = "请选择是否首付中留";
  if (f.hasTail === true && f.tailRetained === true && f.custodian == null) e.custodian = "请选择尾款保管方";
  if (f.hasTail === true && f.tailRetained === true && f.custodian === "agency" && !String(f.custodianCompany || "").trim())
    e.custodianCompany = "请填写居间方名称";
  (["deposit", "downPayment", "downPaymentTotal", "secondPayment"] as const).forEach((k) => {
    const msg = amountError(f[k]);
    if (msg) e[k] = msg;
  });
  if (f.hasTail === true) {
    const msg = amountError(f.tailAmount);
    if (msg) e.tailAmount = msg;
  }
  if (!String(f.downPaymentTime || "").trim()) e.downPaymentTime = "请填写首期款支付时间";
  if (f.buyerLoan === false && !String(f.secondPaymentTime || "").trim()) e.secondPaymentTime = "请填写二期款支付时间";
  if (f.hasTail === true && !String(f.handoverTimeWithTail || "").trim()) e.handoverTimeWithTail = "请填写交接时间";
  if (f.hasTail === false && !String(f.handoverTimeNoTail || "").trim()) e.handoverTimeNoTail = "请填写交接时间";
  return e;
}

export function validateSupplement(f: SupplementForm): ValidationErrors {
  const e: ValidationErrors = {};
  if (!f.propertyFee) e.propertyFee = "请选择物业交接费用是否已含";
  if (!f.household) e.household = "请选择是否有户口";
  if (!f.relocation) e.relocation = "请选择是否动迁房";
  if (!f.buyerCount) e.buyerCount = "请选择乙方人数";
  if (f.household === "yes" && !String(f.householdMoveOutDate || "").trim()) e.householdMoveOutDate = "请填写户口迁出时间";
  return e;
}

export function validateClause(f: ClauseForm): ValidationErrors {
  const e: ValidationErrors = {};
  if (!f.selected) e.selected = "请选择要生成的违约条款";
  return e;
}

/** 按设计稿的定位顺序找首个错误字段（用于聚焦）。 */
export function firstErrorField(mod: TextTabId, errors: ValidationErrors): string | null {
  const order: readonly string[] =
    mod === "payment" ? PAYMENT_ERROR_ORDER : mod === "supplement" ? SUPPLEMENT_ERROR_ORDER : CLAUSE_ERROR_ORDER;
  return order.find((k) => errors[k]) ?? null;
}

/**
 * 改动字段后清除相关错误（设计稿 setField 的口径）：
 * 被改的字段先清；隐藏分支上的残留错误一并清，避免改完还挂在已隐藏字段上。
 */
export function clearRelatedErrors(
  mod: TextTabId,
  form: PaymentForm | SupplementForm | ClauseForm,
  errors: ValidationErrors,
  patchedKeys: string[],
): ValidationErrors {
  const errs: ValidationErrors = { ...errors };
  patchedKeys.forEach((k) => delete errs[k]);
  if (mod === "payment") {
    const f = form as PaymentForm;
    if (f.hasTail !== true) {
      ["tailRetained", "custodian", "custodianCompany", "tailAmount", "handoverTimeWithTail", "handoverTimeNoTail"].forEach((k) => delete errs[k]);
    } else {
      delete errs.handoverTimeNoTail;
    }
    if (f.hasTail === false) delete errs.handoverTimeWithTail;
    if (f.tailRetained !== true) {
      delete errs.custodian;
      delete errs.custodianCompany;
    }
    if (f.custodian !== "agency") delete errs.custodianCompany;
    if (f.buyerLoan === true) delete errs.secondPaymentTime;
  }
  if (mod === "supplement" && (form as SupplementForm).household !== "yes") delete errs.householdMoveOutDate;
  return errs;
}
