import assert from "node:assert/strict";
import test from "node:test";

import { formatWan, formatWanWithUnit } from "../miniprogram/utils/format.ts";

const vectors: Array<[string | number | null | undefined, string]> = [
  [1_000_000, "100"],
  ["1250000.00", "125"],
  [1_255_000, "125.5"],
  [1_234_567, "123.46"],
  [1_234_550, "123.46"],
  [1_234_500, "123.45"],
  [1_234_500_000, "123,450"],
  [50, "0.01"],
  [49.99, "<0.01"],
  [-49.99, ">-0.01"],
  [0, "0"],
  [null, "—"],
  ["", "—"],
  ["abc", "—"],
];

test("小程序万元读数与 PC/服务端使用同一规则", () => {
  for (const [value, expected] of vectors) {
    assert.equal(formatWan(value), expected);
  }
  assert.equal(formatWanWithUnit(1_255_000), "125.5万");
  assert.equal(formatWanWithUnit(null), "—");
});
