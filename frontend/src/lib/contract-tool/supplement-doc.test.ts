import assert from "node:assert/strict";
import test from "node:test";

import { buildSupplementDoc } from "./supplement-doc.ts";
import { s01Form, s02Form, supplementWith, textOf } from "./test-fixtures.ts";

test("S-01：含 / 有户口 / 动迁 / 多人 → 6 条，5.7 与 6.2 高亮且「共同共有」", () => {
  const doc = buildSupplementDoc(s01Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 6);
  assert.equal(texts.filter((t) => /^\d+、/.test(t)).length, 6);
  assert.ok(texts.some((t) => t.includes("均已包含在房价款内，不再另行结算")));
  assert.ok(texts.some((t) => t.startsWith("2、关于不动产内户口的迁出：")));
  assert.ok(texts.includes("5.7 甲方确认：该房屋系甲方动迁安置所得。"));
  assert.ok(texts.includes("6.2 乙方确认，乙方的产权分配方式为：共同共有。"));
  const marked = doc.blocks.flatMap((b) => b.segs).filter((s) => s.m).map((s) => s.t);
  assert.ok(marked.includes("5.7 甲方确认：该房屋系甲方动迁安置所得。"));
  assert.ok(marked.includes("6.2 乙方确认，乙方的产权分配方式为：共同共有。"));
});

test("S-02：不含 / 无户口 / 非动迁 / 一人 → （若有）标题、无 5.7/6.2、迁出时间仍写当前值", () => {
  const doc = buildSupplementDoc(s02Form());
  const texts = textOf(doc.blocks);
  assert.equal(doc.count, 6);
  assert.ok(texts.some((t) => t.includes("均不包含在房价款内，另行结算")));
  const heading = doc.blocks.find((b) => b.segs.map((s) => s.t).join("").startsWith("2、关于不动产内户口的迁出"));
  assert.ok(heading);
  assert.equal(heading.segs.map((s) => s.t).join(""), "2、关于不动产内户口的迁出（若有）：");
  assert.ok(heading.segs.some((s) => s.m && s.t === "（若有）"));
  assert.equal(texts.some((t) => t.includes("5.7 甲方确认")), false);
  assert.equal(texts.some((t) => t.includes("6.2 乙方确认")), false);
  assert.ok(texts.some((t) => t.includes("甲方应于办理产权过户手续之前，向该不动产所在地的公安派出机构")));
});

test("户口=无时迁出时间隐藏但正文仍用当前值（含自定义值）", () => {
  const doc = buildSupplementDoc(supplementWith({ ...s02Form(), householdMoveOutDate: "2027 年元旦前" }));
  assert.ok(textOf(doc.blocks).some((t) => t.includes("甲方应于2027 年元旦前，向该不动产所在地")));
});

test("户口=有 / 非动迁 时不输出 5.7；多人决定 6.2", () => {
  const docs = textOf(buildSupplementDoc(supplementWith({ ...s01Form(), relocation: "not" })).blocks);
  assert.equal(docs.some((t) => t.includes("5.7 甲方确认")), false);
  const one = textOf(buildSupplementDoc(supplementWith({ ...s01Form(), buyerCount: "one" })).blocks);
  assert.equal(one.some((t) => t.includes("6.2 乙方确认")), false);
});
