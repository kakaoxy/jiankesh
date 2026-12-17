import assert from "node:assert/strict";
import test from "node:test";

import { formatWanFromWan, formatWanFromYuan } from "./money-display.ts";

test("元值转万元：最多两位、去尾零、千分位且四舍五入", () => {
  assert.equal(formatWanFromYuan(1_000_000), "100万");
  assert.equal(formatWanFromYuan("1250000.00"), "125万");
  assert.equal(formatWanFromYuan(1_255_000), "125.5万");
  assert.equal(formatWanFromYuan(1_234_567), "123.46万");
  assert.equal(formatWanFromYuan(1_234_550), "123.46万");
  assert.equal(formatWanFromYuan(1_234_500), "123.45万");
  assert.equal(formatWanFromYuan(1_234_500_000), "123,450万");
  assert.equal(formatWanFromYuan(12_345_000, { unit: false }), "1,234.5");
});

test("零、空值与非零小额保持语义", () => {
  assert.equal(formatWanFromYuan(0), "0万");
  assert.equal(formatWanFromYuan("0.00"), "0万");
  assert.equal(formatWanFromYuan(null), "—");
  assert.equal(formatWanFromYuan(undefined), "—");
  assert.equal(formatWanFromYuan(""), "—");
  assert.equal(formatWanFromYuan("abc"), "—");
  assert.equal(formatWanFromYuan(50), "0.01万");
  assert.equal(formatWanFromYuan(49.99), "<0.01万");
  assert.equal(formatWanFromYuan("-49.99"), ">-0.01万");
  assert.equal(formatWanFromYuan(49.99, { unit: false }), "<0.01");
});

test("订单视图中的万元值与原始元值使用相同规则", () => {
  assert.equal(formatWanFromWan(123.455), "123.46万");
  assert.equal(formatWanFromWan(100.005, { unit: false }), "100.01");
  assert.equal(formatWanFromWan(100.004), "100万");
  assert.equal(formatWanFromWan(1000.5), "1,000.5万");
  assert.equal(formatWanFromWan(0), "0万");
  assert.equal(formatWanFromWan(undefined), "—");
  assert.equal(formatWanFromWan(-0.004), ">-0.01万");
  assert.equal(formatWanFromWan(-1.25), "-1.25万");
});
