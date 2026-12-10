import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatMoney,
  formatRate,
  primaryLoanAmount,
  pureLoanAmounts,
  resolveSplitAmounts,
  salesPolicyBreakdown,
  salesPolicyRebate,
  salesPolicyTags,
  salesPolicyTotal,
  secondaryLoanHint,
  sumWan,
} from "./presentation.ts";
import type { SalesPolicyChoice, SalesPolicyDetail } from "./types.ts";

test("预计返佣取签单确认锁定的销售政策合计，不按基础费率另算", () => {
  const detail = {
    side: "pub",
    rate: 5,
    pubSubsidy: true,
    pubSubsidyRate: 1,
    stageMode: "amount",
    stageValue: 500,
    specialMode: "ratio",
    specialValue: 0.7,
    amount: 20_600,
    versionNo: 5,
  } satisfies SalesPolicyDetail;

  assert.equal(salesPolicyRebate(detail), 20_600);
  assert.equal(salesPolicyRebate(undefined), null);
  // 旧算法只按基础费率：300 万 × 5‰ = 15,000，与销售政策合计 20,600 不一致。
  assert.equal(salesPolicyTotal(300, detail), 20_600);
});

test("销售政策分项与合计按用户示例计算", () => {
  const choice = {
    side: "pri",
    rate: 6,
    pubSubsidy: false,
    pubSubsidyRate: null,
    stageMode: "amount",
    stageValue: 500,
    specialMode: "ratio",
    specialValue: 0.7,
  } satisfies SalesPolicyChoice;

  assert.deepEqual(salesPolicyBreakdown(200, choice), {
    base: 12_000,
    subsidy: 0,
    stage: 500,
    special: 1_400,
  });
  assert.equal(salesPolicyTotal(200, choice), 13_900);
  assert.equal(formatMoney(13_900), "13,900.00");
  assert.equal(formatRate(6.5), "6.5‰");
});

test("对公补贴与比例阶段政策计入合计", () => {
  const choice = {
    side: "pub",
    rate: 6.8,
    pubSubsidy: true,
    pubSubsidyRate: 0.5,
    stageMode: "ratio",
    stageValue: 0.3,
    specialMode: null,
    specialValue: null,
  } satisfies SalesPolicyChoice;

  assert.deepEqual(salesPolicyBreakdown(200, choice), {
    base: 13_600,
    subsidy: 1_000,
    stage: 600,
    special: 0,
  });
  assert.equal(salesPolicyTotal(200, choice), 15_200);
});

test("销售政策合计按原始分项一次舍入，与后端落库口径一致", () => {
  // 基数 100.0002 万 = 1,000,002 元；3 位小数费率使分项出现厘级尾数。
  // 后端 compute_sales_policy_amount 先把原始分项求和再 ROUND_HALF_UP 一次 → 8,456.02。
  const choice = {
    side: "pub",
    rate: 6.235,
    pubSubsidy: true,
    pubSubsidyRate: 1.111,
    stageMode: "ratio",
    stageValue: 0.333,
    specialMode: "ratio",
    specialValue: 0.777,
  } satisfies SalesPolicyChoice;

  const parts = salesPolicyBreakdown(100.0002, choice);
  assert.deepEqual(parts, { base: 6_235.01, subsidy: 1_111, stage: 333, special: 777 });
  // 分项各自舍入后相加是 8,456.01，与后端差 1 分；合计必须用 salesPolicyTotal。
  assert.equal(parts.base + parts.subsidy + parts.stage + parts.special, 8_456.01);
  assert.equal(salesPolicyTotal(100.0002, choice), 8_456.02);
});

test("纯商贷/纯公积金按贷款方式补全拆分，组合贷原样返回", () => {
  assert.deepEqual(resolveSplitAmounts("商贷", 200, undefined, undefined), {
    commercial: 200,
    fund: 0,
  });
  assert.deepEqual(resolveSplitAmounts("公积金", 200, undefined, undefined), {
    commercial: 0,
    fund: 200,
  });
  assert.deepEqual(resolveSplitAmounts("组合贷", 250, 180, 70), {
    commercial: 180,
    fund: 70,
  });
  assert.deepEqual(resolveSplitAmounts("组合贷", 250, undefined, undefined), {
    commercial: undefined,
    fund: undefined,
  });
  assert.deepEqual(resolveSplitAmounts(undefined, 200, undefined, undefined), {
    commercial: undefined,
    fund: undefined,
  });
});

