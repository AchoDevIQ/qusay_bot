// جدول الامتحانات: الحساب، بناء الطالب لجدوله، وإعدادات الإدارة
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_SETTINGS, addDays, advanceDays, availableDays, buildPlan, daysLost, flattenDays, remapByOrder, groupSlots, spreadVersions, itemState, ampm, labelChapters, pickMandatory, answersClose, pickedAt, prettyAt, leftParts, leftText, slotDays, pickOptional, weekdayOf } from "../lib/scheduleRules.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-sched-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.NO_WORD_CHECK;
const calls: { method: string; p: any }[] = [];
globalThis.fetch = (async (url: string, init: any) => {
  calls.push({ method: String(url).split("/").pop()!, p: JSON.parse(init.body) });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;

const { myExamAction, schedAdminAction } = await import("../lib/schedApi.ts");
const { homeAction } = await import("../lib/homeApi.ts");
const { examAction } = await import("../lib/examApi.ts");
const { studentAction } = await import("../lib/studentApi.ts");
const { homeToken } = await import("../lib/webAuth.ts");
const { closeFinished, myPaper, notifyStarted, roomFile, uploadAnswer } = await import("../lib/examRoom.ts");
const { files } = await import("../lib/files.ts");
const { schedSettings } = await import("../lib/schedApi.ts");
const { run: sqlRun } = await import("../lib/sqliteDriver.ts");
const { stamp } = await import("../lib/util.ts");
const { initDb, find, insert, kvSet, one, put, update } = await import("../lib/db.ts");
const { todayStr } = await import("../lib/util.ts");
await initDb();

const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const act = (uid: number, action: string, extra: object = {}) => myExamAction({ token: homeToken(uid), pf: "ios", device: "dev-" + String(uid).padStart(14, "0"), action, ...extra }) as Promise<any>;
const exams = (n: number, minutes = 60) => Array.from({ length: n }, (_, i) => ({ id: i + 1, minutes }));
const S = DEFAULT_SETTINGS;
const base = { start: "2027-02-01", end: "2027-02-28", weekdays: [0, 2], hour: 16, perDay: 2, settings: S };   // 2027-02-01 اثنين

test("الأيام المتاحة تشيل العطلة والأيام المستثناة", () => {
  assert.equal(weekdayOf("2027-02-01"), 0);
  const s = { ...S, holidayStart: "2027-02-08", holidayDays: 7, excluded: ["2027-02-03"] };
  assert.deepEqual(availableDays("2027-02-01", "2027-02-17", [0, 2], s), ["2027-02-01", "2027-02-15", "2027-02-17"]);
});

test("التوزيع بالتساوي، والثاني بنفس اليوم يبدي بعد نهاية الأول والفاصل", () => {
  const p = buildPlan(exams(4), base);
  assert.ok(p.ok);
  if (p.ok) {
    assert.equal(p.days, 8);
    assert.equal(p.maxPerDay, 1);
    assert.deepEqual(p.items.map((i) => i.at), ["2027-02-01 16:00", "2027-02-08 16:00", "2027-02-15 16:00", "2027-02-22 16:00"]);
  }
  const two = buildPlan(exams(3, 75), { ...base, end: "2027-02-03" });
  assert.ok(two.ok);
  if (two.ok) assert.deepEqual(two.items.map((i) => i.at), ["2027-02-01 16:00", "2027-02-01 17:45", "2027-02-03 16:00"]);
});

test("إذا الوقت ما يكفي يگله شگد يحتاج أيام، والساعة الممنوعة مرفوضة", () => {
  const p = buildPlan(exams(20), base);
  assert.equal(p.ok, false);
  if (!p.ok) { assert.equal(p.minWeekdays, 3); assert.match(p.error, /3 أيام/); }
  const none = buildPlan(exams(500), base);
  if (!none.ok) assert.match(none.error, /مدد/);
  assert.equal(buildPlan(exams(1), { ...base, settings: { ...S, blockedHours: [16] } }).ok, false);
  const skip = buildPlan(exams(2), { ...base, end: "2027-02-01", settings: { ...S, blockedHours: [17] } });
  if (skip.ok) assert.equal(skip.items[1].at, "2027-02-01 18:00");
  else assert.fail();
});

test("حالة الامتحان حسب الوقت", () => {
  assert.equal(itemState("waiting", "2027-02-01 16:00", 15, "2027-02-01 15:59"), "locked");
  assert.equal(itemState("waiting", "2027-02-01 16:00", 15, "2027-02-01 16:14"), "open");
  assert.equal(itemState("waiting", "2027-02-01 16:00", 15, "2027-02-01 16:15"), "missed");
  assert.equal(itemState("done", "2027-02-01 16:00", 15, "2027-03-01 16:00"), "done");
});

const student = (uid: number, exam = "إلكتروني") => put("students", { user_id: uid, username: "", gender: "بنين", name: "طالب رقم ثلاثة اربعة", curr: "عربي", grade: "السادس العلمي", gov: "البصرة", side: "", area: "ع", phone1: "07701234567", phone2: "07801234567", exam, created: "2026-01-01 10:00" });
const bank = async (chapter: string, n: number, slug: string) => {
  for (let i = 1; i <= n; i++) {
    const e = await insert("bank_exams", { slug, chapter, ord: i, title: `${chapter} ${i}`, info: "", minutes: 60 });
    await insert("bank_versions", { exam_id: e, model: "A", kind: "mandatory", ok: 1 });
    await insert("bank_versions", { exam_id: e, model: "B", kind: "optional", ok: 1 });
  }
};
const start = () => addDays(todayStr(), 1);
const form = (o: object = {}) => ({ start: start(), end: addDays(todayStr(), 60), weekdays: [0, 1, 2, 3, 4, 5, 6], hour: 16, ...o });

test("الطالب يشوف جدوله ويثبته، وبعدها يتقفل", async () => {
  await bank("الفصل الأول", 3, "ch1");
  await bank("الفصل الثاني", 2, "ch2");
  await bank("الفصل الثالث", 4, "ch3");
  await student(70);
  assert.equal((await act(70, "info")).remaining, 0);
  await put("exam_access", { user_id: 70, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const info = await act(70, "info");
  assert.equal(info.remaining, 3);
  assert.equal(info.needsBuild, true);
  await assert.rejects(act(70, "preview", form({ start: todayStr() })), /من باجر/);
  await assert.rejects(act(70, "preview", form({ start: "bad" })), /تاريخ/);
  const pre = await act(70, "preview", form());
  assert.equal(pre.preview.items.length, 3);
  assert.equal((await find("sched_items", { user_id: 70 })).length, 0);   // المعاينة ما تحفظ
  const done = await act(70, "confirm", form());
  assert.equal(done.needsBuild, false);
  assert.equal(done.items.length, 3);
  assert.ok(done.items.every((i: any) => i.state === "locked"));
  await assert.rejects(act(70, "confirm", form()), /مثبت/);
});

test("شراء فصل جديد يرجع يطلب ترتيب الجدول، والفايت ما يرجع", async () => {
  await put("exam_access", { user_id: 70, chapter: "الفصل الثاني", order_id: 2, created: "2" });
  const items = await find("sched_items", { user_id: 70 }, { order: ["at"] });
  await put("sched_items", { ...items[0], at: "2020-01-01 10:00" });
  const info = await act(70, "info");
  assert.equal(info.needsBuild, true);
  assert.equal(info.remaining, 4);                 // 5 ناقص الفايت
  assert.equal(info.items.find((i: any) => i.at === "2020-01-01 10:00").state, "missed");
  const r = await act(70, "confirm", form());
  assert.equal(r.items.length, 5);
  assert.equal((await find("sched_items", { user_id: 70, status: "missed" })).length, 1);
});

test("غير المسجل مرفوض", async () => {
  await assert.rejects(act(72, "info"), /سجل/);
  await assert.rejects(myExamAction({ token: "x", action: "info" }), (e: any) => e.status === 401);
});

test("مربع امتحاناتي يفتح الصفحة", async () => {
  const r: any = await homeAction({ token: homeToken(70), pf: "ios", device: "dev-" + String(70).padStart(14, "0"), action: "exams" }).catch((e) => { throw e; });
  assert.match(r.url, /\/store\/myexams\?.*t=/);
});

test("الإدارة: الصلاحية، الحفظ، وتغيير العطلة يعيد الجداول ويخبر الطالب", async () => {
  await assert.rejects(schedAdminAction({ action: "list", initData: sign(5) }), (e: any) => e.status === 403);
  const before = await schedAdminAction({ action: "list", initData: sign(1) });
  assert.equal(before.window, 15);
  await assert.rejects(schedAdminAction({ action: "save", initData: sign(1), window: 0, perDay: 2, gap: 0, holidayDays: 0 }), /وقت الدخول/);
  calls.length = 0;
  const hol = addDays(todayStr(), 1);
  const r = await schedAdminAction({ action: "save", initData: sign(1), window: 20, extra: 15, perDay: 3, gap: 10, holidayStart: hol, holidayDays: 5, excluded: "", blockedHours: [3] });
  assert.equal(r.window, 20);
  assert.match(r.notice, /انعاد جدول 1/);
  assert.ok(calls.some((c) => c.p.chat_id === 70 && /تغير جدول/.test(c.p.text)));
  const waiting = await find("sched_items", { user_id: 70, status: "waiting" });
  assert.ok(waiting.every((i) => i.at.slice(0, 10) >= addDays(hol, 5)));
  const saved = await schedAdminAction({ action: "save", initData: sign(1), window: 25, extra: 15, perDay: 3, gap: 10, holidayStart: hol, holidayDays: 5, excluded: "", blockedHours: [] });
  assert.equal(saved.notice, "✅ انحفظت الإعدادات");   // نفس العطلة: ما تنعاد الجداول
});

test("الإدارة من صفحة الطالب: حده باليوم، إعادة الجدول، والحذف يشيله", async () => {
  await studentAction({ action: "perDay", id: 70, value: 5, initData: sign(1) });
  const v: any = await studentAction({ action: "sched", id: 70, initData: sign(1) });
  assert.equal(v.sched.perDay, 5);
  assert.ok(v.sched.items.length);
  calls.length = 0;
  await studentAction({ action: "schedReset", id: 70, initData: sign(1) });
  assert.equal((await act(70, "info")).needsBuild, true);
  assert.ok(calls.some((c) => c.p.chat_id === 70));
  await kvSet("sched_perday_70", "0");
  await studentAction({ action: "del", id: 70, initData: sign(1) });
  assert.equal((await find("sched_items", { user_id: 70 })).length, 0);
});

test("النسخة: الإجباري حسب المجموعة، والاختياري عشوائي إلا إذا وحدة", () => {
  const vs = [{ id: 1, kind: "mandatory", ok: 1 }, { id: 2, kind: "mandatory", ok: 1 }, { id: 3, kind: "mandatory", ok: 0 }, { id: 4, kind: "optional", ok: 1 }, { id: 5, kind: "optional", ok: 1 }];
  assert.equal(pickMandatory(vs, 2), 2);
  assert.equal(pickMandatory(vs, null), 1);    // ما محددة: أول نسخة جاهزة
  assert.equal(pickMandatory(vs, 3), 1);       // المحددة موقوفة
  assert.equal(pickOptional(vs, () => 0), 4);
  assert.equal(pickOptional(vs, () => 0.99), 5);
  assert.equal(pickOptional(vs.slice(0, 4), () => 0.99), 4);
  assert.equal(pickOptional(vs.slice(0, 3)), null);
  assert.deepEqual(labelChapters("الفصل الرابع والخامس"), ["الفصل الرابع", "الفصل الخامس"]);
  assert.deepEqual(labelChapters("الفصل الأول"), ["الفصل الأول"]);
});

test("جدول الكتاب ينضاف مرة وحدة، والفصل يتعدل وينحذف، والاختياري ما يدخل الجدول", async () => {
  const admin = sign(1);
  const r: any = await examAction({ action: "loadBook", initData: admin });
  const count = (d: any, ch: string) => d.chapters.find((c: any) => c.chapter === ch).exams.length;
  assert.equal(count(r, "الفصل الرابع"), 14);
  assert.equal(count(r, "الفصل الخامس"), 3);
  assert.equal(r.bookMissing, false);
  assert.equal(r.chapters.find((c: any) => c.chapter === "الفصل الخامس").exams[0].title, "هل والإثبات");
  await assert.rejects(examAction({ action: "addChapter", chapter: "الفصل الخامس", title: "س", initData: admin }), /موجود/);
  const six: any = await examAction({ action: "addChapter", chapter: "الفصل السادس", title: "اول امتحان", initData: admin });
  const c6 = six.chapters.find((c: any) => c.chapter === "الفصل السادس");
  await examAction({ action: "renameExam", id: c6.exams[0].id, title: "معدل", initData: admin });

  await student(80);
  await put("exam_access", { user_id: 80, chapter: "الفصل الرابع والخامس", order_id: 9, created: "1" });
  assert.equal((await act(80, "info")).remaining, 17);    // يفتح الفصلين سوية
  const onlyOpt = r.chapters.find((c: any) => c.chapter === "الفصل الخامس").exams[0].id;
  await insert("bank_versions", { exam_id: onlyOpt, model: "A", kind: "optional", ok: 1 });
  assert.equal((await act(80, "info")).remaining, 16);

  await student(81);
  await put("exam_access", { user_id: 81, chapter: "الفصل السادس", order_id: 9, created: "1" });
  await act(81, "confirm", form());
  assert.equal((await find("sched_items", { user_id: 81 })).length, 1);
  await examAction({ action: "delChapter", slug: c6.slug, initData: admin });
  assert.equal((await find("sched_items", { user_id: 81 })).length, 0);
});

const SLOTS = [{ d: 6, t: "16:00" }, { d: 6, t: "20:30" }, { d: 2, t: "16:00" }, { d: 2, t: "22:00" }];   // الأحد والأربعاء
// بعد باجر بأسبوع: يوم أحد
const nextWeekday = (w: number, after = 7) => { let d = addDays(todayStr(), after); while (weekdayOf(d) !== w) d = addDays(d, 1); return d; };

test("الوقت لكل يوم مستقل، ومواعيد المكان توصل وتتحدث، وما يصير يبدل", async () => {
  const admin = sign(1);
  await assert.rejects(schedAdminAction({ action: "saveSlots", center: 999, slots: SLOTS, initData: admin }), /المركز/);
  await assert.rejects(schedAdminAction({ action: "saveSlots", center: 0, slots: [{ d: 9, t: "x" }], initData: admin }), /وقت/);
  const saved: any = await schedAdminAction({ action: "saveSlots", center: 0, slots: SLOTS, initData: admin });
  const ch1 = saved.rows.filter((r: any) => r.chapter === "الفصل الأول");
  assert.equal(ch1.length, 3);
  const sun = nextWeekday(6), wed = nextWeekday(2);
  const v = ch1[0].models[0].id;
  await assert.rejects(schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: ch1[0].exam, date: "bad" }], initData: admin }), /تاريخ/);
  await schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: ch1[0].exam, date: sun, versions: { "20:30": v } }, { exam: ch1[1].exam, date: wed, versions: {} }, { exam: ch1[2].exam, date: "2020-01-01", versions: {} }], initData: admin });
  const kept: any = await schedAdminAction({ action: "list", center: 0, initData: admin });
  assert.equal(kept.rows.find((r: any) => r.exam === ch1[0].exam).versions["20:30"], v);

  await student(82);
  await put("exam_access", { user_id: 82, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const info = await act(82, "info");
  assert.equal(info.needsChoice, true);
  assert.deepEqual(info.days.map((d: any) => d.name), ["الأحد", "الأربعاء"]);
  assert.equal(info.days[0].times[1].label, "8:30 مساءً");
  await assert.rejects(act(82, "placePreview", { picks: { "6": "20:30" } }), /لكل يوم/);
  await assert.rejects(act(82, "placePreview", { picks: { "6": "20:30", "2": "20:30" } }), /لكل يوم/);   // هذا الوقت مو بالأربعاء
  // الأحد 8:30 والأربعاء 10: كل يوم بكيفه
  const picks = { "6": "20:30", "2": "22:00" };
  const pre = await act(82, "placePreview", { picks });
  assert.ok(pre.placePreview.items.some((i: any) => i.at === `${sun} 20:30`) && pre.placePreview.items.some((i: any) => i.at === `${wed} 22:00`));
  assert.equal((await find("schedules", { user_id: 82 })).length, 0);
  const j = await act(82, "joinPlace", { picks });
  assert.equal(j.mode, "general");
  assert.equal(j.needsBuild, false);
  assert.equal(j.late.length, 1);                                  // اللي فات موعده: يختار هو
  assert.equal(j.items.length, 2);
  const k = await act(82, "lateKeep");
  assert.equal(k.late.length, 0);
  assert.equal((await find("sched_items", { user_id: 82, status: "missed" })).length, 1);
  await assert.rejects(act(82, "joinPlace", { picks }), /مثبت/);
  await assert.rejects(act(82, "preview", form()), /مثبت/);
  // اشترى قبل امتحانه بأقل من 24 ساعة: ما ينحط بجدوله ولا ينحسب غياب، يروح ويا التعويض حتى لو الفصل مو تعويضي
  const { addMinutes } = await import("../lib/scheduleRules.ts");
  await student(183);
  await put("exam_access", { user_id: 183, chapter: "الفصل الأول", order_id: 1, created: addMinutes(`${sun} 20:30`, -600) });
  const j83 = await act(183, "joinPlace", { picks });
  assert.equal(j83.late.length, 2);
  assert.equal(j83.catchup, true);
  assert.equal(j83.items.length, 0);   // لحد ما يسوي تعويضه ولا امتحان من الفصل بجدوله
  // وبعده ما اختار تعويضه: كلشي غير امتحاناتي مقفول
  const { needsSchedule } = await import("../lib/schedApi.ts");
  assert.equal(await needsSchedule(183), true);
  assert.equal(await needsSchedule(82), false);
  // فصل صار تعويضي: بدل «تنحسب فايتة» ياخذ جدول تعويضي مكثف إلكتروني، وبعدها يبقى ويا مجموعته
  const { setMakeup } = await import("../lib/makeup.ts");
  await setMakeup("الفصل الأول", true);
  await student(184);
  await put("exam_access", { user_id: 184, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const j84 = await act(184, "joinPlace", { picks });
  assert.equal(j84.late.length, 1);
  assert.equal(j84.catchup, true);
  // لحد ما يسوي جدول تعويضه: ولا امتحان من الفصل التعويضي بجدوله، فما ينحسب غايب
  assert.equal(j84.items.filter((i: any) => i.at && !String(i.state).startsWith("notbought")).length, 0);
  // 📅 الشاشة الجديدة: نحسبله العدد اللي يلحگ بيه، ويختار العدد والأيام ووقت كل يوم
  const mk = j84.makeup;
  assert.ok(mk && mk.count === 3 && mk.need.online >= 1 && mk.need.online <= 4, "فاته امتحان: نحسبله العدد اللي يلحگ بيه");
  assert.equal(mk.exams[0].group, "2020-01-01");   // بترتيب مواعيد جماعته: اللي فاته أول
  assert.equal(mk.center, null);   // إلكتروني: ماكو حضوري
  const n84 = mk.need.online;
  // أيام يلحگ بيها جماعته: أول يومين بالقائمة ممكن يصادفن يوم امتحان الجماعة واللي قبله (حسب تاريخ اليوم)، فندور على زوج يلحگ
  let days84: number[] = mk.online.slice(0, n84).map((x: any) => x.d);
  const tOf = (ds: number[]) => Object.fromEntries(ds.map((d) => [d, mk.online.find((x: any) => x.d === d).times[0].t]));
  for (let a = 0; a < mk.online.length; a++) for (let b = a + 1; b < mk.online.length && n84 === 2; b++) {
    const ds = [mk.online[a].d, mk.online[b].d];
    const p = await act(184, "mkPreview", { join: true, per: n84, days: ds, times: tOf(ds) });
    if (p.mkPlan.join) { days84 = ds; a = b = 99; }
  }
  const times84 = tOf(days84);
  await assert.rejects(act(184, "mkPreview", { join: true, days: days84, times: times84 }), /كم امتحان بالأسبوع/);
  await assert.rejects(act(184, "mkPreview", { join: true, per: n84, days: days84, times: { ...times84, [days84[0]]: "03:17" } }), /وقت يوم/);
  const pv = await act(184, "mkPreview", { join: true, per: n84, days: days84, times: times84 });
  assert.ok(pv.mkPlan.items.length >= 1 && pv.mkPlan.items.length < 3);
  assert.ok(pv.mkPlan.join, "يلحگ جماعته");
  const c84 = await act(184, "mkConfirm", { join: true, per: n84, days: days84, times: times84 });
  assert.equal(c84.late.length, 0);
  assert.equal(c84.makeup, null);
  assert.equal(c84.mkState.canGiveUp, true);
  const cu = await find("sched_items", { user_id: 184, kind: "catchup" });
  assert.equal(cu.length, pv.mkPlan.items.length);
  assert.equal(Number(cu[0].fixed), 1);
  assert.ok(String(cu[0].at) > todayStr(), "من باچر");
  const after84 = await act(184, "info");
  assert.ok(after84.items.some((i: any) => i.catchup), "يطلع بجدوله وما ينمسح");
  // بعد جدول التعويض: الجاي من الفصل يرجع ويا الطلاب
  assert.ok(after84.items.some((i: any) => !i.catchup && i.state !== "notbought"), "الجاي ويا الطلاب");
  // «😕 ما دا ألحگ»: الباقي من الفصل يصير خاص بنفس أيامه وأوقاته
  const g84 = await act(184, "mkGiveUp");
  assert.equal(g84.mkState.canGiveUp, false);
  assert.equal((await find("sched_items", { user_id: 184, kind: "catchup" })).length, 3);
  assert.ok(!g84.items.some((i: any) => !i.catchup && i.state !== "notbought" && i.status === "waiting"), "ولا امتحان ويا الطلاب من الفصل");
  // اشترى الفصل التعويضي وما عنده جدول: ما ينسأل «ويا الطلاب لو خاص»، تطلعله شاشة التعويض
  await student(185);
  await put("exam_access", { user_id: 185, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const i85 = await act(185, "info");
  assert.equal(i85.needsChoice, true);
  assert.ok(i85.makeup && i85.makeup.count === 3);
  const d85 = i85.makeup.online.slice(0, 2).map((x: any) => x.d), t85 = Object.fromEntries(d85.map((d: number) => [d, "17:00"]));
  const c85 = await act(185, "mkConfirm", { join: false, per: 2, days: d85, times: t85 });
  assert.equal(c85.mode, "general");
  assert.equal(c85.makeup, null);
  assert.equal(c85.repick, false, "وقته ويا جماعته يختاره بعدين");
  assert.equal((await find("sched_items", { user_id: 185, kind: "catchup" })).length, 3);
  await setMakeup("الفصل الأول", false);

  calls.length = 0;
  const wed2 = addDays(wed, 7);
  await schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: ch1[0].exam, date: sun, versions: {} }, { exam: ch1[1].exam, date: wed2, versions: {} }, { exam: ch1[2].exam, date: "2020-01-01", versions: {} }], initData: admin });
  assert.equal(calls.filter((c) => c.p.chat_id === 82).length, 1);    // خبر واحد
  assert.ok((await act(82, "info")).items.some((i: any) => i.at === `${wed2} 22:00`));

  // الإدارة شالت الوقت اللي اختاره: يختار من جديد بدون ما يضيع جدوله
  await schedAdminAction({ action: "saveSlots", center: 0, slots: SLOTS.filter((x) => x.t !== "22:00").concat({ d: 2, t: "18:00" }), initData: admin });
  const again = await act(82, "info");
  assert.equal(again.repick, true);
  const fixed = await act(82, "joinPlace", { picks: { "6": "20:30", "2": "18:00" } });
  assert.equal(fixed.repick, false);
  assert.ok(fixed.items.some((i: any) => i.at === `${wed2} 18:00`));
  await schedAdminAction({ action: "saveSlots", center: 0, slots: SLOTS, initData: admin });
  await schedAdminAction({ action: "saveDates", center: 0, rows: [], initData: admin });
});

