// صفحة الطلاب بعد مقارنة لوحة صديقه (2026-12-02): فلتر الجنس، أزرار الحالة (نشط، غير مكتمل، موقوف، مستقيل)،
// التسلسل (من التطبيق، أو منا 6 أرقام)، تصدير Excel، والمستقيل ما ينجبر يسوي جدول
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-stumerge-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put, insert } = await import("../lib/db.ts");
await initDb();
const { studentAction, studentsCsv } = await import("../lib/studentApi.ts");
const { serialsMap } = await import("../lib/serials.ts");
const { isWithdrawn } = await import("../lib/withdrawn.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const st = (id: number, name: string, gender: string, created: string) => put("students", { user_id: id, name, curr: "عربي", grade: "السادس العلمي", gov: "بغداد", side: "الكرخ", area: "المنصور", phone1: "0770000000" + id, phone2: "0780000000" + id, exam: "إلكتروني", center_id: null, gender, created, updated: created });
await st(11, "علي", "بنين", "2026-01-01 10:00");
await st(12, "زينب", "بنات", "2026-01-02 10:00");
await st(13, "حسن", "بنين", "2026-01-03 10:00");
await st(14, "مريم", "بنات", "2026-01-04 10:00");
await insert("guardians", { student_id: 11, guardian_id: 900, created: "2026-01-05 10:00" });
await insert("guardians", { student_id: 13, guardian_id: 901, created: "2026-01-05 10:00" });
await insert("student_stops", { user_id: 13, chapter: "الفصل الأول", block: 1, score: 1, max: 10, need: 5, absent: 0, reason: "x", lectures: 0, created: "2026-01-06 10:00", lifted: null });
await put("app_links", { fu: "fu12", uid: 12, env: "prod", chapters: "[]", created: "2026-01-02", updated: "2026-01-02", app_id: null });
const list = async (filters: Record<string, string>, q = "") => (await studentAction({ initData: sign(1), action: "list", q, filters })).results.map((r: any) => r.id).sort();

test("فلتر الجنس وأزرار الحالة", async () => {
  assert.deepEqual(await list({ sex: "بنات" }), [12, 14]);
  assert.deepEqual(await list({ st: "active" }), [11]);
  assert.deepEqual(await list({ st: "incomplete" }), [12, 14]);
  assert.deepEqual(await list({ st: "stopped" }), [13]);
  const r = await studentAction({ initData: sign(1), action: "withdrawn", id: 14, on: true });
  assert.match(r.notice, /مستقيل/);
  assert.equal(await isWithdrawn(14), true);
  assert.deepEqual(await list({ st: "withdrawn" }), [14]);
  assert.deepEqual(await list({ st: "incomplete" }), [12]);
  const { needsSchedule } = await import("../lib/schedApi.ts");
  assert.equal(await needsSchedule(14), false);
});

test("التسلسل منا لكل الطلاب (التطبيق والبوت) بترتيب التسجيل، والبحث بيه، ورقم التطبيق القديم ينشال", async () => {
  const { kvSet } = await import("../lib/db.ts");
  await kvSet("stu_serials", JSON.stringify({ "12": 23044 }));
  await kvSet("stu_serial_ours", "");
  await kvSet("stu_serial_next", "100000");
  await list({});
  const m = await serialsMap();
  assert.deepEqual([m["11"], m["12"], m["13"], m["14"]], [100000, 100001, 100002, 100003]);
  assert.deepEqual(await list({}, "100001"), [12]);
  await list({});
  assert.equal((await serialsMap())["11"], 100000); // ما يتغير
});

test("تصدير Excel: كل طالب بسطر ويا تسلسله وحالته", async () => {
  const r = await studentsCsv(1, "", { sex: "بنين" });
  const lines = r.body.replace(/^﻿/, "").split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^التسلسل,الاسم,الجنس/);
  assert.ok(lines.some((l) => l.startsWith("100000,علي,بنين") && l.endsWith(",مربوط,نشط,2026-01-01")));
  assert.ok(lines.some((l) => l.includes("حسن") && l.includes(",موقوف,")));
  await assert.rejects(studentsCsv(5, "", {}), (e: any) => e.status === 403);
});

