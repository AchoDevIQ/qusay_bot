// ولي الأمر برمز سري على تطبيق ابنه: ينربط كولي أمر، والرمز الغلط ينقفل، وصفحته برمزه بس، و«✅ استلمت» تشتغل
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-gpin-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { "Content-Type": "application/json" } })) as typeof fetch;

const { one, put } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const { homeToken, appKey } = await import("../lib/webAuth.ts");
const { pinGuardian, verifyGuardToken, resetPin, issuePin, issuedCode } = await import("../lib/guardianPin.ts");
const { guardianAction } = await import("../lib/guardianApi.ts");
const { guardianOf } = await import("../lib/access.ts");
const { send } = await import("../lib/telegram.ts");
await ensure();

const SID = 10_000_000_000_050;
await put("students", { user_id: SID, name: "علي حسن", curr: "عربي", exam: "إلكتروني", created: "2026-01-01 10:00:00" });
const auth = { token: homeToken(SID), app: appKey(SID) };
const act = (action: string, x: object = {}) => guardianAction({ ...auth, action, ...x });

let CODE = "";
test("بس من التطبيق، والرمز ينطيه الأستاذ: الطالب ما يگدر يحط رمز، ورمز انحط قبل من تلفونه ما ينحسب", async () => {
  await assert.rejects(guardianAction({ token: homeToken(SID), app: "0".repeat(32), action: "state" }), /التطبيق/);
  assert.equal((await act("state")).hasPin, false);
  await assert.rejects(act("setPin", { pin: "4826", pin2: "4826" }), /ينطيه الأستاذ/);
  // رمز قديم انحط من تلفون الطالب (قبل 2026-11-22): ما يفتح ولا ينحسب
  await put("guardian_pins", { user_id: SID, hash: "x:y", method: "pin", fails: 0, locked_until: null, created: "2026-11-01 10:00" });
  assert.equal((await act("state")).hasPin, false);
  await assert.rejects(act("open", { pin: "4826" }), /ما انطى رمز/);
  CODE = await issuePin(SID);
  assert.match(CODE, /^\d{4}$/);
  assert.notEqual(CODE, "1234");
  assert.equal(await issuedCode(SID), CODE);
  assert.equal((await act("state")).hasPin, true);
  const r: any = await act("open", { pin: [...CODE].map((d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]).join("") });
  assert.equal(verifyGuardToken(r.gtoken), SID, "الأرقام العربية تنقبل");
  assert.equal((await guardianOf(SID))?.guardian_id, pinGuardian(SID), "ينحسب ولي أمر مربوط");
});

test("الرمز الغلط: 5 مرات تقفله، والصح يفتح بعد القفل", async () => {
  const bad = CODE === "0000" ? "1357" : "0000";
  for (let i = 1; i <= 4; i++) await assert.rejects(act("open", { pin: bad }), /غلط/);
  await assert.rejects(act("open", { pin: bad }), /انقفل/);
  await assert.rejects(act("open", { pin: CODE }), /انقفل/, "حتى الصح ما يفتح وهو مقفول");
  await put("guardian_pins", { ...(await one("guardian_pins", { user_id: SID }))!, locked_until: String(Date.now() - 1) });
  const r: any = await act("open", { pin: CODE });
  assert.equal(verifyGuardToken(r.gtoken), SID);
});

test("رسائل ولي الأمر برمزه بس، والدوسة توصل للبوت باسمه", async () => {
  const g: any = await act("open", { pin: CODE });
  await send(pinGuardian(SID), "📝 تم تصحيح امتحانك", { kb: [[{ text: "✅ استلمت", callback_data: "gs:done" }]] });
  await assert.rejects(act("list", { gtoken: "g1.2.3" }), /رمزك/);
  const l: any = await act("list", { gtoken: g.gtoken });
  assert.equal(l.msgs.at(-1).text, "📝 تم تصحيح امتحانك");
  const c: any = await act("cb", { gtoken: g.gtoken, mid: l.msgs.at(-1).mid, data: "gs:done" });
  assert.equal(c.answer, "✅ تم");
});

