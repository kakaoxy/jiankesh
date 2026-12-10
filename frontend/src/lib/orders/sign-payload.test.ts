import assert from "node:assert/strict";
import { test } from "node:test";

import type { Order } from "./types.ts";
import type { SignFormState } from "./sign-form.ts";
import { initialForm } from "./sign-form.ts";
import { buildSignConfirmPayload } from "./sign-payload.ts";

function makeOrder(overrides: Partial<Order>): Order {
  return {
    key: "JK20261200001",
    clientName: "测试客户",
    clientPhone: "13800000000",
    clientIdCard: "110101199001010000",
    store: "测试门店",
    sales: "测试销售",
    owner: "测试跟单",
    stage: "sign",
    approvalResult: "pending",
    businessConfirm: "pending",
    contractAmount: 500,
    amount: 300,
    propertyAddress: "上海市浦东新区测试路 1 号 101 室",
    supervision: "不监管",
    updatedAt: "12-05 10:00",
    createdAt: "12-01 10:00",
    createdOn: "2026-12-01",
    timeline: [],
    reassignments: [],
    storeId: 11,
    agentId: 22,
    salesId: 33,
    ...overrides,
  };
}

function makeForm(overrides: Partial<SignFormState>): SignFormState {
  return {
    ...initialForm(makeOrder({})),
    signDate: "2026-12-07",
    address: "上海市浦东新区测试路 1 号",
    supervision: "不监管",
    ...overrides,
  };
}

const base = {
  bankBranchId: 101,
  officerId: 202,
  policyForm: { side: "pri" as const, pubSubsidy: false, stageApplied: false, specialApplied: false },
  salesPolicy: null,
  contractValue: 500,
  loanValue: 300,
  commercialValue: 0,
  fundValue: 0,
  isCombo: false,
  needsAgency: false,
};

test("归属未变化时不提交 store_id/agent_id/sales_id，避免后端重复校验停用经纪人", () => {
  const payload = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({ storeId: 11, agentId: 22, salesId: 33 }),
  });
  assert.equal(payload.store_id, null);
  assert.equal(payload.agent_id, null);
  assert.equal(payload.sales_id, null);
  assert.equal(payload.property_address, "上海市浦东新区测试路 1 号 101 室");
  assert.equal("follow_up_id" in payload, false);
  assert.equal("receiver_id" in payload, false);
});

test("换门店时同时提交新门店与经纪人，后端会先清空再重建归属", () => {
  const payload = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({ storeId: 12, agentId: 24, salesId: 33 }),
  });
  assert.equal(payload.store_id, 12);
  assert.equal(payload.agent_id, 24);
  assert.equal(payload.sales_id, null);
});

test("只换经纪人/销售人时仅提交变化项", () => {
  const payload = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({ storeId: 11, agentId: 25, salesId: 34 }),
  });
  assert.equal(payload.store_id, null);
  assert.equal(payload.agent_id, 25);
  assert.equal(payload.sales_id, 34);
});

test("组合贷拆分按分转元，非组合贷清空拆分字段", () => {
  const combo = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({
      storeId: 11,
      agentId: 22,
      salesId: 33,
      loanMethod: "组合贷",
      commercialAmount: "180",
      fundAmount: "120",
    }),
    isCombo: true,
    commercialValue: 180,
    fundValue: 120,
    loanValue: 300,
  });
  assert.equal(combo.contract_amount, "5000000.00");
  assert.equal(combo.loan_amount, "3000000.00");
  assert.equal(combo.commercial_loan_amount, "1800000.00");
  assert.equal(combo.fund_loan_amount, "1200000.00");

  const single = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({ storeId: 11, agentId: 22, salesId: 33 }),
  });
  assert.equal(single.commercial_loan_amount, null);
  assert.equal(single.fund_loan_amount, null);
});

test("负成本与监管机构别名原样提交", () => {
  const payload = buildSignConfirmPayload({
    ...base,
    order: makeOrder({}),
    form: makeForm({
      storeId: 11,
      agentId: 22,
      salesId: 33,
      costIncurred: true,
      costAmount: "-300",
      costNote: "返点折让",
      agency: "其他机构",
      otherAgency: "某某担保",
    }),
    needsAgency: true,
  });
  assert.equal(payload.has_cost, true);
  assert.equal(payload.cost_amount, "-300");
  assert.equal(payload.cost_note, "返点折让");
  assert.equal(payload.supervision_agency, "其他");
  assert.equal(payload.supervision_agency_name, "某某担保");
});

test("纯公积金没有商贷金额：政策基数 0，阶段/特别/对公补贴一律不提交", () => {
  const payload = buildSignConfirmPayload({
    ...base,
    order: makeOrder({ loanMethod: "公积金" }),
    form: makeForm({ loanMethod: "公积金", storeId: 11, agentId: 22, salesId: 33 }),
    policyForm: { side: "pub", pubSubsidy: true, stageApplied: true, specialApplied: true },
    loanValue: 300,
  });
  assert.equal(payload.sales_pub_subsidy, false);
  assert.equal(payload.sales_stage_applied, false);
  assert.equal(payload.sales_special_applied, false);
});
