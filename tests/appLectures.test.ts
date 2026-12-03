// 🎬 محاضرات التطبيق من لوحتنا: التصفح، التعديل، الترتيب، الإضافة، والاستنساخ (داتا وهمية بدل داتا التطبيق)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-applec-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb } = await import("../lib/db.ts");
await initDb();
const L = await import("../lib/appLectures.ts");
const { appLecturesAction } = await import("../lib/appLecturesApi.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
// داتا التطبيق ترجع الأرقام بلا شخوط
const C26 = U(1).replace(/-/g, ""), C27 = U(2), CH = U(10), S1 = U(20), L1 = U(30), L2 = U(31);
const calls: { env: string; q: string; v: any; write: boolean }[] = [];
let seq = 100;
L.setLecturesDcForTest(async (env, q, v, write) => {
  calls.push({ env, q, v, write });
  if (q.includes("academicYears")) return { academicYears: [{ id: U(5), name: "2026-2027", isActive: true, curricula_on_academicYear: [{ id: C26, arabicTitle: "المنهج 26", englishTitle: "c26", status: "published" }] }, { id: U(6), name: "2027-2028", isActive: false, curricula_on_academicYear: [{ id: C27, arabicTitle: "المنهج 27", englishTitle: "c27", status: "draft" }] }] };
  if (q.includes("curriculum(id")) return { curriculum: v.id === C26 ? { id: C26, arabicTitle: "المنهج 26", status: "published", chapters_on_curriculum: [{ id: CH, arabicTitle: "الفصل الثالث", englishTitle: "Ch3", orderPosition: 3, isTestChapter: false, subjects_on_chapter: [{ id: S1, arabicTitle: "الاشتقاقات", englishTitle: "Derivatives", orderPosition: 0, lectures_on_subject: [{ id: L1 }, { id: L2 }] }] }] } : { id: C27, arabicTitle: "المنهج 27", status: "draft", chapters_on_curriculum: [] } };
  if (q.includes("subject(id")) return { subject: { id: S1, arabicTitle: "الاشتقاقات", lectures_on_subject: [{ id: L1, title: "م1", track: "arabic", orderPosition: 0, state: "published", youtubeUrl: "https://youtu.be/a", privateVideoUrl: null, bunnyVideoId: null, lectureAttachments_on_lecture: [] }, { id: L2, title: "م2", track: "arabic", orderPosition: 1, state: "draft", youtubeUrl: null, privateVideoUrl: null, bunnyVideoId: "bn1", lectureAttachments_on_lecture: [{ id: U(40), type: "pdf", url: "https://x/a.pdf", title: "ملزمة", orderPosition: 0 }] }] } };
  if (q.includes("lecture(id")) return { lecture: { lectureAttachments_on_lecture: [{ orderPosition: 0 }] } };
  if (q.includes("chapter(id") && q.includes("lectures_on_subject")) return { chapter: { id: CH, arabicTitle: "الفصل الثالث", englishTitle: "Ch3", orderPosition: 3, isPurchasable: true, isReturnable: false, isTestChapter: false, priceLessons: 15000, priceExams: null, priceBoth: 25000, curriculum: { id: C26 }, subjects_on_chapter: [{ arabicTitle: "الاشتقاقات", englishTitle: "Derivatives", orderPosition: 0, lectures_on_subject: [{ title: "م1", track: "arabic", orderPosition: 0, bunnyVideoId: null, privateVideoUrl: null, youtubeUrl: "https://youtu.be/a", questionThresholdPercent: 80, state: "published", lectureAttachments_on_lecture: [{ type: "pdf", url: "https://x/a.pdf", title: "ملزمة", orderPosition: 0 }] }, { title: "م2", track: "arabic", orderPosition: 1, bunnyVideoId: "bn1", privateVideoUrl: null, youtubeUrl: null, questionThresholdPercent: 0, state: "draft", lectureAttachments_on_lecture: [] }] }] } };
  if (q.includes("_insert")) { const k = /(\w+)_insert/.exec(q)![1]; return { [`${k}_insert`]: { id: U(++seq) } }; }
  return {};
});

test("التصفح: السنوات، المنهج، الموضوع، ويبدي على داتا التجربة", async () => {
  await assert.rejects(appLecturesAction({ initData: sign(5) }), (e: any) => e.status === 403);
  const r = await appLecturesAction({ initData: sign(1), action: "curriculum", curriculumId: C26 });
  assert.equal(r.env, "staging");
  assert.deepEqual(r.years.map((y: any) => y.name), ["2026-2027", "2027-2028"]);
  assert.equal(r.tree!.chapters[0].topics[0].lectures, 2);
  const t = await appLecturesAction({ initData: sign(1), action: "topic", curriculumId: C26, subjectId: S1 });
  assert.deepEqual(t.topic!.lectures.map((l: any) => [l.title, l.bunny, l.attachments.length]), [["م1", "", 0], ["م2", "bn1", 1]]);
  assert.ok(calls.every((c) => c.env === "staging"));
});

test("التعديل والإضافة والترتيب", async () => {
  calls.length = 0;
  await assert.rejects(appLecturesAction({ initData: sign(1), action: "save", id: L1, title: "x", youtube: "http://bad" }), /https/);
  await appLecturesAction({ initData: sign(1), action: "save", id: L1, title: "المحاضرة 1", youtube: "https://youtu.be/new", private: "", state: "published", subjectId: S1 });
  const up = calls.find((c) => c.write && c.q.includes("lecture_update"))!;
  assert.deepEqual([up.v.t, up.v.y, up.v.p, up.v.s], ["المحاضرة 1", "https://youtu.be/new", null, "published"]);
  calls.length = 0;
  await appLecturesAction({ initData: sign(1), action: "add", subjectId: S1, title: "م3", track: "both" });
  const ins = calls.filter((c) => c.q.includes("lecture_insert"));
  assert.deepEqual(ins.map((c) => [c.v.o, c.v.k]), [[2, "arabic"], [2, "english"]]);
  calls.length = 0;
  await appLecturesAction({ initData: sign(1), action: "save", ids: [L1, L2], title: "سوه", youtube: "", private: "", state: "" });
  assert.equal(calls.filter((c) => c.q.includes("lecture_update")).length, 2);
  calls.length = 0;
  await appLecturesAction({ initData: sign(1), action: "addAtt", ids: [L1, L2], type: "pdf", title: "ملزمة", url: "https://x/b.pdf" });
  assert.deepEqual(calls.filter((c) => c.q.includes("lectureAttachment_insert")).map((c) => [c.v.l, c.v.o]), [[L1, 1], [L2, 1]]);
  calls.length = 0;
  await appLecturesAction({ initData: sign(1), action: "delAtt", attIds: [U(40)] });
  assert.ok(calls.some((c) => c.q.includes("lectureAttachment_delete") && c.v.id === U(40)));
  calls.length = 0;
  await appLecturesAction({ initData: sign(1), action: "move", subjectId: S1, id: L2, dir: "up" });
  const mv = calls.find((c) => c.write)!;
  assert.deepEqual([mv.v.i0, mv.v.o0, mv.v.i1, mv.v.o1], [L2, 0, L1, 1]);
});

test("📋 الاستنساخ: الفصل ومواضيعه ومحاضراته بفيديواتها ومرفقاتها لمنهج السنة الجاية", async () => {
  calls.length = 0;
  await assert.rejects(appLecturesAction({ initData: sign(1), action: "clone", chapterId: CH, targetCurriculumId: C26 }), /غير منهج/);
  const r = await appLecturesAction({ initData: sign(1), action: "clone", chapterId: CH, targetCurriculumId: C27 });
  assert.match(r.notice, /2 محاضرة/);
  const w = calls.filter((c) => c.write);
  assert.deepEqual(w.map((c) => /(\w+)_insert/.exec(c.q)![1]), ["chapter", "subject", "lecture", "lectureAttachment", "lecture"]);
  assert.deepEqual([w[0].v.c, w[0].v.o, w[0].v.pb], [C27, 3, 25000]);
  assert.deepEqual([w[2].v.y, w[2].v.q, w[2].v.st], ["https://youtu.be/a", 80, "published"]);
  assert.equal(w[4].v.b, "bn1");
  // 🧪 التبديل للحقيقية ممنوع لحد ما ينطلق النظام (طلاب صديقه القدامى يشوفون المحاضرات الحقيقية)
  await assert.rejects(appLecturesAction({ initData: sign(1), action: "env", env: "prod" }), /داتا التجربة بس/);
  assert.equal(await L.lecturesEnv(), "staging");
});

test("🎬 التوأم: إذا الترتيب كله صفر، كل محاضرة ويا توأمها بس (عربي رقم 1 ويا إنگليزي رقم 1)", () => {
  const ls = [
    { id: "a1", track: "arabic", order: 0 }, { id: "a2", track: "arabic", order: 0 }, { id: "e1", track: "english", order: 0 },
    { id: "a3", track: "arabic", order: 0 }, { id: "e2", track: "english", order: 0 },
  ];
  assert.deepEqual(L.twinsOf(ls, "a2").map((x) => x.id), ["a2", "e2"]);
  assert.deepEqual(L.twinsOf(ls, "e1").map((x) => x.id), ["e1", "a1"]);
  assert.deepEqual(L.twinsOf(ls, "a3").map((x) => x.id), ["a3"]);
});

test("🗑 حذف المحاضرة ويا مرفقاتها، 📋 نسخها لموضوع ثاني، والمرفقات الجديدة (صوت، نص، محاضرة مرتبطة)", async () => {
  calls.length = 0;
  // حذف: المرفقات، بعدين تواريخ المراكز، بعدين المحاضرة
  assert.equal(await L.deleteLectures("staging", { ids: [L1, L2] }), 2);
  const del = calls.filter((c) => c.write).map((c) => /(\w+_delete\w*)/.exec(c.q)![1]);
  assert.deepEqual(del, ["lectureAttachment_deleteMany", "lectureCenterPublishDate_deleteMany", "lecture_delete", "lectureAttachment_deleteMany", "lectureCenterPublishDate_deleteMany", "lecture_delete"]);
  // نسخ: محاضرة جديدة مسودة بآخر الموضوع الهدف
  calls.length = 0;
  const made = await L.copyLectures("staging", { ids: [L1], targetSubjectId: S1 });
  assert.equal(made.length, 1);
  const ins = calls.find((c) => c.q.includes("lecture_insert"))!;
  assert.equal(ins.v.s, S1);
  assert.match(ins.q, /state: "draft"/);
  // المرفقات: «audio» القديمة تصير voice (اسم التطبيق)، النص يبقى نص، والمحاضرة المرتبطة رقمها
  calls.length = 0;
  await L.addAttachment("staging", { ids: [L1], type: "audio", url: "https://x.test/api/latt/a.m4a", title: "شرح" });
  await L.addAttachment("staging", { ids: [L1], type: "text", text: "انتبه للإشارة" });
  await L.addAttachment("staging", { ids: [L1], type: "linked_lecture", target: L2 });
  const atts = calls.filter((c) => c.q.includes("lectureAttachment_insert")).map((c) => [c.v.y, c.v.u]);
  assert.deepEqual(atts, [["voice", "https://x.test/api/latt/a.m4a"], ["text", "انتبه للإشارة"], ["linked_lecture", L2]]);
  await assert.rejects(L.addAttachment("staging", { ids: [L1], type: "text", text: "  " }), /اكتب النص/);
});
