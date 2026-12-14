import assert from "node:assert/strict";
import { test } from "node:test";

import type { Order } from "./types.ts";
import {
  BLOCK_ERROR_KEYS,
  BLOCK_FIELDS,
  BLOCK_ORDER,
  FIELD_BLOCK,
  firstIncompleteBlock,
  initialForm,
} from "./sign-form.ts";

function makeOrder(overrides: Partial<Order>): Order {
  return {
    key: "JK20261200001",
    clientName: "未填写",
    clientPhone: "13800000000",
    clientIdCard: "110101199001010000",
    store: "测试门店",
    storeId: 11,
    agentId: 22,
    salesId: 33,
    sales: "测试销售",
    owner: "测试跟单",
    stage: "sign",
    approvalResult: "pending",
    businessConfirm: "pending",
    contractAmount: 500,
    amount: 300,
    propertyAddress: "测试物业地址",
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
  assert.equal(form.propertyAddress, "测试物业地址");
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
  // 040：物业地址归客户信息，签单基础不再包含。
  assert.ok(BLOCK_FIELDS.customer.includes("propertyAddress"));
  assert.ok(!BLOCK_FIELDS.basic.includes("propertyAddress"));
  assert.equal(FIELD_BLOCK.propertyAddress, "customer");
});

test("缺必填项的区块按顺序自动展开：基础/按揭/客户/机构/政策", () => {
  const ctx = { branchId: 2, officerId: 5 };
  const complete = initialForm(
    makeOrder({
      signDate: "2026-12-07",
      address: "测试地址",
      loanMethod: "商贷",
      loanCount: "首套",
      supervision: "不监管",
      bankBranchId: 2,
      officerId: 5,
      clientName: "张三",
    }),
  );
  assert.equal(firstIncompleteBlock(complete, ctx), null);

  assert.equal(firstIncompleteBlock({ ...complete, signDate: "" }, ctx), "basic");
  assert.equal(firstIncompleteBlock({ ...complete, address: " " }, ctx), "basic");
  assert.equal(firstIncompleteBlock({ ...complete, propertyAddress: " " }, ctx), "customer");
  assert.equal(firstIncompleteBlock({ ...complete, storeId: 0 }, ctx), "basic");
  // 028：对接经纪人选填，缺失不再触发签单基础自动展开。
  assert.equal(firstIncompleteBlock({ ...complete, agentId: 0 }, ctx), null);
  assert.equal(firstIncompleteBlock({ ...complete, salesId: 0 }, ctx), "basic");
  assert.equal(firstIncompleteBlock({ ...complete, loanAmount: "" }, ctx), "loan");
  assert.equal(firstIncompleteBlock({ ...complete, loanMethod: "" }, ctx), "loan");
  assert.equal(
    firstIncompleteBlock(
      { ...complete, loanMethod: "组合贷", commercialAmount: "100", fundAmount: "" },
      ctx,
    ),
    "loan",
  );
  assert.equal(firstIncompleteBlock({ ...complete, clientName: "" }, ctx), "customer");
  assert.equal(firstIncompleteBlock(complete, { branchId: null, officerId: 5 }), "institution");
  assert.equal(firstIncompleteBlock({ ...complete, supervision: "" }, ctx), "institution");
  assert.equal(
    firstIncompleteBlock({ ...complete, supervision: "纯监管", agency: "" }, ctx),
    "institution",
  );
  assert.equal(
    firstIncompleteBlock({ ...complete, costIncurred: true, costAmount: "" }, ctx),
    "policy",
  );
});

test("连续补填：after 只返回其后的缺填区块，不往回跳", () => {
  const ctx = { branchId: 2, officerId: 5 };
  const complete = initialForm(
    makeOrder({
      signDate: "2026-12-07",
      address: "测试地址",
      loanMethod: "商贷",
      loanCount: "首套",
      supervision: "不监管",
      bankBranchId: 2,
      officerId: 5,
      clientName: "张三",
    }),
  );
  const missingLater = { ...complete, clientName: "", costIncurred: true, costAmount: "" };

  assert.equal(firstIncompleteBlock(missingLater, ctx, { after: "basic" }), "customer");
  assert.equal(firstIncompleteBlock(missingLater, ctx, { after: "customer" }), "policy");
  assert.equal(firstIncompleteBlock(missingLater, ctx, { after: "policy" }), null);
  // 只缺更靠前的区块时，完成后面的区块不应把用户拉回去。
  assert.equal(firstIncompleteBlock({ ...complete, signDate: "" }, ctx, { after: "loan" }), null);
});

test("签单日期默认带报单预约日期，未填预约日期时退回上海业务日", () => {
  const withAppointment = initialForm(
    makeOrder({ appointmentDate: "2026-12-03", signDate: undefined }),
  );
  assert.equal(withAppointment.signDate, "2026-12-03");
  const todayShanghai = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const none = initialForm(makeOrder({ appointmentDate: undefined, signDate: undefined }));
  assert.equal(none.signDate, todayShanghai);
});
