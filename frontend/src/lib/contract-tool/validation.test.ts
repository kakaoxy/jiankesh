import assert from "node:assert/strict";
import test from "node:test";

import { createPaymentForm, createSupplementForm } from "./state.ts";
import { p01Form, paymentWith, supplementWith } from "./test-fixtures.ts";
import {
  CLAUSE_ERROR_ORDER,
  PAYMENT_ERROR_ORDER,
  SUPPLEMENT_ERROR_ORDER,
  clearRelatedErrors,
  firstErrorField,
  validateClause,
  validatePayment,
  validateSupplement,
} from "./validation.ts";

test("付款协议空表单：7 项错误 + 文案 + 首个错误 mortgage", () => {
  const errors = validatePayment(createPaymentForm());
  assert.deepEqual(Object.keys(errors), ["mortgage", "buyerLoan", "hasTail", "deposit", "downPayment", "downPaymentTotal", "secondPayment"]);
  assert.equal(errors.mortgage, "请选择上家抵押情况");
  assert.equal(errors.buyerLoan, "请选择下家贷款情况");
  assert.equal(errors.hasTail, "请选择是否有尾款");
  assert.equal(errors.deposit, "请填写金额");
  assert.equal(firstErrorField("payment", errors), "mortgage");
  assert.equal(PAYMENT_ERROR_ORDER[0], "mortgage");
});

test("付款协议完整错误顺序：尾款分支 / 居间方 / 时间", () => {
  const f = paymentWith({
    mortgage: true,
    hasTail: true,
    tailRetained: true,
    custodian: "agency",
    custodianCompany: "",
    buyerLoan: false,
    downPaymentTime: "",
    secondPaymentTime: "",
    handoverTimeWithTail: "",
  });
  const errors = validatePayment(f);
  assert.deepEqual(Object.keys(errors), [
    "custodianCompany",
    "deposit",
    "downPayment",
    "downPaymentTotal",
    "secondPayment",
    "tailAmount",
    "downPaymentTime",
    "secondPaymentTime",
    "handoverTimeWithTail",
  ]);
  assert.equal(errors.custodianCompany, "请填写居间方名称");
  assert.equal(errors.downPaymentTime, "请填写首期款支付时间");
  assert.equal(errors.secondPaymentTime, "请填写二期款支付时间");
  assert.equal(errors.handoverTimeWithTail, "请填写交接时间");
  assert.equal(firstErrorField("payment", errors), "custodianCompany");
});

test("付款协议各校验文案精确", () => {
  const errors = validatePayment(paymentWith({ hasTail: true, tailRetained: true, custodian: null }));
  assert.equal(errors.tailRetained, undefined);
  assert.equal(errors.custodian, "请选择尾款保管方");
  const e2 = validatePayment(paymentWith({ hasTail: true, tailRetained: null }));
  assert.equal(e2.tailRetained, "请选择是否首付中留");
  const e3 = validatePayment(paymentWith({ hasTail: false, handoverTimeNoTail: "" }));
  assert.equal(e3.handoverTimeNoTail, "请填写交接时间");
});

test("补充条款一：顺序与文案", () => {
  const errors = validateSupplement(createSupplementForm());
  assert.deepEqual(Object.keys(errors), [...SUPPLEMENT_ERROR_ORDER].slice(0, 4));
  assert.deepEqual(errors, {
    propertyFee: "请选择物业交接费用是否已含",
    household: "请选择是否有户口",
    relocation: "请选择是否动迁房",
    buyerCount: "请选择乙方人数",
  });
  assert.equal(firstErrorField("supplement", errors), "propertyFee");
  const e2 = validateSupplement(supplementWith({ household: "yes", householdMoveOutDate: " " }));
  assert.equal(e2.householdMoveOutDate, "请填写户口迁出时间");
  assert.equal(firstErrorField("supplement", validateSupplement(supplementWith({ household: "no" }))), "propertyFee");
});

test("违约条款：未选提示与顺序", () => {
  const errors = validateClause({ selected: null });
  assert.equal(errors.selected, "请选择要生成的违约条款");
  assert.deepEqual(Object.keys(errors), [...CLAUSE_ERROR_ORDER]);
  assert.equal(firstErrorField("clause", errors), "selected");
  assert.deepEqual(validateClause({ selected: "article09" }), {});
});

test("clearRelatedErrors：改字段清自身错误并清隐藏分支残留", () => {
  const errs = { hasTail: "x", tailRetained: "x", custodian: "x", custodianCompany: "x", tailAmount: "x", handoverTimeWithTail: "x", handoverTimeNoTail: "x", deposit: "x" };
  const cleaned = clearRelatedErrors("payment", paymentWith({ hasTail: false }), errs, ["hasTail"]);
  assert.equal(cleaned.hasTail, undefined);
  assert.equal(cleaned.tailRetained, undefined);
  assert.equal(cleaned.custodian, undefined);
  assert.equal(cleaned.custodianCompany, undefined);
  assert.equal(cleaned.tailAmount, undefined);
  assert.equal(cleaned.handoverTimeWithTail, undefined);
  assert.equal(cleaned.handoverTimeNoTail, undefined);
  assert.equal(cleaned.deposit, "x");
  const cleaned2 = clearRelatedErrors("supplement", { ...createSupplementForm(), household: "no" }, { householdMoveOutDate: "x" }, ["household"]);
  assert.equal(cleaned2.householdMoveOutDate, undefined);
});

test("D5 金额校验：万元输入 6 位小数为上限、超上限文案", () => {
  const tooPrecise = validatePayment(paymentWith({ ...p01Form(), deposit: "1.2345678" }));
  assert.equal(tooPrecise.deposit, "请输入有效金额，最多 6 位小数");
  const tooBig = validatePayment(paymentWith({ ...p01Form(), deposit: "100000" }));
  assert.equal(tooBig.deposit, "金额不能超过 99,999.999999 万元");
  assert.deepEqual(validatePayment(paymentWith({ ...p01Form(), deposit: "1.234567" })), {});
});
