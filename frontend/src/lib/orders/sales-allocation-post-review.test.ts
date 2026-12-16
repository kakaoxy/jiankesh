import assert from "node:assert/strict";
import test from "node:test";

import {
  canAccessBusinessConfirm,
  contributionRemainder,
  formatContributionPercent,
  salesAllocationEditBlock,
} from "./sales-allocation.ts";

test("已完结但未锁定的订单仍可维护；取消或锁定后不可维护", () => {
  const done = { orderNo: "JK202612001", stage: "done" as const };
  assert.equal(salesAllocationEditBlock(done, true), null);
  assert.ok(salesAllocationEditBlock({ ...done, salesContributionLockedAt: "2026-12-31 18:00" }, true));
  assert.ok(salesAllocationEditBlock({ ...done, stage: "cancelled" }, true));
  assert.ok(salesAllocationEditBlock({ ...done, orderNo: undefined }, true));
});

test("贡献比例格式化与剩余比例在边界值上保持两位小数与 100% 合计", () => {
  assert.equal(formatContributionPercent("0.01"), "0.01");
  assert.equal(contributionRemainder("0.01"), "99.99");
  assert.equal(formatContributionPercent("99.99"), "99.99");
  assert.equal(contributionRemainder("99.99"), "0.01");
  assert.equal(formatContributionPercent(" 33.3 "), "33.30");
  assert.equal(contributionRemainder("33.33"), "66.67");
});

test("业务确认入口：无当前用户 id 但具备办理权限的管理员/运营仍可代确认", () => {
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: true, currentUserId: undefined },
    ),
    true,
  );
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: false, currentUserId: undefined },
    ),
    false,
  );
});
