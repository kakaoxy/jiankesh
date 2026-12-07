import assert from "node:assert/strict";
import { test } from "node:test";

import type { Order } from "./types.ts";
import { BLOCK_ERROR_KEYS, BLOCK_ORDER, FIELD_BLOCK, initialForm } from "./sign-form.ts";

function makeOrder(overrides: Partial<Order>): Order {
  return {
    key: "JK20261200001",
    clientName: "未填写",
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
    supervision: "暂不确定",
    updatedAt: "12-05 10:00",
    createdAt: "12-01 10:00",
    createdOn: "2026-12-01",
    timeline: [],
    reassignments: [],
    ...overrides,
  };
}

test("签单表单初始化：暂不确定/未填写归空，未知监管机构转其他机构", () => {
  const form = initialForm(
    makeOrder({ supervision: "暂不确定", agency: "某某担保", storeId: 11, agentId: 22, salesId: 33 }),
  );
  assert.equal(form.supervision, "");
  assert.equal(form.clientName, "");
  assert.equal(form.agency, "其他机构");
  assert.equal(form.otherAgency, "某某担保");
  assert.equal(form.storeId, 11);
  assert.equal(form.agentId, 22);
  assert.equal(form.salesId, 33);
  assert.equal(form.loanAmount, "300");
});

test("签单区块顺序与报单表单一致，错误键都有归属区块", () => {
  assert.deepEqual(BLOCK_ORDER, ["basic", "loan", "customer", "institution", "policy"]);
  for (const block of BLOCK_ORDER) {
    assert.ok(BLOCK_ERROR_KEYS[block].length > 0, `${block} 缺少错误键`);
    for (const key of BLOCK_ERROR_KEYS[block]) {
      assert.equal(FIELD_BLOCK[key], block, `${key} 归属区块不一致`);
    }
  }
});
