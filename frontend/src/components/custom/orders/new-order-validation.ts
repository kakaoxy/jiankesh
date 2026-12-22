import { isValidIdCard, isValidPhone } from "@/lib/orders/order-no";
import type { FieldErrors, FormState } from "@/components/custom/orders/new-order-form";

export function validateNewOrderForm({
  form,
  isCombo,
  isCommercial,
  needsAgency,
}: {
  form: FormState;
  isCombo: boolean;
  isCommercial: boolean;
  needsAgency: boolean;
}): FieldErrors {
  const next: FieldErrors = {};
  const contractAmount = Number(form.contractAmount);
  const commercialAmount = Number(form.commercialAmount || 0);
  const fundAmount = Number(form.fundAmount || 0);
  const loanAmount = isCombo ? commercialAmount + fundAmount : Number(form.amount);
  const storeId = form.storeId;
  if (!form.salesId) next.salesId = "请选择销售人";
  if (!storeId) next.storeId = "请选择签单门店";
  if (!form.loanMethod) next.loanMethod = "请选择贷款方式";
  if (!form.signDate) next.signDate = "请填写签单日期";
  if (!form.signTime) next.signTime = "请填写签单时间";
  // 064：签单地址报单必填，2–200 字与派单/签单确认同值。
  const address = form.address.trim();
  if (!address) next.address = "请填写签单地址";
  else if (address.length < 2) next.address = "签单地址至少 2 个字";
  if (form.contractAmount.trim() && (!Number.isFinite(contractAmount) || contractAmount <= 0)) {
    next.contractAmount = "合同价必须大于 0";
  }
  if (isCombo) {
    if (!Number.isFinite(commercialAmount) || commercialAmount <= 0) {
      next.commercialAmount = "组合贷商贷金额必须大于 0";
    }
    if (!Number.isFinite(fundAmount) || fundAmount <= 0) {
      next.fundAmount = "组合贷公积金金额必须大于 0";
    }
  } else if (isCommercial && (!Number.isFinite(loanAmount) || loanAmount <= 0)) {
    next.amount = "商贷金额必须大于 0";
  } else if (form.amount.trim() && (!Number.isFinite(loanAmount) || loanAmount <= 0)) {
    next.amount = "贷款金额必须大于 0";
  }
  const name = form.clientName.trim();
  if (name && name.length < 2) next.clientName = "姓名至少 2 个字";
  else if (name.length > 50) next.clientName = "姓名不能超过 50 个字";
  const idCard = form.clientIdCard.trim();
  if (idCard && !isValidIdCard(idCard)) next.clientIdCard = "请填写 15/18 位身份证号（末位可为 X）";
  const phone = form.clientPhone.trim();
  if (phone && !isValidPhone(phone)) next.clientPhone = "请填写正确的手机号或固话";
  if (form.contractAmount.trim() && loanAmount > contractAmount) {
    if (isCombo) next.commercialAmount = "商贷与公积金合计不能超过合同价";
    else if (isCommercial) next.amount = "商贷金额不能超过合同价";
    else next.amount = "贷款金额不能超过合同价";
  }
  if (needsAgency && !form.agency) next.agency = "请选择监管机构";
  return next;
}

/** 服务端字段错误 → 本地表单字段。 */
export function mapNewOrderServerErrors(
  fieldErrors: Record<string, string>,
  isCombo: boolean,
): FieldErrors {
  const mapped: FieldErrors = {};
  for (const [field, message] of Object.entries(fieldErrors)) {
    if (field === "customer_name") mapped.clientName = message;
    else if (field === "customer_phone") mapped.clientPhone = message;
    else if (field === "customer_id_card") mapped.clientIdCard = message;
    else if (field === "contract_amount") mapped.contractAmount = message;
    else if (field === "commercial_loan_amount") {
      mapped[isCombo ? "commercialAmount" : "amount"] = message;
    } else if (field === "fund_loan_amount") {
      mapped[isCombo ? "fundAmount" : "amount"] = message;
    } else if (field === "loan_amount") {
      mapped.amount = message;
    } else if (field === "appointment_date") mapped.signDate = message;
    else if (field === "appointment_time") mapped.signTime = message;
    else if (field === "appointment_address") mapped.address = message;
    else if (field === "store_id") mapped.storeId = message;
    else if (field === "agent_id") mapped.agentId = message;
    else if (field === "sales_id") mapped.salesId = message;
    else if (field === "marriage") mapped.marriage = message;
    else if (field === "work_type") mapped.work = message;
    else if (field === "loan_method") mapped.loanMethod = message;
    else if (field === "loan_count") mapped.loanCount = message;
    else if (field === "supervision") mapped.supervision = message;
    else if (field === "supervision_agency") mapped.agency = message;
    else if (field === "supervision_agency_name") mapped.agency = message;
    else if (field === "special_note") mapped.remark = message;
  }
  return mapped;
}
