import assert from "node:assert/strict";
import { test } from "node:test";

import { optionalYuan, toWan, toYuan } from "./money.ts";

test("toYuan 保留分，不按整数元四舍五入", () => {
  assert.equal(toYuan(1.2345), "12345.00");
  assert.equal(toYuan(12.345678), "123456.78");
  assert.equal(toYuan(0.00005), "0.50");
  assert.equal(toWan("12345.00"), 1.2345);
});

test("金额字段适用且为 0 时显式提交 0.00，空串才提交 null", () => {
  assert.equal(optionalYuan("0", true), "0.00");
  assert.equal(optionalYuan("150", true), "1500000.00");
  assert.equal(optionalYuan("", true), null);
  assert.equal(optionalYuan("0", false), null);
  assert.equal(optionalYuan("abc", true), null);
  assert.equal(optionalYuan("-5", true), null);
  assert.equal(optionalYuan("Infinity", true), null);
});
