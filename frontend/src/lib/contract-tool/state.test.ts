import assert from "node:assert/strict";
import test from "node:test";

import {
  createClauseForm,
  createErrorsState,
  createPaymentForm,
  createResultsState,
  createSnapshotsState,
  createSupplementForm,
  getPreviewStatus,
  hasAnyContractToolContent,
  isDirty,
} from "./state.ts";
import { buildPaymentDoc } from "./payment-doc.ts";
import { p01Form } from "./test-fixtures.ts";

test("真实初始态：所有选项 null、金额空、无结果", () => {
  const p = createPaymentForm();
  assert.equal(p.mortgage, null);
  assert.equal(p.buyerLoan, null);
  assert.equal(p.hasTail, null);
  assert.equal(p.tailRetained, null);
  assert.equal(p.custodian, null);
  assert.equal(p.deposit, "");
  assert.equal(p.downPaymentTime, "签订本合同后当日内");
  assert.equal(p.secondPaymentTime, "甲乙双方共赴该不动产所在区不动产登记事务中心申请办理产权过户当日内");
  assert.equal(p.handoverTimeWithTail, "待甲方收到除尾款以外的所有房价款后七日内");
  assert.equal(p.handoverTimeNoTail, "待甲方收到所有房价款后七日内");
  assert.equal(createSupplementForm().householdMoveOutDate, "办理产权过户手续之前");
  assert.equal(createClauseForm().selected, null);
  const r = createResultsState();
  assert.equal(r.payment, null);
  assert.ok(createSnapshotsState().payment === null);
  assert.deepEqual(createErrorsState().payment, {});
});

test("hasAnyContractToolContent：默认 false，有输入或结果 true", () => {
  assert.equal(hasAnyContractToolContent(createPaymentForm(), createSupplementForm(), createClauseForm(), createResultsState()), false);
  assert.equal(hasAnyContractToolContent({ ...createPaymentForm(), deposit: "0.0001" }, createSupplementForm(), createClauseForm(), createResultsState()), true);
  assert.equal(hasAnyContractToolContent(createPaymentForm(), createSupplementForm(), { selected: "article09" }, createResultsState()), true);
  const res = { ...createResultsState(), payment: { ok: true as const, blocks: [], count: 7 } };
  assert.equal(hasAnyContractToolContent(createPaymentForm(), createSupplementForm(), createClauseForm(), res), true);
});

test("getPreviewStatus 五个分支", () => {
  assert.deepEqual(getPreviewStatus(null, 0, false), { tone: "grey", text: "尚未生成" });
  assert.deepEqual(getPreviewStatus({ ok: false }, 3, false), { tone: "red", text: "未生成 · 缺少 3 项" });
  assert.deepEqual(getPreviewStatus({ ok: false }, 0, false), { tone: "grey", text: "待生成" });
  const doc = buildPaymentDoc(p01Form());
  const ok = { ok: true as const, blocks: doc.blocks, count: doc.count };
  assert.deepEqual(getPreviewStatus(ok, 0, true), { tone: "amber", text: "有未生成的修改" });
  assert.deepEqual(getPreviewStatus(ok, 0, false), { tone: "green", text: "已生成 · 共 7 条" });
});

test("isDirty：快照逐字比较", () => {
  const form = p01Form();
  const doc = buildPaymentDoc(form);
  const result = { ok: true as const, blocks: doc.blocks, count: doc.count };
  assert.equal(isDirty(result, JSON.stringify(form), form), false);
  assert.equal(isDirty(result, JSON.stringify(form), { ...form, deposit: "0.0001" }), true);
  assert.equal(isDirty(null, null, form), false);
});