test("الحضوري: أوقات مركزه بس، وفصوله من الطلب، وبالموعد ما يصير فايت، والخاص متاح", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "المنصور" });
  const c1 = await insert("centers", { area_id: area, name: "قمة" });
  await schedAdminAction({ action: "saveSlots", center: c1, slots: [{ d: 4, t: "08:00" }, { d: 4, t: "09:30" }], initData: admin });
  await student(83, "حضوري");
  await put("students", { ...(await find("students", { user_id: 83 }))[0], center_id: c1 });
  assert.equal((await act(83, "info")).remaining, 0);
  await insert("orders", { user_id: 83, name: "ط", gov: "بغداد", side: "", area: "م", phone1: "1", phone2: "2", items: JSON.stringify([{ name: "الفصل الأول - امتحانات حضورية", qty: 1, price: 1 }]), subtotal: 1, fee: 0, total: 1, created: "2026-02-01 10:00", printed: 3 });
  const info = await act(83, "info");
  assert.equal(info.remaining, 3);
  assert.deepEqual(info.days[0].times.map((x: any) => x.t), ["08:00", "09:30"]);
  await assert.rejects(act(83, "joinPlace", { picks: { "4": "16:00" } }), /لكل يوم/);
  await put("guardians", { guardian_id: 9001, student_id: 83, created: "x" });
  const r: any = await homeAction({ token: homeToken(83), pf: "ios", device: "dev-" + String(83).padStart(14, "0"), action: "exams" });
  assert.match(r.url, /myexams/);
  const rows = (await schedAdminAction({ action: "list", center: c1, initData: admin }) as any).rows.filter((x: any) => x.chapter === "الفصل الأول");
  const fri = nextWeekday(4);
  await schedAdminAction({ action: "saveDates", center: c1, rows: [{ exam: rows[0].exam, date: "2020-01-03" }, { exam: rows[1].exam, date: fri }], initData: admin });
  const j = await act(83, "joinPlace", { picks: { "4": "09:30" } });
  assert.equal(j.late.length, 1);
  const k = await act(83, "lateKeep");
  assert.deepEqual(k.items.map((i: any) => i.state), ["past", "center"]);
  // الحضوري الخاص: أيام مركزه وأوقاته بس
  await student(84, "حضوري");
  await put("students", { ...(await find("students", { user_id: 84 }))[0], center_id: c1 });
  await put("exam_access", { user_id: 84, chapter: "الفصل الأول", order_id: 1, created: "1" });
  await assert.rejects(act(84, "preview", form()), /أوقات مركزك/);
  await assert.rejects(act(84, "preview", form({ weekdays: [0], times: { "0": ["08:00"] } })), /أيام مركزك/);
  await assert.rejects(act(84, "preview", form({ weekdays: [4], times: { "4": ["16:00"] } })), /أوقات مركزك/);
  // 📅 يوم البداية هم من أيام مركزه (2026-12-04)، وتواريخها الجاية تطلعله حتى يختار منها
  await assert.rejects(act(84, "preview", form({ start: nextWeekday(1), weekdays: [4], times: { "4": ["08:00", "09:30"] } })), /يوم البداية من أيام مركزك/);
  const sd = (await act(84, "info")).startDays as string[];
  assert.ok(sd.length > 0 && sd.every((d) => weekdayOf(d) === 4));
  const pv = await act(84, "preview", form({ start: nextWeekday(4), weekdays: [4], times: { "4": ["08:00", "09:30"] } }));
  assert.ok(pv.preview.items.every((i: any) => weekdayOf(i.at.slice(0, 10)) === 4 && ["08:00", "09:30"].includes(i.at.slice(11))));
});

test("الفصل غير المشترى مقفول، واللي اشترى متأخر يگدر يتحول خاص، ونسخة الخاص لفصل كامل", async () => {
  const admin = sign(1);
  await schedAdminAction({ action: "saveSlots", center: 0, slots: SLOTS, initData: admin });
  const rows = (await schedAdminAction({ action: "list", center: 0, initData: admin }) as any).rows;
  const first = rows.find((r: any) => r.chapter === "الفصل الأول"), other = rows.find((r: any) => r.chapter === "الفصل الثاني");
  const sun = nextWeekday(6, 20);
  await schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: first.exam, date: sun }, { exam: other.exam, date: addDays(sun, 3) }], initData: admin });
  await student(85);
  await put("exam_access", { user_id: 85, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const picks = { "6": "16:00", "2": "16:00" };
  const pre = await act(85, "placePreview", { picks });
  assert.deepEqual(pre.placePreview.items.map((i: any) => i.locked), [false, true]);
  const j = await act(85, "joinPlace", { picks });
  assert.deepEqual(j.items.map((i: any) => i.state), ["locked", "notbought"]);

  await schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: first.exam, date: sun }, { exam: other.exam, date: "2020-01-05" }], initData: admin });
  await put("exam_access", { user_id: 85, chapter: "الفصل الثاني", order_id: 2, created: "2" });
  assert.ok((await act(85, "info")).late.length >= 1);
  const out = await act(85, "latePrivate");
  assert.equal(out.mode, null);
  assert.equal(out.needsChoice, true);
  await assert.rejects(act(85, "lateKeep"), /ويا الطلاب/);

  const pc: any = await examAction({ action: "privateChapter", slug: "ch1", model: "A", initData: admin });
  const exams = pc.chapters.find((c: any) => c.slug === "ch1").exams;
  assert.ok(exams.every((x: any) => x.privateVersion === x.versions.find((v: any) => v.model === "A").id));
  await examAction({ action: "privateChapter", slug: "ch1", model: "", initData: admin });
});

test("التوزيع: يوم لكل امتحان، يتخطى العطلة، وصباحاً ومساءً، والوقت الإضافي", () => {
  const slots = [{ d: 5, t: "11:00" }, { d: 5, t: "14:00" }, { d: 1, t: "14:00" }];   // السبت بوقتين، والثلاثاء
  assert.deepEqual(slotDays(slots, "2027-02-01", 3, S), ["2027-02-02", "2027-02-06", "2027-02-09"]);
  assert.deepEqual(slotDays(slots, "2027-02-01", 2, { ...S, excluded: ["2027-02-02"], holidayStart: "2027-02-06", holidayDays: 1 }), ["2027-02-09", "2027-02-13"]);
  assert.deepEqual(slotDays([], "2027-02-01", 2, S), []);
  assert.equal(pickedAt("2027-02-06", { "5": "14:00" }), "2027-02-06 14:00");
  assert.equal(pickedAt("2027-02-02", { "5": "14:00" }), null);
  assert.equal(answersClose("2027-02-06 16:00", 60, 15), "2027-02-06 17:15");
  assert.equal(ampm("09:30"), "9:30 صباحاً");
  assert.equal(ampm("12:30"), "12:30 مساءً");
  assert.equal(ampm("14:00"), "2:00 مساءً");
  assert.equal(prettyAt("2027-02-02 14:00"), "الثلاثاء 2/2/2027 · 2:00 مساءً");
});

test("أوقات الأماكن تدخل بضغطة، بالعطلة، والتوزيع يوصل للطالب", async () => {
  const admin = sign(1);
  const centers = await find("centers");
  const athar = centers.find((c) => c.name === "معهد أثر")!.id;
  const girls = centers.find((c) => c.name === "قمة النجاح للبنات")!.id;
  await put("place_slots", { center_id: 0, slots: "[]" });
  await kvSet("sched_settings", "{}");
  await kvSet("sched_settings", "{}");   // العطلة تنكتب بس إذا لسه ما مكتوبة
  const r: any = await schedAdminAction({ action: "loadPlaces", initData: admin });
  assert.match(r.notice, /انضافت أوقات 5 مكان/);   // الإلكتروني صار عنده صف من قبل
  assert.equal(r.canLoad, false);
  assert.equal(r.holidayStart, "2027-01-15");
  assert.equal(r.holidayDays, 18);
  const a: any = await schedAdminAction({ action: "list", center: athar, initData: admin });
  assert.equal(a.slots.filter((x: any) => x.d === 5).length, 4);
  assert.ok(a.slots.some((x: any) => x.d === 1 && x.t === "18:30"));
  assert.equal((await find("centers", { id: girls }))[0].gender, "بنات");

  await student(86, "حضوري");
  await put("students", { ...(await find("students", { user_id: 86 }))[0], center_id: athar });
  await put("exam_access", { user_id: 86, chapter: "الفصل الأول", order_id: 1, created: "1" });
  await act(86, "joinPlace", { picks: { "5": "11:00", "1": "18:30" } });
  await assert.rejects(schedAdminAction({ action: "fillDates", center: athar, start: "bad", initData: admin }), /تاريخ/);
  calls.length = 0;
  const f: any = await schedAdminAction({ action: "fillDates", center: athar, start: addDays(todayStr(), 1), initData: admin });
  assert.match(f.notice, /توزع/);
  assert.equal(calls.filter((c) => c.p.chat_id === 86).length, 1);
  const dated = f.rows.filter((x: any) => x.date);
  assert.ok(dated.length > 3);
  assert.ok(dated.every((x: any) => [5, 1].includes(weekdayOf(x.date))));
  const items = (await act(86, "info")).items;
  assert.ok(items.some((i: any) => i.at.endsWith(" 11:00")) && items.some((i: any) => i.at.endsWith(" 18:30")));
});

test("تصحيح الفصل الثالث: يعدل العنوان ويضيف 7&8 بمكانه، بدون ما يرجع المحذوف", async () => {
  const admin = sign(1);
  const ch3 = await find("bank_exams", { slug: "ch3" });
  assert.ok(ch3.some((e) => e.title.endsWith("7&8") && e.title.startsWith("تطبيقات")));
  const order = (d: any) => d.chapters.find((c: any) => c.slug === "ch3").exams.map((e: any) => e.title);
  const fresh: any = await examAction({ action: "list", initData: admin });
  const titles = order(fresh);
  const i = titles.findIndex((t: string) => t.endsWith("7&8") && t.startsWith("تطبيقات"));
  assert.ok(titles[i - 1].endsWith("5&6"));
  assert.ok(titles[i + 1].startsWith("فقط مسائل") && titles[i + 1].endsWith("العظمى والصغرى)"));

  // جدول انضاف بالنسخة القديمة
  const eight = ch3.find((e) => e.title === titles[i])!;
  await examAction({ action: "delExam", id: eight.id, initData: admin });
  const only = ch3.find((e) => e.title === titles[i])! && ch3.find((e) => e.title.startsWith("فقط مسائل"))!;
  await update("bank_exams", { id: only.id }, { title: "فقط مسائل (التقريب والمعدلات الزمنية والتطبيقات على النهايات)" });
  const gone = ch3.find((e) => e.title === "الثوابت 1&2")!;
  await examAction({ action: "delExam", id: gone.id, initData: admin });
  await kvSet("book_loaded_v2", "");
  assert.equal(((await examAction({ action: "list", initData: admin })) as any).bookMissing, true);
  const r: any = await examAction({ action: "loadBook", initData: admin });
  const after = order(r);
  assert.equal(after.length, ch3.length - 1);     // 7&8 رجع، والمحذوف ما رجع
  assert.ok(!after.includes("الثوابت 1&2"));
  const j = after.findIndex((t: string) => t.endsWith("7&8") && t.startsWith("تطبيقات"));
  assert.ok(after[j - 1].endsWith("5&6") && after[j + 1].endsWith("العظمى والصغرى)"));
  assert.equal(r.bookMissing, false);
});

