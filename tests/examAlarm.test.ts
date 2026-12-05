// ⏰ منبه الامتحانات: يتحسب من جدول الطالب، وإذا تبدل الموعد يتبدل المنبه، والنغمة اختياره
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-alarm-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
const { initDb, insert, put, update } = await import("../lib/db.ts");
await initDb();
const A = await import("../lib/examAlarm.ts");

test("⏰ يرن بوقت الامتحان بس (لا قبله ولا الليلة اللي قبل)، والموعد يتبدل فيتبدل المنبه، والمستقيل بلا منبه، والنغمة", async () => {
  const e = await insert("bank_exams", { slug: "a", chapter: "الفصل الأول", ord: 1, title: "قبل x & y المحاضرة (1 & 2)", minutes: 60 });
  await put("students", { user_id: 7, name: "س", created: "x" });
  const it = await insert("sched_items", { user_id: 7, exam_id: e, at: "2026-12-02 16:00", status: "waiting" });
  await insert("sched_items", { user_id: 7, exam_id: e, at: "2026-11-01 16:00", status: "waiting" });
  let a = await A.alarmsFor(7, "2026-12-01 10:00");
  assert.deepEqual(a.map((x) => x.at), ["2026-12-02T16:00:00+03:00"], "بوقت الامتحان بس");
  assert.match(a[0].title, /هسه عندك امتحان/);
  // حتى لو انحفظ قبل وقت «قبل ساعة» أو «الليلة اللي قبل»، ما يرن إلا بوقته
  await A.setAlarmCfg({ before: [60, 0], night: true, tone: "bell" });
  a = await A.alarmsFor(7, "2026-12-01 10:00");
  assert.deepEqual(a.map((x) => x.at), ["2026-12-02T16:00:00+03:00"]);
  await update("sched_items", { id: it }, { at: "2026-12-05 18:00" });
  a = await A.alarmsFor(7, "2026-12-01 10:00");
  assert.deepEqual(a.map((x) => x.at), ["2026-12-05T18:00:00+03:00"], "الموعد الجديد");
  assert.equal(await A.toneOf(7), "bell", "النغمة الأساسية");
  await A.setTone(7, "beep");
  assert.equal(await A.toneOf(7), "beep");
  await assert.rejects(A.setTone(7, "x"), /اختار نغمة/);
  // 🚪 المستقيل ما يرنله شي
  await (await import("../lib/withdrawn.ts")).setWithdrawn(7, true);
  assert.deepEqual(await A.alarmsFor(7, "2026-12-01 10:00"), []);
  await (await import("../lib/withdrawn.ts")).setWithdrawn(7, false);
});

test("🎵 نغمة يضيفها الأستاذ: WAV أقل من 30 ثانية، توصل للتطبيق برابطها، وتنحذف", async () => {
  const wav = (secs: number) => {
    const n = 8000 * secs, b = Buffer.alloc(44 + n * 2);
    b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
    b.writeInt16LE(secs, 44);
    return b.toString("base64");
  };
  await assert.rejects(A.addTone("طويلة", wav(40)), /أقل من 30 ثانية/);
  await assert.rejects(A.addTone("", wav(3)), /اكتب اسم/);
  await assert.rejects(A.addTone("مو صوت", Buffer.from("hello world, this is not a wave file at all!!").toString("base64")), /مو صوت/);
  const id = await A.addTone("صوت قصي", wav(3));
  assert.match(id, /^c[0-9a-f]{10}$/);
  await assert.rejects(A.addTone("ثانية", wav(3)), /مضافة من قبل/);
  assert.ok((await A.allTones()).some((t) => t.id === id && t.custom && t.url.includes(id)));
  assert.ok((await A.toneFile(id))!.length > 44);
  await A.setAlarmCfg({ ...(await A.alarmCfg()), pick: "all" });
  // النغمة الجديدة مخفية إلا للي تفتحلهم، فنخليها للكل حتى يختارها الطالب
  assert.equal((await A.allTones()).find((t) => t.id === id)?.show, "some");
  await A.setToneShow(id, "all");
  await A.setTone(8, id);
  assert.deepEqual(await A.toneFor(8), { tone: id, toneUrl: `/api/alarm/tone?id=${id}`, notifTone: "", notifToneUrl: "" });
  await A.setAlarmCfg({ before: [0], tone: id, pick: "all" });
  await A.delTone(id);
  assert.equal((await A.alarmCfg()).tone, "soft", "الأساسية رجعت");
  assert.deepEqual(await A.toneFor(8), { tone: "soft", toneUrl: "", notifTone: "", notifToneUrl: "" }, "اللي اختارها رجع للأساسية");
});

