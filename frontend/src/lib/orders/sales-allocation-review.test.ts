import assert from "node:assert/strict";
import test from "node:test";

import { canAccessBusinessConfirm } from "./sales-allocation.ts";

test("业务确认入口：报单人本人有权限时可确认", () => {
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: false, currentUserId: 7 },
    ),
    true,
  );
});

test("业务确认入口：第二销售人仅销售权限时不可确认", () => {
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: false, currentUserId: 8 },
    ),
    false,
  );
});

test("业务确认入口：具备办理权限的运营/管理员可代确认他人订单", () => {
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: true, currentUserId: 1 },
    ),
    true,
  );
  // 报单人本人同时具备办理权限也保持可用。
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: true, canUpdate: true, currentUserId: 7 },
    ),
    true,
  );
});

test("业务确认入口：缺少 appointment.update 时任何人都不可确认", () => {
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: false, canUpdate: true, currentUserId: 7 },
    ),
    false,
  );
  assert.equal(
    canAccessBusinessConfirm(
      { salesId: 7 },
      { canConfirm: false, canUpdate: true, currentUserId: 1 },
    ),
    false,
  );
});

test("业务确认入口：缺少当前用户且无办理权限时保持关闭", () => {
  assert.equal(
    canAccessBusinessConfirm({ salesId: 7 }, { canConfirm: true, canUpdate: false }),
    false,
  );
});
