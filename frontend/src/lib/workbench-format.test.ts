/**
 * 工作台展示层纯函数单测：精确金额合计、比例、月份/日期标签与缩略金额。
 * 运行：node --experimental-strip-types --test "src/lib/*.test.ts"
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  amountToCentsBigInt,
  centsToAmountString,
  formatAmountCompact,
  formatMonthCn,
  maxAmountString,
  monthNumberLabel,
  parseAmountCents,
  percentOf,
  ratioPercentText,
  relativeBarHeight,
  sumAmountStrings,
  sumPayableSubset,
  weekdayLabel,
} from "./workbench-format.ts";

test("金额解析与精确合计：分累加，不受浮点与 Number 安全整数限制", () => {
  assert.equal(amountToCentsBigInt("0.10") + amountToCentsBigInt("0.20"), BigInt(30));
  assert.equal(sumAmountStrings(["0.10", "0.20"]), "0.30");
  assert.equal(sumAmountStrings(["0.01", "0.02", "0.03"]), "0.06");
  assert.equal(sumAmountStrings(["90071992547409.99", "0.01"]), "90071992547410.00");
  assert.equal(sumAmountStrings([]), "0.00");
  assert.equal(centsToAmountString(BigInt(-12345)), "-123.45");
  assert.equal(parseAmountCents("1,234.50"), BigInt(123450));
  assert.equal(parseAmountCents("abc"), null);
  assert.equal(parseAmountCents("1.234"), null);
  assert.equal(amountToCentsBigInt(null), BigInt(0));
});

test("应付筛选子集合计：四列分别精确累加，空集为 0.00", () => {
  const rows = [
    { total: "34800.00", paid: "19800.00", outstanding: "15000.00", advance_subsidy: "1680.00" },
    { total: "26100.00", paid: "15100.00", outstanding: "11000.00", advance_subsidy: "1260.00" },
    { total: "0.10", paid: "0.01", outstanding: "0.09", advance_subsidy: "0.00" },
  ];
  assert.deepEqual(sumPayableSubset(rows), {
    total: "60900.10",
    paid: "34900.01",
    outstanding: "26000.09",
    advanceSubsidy: "2940.00",
  });
  assert.deepEqual(sumPayableSubset([]), {
    total: "0.00",
    paid: "0.00",
    outstanding: "0.00",
    advanceSubsidy: "0.00",
  });
});

test("展示层占比：四舍五入一位小数，分母为 0 返回 0.0", () => {
  assert.equal(ratioPercentText("318400.00", "472600.00"), "67.4");
  assert.equal(ratioPercentText("31800000.00", "104800000.00"), "30.3");
  assert.equal(ratioPercentText("1.00", "3.00"), "33.3");
  assert.equal(ratioPercentText("2.00", "3.00"), "66.7");
  assert.equal(ratioPercentText("100.00", "0.00"), "0.0");
  assert.equal(ratioPercentText("0.00", "100.00"), "0.0");
  assert.equal(ratioPercentText("1.00", "3.00", 0), "33");
  assert.equal(percentOf("31800000.00", "104800000.00"), 30.34);
  assert.equal(percentOf("1.00", "0.00"), 0);
  assert.equal(maxAmountString(["10.00", "30.50", "2.00"]), "30.50");
  assert.equal(maxAmountString([]), "0.00");
  assert.equal(relativeBarHeight("10.00", "40.00", 120), 30);
  assert.equal(relativeBarHeight("0.00", "40.00", 120), 0);
  assert.equal(relativeBarHeight("0.01", "1000.00", 120), 2);
  assert.equal(relativeBarHeight("100.00", "0.00", 120), 0);
});

test("月份、星期与柱顶缩略金额", () => {
  assert.equal(formatMonthCn("2026-12"), "2026年12月");
  assert.equal(formatMonthCn("bad"), "bad");
  assert.equal(monthNumberLabel("2026-12"), "12月");
  assert.equal(weekdayLabel("2026-12-19"), "周六");
  assert.equal(weekdayLabel("2026-11-30"), "周一");
  assert.equal(weekdayLabel("bad"), "");
  assert.equal(formatAmountCompact("42000.00"), "42,000");
  assert.equal(formatAmountCompact("42000.50"), "42,000.5");
  assert.equal(formatAmountCompact("42000.05"), "42,000.05");
  assert.equal(formatAmountCompact("0.00"), "0");
  assert.equal(formatAmountCompact("bad"), "—");
});
