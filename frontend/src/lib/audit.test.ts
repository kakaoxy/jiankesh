/**
 * 操作日志前端的纯逻辑单测（阶段 5 §7.4）。
 * 运行：node --experimental-strip-types --test "src/lib/*.test.ts"
 * 只覆盖不依赖 DOM 的函数：筛选 URL 序列化、日期范围、分页边界、diff 渲染、导出轮询状态机。
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildDiff, displayValue, hasSnapshot } from "./audit-diff.ts";
import { decidePoll } from "./audit-export.ts";
import { buildAuditQuery, parseAuditFilters } from "./audit-query.ts";
import { addDaysISO, diffInDays, rangeToDates, resolveRange, shanghaiDate } from "./audit-filters.ts";
import { pageList, totalPagesOf, visibleRange } from "./pagination.ts";

test("筛选：空条件不写 URL，翻页与自定义范围可还原", () => {
  assert.equal(
    buildAuditQuery({ from: "2026-11-27", to: "2026-12-03", operator: "", module: "", action: "", object: "" }, 1, 9),
    "from=2026-11-27&to=2026-12-03",
  );
  assert.equal(
    buildAuditQuery({ from: "2026-11-27", to: "2026-12-03", operator: "陈知行", module: "用户管理", action: "user.create", object: "JK2026" }, 3, 20),
    "from=2026-11-27&to=2026-12-03&operator=%E9%99%88%E7%9F%A5%E8%A1%8C&module=%E7%94%A8%E6%88%B7%E7%AE%A1%E7%90%86&action=user.create&object=JK2026&page=3&page_size=20",
  );
});

test("筛选：URL 参数解析忽略空值与非法页码", () => {
  const filters = parseAuditFilters({
    from: "2026-11-27",
    to: "2026-12-03",
    operator: "",
    module: "角色权限",
    object: "x".repeat(80),
    page: "-2",
  });
  assert.equal(filters.filters.operator, "");
  assert.equal(filters.filters.module, "角色权限");
  assert.equal(filters.filters.object.length, 64);
  assert.equal(filters.page, 1);
  assert.equal(filters.pageSize, 9);
  assert.equal(parseAuditFilters({ page_size: "20" }).pageSize, 20);
  assert.equal(parseAuditFilters({ page_size: "999" }).pageSize, 9);
  assert.equal(parseAuditFilters({ page_size: "abc" }).pageSize, 9);
});

test("日期范围：预设换算与反推一致，跨预设回退自定义", () => {
  const today = "2026-12-03";
  assert.deepEqual(rangeToDates("today", today), { from: "2026-12-03", to: "2026-12-03" });
  assert.deepEqual(rangeToDates("7d", today), { from: "2026-11-27", to: "2026-12-03" });
  assert.deepEqual(rangeToDates("30d", today), { from: "2026-11-04", to: "2026-12-03" });
  assert.equal(resolveRange("2026-11-27", "2026-12-03", today), "7d");
  assert.equal(resolveRange("2026-11-01", "2026-11-30", today), "custom");
  assert.equal(resolveRange("", "", today), "7d");
});

test("日期范围：闭区间天数含首尾，180 天边界", () => {
  assert.equal(diffInDays("2026-12-03", "2026-12-03"), 1);
  assert.equal(diffInDays("2026-11-27", "2026-12-03"), 7);
  assert.equal(diffInDays("2026-06-07", "2026-12-03"), 180);
  assert.equal(diffInDays("2026-06-06", "2026-12-03"), 181);
  assert.equal(diffInDays("", "2026-12-03"), null);
});

test("日期范围：统一 Asia/Shanghai 口径，UTC 日界与加减天数不偏移", () => {
  assert.equal(shanghaiDate(new Date("2026-12-03T17:30:00Z")), "2026-12-04");
  assert.equal(shanghaiDate(new Date("2026-12-03T15:59:59Z")), "2026-12-03");
  assert.equal(addDaysISO("2026-12-03", -6), "2026-11-27");
  assert.equal(addDaysISO("2026-12-03", -29), "2026-11-04");
  assert.equal(addDaysISO("2026-03-01", -1), "2026-02-28");
  assert.equal(addDaysISO("2026-12-03", -179), "2026-06-07");
});

test("分页：248 条 9 条一页为 28 页，末页 5 条", () => {
  assert.equal(totalPagesOf(248, 9), 28);
  assert.deepEqual(visibleRange(1, 9, 248), { start: 1, end: 9 });
  assert.deepEqual(visibleRange(28, 9, 248), { start: 244, end: 248 });
  assert.deepEqual(visibleRange(1, 9, 0), { start: 0, end: 0 });
});

test("分页：超过 7 页时首末常显、中段省略号", () => {
  assert.deepEqual(pageList(1, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageList(1, 28), [1, 2, 3, 4, 5, "ellipsis", 28]);
  assert.deepEqual(pageList(14, 28), [1, "ellipsis", 13, 14, 15, "ellipsis", 28]);
  assert.deepEqual(pageList(28, 28), [1, "ellipsis", 24, 25, 26, 27, 28]);
});

test("diff：字段名用后端标签，未知键回退原始 key，敏感值为 ***", () => {
  const rows = buildDiff({
    before_json: { name: "验收新建", phone: "***", status: "active" },
    after_json: { name: "验收改名", phone: "***", status: "active", unknown_key: 1 },
    field_labels: { name: "姓名", phone: "手机号", status: "状态" },
  });
  assert.deepEqual(
    rows.map((row) => [row.label, row.changed]),
    [
      ["姓名", true],
      ["手机号", false],
      ["状态", false],
      ["unknown_key", true],
    ],
  );
  assert.equal(displayValue(null), "—");
  assert.equal(displayValue([]), "—");
  assert.equal(displayValue(["a", "b"]), "a、b");
  assert.equal(hasSnapshot({ before_json: null, after_json: null }), false);
  assert.equal(hasSnapshot({ before_json: { a: 1 }, after_json: null }), true);
});

test("导出轮询：完成/失败/超时三分支", () => {
  assert.deepEqual(decidePoll({ status: "completed", download_url: "/api/v1/audit-logs/export/1/download" }, 0, 60_000), {
    action: "download",
    url: "/api/v1/audit-logs/export/1/download",
  });
  assert.deepEqual(decidePoll({ status: "processing" }, 1_000, 60_000), { action: "continue" });
  assert.deepEqual(decidePoll({ status: "failed", error: "生成文件失败" }, 1_000, 60_000), {
    action: "failed",
    message: "生成文件失败",
  });
  assert.deepEqual(decidePoll({ status: "pending" }, 60_000, 60_000), { action: "timeout" });
  assert.deepEqual(decidePoll({ status: "completed", download_url: null }, 0, 60_000), {
    action: "failed",
    message: "导出完成但缺少下载地址",
  });
});
