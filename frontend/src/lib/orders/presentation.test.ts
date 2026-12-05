import assert from "node:assert/strict";
import { test } from "node:test";

import { calculateRebate, salesPolicyRate, salesPolicyRateLabel } from "./presentation.ts";

test("销售政策费率支持千分号与百分号", () => {
  assert.equal(salesPolicyRate("对私 7.5‰"), 0.0075);
  assert.equal(salesPolicyRate("对公 6.3‰"), 0.0063);
  assert.equal(salesPolicyRate("对公 0.63%"), 0.0063);
  assert.equal(salesPolicyRate("演示给销售政策"), 0);
  assert.equal(salesPolicyRate(undefined), 0);
});

test("费率展示保留派单时的口径", () => {
  assert.equal(salesPolicyRateLabel("对私 7.5‰"), "7.5‰");
  assert.equal(salesPolicyRateLabel("对公 0.63%"), "0.63%");
  assert.equal(salesPolicyRateLabel("待补充"), null);
});

test("返佣按审批金额（万元）× 政策费率测算", () => {
  assert.equal(calculateRebate(600, "对私 7.5‰"), 45_000);
  assert.equal(calculateRebate(350, "对公 6.3‰"), 22_050);
  assert.equal(calculateRebate(600, "对公 0.63%"), 37_800);
});

test("返佣金额四舍五入到元，无效输入归零", () => {
  assert.equal(calculateRebate(333.33, "对私 7.5‰"), 25_000);
  assert.equal(calculateRebate(0, "对私 7.5‰"), 0);
  assert.equal(calculateRebate(600, undefined), 0);
  assert.equal(calculateRebate(Number.NaN, "对私 7.5‰"), 0);
});
