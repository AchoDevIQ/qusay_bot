// 🚀 الفصل الرابع قبل نصف السنة: المراجعات إجبارية، وبس اللي يبدي الفصل الرابع مبكر يختار ويا المراجعات لو بدونها
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-early-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as unknown as typeof fetch;

const { myExamAction, schedAdminAction } = await import("../lib/schedApi.ts");
const { homeToken } = await import("../lib/webAuth.ts");
const { addDays } = await import("../lib/scheduleRules.ts");
const { initDb, find, insert, kvGet, kvSet, put } = await import("../lib/db.ts");
const { todayStr } = await import("../lib/util.ts");
const { outOf } = await import("../lib/graderPay.ts");
await initDb();

const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const act = (uid: number, action: string, extra: object = {}) => myExamAction({ token: homeToken(uid), pf: "ios", device: "dev-" + String(uid).padStart(14, "0"), action, ...extra }) as Promise<any>;
const student = (uid: number, exam = "إلكتروني") => put("students", { user_id: uid, username: "", gender: "بنين", name: `طالب ${uid}`, curr: "عربي", grade: "السادس العلمي", gov: "البصرة", side: "", area: "ع", phone1: "07701234567", phone2: "07801234567", exam, created: "2026-01-01 10:00" });
const T = (n: number) => addDays(todayStr(), n);
const ALL = { "0": "16:00", "1": "16:00", "2": "16:00", "3": "16:00", "4": "16:00", "5": "16:00", "6": "16:00" };
const join = async (uid: number, chapters: string[]) => {
  await student(uid);
  for (const ch of chapters) await put("exam_access", { user_id: uid, chapter: ch, order_id: 1, created: "1" });
  await put("schedules", { user_id: uid, mode: "general", center_id: 0, picks: JSON.stringify(ALL), created: "1" });
};
const exam = async (slug: string, chapter: string, ord: number, day: string) => {
  const id = await insert("bank_exams", { slug, chapter, ord, title: `${chapter} ${ord}`, info: "", minutes: 60 });
  await insert("bank_versions", { exam_id: id, model: "A", kind: "mandatory", ok: 1 });
  await put("place_dates", { center_id: 0, exam_id: id, day, versions: "{}" });
  return id as number;
};

// المكان الإلكتروني يمتحن كل يوم الساعة 4. الفصل الثالث باچر وعگبه، والمراجعة (فاينل الأول ويا الفصل الثالث) بعدها،
// وعطلة نصف السنة من بعد شهر، والفصل الرابع ورا العطلة
await put("place_slots", { center_id: 0, slots: JSON.stringify([0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, t: "16:00" }))) });
const c3 = [await exam("c3", "الفصل الثالث", 1, T(1)), await exam("c3", "الفصل الثالث", 2, T(2))];
const review = await exam("c1", "الفصل الأول", 9, T(3));
await kvSet("exam_with_chapter", JSON.stringify({ [review]: "الفصل الثالث" }));
const c4 = [await exam("c4", "الفصل الرابع", 1, T(50)), await exam("c4", "الفصل الرابع", 2, T(51)), await exam("c4", "الفصل الرابع", 3, T(52))];
const settings = { holidayStart: T(30), holidayDays: 15, holidayNote: "عطلة نصف السنة" };
await kvSet("sched_settings", JSON.stringify({ ...settings, earlyOpen: false }));
const atOf = async (uid: number, id: number) => (await find("sched_items", { user_id: uid, exam_id: id })).filter((i) => i.status === "waiting").map((i) => String(i.at));

test("مسدود بالأصل: ولا طالب يطلعله الخيار لحد ما صاحب البوت يفتحه", async () => {
  await join(500, ["الفصل الثالث", "الفصل الرابع"]);
  assert.equal((await act(500, "info")).early, null);
  await assert.rejects(act(500, "earlyStart", { with: true }), /مو مفتوح/);
});

