// 📱 الدخول برقم التلفون بس: نفس قواعد قفل الجهاز مال سيرفر التطبيق
import test from "node:test";
import assert from "node:assert/strict";
import { deviceAllowed } from "../lib/appReg.ts";

const A = "11111111-2222-4333-8444-555555555555", B = "99999999-8888-4777-8666-555555555555";

test("بلا قفل، أو نفس الجهاز: يدخل", () => {
  assert.equal(deviceAllowed(null, false, false, A), true);
  assert.equal(deviceAllowed({ deviceId: A }, false, false, A), true);
});
test("مقفول على تلفون ثاني: ما يدخل", () => {
  assert.equal(deviceAllowed({ deviceId: B, allowSwitch: false, exempt: false }, false, false, A), false);
});
test("أكثر من جهاز، أو فتح عام، أو إذن تبديل، أو قفل قديم مو بشكل الرقم الجديد: يدخل", () => {
  assert.equal(deviceAllowed({ deviceId: B }, true, false, A), true);
  assert.equal(deviceAllowed({ deviceId: B }, false, true, A), true);
  assert.equal(deviceAllowed({ deviceId: B, allowSwitch: true }, false, false, A), true);
  assert.equal(deviceAllowed({ deviceId: B, exempt: true }, false, false, A), true);
  assert.equal(deviceAllowed({ deviceId: "TP1A.220624.014" }, false, false, A), true);
});