test("تواريخ الأسابيع 1 إلى 40 تدخل لكل مكان حسب جدول النظام القديم", async () => {
  const admin = sign(1);
  await sqlRun("DELETE FROM place_dates");
  const r: any = await schedAdminAction({ action: "loadOldDates", initData: admin });
  assert.match(r.notice, /انضاف \d+ موعد/);
  assert.equal(r.canLoadDates, false);
  const centers = await find("centers");
  const id = (n: string) => centers.find((c) => String(c.name).includes(n))!.id;
  const dayOf = async (center: number, slug: string, title: string) => {
    const rows = (await schedAdminAction({ action: "list", center, initData: admin }) as any).rows;
    const exams = await find("bank_exams", { slug });
    const e = exams.find((x) => x.title === title)!;
    return rows.find((x: any) => x.exam === e.id).date;
  };
  // كل تاريخ منقول من جدول قصي
  assert.equal(await dayOf(0, "ch2", "قطع مكافئ 1&2"), "2026-08-12");
  assert.equal(await dayOf(0, "ch2", "فاينل"), "2026-09-27");
  assert.equal(await dayOf(0, "ch3", "فاينل"), "2026-12-20");
  assert.equal(await dayOf(0, "ch4", "ممنوع لو مسموح 1&2"), "2027-02-07");
  assert.equal(await dayOf(id("أثر"), "ch4", "ممنوع لو مسموح 1&2"), "2027-02-06");
  assert.equal(await dayOf(id("قصي العميري"), "ch4", "ممنوع لو مسموح 1&2"), "2027-02-05");
  assert.equal(await dayOf(id("قصي العميري"), "ch4", "ساين وكوساين 1&2"), "2027-03-01");
  // المنصور جلسة وحدة وره الباقين، وقبل الساين ما عندهم مواعيد
  const m = id("قمة المنصور للبنين");
  assert.equal(await dayOf(m, "ch3", "اشتقاق الساين والكوساين"), "2026-10-05");
  assert.equal(await dayOf(m, "ch3", "المعدلات الزمنية 1&2"), "2026-10-09");
  assert.equal(await dayOf(m, "ch4", "ممنوع لو مسموح 1&2"), "2027-02-08");
  assert.equal(await dayOf(m, "ch4", "ساين وكوساين 1&2"), "2027-03-05");
  assert.equal(await dayOf(m, "ch3", "الاشتقاق 1&2"), "");
  assert.equal(await dayOf(m, "ch2", "قطع مكافئ 1&2"), "");
  // الباقي بنفس النمط بعد الأسبوع 40، والتعديل اليدوي ما ينمسح
  assert.equal(await dayOf(0, "ch4", "ساين وكوساين 5&6"), "2027-03-10");
  assert.equal(await dayOf(0, "ch5", "فاينل"), "2027-04-04");
  assert.equal(await dayOf(m, "ch5", "هل والإثبات"), "2027-03-29");
  await kvSet("old_dates_loaded_v2", "");
  const e2 = (await find("bank_exams", { slug: "ch5" })).find((x) => x.title === "فاينل")!;
  await put("place_dates", { center_id: 0, exam_id: e2.id, day: "2027-04-11", versions: "{}" });
  await schedAdminAction({ action: "loadOldDates", initData: admin });
  assert.equal(await dayOf(0, "ch5", "فاينل"), "2027-04-11");
});

test("ملفات الفصل تدخل على جدول الكتاب حسب العنوان، حتى لو الأرقام مختلفة", async () => {
  const { loadCatalog } = await import("../lib/examBank.ts");
  const mk = async (ord: number, title: string) => await insert("bank_exams", { slug: "chx", chapter: "الفصل التجريبي", ord, title, info: "", minutes: 75, manual: 1, pos: ord });
  const a = await mk(1, "اول"), b = await mk(2, "اعادة"), c = await mk(3, "ثاني");
  const version = { model: "A", ok: true, issues: [], has_en: true, questions: [{ n: 1, max: 100, q: "q1.png", a: [] }] };
  await loadCatalog({ slug: "chx", chapter: "الفصل التجريبي", exams: [{ ord: 1, title: "اول", info: "", minutes: 75, versions: [version] }, { ord: 2, title: "ثاني", info: "", minutes: 75, versions: [version] }] });
  const rows = await find("bank_exams", { slug: "chx" });
  assert.equal(rows.find((r) => r.id === a)!.ord, 1);
  assert.equal(rows.find((r) => r.id === c)!.ord, 2);
  assert.ok(rows.find((r) => r.id === b)!.ord > 2);     // بقى بدون ملفات، وما انحذف
  assert.equal(rows.length, 3);
  assert.equal((await find("bank_versions", { exam_id: c })).length, 1);
  assert.equal((await find("bank_versions", { exam_id: b })).length, 0);
});

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const upload = async (uid: number, item: number, q: number, body: Buffer = JPG) => {
  const f = new FormData();
  f.set("token", homeToken(uid)); f.set("pf", "ios"); f.set("device", "dev-" + String(uid).padStart(14, "0")); f.set("item", String(item)); f.set("q", String(q));
  f.set("file", new Blob([new Uint8Array(body)]), "a.jpg");
  return await uploadAnswer(f, await schedSettings()) as any;
};
test("الامتحان: مقفول قبل وقته، يدخل بوقته، نسخته حسب وقته، يرفع ويسلم بدون كود، وبعد الوقت يتسد", async () => {
  const admin = sign(1);
  const e = await insert("bank_exams", { slug: "room", chapter: "فصل الغرفة", ord: 1, title: "امتحان الغرفة", info: "", minutes: 60, pos: 1 });
  const va = await insert("bank_versions", { exam_id: e, model: "A", kind: "mandatory", ok: 1 });
  const vb = await insert("bank_versions", { exam_id: e, model: "B", kind: "mandatory", ok: 1 });
  for (const v of [va, vb]) for (const n of [1, 2]) await insert("bank_questions", { version_id: v, n, max_mark: 50, q_file: "x.png" });
  await schedAdminAction({ action: "saveSlots", center: 0, slots: SLOTS, initData: admin });
  const sun = nextWeekday(6);
  await schedAdminAction({ action: "saveDates", center: 0, rows: [{ exam: e, date: sun, versions: { "20:30": vb } }], initData: admin });
  await student(90);
  await put("exam_access", { user_id: 90, chapter: "فصل الغرفة", order_id: 1, created: "1" });
  const joined = await act(90, "joinPlace", { picks: { "6": "20:30", "2": "16:00" } });
  const item = joined.items.find((i: any) => i.title === "امتحان الغرفة").id;
  await assert.rejects(act(90, "openExam", { item }), /ما بدا/);
  await assert.rejects(upload(90, item, 1), /انتهى|ما بدا|وقت/);
  await assert.rejects(studentAction({ action: "examNow", id: 90, item, initData: sign(5) }), (x: any) => x.status === 403);
  await sqlRun("UPDATE sched_items SET at=? WHERE id=?", stamp(), item);
  const opened = await act(90, "openExam", { item });
  assert.equal(opened.room.questions.length, 2);
  assert.equal(opened.room.extra, 15);
  assert.equal(opened.room.gallery, false);   // الاستوديو مطفي من البداية: الكاميرا بس
  // قبل القسم ما تنفتح الكاميرا
  assert.equal(opened.room.sworn, false);
  assert.match(opened.room.oath, /^أني الطالب .+ أقسم بالله أنني لن أغش في هذا الامتحان$/);
  assert.deepEqual(opened.room.pages, []);   // الأسئلة ما تنفتح قبل القسم
  await assert.rejects(upload(90, item, 1), /رتب جملة القسم/);
  await assert.rejects(act(90, "oath", { item }), /رتب جملة القسم كاملة/);            // بدون ما يرتبها
  await assert.rejects(act(90, "oath", { item, text: "أني الطالب أقسم بالله" }), /رتب جملة القسم كاملة/);   // ناقصة
  // الهمزة والتاء المربوطة والمسافات ما تفرق
  const typed = opened.room.oath.replace("أني", "اني").replace("أقسم", "اقسم").replace(/ /g, "  ") + ".";
  assert.equal((await act(90, "oath", { item, text: typed })).room.sworn, true);
  // طلع من صفحة الامتحان وهو يمتحن: تنبيه إله وخبر للأستاذ («ما نعرف السبب»)، وبنفس الدقيقة ما تتكرر الرسائل
  calls.length = 0;
  assert.equal((await act(90, "examLeft", { item, phase: "left" })).n, 1);
  const toStudent = calls.find((c) => c.p.chat_id === 90)?.p.text ?? "";
  const toOwner = calls.find((c) => c.p.chat_id === 1)?.p.text ?? "";
  assert.match(toStudent, /طلعت برا صفحة الامتحان/);
  // الطالب: وصل تنبيه لأستاذه، بلا كلمة «غش» (طلبه 2026-11-28). الأستاذ: الخبر بس، «ما نعرف السبب»
  assert.match(toStudent, /وصل تنبيه لأستاذك/);
  assert.doesNotMatch(toStudent, /غش/);
  // الأستاذ: ما توصله بالتليگرام بعد، تطلع بصفحة «🚪 طلعوا من الامتحان» بالتطبيق (طلبه 2026-11-28)
  assert.equal(toOwner, "");
  const lv = await one("exam_leaves", { item_id: item });
  assert.equal(lv?.n, 1);
  assert.equal(lv?.done_at, null);
  calls.length = 0;
  assert.equal((await act(90, "examLeft", { item, phase: "left" })).n, 2);
  assert.equal(calls.length, 0);
  assert.equal((await act(90, "examLeft", { item, phase: "back", secs: 42 })).ok, true);
  await assert.rejects(act(91, "examLeft", { item, phase: "left" }), /غير موجود|سجل معلوماتك/);   // طالب ثاني
  await assert.rejects(upload(91, item, 1), /غير موجود/);      // طالب ثاني
  await assert.rejects(upload(90, item, 9), /السؤال/);
  await assert.rejects(upload(90, item, 1, Buffer.from("not image")), /صورة/);
  await assert.rejects(act(90, "submitExam", { item }), /ولا جواب/);
  const r = await upload(90, item, 1);

  const ans = r.questions[0].answers[0];
  assert.match(ans.file, /student_answers\/90\//);
  assert.ok((await roomFile(homeToken(90), item, ans.file, "ios", "dev-" + String(90).padStart(14, "0"))).body.length);
  await assert.rejects(roomFile(homeToken(90), item, ans.file, "ios", "dev-another-device-00"), (x: any) => x.status === 423);
  await assert.rejects(roomFile(homeToken(91), item, ans.file, "ios", "dev-" + String(91).padStart(14, "0")), (x: any) => x.status === 403);
  await assert.rejects(roomFile(homeToken(90), item, "ch1/secret.png", "ios", "dev-" + String(90).padStart(14, "0")), (x: any) => x.status === 403);
  const del = await act(90, "delAnswer", { item, answer: ans.id });
  assert.equal(del.room.questions[0].answers.length, 0);
  await upload(90, item, 2);
  const done = await act(90, "submitExam", { item });
  assert.equal(done.items.find((i: any) => i.id === item).state, "done");
  await assert.rejects(upload(90, item, 1), /سلمت/);

  // ملف الحلول الكامل: ما ينفتح قبل التصحيح، وبعده لصاحب الورقة بس
  const sol = "answers/test/A.pdf", dev = (u: number) => "dev-" + String(u).padStart(14, "0");
  await files().write(sol, Buffer.from("%PDF-1.4 fake"), "application/pdf");
  await update("bank_versions", { id: (await find("sched_items", { id: item }))[0].version_id }, { answer_pdf: sol });
  assert.equal((await myPaper(90, item)).solutions, null);
  await assert.rejects(roomFile(homeToken(90), item, sol, "ios", dev(90)), (x: any) => x.status === 403);
  await update("sched_items", { id: item }, { graded_at: stamp(), total: 80 });
  assert.equal((await myPaper(90, item)).solutions, sol);
  assert.equal((await roomFile(homeToken(90), item, sol, "ios", dev(90))).type, "application/pdf");
  await assert.rejects(roomFile(homeToken(91), item, sol, "ios", dev(91)), (x: any) => x.status === 403);
  await update("sched_items", { id: item }, { graded_at: null, total: null });

  // طالب ثاني: دخل وما دز لحد ما خلص الوقت، وبعدها استثناء
  await student(92);
  await put("exam_access", { user_id: 92, chapter: "فصل الغرفة", order_id: 1, created: "1" });
  const j2 = await act(92, "joinPlace", { picks: { "6": "20:30", "2": "16:00" } });
  const it2 = j2.items.find((i: any) => i.title === "امتحان الغرفة").id;
  await sqlRun("UPDATE sched_items SET at=? WHERE id=?", stamp(), it2);
  await act(92, "openExam", { item: it2 });
  assert.equal((await find("sched_items", { id: it2 }))[0].version_id, va);   // وقته تغير، فما اله نسخة محددة
  await sqlRun("UPDATE sched_items SET at='2020-01-01 10:00', started_at='2020-01-01 10:00' WHERE id=?", it2);
  await assert.rejects(upload(92, it2, 1), /لم ترسل الإجابة/);
  await closeFinished(92, await schedSettings());
  assert.equal((await act(92, "info")).items.find((i: any) => i.id === it2).state, "missed");
  await assert.rejects(studentAction({ action: "examException", id: 92, item: it2, initData: sign(5) }), /صلاحية/);
  calls.length = 0;
  await studentAction({ action: "examException", id: 92, item: it2, initData: admin });
  assert.ok(calls.some((c) => c.p.chat_id === 92));
  assert.equal((await act(92, "info")).items.find((i: any) => i.id === it2).state, "open");
  const back = await act(92, "openExam", { item: it2 });
  assert.ok(back.room.closeAt > stamp());                     // وقته يبدي من دخوله
  await act(92, "oath", { item: it2, text: back.room.oath });
  assert.ok(await upload(92, it2, 1));
  // صورة وحدة لكل سؤال: الثانية تبدل الأولى
  assert.equal((await upload(92, it2, 1)).questions[0].answers.length, 1);
});
test("🎲 نسخة غير بكل وقت، وإذا النسخ أقل من الأوقات تنعاد بالترتيب", () => {
  assert.deepEqual(spreadVersions(["16:00", "20:30", "22:00"], [7, 8, 9], 1), { "16:00": 8, "20:30": 9, "22:00": 7 });
  assert.deepEqual(spreadVersions(["16:00", "20:30", "22:00"], [7, 8], 0), { "16:00": 7, "20:30": 8, "22:00": 7 });
  assert.deepEqual(spreadVersions(["16:00"], [], 0), {});
});
test("الأيام وأوقاتها: كل يوم تحته أوقاته، والفاضي والمكرر ما ينحفظ", () => {
  const week = [5, 6, 0, 1, 2, 3, 4];
  const slots = [{ d: 1, t: "20:30" }, { d: 5, t: "22:00" }, { d: 1, t: "16:00" }, { d: 5, t: "16:00" }];
  assert.deepEqual(groupSlots(slots, week), [{ d: 5, times: ["16:00", "22:00"] }, { d: 1, times: ["16:00", "20:30"] }]);
  assert.deepEqual(flattenDays([{ d: 5, times: ["22:00", "", "16:00", "22:00"] }, { d: 1, times: [] }]), [{ d: 5, t: "16:00" }, { d: 5, t: "22:00" }]);
});
test("الحضوري ما يدخل غرفة الامتحان، ورسالة البدء مرة وحدة وبالمفتاح بس", async () => {
  const s = await schedSettings();
  await assert.rejects(notifyStarted("bad", s), (x: any) => x.status === 401);
  const e = (await find("bank_exams", { slug: "room" }))[0];
  await student(93, "حضوري");
  const it = await insert("sched_items", { user_id: 93, exam_id: e.id, at: stamp(), status: "waiting" });
  await assert.rejects(act(93, "openExam", { item: it }), /حضوري/);
});

test("النسخة تدخل اختياري إذا الملف محددها هيچ", async () => {
  const { loadCatalog } = await import("../lib/examBank.ts");
  const q = [{ n: 1, max: 100, q: "q1.png", a: [] }];
  await loadCatalog({ slug: "chk", chapter: "فصل النوع", exams: [{ ord: 1, title: "ع", info: "", minutes: 75, versions: [{ model: "A", ok: true, issues: [], has_en: true, questions: q }, { model: "D", kind: "optional", ok: true, issues: [], has_en: true, questions: q }] }] });
  const e = (await find("bank_exams", { slug: "chk" }))[0];
  const vs = await find("bank_versions", { exam_id: e.id }, { order: ["model"] });
  assert.deepEqual(vs.map((v) => v.kind), ["mandatory", "optional"]);
});

test("الجدول الخاص: الطالب يختار وقت كل امتحان، والثاني بعد نهاية الأول والفاصل", () => {
  const one = { ...base, end: "2027-02-01", weekdays: [0], settings: { ...S, gap: 30 } };
  const ok = buildPlan(exams(2, 60), { ...one, times: { "0": ["16:00", "19:00"] } });
  assert.ok(ok.ok);
  if (ok.ok) assert.deepEqual(ok.items.map((i) => i.at), ["2027-02-01 16:00", "2027-02-01 19:00"]);
  const close = buildPlan(exams(2, 60), { ...one, times: { "0": ["16:00", "17:00"] } });
  assert.equal(close.ok, false);
  if (!close.ok) assert.match(close.error, /5:30 مساءً/);
  // اختار وقت امتحان واحد: ما ينحطله امتحانين باليوم
  const single = buildPlan(exams(2, 60), { ...one, times: { "0": ["16:00"] } });
  assert.equal(single.ok, false);
  if (!single.ok) assert.match(single.error, /امتحان ثاني/);
  // ساعات الإدارة ما تمنع وقت اختاره الطالب من القائمة
  assert.ok(buildPlan(exams(1), { ...one, times: { "0": ["16:00"] }, settings: { ...S, blockedHours: [16] } }).ok);
});

test("🗓 كل يوم بوقته: الاثنين امتحانين والأربعاء واحد بوقت ثاني، واليوم اللي بيه وقت واحد ما ينحطله اثنين", () => {
  const one = { ...base, end: "2027-02-03", weekdays: [0, 2], settings: { ...S, gap: 30 } };   // اثنين 1/2 وأربعاء 3/2
  const r = buildPlan(exams(3, 60), { ...one, times: { "0": ["08:00", "16:00"], "2": ["20:00"] } });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.items.map((i) => i.at), ["2027-02-01 08:00", "2027-02-01 16:00", "2027-02-03 20:00"]);
  const tight = buildPlan(exams(4, 60), { ...one, times: { "0": ["08:00", "16:00"], "2": ["20:00"] } });
  assert.equal(tight.ok, false);
  if (!tight.ok) assert.match(tight.error, /امتحان ثاني باليوم/);
});

