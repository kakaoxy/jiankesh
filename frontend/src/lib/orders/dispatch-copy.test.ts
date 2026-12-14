import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildDispatchCopyText,
  dispatchCopyAmountText,
  dispatchCopyTimeText,
} from "./dispatch-copy.ts";

const LABELS = [
  "地址：",
  "对接人：",
  "对接人电话：",
  "时间：",
  "合同价：",
  "金额：",
  "婚姻状况：",
  "银行：",
  "备注：",
];

test("完整组合贷：固定 9 行、公在前商在后", () => {
  const text = buildDispatchCopyText({
    address: "测试路 1 号 101 室",
    contactName: "测试经纪人",
    contactPhone: "13800001111",
    appointmentDate: "2026-12-13",
    appointmentTime: "13:00",
    contractWan: 120,
    loanMethod: "组合贷",
    commercialWan: 40,
    fundWan: 40,
    marriage: "已婚",
    bankShort: "中信",
    note: "测试备注",
  });
  assert.equal(
    text,
    [
      "地址：测试路 1 号 101 室",
      "对接人：测试经纪人",
      "对接人电话：13800001111",
      "时间：12月13号13点",
      "合同价：120",
      "金额：40公+40商",
      "婚姻状况：已婚",
      "银行：中信",
      "备注：测试备注",
    ].join("\n"),
  );
});

test("全空：仍保留 9 行标签与空值", () => {
  const text = buildDispatchCopyText({});
  assert.equal(text.split("\n").length, 9);
  assert.deepEqual(
    text.split("\n").map((line) => line.slice(0, line.indexOf("：") + 1)),
    LABELS,
  );
  assert.equal(
    text,
    [
      "地址：",
      "对接人：",
      "对接人电话：",
      "时间：",
      "合同价：",
      "金额：",
      "婚姻状况：",
      "银行：",
      "备注：",
    ].join("\n"),
  );
});

test("金额：纯商贷/纯公积金/组合贷单侧/两侧缺失", () => {
  assert.equal(dispatchCopyAmountText("商贷", 190, 0), "190商");
  assert.equal(dispatchCopyAmountText("公积金", 0, 60), "60公");
  assert.equal(dispatchCopyAmountText("组合贷", 0, 40), "40公");
  assert.equal(dispatchCopyAmountText("组合贷", 40, 0), "40商");
  assert.equal(dispatchCopyAmountText("组合贷", undefined, undefined), "");
  // 方法语义优先：纯贷强制只输出对应一侧。
  assert.equal(dispatchCopyAmountText("商贷", 0, 60), "");
  assert.equal(dispatchCopyAmountText("公积金", 190, 0), "");
});

test("时间：分钟非 0、只有日期、只有时间、都缺失", () => {
  assert.equal(dispatchCopyTimeText("2026-12-13", "13:30"), "12月13号13点30分");
  assert.equal(dispatchCopyTimeText("2026-12-13", "09:05"), "12月13号9点5分");
  assert.equal(dispatchCopyTimeText("2026-12-13", ""), "12月13号");
  assert.equal(dispatchCopyTimeText("", "13:00"), "13点");
  assert.equal(dispatchCopyTimeText(undefined, undefined), "");
  assert.equal(dispatchCopyTimeText("2026-12-13T00:00:00+08:00", "13:00:00"), "12月13号13点");
});

test("数字：去千分位/尾零，最多两位小数；0 视为未填", () => {
  const text = buildDispatchCopyText({
    contractWan: 1200.5,
    loanMethod: "组合贷",
    commercialWan: 40.25,
    fundWan: 40,
  });
  assert.match(text, /合同价：1200\.5/);
  assert.match(text, /金额：40公\+40\.25商/);
  assert.doesNotMatch(text, /,/);

  const zero = buildDispatchCopyText({ contractWan: 0, commercialWan: 0, fundWan: 0 });
  assert.match(zero, /合同价：\n/);
  assert.match(zero, /金额：\n/);
});

test("文本：地址与备注换行折叠为单空格，不破坏一行一字段", () => {
  const text = buildDispatchCopyText({
    address: "测试路 1 号\n101 室",
    note: "第一行\n第二行   第三行",
  });
  assert.match(text, /地址：测试路 1 号 101 室\n/);
  assert.match(text, /备注：第一行 第二行 第三行$/);
});

test("缺经纪人/婚姻/银行时保持空值，不输出占位符", () => {
  const text = buildDispatchCopyText({
    address: "测试路 1 号",
    appointmentDate: "2026-12-13",
    appointmentTime: "13:00",
  });
  assert.match(text, /对接人：\n/);
  assert.match(text, /对接人电话：\n/);
  assert.match(text, /婚姻状况：\n/);
  assert.match(text, /银行：\n/);
  assert.doesNotMatch(text, /—/);
  assert.doesNotMatch(text, /undefined/);
});

test("无经纪人快照占位「未分配经纪人」按空值输出", () => {
  const text = buildDispatchCopyText({ contactName: "未分配经纪人" });
  assert.match(text, /对接人：\n/);
  assert.doesNotMatch(text, /未分配经纪人/);
});
