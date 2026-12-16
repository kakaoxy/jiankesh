import assert from "node:assert/strict";
import { test } from "node:test";

import { policyFormSchema, policyTierSchema } from "./validation/bank.ts";

const base = {
  pub_rate: "6.4",
  pri_rate: "2.5",
  company_pub_rate: "",
  company_pri_rate: "",
  company_sub_rate: "0.8",
  rate_tiers: [],
  stage_mode: "none" as const,
  stage_value: "",
  stage_note: "",
  special_mode: "none" as const,
  special_value: "",
  special_note: "",
  effective_from: "2026-12-16",
  change_note: "",
};

test("银行政策表单：员工端只保留对公/对私，公司端补贴仍可提交", () => {
  const result = policyFormSchema.safeParse({ ...base, sub_rate: "1" });
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal("sub_rate" in result.data, false);
  assert.equal(result.data.pub_rate, "6.4");
  assert.equal(result.data.pri_rate, "2.5");
  assert.equal(result.data.company_sub_rate, "0.8");
});

test("银行政策档位：员工端两列，公司端三项仍参与至少一项校验", () => {
  const valid = policyTierSchema.safeParse({
    min_amount_wan: "0",
    pub_rate: "5",
    pri_rate: "",
    company_pub_rate: "",
    company_pri_rate: "",
    company_sub_rate: "1.1",
  });
  assert.equal(valid.success, true);
  const empty = policyTierSchema.safeParse({
    min_amount_wan: "0",
    pub_rate: "",
    pri_rate: "",
    company_pub_rate: "",
    company_pri_rate: "",
    company_sub_rate: "",
  });
  assert.equal(empty.success, true);
  assert.equal(
    policyFormSchema.safeParse({
      ...base,
      pub_rate: "",
      pri_rate: "",
      company_sub_rate: "",
      rate_tiers: [{ ...empty.data, min_amount_wan: "0" }],
    }).success,
    false,
  );
});