test("العطلة: كم يوم امتحان راح، ووين يوصل كل امتحان، والنسخ تمشي بترتيب الوقت", () => {
  const sat = "2027-02-06", tue = "2027-02-09";   // سبت وثلاثاء
  const ok = (d: string) => [5, 1].includes(weekdayOf(d)) && d !== tue;
  assert.equal(daysLost(tue, tue, (d) => [5, 1].includes(weekdayOf(d))), 1);
  assert.equal(daysLost("2027-02-10", "2027-02-11", ok), 1);   // ماكو يوم امتحان، بس يوم الامتحان نفسه ينحسب
  assert.equal(advanceDays(tue, 1, ok), "2027-02-13");
  assert.equal(advanceDays(sat, 1, ok), "2027-02-13");
  assert.deepEqual(remapByOrder({ "17:00": 1, "21:00": 2 }, ["17:00", "21:00"], ["16:00", "20:00"]), { "16:00": 1, "20:00": 2 });
});

test("🏖 عطلة قبل امتحان: هو واللي بعده يزحفون، والخاص يلغيها، والإدارة تشيلها", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "الكرادة" });
  const c = await insert("centers", { area_id: area, name: "مركز العطلة", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 5, t: "20:00" }, { d: 1, t: "17:00" }, { d: 1, t: "21:00" }], initData: admin });
  const ex = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((a, b) => a.ord - b.ord);
  const [a, b, cc] = ex;
  const vb = (await find("bank_versions", { exam_id: b.id }))[0].id;
  const sat = nextWeekday(5), tue = addDays(sat, 3), sat2 = addDays(sat, 7), tue2 = addDays(sat, 10);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: a.id, date: sat }, { exam: b.id, date: tue, versions: { "21:00": vb } }, { exam: cc.id, date: sat2 }], initData: admin });
  // طالب خاص حضوري بهذا المركز، يمتحن السبت والثلاثاء
  await student(96, "حضوري");
  await put("students", { ...(await find("students", { user_id: 96 }))[0], center_id: c });
  await put("schedules", { user_id: 96, mode: "private", picks: JSON.stringify({ "5": ["16:00", "20:00"], "1": ["17:00", "21:00"] }), start_day: sat, end_day: addDays(sat, 60), weekdays: JSON.stringify([5, 1]), hour: 16, created: stamp() });
  const ib = await insert("sched_items", { user_id: 96, exam_id: b.id, at: `${tue} 21:00`, status: "waiting" });
  const ic = await insert("sched_items", { user_id: 96, exam_id: cc.id, at: `${sat2} 20:00`, status: "waiting" });

  await assert.rejects(schedAdminAction({ action: "holidayPreview", center: c, exam: b.id, days: 0, initData: admin }), /أيام العطلة/);
  const pv: any = await schedAdminAction({ action: "holidayPreview", center: c, exam: b.id, days: 1, reason: "راحة", scope: "place", initData: admin });
  assert.deepEqual(pv.holidayPreview.places[0].rows.map((r: any) => [r.from, r.to]), [[tue, sat2], [sat2, tue2]]);
  assert.equal(pv.holidayPreview.students, 1);
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, tue);   // المعاينة ما تغير شي

  calls.length = 0;
  const done: any = await schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, reason: "راحة", scope: "place", initData: admin });
  assert.match(done.notice, /انحطت العطلة/);
  assert.equal((await find("place_dates", { center_id: c, exam_id: a.id }))[0].day, sat);   // اللي قبل العطلة ما يتحرك
  const pb = (await find("place_dates", { center_id: c, exam_id: b.id }))[0];
  assert.equal(pb.day, sat2);
  assert.equal(JSON.parse(pb.versions)["20:00"], vb);   // نسخة ثاني وقت تبقى لثاني وقت (وأول وقت ياخذ نسخة وحده)
  assert.equal((await find("place_dates", { center_id: c, exam_id: cc.id }))[0].day, tue2);
  assert.equal((await one("sched_items", { id: ib }))!.at, `${sat2} 20:00`);
  assert.equal((await one("sched_items", { id: ic }))!.at, `${tue2} 21:00`);
  assert.ok(calls.some((x) => x.p.chat_id === 96 && /ما أريد العطلة/.test(x.p.text)));
  assert.equal(done.holidays.length, 1);

  // الطالب الخاص يشوف العطلة ويلغيها، فيتقدم جدوله
  const info = await act(96, "info");
  assert.deepEqual(info.holidays.map((h: any) => [h.from, h.cancel, h.reason]), [[tue, true, "راحة"]]);
  await assert.rejects(act(97, "holidayOff", { holiday: done.holidays[0].id }), /سجل/);
  await act(96, "holidayKeep", { holidays: [done.holidays[0].id] });
  assert.deepEqual((await act(96, "info")).holidays.map((h: any) => [h.cancel, h.kept]), [[false, true]]);
  const off = await act(96, "holidayOff", { holidays: [done.holidays[0].id] });
  assert.match(off.notice, /لغيت العطلة/);
  assert.equal(off.holidays.length, 0);
  assert.equal((await one("sched_items", { id: ib }))!.at, `${tue} 21:00`);
  assert.equal((await one("sched_items", { id: ic }))!.at, `${sat2} 20:00`);

  // الإدارة تشيل العطلة: مواعيد المكان ترجع
  const undo: any = await schedAdminAction({ action: "holidayDel", center: c, id: done.holidays[0].id, initData: admin });
  assert.equal(undo.holidays.length, 0);
  const back = (await find("place_dates", { center_id: c, exam_id: b.id }))[0];
  assert.equal(back.day, tue);
  assert.equal(JSON.parse(back.versions)["21:00"], vb);
  assert.equal((await find("place_dates", { center_id: c, exam_id: cc.id }))[0].day, sat2);
});

test("الطالب الخاص الإلكتروني يمتحن من الساعة إلى الساعة اللي تحددها الإدارة", async () => {
  const admin = sign(1);
  const old: any = await schedAdminAction({ action: "list", initData: admin });
  await assert.rejects(schedAdminAction({ action: "save", initData: admin, window: 15, extra: 15, perDay: 2, gap: 30, holidayDays: 0, excluded: "", fromHour: 20, toHour: 9 }), /آخر ساعة/);
  await schedAdminAction({ action: "save", initData: admin, window: old.window, extra: old.extra, perDay: old.perDay, gap: old.gap, holidayStart: old.holidayStart, holidayDays: old.holidayDays, excluded: old.excluded.join("\n"), fromHour: 14, toHour: 18 });
  await student(98);
  await put("exam_access", { user_id: 98, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const info = await act(98, "info");
  assert.deepEqual([info.hours[0], info.hours.at(-1)], [14, 18]);
  await assert.rejects(act(98, "preview", form({ times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["20:00"]])) })), /من الساعة/);
  assert.ok((await act(98, "preview", form({ times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["15:00"]])) }))).preview);
});

test("🏖 عطلة فوك عطلة: الامتحان يزحف مرتين، الطالب يشوفها وحدة ويلغيها كلها، وشيل الأولى يشيل الثانية", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "الأعظمية" });
  const c = await insert("centers", { area_id: area, name: "مركز العطلتين", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });   // أحد وأربعاء
  const [, b] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  const sun = nextWeekday(6), wed = addDays(sun, 3), sun2 = addDays(sun, 7);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: sun }], initData: admin });
  await student(99, "حضوري");
  await put("students", { ...(await find("students", { user_id: 99 }))[0], center_id: c });
  await put("schedules", { user_id: 99, mode: "private", picks: JSON.stringify({ "6": ["16:00"], "2": ["16:00"] }), start_day: sun, end_day: addDays(sun, 60), weekdays: JSON.stringify([6, 2]), hour: 16, created: stamp() });
  const it = await insert("sched_items", { user_id: 99, exam_id: b.id, at: `${sun} 16:00`, status: "waiting" });
  const add = () => schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, scope: "place", initData: admin }) as Promise<any>;
  await add();
  const second = await add();
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, sun2);   // الأحد ← الأربعاء ← الأحد الجاي
  assert.equal((await one("sched_items", { id: it }))!.at, `${sun2} 16:00`);
  assert.equal(second.rows.find((r: any) => r.exam === b.id).hols.length, 2);   // سطرين «فراغ» قبل الامتحان
  const info = await act(99, "info");
  assert.equal(info.holidays.length, 1);
  assert.deepEqual([info.holidays[0].from, info.holidays[0].to, info.holidays[0].ids.length], [sun, wed, 2]);
  await act(99, "holidayOff", { holidays: info.holidays[0].ids });
  assert.equal((await one("sched_items", { id: it }))!.at, `${sun} 16:00`);
  const first = second.holidays.filter((h: any) => h.title === b.title).sort((x: any, y: any) => x.id - y.id)[0];
  const undo: any = await schedAdminAction({ action: "holidayDel", center: c, id: first.id, initData: admin });
  assert.match(undo.notice, /انشالت 2 عطل/);
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, sun);
});

test("🏖 العطلة تنحط حتى قبل امتحان موعده فات، حتى ينتقل الجدول القديم كامل", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "الشعب" });
  const c = await insert("centers", { area_id: area, name: "مركز الفايت", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }], initData: admin });
  const [, b] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: "2026-06-07" }], initData: admin });
  await schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, scope: "place", initData: admin });
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, "2026-06-14");   // الأحد ← الأحد اللي بعده
  const other = await insert("bank_exams", { slug: "zz", chapter: "فصل بلا موعد", ord: 1, title: "بلا موعد", info: "", minutes: 60 });
  await assert.rejects(schedAdminAction({ action: "holidayAdd", center: c, exam: other, days: 1, scope: "place", initData: admin }), /حط تاريخه/);
});

test("سبب العطلة ينكتب وينحفظ ويطلع للطالب", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "الدورة" });
  const c = await insert("centers", { area_id: area, name: "مركز السبب", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
  const [, b] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: nextWeekday(6) }], initData: admin });
  const r: any = await schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, scope: "place", initData: admin });
  const h = r.rows.find((x: any) => x.exam === b.id).hols[0];
  const saved: any = await schedAdminAction({ action: "holidayReason", center: c, id: h.id, reason: "  راحة قبل الفاينل  ", initData: admin });
  assert.equal(saved.rows.find((x: any) => x.exam === b.id).hols[0].reason, "راحة قبل الفاينل");
  await assert.rejects(schedAdminAction({ action: "holidayReason", center: c, id: 1, reason: "x", initData: admin }), /غير موجودة/);
  await schedAdminAction({ action: "holidayDel", center: c, id: h.id, initData: admin });
});

test("عطلتين قبل نفس الامتحان بسببين: الطالب يشوف السببين", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "الحرية" });
  const c = await insert("centers", { area_id: area, name: "مركز العيد", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
  const [, b] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: nextWeekday(6) }], initData: admin });
  for (const reason of ["استعداد للفاينل", "عيد"]) {
    const r: any = await schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, scope: "place", initData: admin });
    const h = r.rows.find((x: any) => x.exam === b.id).hols.at(-1);
    await schedAdminAction({ action: "holidayReason", center: c, id: h.id, reason, initData: admin });
  }
  await student(100);
  await put("students", { ...(await find("students", { user_id: 100 }))[0], exam: "حضوري", center_id: c });
  await put("schedules", { user_id: 100, mode: "general", center_id: c, picks: JSON.stringify({ "6": "16:00", "2": "16:00" }), created: stamp() });
  const info = await act(100, "info");
  assert.equal(info.holidays.length, 1);
  assert.equal(info.holidays[0].reason, "استعداد للفاينل، عيد");
});

test("➕ امتحان قبله: بالبنك بمكانه، وبالجدول ياخذ يوم الامتحان والباقي يزحف، والطالب الخاص المشتري يوصله، و↩️ يرجعه", async () => {
  const admin = sign(1);
  const ch = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => (x.pos ?? x.ord) - (y.pos ?? y.ord));
  const slug = ch[0].slug, b = ch[1];
  await examAction({ action: "addExam", slug, title: "مراجعة قبل الثاني", minutes: 60, near: b.id, side: "before", initData: admin });
  const after = (await find("bank_exams", { slug })).sort((x, y) => (x.pos ?? x.ord) - (y.pos ?? y.ord));
  const add = after.find((x) => x.title === "مراجعة قبل الثاني")!;
  assert.equal(after.indexOf(add), ch.indexOf(b));   // انحط قبل الامتحان الثاني بالفصل
  const area = await insert("areas", { gov: "بغداد", name: "الشعلة" });
  const c = await insert("centers", { area_id: area, name: "مركز الإضافة", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
  const sun = nextWeekday(6), wed = addDays(sun, 3);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: sun }], initData: admin });
  await student(101, "حضوري");
  await put("students", { ...(await find("students", { user_id: 101 }))[0], center_id: c });
  await put("exam_access", { user_id: 101, chapter: "الفصل الأول", order_id: 1, created: "1" });
  await put("schedules", { user_id: 101, mode: "private", picks: JSON.stringify({ "6": ["16:00"], "2": ["16:00"] }), start_day: sun, end_day: addDays(sun, 60), weekdays: JSON.stringify([6, 2]), hour: 16, created: stamp() });
  const it = await insert("sched_items", { user_id: 101, exam_id: b.id, at: `${sun} 16:00`, status: "waiting" });
  const r: any = await schedAdminAction({ action: "insertExam", center: c, exam: b.id, add: add.id, scope: "place", initData: admin });
  assert.match(r.notice, /انضاف/);
  assert.equal((await find("place_dates", { center_id: c, exam_id: add.id }))[0].day, sun);
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, wed);
  assert.equal((await one("sched_items", { id: it }))!.at, `${wed} 16:00`);
  assert.equal((await find("sched_items", { user_id: 101, exam_id: add.id }))[0].at, `${sun} 16:00`);
  assert.equal(r.rows.find((x: any) => x.exam === b.id).hols.length, 0);   // مو عطلة
  const ins = r.rows.find((x: any) => x.exam === add.id).inserted;
  assert.ok(ins);
  assert.equal((await act(101, "info")).holidays.length, 0);
  await assert.rejects(schedAdminAction({ action: "insertExam", center: c, exam: b.id, add: add.id, scope: "place", initData: admin }), /إله موعد/);
  await schedAdminAction({ action: "holidayDel", center: c, id: ins, initData: admin });
  assert.equal((await find("place_dates", { center_id: c, exam_id: add.id })).length, 0);
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, sun);
  assert.equal((await one("sched_items", { id: it }))!.at, `${sun} 16:00`);
  assert.equal((await find("sched_items", { user_id: 101, exam_id: add.id })).length, 0);
});

