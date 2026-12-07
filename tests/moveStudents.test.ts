// 🔁 نقل الطلاب (2026-12-04): نقرا لوحة 1 (قراءة بس)، ننسخه لبيانات التجربة بفصوله ببلاش، حسابه بالبوت وامتحاناته،
// التطبيق يگله «انتقل»، والمحاضرات قبل الامتحان المختار تنفتح. «↩️ رجّعه» يرجعه
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-move-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
const fsCalls: { method: string; url: string; body?: string }[] = [];
globalThis.fetch = (async (u: unknown, init?: { method?: string; body?: unknown }) => {
  const url = String(u);
  if (url.includes("firestore.googleapis.com")) {
    fsCalls.push({ method: init?.method ?? "GET", url, body: init?.body ? String(init.body) : undefined });
    if ((init?.method ?? "GET") === "GET" && url.includes("(default)")) return new Response(JSON.stringify({ fields: { lessonChapterIds: { arrayValue: { values: [{ stringValue: "P-CH1" }] } }, examChapterIds: { arrayValue: { values: [{ stringValue: "P-CH1" }] } } } }));
    return new Response("{}");
  }
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { initDb, insert, find, one } = await import("../lib/db.ts");
await initDb();
(await import("../lib/appDevice.ts")).setAppDeviceToken(async () => "tok");
const dcCalls: { env: string; query: string; vars: Record<string, unknown>; write: boolean }[] = [];
const STUDENT = { id: "S1", firebaseUid: "FU1", fullName: "أحمد علي حسن كاظم", phone: "07701112222", parentPhone: "07703334444", province: "بغداد", gender: "ذكر", birthDate: "2008-01-01", gradeLevel: "sixth_preparatory", curriculumLanguage: "ar", telegramId: null, status: "active", serial: 77, curriculum: { id: "P-CUR", arabicTitle: "السادس العلمي", academicYear: { id: "P-Y", name: "2026-2027" } }, academicYear: { id: "P-Y", name: "2026-2027" } };
(await import("../lib/appLectures.ts")).setLecturesDcForTest(async (env, query, vars, write) => {
  dcCalls.push({ env, query, vars, write });
  if (write) return {};
  if (/students\(limit/.test(query)) return { students: [{ id: "S1", firebaseUid: "FU1", fullName: STUDENT.fullName, phone: STUDENT.phone, province: "بغداد", status: "active", serial: 77 }] };
  if (/students\(where/.test(query)) return env === "prod" ? { students: [STUDENT] } : { students: [] };
  if (/chapters\(where/.test(query)) return env === "prod" ? { chapters: [{ id: "P-CH1", orderPosition: 1, isTestChapter: false }] } : { chapters: [{ id: "S-CH1", orderPosition: 1 }] };
  if (/answerPapers/.test(query)) return { answerPapers: [{ submittedAt: "2026-11-20T10:00:00Z", totalDegree: 80, exam: { arabicTitle: "امتحان 1", chapter: { orderPosition: 1 } } }] };
  if (/curricula/.test(query)) return { curricula: [{ id: "S-CUR", academicYear: { id: "S-Y", name: "2026-2027" } }] };
  return {};
});
const M = await import("../lib/moveStudents.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("🔁 النقل: البحث، وين واصل، النسخ للتجربة ببلاش، التطبيق ينتقل، المحاضرات تنفتح، والرجوع", async () => {
  await insert("bank_exams", { chapter: "الفصل الأول", ord: 1, pos: 1, title: "امتحان 1" });
  await insert("bank_exams", { chapter: "الفصل الأول", ord: 2, pos: 1, title: "امتحان 2" });
  const [e1, e2] = (await find("bank_exams")).map((e) => Number(e.id));
  const s = await M.moveAction({ initData: sign(1), action: "search", q: "أحمد علي" }) as { found: { fu: string; name: string }[] };
  assert.deepEqual(s.found.map((f) => f.fu), ["FU1"]);
  const d = await M.moveAction({ initData: sign(1), action: "detail", fu: "FU1" }) as { detail: { chapters: { label: string; lec: boolean; exam: boolean; suggest: number; taken: { matched: boolean }[] }[] } };
  const c = d.detail.chapters[0];
  assert.equal(c.label, "الفصل الأول");
  assert.ok(c.lec && c.exam);
  assert.ok(c.taken[0].matched, "امتحان 1 انطابق ويا امتحاننا");
  assert.equal(c.suggest, e2, "الاقتراح: الامتحان الجاي بعد آخر واحد امتحنه");
  fsCalls.length = 0; dcCalls.length = 0;
  const r = await M.moveAction({ initData: sign(1), action: "move", fu: "FU1", opens: { "الفصل الأول": e2 } }) as { notice: string };
  assert.match(r.notice, /انتقل/);
  // كتب بالتجربة بس، ولا مرة بالحقيقية
  assert.ok(dcCalls.filter((x) => x.write).every((x) => x.env === "staging"));
  assert.ok(dcCalls.some((x) => x.write && /student_insert/.test(x.query)));
  const patch = fsCalls.find((x) => x.method === "PATCH");
  assert.ok(patch && patch.url.includes("/staging/") && patch.body!.includes("S-CH1"), "فصوله ببيانات التجربة بأرقامها هناك");
  assert.ok(!fsCalls.some((x) => x.method !== "GET" && x.url.includes("(default)")), "ما كتبنا بالحقيقية");
  // حسابه بالبوت: طالب، يجرب الجديد، امتحانات فصله، وما أكو ولا بيعة
  const link = await one("app_links", { fu: "FU1" });
  const uid = Number(link?.uid);
  assert.ok(await one("students", { user_id: uid }));
  assert.ok(await (await import("../lib/appLink.ts")).isPilot(uid));
  assert.ok(await one("exam_access", { user_id: uid, chapter: "الفصل الأول" }));
  assert.equal((await find("orders", { user_id: uid })).length, 0, "ببلاش: ماكو بيعة تنحسب");
  // التطبيق: من الحقيقية ينتقل للتجربة، ومن هناك ما ينتقل مرة ثانية
  assert.equal(await M.trackFor("FU1", "prod"), "staging");
  assert.equal(await M.trackFor("FU1", "staging"), null);
  assert.equal(await M.openUntil(uid, "الفصل الأول"), e2);
  // 📜 درجاته القديمة انتقلت: بملفه، وبمساري امتحان 1 «درجتك 80 (بالتطبيق القديم)»
  assert.deepEqual((await M.oldMarks(uid)).map((m) => [m.chapter, m.title, m.total, m.exam]), [["الفصل الأول", "امتحان 1", 80, e1]]);
  assert.equal(((await (await import("../lib/studentFile.ts")).studentFile(uid)).oldMarks ?? []).length, 1);
  assert.ok(e1 > 0);
  // ✏️ تغيير امتحان البداية بعد النقل: القائمة تبين المحفوظ، واللي يصير قبل البداية الجديدة ينشال موعده، والمخلص يبقى
  const S = await import("../lib/schedApi.ts");
  const d2 = await M.moveAction({ initData: sign(1), action: "detail", fu: "FU1" }) as { detail: { opens: Record<string, number> | null } };
  assert.deepEqual(d2.detail.opens, { "الفصل الأول": e2 }, "المنقول: يرجع امتحان بدايته المحفوظ");
  assert.deepEqual((await S.boughtExams(uid)).map((e) => e.id), [e2]);
  await insert("sched_items", { user_id: uid, exam_id: e2, at: "2099-01-01 16:00", status: "waiting" });
  const early = await M.moveAction({ initData: sign(1), action: "opens", fu: "FU1", opens: { "الفصل الأول": 0 } }) as { notice: string; detail: { opens: Record<string, number> } };
  assert.match(early.notice, /انحفظ امتحان بداية/);
  assert.doesNotMatch(early.notice, /انشال/, "قدّم بدايته: ماكو موعد ينشال");
  assert.equal(early.detail.opens["الفصل الأول"], 0);
  assert.deepEqual((await S.boughtExams(uid)).map((e) => e.id), [e1, e2], "رجع يبدي من أول الفصل");
  await insert("sched_items", { user_id: uid, exam_id: e1, at: "2026-01-01 16:00", status: "done" });
  const late = await M.moveAction({ initData: sign(1), action: "opens", fu: "FU1", opens: { "الفصل الأول": -1 } }) as { notice: string };
  assert.match(late.notice, /انشال 1 موعد/);
  assert.deepEqual((await find("sched_items", { user_id: uid })).map((i) => [i.exam_id, i.status]), [[e1, "done"]], "الموعد الجاي انشال، والمخلص باقي");
  await M.moveAction({ initData: sign(1), action: "opens", fu: "FU1", opens: { "الفصل الأول": e2 } });
  assert.equal(await M.openUntil(uid, "الفصل الأول"), e2);
  await assert.rejects(() => M.moveAction({ initData: sign(1), action: "opens", fu: "NOPE", opens: {} }), /مو منقول/);
  // ↩️ رجّعه
  await M.moveAction({ initData: sign(1), action: "back", fu: "FU1" });
  assert.equal(await M.trackFor("FU1", "staging"), "stable");
  assert.equal(await M.openUntil(uid, "الفصل الأول"), null);
  assert.equal((await M.oldMarks(uid)).length, 0, "رجع: درجاته القديمة تنشال من عدنا");
  assert.ok(!await (await import("../lib/appLink.ts")).isPilot(uid));
  // 🧹 الراجع ينشال من لوحتنا كله، وحسابه بالتطبيق ما ينلمس (ولا طلب مسح راح)
  assert.equal(await one("students", { user_id: uid }), null, "ما بقى بصفحة الطلاب");
  assert.equal(await one("app_links", { fu: "FU1" }), null);
  assert.equal((await find("sched_items", { user_id: uid })).length, 0);
  assert.equal((await find("exam_access", { user_id: uid })).length, 0);
  assert.ok(!fsCalls.some((x) => x.method === "DELETE"), "ما مسحنا شي من بيانات التطبيق");
  assert.ok(await M.returned("FU1") && await M.everMoved("FU1"));
  const after = await M.moveAction({ initData: sign(1), action: "list" }) as { moved: { fu: string; back: string; here: boolean }[] };
  assert.equal(after.moved.find((x) => x.fu === "FU1")?.here, false, "انشال: ماكو زر تنظيف");
  // ينقله من جديد كأنه أول مرة
  await M.moveAction({ initData: sign(1), action: "move", fu: "FU1", opens: { "الفصل الأول": 0 } });
  const uid2 = Number((await one("app_links", { fu: "FU1" }))?.uid);
  assert.ok(await one("students", { user_id: uid2 }));
  assert.equal((await find("sched_items", { user_id: uid2 })).length, 0, "بلا جدول قديم");
  assert.equal(await M.returned("FU1"), false);
  // اللي عنده بيعة بالبوت: يرجع بس حسابه يبقى عدنا، وزر التنظيف يرفض
  await insert("orders", { user_id: uid2, created: "x" });
  const kept = await M.moveAction({ initData: sign(1), action: "back", fu: "FU1" }) as { notice: string; moved: { fu: string; here: boolean }[] };
  assert.match(kept.notice, /حسابه باقي عدنا/);
  assert.ok(await one("students", { user_id: uid2 }));
  assert.equal(kept.moved.find((x) => x.fu === "FU1")?.here, true);
  await assert.rejects(() => M.moveAction({ initData: sign(1), action: "clean", fu: "FU1" }), /مشتريات/);
});

test("🔗 المنقول انحذف ورجع انربط برقم جديد: درجاته القديمة تلحگه (2026-12-04)", async () => {
  const { kvSet } = await import("../lib/db.ts");
  await kvSet("moved_students", JSON.stringify({ FU9: { uid: 900, at: "x", by: 1, opens: {}, name: "ط" } }));
  await insert("old_marks", { user_id: 900, chapter: "الفصل الأول", exam_id: null, title: "اوميكا", total: 54, at: "2026-07-13", created: "x" });
  assert.equal(await M.followUid("FU9", 901), true);
  assert.deepEqual((await M.oldMarks(901)).map((m) => m.total), [54]);
  assert.equal((await M.oldMarks(900)).length, 0);
  assert.equal(await M.followUid("FU9", 901), false, "نفس الرقم: ما يسوي شي");
  assert.equal(await M.followUid("NOPE", 5), false, "مو منقول: ما يسوي شي");
});

test("🆕 الطلاب الجدد على لوحتنا: مطفي بالأصل، ومن يشتغل الجديد اللي سجل من الإصدار الرسمي ينتقل (2026-12-07)", async () => {
  const off = await M.moveAction({ initData: sign(1), action: "list" }) as { newOn: boolean };
  assert.equal(off.newOn, false);
  assert.equal(await M.newToStagingOn(), false);
  assert.equal(await M.trackFor("NEW1", "prod"), null);
  const on = await M.moveAction({ initData: sign(1), action: "newToStaging", on: true }) as { newOn: boolean; notice: string };
  assert.equal(on.newOn, true);
  assert.match(on.notice, /لوحتنا/);
  await M.markNewStaging("NEW1");
  assert.equal(await M.trackFor("NEW1", "prod"), "staging", "تلفونه على الرسمي: ينتقل");
  assert.equal(await M.trackFor("NEW1", "staging"), null, "صار بالتجريب: يبقى");
  assert.equal(await M.trackFor("OLD1", "prod"), null, "الطالب القديم ما ينلمس");
  const back = await M.moveAction({ initData: sign(1), action: "newToStaging", on: false }) as { newOn: boolean; newCount: number };
  assert.equal(back.newOn, false);
  assert.equal(back.newCount, 1);
  await assert.rejects(M.moveAction({ initData: sign(5), action: "newToStaging", on: true }));
});
