import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeReturnTo } from "./return-to.ts";

test("returnTo：保留合法站内路径、查询串与锚点", () => {
  assert.equal(normalizeReturnTo("/"), "/");
  assert.equal(normalizeReturnTo("/system/users"), "/system/users");
  assert.equal(
    normalizeReturnTo("%2Fsystem%2Fusers%3Fpage%3D2%26status%3Dactive"),
    "/system/users?page=2&status=active",
  );
  assert.equal(normalizeReturnTo("/system/users?tab=role#member"), "/system/users?tab=role#member");
});

test("returnTo：拒绝外部地址、协议相对地址与反斜杠", () => {
  assert.equal(normalizeReturnTo("https://evil.com"), "/");
  assert.equal(normalizeReturnTo("//evil.com"), "/");
  assert.equal(normalizeReturnTo("/\\evil.com"), "/");
  assert.equal(normalizeReturnTo("%2F%5Cevil.com"), "/");
});

test("returnTo：拒绝 TAB/换行等 C0 控制字符绕过", () => {
  assert.equal(normalizeReturnTo("/%09/evil.com"), "/");
  assert.equal(normalizeReturnTo("/\t/evil.com"), "/");
  assert.equal(normalizeReturnTo("/%0A/evil.com"), "/");
  assert.equal(normalizeReturnTo("/%0D/evil.com"), "/");
  assert.equal(normalizeReturnTo("/%00evil.com"), "/");
});

test("returnTo：循环解码最多 3 次，覆盖多重编码绕过", () => {
  assert.equal(normalizeReturnTo("/%252F%252Fevil.com"), "/");
  assert.equal(normalizeReturnTo("/%25252F%25252Fevil.com"), "/");
  // 超过 3 层编码时只解码 3 次；剩余尚未解开的编码串不是站内路径，回退首页。
  assert.equal(normalizeReturnTo("%2525252F%2525252Fevil.com"), "/");
});

test("returnTo：非法百分号编码回退首页", () => {
  assert.equal(normalizeReturnTo("/%E0%A4%A"), "/");
  assert.equal(normalizeReturnTo("/%"), "/");
});