test("🗑 امتحان يمكن حذفه: الأصل ما ينحذف، وإذا أشرت عليه الطالب الخاص يشيله ويصعد جدوله، و✅ يخليه", async () => {
  const admin = sign(1);
  await student(102);
  await put("exam_access", { user_id: 102, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const done = await act(102, "confirm", form({ weekdays: [0, 1, 2, 3, 4, 5, 6], times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["15:00"]])) }));
  const items = done.items.filter((i: any) => !i.optional);
  assert.ok(items.length >= 3 && items.every((i: any) => !i.skippable));   // الأصل: ماكو شي ينحذف
  await assert.rejects(act(102, "skipExam", { item: items[0].id }), /ما يمكن حذفه/);
  await examAction({ action: "skippable", id: items[0].exam, on: true, initData: admin });
  const info = await act(102, "info");
  assert.deepEqual(info.items.filter((i: any) => i.skippable).map((i: any) => i.id), [items[0].id]);
  const before = info.items.filter((i: any) => !i.optional).map((i: any) => i.at);
  const r = await act(102, "skipExam", { item: items[0].id });
  assert.match(r.notice, /انشال/);
  const now = r.items.filter((i: any) => !i.optional);
  assert.equal(now.length, items.length - 1);
  assert.deepEqual(now.map((i: any) => i.at), before.slice(0, now.length));   // كل امتحان أخذ موعد اللي قبله
  await examAction({ action: "skippable", id: now[0].exam, on: true, initData: admin });
  const kept = await act(102, "keepExam", { item: now[0].id });
  assert.equal(kept.items.find((i: any) => i.id === now[0].id).skippable, false);
  await examAction({ action: "skippable", id: items[0].exam, on: false, initData: admin });
  await examAction({ action: "skippable", id: now[0].exam, on: false, initData: admin });
});

test("🗓 أرتب جدوله أنا: صاحب اللوحة يرتب جدول الطالب بداله، يحذف أي امتحان ويرجعه، والطالب يبقى مثل قبل (2026-12-05)", async () => {
  const admin = sign(1);
  const { manageToken } = await import("../lib/webAuth.ts");
  await student(231);
  await put("exam_access", { user_id: 231, chapter: "الفصل الأول", order_id: 1, created: "1" });
  // الرابط من ملف الطالب، وبلا جهاز ولا قفل
  const g: any = await studentAction({ action: "schedManage", id: 231, initData: admin });
  assert.match(g.go, /^\/store\/myexams\?t=m231\./);
  const token = new URL("http://x" + g.go).searchParams.get("t")!;
  const mg = (action: string, extra: object = {}) => myExamAction({ token, action, ...extra }) as Promise<any>;
  const info = await mg("info");
  assert.equal(info.manage, true);
  assert.ok(info.needsChoice || info.needsBuild);
  // أزرار الامتحان نفسه للطالب بس، واللي ما عنده صلاحية الجدول ما يدخل
  await assert.rejects(mg("openExam", { item: 1 }), /للطالب نفسه/);
  await assert.rejects(myExamAction({ token: manageToken(231, 999), action: "info" }) as Promise<any>, /صلاحية الجدول/);
  // يرتبه ويحذف امتحان مو مؤشر «يمكن حذفه» وهو يرتب
  const every = { weekdays: [0, 1, 2, 3, 4, 5, 6], times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["15:00"]])) };
  const firstExam = info.toPlan[0].exam;
  assert.ok(info.toPlan.every((e: any) => e.skip), "بوضع الإدارة كل امتحان يمكن حذفه");
  await assert.rejects(act(231, "confirm", form({ ...every, drop: [firstExam] })), /ما يمكن حذفه/);   // الطالب نفسه ما يگدر
  const done = await mg("confirm", form({ ...every, drop: [firstExam] }));
  assert.equal(done.manage, true);
  const items = done.items.filter((i: any) => !i.optional);
  assert.ok(items.length >= 2 && !items.some((i: any) => i.exam === firstExam));
  assert.ok(items.every((i: any) => i.skippable));
  // الطالب يشوف جدوله المثبت، وما يگدر يحذف منه
  const mine = await act(231, "info");
  assert.ok(!mine.manage && !mine.needsBuild);
  assert.ok(mine.items.filter((i: any) => !i.optional).every((i: any) => !i.skippable));
  await assert.rejects(act(231, "skipExam", { item: items[0].id }), /ما يمكن حذفه/);
  // من ملفه: «احذفه والباقي يبقى بمكانه»
  const before = items.map((i: any) => [i.id, i.at]);
  const v: any = await studentAction({ action: "examDrop", id: 231, item: items[0].id, shift: false, initData: admin });
  assert.match(v.notice, /والباقي بمكانه/);
  assert.ok(v.sched.dropped.some((x: any) => x.id === items[0].id));
  assert.deepEqual(v.sched.items.filter((i: any) => !i.optional).map((i: any) => [i.id, i.at]), before.slice(1));
  // ↩️ يرجعه بيوم بيه امتحان ثاني: امتحانين بيوم واحد
  const day = String(items[1].at).slice(0, 10);
  const u: any = await studentAction({ action: "examUndrop", id: 231, item: items[0].id, at: `${day}T19:00`, initData: admin });
  assert.match(u.notice, /رجع/);
  assert.equal(u.sched.items.filter((i: any) => String(i.at).startsWith(day)).length, 2, "امتحانين بيوم واحد");
  assert.ok(!u.sched.dropped.some((x: any) => x.id === items[0].id));
  // «احذفه وصعّد الجدول»: اللي بعده ياخذ موعده (اللي موعده انحط باليد يبقى)
  if (items.length >= 3) {
    const s2: any = await studentAction({ action: "examDrop", id: 231, item: items[1].id, shift: true, initData: admin });
    assert.match(s2.notice, /صعد/);
    assert.equal(s2.sched.items.find((i: any) => i.id === items[2].id).at, items[1].at);
  }
  // «من جديد»: ترتيبه ينشال ويرجع يترتب
  const again: any = await studentAction({ action: "schedManage", id: 231, fresh: true, initData: admin });
  const t2 = new URL("http://x" + again.go).searchParams.get("t")!;
  const i2: any = await myExamAction({ token: t2, action: "info" });
  assert.ok(i2.needsChoice || i2.needsBuild);
});

test("🕐 الطالب الخاص يغير وقت امتحان بنفس يومه قبل 24 ساعة منه، وما يتداخل ويا امتحانه الثاني", async () => {
  await student(104);
  await put("exam_access", { user_id: 104, chapter: "الفصل الأول", order_id: 1, created: "1" });
  const done = await act(104, "confirm", form({ weekdays: [0, 1, 2, 3, 4, 5, 6], times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["14:00", "18:00"]])) }));
  const items = done.items.filter((i: any) => !i.optional);
  const [a0, b] = items;
  const a = { ...a0, at: `${addDays(todayStr(), 3)} 14:00` };   // بعده أكثر من 24 ساعة
  await update("sched_items", { id: a.id }, { at: a.at });
  await update("sched_items", { id: b.id }, { at: `${a.at.slice(0, 10)} 18:00` });   // امتحانين بنفس اليوم
  const r = await act(104, "moveTime", { item: a.id, time: "15:00" });
  assert.match(r.notice, /3:00 مساءً/);
  assert.equal(r.items.find((i: any) => i.id === a.id).at, `${a.at.slice(0, 10)} 15:00`);
  await assert.rejects(act(104, "moveTime", { item: a.id, time: "17:00" }), /يتداخل/);
  await assert.rejects(act(104, "moveTime", { item: a.id, time: "03:00" }), /بس/);
  // أقل من 24 ساعة قبل الامتحان ما يتغير
  await update("sched_items", { id: b.id }, { at: `${todayStr()} 23:00` });
  await assert.rejects(act(104, "moveTime", { item: b.id, time: "22:00" }), /قبل 24 ساعة/);
});

test("📚 امتحان يطلع ويا فصل ثاني، و🗑 يشيله وهو يرتب جدوله الخاص", async () => {
  const admin = sign(1);
  const ch3 = await insert("bank_exams", { slug: "t3", chapter: "الفصل السابع", ord: 1, title: "امتحان الفصل السابع", minutes: 60, pos: 1 });
  const re1 = await insert("bank_exams", { slug: "t1", chapter: "الفصل الثامن", ord: 99, title: "إعادة الفصل الأول", minutes: 60, pos: 99 });
  await examAction({ action: "examWith", id: re1, chapter: "الفصل السابع", initData: admin });
  await student(105);
  await put("exam_access", { user_id: 105, chapter: "الفصل السابع", order_id: 1, created: "1" });
  const info = await act(105, "info");
  assert.equal(info.remaining, 2);   // امتحان الفصل السابع وويا الإعادة
  assert.deepEqual(info.canDrop, []);
  await examAction({ action: "skippable", id: re1, on: true, initData: admin });
  assert.deepEqual((await act(105, "info")).canDrop.map((x: any) => x.exam), [re1]);
  await assert.rejects(act(105, "preview", form({ drop: [ch3] })), /ما يمكن حذفه/);
  const pv = await act(105, "preview", form({ drop: [re1], times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["15:00"]])) }));
  assert.equal(pv.preview.items.length, 1);
  const done = await act(105, "confirm", form({ drop: [re1], times: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), ["15:00"]])) }));
  assert.equal(done.items.filter((i: any) => !i.optional).length, 1);
  assert.equal(done.needsBuild, false);
  // اللي مشتري الفصل الأول بس: الإعادة تطلعله ويا فصله
  await student(106);
  await put("exam_access", { user_id: 106, chapter: "الفصل الثامن", order_id: 1, created: "1" });
  const { boughtExams } = await import("../lib/schedApi.ts");
  assert.ok((await boughtExams(106)).some((e: any) => e.id === re1));
  assert.ok(!(await boughtExams(106)).some((e: any) => e.id === ch3));
  await examAction({ action: "skippable", id: re1, on: false, initData: admin });
  await examAction({ action: "examWith", id: re1, chapter: "", initData: admin });
});

test("أيام ما يمتحن بيها الطالب الخاص الإلكتروني: ما تطلعله وينرفض إذا اختارها", async () => {
  const admin = sign(1);
  const old: any = await schedAdminAction({ action: "list", initData: admin });
  await assert.rejects(schedAdminAction({ action: "save", initData: admin, window: old.window, extra: old.extra, perDay: old.perDay, gap: old.gap, holidayDays: 0, offDays: [0, 1, 2, 3, 4, 5, 6] }), /يوم واحد/);
  await schedAdminAction({ action: "save", initData: admin, window: old.window, extra: old.extra, perDay: old.perDay, gap: old.gap, holidayStart: old.holidayStart, holidayDays: old.holidayDays, offDays: [6] });
  await student(103);
  await put("exam_access", { user_id: 103, chapter: "الفصل الأول", order_id: 1, created: "1" });
  assert.deepEqual((await act(103, "info")).offDays, [6]);
  const all = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [`${String(old.fromHour).padStart(2, "0")}:00`]]));
  await assert.rejects(act(103, "preview", form({ times: all })), /الأحد/);
  const ok = await act(103, "preview", form({ weekdays: [0, 1, 2, 3, 4, 5], times: all }));
  assert.ok(ok.preview.items.every((i: any) => weekdayOf(i.at.slice(0, 10)) !== 6));
  await schedAdminAction({ action: "save", initData: admin, window: old.window, extra: old.extra, perDay: old.perDay, gap: old.gap, holidayStart: old.holidayStart, holidayDays: old.holidayDays, offDays: [] });
});

test("امتحان ينضاف بالبنك قبل امتحان: ينحط وحده بالجدول بيومه، والباقي يزحف", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "البياع" });
  const c = await insert("centers", { area_id: area, name: "مركز البنك", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
  const ch = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => (x.pos ?? x.ord) - (y.pos ?? y.ord));
  const b = ch.at(-1)!;
  const sun = nextWeekday(6), wed = addDays(sun, 3);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: b.id, date: sun }], initData: admin });
  const r: any = await examAction({ action: "addExam", slug: b.slug, title: "قبل الأخير", minutes: 60, near: b.id, side: "before", initData: admin });
  assert.match(r.notice, /وانحط بجدول الامتحانات قبل/);
  const n = (await find("bank_exams", { title: "قبل الأخير" }))[0];
  assert.equal((await find("place_dates", { center_id: c, exam_id: n.id }))[0].day, sun);
  assert.equal((await find("place_dates", { center_id: c, exam_id: b.id }))[0].day, wed);
});

test("امتحانات تنرفع بآخر فصل (نصف السنة وإعادة): تنحط بالجدول قبل الفصل اللي بعده بالترتيب، والباقي يزحف", async () => {
  const admin = sign(1);
  const { uploadAction } = await import("../lib/uploadApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "الكرادة" });
  const c = await insert("centers", { area_id: area, name: "مركز الرفع", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
  const all = (await find("bank_exams")).sort((a, b) => String(a.slug).localeCompare(String(b.slug)) || (a.pos ?? a.ord) - (b.pos ?? b.ord) || a.id - b.id);
  const slug = String(all[0].slug);
  const mine = all.filter((x) => x.slug === slug);
  const next = all[all.indexOf(mine.at(-1)!) + 1];
  assert.ok(next, "لازم فصل بعده");
  const sun = nextWeekday(6), wed = addDays(sun, 3), sun2 = addDays(sun, 7);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: next.id, date: sun }], initData: admin });
  const top = Math.max(...mine.map((x) => x.ord));
  const ex = (ord: number, title: string) => ({ ord, title, info: "", minutes: 75, append: true, versions: [{ model: "A", ok: true, issues: [], has_en: true, questions: [{ n: 1, max: 100, q: "q1.png", a: [] }] }] });
  await files().write(`${slug}/catalog.json`, Buffer.from(JSON.stringify({ chapter: mine[0].chapter, slug, exams: [ex(top + 2, "نصف السنة تجربة"), ex(top + 1, "إعادة تجربة")] })), "application/json");
  await uploadAction({ initData: admin, action: "start", slug });
  await uploadAction({ initData: admin, action: "part", slug, from: 0 });
  const day = async (title: string) => (await find("place_dates", { center_id: c, exam_id: (await find("bank_exams", { title }))[0].id }))[0]?.day;
  assert.equal(await day("إعادة تجربة"), sun);
  assert.equal(await day("نصف السنة تجربة"), wed);
  assert.equal((await find("place_dates", { center_id: c, exam_id: next.id }))[0].day, sun2);
  // مرة ثانية (انقطع النت وانعاد الرفع): ما يتكرر شي
  await uploadAction({ initData: admin, action: "part", slug, from: 0 });
  assert.equal(await day("إعادة تجربة"), sun);
  assert.equal((await find("place_dates", { center_id: c, exam_id: next.id }))[0].day, sun2);
});

test("🏖 عطلة قبل امتحان أبكر: العطلة اللي بعده تزحف ويا امتحانها، وشيلها يرجعها", async () => {
  const admin = sign(1);
  const { kvGet } = await import("../lib/db.ts");
  const area = await insert("areas", { gov: "بغداد", name: "الكاظمية" });
  const c = await insert("centers", { area_id: area, name: "مركز العطل المتتالية", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });   // أحد وأربعاء
  const [a, b, cc] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  const sun = nextWeekday(6), wed = addDays(sun, 3), sun2 = addDays(sun, 7), wed2 = addDays(sun, 10), sun3 = addDays(sun, 14);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: a.id, date: sun }, { exam: b.id, date: wed }, { exam: cc.id, date: sun2 }], initData: admin });
  const day = async (e: number) => (await find("place_dates", { center_id: c, exam_id: e }))[0].day;
  const holOf = async (e: number) => (JSON.parse(await kvGet("exam_holidays") ?? "[]") as any[]).filter((h) => h.exam === e).map((h) => h.places.find((p: any) => p.center === c)?.from).filter(Boolean);
  await schedAdminAction({ action: "holidayAdd", center: c, exam: b.id, days: 1, scope: "place", initData: admin });
  assert.deepEqual([await day(a.id), await holOf(b.id), await day(b.id), await day(cc.id)], [sun, [wed], sun2, wed2]);
  // بعدين عطلة قبل الامتحان اللي قبله: كلشي يزحف، وعطلة b تبقى قبل b
  const r: any = await schedAdminAction({ action: "holidayAdd", center: c, exam: a.id, days: 1, scope: "place", initData: admin });
  assert.deepEqual([await holOf(a.id), await day(a.id), await holOf(b.id), await day(b.id), await day(cc.id)], [[sun], wed, [sun2], wed2, sun3]);
  // شيل عطلة a: كلشي يرجع، وعطلة b ترجع للأربعاء
  const ha = r.holidays.find((h: any) => h.title === a.title);
  await schedAdminAction({ action: "holidayDel", id: ha.id, initData: admin });
  assert.deepEqual([await day(a.id), await holOf(b.id), await day(b.id), await day(cc.id)], [sun, [wed], sun2, wed2]);
});

