import assert from "node:assert/strict";
import test from "node:test";

import {
  contributionRemainder,
  formatContributionPercent,
  salesAllocationEditBlock,
  salesAllocationSchema,
  validateContributionPercent,
} from "./sales-allocation.ts";

test("贡献比例与后端同口径：两位小数、大于 0 且小于 100", () => {
  assert.equal(validateContributionPercent("0.01"), undefined);
  assert.equal(validateContributionPercent("99.99"), undefined);
  assert.ok(validateContributionPercent("0"));
  assert.ok(validateContributionPercent("100"));
  assert.ok(validateContributionPercent("33.333"));
  assert.ok(validateContributionPercent(""));
  assert.ok(validateContributionPercent("abc"));
});

test("报单人剩余比例用十进制整数相减，不产生浮点尾差", () => {
  assert.equal(contributionRemainder("30"), "70.00");
  assert.equal(contributionRemainder("33.33"), "66.67");
  assert.equal(contributionRemainder("0.01"), "99.99");
  assert.equal(contributionRemainder("100"), null);
  assert.equal(formatContributionPercent("30.00"), "30.00");
  assert.equal(formatContributionPercent("30"), "30.00");
});

test("表单 schema 与字段错误同口径", () => {
  const valid = salesAllocationSchema.safeParse({
    secondarySalesId: 2,
    contributionPercent: "30.00",
  });
  assert.equal(valid.success, true);

  const invalid = salesAllocationSchema.safeParse({
    secondarySalesId: 2,
    contributionPercent: "33.333",
  });
  assert.equal(invalid.success, false);
  if (!invalid.success) {
    assert.equal(invalid.error.issues[0]?.path[0], "contributionPercent");
  }
});

test("维护可编辑时机：签单后、锁定前、未取消且具备权限", () => {
  const signed = { orderNo: "JK202612001", stage: "approval" as const };
  assert.equal(salesAllocationEditBlock(signed, true), null);
  assert.ok(salesAllocationEditBlock(signed, false));
  assert.ok(salesAllocationEditBlock({ ...signed, orderNo: undefined }, true));
  assert.ok(salesAllocationEditBlock({ ...signed, stage: "cancelled" }, true));
  assert.ok(
    salesAllocationEditBlock({ ...signed, salesContributionLockedAt: "12-31 18:00" }, true),
  );
});
