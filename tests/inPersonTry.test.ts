// طالب حضوري تجريبي: امتحانه اليوم، وصاحب البوت يكتب رقمه بصفحة الحضوري فينسجل حضوره
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-try-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.FIREBASE_STORAGE_BUCKET;
const { initDb, insert, one, find } = await import("../lib/db.ts");
const { startInPersonTest } = await import("../lib/gradeApi.ts");
const { markAttendance, studentCode, verifyStudentCode, verifyPrintToken, labelHtml } = await import("../lib/inPerson.ts");
await initDb();

test("طالب حضوري تجريبي: امتحان اليوم، حضور، وليبل. وإعادتها ما تسوي طالب ثاني", async () => {
  const area = await insert("areas", { gov: "بغداد", name: "منطقة" });
  const center = await insert("centers", { area_id: area, name: "مركز التجربة", gender: "بنين" });
  const exam = await insert("bank_exams", { slug: "t1", chapter: "الفصل الأول", ord: 1, title: "امتحان", minutes: 60 });
  const vid = await insert("bank_versions", { exam_id: exam, model: "A", kind: "mandatory", ok: 1 });
  await assert.rejects(startInPersonTest(999, vid), /المركز/);
  const k = await startInPersonTest(center, vid);
  const uid = -k;
  const st = (await one("students", { user_id: uid }))!;
  assert.deepEqual([st.exam, st.center_id], ["حضوري", center]);
  assert.equal(verifyStudentCode(studentCode(uid)), uid);
  const card = await markAttendance(uid, 1);
  assert.equal(card.already, false);
  assert.equal(card.print, "label");
  assert.equal(verifyPrintToken(card.label)!.id, card.item);
  assert.match(await labelHtml(card.item), /طالب حضوري تجريبي/);
  assert.equal(await startInPersonTest(center, vid), k);
  assert.equal((await find("sched_items", { user_id: uid })).length, 1);
  assert.equal((await markAttendance(uid, 1)).already, false);
});

