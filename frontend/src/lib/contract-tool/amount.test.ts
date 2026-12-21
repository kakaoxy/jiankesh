import assert from "node:assert/strict";
import test from "node:test";

import { amountError, cleanAmount, fmtAmount, upperAmount, wanToYuan } from "./amount.ts";

test("cleanAmount：万元输入只留数字与第一个小数点，5 位整数 + 6 位小数，去前导零", () => {
  assert.equal(cleanAmount("1.2345678"), "1.234567");
  assert.equal(cleanAmount("abc"), "");
  assert.equal(cleanAmount("999999999999"), "99999");
  assert.equal(cleanAmount("123456"), "12345");
  assert.equal(cleanAmount("010000"), "10000");
  assert.equal(cleanAmount("1e5"), "15");
  assert.equal(cleanAmount("-100"), "100");
  assert.equal(cleanAmount(".5"), "0.5");
  assert.equal(cleanAmount("12..3"), "12.3");
  assert.equal(cleanAmount("1.2.3.4"), "1.234");
  assert.equal(cleanAmount("0.1234567"), "0.123456");
  assert.equal(cleanAmount("0.1005"), "0.1005");
  assert.equal(cleanAmount("0000"), "0");
  assert.equal(cleanAmount(""), "");
  assert.equal(cleanAmount(null), "");
});

test("fmtAmount：万元输入千分位展示，保留 6 位小数原样", () => {
  assert.equal(fmtAmount("1005"), "1,005");
  assert.equal(fmtAmount("99999.999999"), "99,999.999999");
  assert.equal(fmtAmount("50000.5"), "50,000.5");
  assert.equal(fmtAmount("0.000001"), "0.000001");
  assert.equal(fmtAmount("2000"), "2,000");
  assert.equal(fmtAmount(""), "");
  assert.equal(fmtAmount(null), "");
});

test("amountError：空 / 格式 / 0 / 超上限文案（万元）", () => {
  assert.equal(amountError(""), "请填写金额");
  assert.equal(amountError("   "), "请填写金额");
  assert.equal(amountError("abc"), "请输入有效金额，最多 6 位小数");
  assert.equal(amountError("1.2345678"), "请输入有效金额，最多 6 位小数");
  assert.equal(amountError("-1"), "请输入有效金额，最多 6 位小数");
  assert.equal(amountError("0"), "金额必须大于 0");
  assert.equal(amountError("0.00"), "金额必须大于 0");
  assert.equal(amountError("100000"), "金额不能超过 99,999.999999 万元");
  assert.equal(amountError("999999999.99"), "金额不能超过 99,999.999999 万元");
  assert.equal(amountError("99999.999999"), "");
  assert.equal(amountError("1"), "");
  assert.equal(amountError("0.000001"), "");
  assert.equal(amountError("1.234567"), "");
});

test("wanToYuan：万元 → 元 精确字符串换算（不用浮点）", () => {
  assert.equal(wanToYuan("5"), "50000");
  assert.equal(wanToYuan("5.5"), "55000");
  assert.equal(wanToYuan("0.0001"), "1");
  assert.equal(wanToYuan("0.000001"), "0.01");
  assert.equal(wanToYuan("99999.999999"), "999999999.99");
  assert.equal(wanToYuan("5.00005"), "50000.5");
  assert.equal(wanToYuan("0.1005"), "1005");
  assert.equal(wanToYuan("1.234567"), "12345.67");
  assert.equal(wanToYuan("0.00001"), "0.1");
  assert.equal(wanToYuan("0"), "0");
});

test("upperAmount：059 §6.3 全部样例（入参仍为元字符串）", () => {
  const cases: [string, string][] = [
    ["50000", "伍万元整"],
    ["2000000", "贰佰万元整"],
    ["1005", "壹仟零伍元整"],
    ["10500", "壹万零伍佰元整"],
    ["100000000", "壹亿元整"],
    ["100000005", "壹亿零伍元整"],
    ["50000.5", "伍万元伍角"],
    ["50000.56", "伍万元伍角陆分"],
    ["0.5", "伍角"],
    ["150000", "壹拾伍万元整"],
    ["800000", "捌拾万元整"],
    ["3000000", "叁佰万元整"],
    ["12", "壹拾贰元整"],
    ["1.05", "壹元零伍分"],
    ["0.05", "伍分"],
  ];
  for (const [raw, expected] of cases) assert.equal(upperAmount(raw), expected, raw);
});

test("upperAmount：零合并与边界", () => {
  assert.equal(upperAmount(""), "");
  assert.equal(upperAmount("0"), "零元整");
  assert.equal(upperAmount("10005"), "壹万零伍元整");
  assert.equal(upperAmount("1000000000"), "壹拾亿元整");
  assert.equal(upperAmount("10000.01"), "壹万元零壹分");
});