test("🔔 نغمة باقي الإشعارات: غير نغمة الامتحان، والامتحان بنغمته المميزة", async () => {
  await A.setAlarmCfg({ ...(await A.alarmCfg()), pick: "all" });
  await A.setTone(9, "bell");
  await assert.rejects(A.setNotifTone(9, "bell"), /نغمة الامتحان/);
  await A.setNotifTone(9, "beep");
  assert.deepEqual(await A.toneFor(9), { tone: "bell", toneUrl: "", notifTone: "beep", notifToneUrl: "" });
  assert.deepEqual(await A.pushSound(9, "bot_exam"), { channel: "exam_alarm_bell_v1", ios: "tone_bell.wav" });
  assert.deepEqual(await A.pushSound(9, "bot_notice"), { channel: "notif_beep_v1", ios: "tone_beep.wav" });
  // اختار نغمة الإشعارات للامتحان: الإشعارات ترجع لصوت التلفون
  assert.equal(await A.setTone(9, "beep"), true);
  assert.equal((await A.toneFor(9)).notifTone, "");
  assert.equal(await A.pushSound(9, "bot_chat"), null);
  await A.setNotifTone(9, "");
});

test("🎵 النغمات: الموجودة للكل، والجديدة تختار منو يشوفها: الكل، مركز، طلاب معينين، لو مخفية (طلبه 2026-12-01)", async () => {
  const { kvSet, put } = await import("../lib/db.ts");
  await kvSet("alarm_tones", JSON.stringify([{ id: "cold", name: "قديمة", ref: "x.wav" }, { id: "cnew", name: "جديدة", ref: "y.wav", show: "some" }]));
  await put("students", { user_id: 31, name: "ط 31", center_id: 5, created: "x" });
  await put("students", { user_id: 32, name: "ط 32", center_id: 6, created: "x" });
  const ids = async (u: number) => (await A.tonesFor(u)).map((t) => t.id);
  // القديمة (بلا show) للكل، والجديدة مخفية
  assert.ok((await ids(31)).includes("cold"));
  assert.ok(!(await ids(31)).includes("cnew"));
  await assert.rejects(A.setTone(31, "cnew"), /اختار نغمة/);
  // طلاب معينين: اللي فتحتله من ملفه
  await kvSet(A.tonePickKey(31), "1");
  assert.ok((await ids(31)).includes("cnew"));
  await A.setTone(31, "cnew");
  assert.equal(await A.toneOf(31), "cnew");
  // مركز: طلاب المركز 6 بس
  await A.setToneShow("cnew", "center", [6]);
  assert.ok((await ids(32)).includes("cnew"));
  await A.setToneShow("cnew", "off");
  assert.ok(!(await ids(32)).includes("cnew"));
  assert.notEqual(await A.toneOf(31), "cnew", "انسدت: يرجع للأساسية");
  await A.setToneShow("cnew", "all");
  assert.equal(await A.toneOf(31), "cnew", "انفتحت: يرجعله اختياره");
  await kvSet("alarm_tones", "[]");
});

test("🏫 الحضوري بلا منبه، والإلكتروني منبهه يبقى، و«اختار نغمته؟»", async () => {
  await A.setAlarmCfg({ before: [0] });
  const e = await insert("bank_exams", { slug: "p", chapter: "الفصل الرابع", ord: 1, title: "المساحات", minutes: 60 });
  await put("students", { user_id: 31, name: "حضوري", exam: "حضوري", created: "x" });
  await put("students", { user_id: 32, name: "إلكتروني", exam: "إلكتروني", created: "x" });
  for (const u of [31, 32]) await insert("sched_items", { user_id: u, exam_id: e, at: "2026-12-20 16:00", status: "waiting" });
  assert.equal(await A.noAlarm(31), true);
  assert.deepEqual(await A.alarmsFor(31, "2026-12-01 10:00"), [], "الحضوري ما يرن عنده شي");
  assert.equal((await A.alarmsFor(32, "2026-12-01 10:00")).length, 1, "الإلكتروني يرن بوقت امتحانه");
  // ⏩ الحضوري اللي مقدِّم امتحان يمتحنه من بيته: هذا يرن إله، والباقي (بالمركز، بالآيباد، بالتلفون) لا
  await insert("sched_items", { user_id: 31, exam_id: e, at: "2026-12-10 18:00", status: "waiting", kind: "early", catch_place: "online" });
  for (const place of ["ipad", "phone"]) await insert("sched_items", { user_id: 31, exam_id: e, at: "2026-12-11 18:00", status: "waiting", kind: "early", catch_place: place });
  const home = await A.alarmsFor(31, "2026-12-01 10:00");
  assert.deepEqual(home.map((x: any) => x.at), ["2026-12-10T18:00:00+03:00"], "بس امتحان البيت");
  assert.equal(await A.tonePicked(32), false);
  await A.setTone(32, "bell");
  assert.equal(await A.tonePicked(32), true);
});