test("ينفتح: يطلع بس للمشتري الفصل الرابع، ويا المراجعات ومواعيدها، والمراجعات إجبارية على الباقين", async () => {
  await kvSet("sched_settings", JSON.stringify({ ...settings, earlyOpen: true }));
  const j = await act(500, "info");
  assert.ok(j.early?.offer);
  assert.equal(j.early.offer.chapter, "الفصل الرابع");
  assert.equal(j.early.offer.count, 3);
  assert.deepEqual(j.early.offer.reviews.map((r: any) => r.at), [`${T(3)} 16:00`]);
  // ويا المراجعات: يوم الفصل الثالث ويوم المراجعة ينعبرون، امتحان واحد باليوم
  assert.equal(j.early.offer.withPlan.first, `${T(4)} 16:00`);
  assert.equal(j.early.offer.withPlan.last, `${T(6)} 16:00`);
  assert.equal(j.early.offer.withPlan.before, 3);
  // بدونها: يوم المراجعة يصير للفصل الرابع
  assert.equal(j.early.offer.withoutPlan.first, `${T(3)} 16:00`);
  // اللي ما مشتري الفصل الرابع: ما يطلعله شي، ومراجعته بمكانها
  await join(501, ["الفصل الثالث"]);
  const j1 = await act(501, "info");
  assert.equal(j1.early, null);
  assert.deepEqual(await atOf(501, review), [`${T(3)} 16:00`]);
  // الطالب الإلكتروني ما يمتحن بالمركز
  await assert.rejects(act(500, "earlyStart", { with: true, mode: "ipad", kit: true }), /لطالب المركز بس/);
});

test("بدون المراجعات: الفصل الرابع ينحط من باچر بالأيام الفاضية، والمراجعة تنشال (مو غياب)، وجماعته ما يتغيرون", async () => {
  const r = await act(500, "earlyStart", { with: false, mode: "online" });
  assert.match(r.notice, /انثبت: 3 امتحان/);
  assert.deepEqual(await atOf(500, c4[0]), [`${T(3)} 16:00`]);
  assert.deepEqual(await atOf(500, c4[2]), [`${T(5)} 16:00`]);
  const items = await find("sched_items", { user_id: 500, kind: "early" });
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => Number(i.fixed) === 1 && i.catch_place === "online"));
  assert.ok(outOf(items[0]), "ورقته تروح لمصححين الاستثناء");
  const skipped = await find("sched_items", { user_id: 500, exam_id: review });
  assert.deepEqual(skipped.map((i) => i.status), ["skipped"]);
  // بجدوله: الفصل الرابع بمواعيده الجديدة، والمراجعة مو موجودة، والفصل الثالث مثل ما هو
  const info = await act(500, "info");
  assert.ok(!info.items.some((i: any) => i.exam === review));
  assert.ok(info.items.some((i: any) => i.exam === c3[0] && i.at === `${T(1)} 16:00`));
  assert.ok(!info.items.some((i: any) => i.exam === c4[0] && i.at.startsWith(T(50))), "موعد جماعته القديم انشال");
  assert.ok(info.early.chosen && info.early.chosen.with === false);
  // طالب ثاني ما تغير شي بجدوله
  assert.deepEqual(await atOf(501, review), [`${T(3)} 16:00`]);
  // لصاحب البوت: يطلع اسمه بصفحة الجدول
  const page: any = await schedAdminAction({ action: "list", center: 0, initData: sign(1) });
  assert.equal(page.early.length, 1);
  assert.equal(page.early[0].with, false);
});

test("يرجع ويا جماعته قبل أول امتحان: الفصل الرابع يرجع ورا العطلة والمراجعة ترجع، وبعدها يختار ويا المراجعات", async () => {
  const u = await act(500, "earlyUndo");
  assert.match(u.notice, /رجعت ويا جماعتك/);
  assert.equal((await find("sched_items", { user_id: 500, kind: "early" })).length, 0);
  assert.deepEqual(await atOf(500, review), [`${T(3)} 16:00`]);
  assert.deepEqual(await atOf(500, c4[0]), [`${T(50)} 16:00`]);
  assert.ok(u.early.offer, "يرجع يطلعله الخيار");
  const r = await act(500, "earlyStart", { with: true, mode: "online" });
  assert.match(r.notice, /انثبت/);
  assert.deepEqual(await atOf(500, review), [`${T(3)} 16:00`], "المراجعة بمكانها");
  assert.deepEqual(await atOf(500, c4[0]), [`${T(4)} 16:00`]);
  assert.deepEqual(await atOf(500, c4[2]), [`${T(6)} 16:00`]);
  // مرة وحدة بس
  await assert.rejects(act(500, "earlyStart", { with: true }), /مو مفتوح/);
});

