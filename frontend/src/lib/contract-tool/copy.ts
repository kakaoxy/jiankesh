import type { DocBlock } from "./types.ts";

/** HTML 文本转义：只转 & < >（与设计稿 buildCopyHtml 一致）。 */
export function escapeHtml(text: string): string {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 复制用 HTML：仅条款正文；高亮开启时差异片段包 #FEF9C2 span，关闭时纯文本段落。 */
export function buildCopyHtml(blocks: DocBlock[], highlight: boolean): string {
  const paras = blocks
    .map((b) => {
      const inner = b.segs
        .map((sg) => (sg.m && highlight ? '<span style="background-color:#FEF9C2">' + escapeHtml(sg.t) + "</span>" : escapeHtml(sg.t)))
        .join("");
      const weight = b.cls === "doc-h" ? ";font-weight:bold" : "";
      return '<p style="margin:0 0 8pt 0' + weight + '">' + inner + "</p>";
    })
    .join("");
  return (
    "<div style=\"font-family:'Songti SC',SimSun,serif;font-size:11pt;line-height:1.6;color:#000000\">" +
    paras +
    "</div>"
  );
}

/** 复制用纯文本：每段一行，段间 \n；不含页面标题、按钮与页脚。 */
export function buildCopyText(blocks: DocBlock[]): string {
  return blocks.map((b) => b.segs.map((sg) => sg.t).join("")).join("\n");
}
