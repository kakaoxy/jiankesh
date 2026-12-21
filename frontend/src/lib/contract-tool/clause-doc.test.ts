import assert from "node:assert/strict";
import test from "node:test";

import { clauseBlocks } from "./clause-doc.ts";
import { textOf } from "./test-fixtures.ts";

test("第九条：3 段乙方违约责任，无高亮", () => {
  const blocks = clauseBlocks("article09");
  const texts = textOf(blocks);
  assert.equal(blocks.length, 3);
  assert.ok(texts[0].startsWith("（1）乙方未按照本合同及各项附件等约定履行的"));
  assert.ok(texts[1].includes("乙方承担根本性违约责任"));
  assert.ok(texts[2].endsWith("甲方可主张差额部分的赔偿。"));
  assert.equal(blocks.some((b) => b.segs.some((s) => s.m)), false);
});

test("第十条：3 段甲方违约责任", () => {
  const texts = textOf(clauseBlocks("article10"));
  assert.equal(texts.length, 3);
  assert.ok(texts[0].startsWith("（1）甲方未按照本合同及各项附件等约定履行的"));
  assert.ok(texts[1].includes("甲方承担根本性违约责任"));
  assert.ok(texts[2].endsWith("乙方可主张差额部分的赔偿。"));
});

test("未选返回空", () => {
  assert.deepEqual(clauseBlocks(null), []);
});