test("بعد ما بدا أول امتحان ما يگدر يرجع، والإدارة تحفظ الخيار", async () => {
  await put("sched_items", { ...(await find("sched_items", { user_id: 500, exam_id: c4[0], kind: "early" }))[0], at: `${T(-1)} 16:00`, status: "missed" });
  await assert.rejects(act(500, "earlyUndo"), /ما يصير ترجع/);
  assert.equal((await act(500, "info")).early, null);
  const saved: any = await schedAdminAction({ action: "save", window: 15, extra: 15, perDay: 2, gap: 30, holidayStart: settings.holidayStart, holidayDays: 15, earlyOpen: false, initData: sign(1) });
  assert.equal(saved.earlyOpen, false);
  assert.equal(JSON.parse(await kvGet("sched_settings") ?? "{}").earlyOpen, false);
});

// ---------- ⏩ قدّم امتحانات الفصل الجاي (2026-12-05)
const { weekdayOf } = await import("../lib/scheduleRules.ts");
const { update, one } = await import("../lib/db.ts");
const wd = (n: number) => String(weekdayOf(T(n)));

test("⏩ التقديم: طالب ويا الطلاب يقدم امتحانات الفصل اللي جماعته ما بدوه، حتى امتحان واحد بالأسبوع، وفصله الحالي ما ينلمس", async () => {
  await join(510, ["الفصل الثالث", "الفصل الرابع"]);
  const info = await act(510, "info");
  assert.equal(info.early, null, "خيار نصف السنة مسدود");
  assert.equal(info.ahead.chapter, "الفصل الرابع", "الثالث يبدي باچر فما ينقدم، والرابع جماعته ما بدوه");
  assert.equal(info.ahead.exams.length, 3);
  await assert.rejects(act(510, "aheadPreview", { mode: "online", picks: {} }), /اختار يوم واحد/);
  await assert.rejects(act(510, "aheadPreview", { mode: "phone", picks: { [wd(4)]: "18:00" } }), /لطالب المركز بس/);
  // يوم المراجعة (T3 الساعة 4) بنفس الوقت ما يصير، وبوقت بعيد يصير: امتحانين بيوم واحد
  const same = await act(510, "aheadPreview", { mode: "online", picks: { [wd(3)]: "16:00" } });
  assert.equal(same.aheadPlan.items[0].at, `${T(10)} 16:00`);
  const far = await act(510, "aheadPreview", { mode: "online", picks: { [wd(3)]: "20:00" } });
  assert.equal(far.aheadPlan.items[0].at, `${T(3)} 20:00`);
  // امتحان واحد بالأسبوع
  const r = await act(510, "aheadStart", { mode: "online", picks: { [wd(4)]: "18:00" } });
  assert.match(r.notice, /3 امتحان من الفصل الرابع مقدَّم/);
  assert.deepEqual([await atOf(510, c4[0]), await atOf(510, c4[1]), await atOf(510, c4[2])], [[`${T(4)} 18:00`], [`${T(11)} 18:00`], [`${T(18)} 18:00`]]);
  const early = await find("sched_items", { user_id: 510, kind: "early" });
  assert.ok(early.length === 3 && early.every((i) => i.fixed && i.catch_place === "online"));
  assert.deepEqual([await atOf(510, c3[0]), await atOf(510, c3[1]), await atOf(510, review)], [[`${T(1)} 16:00`], [`${T(2)} 16:00`], [`${T(3)} 16:00`]], "فصله الحالي بمكانه");
  assert.equal(r.ahead, null, "فصل واحد بالمرة");
  assert.equal(r.early.chosen.ahead, true);
  // يرجعهن قبل أول موعد
  const u = await act(510, "earlyUndo");
  assert.match(u.notice, /رجعت لمواعيدها ويا الطلاب/);
  assert.deepEqual(await atOf(510, c4[0]), [`${T(50)} 16:00`]);
  assert.ok(u.ahead, "يرجع يطلعله الخيار");
});

