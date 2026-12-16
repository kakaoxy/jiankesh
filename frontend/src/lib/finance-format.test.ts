/**
 * 财务金额输入/展示纯函数单测。
 * 运行：node --experimental-strip-types --test "src/lib/*.test.ts"
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  amountToCents,
  formatAmount,
  formatRate,
  parsePositiveAmount,
  sanitizeAmountInput,
  toAmountNumber,
} from "./finance/format.ts";

test("金额清洗：全角数字/小数点归一为半角，不丢位", () => {
  assert.equal(sanitizeAmountInput("1００"), "100");
  assert.equal(sanitizeAmountInput("１００"), "100");
  assert.equal(sanitizeAmountInput("１，０００．５０"), "1000.50");
  assert.equal(sanitizeAmountInput("100．50"), "100.50");
  assert.equal(sanitizeAmountInput("￥1,000.50"), "1000.50");
  assert.equal(sanitizeAmountInput("－１００"), "-100");
  assert.equal(sanitizeAmountInput("＋１００"), "+100");
});

test("金额清洗：规范千分位（1–3 位 + 若干 3 位）才去分隔符，1,000.50 / 1 000.50 接受", () => {
  assert.equal(sanitizeAmountInput("1,000.50"), "1000.50");
  assert.equal(sanitizeAmountInput("1 000.50"), "1000.50");
  assert.equal(sanitizeAmountInput("¥ 1 000.50"), "1000.50");
  assert.equal(sanitizeAmountInput(" ￥1,000,000.50 "), "1000000.50");
  assert.equal(sanitizeAmountInput("1,000.50¥"), "1000.50");
  assert.equal(sanitizeAmountInput("1 000 000.5"), "1000000.5");
  assert.equal(parsePositiveAmount(sanitizeAmountInput("1,000.50")).ok, true);
  assert.equal(parsePositiveAmount(sanitizeAmountInput("1 000.50")).ok, true);
});

test("金额清洗：非法分组/未知字符原样保留，禁止静默拼成另一个合法金额", () => {
  // 旧实现会删掉非白名单字符：1e3→13、12abc3→123、100元→100、全角小数点→10050。
  assert.equal(sanitizeAmountInput("1e3"), "1e3");
  assert.equal(sanitizeAmountInput("12abc3"), "12abc3");
  assert.equal(sanitizeAmountInput("100元"), "100元");
  assert.equal(sanitizeAmountInput("100,abc"), "100,abc");
  assert.equal(sanitizeAmountInput("-100"), "-100");
  assert.equal(sanitizeAmountInput("+100"), "+100");
  assert.equal(sanitizeAmountInput("100.999"), "100.999");
  assert.equal(sanitizeAmountInput("1.2.3"), "1.2.3");
  // 非法分隔必须保留并拒绝，不能删分隔后变成 100 / 123 / 100000。
  assert.equal(sanitizeAmountInput("1 0 0"), "1 0 0");
  assert.equal(sanitizeAmountInput("1,2,3"), "1,2,3");
  assert.equal(sanitizeAmountInput("1,0000"), "1,0000");
  assert.equal(sanitizeAmountInput("12,34,567"), "12,34,567");
  assert.equal(sanitizeAmountInput("1,000 000"), "1,000 000");
  assert.equal(sanitizeAmountInput("1¥000"), "1¥000");
});

test("金额校验：清洗后的全角/规范千分位可提交，非法分组/科学计数法/负数/超精度明确拒绝", () => {
  assert.deepEqual(parsePositiveAmount(sanitizeAmountInput("１００．５０")), {
    ok: true,
    cents: 10050,
    normalized: "100.50",
  });
  assert.deepEqual(parsePositiveAmount(sanitizeAmountInput("1,000.50")), {
    ok: true,
    cents: 100050,
    normalized: "1000.50",
  });
  assert.deepEqual(parsePositiveAmount(sanitizeAmountInput("1 000.50")), {
    ok: true,
    cents: 100050,
    normalized: "1000.50",
  });
  for (const raw of [
    "1e3",
    "12abc3",
    "100元",
    "-100",
    "+100",
    "100.999",
    "0",
    "0.00",
    "",
    "1 0 0",
    "1,2,3",
    "1,0000",
    "12,34,567",
    "1,000 000",
    "1¥000",
  ]) {
    assert.equal(parsePositiveAmount(sanitizeAmountInput(raw)).ok, false, raw);
  }
  // parsePositiveAmount 自身不再清洗：带分隔符/货币符号的原始串必须拒绝。
  assert.equal(parsePositiveAmount("1,000.50").ok, false);
  assert.equal(parsePositiveAmount("¥100").ok, false);
});

test("金额展示：两位小数、千分位与分转换", () => {
  assert.equal(formatAmount("1234567.8"), "1,234,567.80");
  assert.equal(formatAmount("-125"), "-125.00");
  assert.equal(formatAmount(null), "0.00");
  assert.equal(toAmountNumber("not-a-number"), 0);
  assert.equal(amountToCents("0.29"), 29);
  assert.equal(amountToCents("12000.00"), 1200000);
  assert.equal(formatRate("0.300"), "0.3");
  assert.equal(formatRate("1.800"), "1.8");
});
