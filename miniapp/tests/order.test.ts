import assert from "node:assert/strict";
import test from "node:test";

import { appointmentNoText } from "../miniprogram/utils/order.ts";

test("预约单号文案与报单提醒使用同一标识", () => {
  assert.equal(appointmentNoText({ appointment_no: "A-1023" }), "预约单号 A-1023");
  assert.equal(appointmentNoText({ appointment_no: "A-1001" }), "预约单号 A-1001");
  assert.equal(appointmentNoText({ appointment_no: "" }), "");
});