test("⏩ التقديم: اللي ما يلحگ قبل موعد مكانه يبقى ويا الطلاب، وسيطرة التسريع تنحسب عليه وترجعه ويا الطلاب، والاستثناء يرجع مواعيده المقدَّمة", async () => {
  const A = await import("../lib/accel.ts");
  const { checkpointsAction } = await import("../lib/checkpoints.ts");
  const c5 = [await exam("c5", "الفصل الخامس", 1, T(62)), await exam("c5", "الفصل الخامس", 2, T(63)), await exam("c5", "الفصل الخامس", 3, T(64))];
  await join(511, ["الفصل الخامس"]);
  // T60 أول يوم ينفع بهذا اليوم من الأسبوع قبل T62؟ نحسبها: يوم واحد بالأسبوع يقدم كم واحد قبل مواعيد مكانهن
  const one1 = await act(511, "aheadPreview", { mode: "online", picks: { [wd(4)]: "18:00" } });
  assert.equal(one1.aheadPlan.items.length + one1.aheadPlan.stay.length, 3);
  assert.equal(one1.aheadPlan.stay.length, 0);
  // مواعيد المكان قريبة: يوم واحد بالأسبوع يلحگ اثنين، والثالث يبقى ويا الطلاب
  for (const [k, e] of c5.entries()) await put("place_dates", { center_id: 0, exam_id: e, day: T(12 + k), versions: "{}" });
  await act(511, "info");
  const one2 = await act(511, "aheadPreview", { mode: "online", picks: { [wd(4)]: "18:00" } });
  assert.deepEqual([one2.aheadPlan.items.map((x: any) => x.at), one2.aheadPlan.stay.map((x: any) => x.day)], [[`${T(4)} 18:00`, `${T(11)} 18:00`], [T(14)]]);
  // يومين بالأسبوع: الثلاثة ينقدمن
  const r = await act(511, "aheadStart", { mode: "online", picks: { [wd(4)]: "18:00", [wd(6)]: "18:00" } });
  assert.match(r.notice, /3 امتحان من الفصل الخامس مقدَّم/);
  assert.deepEqual([await atOf(511, c5[0]), await atOf(511, c5[1]), await atOf(511, c5[2])], [[`${T(4)} 18:00`], [`${T(6)} 18:00`], [`${T(11)} 18:00`]]);
  // 🚀 سيطرة تسريع بعد الأول: لازم 80 من 100. جاب 50 ← يطلع
  await checkpointsAction({ action: "accelSave", exam: c5[0], min: 80, initData: sign(1) });
  const view: any = await A.accelView();
  assert.ok(view.fast.some((f: any) => f.uid === 511), "المقدِّم مسرّع حتى لو هو ويا الطلاب");
  const first = (await find("sched_items", { user_id: 511, exam_id: c5[0] }))[0];
  await update("sched_items", { id: first.id }, { status: "done", total: 50, graded_at: "x", submitted_at: "x" });
  assert.equal(await A.runAccel(511), "out");
  assert.equal((await one("schedules", { user_id: 511 }))!.mode, "general");
  assert.equal((await find("sched_items", { user_id: 511, kind: "early", status: "waiting" })).length, 0, "المقدَّم الباقي رجع لمواعيد مكانه");
  assert.deepEqual([await atOf(511, c5[0]), await atOf(511, c5[1]), await atOf(511, c5[2])], [[`${T(12)} 16:00`], [`${T(13)} 16:00`], [`${T(14)} 16:00`]], "ويعيد الأول ويا الطلاب");
  assert.equal(await A.accelLocked(511), true, "الطالع من التسريع ما يقدم");
  // ↩️ الاستثناء: السيطرة معبورة، ومواعيده المقدَّمة ترجع
  const back = await A.accelBack(511, 1);
  assert.match(back, /امتحاناته المقدَّمة من مكانه: رجع 2 موعد/);
  assert.deepEqual([await atOf(511, c5[0]), await atOf(511, c5[1]), await atOf(511, c5[2])], [[], [`${T(6)} 18:00`], [`${T(11)} 18:00`]]);
  assert.equal((await find("sched_items", { user_id: 511, kind: "early", status: "waiting" })).length, 2);
  assert.equal(await A.runAccel(511), null);
  await kvSet("accel_rules", "{}");
});

test("👪 يوم بيه امتحانين: ولي الأمر يعرف إنه حضر واحد وغاب عن الثاني", async () => {
  const { guardianAbsentText } = await import("../lib/absences.ts");
  const plain = guardianAbsentText("علي", "الرابع 1", `${T(-1)} 16:00`);
  assert.doesNotMatch(plain, /امتحانين/);
  const two = guardianAbsentText("علي", "الرابع 1", `${T(-1)} 16:00`, { attended: ["الثالث 2"], later: [] });
  assert.match(two, /چان عنده امتحانين بهذا اليوم: حضر <b>الثالث 2<\/b>، وغاب عن <b>الرابع 1<\/b>/);
});