test("🔗 افتح حسابه بتلفوني: صاحب البوت بس، والقفل ما يتسجل على تلفونه", async () => {
  await assert.rejects(studentAction({ initData: sign(5), action: "viewLink", id: 11 }));
  const r = await studentAction({ initData: sign(1), action: "viewLink", id: 11 });
  assert.equal(r.viewLink.id, 11);
  const ov = new URL(r.viewLink.link, "https://x.test").searchParams.get("ov")!;
  const { checkDevice, checkPhone } = await import("../lib/deviceLock.ts");
  const { find } = await import("../lib/db.ts");
  await checkDevice(11, `own-${ov}`);
  await checkPhone(11, `own.${ov}`);
  assert.equal((await find("student_devices", { user_id: 11 })).length, 0);
  // مفتاح طالب ثاني ما يشتغل
  await assert.rejects(checkPhone(12, `own.${ov}`));
  await checkDevice(12, "abcdefabcdefabcdef12");
  await assert.rejects(checkDevice(12, `own-${ov}`));
});

test("🔁 الإعادة: النسخة والمصحح، والمصحح الثابت للإعادات", async () => {
  const { find, kvGet } = await import("../lib/db.ts");
  const ex = Number(await insert("bank_exams", { slug: "c1", ord: 1, title: "امتحان تجربة", chapter: "الفصل الأول" }));
  const v1 = Number(await insert("bank_versions", { exam_id: ex, model: "A", kind: "mandatory", ok: 1 }));
  const v2 = Number(await insert("bank_versions", { exam_id: ex, model: "B", kind: "mandatory", ok: 1 }));
  const it = Number(await insert("sched_items", { user_id: 11, exam_id: ex, at: "2026-01-10 10:00", status: "missed" }));
  const r = await studentAction({ initData: sign(1), action: "sched", id: 11 });
  assert.deepEqual(r.sched.retake.versions[String(ex)].map((v: any) => v.model), ["A", "B"]);
  assert.ok(r.sched.retake.graders.some((g: any) => g.id === 1));
  await assert.rejects(studentAction({ initData: sign(1), action: "examRetake", id: 11, item: it, at: "2030-01-01T10:00", version: 999 }), /مو من هذا الامتحان/);
  await studentAction({ initData: sign(1), action: "examRetake", id: 11, item: it, at: "2030-01-01T10:00", version: v2, grader: 1, keep: true });
  const row = (await find("sched_items", { retake_of: it }))[0];
  assert.equal(row.grader_id, 1);
  assert.equal(await kvGet(`item_ver_${row.id}`), String(v2));
  const { versionOf } = await import("../lib/examRoom.ts");
  assert.equal(await versionOf(row, { id: ex, group_versions: null }), v2);
  // المصحح الثابت: الإعادة الجاية بدون اختيار تاخذه
  await studentAction({ initData: sign(1), action: "examRetake", id: 11, item: it, at: "2030-01-02T10:00" });
  const rows = await find("sched_items", { retake_of: it });
  assert.equal(rows.length, 2);
  assert.ok(rows.every((x) => x.grader_id === 1));
  assert.equal(v1 > 0, true);
});

test("🔢 التسلسل ما يتكرر: لو انطلب سوه بنفس اللحظة", async () => {
  for (let i = 0; i < 20; i++) await put("students", { user_id: 500 + i, name: "ط" + i, curr: "عربي", grade: "السادس العلمي", gov: "بغداد", side: "", area: "x", phone1: "07711111" + String(100 + i), phone2: "", exam: "إلكتروني", center_id: null, gender: "بنين", created: `2026-02-01 10:${String(i).padStart(2, "0")}`, updated: "" });
  const { ensureSerials } = await import("../lib/serials.ts");
  await Promise.all([ensureSerials(), ensureSerials(), ensureSerials()]);
  const vals = Object.values(await serialsMap());
  assert.equal(new Set(vals).size, vals.length);
});

