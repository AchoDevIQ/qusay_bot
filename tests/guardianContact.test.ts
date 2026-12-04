// زر شريط ولي الأمر: يفتح الواتساب لو التليگرام والرسالة جاهزة بيها اسم الطالب الكامل (طلبه 2026-12-04)
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardianMsg, wayUrl } from "../lib/guardianContact.ts";

const NAME = "قصي كاطع موسى حسن";
const text = (url: string) => new URL(url.replace(/^tg:\/\//, "https://tg/")).searchParams.get("text");

test("الرسالة الجاهزة بيها اسم الطالب الكامل", () => {
  assert.equal(guardianMsg(`  قصي  كاطع موسى   حسن `), `السلام عليكم، آني ولي أمر الطالب ${NAME}. أريد رابط استلام درجاته.`);
});

test("تليگرام بالمعرف والرقم، والواتساب: الرسالة تنكتب بالرابط", () => {
  const msg = guardianMsg(NAME);
  const byTg = wayUrl("tg", "", "qusay_math", msg);
  assert.match(byTg, /^tg:\/\/resolve\?domain=qusay_math&text=/);
  assert.equal(text(byTg), msg);
  const byPhone = wayUrl("tg", "07701234567", "", msg);
  assert.match(byPhone, /^tg:\/\/resolve\?phone=9647701234567&text=/);
  assert.equal(text(byPhone), msg);
  const wa = wayUrl("wa", "07701234567", "", msg);
  assert.match(wa, /^https:\/\/wa\.me\/9647701234567\?text=/);
  assert.equal(text(wa), msg);
});

test("الاتصال ما بيه رسالة، وبلا اسم الرابط مثل قبل", () => {
  assert.equal(wayUrl("call", "07701234567", "", guardianMsg(NAME)), "tel:07701234567");
  assert.equal(wayUrl("tg", "", "qusay_math"), "tg://resolve?domain=qusay_math");
  assert.equal(wayUrl("wa", "07701234567"), "https://wa.me/9647701234567");
});

test("📤 رسالة الطالب لولي أمره بيها اسمه والرابط، بلا الرمز", async () => {
  const { shareMsg } = await import("../lib/guardianContact.ts");
  const m = shareMsg(`  ${NAME} `, "https://x/store/guardian?d=d5.1.abc");
  assert.match(m, new RegExp(`ولي أمر الطالب ${NAME}\.`));
  assert.match(m, /\nhttps:\/\/x\/store\/guardian\?d=d5\.1\.abc\n/);
  assert.doesNotMatch(m, /رمز/);
});

test("👦👧 ابني لو بنتي حسب الطالب", async () => {
  const { kid, shareMsg, guardianMsg } = await import("../lib/guardianContact.ts");
  assert.equal(kid("بنات").title, "درجات بنتي");
  assert.equal(kid("أنثى").title, "درجات بنتي");
  assert.equal(kid("بنين").title, "درجات ابني");
  assert.equal(kid("").title, "درجات ابني");
  const girl = shareMsg("زهراء علي حسن", "https://x", "بنات");
  assert.match(girl, /ولي أمر الطالبة زهراء علي حسن\. تستلم بيها درجاتها/);
  assert.match(girl, /أيقونة «درجات بنتي»/);
  assert.doesNotMatch(girl, /ابني/);
  assert.match(guardianMsg("زهراء علي", "أنثى"), /ولي أمر الطالبة زهراء علي\. أريد رابط استلام درجاتها\./);
});
