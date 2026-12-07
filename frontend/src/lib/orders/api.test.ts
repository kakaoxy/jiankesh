import assert from "node:assert/strict";
import { test } from "node:test";

import { toWan, toYuan } from "./money.ts";

test("toYuan 保留分，不按整数元四舍五入", () => {
  assert.equal(toYuan(1.2345), "12345.00");
  assert.equal(toYuan(12.345678), "123456.78");
  assert.equal(toYuan(0.00005), "0.50");
  assert.equal(toWan("12345.00"), 1.2345);
});