test("صاحب البوت يشيل الرمز: ينفك الربط، ورمز جديد يبطل القديم", async () => {
  await resetPin(SID);
  assert.equal((await act("state")).hasPin, false);
  assert.equal(await guardianOf(SID), null);
  const old = await issuePin(SID);
  CODE = await issuePin(SID);
  if (old !== CODE) await assert.rejects(act("open", { pin: old }), /غلط/);
  assert.equal((await act("state")).hasPin, true);
});

test("الوجه: بصمة مشفرة، القريب يفتح والبعيد يرفض، والصور تنحفظ مشفرة وصاحب البوت يشوفها", async () => {
  const { setFace, openWithFace, signPhotos } = await import("../lib/guardianPin.ts");
  const { one } = await import("../lib/db.ts");
  const face = Array.from({ length: 128 }, (_, i) => Math.sin(i) * 0.1);
  const near = face.map((x) => x + 0.01);
  const far = face.map((x, i) => x + (i % 2 ? 0.2 : -0.2));
  const jpg = "data:image/jpeg;base64," + Buffer.from("fake-jpeg").toString("base64");
  await assert.rejects(setFace(SID, [1, 2, 3], jpg), /الوجه/);
  await setFace(SID, face, jpg);
  const row = await one("guardian_pins", { user_id: SID });
  assert.ok(String(row?.face).startsWith("v1."), "البصمة مشفرة");
  assert.ok(!String(row?.face).includes("0.0841"), "ما تنقرا بدون المفتاح");
  assert.equal(verifyGuardToken(await openWithFace(SID, near, jpg)), SID);
  await assert.rejects(openWithFace(SID, far, jpg), /ما تطابق/);
  const photos = await signPhotos(SID);
  assert.ok(photos.length >= 2);
  assert.ok(photos.some((p) => p.kind === "تسجيل الوجه"));
  assert.equal(Buffer.from(photos[0].src.split(",")[1], "base64").toString(), "fake-jpeg");
});

test("تلفون ولي الأمر نفسه: رابطه يفتح الصفحة برمزه بس، وينبطل إذا انصفّر الرمز، ويحفظ اشتراك الإشعارات", async () => {
  const { deviceLink, verifyDeviceKey } = await import("../lib/guardianPush.ts");
  const { find } = await import("../lib/db.ts");
  const link = await deviceLink(SID);
  const d = new URL(link).searchParams.get("d")!;
  assert.equal(await verifyDeviceKey(d), SID);
  const own = (action: string, x: object = {}) => guardianAction({ d, action, ...x });
  const st: any = await own("state");
  assert.equal(st.own, true);
  await assert.rejects(own("setPin", { pin: "1357", pin2: "1357" }), /تلفون ابنك/);
  const o: any = await own("open", { pin: CODE });
  await own("pushSub", { gtoken: o.gtoken, sub: { endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } } });
  assert.equal((await find("guardian_push", { user_id: SID })).length, 1);
  await assert.rejects(own("pushSub", { gtoken: o.gtoken, sub: { endpoint: "http://bad", keys: {} } }), /الإشعارات/);
  await resetPin(SID);
  assert.equal(await verifyDeviceKey(d), null, "الرابط القديم ينبطل");
  await assert.rejects(own("state"), /انتهى/);
});

test("ensurePin: رمز محفوظ بلا سجله ينصنع من جديد، والصالح يبقى نفسه", async () => {
  const P = await import("../lib/guardianPin.ts");
  const db = await import("../lib/db.ts");
  const sid = 77000123;
  const first = await P.ensurePin(sid);
  assert.equal(await P.ensurePin(sid), first);
  await db.remove("guardian_pins", { user_id: sid });
  const again = await P.ensurePin(sid);
  assert.ok(await db.one("guardian_pins", { user_id: sid }));
  assert.equal(await P.issuedCode(sid), again);
});
