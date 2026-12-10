import assert from "node:assert/strict";
import { test } from "node:test";

import {
  calculateRebate,
  formatMoney,
  formatRate,
  formatSplitSummary,
  pureLoanAmounts,
  resolveSplitAmounts,
  salesPolicyBreakdown,
  salesPolicyRate,
  salesPolicyRateLabel,
  salesPolicyTotal,
} from "./presentation.ts";
import type { SalesPolicyChoice } from "./types.ts";

test("销售政策费率支持千分号与百分号", () => {
  assert.equal(salesPolicyRate("对私 7.5‰"), 0.0075);
  assert.equal(salesPolicyRate("对公 6.3‰"), 0.0063);
  assert.equal(salesPolicyRate("对公 0.63%"), 0.0063);
  assert.equal(salesPolicyRate("演示销售政策"), 0);
  assert.equal(salesPolicyRate(undefined), 0);
});

test("费率展示保留派单时的口径", () => {
  assert.equal(salesPolicyRateLabel("对私 7.5‰"), "7.5‰");
  assert.equal(salesPolicyRateLabel("对公 0.63%"), "0.63%");
  assert.equal(salesPolicyRateLabel("待补充"), null);
});

test("返佣按审批金额（万元）× 政策费率测算，保留 2 位小数", () => {
  assert.equal(calculateRebate(600, "对私 7.5‰"), 45_000);
  assert.equal(calculateRebate(350, "对公 6.3‰"), 22_050);
  assert.equal(calculateRebate(600, "对公 0.63%"), 37_800);
  assert.equal(calculateRebate(333.33, "对私 7.5‰"), 24_999.75);
});

test("返佣金额无效输入归零", () => {
  assert.equal(calculateRebate(0, "对私 7.5‰"), 0);
  assert.equal(calculateRebate(600, undefined), 0);
  assert.equal(calculateRebate(Number.NaN, "对私 7.5‰"), 0);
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
  assert.deepEqual(pureLoanAmounts("商贷", 0, 0), {
    commercialAmount: "",
    fundAmount: "0",
  });
});

test("拆分文案统一为商贷/公积金/合计，无拆分退回总额", () => {
  assert.equal(
    formatSplitSummary({ commercial: 180, fund: 70 }, 250),
    "商贷 180 万 / 公积金 70 万（合计 250 万）",
  );
  assert.equal(
    formatSplitSummary({ commercial: 200, fund: 0 }, 200),
    "商贷 200 万 / 公积金 0 万（合计 200 万）",
  );
  assert.equal(formatSplitSummary({}, 250), "250 万");
  assert.equal(formatSplitSummary({}, undefined), "—");
});
