import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyWechatLoginFailure,
  shouldRenewSession,
} from "../miniprogram/utils/session-rules.ts";
import { singleFlight } from "../miniprogram/utils/single-flight.ts";
import { toWechatLoginView } from "../miniprogram/utils/wechat-login-view.ts";

test("只有会话过期的 40101 才触发自动续期", () => {
  assert.equal(shouldRenewSession(401, 40101), true);
  assert.equal(shouldRenewSession(401, 40102), false);
  assert.equal(shouldRenewSession(401, 40103), false);
  assert.equal(shouldRenewSession(403, 40303), false);
  assert.equal(shouldRenewSession(500, 40101), false);
});

test("微信登录失败区分未绑定、需改密与暂时异常", () => {
  assert.equal(
    classifyWechatLoginFailure(401, { code: 40103, message: "未绑定" }).kind,
    "unbound",
  );
  assert.equal(
    classifyWechatLoginFailure(403, { code: 40303, message: "请先改密" }).kind,
    "must_change_password",
  );
  assert.equal(
    classifyWechatLoginFailure(503, { code: 50302, message: "暂不可用" }).kind,
    "transient",
  );
  assert.equal(classifyWechatLoginFailure(0, "not-json").kind, "transient");
});

test("微信快捷登录卡片按状态给出唯一动作", () => {
  assert.equal(toWechatLoginView(null).action, "");
  assert.equal(
    toWechatLoginView({ bound: false, available: true }).actionText,
    "绑定当前微信",
  );
  assert.equal(
    toWechatLoginView({ bound: true, available: true }).actionText,
    "解除绑定",
  );
  assert.equal(
    toWechatLoginView({ bound: true, available: false }).action,
    "unbind",
  );
});

test("并发续期共享同一个在途任务", async () => {
  let calls = 0;
  let release: (value: number) => void = () => undefined;
  const run = singleFlight(() => {
    calls += 1;
    return new Promise<number>((resolve) => {
      release = resolve;
    });
  });
  const first = run();
  const second = run();
  assert.equal(calls, 1);
  release(7);
  assert.equal(await first, 7);
  assert.equal(await second, 7);
  const third = run();
  assert.equal(calls, 2);
  release(8);
  assert.equal(await third, 8);
});
