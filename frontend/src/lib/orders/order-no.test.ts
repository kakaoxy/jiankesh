import assert from "node:assert/strict";
import { test } from "node:test";

import { isValidIdCard, isValidPhone, isOrderNo, orderNoMonth, yearMonthOf } from "./order-no.ts";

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

test("手机号校验与后端一致：手机/固话/脱敏号", () => {
  assert.equal(isValidPhone("13800138000"), true);
  assert.equal(isValidPhone("02162889901"), true);
  assert.equal(isValidPhone("021-6288 9901"), true);
  assert.equal(isValidPhone("139****7712"), true);
  assert.equal(isValidPhone("12345678901"), false);
  assert.equal(isValidPhone("1380013800"), false);
  assert.equal(isValidPhone(""), false);
});

test("身份证校验与后端一致：15/18 位/脱敏号", () => {
  assert.equal(isValidIdCard("310101199001011234"), true);
  assert.equal(isValidIdCard("31010119900101123X"), true);
  assert.equal(isValidIdCard("310101900101123"), true);
  assert.equal(isValidIdCard("310***********9999"), true);
  assert.equal(isValidIdCard("31010119900101123A"), false);
  assert.equal(isValidIdCard("3101011990010112"), false);
});

test("身份证只去首尾空白：中间空格/连字符前后端一致拒绝", () => {
  assert.equal(isValidIdCard(" 310101199001011234 "), true);
  assert.equal(isValidIdCard("310101 19900101 1234"), false);
  assert.equal(isValidIdCard("310101-19900101-1234"), false);
});
