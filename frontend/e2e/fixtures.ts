import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, test as base } from "@playwright/test";

/**
 * E2E 截图夹具（06-验收与发布.md §6.2「每个场景至少 1 条截图/Trace」）。
 *
 * 每条用例结束时把当前页面截一张图落到 `docs/Done/003-用户与权限管理模块与登录页/evidence/S6/`
 * （需求已归档，证据与文档同目录，避免写回 docs/To-do/），文件名带 spec、用例序号与标题，
 * 便于验收时按场景逐条对照。截图失败不影响用例结论（只打日志）。
 */

const EVIDENCE_DIR = join(
  process.cwd(),
  "..",
  "docs",
  "Done",
  "003-用户与权限管理模块与登录页",
  "evidence",
  "S6",
);

const counters = new Map<string, number>();

function slugify(title: string): string {
  return title
    .replace(/[^\p{Script=Han}\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    // Playwright 夹具的 `use` 是回调，不是 React Hook。
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(page);

    if (testInfo.status === "skipped") return;

    const spec = (testInfo.titlePath[0] ?? "spec").replace(/\.spec\.ts$/, "");
    const index = (counters.get(spec) ?? 0) + 1;
    counters.set(spec, index);
    const file = join(
      EVIDENCE_DIR,
      `S6E-${spec}-${String(index).padStart(2, "0")}-${slugify(testInfo.title)}.png`,
    );

    try {
      mkdirSync(EVIDENCE_DIR, { recursive: true });
      await page.screenshot({ path: file, fullPage: false });
    } catch (error) {
      console.warn(`截图失败：${file}`, error);
    }
  },
});

export { expect };
