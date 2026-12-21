import assert from "node:assert/strict";
import test from "node:test";

import { buildCopyHtml, buildCopyText, escapeHtml } from "./copy.ts";
import type { DocBlock } from "./types.ts";

const blocks: DocBlock[] = [
  { cls: "doc-h", segs: [{ t: "1、标题", m: false }] },
  { cls: "doc-p", segs: [{ t: "前 " , m: false }, { t: "差异 <&>", m: true }, { t: " 后", m: false }] },
];

test("buildCopyText：每段一行，段间 \\n，只含正文", () => {
  assert.equal(buildCopyText(blocks), "1、标题\n前 差异 <&> 后");
});

test("buildCopyHtml：高亮开 → span 包裹并转义 & < >；标题段 bold", () => {
  const html = buildCopyHtml(blocks, true);
  assert.ok(html.startsWith("<div style=\"font-family:'Songti SC',SimSun,serif;font-size:11pt;line-height:1.6;color:#000000\">"));
  assert.ok(html.endsWith("</div>"));
  assert.ok(html.includes('<p style="margin:0 0 8pt 0;font-weight:bold">1、标题</p>'));
  assert.ok(html.includes('<span style="background-color:#FEF9C2">差异 &lt;&amp;&gt;</span>'));
  assert.ok(html.includes('<p style="margin:0 0 8pt 0">前 <span'));
});

test("buildCopyHtml：高亮关 → 无 #FEF9C2 / span，仍转义", () => {
  const html = buildCopyHtml(blocks, false);
  assert.equal(html.includes("FEF9C2"), false);
  assert.equal(html.includes("<span"), false);
  assert.ok(html.includes("差异 &lt;&amp;&gt;"));
});

test("escapeHtml：只转 & < >", () => {
  assert.equal(escapeHtml('a&b<c>d"e'), 'a&amp;b&lt;c&gt;d"e');
});
