import assert from "node:assert/strict";
import test from "node:test";

import { buildPaymentDoc } from "./payment-doc.ts";
import { p01Form, p02Form, p03Form, p04Form, paymentWith, textOf } from "./test-fixtures.ts";

test("P-01：有抵押 / 有贷款 / 有尾款 / 首付中留是 / 保管乙方 → 7 条", () => {
  const doc = buildPaymentDoc(p01Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 7);
  assert.equal(texts.filter((t) => /^\d+、/.test(t)).length, 7);
  assert.ok(texts.some((t) => t.startsWith("2.1 预约还款")));
  assert.ok(texts.some((t) => t.startsWith("3.1 甲方同意乙方通过向贷款银行申请人民币")));
  assert.ok(texts.some((t) => t.startsWith("3.4 贷款差额的补足")));
  assert.ok(texts.some((t) => t.startsWith("4.1 过户：待乙方之贷款申请经贷款银行审核通过后七个工作日内，且")));
  assert.ok(texts.some((t) => t.includes("1.3 甲方同意") && t.includes("由乙方保管")));
  assert.ok(texts.some((t) => t.includes("6、关于尾款的支付")));
  assert.ok(texts.some((t) => t.startsWith("7、若甲、乙双方")));
  for (const [upper, amount] of [
    ["伍万元整", "1.1"],
    ["贰佰万元整", "1.2"],
    ["叁佰万元整", "如此"],
    ["捌拾万元整", "3.1"],
    ["壹拾伍万元整", "1.3"],
  ] as const) {
    assert.ok(texts.some((t) => t.includes(upper)), `${amount} ${upper}`);
  }
  assert.ok(doc.blocks.some((b) => b.segs.some((s) => s.m)));
});

test("D5：万元输入 → 合同条款仍输出元文本（50000元整【大写：伍万元整】）", () => {
  const text = textOf(buildPaymentDoc(p01Form()).blocks).join("\n");
  assert.ok(text.includes("人民币50000元整【大写：伍万元整】"));
  assert.ok(text.includes("2000000元整【大写：贰佰万元整】"));
  assert.ok(text.includes("3000000元整【大写：叁佰万元整】"));
  assert.ok(text.includes("800000元整【大写：捌拾万元整】"));
  assert.ok(text.includes("150000元整【大写：壹拾伍万元整】"));
});

test("P-02：无抵押 / 无贷款 / 无尾款 → 5 条，单句二期、4.1 旧文案、末条 5", () => {
  const doc = buildPaymentDoc(p02Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 5);
  assert.equal(texts.filter((t) => /^\d+、/.test(t)).length, 5);
  assert.equal(texts.some((t) => t.includes("预约还款")), false);
  assert.equal(texts.some((t) => t.includes("1.3 甲方同意")), false);
  assert.equal(texts.some((t) => t.includes("关于尾款的支付")), false);
  assert.ok(texts.some((t) => t.startsWith("乙方应于甲乙双方共赴该不动产所在区不动产登记事务中心申请办理产权过户当日内向甲方支付第二期房价款计人民币")));
  assert.ok(texts.some((t) => t.startsWith("3.1 过户：最晚不得超过本合同正文第六条约定日期")));
  assert.ok(texts.some((t) => t.includes("待甲方收到所有房价款后七日内，甲乙双方应按照本合同")));
  assert.ok(texts.some((t) => t.startsWith("5、若甲、乙双方")));
  assert.ok(texts.some((t) => t.includes("叁万元整")));
  assert.ok(texts.some((t) => t.includes("壹佰伍拾万元整")));
  assert.ok(texts.some((t) => t.includes("贰佰万元整")));
  assert.ok(texts.some((t) => t.includes("陆拾万元整")));
});

test("P-03：尾款有、首付中留否 → 无 1.3，尾款条保管方为乙方，7 条", () => {
  const doc = buildPaymentDoc(p03Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 7);
  assert.equal(texts.some((t) => t.includes("1.3 甲方同意")), false);
  assert.equal(texts.some((t) => t.includes("由乙方保管")), false);
  assert.ok(texts.some((t) => t.includes("由乙方向甲方支付尾款计人民币")));
});

test("P-04：首付中留是、居间方、公司名 → 1.3 与尾款条均「居间方（某某地产）」", () => {
  const doc = buildPaymentDoc(p04Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 7);
  assert.equal(texts.filter((t) => t.includes("居间方（某某地产）")).length, 2);
  assert.ok(texts.some((t) => t.includes("1.3 甲方同意") && t.includes("由居间方（某某地产）保管")));
  assert.ok(texts.some((t) => t.includes("由居间方（某某地产）向甲方支付尾款")));
});

test("条款编号矩阵：抵押 × 尾款 → 7 / 6 / 6 / 5", () => {
  const matrix: [boolean, boolean, number][] = [
    [true, true, 7],
    [true, false, 6],
    [false, true, 6],
    [false, false, 5],
  ];
  for (const [mortgage, hasTail, expected] of matrix) {
    const form = paymentWith({ ...p01Form(), mortgage, hasTail });
    const doc = buildPaymentDoc(form);
    assert.equal(doc.count, expected, `${mortgage}/${hasTail}`);
    const texts = textOf(doc.blocks);
    assert.ok(texts.some((t) => t.startsWith(`${expected}、若甲、乙双方`)));
    assert.equal(texts.filter((t) => /^\d+、/.test(t)).length, expected);
  }
});

test("贷款有/无：二期结构 3.1–3.4 与单句二选一", () => {
  const loanYes = textOf(buildPaymentDoc(paymentWith({ ...p01Form(), buyerLoan: true })).blocks);
  const loanNo = textOf(buildPaymentDoc(paymentWith({ ...p01Form(), buyerLoan: false })).blocks);
  assert.ok(loanYes.some((t) => t.startsWith("3.1 甲方同意乙方通过向贷款银行申请人民币")));
  assert.equal(loanNo.some((t) => t.includes("贷款申请：")), false);
  assert.ok(loanNo.some((t) => t.startsWith("乙方应于甲乙双方共赴")));
  assert.ok(loanNo.some((t) => t.startsWith("4.1 过户：最晚不得超过")));
  assert.ok(loanYes.some((t) => t.includes("待乙方之贷款申请经贷款银行审核通过后七个工作日内，且")));
});