test("金额主展示取商贷，拆分缺失时如实退回或显示未拆分", () => {
  assert.equal(primaryLoanAmount("商贷", { commercial: 200, fund: 0 }, 200), 200);
  assert.equal(primaryLoanAmount("公积金", { commercial: 0, fund: 200 }, 200), 0);
  assert.equal(primaryLoanAmount("组合贷", { commercial: 180, fund: 70 }, 250), 180);
  assert.equal(primaryLoanAmount("组合贷", {}, 250), undefined);
  assert.equal(primaryLoanAmount(undefined, {}, 250), undefined);

  assert.equal(secondaryLoanHint({ commercial: 180, fund: 70 }, 250), "公积金 70 万 · 合计 250 万");
  assert.equal(secondaryLoanHint({ commercial: 0, fund: 200 }, 200), "公积金 200 万 · 合计 200 万");
  assert.equal(secondaryLoanHint({ commercial: 200, fund: 0 }, 200), "公积金 0 万 · 合计 200 万");
  assert.equal(secondaryLoanHint({}, 250), "合计 250 万（未拆分）");
  assert.equal(secondaryLoanHint({ commercial: 180 }, 250), "公积金 — · 合计 250 万（未完整拆分）");
  assert.equal(secondaryLoanHint({}, undefined), "");
});

test("切换纯贷时保留当前总额，不丢另一侧金额", () => {
  assert.deepEqual(pureLoanAmounts("商贷", 150, 50), {
    commercialAmount: "200",
    fundAmount: "0",
  });
  assert.deepEqual(pureLoanAmounts("公积金", 150, 50), {
    commercialAmount: "0",
    fundAmount: "200",
  });
  assert.deepEqual(pureLoanAmounts("商贷", 0, 50), {
    commercialAmount: "50",
    fundAmount: "0",
  });
  assert.deepEqual(pureLoanAmounts("公积金", 300, 0), {
    commercialAmount: "0",
    fundAmount: "300",
  });
  assert.deepEqual(pureLoanAmounts("商贷", 0, 0, 300), {
    commercialAmount: "300",
    fundAmount: "0",
  });
  // 浮点尾数不得写进金额输入框（0.1+0.2 曾输出 0.30000000000000004）。
  assert.deepEqual(pureLoanAmounts("公积金", 0.1, 0.2), {
    commercialAmount: "0",
    fundAmount: "0.3",
  });
  assert.deepEqual(pureLoanAmounts("商贷", 168.11, 31.89), {
    commercialAmount: "200",
    fundAmount: "0",
  });
  assert.deepEqual(pureLoanAmounts("商贷", 0, 0), {
    commercialAmount: "",
    fundAmount: "0",
  });
});

test("万元求和按 1 元精度取整，避免浮点尾数进汇总文案", () => {
  assert.equal(sumWan(0.1, 0.2), 0.3);
  assert.equal(sumWan(168.11, 31.89), 200);
  assert.equal(sumWan(250), 250);
  assert.equal(sumWan(), 0);
});

test("销售政策标签：对公 + 补贴 + 阶段/特别全享受", () => {
  const detail = {
    side: "pub",
    rate: 5,
    pubSubsidy: true,
    pubSubsidyRate: 1,
    stageMode: "amount",
    stageValue: 500,
    specialMode: "ratio",
    specialValue: 0.7,
    amount: 20_600,
    versionNo: 5,
  } satisfies SalesPolicyDetail;

  assert.deepEqual(salesPolicyTags(detail), [
    { key: "side", label: "对公", value: "5‰", tone: "violet", applied: true },
    { key: "subsidy", label: "对公补贴", value: "1‰", tone: "green", applied: true },
    { key: "stage", label: "阶段政策", value: "500.00 元/单", tone: "green", applied: true },
    { key: "special", label: "特别政策", value: "0.7‰", tone: "green", applied: true },
  ]);
});

test("销售政策标签：对私仅基础时阶段/特别显示不享受且无补贴项", () => {
  const detail = {
    side: "pri",
    rate: 6,
    pubSubsidy: false,
    pubSubsidyRate: null,
    stageMode: null,
    stageValue: null,
    specialMode: null,
    specialValue: null,
    amount: 12_000,
    versionNo: 4,
  } satisfies SalesPolicyDetail;

  assert.deepEqual(salesPolicyTags(detail), [
    { key: "side", label: "对私", value: "6‰", tone: "blue", applied: true },
    { key: "stage", label: "阶段政策", value: "不享受", tone: "grey", applied: false },
    { key: "special", label: "特别政策", value: "不享受", tone: "grey", applied: false },
  ]);
});