test("📱 جهاز التطبيق من ملف الطالب: الحالة، إعادة التعيين، أكثر من جهاز، حماية الشاشة", async () => {
  const { setAppDeviceToken } = await import("../lib/appDevice.ts");
  setAppDeviceToken(async () => "tok");
  await put("app_links", { fu: "fuX", uid: 11, env: "prod", chapters: "[]", created: "1", updated: "1", app_id: null });
  const seen: { m: string; u: string; b?: any }[] = [];
  const old = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: any) => {
    const u = String(url), m = String(init?.method ?? "GET");
    seen.push({ m, u, b: init?.body ? JSON.parse(init.body) : undefined });
    if (!u.includes("firestore.googleapis.com")) return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
    if (m === "GET" && u.includes("/device_locks/")) return Response.json({ fields: { platform: { stringValue: "android" }, lockedAt: { timestampValue: "2026-12-01T10:00:00Z" } } });
    if (m === "GET") return new Response("{}", { status: 404 });
    return Response.json({});
  }) as typeof fetch;
  try {
    const r = await studentAction({ initData: sign(1), action: "appDevice", id: 11 });
    assert.deepEqual(r.appDev, { id: 11, locked: true, platform: "android", lockedAt: "2026-12-01 10:00", multi: false, protect: true, resets: 0, lastReset: "" });
    // يطلع وحده من ينفتح الملف
    assert.equal((await studentAction({ initData: sign(1), action: "file", id: 11 })).appDev.locked, true);
    assert.ok(seen.some((x) => x.u.includes("/databases/(default)/documents/device_locks/fuX")));
    await studentAction({ initData: sign(1), action: "appDeviceReset", id: 11 });
    assert.ok(seen.some((x) => x.m === "DELETE" && x.u.endsWith("/device_locks/fuX")));
    assert.equal((await studentAction({ initData: sign(1), action: "appDevice", id: 11 })).appDev.resets, 1);
    await studentAction({ initData: sign(1), action: "appDeviceSet", id: 11, field: "protect", on: false });
    const p = seen.find((x) => x.m === "PATCH")!;
    assert.match(p.u, /student_settings\/fuX\?updateMask\.fieldPaths=disableScreenRecording/);
    assert.equal(p.b.fields.disableScreenRecording.booleanValue, false);
    // طالب بلا حساب تطبيق: ما يطلعله مربع الجهاز
    assert.equal((await studentAction({ initData: sign(1), action: "appDevice", id: 13 })).appDev, null);
  } finally { globalThis.fetch = old; }
});

test("✍️ المصححين: إضافة مصحح، تقرير بفترة، والاسم يبقى على أوراقه بعد ما ينمسح", async () => {
  const { staffAction } = await import("../lib/staffApi.ts");
  const { find, one } = await import("../lib/db.ts");
  const { staffName } = await import("../lib/data.ts");
  await staffAction({ initData: sign(1), action: "add", id: "77777", name: "علي أحمد حسين", grader: true });
  assert.equal((await one("staff", { user_id: 77777 }))!.perms, "grade,objections");
  const ex = (await find("bank_exams"))[0];
  const a = Number(await insert("sched_items", { user_id: 11, exam_id: ex.id, at: "2026-03-01 10:00", status: "done", grader_id: 77777, graded_at: "2026-03-02 09:00", total: 80 }));
  await insert("sched_items", { user_id: 12, exam_id: ex.id, at: "2026-03-01 10:00", status: "done", grader_id: 77777, graded_at: "2026-03-03 09:00", total: 70 });
  await insert("sched_items", { user_id: -3, exam_id: ex.id, at: "2026-03-01 10:00", status: "done", grader_id: 77777, graded_at: "2026-03-03 09:00", total: 70 });
  await insert("objections", { item_id: a, user_id: 11, q: 1, status: "accepted", created: "2026-03-04 10:00" });
  const r = (await staffAction({ initData: sign(1), action: "report", from: "2026-03-01", to: "2026-03-10" })).report;
  const row = r.rows.find((x: any) => x.id === 77777);
  assert.deepEqual([row.name, row.papers, row.objections, row.accepted, row.acceptedPct, row.perDay], ["علي أحمد حسين", 2, 1, 1, 50, 0.2]);
  await staffAction({ initData: sign(1), action: "del", id: 77777 });
  assert.equal(await one("staff", { user_id: 77777 }), null);
  assert.equal(await staffName(77777), "علي أحمد حسين");
});
