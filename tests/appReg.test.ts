// تسجيل الطالب الجديد بالتطبيق بطريقة البوت: الزر، والحساب بالمكانين، ويكمل من نفس الخطوة إذا وقف
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-appreg-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none"), APP_WEB_API_KEY: "k" });
const calls: string[] = [];
let failComplete = 1;
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  const json = (o: object, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (u.includes("api.telegram.org")) return json({ ok: true, result: { message_id: 1 } });
  if (u.includes("identitytoolkit")) { calls.push("signIn"); return json({ idToken: `x.${Buffer.from(JSON.stringify({ role: "student" })).toString("base64url")}.y` }); }
  if (u.includes("executeQuery")) {
    if (body.operationName === "GetCurriculums") return json({ data: { curricula: [{ id: "c5", arabicTitle: "الخامس", status: "published" }, { id: "c6", arabicTitle: "السادس العلمي", status: "published" }] } });
    if (body.operationName === "GetExamCenters") return json({ data: { examCenters: [{ id: "x1", name: "مركز", provinces: ["البصرة"] }, { id: "on", name: "الامتحان الإلكتروني", provinces: [] }] } });
  }
  const name = u.split("/").pop()!;
  calls.push(name);
  if (name === "createStudentAuthAccount") return json({ result: { success: true, uid: "fuNEW", password: "pass1234" } });
  if (name === "signupCreateAccount") { assert.equal(body.data.gender, "ذكر"); assert.equal(body.data.gradeLevel, "sixth_preparatory"); assert.equal(body.data.district, "المنصور"); return json({ result: { success: true } }); }
  if (name === "completeStudentProfile") {
    assert.deepEqual(body.data, { curriculumId: "c6", track: "arabic", examCenterId: "on" });
    if (failComplete-- > 0) return json({ error: { message: "يجب ربط حساب تيليغرام الخاص بك أولاً", status: "INVALID_ARGUMENT" } }, 400);
    return json({ result: { success: true } });
  }
  return json({}, 404);
}) as typeof fetch;

const { ensure } = await import("../lib/webApi.ts");
const { one } = await import("../lib/db.ts");
const { appRegAction, setAppReg } = await import("../lib/appReg.ts");
const { verifyPassword } = await import("../lib/password.ts");
await ensure();
const phone = "07711112222";
const form = { n: "علي حسن محمد كاظم", cu: "عربي", gr: "السادس العلمي", g: "بغداد", s: "الكرخ", a: "شارع 14", p1: phone, p2: "07800001111", e: "إلكتروني", c: 0, sx: "بنين", b: "2008-05-04", dz: "المنصور" };

test("الزر مطفي: التسجيل من البوت مسدود", async () => {
  await assert.rejects(appRegAction({ action: "info", phone }), /مسدود/);
});
test("مشغّل: يسوي الحساب بالتطبيق وبالبوت، وإذا وقف يكمل من نفس الخطوة", async () => {
  await setAppReg(true);
  const info: any = await appRegAction({ action: "info", phone, env: "staging" });
  assert.ok(info.districts.includes("المنصور") && info.g.includes("بغداد"));
  await assert.rejects(appRegAction({ action: "register", phone, env: "staging", rev: info.rev, form: { ...form, p1: "07700000000" } }), /نفس الرقم/);
  await assert.rejects(appRegAction({ action: "register", phone, env: "staging", rev: info.rev, form: { ...form, dz: "" } }), /منطقتك/);
  // مقسمة رصافة وكرخ (2026-12-01): منطقة الرصافة ما تنقبل لطالب اختار الكرخ
  assert.ok(info.bySide["الرصافة"].includes("بسمايه") && info.bySide["الكرخ"].includes("حي الجامعة"));
  await assert.rejects(appRegAction({ action: "register", phone, env: "staging", rev: info.rev, form: { ...form, dz: "الأعظمية" } }), /من جانبك/);
  await assert.rejects(appRegAction({ action: "register", phone, env: "staging", rev: info.rev, form }), /تليگرام/);
  assert.deepEqual(calls.filter((c) => c !== "signIn" && !c.startsWith("baghdad_areas")), ["createStudentAuthAccount", "signupCreateAccount", "completeStudentProfile"]);
  calls.length = 0;
  const r: any = await appRegAction({ action: "register", phone, env: "staging", rev: info.rev, form });
  assert.equal(r.password, "pass1234");
  assert.deepEqual(calls.filter((c) => c !== "signIn" && !c.startsWith("baghdad_areas")), ["completeStudentProfile"], "يكمل من الخطوة اللي وقف بيها");
  const link = await one("app_links", { fu: "fuNEW" });
  const uid = Number(link!.uid);
  assert.ok(uid >= 10_000_000_000_000);
  assert.equal((await one("students", { user_id: uid }))!.name, "علي حسن محمد كاظم");
  assert.ok(verifyPassword("pass1234", String((await one("student_pass", { user_id: uid }))!.hash)));
});
test("نسيت الرمز: طلبه يوصل للإدارة، والجواب نفسه حتى لو الرقم مو مسجل", async () => {
  await setAppReg(false);
  const r: any = await appRegAction({ action: "forgot", phone });
  assert.match(r.notice, /وصل طلبك/);
  const uid = Number((await one("app_links", { fu: "fuNEW" }))!.uid);
  assert.ok(await one("pass_requests", { user_id: uid }));
  const other: any = await appRegAction({ action: "forgot", phone: "07999999999" });
  assert.equal(other.notice, r.notice);
  await assert.rejects(appRegAction({ action: "forgot", phone: "123" }), /غير صالح/);
  const { passAction } = await import("../lib/passApi.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const list: any = await passAction({ initData: `tk:${homeToken(1)}`, action: "list" });
  assert.deepEqual(list.requests.map((x: any) => [x.id, x.app]), [[uid, true]]);
});

test("roleOf: يقرا صفة الحساب من مفتاح الدخول", async () => {
  const { roleOf } = await import("../lib/appReg.ts");
  const jwt = (o: object) => `x.${Buffer.from(JSON.stringify(o)).toString("base64url")}.y`;
  assert.equal(roleOf(jwt({ role: "student" })), "student");
  assert.equal(roleOf(jwt({ sub: "1" })), "");
  assert.equal(roleOf("خربان"), "");
});

test("🔑 نسخة رمز الدخول بالرقم: قديمة إذا رمز حسابه انبدل بعدها من مكان ثاني", async () => {
  const { pwStillOurs } = await import("../lib/appReg.ts");
  const at = Date.parse("2026-12-04T11:41:40Z");
  assert.equal(pwStillOurs(String(at), String(at + 5_000)), true);           // إحنا بدلناه وحفظنا بنفس الدقيقة
  assert.equal(pwStillOurs(String(at), undefined), true);
  assert.equal(pwStillOurs(String(at), String(Date.parse("2026-12-08T10:59:28Z"))), false); // انبدل من نظام صديقه
  assert.equal(pwStillOurs(null, String(at)), false);                          // نسخة قديمة بلا وكت
});