test("محطة طباعة البلوتوث: الليبل ينرسل بعد الحضور، ويطلع بلغة الطابعة، ورمز المحطة ما يفتح غيرها", async () => {
  const { attendAction, stationToken } = await import("../lib/inPerson.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  await assert.rejects(attendAction({ station: "1.1.bad", action: "next" }), (e: any) => e.status === 401);
  const station = stationToken(1);
  assert.equal(((await attendAction({ station, action: "next" })) as any).job, null);
  const area = await insert("areas", { gov: "بغداد", name: "منطقة 2" });
  const center = await insert("centers", { area_id: area, name: "مركز المحطة", gender: "بنين" });
  const exam = await insert("bank_exams", { slug: "t2", chapter: "الفصل الثاني", ord: 1, title: "امتحان المحطة", minutes: 60 });
  const vid = await insert("bank_versions", { exam_id: exam, model: "A", kind: "mandatory", ok: 1 });
  const k = await startInPersonTest(center, vid);
  const r: any = await attendAction({ initData: `tk:${homeToken(1)}`, action: "scan", code: String(k) });
  assert.equal(r.card.queued, true);
  assert.equal(r.card.uid, -k);
  const { job }: any = await attendAction({ station, action: "next" });
  assert.equal(job.id, r.card.item);
  const b = Buffer.from(job.b64, "base64");
  const text = b.toString("latin1");
  assert.ok(text.startsWith("SIZE 58 mm,39 mm"));
  assert.match(text, /BITMAP 8,4,56,52,0,/);
  assert.match(text, /BITMAP 8,208,56,92,0,/);
  assert.ok(text.includes(`"QI:${r.card.item}"`));
  assert.ok(text.endsWith("PRINT 1\r\n"));
  const start = text.indexOf(",0,") + 3;
  assert.ok(b.subarray(start, start + 56 * 52).some((x) => x !== 0xff), "لازم بالصورة كتابة");
  await attendAction({ station, action: "done", id: job.id });
  assert.equal(((await attendAction({ station, action: "next" })) as any).job, null);
});

test("المحطة: قراءة الكود تسجل الحضور وترجع الليبل مباشرة، حتى لو مسجل قبل، والضبط يحرك الليبل", async () => {
  const { attendAction, stationToken, studentCode } = await import("../lib/inPerson.ts");
  const station = stationToken(1);
  const area = await insert("areas", { gov: "بغداد", name: "منطقة 3" });
  const center = await insert("centers", { area_id: area, name: "مركز الكاميرا", gender: "بنين" });
  const exam = await insert("bank_exams", { slug: "t3", chapter: "الفصل الثالث", ord: 1, title: "امتحان الكاميرا", minutes: 60 });
  const vid = await insert("bank_versions", { exam_id: exam, model: "A", kind: "mandatory", ok: 1 });
  const k = await startInPersonTest(center, vid);
  const code = studentCode(-k);
  const first: any = await attendAction({ station, action: "scan", code, dx: 16, dy: -8 });
  assert.equal(first.card.already, false);
  const text = Buffer.from(first.job.b64, "base64").toString("latin1");
  assert.match(text, /BITMAP 24,0,56,52,0,/);
  assert.match(text, /QRCODE 30,50,M,7,A,0,/);
  const again: any = await attendAction({ station, action: "scan", code });
  assert.equal(again.card.already, true);
  // ما تأكد انطباعه بعد: يقدر يطبع. وبعد ما تأكد: يگول مطبوع له ليبل وما يطبع
  assert.ok(again.job.b64.length > 1000);
  await attendAction({ station, action: "printed", id: first.card.item });
  const third: any = await attendAction({ station, action: "scan", code });
  assert.equal(third.card.printed, true);
  assert.equal(third.job, null);
  assert.equal(((await attendAction({ station, action: "reprint", item: first.card.item })) as any).job.id, first.card.item);
  assert.ok(((await attendAction({ station, action: "test" })) as any).job.b64.length > 1000);
  // تطبيق جهاز SUNMI: نفس الليبل صورة PNG بعرض 384
  const png = Buffer.from(((await attendAction({ station, action: "test", format: "png", h: 39 })) as any).job.png, "base64");
  assert.equal(png.subarray(1, 4).toString("latin1"), "PNG");
  assert.equal(png.readUInt32BE(16), 384);
  // الضبط ينحفظ ويطبق على الليبلات الجاية بدون ما ينرسل كل مرة
  assert.deepEqual(((await attendAction({ station, action: "pos", dx: 8, dy: 16 })) as any).pos, { dx: 8, dy: 16 });
  const saved = Buffer.from(((await attendAction({ station, action: "reprint", item: first.card.item })) as any).job.b64, "base64").toString("latin1");
  assert.match(saved, /BITMAP 16,20,56,52,0,/);
  await attendAction({ station, action: "pos", dx: 0, dy: 0 });
  await assert.rejects(attendAction({ station, action: "scan", code: "QS:5.abc" }), /مو كيو آر طالب/);
});

test("الجاي بغير وقته: ما ينسجل، واستثناء يدخله ويطبع، ورفض ما يغير شي، والاستثناء يحتاج صلاحية", async () => {
  const { attendAction, stationToken, studentCode } = await import("../lib/inPerson.ts");
  const { put } = await import("../lib/db.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const station = stationToken(1);
  const area = await insert("areas", { gov: "بغداد", name: "منطقة 4" });
  const center = await insert("centers", { area_id: area, name: "مركز الاستثناء", gender: "بنين" });
  const exam = await insert("bank_exams", { slug: "t4", chapter: "الفصل الرابع", ord: 1, title: "امتحان الاستثناء", minutes: 60 });
  const vid = await insert("bank_versions", { exam_id: exam, model: "A", kind: "mandatory", ok: 1 });
  const k = await startInPersonTest(center, vid, true);
  const code = studentCode(-k);
  const first: any = await attendAction({ station, action: "scan", code });
  assert.equal(first.card.late, true);
  assert.equal(first.job, null);
  const item = first.card.item;
  assert.equal((await one("sched_items", { id: item }))!.status, "waiting");
  await attendAction({ station, action: "rejectLate", item });
  assert.equal((await one("sched_items", { id: item }))!.status, "waiting");
  // مساعد عنده الحضور بس: يگدر يرفض، وما يگدر يستثني
  await put("staff", { user_id: 55, name: "مساعد", perms: "attend" });
  const init = `tk:${homeToken(55)}`;
  assert.equal((await attendAction({ initData: init, action: "scan", code }) as any).card.late, true);
  await assert.rejects(attendAction({ initData: init, action: "except", item }), (e: any) => e.status === 403);
  const yes: any = await attendAction({ station, action: "except", item });
  assert.equal(yes.card.late, false);
  assert.ok(yes.job.b64.length > 1000);
  assert.equal((await one("sched_items", { id: item }))!.status, "attended");
  // بوقته: يدخل بدون سؤال
  const on = await startInPersonTest(center, vid, false);
  assert.equal(on, k);
  assert.equal(((await attendAction({ station, action: "scan", code })) as any).card.late, false);
});

test("صلاحية 🖨: ترى رابط المحطة وتطبع بس، وبدونها المحطة مرفوضة", async () => {
  const { attendAction, stationToken } = await import("../lib/inPerson.ts");
  const { put } = await import("../lib/db.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  await put("staff", { user_id: 66, name: "مساعد الطباعة", perms: "station" });
  await put("staff", { user_id: 67, name: "مساعد الحضور", perms: "attend" });
  const list: any = await attendAction({ initData: `tk:${homeToken(66)}`, action: "list" });
  assert.equal(list.full, false);
  assert.equal(list.canCam, false);
  assert.ok(list.station.token);
  assert.equal(((await attendAction({ station: list.station.token, action: "next" })) as any).job, null);
  await assert.rejects(attendAction({ initData: `tk:${homeToken(66)}`, action: "scan", code: "5" }), (e: any) => e.status === 403);
  await assert.rejects(attendAction({ station: stationToken(67), action: "next" }), (e: any) => e.status === 403);
  assert.equal(((await attendAction({ initData: `tk:${homeToken(67)}`, action: "list" })) as any).station, null);
});

test("رابط المحطة ينتهي بنهاية يوم العراق", async () => {
  const { attendAction, stationToken } = await import("../lib/inPerson.ts");
  const now = Date.now() / 1000;
  assert.equal(((await attendAction({ station: stationToken(1, now), action: "next" })) as any).job, null);
  await assert.rejects(attendAction({ station: stationToken(1, now - 86400), action: "next" }), (e: any) => e.status === 401);
  // 23:59 بالعراق (20:59 UTC) ينتهي بعد دقيقة، و00:01 يشتغل طول اليوم الجديد
  const at = (iso: string) => Date.parse(iso) / 1000;
  const exp = (iso: string) => Number(stationToken(1, at(iso)).split(".")[1]);
  assert.equal(exp("2026-11-09T20:59:00Z"), at("2026-11-09T21:00:00Z"));
  assert.equal(exp("2026-11-09T21:01:00Z"), at("2026-11-10T21:00:00Z"));
});

test("👥 4 طلاب حضوريين: كل واحد بحالته، وكوده الثابت يقرره الحضور", async () => {
  const { makeInPersonSet } = await import("../lib/gradeApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "المجموعة" });
  const c = await insert("centers", { area_id: area, name: "مركز الأربعة", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const set = await makeInPersonSet(c, v.id);
  assert.deepEqual(set.map((x) => x.kind), ["now", "now", "late", "none"]);
  const again = await makeInPersonSet(c, v.id);
  assert.deepEqual(again.map((x) => x.k), set.map((x) => x.k));   // نفس الطلاب يرجعون
  const { attendAction } = await import("../lib/inPerson.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const scan = (k: number) => attendAction({ action: "scan", code: studentCode(-k), initData: `tk:${homeToken(1)}` }) as Promise<any>;
  assert.equal((await scan(set[0].k)).card.late, false);
  assert.equal((await scan(set[2].k)).card.late, true);
  await assert.rejects(scan(set[3].k), /غير مشترك بالفصل/);
});

test("🔒 امتحان الجلسة: الكود اللي ما يطابق المركز أو الفصل أو الامتحان ينرفض بسببه", async () => {
  const { makeInPersonSet } = await import("../lib/gradeApi.ts");
  const { attendAction } = await import("../lib/inPerson.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const area = await insert("areas", { gov: "بغداد", name: "الجلسة" });
  const c = await insert("centers", { area_id: area, name: "مركز الجلسة", active: 1 });
  const other = await insert("centers", { area_id: area, name: "مركز ثاني", active: 1 });
  const [v, v2] = (await find("bank_versions", { kind: "mandatory" })).filter((x, i, all) => all.findIndex((y) => y.exam_id === x.exam_id) === i);
  const set = await makeInPersonSet(c, v.id);
  const away = await makeInPersonSet(other, v.id);
  const me = `tk:${homeToken(1)}`;
  const scan = (k: number) => attendAction({ action: "scan", code: studentCode(-k), initData: me }) as Promise<any>;
  const lock: any = await attendAction({ action: "lock", center: c, exam: v.exam_id, initData: me });
  assert.deepEqual(lock.lock, { center: c, exam: v.exam_id });
  // من مركز ثاني ومشتري: ما ينرفض، يطلع كارت استثناء (طلبه 2026-11-28)
  const aw = (await scan(away[0].k)).card;
  assert.equal(aw.late, true);
  assert.match(aw.away, /مركز ثاني/);
  await assert.rejects(scan(set[3].k), /غير مشترك/);
  assert.equal((await scan(set[0].k)).card.late, false);
  assert.equal((await scan(set[2].k)).card.late, true);
  // امتحان ثاني بالجلسة: اللي عنده امتحان v بس ينرفض
  await attendAction({ action: "lock", center: c, exam: v2.exam_id, initData: me });
  await assert.rejects(scan(set[1].k), /غير مشترك|ما إله موعد/);
  // بدون جلسة: يرجع الطبيعي
  assert.equal(((await attendAction({ action: "lock", center: 0, exam: 0, initData: me })) as any).lock, null);
  assert.equal((await scan(set[1].k)).card.late, false);
});

test("🏷 مراكز الليبل: مساعد الليبل يطبع لطلاب مراكزه بس، و✅/⏰/🚫 تسوي طالب جديد بنوعه", async () => {
  const { makeInPersonOne, inPersonTests } = await import("../lib/gradeApi.ts");
  const { attendAction, stationToken, labelCentersKey } = await import("../lib/inPerson.ts");
  const { put, kvSet } = await import("../lib/db.ts");
  const area = await insert("areas", { gov: "بغداد", name: "مراكز الليبل" });
  const mine = await insert("centers", { area_id: area, name: "مركزي", active: 1 });
  const other = await insert("centers", { area_id: area, name: "مركز غيري", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const now = await makeInPersonOne(mine, v.id, "now");
  const late = await makeInPersonOne(mine, v.id, "late");
  const none = await makeInPersonOne(mine, v.id, "none");
  assert.ok(now !== late && late !== none, "كل دوسة طالب جديد");
  const kinds = Object.fromEntries((await inPersonTests(mine, v.id)).map((x) => [x.k, x.kind]));
  assert.deepEqual([kinds[now], kinds[late], kinds[none]], ["now", "late", "none"]);
  const away = await makeInPersonOne(other, v.id, "now");
  // مساعد بصلاحية الليبل بس، ومركزه «مركزي»
  const helper = 7_070_707;
  await put("staff", { user_id: helper, name: "مساعد الليبل", perms: "station" });
  await kvSet(labelCentersKey(helper), JSON.stringify([mine]));
  const station = stationToken(helper);
  const scan = (k: number) => attendAction({ station, action: "scan", code: studentCode(-k) }) as Promise<any>;
  // من مركز برا مراكزه: كارت استثناء، والمساعد بلا صلاحية الاستثناء ما يطلعله زرّه (exc false)
  const aw = await scan(away);
  assert.equal(aw.card.late, true);
  assert.ok(aw.card.away);
  assert.equal(aw.exc, false);
  await assert.rejects(attendAction({ station, action: "except", item: aw.card.item }), /صلاحية الاستثناء/);
  assert.equal((await scan(now)).card.late, false);
  await kvSet(labelCentersKey(helper), "");
  assert.equal((await scan(away)).card.late, false);
});

test("📱 طالب حضوري تجريبي يمتحن بالآيباد: يطلع نوعه آيباد، وحضوره ما يطبع ليبل", async () => {
  const { makeInPersonOne, inPersonTests } = await import("../lib/gradeApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "آيباد" });
  const c = await insert("centers", { area_id: area, name: "مركز الآيباد", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  assert.equal((await inPersonTests(c, v.id)).find((x) => x.k === k)?.kind, "ipad");
  const card = await markAttendance(-k, 2);
  assert.equal(card.print, "ipad");
});

test("🗑 مسح طلاب التجربة الحضوريين: الحضوريين بس ينمسحون ويا امتحاناتهم", async () => {
  const { makeInPersonOne, clearInPersonTests, addTestStudent } = await import("../lib/gradeApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "مسح" });
  const c = await insert("centers", { area_id: area, name: "مركز المسح", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "now");
  const online = await addTestStudent();
  const n = await clearInPersonTests();
  assert.ok(n >= 1);
  assert.equal(await one("students", { user_id: -k }), null);
  assert.equal((await find("sched_items", { user_id: -k })).length, 0);
  assert.ok(await one("students", { user_id: -online }), "طالب التجربة الإلكتروني يبقى");
});

test("📱 الحضوري بالآيباد: بعد الحضور الأسئلة تنفتح بلا قسم", async () => {
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { openRoom } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "قسم" });
  const c = await insert("centers", { area_id: area, name: "مركز بلا قسم", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  const card = await markAttendance(-k, 2);
  const room: any = await openRoom(-k, card.item, await schedSettings(), true);
  assert.equal(room.sworn, true);
  // صور الأسئلة كاملة ما توصل للآيباد نهائياً (حتى لا تتسرب)، كل سؤال مكتوب فوگ ورقته
  assert.deepEqual(room.pages, []);
});

test("📄 ورقة فارغة: تتسلم وتاخذ صفر بلا ذكاء", async () => {
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { openRoom, submitRoom } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "فارغة" });
  const c = await insert("centers", { area_id: area, name: "مركز الفارغة", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  const card = await markAttendance(-k, 2);
  const s = await schedSettings();
  await openRoom(-k, card.item, s, true);
  await submitRoom(-k, card.item, s);
  const it = (await one("sched_items", { id: card.item }))!;
  assert.equal(it.status, "done");
  assert.ok(it.graded_at, "اتصححت وحدها");
  assert.equal(Number(it.total), 0);
});

test("🔄 امسح القدامى وسوي طلاب جدد: القدامى ينمسحون، وينسوى واحد من كل نوع", async () => {
  const { createHmac } = await import("node:crypto");
  const sign = (uid: number) => {
    const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
    const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    p.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update("1:test").digest()).update(check).digest("hex"));
    return p.toString();
  };
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { studentAction } = await import("../lib/studentApi.ts");
  const area = await insert("areas", { gov: "بغداد", name: "جدد" });
  const c = await insert("centers", { area_id: area, name: "مركز الجدد", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const old = await makeInPersonOne(c, v.id, "now");
  const r = await studentAction({ initData: sign(1), action: "tryInPersonFresh", center: c, vid: v.id }) as any;
  assert.match(r.notice, /طلاب جدد/);
  assert.deepEqual(r.tryCodes.map((x: any) => x.kind).sort(), ["ipad", "late", "none", "now"]);
  assert.ok(old > 0);
  // القدامى (بكل المراكز) انمسحوا: ما باقي غير الأربعة الجدد
  assert.equal((await find("students")).filter((x) => x.user_id < 0 && x.exam === "حضوري").length, 4);
  await assert.rejects(studentAction({ initData: sign(41), action: "tryInPersonFresh", center: c, vid: v.id }), /صلاحية|صاحب البوت/);
});

test("🏫 طالب الآيباد طلع برا صفحة الامتحان: الخبر يوصل لمسؤول مركزه، والطالب يشوف «وصل تنبيه لمسؤول المركز» بلا «غش»", async () => {
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { openRoom, examLeft } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const { kvSet } = await import("../lib/db.ts");
  const area = await insert("areas", { gov: "بغداد", name: "مدير" });
  const c = await insert("centers", { area_id: area, name: "مركز المدير", active: 1 });
  await kvSet("center_rent_cfg", JSON.stringify({ [String(c)]: { managers: [5050], price: 0 } }));
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  const card = await markAttendance(-k, 2);
  const s = await schedSettings();
  await openRoom(-k, card.item, s, true);
  const sent: { chat: number; text: string }[] = [];
  const old = globalThis.fetch;
  globalThis.fetch = (async (_u: string, init: any) => {
    try { const p = JSON.parse(init.body); sent.push({ chat: Number(p.chat_id), text: String(p.text ?? "") }); } catch { /* ملف */ }
    return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
  }) as typeof fetch;
  try { await examLeft(-k, card.item, s, "left", 0); } finally { globalThis.fetch = old; }
  assert.ok(sent.some((x) => x.chat === 5050 && /طلع برا صفحة الامتحان/.test(x.text) && /بمركزكم/.test(x.text)), "مسؤول المركز وصله");
});

test("🚪 صفحة «طلعوا من الامتحان»: الطلعة تصير سطر، «✅ تم» ينزله لورا، والطلعة الثانية ترجعه فوگ", async () => {
  const { createHmac } = await import("node:crypto");
  const sign = (uid: number) => {
    const p = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
    const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    p.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update("1:test").digest()).update(check).digest("hex"));
    return p.toString();
  };
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { openRoom, examLeft } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const { leavesAction } = await import("../lib/examLeaves.ts");
  const area = await insert("areas", { gov: "بغداد", name: "طلعة" });
  const c = await insert("centers", { area_id: area, name: "مركز الطلعة", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  const card = await markAttendance(-k, 2);
  const s = await schedSettings();
  await openRoom(-k, card.item, s, true);
  await examLeft(-k, card.item, s, "left", 0);
  await examLeft(-k, card.item, s, "back", 12);
  let r: any = await leavesAction({ initData: sign(1), action: "list" });
  const row = r.open.find((x: any) => x.item === card.item);
  // ❓ السؤال الآلي «ليش طلعت من الامتحان؟» انحسب عليه أول ما طلع، وللبنية «طلعتي»
  const { whyQuestion, askWhy, leaveAck, LEAVE_ACK } = await import("../lib/examLeaves.ts");
  assert.equal(row.asked, true, "انسأل");
  assert.equal(await askWhy({ id: card.item, user_id: -k }, "س"), true, "كل مرة يطلع توصله الرسالة");
  assert.deepEqual([whyQuestion("بنين"), whyQuestion("بنات"), whyQuestion("أنثى")], ["ليش طلعت من الامتحان؟", "ليش طلعتي من الامتحان؟", "ليش طلعتي من الامتحان؟"]);
  assert.ok(row && row.ipad && row.away === 12 && /مركز الطلعة/.test(row.center));
  r = await leavesAction({ initData: sign(1), action: "done", item: card.item });
  assert.ok(!r.open.some((x: any) => x.item === card.item) && r.done.some((x: any) => x.item === card.item));
  await examLeft(-k, card.item, s, "left", 0);
  r = await leavesAction({ initData: sign(1), action: "list" });
  assert.equal(r.open.find((x: any) => x.item === card.item)?.n, 2, "طلع مرة ثانية: رجع فوگ");
  // 💬 رد الطالب على رسالة الخروج يطلع بسطره: بس اللي كتبه بعد رسالتك، مو اللي قبلها ولا رسائل البوت
  const { insert: ins, update: upd, one: get } = await import("../lib/db.ts");
  const lv = await get("exam_leaves", { item_id: card.item });
  assert.deepEqual(r.open.find((x: any) => x.item === card.item).replies, [], "بعده ما رد: ماكو ردود");
  assert.equal(await leaveAck(-k), null, "ماكو رسالة منك بمحادثته: يبقى رد البوت العادي");
  await ins("app_msgs", { uid: -k, dir: "in", text: "كلام قديم", html: 0, created: String(lv!.first_at), del: 0 });
  await ins("app_msgs", { uid: -k, dir: "out", text: "📩 <b>رسالة من قصي العميري</b> بخصوص امتحان: س، ليش طلعت", html: 1, created: String(lv!.first_at), del: 0 });
  await ins("app_msgs", { uid: -k, dir: "in", text: "استاذ بالغلط", html: 0, created: String(lv!.first_at), del: 0 });
  await ins("app_msgs", { uid: -k, dir: "out", text: "أهلا بك", html: 0, created: String(lv!.first_at), del: 0 });
  await ins("app_msgs", { uid: -k, dir: "in", text: "", html: 0, media: JSON.stringify([{ t: "voice", s: "x", f: "y" }]), created: String(lv!.first_at), del: 0 });
  await upd("exam_leaves", { item_id: card.item }, { msgs: 1 });
  r = await leavesAction({ initData: sign(1), action: "list" });
  const rep = r.open.find((x: any) => x.item === card.item).replies;
  assert.deepEqual(rep.map((x: any) => x.text), ["استاذ بالغلط", ""]);
  assert.deepEqual(rep[1].media, ["🎤 صوت"]);
  // ✅ رسالتك وصلته بآخر يومين: رده يوصله «وصل ردك». والقديمة (قبل يومين) لا
  const { stamp, nowIQ } = await import("../lib/util.ts");
  assert.equal(await leaveAck(-k), LEAVE_ACK);
  for (const m of await find("app_msgs", { uid: -k })) await upd("app_msgs", { id: m.id }, { created: stamp(new Date(nowIQ().getTime() - 72 * 3600 * 1000)) });
  assert.equal(await leaveAck(-k), null, "رسالة قديمة: ما يرد «وصل ردك»");
  await assert.rejects(leavesAction({ initData: sign(41), action: "list" }), /صلاحية/);
  // 🧪 الامتحان الاختياري: الطلعة ما تنحسب ولا تنسجل ولا يوصل بيها شي
  const { remove: rm } = await import("../lib/db.ts");
  await rm("exam_leaves", { item_id: card.item });
  await upd("sched_items", { id: card.item }, { kind: "optional" });
  assert.deepEqual(await examLeft(-k, card.item, s, "left", 0), { ok: true });
  assert.equal(await get("exam_leaves", { item_id: card.item }), null, "الاختياري: ماكو سطر طلعة");
});

test("🚪 المراقب بجهاز البيع: الطالب اللي سجل حضوره وطلع يطلعله بصفحة المحطة، و«👀 شفته» يشيله", async () => {
  const { makeInPersonOne } = await import("../lib/gradeApi.ts");
  const { openRoom, examLeft } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const { attendAction, stationToken } = await import("../lib/inPerson.ts");
  const { put } = await import("../lib/db.ts");
  const area = await insert("areas", { gov: "بغداد", name: "مراقب" });
  const c = await insert("centers", { area_id: area, name: "مركز المراقب", active: 1 });
  const v = (await find("bank_versions", { kind: "mandatory" }))[0];
  const k = await makeInPersonOne(c, v.id, "ipad");
  const watcher = 8_080_808;
  await put("staff", { user_id: watcher, name: "جهاز البيع", perms: "station" });
  const station = stationToken(watcher);
  const card = (await attendAction({ station, action: "scan", code: String(k) }) as any).card;
  const s = await schedSettings();
  await openRoom(-k, card.item, s, true);
  await examLeft(-k, card.item, s, "left", 0);
  let r: any = await attendAction({ station, action: "leaves" });
  assert.ok(r.leaves.some((x: any) => x.item === card.item), "يطلع للمراقب");
  r = await attendAction({ station, action: "leaveSeen", item: card.item });
  assert.ok(!r.leaves.some((x: any) => x.item === card.item), "شفته يشيله");
  // مساعد ثاني ما سجل حضوره: ما يطلعله
  await put("staff", { user_id: 8_080_809, name: "غيره", perms: "station" });
  r = await attendAction({ station: stationToken(8_080_809), action: "leaves" });
  assert.ok(!r.leaves.some((x: any) => x.item === card.item));
});

test("⏩ طالب التسريع: امتحانين بنفس اليوم، القراية الثانية تطبع الامتحان الثاني", async () => {
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const { update } = await import("../lib/db.ts");
  const { stamp } = await import("../lib/util.ts");
  const area = await insert("areas", { gov: "بغداد", name: "تسريع" });
  const c = await insert("centers", { area_id: area, name: "مركز التسريع", active: 1 });
  const vs = (await find("bank_versions", { kind: "mandatory" })).filter((x, i, all) => all.findIndex((y) => y.exam_id === x.exam_id) === i).slice(0, 2);
  const k = await addTestStudent();
  await update("students", { user_id: -k }, { exam: "حضوري", center_id: c });
  const now = stamp();
  for (const v of vs) await insert("sched_items", { user_id: -k, exam_id: v.exam_id, at: now, status: "waiting", version_id: v.id, notified: "test" });
  const a = await markAttendance(-k, 2, true);
  const b = await markAttendance(-k, 2, true);
  assert.notEqual(a.item, b.item, "الثانية امتحان ثاني");
  assert.equal(b.already, false);
});

test("⏩ المقدَّم بالمركز بالآيباد أو بالتلفون: جهاز البيع يسجل حضوره بس وما يطبع ليبل، والمقدَّم من البيت ما يقراه الجهاز", async () => {
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const { update } = await import("../lib/db.ts");
  const { stamp } = await import("../lib/util.ts");
  const area = await insert("areas", { gov: "بغداد", name: "تقديم" });
  const c = await insert("centers", { area_id: area, name: "مركز التقديم", active: 1 });
  const vs = (await find("bank_versions", { kind: "mandatory" })).filter((x, i, all) => all.findIndex((y) => y.exam_id === x.exam_id) === i).slice(0, 2);
  const now = stamp();
  for (const place of ["phone", "ipad"]) {
    const k = await addTestStudent();
    await update("students", { user_id: -k }, { exam: "حضوري", center_id: c });
    const id = await insert("sched_items", { user_id: -k, exam_id: vs[0].exam_id, at: now, status: "waiting", kind: "early", fixed: 1, catch_place: place, notified: "test" });
    const card = await markAttendance(-k, 2);
    assert.deepEqual([card.item, card.print, card.late, card.already], [id, place, false, false], place);
    assert.equal(card.special, "early", "المساعد يشوف إنه استثنائي لأنه مقدِّم");
    const it = (await one("sched_items", { id }))!;
    assert.equal(it.status, "attended", "انسجل حضوره");
    assert.ok(it.attended_at && it.version_id, "وانحددت نسخته حتى تنفتح أسئلته");
  }
  const k = await addTestStudent();
  await update("students", { user_id: -k }, { exam: "حضوري", center_id: c });
  await insert("sched_items", { user_id: -k, exam_id: vs[0].exam_id, at: now, status: "waiting", kind: "early", fixed: 1, catch_place: "online", notified: "test" });
  await assert.rejects(markAttendance(-k, 2), /ما عنده امتحان|غير مشترك/);
  // واللي ما إجا (لو ما امتحن من بيته) غياب، حضوري لو إلكتروني، مقدَّم لو لا
  const { isAbsent } = await import("../lib/absences.ts");
  const { addMinutes } = await import("../lib/scheduleRules.ts");
  for (const place of ["phone", "ipad", "online"]) assert.equal(isAbsent({ status: "waiting", kind: "early", catch_place: place, at: addMinutes(now, -600) }, 30, now), true, place);
});

test("🔒 امتحان الجلسة ما يوگف المسرّع والمبطئ والمقدِّم: يعدون بامتحانهم هم، والمساعد ما يبدل الجلسة", async () => {
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const { attendAction } = await import("../lib/inPerson.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const { update, put } = await import("../lib/db.ts");
  const { stamp } = await import("../lib/util.ts");
  const area = await insert("areas", { gov: "بغداد", name: "جلسة ومسرّع" });
  const c = await insert("centers", { area_id: area, name: "مركز الجلسة 2", active: 1 });
  const [v, v2] = (await find("bank_versions", { kind: "mandatory" })).filter((x, i, all) => all.findIndex((y) => y.exam_id === x.exam_id) === i);
  const me = `tk:${homeToken(1)}`, now = stamp();
  const scan = (k: number) => attendAction({ action: "scan", code: studentCode(-k), initData: me }) as Promise<any>;
  const mk = async (mode: string, kind: string | null, place: string | null) => {
    const k = await addTestStudent();
    await update("students", { user_id: -k }, { exam: "حضوري", center_id: c });
    await put("schedules", { user_id: -k, mode, center_id: c, picks: "{}", created: "1" });
    const id = await insert("sched_items", { user_id: -k, exam_id: v2.exam_id, at: now, status: "waiting", kind, catch_place: place, notified: "test" });
    return { k, id };
  };
  // الجلسة على الامتحان v، وهذولة امتحانهم اليوم v2
  await attendAction({ action: "lock", center: c, exam: v.exam_id, initData: me });
  const fast = await mk("private", null, null), slow = await mk("slow", null, null), early = await mk("general", "early", "phone"), plain = await mk("general", null, null);
  for (const [who, special] of [[fast, "fast"], [slow, "slow"], [early, "early"]] as const) {
    const card = (await scan(who.k)).card;
    assert.deepEqual([card.item, card.late, card.print, card.special], [who.id, false, "phone", special], special);
  }
  // إعادة قراية نفس الطالب: «كان مسجل حضوره»، مو رفض
  assert.equal((await scan(fast.k)).card.already, true);
  // الطالب العادي (ويا الطلاب) بغير امتحان الجلسة: بعده ينرفض
  await assert.rejects(scan(plain.k), /غير مشترك|ما إله موعد/);
  await attendAction({ action: "lock", center: 0, exam: 0, initData: me });
});

test("🪪 الكيو آر منا لكل الطلاب، وكيو آر بطاقة التطبيق القديم بعده ينقرا بالجهاز", async () => {
  const { put } = await import("../lib/db.ts");
  const { studentFromQr, qrOf, studentCode } = await import("../lib/inPerson.ts");
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const k = await addTestStudent();
  const appId = "0b5f2c1e-1234-4abc-9def-001122334455";
  assert.equal(await qrOf(-k), studentCode(-k), "بلا تطبيق: كيو آرنا");
  await put("app_links", { fu: "fu-test-qr", uid: -k, env: "prod", chapters: "[]", created: "1", updated: "1", app_id: appId });
  assert.equal(await studentFromQr(appId.toUpperCase()), -k);
  assert.equal(await studentFromQr(studentCode(-k)), -k, "الكيو آر القديم بعده يشتغل");
  assert.equal(await studentFromQr("0b5f2c1e-0000-4abc-9def-001122334455"), null);
  assert.equal(await qrOf(-k), studentCode(-k), "حتى لو مربوط بالتطبيق: كيو آرنا (طلبه 2026-12-02)");
});

test("🔒 ولي الأمر ما استلم 3 درجات: الدراسة تنقفل، ومن يستلم تنفتح", async () => {
  const { put, kvSet, insert: ins } = await import("../lib/db.ts");
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const { studyLocked } = await import("../lib/guardianLock.ts");
  const { guardianSeen } = await import("../lib/guardianWatch.ts");
  const k = await addTestStudent(), sid = -k, gid = 5_100_000_000_000_000 + k;
  await put("guardians", { guardian_id: gid, student_id: sid, created: "1" });
  const it = await ins("sched_items", { user_id: sid, exam_id: 1, at: "2026-11-01 16:00", status: "done", total: 80, graded_at: "2026-11-01 20:00" });
  await kvSet(`guardian_watch_${sid}`, JSON.stringify({ unseen: [Number(it), 9001, 9002], held: [], lastSeen: null, blockedAt: null, alerted: true }));
  assert.equal(await studyLocked(sid), true);
  await kvSet(`guardian_watch_${sid}`, JSON.stringify({ unseen: [Number(it), 9001], held: [], lastSeen: null, blockedAt: null, alerted: false }));
  assert.equal(await studyLocked(sid), false, "درجتين بس: مفتوحة");
  await kvSet(`guardian_watch_${sid}`, JSON.stringify({ unseen: [Number(it), 9001, 9002], held: [], lastSeen: null, blockedAt: null, alerted: true }));
  await guardianSeen(gid, Number(it));
  assert.equal(await studyLocked(sid), false, "استلم: انفتحت");
});

test("💬 الطالب يرد على «ليش طلعت من الامتحان؟» بمحادثة التطبيق: البوت يگله «وصل ردك لقصي العميري» بدل الترحيب", async () => {
  const { FAKE_MID, saveIn } = await import("../lib/appChat.ts");
  const { handleUpdate } = await import("../lib/bot.ts");
  const { LEAVE_ACK } = await import("../lib/examLeaves.ts");
  const { stamp } = await import("../lib/util.ts");
  const uid = 10_000_000_000_077; // حساب تطبيق (رسائله تنحفظ بمحادثة التطبيق)
  const say = async (text: string) => {
    const id = await saveIn(uid, text);
    await handleUpdate({ update_id: Math.random(), message: { message_id: FAKE_MID + id, chat: { id: uid, type: "private" }, from: { id: uid, first_name: "ا" }, date: 1, text } });
    return String((await find("app_msgs", { uid })).filter((m) => m.dir === "out").sort((a, b) => Number(b.id) - Number(a.id))[0]?.text ?? "");
  };
  assert.match(await say("مرحبا"), /أهلا بك/, "بلا رسالة منك: الترحيب العادي");
  await insert("app_msgs", { uid, dir: "out", text: "📩 <b>رسالة من قصي العميري</b>\nبخصوص امتحان: س\n\nليش طلعت من الامتحان؟", html: 1, created: stamp(), del: 0 });
  assert.equal(await say("استاذ بالغلط"), LEAVE_ACK);
});

test("📬 رسائلي للاستلام بس: خانة الكتابة مسدودة عن الطالب، تنفتح لسؤال «ليش طلعت» وتنسد أول ما يرد", async () => {
  const { chatAction } = await import("../lib/appChatApi.ts");
  const { writeState, mayWrite, WRITE_CLOSED } = await import("../lib/appChat.ts");
  const { put, setSession } = await import("../lib/db.ts");
  const { stamp } = await import("../lib/util.ts");
  const uid = 10_000_000_000_088;
  // اللي بعده ما مسجل: مثل قبل (حتى يكمل تسجيله)
  assert.equal((await writeState(uid)).ok, true);
  await put("students", { user_id: uid, username: "", name: "طالب رسائل تجربة اسم", curr: "عربي", grade: "السادس العلمي", gov: "بغداد", side: "", area: "م", phone1: "07701234588", phone2: "07701234589", exam: "إلكتروني", center_id: null, gender: "بنين", created: stamp(), updated: stamp() });
  assert.deepEqual(await writeState(uid), { ok: false, hint: "" }, "طالب مسجل: مسدودة");
  assert.equal(await mayWrite(uid, "مرحبا"), false);
  assert.equal(await mayWrite(uid, "/start"), true, "أول فتحة للصفحة تبقى تشتغل");
  // ينتظر منه سؤال علمي: مفتوحة
  await setSession(uid, "q:write", {});
  assert.equal((await writeState(uid)).ok, true);
  await setSession(uid, "", {});
  // وصله «ليش طلعت»: تنفتح ويا تلميح، وأول ما يرد تنسد
  await insert("app_msgs", { uid, dir: "out", text: "📩 <b>رسالة من قصي العميري</b>\nبخصوص امتحان: س\n\nليش طلعت من الامتحان؟", html: 1, created: stamp(), del: 0 });
  const w = await writeState(uid);
  assert.ok(w.ok && /سبب طلعتك/.test(w.hint));
  await insert("app_msgs", { uid, dir: "in", text: "بالغلط", html: 0, created: stamp(), del: 0 });
  assert.equal((await writeState(uid)).ok, false, "رد: انسدت");
  // وطلع مرة ثانية ووصله السؤال من جديد: تنفتح من جديد
  await insert("app_msgs", { uid, dir: "out", text: "📩 <b>رسالة من قصي العميري</b>\nبخصوص امتحان: س\n\nليش طلعت من الامتحان؟", html: 1, created: stamp(), del: 0 });
  assert.equal((await writeState(uid)).ok, true);
  assert.equal(WRITE_CLOSED.includes("ماكو كتابة"), true);
  void chatAction;
});