test("🏖 عطلة الطالب الخاص: ثابتة ما يختارها، يطلب يغيرها، والإدارة توافق أو تغيرها مباشرة", async () => {
  const admin = sign(1);
  await student(141);
  await put("exam_access", { user_id: 141, chapter: "الفصل الأول", order_id: 1, created: "1" });
  // كل يوم امتحان، والعطلة من اليوم الثالث للسابع
  const h1 = addDays(todayStr(), 3), h2 = addDays(todayStr(), 7);
  // 🏖 ثابتة (طلب قصي العميري 2026-12-07): العطلة اللي يدزها الطالب تنهمل، حتى الغلط
  await act(141, "preview", form({ holFrom: h2, holTo: h1 }));
  const done = await act(141, "confirm", form({ holFrom: h1, holTo: h2 }));
  assert.notEqual(done.schedule.hol?.from, h1);
  // يطلب بدون عطلة: ينتظر، وجدوله ما يتغير
  const req = await act(141, "holRequest", { holFrom: "", holTo: "" });
  assert.match(req.notice, /ينتظر موافقة/);
  assert.ok(req.holReq);
  const list: any = await schedAdminAction({ action: "list", initData: admin });
  assert.ok(list.holReqs.some((r: any) => r.uid === 141 && /بدون عطلة/.test(r.want)));
  await schedAdminAction({ action: "holReqOk", uid: 141, initData: admin });
  assert.equal((await act(141, "info")).holReq, null);
  assert.deepEqual((await act(141, "info")).schedule.hol, { from: "", to: "" });
  // الإدارة تغيرها مباشرة من ملف الطالب
  await studentAction({ action: "schedHol", id: 141, holFrom: h1, holTo: h2, initData: admin });
  const after = (await find("sched_items", { user_id: 141, status: "waiting" })).map((i) => String(i.at).slice(0, 10));
  assert.ok(after.every((d) => d < h1 || d > h2));
  // طلب ينرفض: يبقى مثل ما هو
  await act(141, "holRequest", { holFrom: "", holTo: "" });
  await schedAdminAction({ action: "holReqNo", uid: 141, initData: admin });
  assert.equal((await act(141, "info")).schedule.hol.from, h1);
});

test("🏖 عطلة نصف السنة بالجدول العام: اللي داخلها يطلع لبعدها، واللي بعده يزحف ويا الفراغ، وتغييرها أو شيلها يرجعها", async () => {
  const admin = sign(1);
  const { kvGet } = await import("../lib/db.ts");
  const save = (holidayStart: string, holidayDays: number) => schedAdminAction({ action: "save", initData: admin, window: 15, extra: 15, perDay: 2, gap: 30, holidayStart, holidayDays, excluded: "" }) as Promise<any>;
  // اختبار «loadPlaces» قبله يكتب العطلة الحقيقية (2027-01-15، 18 يوم)، وتواريخ هذا الاختبار محسوبة من اليوم:
  // من يقرب كانون الثاني تطيح جوه العطلة وتزحف. فنبدي بلا عطلة
  await save("", 0);
  const area = await insert("areas", { gov: "بغداد", name: "نصف السنة" });
  const c = await insert("centers", { area_id: area, name: "مركز نصف السنة", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });   // أحد وأربعاء
  const [a, b, cc, d] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  const sun1 = addDays(nextWeekday(6), 21), wed1 = addDays(sun1, 3), sun2 = addDays(sun1, 7), wed2 = addDays(sun1, 10), sun3 = addDays(sun1, 14), wed3 = addDays(sun1, 17), sun4 = addDays(sun1, 21);
  await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: a.id, date: sun1 }, { exam: b.id, date: wed1 }, { exam: cc.id, date: sun2 }, { exam: d.id, date: wed2 }], initData: admin });
  await schedAdminAction({ action: "holidayAdd", center: c, exam: d.id, days: 1, scope: "place", initData: admin });   // فراغ بالأربعاء الثاني، والامتحان d للأحد الثالث
  const day = async (e: number) => (await find("place_dates", { center_id: c, exam_id: e }))[0].day;
  const hol = async () => (JSON.parse(await kvGet("exam_holidays") ?? "[]") as any[]).filter((h) => h.exam === d.id).map((h) => h.places.find((p: any) => p.center === c)?.from).filter(Boolean);
  assert.deepEqual([await day(a.id), await day(b.id), await day(cc.id), await hol(), await day(d.id)], [sun1, wed1, sun2, [wed2], sun3]);
  // العطلة من الأربعاء الأول للأحد الثاني (5 أيام): الاثنين داخلها يطلعون، والفراغ والامتحان d يزحفون وراهم
  const r = await save(wed1, 5);
  assert.match(r.notice, /بسبب عطلة نصف السنة/);
  assert.deepEqual([await day(a.id), await day(b.id), await day(cc.id), await hol(), await day(d.id)], [sun1, wed2, sun3, [wed3], sun4]);
  // حفظ مرة ثانية بنفس العطلة: ما يزحف شي بعد
  await save(wed1, 5);
  assert.deepEqual([await day(b.id), await day(d.id)], [wed2, sun4]);
  // العطلة تصير يوم واحد: ترجع القديمة، وتنطبق الجديدة
  await save(wed1, 1);
  assert.deepEqual([await day(a.id), await day(b.id), await day(cc.id), await hol(), await day(d.id)], [sun1, sun2, wed2, [sun3], wed3]);
  // شيل العطلة: كلشي يرجع
  await save("", 0);
  assert.deepEqual([await day(a.id), await day(b.id), await day(cc.id), await hol(), await day(d.id)], [sun1, wed1, sun2, [wed2], sun3]);
});

test("🗓 توزيع مكان جديد: ياخذ العطل اللي قبل نفس الامتحانات بالأماكن الثانية", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "زيونة" });
  const c1 = await insert("centers", { area_id: area, name: "مركز العطلة الأول", active: 1 });
  const c2 = await insert("centers", { area_id: area, name: "مركز زيونة الجديد", active: 1 });
  for (const c of [c1, c2]) await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 1, t: "17:00" }], initData: admin });
  const sat = nextWeekday(5);
  await schedAdminAction({ action: "fillDates", center: c1, start: sat, initData: admin });
  const day = async (c: number, e: number) => (await find("place_dates", { center_id: c, exam_id: e }))[0]?.day as string;
  const ex = (await find("place_dates", { center_id: c1 })).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const target = ex[2].exam_id as number, before = ex[1].exam_id as number;
  // عطلة بالمكان الأول بس، قبل الامتحان الثالث
  const h: any = await schedAdminAction({ action: "holidayAdd", center: c1, exam: target, days: 1, reason: "استعداد", scope: "place", initData: admin });
  const hid = h.holidays.at(-1).id;
  // نسخة الامتحان بالمكان الأول تنتقل للمكان الجديد
  const vids = (await find("bank_versions", { exam_id: before })).map((v) => v.id as number);
  const row = (await find("place_dates", { center_id: c1, exam_id: before }))[0];
  if (vids.length) await put("place_dates", { ...row, versions: JSON.stringify({ [weekdayOf(row.day) === 5 ? "16:00" : "17:00"]: vids.at(-1) }) });
  // المكان الجديد يتوزع: نفس العطلة قبل نفس الامتحان
  const f: any = await schedAdminAction({ action: "fillDates", center: c2, start: sat, initData: admin });
  assert.match(f.notice, /انحطت \d+ عطلة/);
  assert.equal(await day(c2, before), await day(c1, before));
  assert.equal(await day(c2, target), await day(c1, target));
  // نسخة غير مال المكان الأول، حتى ما تتكرر بين المعاهد (إذا اكو أكثر من نسخة)
  const got = Object.values(JSON.parse((await find("place_dates", { center_id: c2, exam_id: before }))[0].versions));
  if (vids.length > 1) assert.ok(got.length === 1 && got[0] !== vids.at(-1) && vids.includes(got[0] as number));
  const rec = f.holidays.find((x: any) => x.id === hid);
  assert.equal(rec.places.length, 2);
  // توزيعه مرة ثانية ما يكرر العطلة
  const f2: any = await schedAdminAction({ action: "fillDates", center: c2, start: sat, initData: admin });
  assert.equal(f2.holidays.find((x: any) => x.id === hid).places.length, 2);
  assert.equal(await day(c2, target), await day(c1, target));
  // شيلها: ترجع بالمكانين
  const was = await day(c2, target);
  await schedAdminAction({ action: "holidayDel", center: c1, id: hid, initData: admin });
  assert.ok(await day(c2, target) < was);
  assert.equal(await day(c1, target), await day(c2, target));
});

test("↩️ شيل العطلة من مكان واحد: مواعيده ترجع، وباقي الأماكن عطلتها باقية", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "شيل مكان" });
  const c1 = await insert("centers", { area_id: area, name: "مركز يشيل", active: 1 });
  const c2 = await insert("centers", { area_id: area, name: "مركز يبقي", active: 1 });
  const sat = nextWeekday(5);
  for (const c of [c1, c2]) {
    await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 1, t: "17:00" }], initData: admin });
    await schedAdminAction({ action: "fillDates", center: c, start: sat, initData: admin });
  }
  const day = async (c: number, e: number) => (await find("place_dates", { center_id: c, exam_id: e }))[0]?.day as string;
  const ex = (await find("place_dates", { center_id: c1 })).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const target = ex[1].exam_id as number;
  const was = await day(c1, target), was2 = await day(c2, target);
  // عطلة وحدة لكل الأماكن
  const h: any = await schedAdminAction({ action: "holidayAdd", center: c1, exam: target, days: 1, scope: "all", initData: admin });
  const hid = h.holidays.at(-1).id;
  assert.ok(h.holidays.at(-1).places.some((p: any) => p.center === c2));
  const moved = await day(c2, target);
  assert.ok(moved > was2 && await day(c1, target) > was);
  // شيلها من المكان الأول بس
  const r: any = await schedAdminAction({ action: "holidayDel", center: c1, id: hid, only: c1, initData: admin });
  assert.match(r.notice, /من مركز يشيل.*بس/);
  assert.equal(await day(c1, target), was);
  assert.equal(await day(c2, target), moved);
  // المكان الثاني بعده يشوف عطلته، ويگدر يشيلها وحده
  const rows: any = await schedAdminAction({ action: "list", center: c2, initData: admin });
  assert.ok(rows.rows.find((x: any) => x.exam === target).hols.some((x: any) => x.id === hid));
  const rec = r.holidays.find((x: any) => x.id === hid);
  assert.ok(rec && !rec.places.some((p: any) => p.center === c1) && rec.places.some((p: any) => p.center === c2));
  await schedAdminAction({ action: "holidayDel", center: c2, id: hid, only: c2, initData: admin });
  assert.equal(await day(c2, target), was2);
});

test("⏰ وقت جديد ياخذ نسخة وحده، والوقت المشال تنشال نسخته، والنسخة المختارة تبقى", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "أوقات النسخ" });
  const c = await insert("centers", { area_id: area, name: "مركز أوقات النسخ", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }], initData: admin });
  await schedAdminAction({ action: "fillDates", center: c, start: nextWeekday(5), initData: admin });
  const rows = await find("place_dates", { center_id: c });
  const vs = (await find("bank_versions")).filter((v) => v.kind === "mandatory");   // الأوقات تاخذ نسخ إجبارية بس
  const row = rows.find((r) => vs.filter((v) => v.exam_id === r.exam_id).length >= 2)!;
  const ids = vs.filter((v) => v.exam_id === row.exam_id).map((v) => v.id as number);
  const cur = async () => JSON.parse((await find("place_dates", { center_id: c, exam_id: row.exam_id }))[0].versions);
  // التوزيع نفسه نطى نسخة للوقت
  assert.ok(ids.includes((await cur())["16:00"]));
  // صاحب البوت يختار نسخة بإيده
  await schedAdminAction({ action: "saveDates", center: c, rows: rows.map((r) => ({ exam: r.exam_id, date: r.day, versions: r.exam_id === row.exam_id ? { "16:00": ids[1] } : JSON.parse(r.versions) })), initData: admin });
  // ضاف وقت: ياخذ نسخة غير بدون حفظ ثاني، والمختارة تبقى
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 5, t: "18:00" }], initData: admin });
  let v = await cur();
  assert.equal(v["16:00"], ids[1]);
  assert.ok(ids.includes(v["18:00"]) && v["18:00"] !== ids[1]);
  // شال الوقت الأول: نسخته تنشال، والثاني يبقى
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "18:00" }], initData: admin });
  const v2 = await cur();
  assert.deepEqual(Object.keys(v2), ["18:00"]);
  assert.equal(v2["18:00"], v["18:00"]);
  // كل المواعيد إلها نسخ
  for (const r of await find("place_dates", { center_id: c })) if (vs.some((x) => x.exam_id === r.exam_id)) assert.ok(JSON.parse(r.versions)["18:00"]);
});

test("🏖 سطر عطلة نصف السنة: من، إلى، ووصف يطلع للطالب بجدوله بين الامتحانات", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "سطر العطلة" });
  const c = await insert("centers", { area_id: area, name: "مركز سطر العطلة", active: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 1, t: "17:00" }], initData: admin });
  const before = await schedSettings();
  const from = addDays(todayStr(), 40), to = addDays(from, 9);
  const r: any = await schedAdminAction({ action: "midHoliday", center: c, holidayStart: from, holidayDays: 10, holidayNote: "عطلة نصف السنة، نرجع بالفصل الرابع", initData: admin });
  assert.match(r.notice, /انحفظت/);
  assert.equal(r.holidayNote, "عطلة نصف السنة، نرجع بالفصل الرابع");
  const s = await schedSettings();
  assert.deepEqual([s.holidayStart, s.holidayDays, s.window, s.perDay], [from, 10, before.window, before.perDay]);   // الباقي ما يتغير
  // طالب ويا الطلاب بهذا المركز يشوفها سطر بجدوله
  await student(131, "حضوري");
  await put("students", { ...(await find("students", { user_id: 131 }))[0], center_id: c });
  await put("schedules", { user_id: 131, mode: "general", center_id: c, picks: JSON.stringify({ "5": "16:00", "1": "17:00" }), created: stamp() });
  const info = await act(131, "info");
  assert.deepEqual(info.midHol, { from, to, reason: "عطلة نصف السنة، نرجع بالفصل الرابع" });
  // حفظ الإعدادات من فوك بدون الوصف ما يمسحه
  await schedAdminAction({ action: "save", initData: admin, window: s.window, extra: s.extra, perDay: s.perDay, gap: s.gap, holidayStart: from, holidayDays: 10 });
  assert.equal((await schedSettings()).holidayNote, "عطلة نصف السنة، نرجع بالفصل الرابع");
  await schedAdminAction({ action: "midHoliday", center: c, holidayStart: before.holidayStart, holidayDays: before.holidayDays, holidayNote: before.holidayNote, initData: admin });
});

test("🏖 عطلة نصف السنة لمكان وحده: تقدم أو تأخر يوم، والباقي ما يتغير، و↩️ يرجعه مثلهم", async () => {
  const admin = sign(1);
  const before = await schedSettings();
  const area = await insert("areas", { gov: "بغداد", name: "عطلة مكان" });
  const c1 = await insert("centers", { area_id: area, name: "مركز العطلة العامة", active: 1 });
  const c2 = await insert("centers", { area_id: area, name: "مركز العطلة الخاصة", active: 1 });
  const [a, b, cc, d] = (await find("bank_exams", { chapter: "الفصل الأول" })).sort((x, y) => x.ord - y.ord);
  const sun1 = addDays(nextWeekday(6), 21), wed1 = addDays(sun1, 3), sun2 = addDays(sun1, 7), wed2 = addDays(sun1, 10), sun3 = addDays(sun1, 14);
  for (const c of [c1, c2]) {
    await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 6, t: "16:00" }, { d: 2, t: "16:00" }], initData: admin });
    await schedAdminAction({ action: "saveDates", center: c, rows: [{ exam: a.id, date: sun1 }, { exam: b.id, date: wed1 }, { exam: cc.id, date: sun2 }, { exam: d.id, date: wed2 }], initData: admin });
  }
  const days = async (c: number) => { const m = new Map((await find("place_dates", { center_id: c })).map((x) => [x.exam_id, x.day])); return [a, b, cc, d].map((e) => m.get(e.id)); };
  // لكل الأماكن: الأربعاء الأول عطلة
  await schedAdminAction({ action: "midHoliday", center: c1, holidayStart: wed1, holidayDays: 1, initData: admin });
  assert.deepEqual(await days(c1), [sun1, sun2, wed2, sun3]);
  assert.deepEqual(await days(c2), [sun1, sun2, wed2, sun3]);
  // المركز الثاني: عطلته بالأحد الثاني بدالها
  const r: any = await schedAdminAction({ action: "midHoliday", center: c2, scope: "place", holidayStart: sun2, holidayDays: 1, initData: admin });
  assert.match(r.notice, /لهذا المكان بس/);
  assert.deepEqual([r.midOwn, r.mid], [true, { from: sun2, to: sun2 }]);
  assert.deepEqual(await days(c2), [sun1, wed1, wed2, sun3]);
  assert.deepEqual(await days(c1), [sun1, sun2, wed2, sun3]);   // الأول ما تغير
  const info1: any = await schedAdminAction({ action: "list", center: c1, initData: admin });
  assert.deepEqual([info1.midOwn, info1.mid], [false, { from: wed1, to: wed1 }]);
  // ↩️ مثل باقي الأماكن
  await schedAdminAction({ action: "midHoliday", center: c2, scope: "reset", initData: admin });
  assert.deepEqual(await days(c2), [sun1, sun2, wed2, sun3]);
  await schedAdminAction({ action: "midHoliday", center: c1, holidayStart: before.holidayStart, holidayDays: before.holidayDays, holidayNote: before.holidayNote, initData: admin });
  assert.deepEqual(await days(c1), [sun1, wed1, sun2, wed2]);
});

