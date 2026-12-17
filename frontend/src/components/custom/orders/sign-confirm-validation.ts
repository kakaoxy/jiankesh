import { todayISO } from "@/lib/orders/presentation";
import { isValidIdCard, isValidPhone, isOrderNo, orderNoMonth, yearMonthOf } from "@/lib/orders/order-no";
import type { EditBlock, FieldErrors, SignFormState } from "@/lib/orders/sign-form";

export type SignBlockErrorsContext = {
  form: SignFormState;
  bankBranchId: number | null;
  officerId: number | null;
  needsAgency: boolean;
  costValue: number;
  contractValue: number;
  loanValue: number;
  commercialValue: number;
  fundValue: number;
  isCombo: boolean;
  nonComboAmountLabel: string;
};

export function getSignBlockErrors(block: EditBlock, context: SignBlockErrorsContext): FieldErrors {
  const {
    form,
    bankBranchId,
    officerId,
    needsAgency,
    costValue,
    contractValue,
    loanValue,
    commercialValue,
    fundValue,
    isCombo,
    nonComboAmountLabel,
  } = context;
  const next: FieldErrors = {};
  if (block === "basic") {
    if (!form.signDate) next.date = "请选择签单日期";
    else if (form.signDate > todayISO()) next.date = "签单日期不得晚于今天";
    if (!form.address.trim()) next.address = "请填写签单地址";
    else if (form.address.trim().length < 2) next.address = "签单地址至少 2 个字";
    if (!form.storeId) next.store = "请选择签单门店";
    if (!form.salesId) next.sales = "请选择销售人";
    const orderNoValue = form.orderNo.trim().toUpperCase();
    if (orderNoValue && !isOrderNo(orderNoValue)) {
      next.orderNo = "订单编号格式不正确，应为 JK+签单年月+至少 3 位序号";
    } else if (orderNoValue && orderNoMonth(orderNoValue) !== yearMonthOf(form.signDate)) {
      next.orderNo = "订单编号年月需与签单日期一致";
    }
  }
  if (block === "loan") {
    if (!form.contractAmount.trim() || !Number.isFinite(contractValue) || contractValue <= 0) {
      next.contractAmount = "合同价必须大于 0";
    }
    if (!form.loanMethod) next.loanMethod = "请选择贷款方式";
    if (!form.loanCount) next.loanCount = "请选择贷款套数";
    if (isCombo) {
      if (!form.commercialAmount.trim() || commercialValue <= 0) {
        next.commercialAmount = "组合贷商贷金额必须大于 0";
      }
      if (!form.fundAmount.trim() || fundValue <= 0) {
        next.fundAmount = "组合贷公积金金额必须大于 0";
      }
      if (contractValue > 0 && loanValue > contractValue) {
        next.commercialAmount = "商贷与公积金合计不能大于合同价";
      }
    } else if (!form.loanAmount.trim() || !Number.isFinite(loanValue) || loanValue <= 0) {
      next.loanAmount = `${nonComboAmountLabel}必须大于 0`;
    } else if (contractValue > 0 && loanValue > contractValue) {
      next.loanAmount = `${nonComboAmountLabel}不能大于合同价`;
    }
  }
  if (block === "customer") {
    const name = form.clientName.trim();
    if (!name) next.clientName = "请填写主贷人姓名";
    else if (name.length < 2) next.clientName = "姓名至少 2 个字";
    else if (name.length > 50) next.clientName = "姓名不超过 50 个字";
    const phone = form.clientPhone.trim();
    if (phone && !isValidPhone(phone)) next.clientPhone = "请填写正确的手机号或固话";
    const idCard = form.clientIdCard.trim();
    if (idCard && !isValidIdCard(idCard)) {
      next.clientIdCard = "请填写 15/18 位身份证号（末位可为 X）";
    }
    // 040：物业地址随客户信息区块校验，首错顺序排在客户字段之后。
    if (!form.propertyAddress.trim()) next.propertyAddress = "请填写物业地址";
    else if (form.propertyAddress.trim().length < 2) {
      next.propertyAddress = "物业地址至少 2 个字";
    }
  }
  if (block === "institution") {
    if (!bankBranchId) next.bank = "请选择签单机构";
    if (!officerId) next.officer = "请选择信贷员";
    if (!form.supervision) next.supervision = "请选择监管情况";
    if (needsAgency && !form.agency) next.agency = "请选择监管机构";
    if (needsAgency && form.agency === "其他机构" && !form.otherAgency.trim()) {
      next.agency = "请填写监管机构名称";
    }
  }
  if (block === "policy" && form.costIncurred && costValue === 0) {
    next.cost = "有支出时成本金额不能为 0";
  }
  return next;
}
