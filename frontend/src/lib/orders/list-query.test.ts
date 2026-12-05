import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_ORDER_LIST_STATE,
  normalizeTab,
  orderListStateKey,
  orderListStateToSearch,
  parseOrderListState,
  toOrderListQuery,
} from "./list-query.ts";

const search = (query: string) => new URLSearchParams(query);

describe("订单列表 URL 状态机", () => {
  it("空 URL 解析为默认状态", () => {
    const state = parseOrderListState(search(""));
    assert.equal(state.tab, DEFAULT_ORDER_LIST_STATE.tab);
    assert.equal(state.page, DEFAULT_ORDER_LIST_STATE.page);
    assert.equal(state.keyword, DEFAULT_ORDER_LIST_STATE.keyword);
    assert.equal(state.bankBranchId, undefined);
    assert.equal(state.followUpId, undefined);
    assert.equal(state.assignedOnly, DEFAULT_ORDER_LIST_STATE.assignedOnly);
    assert.equal(state.needsConfirm, DEFAULT_ORDER_LIST_STATE.needsConfirm);
  });

  it("旧 tab 名称归一化，未知 tab 回落到全部", () => {
    assert.equal(normalizeTab("pending"), "dispatch");
    assert.equal(normalizeTab("signed"), "sign");
    assert.equal(normalizeTab("bogus"), "all");
    assert.equal(normalizeTab(null), "all");
  });

  it("页码与 id 只接受正整数", () => {
    const state = parseOrderListState(search("page=0&bank=-1&owner=abc"));
    assert.equal(state.page, 1);
    assert.equal(state.bankBranchId, undefined);
    assert.equal(state.followUpId, undefined);
  });

  it("关键词截断到 64 字符", () => {
    const state = parseOrderListState(search(`q=${"客".repeat(100)}`));
    assert.equal(state.keyword.length, 64);
  });

  it("序列化只写非默认值且可往返", () => {
    const state = {
      tab: "approval" as const,
      page: 3,
      keyword: "张",
      bankBranchId: 2,
      followUpId: 7,
      assignedOnly: true,
      needsConfirm: true,
    };
    const query = orderListStateToSearch(state);
    assert.equal(query, "tab=approval&page=3&q=%E5%BC%A0&bank=2&owner=7&assigned=1&confirm=1");
    assert.deepEqual(parseOrderListState(search(query)), state);
    assert.equal(orderListStateToSearch(DEFAULT_ORDER_LIST_STATE), "");
  });

  it("请求键随任一筛选项变化，同值稳定", () => {
    const base = DEFAULT_ORDER_LIST_STATE;
    assert.equal(orderListStateKey(base), orderListStateKey({ ...base }));
    assert.notEqual(orderListStateKey(base), orderListStateKey({ ...base, tab: "sign" }));
    assert.notEqual(orderListStateKey(base), orderListStateKey({ ...base, needsConfirm: true }));
    assert.notEqual(orderListStateKey(base, "sales"), orderListStateKey(base));
  });

  it("tab=all 不下发 stage，其余筛选按下发字段映射", () => {
    const all = toOrderListQuery(DEFAULT_ORDER_LIST_STATE);
    assert.equal(all.stage, undefined);
    assert.equal(all.page_size, 8);

    const state = {
      tab: "disbursed" as const,
      page: 2,
      keyword: "李",
      bankBranchId: 3,
      followUpId: 9,
      assignedOnly: true,
      needsConfirm: true,
    };
    const query = toOrderListQuery(state, "sales");
    assert.deepEqual(query, {
      stage: "disbursed",
      keyword: "李",
      bank_branch_id: 3,
      follow_up_id: 9,
      only_assigned: true,
      needs_confirm: true,
      page: 2,
      page_size: 8,
      scope: "sales",
    });
  });
});
