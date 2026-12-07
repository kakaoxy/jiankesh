import assert from "node:assert/strict";
import { test } from "node:test";

import { isOrderNo, orderNoMonth, yearMonthOf } from "./order-no.ts";

test("订单编号支持 3 位及以上序号", () => {
  assert.equal(isOrderNo("JK202612001"), true);
  assert.equal(isOrderNo("JK2026121000"), true);
  assert.equal(isOrderNo("jk202612001"), true);
  assert.equal(isOrderNo("JK20261200"), false);
  assert.equal(isOrderNo("JK202613001"), false);
  assert.equal(isOrderNo("AB202612001"), false);
});

test("订单编号年月与签单日期年月提取", () => {
  assert.equal(orderNoMonth("JK202612001"), "202612");
  assert.equal(orderNoMonth("bad"), "");
  assert.equal(yearMonthOf("2026-12-07"), "202612");
  assert.equal(yearMonthOf(""), "");
});