test("👁 شوف جدوله مثل ما يطلعله: رابط عرض بس، ما يقفل جهاز الطالب، وما يغير شي", async () => {
  const { viewToken } = await import("../lib/webAuth.ts");
  const { one: one1 } = await import("../lib/db.ts");
  await student(970, "إلكتروني");
  const r = await myExamAction({ token: viewToken(970), action: "info", device: "owner-device-00000001", pf: "tdesktop" }) as any;
  assert.equal(r.viewOnly, true);
  assert.ok(Array.isArray(r.items));
  // جهاز صاحب البوت ما ينحسب جهاز الطالب
  assert.equal(await one1("student_devices", { user_id: 970 }), null);
  await assert.rejects(myExamAction({ token: viewToken(970), action: "confirm" }), /عرض بس/);
  // رابط الطالب العادي ما يصير رابط عرض
  await assert.rejects(myExamAction({ token: "v970.1.abc", action: "info" }), (e: any) => e.status === 401);
});

test("النسخ التلقائية بالأوقات إجبارية بس: الاختيارية اللي انحطت غلط تتبدل، و«أول نسخة جاهزة» تبقى", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "نسخ إجبارية" });
  const c = await insert("centers", { area_id: area, name: "مركز النسخ الإجبارية", active: 1 });
  const e = await insert("bank_exams", { slug: "zzm", chapter: "فصل النسخ", ord: 1, title: "امتحان النسخ", info: "", minutes: 60 });
  const va = await insert("bank_versions", { exam_id: e, model: "A", kind: "mandatory", ok: 1 });
  const vb = await insert("bank_versions", { exam_id: e, model: "B", kind: "mandatory", ok: 1 });
  const vf = await insert("bank_versions", { exam_id: e, model: "F", kind: "optional", ok: 1 });
  await schedAdminAction({ action: "saveSlots", center: c, slots: [{ d: 5, t: "16:00" }, { d: 5, t: "20:30" }, { d: 5, t: "22:00" }], initData: admin });
  const sat = nextWeekday(5);
  await put("place_dates", { center_id: c, exam_id: e, day: sat, versions: JSON.stringify({ "16:00": vf, "20:30": 0, "22:00": va }) });
  const { syncVersions } = await import("../lib/schedApi.ts");
  await syncVersions(c);
  const v = JSON.parse((await find("place_dates", { center_id: c, exam_id: e }))[0].versions);
  assert.equal(v["20:30"], 0);              // اختيار صاحب البوت «أول نسخة جاهزة» يبقى
  assert.equal(v["22:00"], va);
  assert.equal(v["16:00"], vb);             // الاختيارية تبدلت بإجبارية غير عن باقي اليوم
});

test("📦 بالأسبوع: الأيام تنملى بالترتيب من البداية، والنهاية تطلع من الحساب", () => {
  // 2027-02-01 اثنين. الاثنين وقت واحد والأربعاء وقتين = 3 بالأسبوع
  const times = { "0": ["16:00"], "2": ["16:00", "18:00"] };
  const o = { start: "2027-02-01", end: "2030-01-01", weekdays: [0, 2], hour: 16, perDay: 2, settings: { ...S, gap: 30 }, times };
  const packed = buildPlan(exams(7), { ...o, pack: true });
  assert.ok(packed.ok);
  if (!packed.ok) return;
  assert.deepEqual(packed.items.map((i) => i.at), ["2027-02-01 16:00", "2027-02-03 16:00", "2027-02-03 18:00", "2027-02-08 16:00", "2027-02-10 16:00", "2027-02-10 18:00", "2027-02-15 16:00"]);
  assert.equal(packed.perWeek, 3);
  assert.equal(packed.days, 5);
  // بدون pack نفس الامتحانات تتوزع على المدة كلها
  const spread = buildPlan(exams(7), o);
  assert.ok(spread.ok && spread.items[spread.items.length - 1].at > "2028-01-01");
});

test("🗓 الجدول الخاص بالأسبوع: جدوله كامل، كم امتحان بالأسبوع وشوكت يخلص الفصل والمنهج، والتثبيت", async () => {
  await bank("الفصل الأربعون", 6, "zy1");
  await bank("الفصل الخمسون", 4, "zz1");
  await student(120);
  await put("exam_access", { user_id: 120, chapter: "الفصل الأربعون", order_id: 1, created: "1" });
  const info = await act(120, "info");
  assert.equal(info.toPlan.length, 6);
  assert.ok(info.toPlan.every((x: any) => x.chapter === "الفصل الأربعون" && x.skip === false));
  assert.equal(info.perWeekMax, (await schedSettings()).perWeek);
  const from = nextWeekday(0, 14);
  await assert.rejects(act(120, "pace", { start: "bad" }), /تاريخ البداية/);
  const { pace } = await act(120, "pace", { start: from });
  assert.equal(pace.n, 6);
  assert.equal(pace.nAll, 10);
  assert.deepEqual(pace.chapters, ["الفصل الأربعون"]);
  assert.deepEqual(pace.later, ["الفصل الخمسون"]);
  assert.deepEqual(pace.options.map((o: any) => o.k), [2, 3, 4]);
  // أكثر امتحانات بالأسبوع = يخلص أبكر، والمنهج كله بعد الفصل
  for (let i = 1; i < pace.options.length; i++) assert.ok(pace.options[i].end <= pace.options[i - 1].end);
  assert.ok(pace.options.every((o: any) => o.all > o.end));
  // الحد من الإعدادات: 3 بالأسبوع يشيل اختيار الأربعة
  const cur = await schedSettings();
  const saveWeek = (perWeek: number) => schedAdminAction({ action: "save", initData: sign(1), window: cur.window, extra: cur.extra, perDay: cur.perDay, gap: cur.gap, holidayStart: cur.holidayStart, holidayDays: cur.holidayDays, perWeek });
  await saveWeek(3);
  assert.deepEqual((await act(120, "pace", { start: from })).pace.options.map((o: any) => o.k), [2, 3]);
  const one16 = (ds: number[]) => Object.fromEntries(ds.map((d) => [String(d), ["16:00"]]));
  await assert.rejects(act(120, "preview", { start: from, weekdays: [0, 1, 2, 3], times: one16([0, 1, 2, 3]), pack: true }), /أكثر شي 3 امتحانات بالأسبوع/);
  await saveWeek(4);
  const f = { start: from, weekdays: [0, 2, 4], times: one16([0, 2, 4]), holFrom: "", holTo: "", pack: true };
  const pv = await act(120, "preview", f);
  assert.equal(pv.preview.items.length, 6);
  const done = await act(120, "confirm", f);
  assert.equal(done.needsBuild, false);
  const days = done.items.filter((i: any) => !i.optional).map((i: any) => String(i.at).slice(0, 10)).sort();
  assert.equal(days.length, 6);
  assert.equal(days[0], from);
  assert.ok(days.every((d: string) => [0, 2, 4].includes(weekdayOf(d))));
  const sc = await one("schedules", { user_id: 120 });
  assert.equal(sc!.pack, 1);
  assert.equal(sc!.end_day, days[5]);        // النهاية هي آخر امتحان
  // اشترى الفصل اللي بعده: يرتب من جديد والباقي بس الجديد
  await put("exam_access", { user_id: 120, chapter: "الفصل الخمسون", order_id: 2, created: "2" });
  const again = await act(120, "info");
  assert.equal(again.needsBuild, true);
  assert.equal(again.toPlan.length, 10);
});

test("🔁 المنقول يبدي من امتحانه المختار، والخاص يخلص ويا مكانه أو قبله، و«شوكت تريد تخلص؟» (2026-12-04)", async () => {
  await bank("الفصل الستون", 6, "zx1");
  await bank("الفصل السبعون", 3, "zx2");
  await student(121);
  await put("exam_access", { user_id: 121, chapter: "الفصل الستون", order_id: 1, created: "1" });
  await put("exam_access", { user_id: 121, chapter: "الفصل السبعون", order_id: 1, created: "1" });
  const six = (await find("bank_exams", { chapter: "الفصل الستون" })).sort((a, b) => a.ord - b.ord);
  assert.equal((await act(121, "info")).toPlan.length, 9);
  // انتقل من لوحة 1: الفصل الستون يبدي من ثالث امتحان، والسبعون خلّصه هناك
  await kvSet("moved_students", JSON.stringify({ FUX: { uid: 121, at: "x", by: 1, opens: { "الفصل الستون": six[2].id, "الفصل السبعون": -1 }, name: "ط" } }));
  const info = await act(121, "info");
  assert.deepEqual(info.toPlan.map((x: any) => x.exam), six.slice(2).map((e) => e.id));
  const from = nextWeekday(0, 14);
  const free = (await act(121, "pace", { start: from })).pace;
  assert.equal(free.n, 4);
  assert.equal(free.genEnd, "");
  assert.ok(free.options.every((o: any) => !o.late));
  // مكانه يخلص هاي الامتحانات بيوم بين أسرع وأبطأ اختيار: الأبطأ ينمنع
  const slow = free.options[0], fast = free.options[free.options.length - 1];
  assert.ok(fast.end < slow.end);
  const gen = addDays(slow.end, -1);
  await put("place_dates", { center_id: 0, exam_id: six[5].id, day: gen, versions: "{}" });
  const pace = (await act(121, "pace", { start: from })).pace;
  assert.equal(pace.genEnd, gen);
  assert.ok(pace.options.every((o: any) => !!o.late === o.end > gen));
  assert.equal(pace.options[0].late, true);
  assert.equal(pace.minK, Math.min(...pace.options.filter((o: any) => !o.late).map((o: any) => o.k)));
  // يوم النهاية: بعد مكانه يرفض، وأبكر من الأسرع يرفض، ويوم صحيح يختارله العدد
  assert.match((await act(121, "pace", { start: from, wish: addDays(gen, 1) })).pace.wish.msg, /يخلص يوم/);
  assert.match((await act(121, "pace", { start: from, wish: addDays(fast.end, -1) })).pace.wish.msg, /أسرع شي/);
  const ok = (await act(121, "pace", { start: from, wish: gen })).pace.wish;
  assert.equal(ok.k, pace.minK);
  // والتثبيت بعدد أقل من اللازم يرفض
  const one16 = (ds: number[]) => Object.fromEntries(ds.map((d) => [String(d), ["16:00"]]));
  await assert.rejects(act(121, "preview", { start: from, weekdays: [0, 3], times: one16([0, 3]), holFrom: "", holTo: "", pack: true }), /على الأقل/);
  await sqlRun("DELETE FROM place_dates WHERE center_id = 0 AND exam_id = ?", six[5].id);
  await kvSet("moved_students", "{}");
});

test("🏫 الجدول الخاص للحضوري على تواريخ مركزه: امتحان بكل يوم، «➕ امتحان ثاني»، العطلة ثابتة، والفترة المقفولة (2026-12-04)", async () => {
  const admin = sign(1);
  const area = await insert("areas", { gov: "بغداد", name: "زيونة" });
  const c = await insert("centers", { area_id: area, name: "أثر" });
  // المركز: سبت (5) وثلاثاء (1)، وكل يوم بيه 3 أوقات
  await schedAdminAction({ action: "saveSlots", center: c, initData: admin, slots: [5, 1].flatMap((d) => ["08:00", "12:00", "17:00"].map((t) => ({ d, t }))) });
  await bank("الفصل الثمانون", 5, "zw1");
  await student(130, "حضوري");
  await put("students", { ...(await find("students", { user_id: 130 }))[0], center_id: c });
  await put("exam_access", { user_id: 130, chapter: "الفصل الثمانون", order_id: 1, created: "1" });
  const ex = (await find("bank_exams", { chapter: "الفصل الثمانون" })).sort((a, b) => a.ord - b.ord).map((e) => e.id as number);
  const info = await act(130, "info");
  assert.ok(info.startDays.length > 0 && info.startDays.every((d: string) => [5, 1].includes(weekdayOf(d))));
  const start = info.startDays.find((d: string) => weekdayOf(d) === 5 && d >= addDays(todayStr(), 21))!;
  const usual = { "5": "08:00", "1": "12:00" };
  const days = (t: any) => t.rows.filter((r: any) => r.exams?.length).map((r: any) => r.day);
  // وقت ناقص، ويوم بداية مو من أيام المركز: يرفض
  await assert.rejects(act(130, "table", { start, usual: { "5": "08:00" } }), /وقتك ليوم الثلاثاء/);
  await assert.rejects(act(130, "table", { start: addDays(start, 1), usual }), /تواريخ مركزك/);
  // امتحان بكل تاريخ من تواريخ المركز بالترتيب وبوقته المعتاد، وبلا يوم فارغ
  const t1 = (await act(130, "table", { start, usual })).table;
  assert.equal(t1.n, 5);
  assert.deepEqual(days(t1), [start, addDays(start, 3), addDays(start, 7), addDays(start, 10), addDays(start, 14)]);
  assert.deepEqual(t1.rows.flatMap((r: any) => r.exams.map((e: any) => e.exam)), ex);
  assert.deepEqual(t1.rows.map((r: any) => r.exams[0].at.slice(11)), ["08:00", "12:00", "08:00", "12:00", "08:00"]);
  assert.equal(t1.end, addDays(start, 14));
  // أول يوم يشيل امتحان ثاني بوقت بعد نهاية الأول (60 دقيقة + الفاصل)، وآخر يوم لا (ماكو امتحان وراه)
  assert.deepEqual(t1.rows[0].add, ["12:00", "17:00"]);
  assert.deepEqual(t1.rows[4].add, []);
  // ➕ امتحان ثاني بأول يوم الساعة 5 (مو ورا الأول مباشرة): اللي وراه يصعد، والترتيب نفسه
  const extra = { [start]: ["17:00"] };
  const t2 = (await act(130, "table", { start, usual, extra })).table;
  assert.deepEqual(t2.rows[0].exams.map((e: any) => [e.exam, e.at.slice(11), e.extra]), [[ex[0], "08:00", false], [ex[1], "17:00", true]]);
  assert.deepEqual(days(t2), [start, addDays(start, 3), addDays(start, 7), addDays(start, 10)]);
  assert.deepEqual(t2.rows.flatMap((r: any) => r.exams.map((e: any) => e.exam)), ex);
  assert.equal(t2.end, addDays(start, 10));
  assert.deepEqual(t2.extra, extra);
  // وقت ثاني قبل ما يخلص الأول: يرفض
  await assert.rejects(act(130, "table", { start, usual, extra: { [start]: ["08:00"] } }), /بعده ما خالص/);
  // 🏖 عطلة المركز بنص الجدول: تواريخها تنعبر وتطلع كسطر. يقصّرها بس، ما يطولها
  const cur = await schedSettings();
  const hs = addDays(start, 2), he = addDays(start, 11);
  await kvSet("sched_settings", JSON.stringify({ ...cur, holidayStart: hs, holidayDays: 10 }));
  const t3 = (await act(130, "table", { start, usual })).table;
  assert.deepEqual(days(t3).slice(0, 2), [start, addDays(start, 14)]);
  assert.deepEqual(t3.rows.filter((r: any) => r.block).map((r: any) => [r.block, r.from, r.to]), [["hol", hs, he]]);
  // 🏖 ثابتة (2026-12-07): التقصير اللي يدزه الطالب ينهمل
  const t4 = (await act(130, "table", { start, usual, holFrom: addDays(hs, 5), holTo: he })).table;
  assert.deepEqual(days(t4), days(t3));
  await kvSet("sched_settings", JSON.stringify(cur));
  // 🔒 الفترة المقفولة لهذا المركز: ما يمتحن بيها
  const saved = await schedAdminAction({ action: "saveClosed", center: c, from: addDays(start, 3), to: addDays(start, 7), initData: admin }) as any;
  assert.deepEqual(saved.closed, { from: addDays(start, 3), to: addDays(start, 7) });
  const t5 = (await act(130, "table", { start, usual })).table;
  assert.deepEqual(days(t5).slice(0, 2), [start, addDays(start, 10)]);
  assert.deepEqual(t5.rows.filter((r: any) => r.block).map((r: any) => r.block), ["closed"]);
  await schedAdminAction({ action: "saveClosed", center: c, from: "", to: "", initData: admin });
  await kvSet("sched_settings", JSON.stringify(cur));
  // 🏫 مركزه يخلص هاي الامتحانات قبل ما يخلص هو بامتحان باليوم: ما ينثبت إلا يضيف امتحان ثاني
  await put("place_dates", { center_id: c, exam_id: ex[4], day: addDays(start, 10), versions: "{}" });
  const late = (await act(130, "table", { start, usual })).table;
  assert.equal(late.over, true);
  assert.equal(late.canConfirm, false);
  assert.equal(late.rows.find((r: any) => r.day === addDays(start, 14)).late, true);
  await assert.rejects(act(130, "tableConfirm", { start, usual }), /خلي امتحان ثاني/);
  const okT = (await act(130, "table", { start, usual, extra })).table;
  assert.equal(okT.over, false);
  // التثبيت: نفس المواعيد تنحفظ، وجدوله خاص
  const done = await act(130, "tableConfirm", { start, usual, extra });
  assert.equal(done.needsBuild, false);
  const ats = done.items.filter((i: any) => !i.optional && i.state !== "notbought").map((i: any) => String(i.at)).sort();
  assert.deepEqual(ats, [`${start} 08:00`, `${start} 17:00`, `${addDays(start, 3)} 12:00`, `${addDays(start, 7)} 08:00`, `${addDays(start, 10)} 12:00`]);
  assert.equal((await one("schedules", { user_id: 130 }))!.mode, "private");
  await sqlRun("DELETE FROM place_dates WHERE center_id = ?", c);
});

test("💻 الحضوري يحول امتحان مؤشر «يمكن تحويله إلكتروني» ويمتحنه من بيته، والإدارة تحول أي امتحان (2026-12-05)", async () => {
  const admin = sign(1);
  const wait = (info: any) => info.items.filter((i: any) => !i.optional && i.status === "waiting" && i.state !== "notbought").sort((p: any, q: any) => String(p.at).localeCompare(String(q.at)));
  const items = wait(await act(130, "info"));
  assert.ok(items.length >= 2 && items.every((i: any) => !i.turn), "الأصل: ولا امتحان يتحول من الطالب");
  const it = items[items.length - 1], other = items[items.length - 2];
  await assert.rejects(act(130, "goOnline", { item: it.id }), /ما يتحول إلكتروني/);
  await examAction({ action: "onlineOk", id: it.exam, on: true, initData: admin });
  assert.deepEqual(wait(await act(130, "info")).filter((i: any) => i.turn).map((i: any) => [i.id, i.turn]), [[it.id, "online"]]);
  // يحوله: يصير إلكتروني من بيته بنفس موعده، وما ينحسب عليه حضور بالمركز
  const r = await act(130, "goOnline", { item: it.id });
  assert.match(r.notice, /إلكتروني/);
  const mine = r.items.find((i: any) => i.id === it.id);
  assert.ok(mine.away && mine.turn === "center" && mine.at === it.at && mine.state === "locked");
  assert.equal((await one("sched_items", { id: it.id }))!.catch_place, "online");
  // يرجعه لمركزه
  const back = await act(130, "goCenter", { item: it.id });
  assert.ok(!back.items.find((i: any) => i.id === it.id).away);
  // الإدارة تحول أي امتحان، حتى اللي مو مؤشر، والطالب ما يگدر يرجعه
  const v: any = await studentAction({ action: "examPlace", id: 130, item: other.id, online: true, initData: admin });
  assert.match(v.notice, /إلكتروني من بيته/);
  assert.ok(v.sched.items.find((i: any) => i.id === other.id).away);
  await assert.rejects(act(130, "goCenter", { item: other.id }), /ما يتحول إلكتروني/);
  await assert.rejects(studentAction({ action: "examPlace", id: 130, item: other.id, online: true, initData: admin }) as Promise<any>, /إلكتروني أصلاً/);
  const v2: any = await studentAction({ action: "examPlace", id: 130, item: other.id, online: false, initData: admin });
  assert.ok(!v2.sched.items.find((i: any) => i.id === other.id).away);
  // الإلكتروني ما إله هذا الزر
  await assert.rejects(act(102, "goOnline", { item: 1 }), /للطالب الحضوري/);
  await examAction({ action: "onlineOk", id: it.exam, on: false, initData: admin });
});

test("⏳ ماكو تنبيه قبل الامتحان. قبل ما تخلص السماحية بـ5 دقايق: تنبيه وحدة للي ما فتح الأسئلة، والحضوري والمستقيل ما يوصلهم", async () => {
  const { notifyGrace, notifyStarted } = await import("../lib/examRoom.ts");
  const { cronKey } = await import("../lib/webAuth.ts");
  const { addMinutes } = await import("../lib/scheduleRules.ts");
  const { DEFAULT_SETTINGS } = await import("../lib/scheduleRules.ts");
  const s = { ...DEFAULT_SETTINGS, window: 15 };
  await assert.rejects(notifyGrace("bad", s), (x: any) => x.status === 401);
  const e = (await find("bank_exams", { slug: "room" }))[0];
  await student(94); await student(95, "حضوري"); await student(96); await student(97);
  await (await import("../lib/withdrawn.ts")).setWithdrawn(97, true);
  // بعد 8 دقايق: ولا شي
  await insert("sched_items", { user_id: 96, exam_id: e.id, at: addMinutes(stamp(), 8), status: "waiting" });
  const near = await insert("sched_items", { user_id: 94, exam_id: e.id, at: addMinutes(stamp(), -11), status: "waiting" });
  await insert("sched_items", { user_id: 95, exam_id: e.id, at: addMinutes(stamp(), -11), status: "waiting" });
  await insert("sched_items", { user_id: 97, exam_id: e.id, at: addMinutes(stamp(), -11), status: "waiting" });
  calls.length = 0;
  await notifyStarted(cronKey(), s);
  let to = calls.filter((c) => c.method === "sendMessage").map((c) => Number(c.p.chat_id));
  assert.ok(to.includes(94) && !to.includes(95) && !to.includes(96) && !to.includes(97), JSON.stringify(to));
  calls.length = 0;
  const r = await notifyGrace(cronKey(), s);
  to = calls.filter((c) => c.method === "sendMessage").map((c) => Number(c.p.chat_id));
  assert.ok(to.includes(94) && !to.includes(95) && !to.includes(96) && !to.includes(97), JSON.stringify(to));
  assert.match(calls.find((c) => Number(c.p.chat_id) === 94)!.p.text, /باقي 5 دقايق وتنسد أسئلة امتحانك/);
  assert.ok(r.due >= 1);
  calls.length = 0;
  await notifyGrace(cronKey(), s);
  assert.ok(!calls.some((c) => Number(c.p.chat_id) === 94), "مرة وحدة");
  assert.ok((await find("sched_items", { id: near }))[0].reminded);
  // فتح الأسئلة: ما يوصله
  const opened = await insert("sched_items", { user_id: 96, exam_id: e.id, at: addMinutes(stamp(), -12), status: "started", notified: stamp() });
  calls.length = 0;
  await notifyGrace(cronKey(), s);
  assert.ok(!calls.some((c) => Number(c.p.chat_id) === 96));
  void opened;
});

test("⏳ عداد «بعد له»: يحسب من وقت بغداد بالساعات (مو بالأيام)، وأقل من ساعة بالدقايق، ومن يجي الموعد يختفي", () => {
  const at = "2026-12-10 08:00"; // 05:00 بالتوقيت العالمي
  const base = Date.parse("2026-12-10T05:00:00Z");
  assert.deepEqual(leftParts(at, base - (15 * 3600 + 20 * 60 + 5) * 1000), { h: 15, m: 20, s: 5 });
  assert.deepEqual(leftParts(at, base - 100 * 3600 * 1000), { h: 100, m: 0, s: 0 });
  assert.deepEqual(leftParts(at, base - 1500), { h: 0, m: 0, s: 1 });
  assert.equal(leftParts(at, base), null);
  assert.equal(leftParts(at, base + 60_000), null);
  assert.equal(leftParts("", base), null);
  assert.deepEqual(leftText({ h: 15, m: 20, s: 5 }), { big: "15 ساعة", small: "و 20 دقيقة و 05 ثانية" });
  assert.deepEqual(leftText({ h: 100, m: 0, s: 0 }), { big: "100 ساعة", small: "و 00 دقيقة و 00 ثانية" });
  assert.equal(leftText({ h: 1, m: 0, s: 0 }).big, "ساعة");
  assert.equal(leftText({ h: 2, m: 0, s: 0 }).big, "ساعتين");
  assert.equal(leftText({ h: 3, m: 0, s: 0 }).big, "3 ساعات");
  assert.deepEqual(leftText({ h: 0, m: 12, s: 7 }), { big: "12 دقيقة", small: "و 07 ثانية" });
  assert.equal(leftText({ h: 0, m: 5, s: 0 }).big, "5 دقايق");
});

test("🚀 سيطرة التسريع: «انتبه» للطالب بس، وإذا ما وصل يطلع ويصير ويا الطلاب ويعيد وياهم، والاستثناء يرجعه (2026-12-05)", async () => {
  const admin = sign(1);
  const A = await import("../lib/accel.ts");
  const { checkpointsAction } = await import("../lib/checkpoints.ts");
  const { remove } = await import("../lib/db.ts");
  const CH = "الفصل العاشر";
  await bank(CH, 4, "ch10");
  const ex = (await find("bank_exams", { chapter: CH })).sort((a, b) => a.ord - b.ord).map((e) => e.id as number);
  await student(240);
  await put("exam_access", { user_id: 240, chapter: CH, order_id: 1, created: "1" });
  // مكانه (الإلكتروني): كل يوم الساعة 16:00، وامتحانات الفصل بعد شهر
  const old = await one("place_slots", { center_id: 0 });
  await put("place_slots", { center_id: 0, slots: JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, t: "16:00" }))) });
  for (const [k, e] of ex.entries()) await put("place_dates", { center_id: 0, exam_id: e, day: addDays(todayStr(), 30 + k), versions: "{}" });
  // جدوله الخاص سابق مكانه: امتحانين مصححات (90 و80) وامتحانين جايات
  await put("schedules", { user_id: 240, mode: "private", center_id: null, start_day: addDays(todayStr(), -3), end_day: addDays(todayStr(), 3), weekdays: "[0,1,2,3,4,5,6]", hour: 16, created: "1" });
  const mk = (e: number, day: number, total: number | null) => insert("sched_items", { user_id: 240, exam_id: e, at: `${addDays(todayStr(), day)} 16:00`, status: total === null ? "waiting" : "done", ...(total === null ? {} : { total, graded_at: "x", submitted_at: "x" }) });
  await mk(ex[0], -3, 90); await mk(ex[1], -2, 80);
  const third = await mk(ex[2], 2, null); await mk(ex[3], 3, null);
  // مثل السيطرة العادية: قبل ما يحط شي، جوه كل امتحان يگول له كم امتحان تشمل (الرابع: 4 = من 400)
  const before: any = await A.accelExams();
  assert.deepEqual(ex.map((e) => [before[String(e)].count, before[String(e)].min]), [[1, null], [2, null], [3, null], [4, null]]);
  // سيطرة تسريع جوه الامتحان الثاني (امتحنهن قبل ما تنحط): ما تنحسب عليه
  await checkpointsAction({ action: "accelSave", exam: ex[1], min: 200, initData: admin });
  assert.equal(await A.runAccel(240), null, "اللي خلصها قبل ما تنحط ما تنحسب عليه");
  assert.match((await checkpointsAction({ action: "accelDel", exam: ex[1], initData: admin }) as any).notice, /انحذفت/);
  // يحطها جوه الامتحان الثالث: تشمل 3 امتحانات، لازم 250 من 300
  await assert.rejects(checkpointsAction({ action: "accelSave", exam: ex[2], min: 301, initData: admin }), /من 1 إلى 300/);
  const saved: any = await checkpointsAction({ action: "accelSave", exam: ex[2], min: 250, initData: admin });
  assert.match(saved.notice, /3 امتحانات لازم 250 من 300/);
  // «كل بداية سطر من جديد»: الرابع صار يشمل امتحان واحد بس
  assert.deepEqual([saved.accel.exams[String(ex[2])].min, saved.accel.exams[String(ex[2])].count, saved.accel.exams[String(ex[3])].count], [250, 3, 1]);
  await kvSet("accel_rules", JSON.stringify({ [String(ex[2])]: { min: 250, since: "" } }));
  const view: any = await A.accelView();
  assert.deepEqual(view.fast.filter((f: any) => f.uid === 240).map((f: any) => [f.cp.sum, f.cp.done, f.cp.of, f.cp.min, f.cp.max]), [[170, 2, 3, 250, 300]]);
  // باقي له امتحان واحد ومجموعه 170: «انتبه، لازم تجيب 80»، مرة وحدة
  assert.equal(await A.runAccel(240), "warned");
  assert.equal(await A.runAccel(240), null);
  assert.equal(await A.accelLocked(240), false);
  // جاب 70: المجموع 240، ما وصل 250 ← يطلع
  await update("sched_items", { id: third }, { status: "done", total: 70, graded_at: "x", submitted_at: "x", at: `${addDays(todayStr(), -1)} 16:00` });
  assert.equal(await A.runAccel(240), "out");
  assert.equal(await A.accelLocked(240), true);
  assert.equal((await one("schedules", { user_id: 240 }))!.mode, "general");
  const items = await find("sched_items", { user_id: 240 });
  // درجاته القديمة باقية، والثلاثة اللي سبق بيهن يعيدهن ويا الطلاب بتاريخ مكانه، والرابع صار بتاريخ مكانه
  assert.deepEqual(items.filter((i) => i.status === "done").map((i) => i.total).sort(), [70, 80, 90]);
  const rejoin = items.filter((i) => i.fixed === "rejoin").sort((a, b) => String(a.at).localeCompare(String(b.at)));
  assert.deepEqual(rejoin.map((i) => [i.exam_id, i.at, i.status]), [0, 1, 2].map((k) => [ex[k], `${addDays(todayStr(), 30 + k)} 16:00`, "waiting"]));
  assert.ok(rejoin.every((i) => i.retake_of));
  assert.deepEqual(items.filter((i) => i.exam_id === ex[3]).map((i) => [i.at, i.status]), [[`${addDays(todayStr(), 33)} 16:00`, "waiting"]]);
  // الجدول الخاص مقفول عليه
  await assert.rejects(act(240, "confirm", form()), /نظام التسريع/);
  const v2: any = await A.accelView();
  assert.ok(v2.outs.some((o: any) => o.uid === 240) && !v2.fast.some((f: any) => f.uid === 240));
  // ↩️ الاستثناء من ملفه: السيطرة تنحسب معبورة (مو الحساب يبدي من جديد)، الإعادات تنشال، وجدوله الخاص يرجع ويكمل من مكانه
  const back: any = await studentAction({ action: "accelBack", id: 240, initData: admin });
  assert.match(back.notice, /يكمل جدوله الخاص من مكانه: رجع 1 موعد/);
  assert.equal(await A.accelLocked(240), false);
  const after = await find("sched_items", { user_id: 240 });
  assert.equal(after.filter((i) => i.fixed === "rejoin").length, 0);
  assert.equal((await one("schedules", { user_id: 240 }))!.mode, "private");
  assert.deepEqual(after.filter((i) => i.status === "waiting").map((i) => [i.exam_id, i.at]), [[ex[3], `${addDays(todayStr(), 3)} 16:00`]]);
  assert.deepEqual(after.filter((i) => i.status === "done").map((i) => i.total).sort(), [70, 80, 90]);
  assert.equal(await A.runAccel(240), null, "السيطرة اللي طلع عليها عبرها بالسماحية، فما يطلع عليها مرة ثانية");
  assert.equal(await A.accelLocked(240), false);
  // تنظيف
  await kvSet("accel_rules", "{}");
  await remove("place_dates", { center_id: 0 }, { where: (r) => ex.includes(r.exam_id as number) });
  if (old) await put("place_slots", old); else await remove("place_slots", { center_id: 0 });
});

test("📅 التعويض: يلحگ جماعته لو يبقى خاص، والعدد اللي يلحگ بيه ينحسب وحده", async () => {
  const { seqPlan, seqNeed } = await import("../lib/schedApi.ts");
  // جماعته: امتحان كل أسبوع يوم الاثنين، من 2027-01-04. هو يبدي 2027-02-01 (فاته 4)
  const seq = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, group: addDays("2027-01-04", i * 7) }));
  const ok = () => true;
  // امتحان بالأسبوع ما يلحگ، اثنين بالأسبوع يلحگ
  assert.equal(seqNeed(seq, [0, 1, 2, 3, 4, 5], "2027-02-01", null, ok), 3);
  const two = seqPlan(seq, { days: [1, 3, 5], timeOf: () => "17:00" }, "2027-02-01", null, ok, true);
  assert.ok(two.joinAt !== null && two.done);
  assert.ok(two.items.length < 8 && two.items.length >= 4);
  assert.ok(seq[two.joinAt!].group! > two.items[two.items.length - 1].at.slice(0, 10), "يلحگهم بعد آخر امتحان خاص");
  // يومين ورا بعض عادي
  const near = seqPlan(seq, { days: [1, 2], timeOf: () => "17:00" }, "2027-02-01", null, ok, false);
  assert.equal(near.items.length, 8);
  assert.equal(near.items[0].at, "2027-02-02 17:00");
  assert.equal(near.items[1].at, "2027-02-03 17:00");
  // خاص لحد نهاية الفصل: كلها خاص
  const priv = seqPlan(seq, { days: [1, 3], timeOf: (wd) => (wd === 1 ? "10:00" : "19:00") }, "2027-02-01", null, ok, false);
  assert.equal(priv.items.length, 8);
  assert.equal(priv.joinAt, null);
  assert.equal(priv.items[1].at, "2027-02-04 19:00");   // كل يوم بوقته
  // جماعته خلصوا الفصل: ما يلحگهم بأي عدد
  const gone = seq.map((x) => ({ ...x, group: addDays(x.group!, -60) }));
  assert.equal(seqNeed(gone, [0, 1, 2, 3, 4, 5], "2027-02-01", null, ok), null);
  // من يبدي الفصل الجاي: الباقي يخف لامتحان واحد بالأسبوع
  const slow = seqPlan(gone, { days: [0, 2, 4], timeOf: () => "17:00" }, "2027-02-01", "2027-02-08", ok, false);
  assert.equal(slow.items.filter((x) => x.at < "2027-02-08").length, 3);
  const after = slow.items.filter((x) => x.at >= "2027-02-08").map((x) => x.at.slice(0, 10));
  assert.ok(after.every((d, i) => i === 0 || d === addDays(after[i - 1], 7)), "أسبوعي");
});
