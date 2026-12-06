// المصحح الآلي: يصحح الورقة وحده بخدمة Math-Grading ويدزها للطالب.
// الخدمة هنا مزيفة: نفحص شنو البوت يدزلها، وشنو يسوي بجوابها
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-ai-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none"), GRADING_AI_URL: "https://ai.test/", GRADING_AI_KEY: "secret-k", AI_CACHE: "0", AI_HOLD_UNSURE: "1" });
delete process.env.FIREBASE_STORAGE_BUCKET;
fs.mkdirSync(path.join(tmp, "ans"), { recursive: true });
fs.writeFileSync(path.join(tmp, "ans", "a.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
fs.writeFileSync(path.join(tmp, "ans", "sol.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]));

const tg: { method: string; p: any }[] = [];
const ai: { route: string; key: string | null; body: any }[] = [];
let aiReply: (route: string, body: any) => Response = () => Response.json({});
globalThis.fetch = (async (url: string, init: any) => {
  const u = String(url);
  if (u.startsWith("https://ai.test")) {
    const route = u.slice("https://ai.test".length);
    const body = JSON.parse(init.body);
    ai.push({ route, key: init.headers["X-Bot-Key"] ?? null, body });
    return aiReply(route, body);
  }
  const method = u.split("/").pop()!;
  const p = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : "<file>"])) : JSON.parse(init.body);
  tg.push({ method, p });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;

const { aiGradeTick, saveRubric, rubricOf, setAiOn, aiResultOf, setChapterScope } = await import("../lib/aiGrade.ts");
const { finishByAi, paperName, gradeAction } = await import("../lib/gradeApi.ts");
const tick = () => aiGradeTick(finishByAi, paperName);
const { aiGradeAction } = await import("../lib/aiGradeApi.ts");
const { AI_GRADER, staffName } = await import("../lib/data.ts");
const { initDb, insert, one, find, put } = await import("../lib/db.ts");
const { stamp, todayStr } = await import("../lib/util.ts");
await initDb();
// الفحوصات القديمة: يبدي يصحح من أول ورقة. «أول الأوراق للأستاذ» إله فحص بروحه بالأخير
await (await import("../lib/aiGrade.ts")).setCalib(0);
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

const ex = await insert("bank_exams", { slug: "c1", chapter: "الفصل الأول", ord: 1, title: "الأوميگا", minutes: 60, pos: 1 });
const ver = await insert("bank_versions", { exam_id: ex, model: "A", kind: "mandatory", ok: 1 });
const q1 = await insert("bank_questions", { version_id: ver, n: 1, max_mark: 60, q_file: "none/q1.png", a_files: JSON.stringify(["ans/sol.png"]) });
const q2 = await insert("bank_questions", { version_id: ver, n: 2, max_mark: 40, q_file: "none/q2.png", a_files: "[]" });
await put("students", { user_id: 90, name: "طالب أول", exam: "إلكتروني", created: "2026-01-01 00:00" });
await put("staff", { user_id: 41, name: "مصحح", perms: "grade" });
const paper = async (uid: number, qs: number[]) => {
  const id = await insert("sched_items", { user_id: uid, exam_id: ex, at: `${todayStr()} 10:00`, status: "done", version_id: ver, started_at: stamp(), submitted_at: stamp() });
  for (const q of qs) await insert("exam_answers", { item_id: id, q, file: "ans/a.jpg", created: stamp() });
  return id;
};
const gradeOk = (route: string, body: any) => Response.json(route === "/bot/grade"
  ? { score: body.max_points === 60 ? 47.6 : 99, requires_review: false, review_reason: "", student_lines: ["x=2"], steps: [{ status: "correct", awarded: 30, possible: 30, reason: "صح", expected: "", student: "x=2" }], usage: [{ model: "gpt-4o-mini", calls: 2, input: 1_000_000, output: 0 }] }
  : { steps: [{ text: "a+bi = 1+2i", points: 30 }, { text: "x = 2", points: 30 }], usage: [{ model: "gpt-5-mini", calls: 1, input: 0, output: 1_000_000 }] });

test("الخطوات لازم مجموعها يساوي درجة السؤال", async () => {
  await assert.rejects(saveRubric(q1, [{ text: "x=1", points: 10 }], 1), /لازم يساوي درجة السؤال 60/);
  await assert.rejects(saveRubric(q1, [], 1), /خطوة وحدة/);
  await saveRubric(q1, [{ text: "a+bi = 1+2i", points: 20 }, { text: "x=2", points: 40 }], 1);
  assert.equal((await rubricOf(q1))!.length, 2);
});

test("طافي، أو موضوع مو مأشر، أو سؤال بدون خطوات: ما يمس الورقة", async () => {
  const p = await paper(90, [1, 2]);
  // شغال من البداية، بس صاحب البوت يگدر يوگفه
  const { aiOn } = await import("../lib/aiGrade.ts");
  assert.equal(await aiOn(), true);
  await setAiOn(false);
  assert.deepEqual(await tick(), { off: true });
  await setAiOn(true);
  ai.length = 0;
  assert.deepEqual(await tick(), { graded: 0, unsure: 0, failed: 0 });
  await setChapterScope("c1", [ex], 0);
  assert.deepEqual(await tick(), { graded: 0, unsure: 0, failed: 0 });
  assert.equal(ai.length, 0);
  assert.equal((await one("sched_items", { id: p }))!.grader_id, null);
});

test("يصحح وحده: الدرجة تنحفظ وتوصل للطالب، والسؤال اللي ما جاوبه صفر بدون ما يسأل الخدمة", async () => {
  await saveRubric(q2, [{ text: "y = 1", points: 40 }], 1);
  const p = await paper(90, [1]);
  aiReply = gradeOk;
  ai.length = 0; tg.length = 0;
  const r = await tick();
  // الورقة اللي قبل (س1 وس2) وهاي (س1 بس)
  assert.deepEqual(r, { graded: 2, unsure: 0, failed: 0 });
  assert.ok(ai.every((c) => c.key === "secret-k" && c.route === "/bot/grade"));
  const call = ai.find((c) => c.body.max_points === 60)!;
  assert.deepEqual(call.body.steps.map((s: any) => s.points), [20, 40]);
  assert.equal(call.body.images.length, 1);
  const row = (await one("sched_items", { id: p }))!;
  assert.equal(row.grader_id, AI_GRADER);
  // 47.6 تصير 48، وس2 ما جاوبه فصفر
  assert.equal(row.total, 48);
  const marks = await find("question_marks", { item_id: p });
  assert.deepEqual(marks.map((m) => [m.q, m.mark]).sort(), [[1, 48], [2, 0]]);
  assert.ok(tg.some((c) => c.method === "sendMessage" && String(c.p.chat_id) === "90" && /تم تصحيح امتحان/.test(c.p.text) && /48/.test(c.p.text)), "🎨 الدرجة توصله برسائله (البطاقة، وإذا ما انرسمت كتابة)");
  assert.equal((await aiResultOf(p))![0].steps[0].reason, "صح");
  assert.equal(await staffName(AI_GRADER), "🤖 نظام التصحيح AI");
});

test("📷 صورة معتمة أو مهزوزة: الورقة تتصحح وتوصل للطالب عادي، والأستاذ واللي عنده صلاحية 📷 يتبلغون بالسؤال ورقم الصورة", async () => {
  const { photoFlags, photoAlert } = await import("../lib/aiGrade.ts");
  assert.deepEqual(photoFlags([{ problem: "" }, { problem: "blurred" }, { problem: "dark" }]), [{ page: 2, problem: "blurred" }, { page: 3, problem: "dark" }]);
  assert.deepEqual(photoFlags(undefined), []);
  assert.equal(photoAlert("طالب", "امتحان", [{ n: 1, score: 5, max: 5, review: false, reason: "", lines: [], steps: [] }]), "");
  await put("staff", { user_id: 42, name: "مساعد الصور", perms: "aiphoto" });
  const p = await paper(90, [1]);
  aiReply = () => Response.json({ score: 52, requires_review: false, review_reason: "", student_lines: ["x=2"], steps: [{ status: "correct", awarded: 30, possible: 30, reason: "صح", expected: "", student: "x=2" }], usage: [], photo_quality: [{ brightness: 4, sharpness: 30, problem: "dark" }] });
  ai.length = 0; tg.length = 0;
  assert.deepEqual(await tick(), { graded: 1, unsure: 0, failed: 0 });
  // الخدمة انسألت والدرجة انحفظت ووصلت للطالب: الصورة ما وگفت شي
  assert.equal(ai.length, 1);
  const row = (await one("sched_items", { id: p }))!;
  assert.deepEqual([row.grader_id, row.total], [AI_GRADER, 52]);
  assert.ok(tg.some((c) => c.method === "sendMessage" && String(c.p.chat_id) === "90" && /تم تصحيح امتحان/.test(c.p.text)));
  for (const who of ["1", "42"]) assert.ok(tg.some((c) => String(c.p.chat_id) === who && /صورة مو واضحة/.test(c.p.text ?? "") && /س1، الصورة 1: معتمة جداً/.test(c.p.text ?? "") && /ما توگفت/.test(c.p.text ?? "")), `تنبيه ${who}`);
  // التنبيه ما يوصل للطالب ولا للمصحح العادي
  assert.ok(!tg.some((c) => ["90", "41"].includes(String(c.p.chat_id)) && /صورة مو واضحة/.test(c.p.text ?? "")));
  assert.deepEqual((await aiResultOf(p))![0].photo, [{ page: 1, problem: "dark" }]);
});

test("الخدمة عطلانة: الورقة ترجع للمصححين، وبعد 3 محاولات يبطل يحاول عليها ويخبر صاحب البوت", async () => {
  const p = await paper(90, [1, 2]);
  aiReply = () => new Response("boom", { status: 500 });
  assert.deepEqual(await tick(), { graded: 0, unsure: 0, failed: 1 });
  let row = (await one("sched_items", { id: p }))!;
  assert.deepEqual([row.grader_id, row.graded_at], [null, null]);
  assert.equal((await find("question_marks", { item_id: p })).length, 0);
  await tick();
  tg.length = 0;
  await tick();
  assert.ok(tg.some((c) => String(c.p.chat_id) === "1" && /ما گدر يصحح ورقة/.test(c.p.text ?? "")));
  ai.length = 0;
  assert.deepEqual(await tick(), { graded: 0, unsure: 0, failed: 0 });
  assert.equal(ai.length, 0);
  // المصحح البشري يشوفها ويگدر ياخذها
  const open = await gradeAction({ initData: sign(41), action: "open", id: p }) as any;
  assert.equal(open.paper.id, p);
  row = (await one("sched_items", { id: p }))!;
  assert.equal(row.grader_id, 41);
});

test("صفحة المصحح الآلي: لصاحب البوت بس، وتطلع الخطوات من صورة الحل بدون ما تحفظها", async () => {
  await assert.rejects(aiGradeAction({ initData: sign(41), action: "list" }), /صلاحية|صاحب البوت/);
  aiReply = gradeOk;
  ai.length = 0;
  const d = await aiGradeAction({ initData: sign(1), action: "draft", id: q1 }) as any;
  assert.equal(ai[0].route, "/bot/rubric");
  assert.equal(ai[0].body.max_points, 60);
  assert.equal(ai[0].body.images.length, 1);
  assert.equal(d.draft.steps.length, 2);
  // ما انحفظت: الخطوات القديمة باقية
  assert.equal((await rubricOf(q1))![0].points, 20);
  const saved = await aiGradeAction({ initData: sign(1), action: "save", id: q1, steps: d.draft.steps }) as any;
  assert.equal(saved.ready, 2);
  await assert.rejects(aiGradeAction({ initData: sign(1), action: "save", id: q1, steps: [{ text: "x", points: 5 }] }), /لازم يساوي/);
  const off = await aiGradeAction({ initData: sign(1), action: "on", on: false }) as any;
  assert.equal(off.on, false);
});

test("ما متأكد: الورقة ما توصل للطالب، تروح للمصحح اللي اختاره صاحب البوت لهذا الفصل وتوصله رسالة", async () => {
  // الفحص اللي قبل طفاه من الصفحة
  await setAiOn(true);
  await setChapterScope("c1", [ex], 41);
  const p = await paper(90, [1, 2]);
  // قبل لا يجربها نظام التصحيح: ما تطلع للمصحح حتى ما ياخذها قبله
  const before = await gradeAction({ initData: sign(41), action: "list" }) as any;
  assert.ok(!JSON.stringify(before.groups).includes(`"id":${p},`));
  assert.equal(before.waiting?.some?.((w: any) => w.id === p) ?? false, false);
  aiReply = (route, body) => body.max_points === 40
    ? Response.json({ score: 10, requires_review: true, review_reason: "الخط ما ينقرا", steps: [], usage: [] })
    : gradeOk(route, body);
  tg.length = 0;
  assert.deepEqual(await tick(), { graded: 0, unsure: 1, failed: 0 });
  const row = (await one("sched_items", { id: p }))!;
  assert.deepEqual([row.grader_id, row.graded_at, row.total], [41, null, null]);
  // س1 الواثق منه انحفظت درجته، وس2 بس للمصحح
  assert.deepEqual((await find("question_marks", { item_id: p })).map((m) => [m.q, m.mark]), [[1, 48]]);
  assert.ok(!tg.some((c) => String(c.p.chat_id) === "90"));
  const msg = tg.find((c) => c.method === "sendMessage" && String(c.p.chat_id) === "41")!;
  assert.match(msg.p.text, /حوّل ورقة/);
  assert.match(msg.p.text, /طالب أول/);
  assert.match(msg.p.text, /س2: /);
  // المصحح يفتحها ويشوف شنو انطى نظام التصحيح
  const open = await gradeAction({ initData: sign(41), action: "open", id: p }) as any;
  assert.equal(open.paper.ai.find((q: any) => q.n === 2).review, true);
  assert.deepEqual(open.paper.questions.map((q: any) => [q.n, q.byAi, q.mark]), [[1, true, 48], [2, false, null]]);
  // ما يرجع ياخذها
  ai.length = 0;
  await tick();
  assert.equal(ai.length, 0);
  // المصحح ما يغير سؤال الذكاء، يصحح بس س2، وأجره على قد سؤال من سؤالين
  await assert.rejects(gradeAction({ initData: sign(41), action: "mark", id: p, q: 1, mark: 60 }), /صححه نظام التصحيح AI/);
  await gradeAction({ initData: sign(41), action: "mark", id: p, q: 2, mark: 30 });
  const { balanceOf } = await import("../lib/graderPay.ts");
  const { put: putRow } = await import("../lib/db.ts");
  await putRow("grader_pay", { user_id: 41, mandatory: 200, optional: 100, deduct: 0 });
  const { update: upd } = await import("../lib/db.ts");
  await upd("sched_items", { id: p }, { graded_at: stamp(), total: 78 });
  const b = await balanceOf(41);
  assert.equal(b.mand, 0.5);
  assert.equal(b.amount, 100);
  await upd("sched_items", { id: p }, { graded_at: null, total: null });
});

test("السجل والفلوس: كل ورقة وكلفتها حسب أسعار الموديلات", async () => {
  const d = await aiGradeAction({ initData: sign(1), action: "list" }) as any;
  assert.equal(d.money.all.unsure, 1);
  assert.ok(d.money.all.sent >= 2);
  // ورقة بسؤال واحد جاوبه: مليون توكن داخل بـ gpt-4o-mini = 0.15 دولار
  const one1 = d.log.find((r: any) => r.kind === "sent" && r.total === 48);
  assert.equal(one1.cost, 0.15);
  // خطوات من صورة الحل: مليون توكن طالع بـ gpt-5-mini = 2 دولار
  assert.equal(d.log.find((r: any) => r.kind === "rubric").cost, 2);
  assert.equal(d.log.find((r: any) => r.kind === "unsure").toName, "مصحح");
  const changed = await aiGradeAction({ initData: sign(1), action: "price", model: "gpt-4o-mini", in: 0.3, out: 1 }) as any;
  assert.equal(changed.log.find((r: any) => r.kind === "sent" && r.total === 48).cost, 0.3);
  assert.equal(d.chapters[0].grader, 41);
  assert.equal(d.chapters[0].exams[0].on, true);
  await assert.rejects(aiGradeAction({ initData: sign(1), action: "scope", slug: "c1", exams: [ex], grader: 90 }), /صلاحية التصحيح/);
});

test("صفحة الطلاب: أوراق الطالب ودرجاته وصورها محفوظة يم صاحب البوت", async () => {
  const { studentAction } = await import("../lib/studentApi.ts");
  const r = await studentAction({ initData: sign(1), action: "papers", id: 90 }) as any;
  assert.equal(r.papers.id, 90);
  const graded = r.papers.list.find((p: any) => p.total === 48);
  assert.equal(graded.ai, true);
  assert.equal(graded.grader, "🤖 نظام التصحيح AI");
  assert.deepEqual(graded.marks.map((m: any) => [m.n, m.mark, m.max]), [[1, 48, 60], [2, 0, 40]]);
  // نظام التصحيح ما يرسم على الورقة، فتنعرض صور جوابه
  assert.equal(graded.gradedPages, false);
  assert.deepEqual(graded.pages, ["ans/a.jpg"]);
  assert.ok(r.papers.list.some((p: any) => p.total === null));
  await assert.rejects(studentAction({ initData: sign(41), action: "papers", id: 90 }), /صلاحية/);
});

test("🧪 تجربة على جواب حقيقي: يرجع الدرجة والخطوات بس، ما يحفظ درجة ولا يدز رسالة، والكلفة بالسجل", async () => {
  const { aiGradeUpload } = await import("../lib/aiGradeApi.ts");
  const form = (uid: number, id: number, n = 1) => {
    const f = new FormData();
    f.set("initData", sign(uid)); f.set("action", "try"); f.set("id", String(id));
    for (let i = 0; i < n; i++) f.append("photo", new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "a.jpg", { type: "image/jpeg" }));
    return f;
  };
  await assert.rejects(aiGradeUpload(form(41, q1)), (e: any) => e.status === 403);
  await assert.rejects(aiGradeUpload(form(1, q1, 0)), /اختار صورة الجواب/);
  aiReply = gradeOk;
  ai.length = 0; tg.length = 0;
  const marks = (await find("question_marks")).length;
  const r: any = await aiGradeUpload(form(1, q1, 2));
  assert.equal(ai.length, 1);
  assert.equal(ai[0].route, "/bot/grade");
  assert.equal(ai[0].body.images.length, 2);
  assert.equal(ai[0].body.max_points, 60);
  assert.deepEqual([r.trial.id, r.trial.result.score, r.trial.result.max, r.trial.result.review], [q1, 48, 60, false]);
  assert.equal(r.trial.result.steps[0].status, "correct");
  assert.equal(tg.length, 0);
  assert.equal((await find("question_marks")).length, marks);
  assert.ok(r.log.some((x: any) => x.kind === "try" && x.cost > 0));
});

test("ورقة تجربة من صور حقيقية: طالب تجربة 1 يصححها نظام التصحيح AI، وطالب تجربة 2 تروح لصاحب البوت وما يمسها", async () => {
  const { studentUpload } = await import("../lib/studentApi.ts");
  await put("students", { user_id: -1, name: "طالب تجربة 1", exam: "إلكتروني", created: stamp() });
  await put("students", { user_id: -2, name: "طالب تجربة 2", exam: "إلكتروني", created: stamp() });
  const form = (sid: number, who: string) => {
    const f = new FormData();
    f.set("initData", sign(1)); f.set("action", "testPaper"); f.set("sid", String(sid)); f.set("vid", String(ver)); f.set("who", who);
    for (const q of [1, 2]) f.append(`q_${q}`, new File([new Uint8Array([0xff, 0xd8, 0xff, q])], "a.jpg", { type: "image/jpeg" }));
    return f;
  };
  await assert.rejects(studentUpload(form(90, "ai")), /اختار طالب تجربة/);
  await studentUpload(form(-1, "ai"));
  const r: any = await studentUpload(form(-2, "me"));
  assert.match(r.notice, /تنتظرك/);
  const a = (await find("sched_items", { user_id: -1 }))[0], b = (await find("sched_items", { user_id: -2 }))[0];
  assert.equal((await find("exam_answers", { item_id: a.id })).length, 2);
  assert.deepEqual([a.grader_id, b.grader_id], [AI_GRADER, 1], "ورقة مؤمل محجوزة إله من الرفع (2026-11-24)");
  // تعيد الرفع: الورقة القديمة تتبدل
  await studentUpload(form(-1, "ai"));
  assert.equal((await find("sched_items", { user_id: -1 })).length, 1);
  aiReply = gradeOk;
  for (let i = 0; i < 5; i++) await tick();
  const a2 = (await find("sched_items", { user_id: -1 }))[0];
  assert.equal(a2.grader_id, AI_GRADER);
  assert.ok(a2.graded_at);
  const b2 = (await one("sched_items", { id: b.id }))!;
  assert.deepEqual([b2.grader_id, b2.graded_at], [1, null]);
});

test("«طلّع واحفظ خطوات كل أسئلة الموضوع»: كل سؤال بيه صورة حل وما إله خطوات تنحفظ خطواته مباشرة", async () => {
  const e2 = await insert("bank_exams", { slug: "c9", chapter: "الجذور", ord: 1, title: "الجذور التربيعية", minutes: 60, pos: 1 });
  const va = await insert("bank_versions", { exam_id: e2, model: "A", kind: "mandatory", ok: 1 });
  const vb = await insert("bank_versions", { exam_id: e2, model: "B", kind: "mandatory", ok: 1 });
  const qa = await insert("bank_questions", { version_id: va, n: 1, max_mark: 20, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) });
  const qb = await insert("bank_questions", { version_id: vb, n: 1, max_mark: 20, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) });
  const qn = await insert("bank_questions", { version_id: vb, n: 2, max_mark: 20, q_file: "none/q.png", a_files: "[]" });
  aiReply = (route, body) => Response.json({ steps: [{ text: "x^2 - y^2 = 7", points: body.max_points / 2 }, { text: "x = 4", points: body.max_points / 2 }], usage: [] });
  ai.length = 0;
  const r: any = await aiGradeAction({ initData: sign(1), action: "draftAll", id: e2 });
  assert.equal(ai.filter((x) => x.route === "/bot/rubric").length, 2);
  assert.match(r.notice, /انحفظت خطوات 2 سؤال[\s\S]*1 سؤال بدون صورة حل/);
  assert.equal((await rubricOf(qa))!.length, 2);
  assert.equal((await rubricOf(qb))![1].points, 10);
  assert.equal(await rubricOf(qn), null);
  // مرة ثانية ما يعيد اللي انحفظ
  ai.length = 0;
  await aiGradeAction({ initData: sign(1), action: "draftAll", id: e2 });
  assert.equal(ai.length, 0);
});

test("«خطوات الفصل كله»: المواضيع المأشرة تدخل بالدور، والمؤقت يحفظها 8 بالدقيقة، واللي يفشل مرتين ينكتب", async () => {
  const { draftQueueTick } = await import("../lib/aiGrade.ts");
  const e3 = await insert("bank_exams", { slug: "c8", chapter: "فصل كبير", ord: 1, title: "موضوع 1", minutes: 60, pos: 1 });
  const e4 = await insert("bank_exams", { slug: "c8", chapter: "فصل كبير", ord: 2, title: "موضوع 2", minutes: 60, pos: 2 });
  const v3 = await insert("bank_versions", { exam_id: e3, model: "A", kind: "mandatory", ok: 1 });
  const v4 = await insert("bank_versions", { exam_id: e4, model: "A", kind: "mandatory", ok: 1 });
  const ids: number[] = [];
  for (let n = 1; n <= 10; n++) ids.push(await insert("bank_questions", { version_id: v3, n, max_mark: 10, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) }));
  const skip = await insert("bank_questions", { version_id: v4, n: 1, max_mark: 10, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) });
  aiReply = (route, body) => Response.json({ steps: [{ text: "x = 1", points: body.max_points }], usage: [] });
  const r: any = await aiGradeAction({ initData: sign(1), action: "draftChapter", exams: [e3] });
  assert.match(r.notice, /انحطت 10 سؤال بالدور/);
  assert.equal(r.draftQueue.left, 10);
  // الخدمة تفشل مرتين: السؤال يرجع لآخر الدور ويكمل
  const realReply = aiReply;
  let calls = 0;
  aiReply = (route, body) => { calls++; return calls === 1 || calls === 10 ? new Response("", { status: 500 }) : realReply(route, body); };
  const t1: any = await draftQueueTick(1);
  assert.equal(t1.done, 7);
  for (let i = 0; i < 4; i++) await draftQueueTick(1);
  const st: any = await aiGradeAction({ initData: sign(1), action: "list" });
  assert.equal(st.draftQueue.left, 0);
  assert.equal(await rubricOf(skip), null);
  const saved = (await Promise.all(ids.map((id) => rubricOf(id)))).filter(Boolean).length;
  assert.ok(saved >= 9, `انحفظ ${saved}`);
});

test("ورقة تجربة للذكاء وهو طافي، أو موضوعها مو مأشر: ترفض وتگول ليش، وصفحته تبين وين واقفة كل ورقة", async () => {
  const { studentUpload } = await import("../lib/studentApi.ts");
  const form = () => {
    const f = new FormData();
    f.set("initData", sign(1)); f.set("action", "testPaper"); f.set("sid", "-1"); f.set("vid", String(ver)); f.set("who", "ai");
    f.append("q_1", new File([new Uint8Array([0xff, 0xd8, 0xff, 9])], "a.jpg", { type: "image/jpeg" }));
    return f;
  };
  await setAiOn(false);
  await assert.rejects(studentUpload(form()), /نظام التصحيح AI طافي/);
  await setAiOn(true);
  // موضوعها مو مأشر: تنقبل هسه (طلبه 2026-11-24)، مؤمل يصحح ورقة التجربة بأي موضوع
  await setChapterScope("c1", [], 0);
  await studentUpload(form());
  await setChapterScope("c1", [ex], 0);
  await studentUpload(form());
  const r: any = await aiGradeAction({ initData: sign(1), action: "list" });
  const mine = r.pending.find((p: any) => p.name === "طالب تجربة 1");
  assert.match(mine.state, /بالدور|يصححها هسه/, "محجوزة إله من الرفع، فتطلع «يصححها هسه»");
});

test("يأشر مواضيع ويحفظ وهو طافي: نظام التصحيح AI يشتغل وحده", async () => {
  const { aiOn } = await import("../lib/aiGrade.ts");
  await setAiOn(false);
  const r: any = await aiGradeAction({ initData: sign(1), action: "scope", slug: "c1", exams: [ex], grader: 0 });
  assert.match(r.notice, /اشتغل/);
  assert.equal(await aiOn(), true);
});

test("ما متأكد وماكو مصحح محدد للفصل: الخبر يوصل لصاحب البوت ويا السبب، حتى الورقة ما تضيع", async () => {
  await setAiOn(true);
  await setChapterScope("c1", [ex], 0);
  const p = await paper(90, [1, 2]);
  aiReply = (route, body) => Response.json({ score: 5, requires_review: body.max_points === 40, review_reason: "قراءة الصورة فشلت", student_lines: [], steps: [], usage: [] });
  tg.length = 0;
  for (let i = 0; i < 4 && (await one("sched_items", { id: p }))!.grader_id !== null || i === 0; i++) await tick();
  const msg = tg.find((c) => c.method === "sendMessage" && String(c.p.chat_id) === "1" && /حوّل ورقة/.test(c.p.text));
  assert.ok(msg, "خبر لصاحب البوت");
  assert.match(msg!.p.text, /س2: قراءة الصورة فشلت/);
});

test("الحل النموذجي PDF للنموذج كله: الخطوات تنطلع من الـ PDF ويا رقم السؤال", async () => {
  fs.writeFileSync(path.join(tmp, "ans", "v.pdf"), Buffer.from("%PDF-1.4 fake"));
  const e5 = await insert("bank_exams", { slug: "c7", chapter: "القطوع", ord: 1, title: "القطع الناقص والزائد 3&4", minutes: 60, pos: 1 });
  const v5 = await insert("bank_versions", { exam_id: e5, model: "A", kind: "mandatory", ok: 1, answer_pdf: "ans/v.pdf" });
  const q3 = await insert("bank_questions", { version_id: v5, n: 3, max_mark: 20, q_file: "none/q.png", a_files: "[]" });
  aiReply = (route, body) => Response.json({ steps: [{ text: "x^2/a^2 + y^2/b^2 = 1", points: 20 }], usage: [] });
  ai.length = 0;
  const r: any = await aiGradeAction({ initData: sign(1), action: "draftAll", id: e5 });
  assert.match(r.notice, /انحفظت خطوات 1 سؤال/);
  assert.equal(ai[0].body.question, 3);
  assert.ok(ai[0].body.pdf && !ai[0].body.images);
  assert.equal((await rubricOf(q3))![0].points, 20);
  const page = r.chapters.find((c: any) => c.slug === "c7").exams[0].versions[0];
  assert.equal(page.pdf, true);
});

test("الورقة اللي صححها نظام التصحيح AI: الطالب يشوف بورقته كل خطوة صح لو غلط وليش بالعربي", async () => {
  const { myPaper } = await import("../lib/examRoom.ts");
  await setAiOn(true);
  await setChapterScope("c1", [ex], 0);
  const p = await paper(90, [1, 2]);
  aiReply = (route, body) => Response.json({ score: 10, requires_review: false, review_reason: "", note: "غلطت بالإشارة بآخر خطوة", student_lines: [], usage: [],
    steps: [{ status: "correct", awarded: 10, possible: 10, reason: "correct", reason_ar: "صح", expected: "x=2", student: "x=2" }, { status: "incorrect", awarded: 0, possible: 10, reason: "sign error", reason_ar: "غلط بالإشارة", expected: "y=-1", student: "y=1" }] });
  for (let i = 0; i < 4 && !(await one("sched_items", { id: p }))!.graded_at; i++) await tick();
  const view: any = await myPaper(90, p);
  assert.equal(view.ai.length, 2);
  assert.equal(view.ai[0].note, "غلطت بالإشارة بآخر خطوة");
  assert.deepEqual(view.ai[0].steps.map((s: any) => s.reason), ["صح", "غلط بالإشارة"]);
});

test("«🔁 خلي يعيد تصحيحها»: الورقة اللي حوّلها ترجع لدوره ويصححها", async () => {
  await setAiOn(true);
  await setChapterScope("c1", [ex], 0);
  const p = await paper(90, [1, 2]);
  aiReply = (route, body) => Response.json({ score: 5, requires_review: body.max_points === 40, review_reason: "قراءة الصورة فشلت", student_lines: [], steps: [], usage: [] });
  await tick();
  assert.equal((await one("sched_items", { id: p }))!.graded_at, null);
  const before: any = await aiGradeAction({ initData: sign(1), action: "list" });
  assert.ok(before.pending.find((x: any) => x.id === p).retry);
  await aiGradeAction({ initData: sign(1), action: "retry", id: p });
  aiReply = gradeOk;
  for (let i = 0; i < 4 && !(await one("sched_items", { id: p }))!.graded_at; i++) await tick();
  const row = (await one("sched_items", { id: p }))!;
  assert.ok(row.graded_at);
  assert.equal(row.grader_id, AI_GRADER);
});

test("اعتراض على سؤال صححه نظام التصحيح AI: هو يراجعه ويرد على الطالب، والمصحح ما يشوفه", async () => {
  const { aiObjectionsTick } = await import("../lib/gradeApi.ts");
  await setAiOn(true);
  await setChapterScope("c1", [ex], 0);
  const p = await paper(90, [1, 2]);
  aiReply = gradeOk;
  for (let i = 0; i < 4 && !(await one("sched_items", { id: p }))!.graded_at; i++) await tick();
  assert.equal((await one("sched_items", { id: p }))!.grader_id, AI_GRADER);
  const o1 = await insert("objections", { item_id: p, user_id: 90, q: 1, text: "حليتها بطريقة ثانية", voice: null, status: "open", old_mark: 48, new_mark: null, reason: null, created: stamp(), decided_at: null, decided_by: null });
  // المصحح والاعتراضات: ما تطلعله
  const g = await gradeAction({ initData: sign(1), action: "list" }) as any;
  assert.ok(!g.objections.some((x: any) => x.id === p));
  aiReply = (route, body) => route === "/bot/objection"
    ? Response.json({ accept: true, new_score: 55, reason: "طريقتك صحيحة", usage: [] })
    : gradeOk(route, body);
  tg.length = 0; ai.length = 0;
  await aiObjectionsTick();
  assert.equal(ai[0].route, "/bot/objection");
  assert.equal(ai[0].body.objection, "حليتها بطريقة ثانية");
  await (await import("../lib/aiGrade.ts")).aiJudgeObjection((await one("sched_items", { id: p }))!, 1, "س".repeat(2500), 48);
  assert.equal(ai.at(-1)!.body.objection.length, 2000);   // خدمة التصحيح ترفض الأطول
  const o = (await one("objections", { id: o1 }))!;
  assert.deepEqual([o.status, o.new_mark, o.decided_by], ["accepted", 55, AI_GRADER]);
  assert.equal((await find("question_marks", { item_id: p })).find((m) => m.q === 1)!.mark, 55);
  const msg = tg.find((c) => String(c.p.chat_id) === "90");
  assert.match(msg!.p.text, /رد نظام التصحيح AI على اعتراضك[\s\S]*طريقتك صحيحة/);
});

test("🎓 أول أوراق الموضوع للأستاذ: نظام التصحيح ما ياخذها، يصححها بالسر، ويتعلم من درجات الأستاذ", async () => {
  const { setCalib, shadowOf, calibList } = await import("../lib/aiGrade.ts");
  const { update: upd } = await import("../lib/db.ts");
  await setAiOn(true);
  const ex2 = await insert("bank_exams", { slug: "c6", chapter: "الفصل التاسع", ord: 1, title: "موضوع المعايرة", minutes: 60, pos: 9 });
  const v2 = await insert("bank_versions", { exam_id: ex2, model: "A", kind: "mandatory", ok: 1 });
  const qa = await insert("bank_questions", { version_id: v2, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(qa, [{ text: "a^2 = 1/4", points: 10 }], 1);
  const vB = await insert("bank_versions", { exam_id: ex2, model: "B", kind: "mandatory", ok: 1 });
  const qb = await insert("bank_questions", { version_id: vB, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(qb, [{ text: "x = 1", points: 10 }], 1);
  await setChapterScope("c6", [ex2], 0);
  await setCalib(2);
  await put("staff", { user_id: 42, name: "مساعد المعايرة", perms: "grade,aicalib" });
  const mk = async (uid: number) => {
    const id = await insert("sched_items", { user_id: uid, exam_id: ex2, at: `${todayStr()} 10:00`, status: "done", version_id: v2, started_at: stamp(), submitted_at: stamp() });
    await insert("exam_answers", { item_id: id, q: 1, file: "ans/a.jpg", created: stamp() });
    return id;
  };
  const [p1, p2, p3] = [await mk(95), await mk(96), await mk(97)];
  const test = await mk(-7);   // ورقة تجربة: ما تنحسب
  const seen: any[] = [];
  aiReply = (route, body) => { if (route === "/bot/grade") seen.push(body); return Response.json({ score: 6, requires_review: false, review_reason: "", student_lines: ["a^2=1/4"], steps: [{ status: "partial", awarded: 6, possible: 10, reason: "x", expected: "", student: "a^2=1/4" }], usage: [] }); };
  await tick();
  assert.deepEqual(await calibList(v2), [p1, p2]);
  // الأولى والثانية ما أخذها، بس صححها بالسر بدون أمثلة
  for (const p of [p1, p2]) {
    const row = (await one("sched_items", { id: p }))!;
    assert.deepEqual([row.grader_id, row.graded_at], [null, null]);
    assert.equal((await shadowOf(p))![0].score, 6);
  }
  assert.ok((await one("sched_items", { id: p3 }))!.graded_at);
  assert.ok((await one("sched_items", { id: test }))!.graded_at);
  // تطلع لصاحب البوت وللمساعد اللي عنده الصلاحية، والمصحح العادي ما يشوفها
  const ids = async (uid: number) => ((await gradeAction({ initData: sign(uid), action: "list" })) as any).waiting.map((w: any) => w.id);
  assert.ok(!(await ids(41)).includes(p1));
  assert.ok((await ids(42)).includes(p1));
  assert.ok((await ids(1)).includes(p2));
  // الأستاذ يصحح الأولى 10 من 10: الورقة الجاية تروح ويا مثال إن الأستاذ عطى أكثر
  await put("question_marks", { item_id: p1, q: 1, mark: 10 });
  await upd("sched_items", { id: p1 }, { graded_at: stamp(), total: 10, grader_id: 1 });
  seen.length = 0;
  const p4 = await mk(98);
  await tick();
  assert.ok((await one("sched_items", { id: p4 }))!.graded_at);
  const sent = seen.find((b) => b.max_points === 10)!;
  assert.deepEqual(sent.examples, [{ student: "a^2=1/4", ai: 6, teacher: 10 }]);
  // صفحة صاحب البوت: كم صحح، ودرجته جنب درجة نظام التصحيح
  const page = await aiGradeAction({ initData: sign(1), action: "list" }) as any;
  const t = page.calib.topics.find((x: any) => x.exam === ex2);
  assert.deepEqual([page.calib.n, t.done, t.of], [2, 1, 4]);
  assert.deepEqual(t.versions.map((v: any) => [v.model, v.done, v.of]), [["A", 1, 2], ["B", 0, 2]]);
  assert.deepEqual(t.versions[0].papers.map((p: any) => [p.teacher, p.ai]), [[10, 6], [null, 6]]);
  // النموذج B عدّه بروحه: أول ورقة بيه تبقى للأستاذ حتى لو A خلص
  const pb = await insert("sched_items", { user_id: 99, exam_id: ex2, at: `${todayStr()} 10:00`, status: "done", version_id: vB, started_at: stamp(), submitted_at: stamp() });
  await insert("exam_answers", { item_id: pb, q: 1, file: "ans/a.jpg", created: stamp() });
  await tick();
  assert.deepEqual(await calibList(vB), [pb]);
  assert.equal((await one("sched_items", { id: pb }))!.graded_at, null);
  await aiGradeAction({ initData: sign(1), action: "calib", n: 0 });
  assert.equal(((await aiGradeAction({ initData: sign(1), action: "list" })) as any).calib.n, 0);
});

test("نفس الصور ونفس الخطوات: النتيجة المحفوظة ترجع، بدون تصحيح جديد", async () => {
  process.env.AI_CACHE = "1";
  const { tryGrade } = await import("../lib/aiGrade.ts");
  let n = 0;
  aiReply = (route, body) => { if (route === "/bot/grade") n++; return Response.json({ score: 40 + n, requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [] }); };
  const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9, 9]);
  const a = await tryGrade(q1, [img]);
  const b = await tryGrade(q1, [img]);
  assert.equal(n, 1);
  assert.equal(a.score, b.score);
  // صورة ثانية: تتصحح
  await tryGrade(q1, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7])]);
  assert.equal(n, 2);
  process.env.AI_CACHE = "0";
});

test("👤 طالب يختاره صاحب البوت: أوراقه يصححها نظام التصحيح حتى لو الموضوع مو مأشر، والمرشحين حسب معدلهم", async () => {
  const { update: upd } = await import("../lib/db.ts");
  await setAiOn(true);
  const ex3 = await insert("bank_exams", { slug: "c5", chapter: "فصل الطلاب", ord: 1, title: "موضوع مو مأشر", minutes: 60, pos: 5 });
  const v3 = await insert("bank_versions", { exam_id: ex3, model: "A", kind: "mandatory", ok: 1 });
  const q3 = await insert("bank_questions", { version_id: v3, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(q3, [{ text: "x = 1", points: 10 }], 1);
  await put("students", { user_id: 300, name: "طالب ممتاز", exam: "إلكتروني", created: "2026-01-01 00:00" });
  // ثلاث أوراق قديمة مصححة بمعدل 90: يطلع مرشح
  for (const t of [88, 90, 92]) await insert("sched_items", { user_id: 300, exam_id: ex, at: stamp(), status: "done", version_id: ver, submitted_at: stamp(), graded_at: stamp(), total: t });
  let page = await aiGradeAction({ initData: sign(1), action: "list" }) as any;
  assert.ok(page.aiStudents.candidates.some((c: any) => c.id === 300 && c.avg === 90 && c.papers === 3));
  const mk = async () => {
    const id = await insert("sched_items", { user_id: 300, exam_id: ex3, at: stamp(), status: "done", version_id: v3, started_at: stamp(), submitted_at: stamp() });
    await insert("exam_answers", { item_id: id, q: 1, file: "ans/a.jpg", created: stamp() });
    return id;
  };
  aiReply = () => Response.json({ score: 9, requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [] });
  // قبل ما يختاره: الموضوع مو مأشر، فما ياخذها
  const p1 = await mk();
  await tick();
  assert.equal((await one("sched_items", { id: p1 }))!.graded_at, null);
  await upd("sched_items", { id: p1 }, { status: "cancelled" });
  page = await aiGradeAction({ initData: sign(1), action: "aiStudent", sid: 300, on: true }) as any;
  assert.ok(page.aiStudents.chosen.some((c: any) => c.id === 300));
  assert.ok(!page.aiStudents.candidates.some((c: any) => c.id === 300));
  const p2 = await mk();
  await tick();
  assert.ok((await one("sched_items", { id: p2 }))!.graded_at);
  await aiGradeAction({ initData: sign(1), action: "aiStudent", sid: 300, on: false });
  await assert.rejects(aiGradeAction({ initData: sign(41), action: "aiStudent", sid: 300, on: true }));
});

test("🎯 هذا الامتحان لمصححين معينين: الباقي ما يشوفون أوراقه، وبعد الوقت ترجع للكل", async () => {
  const { update: upd } = await import("../lib/db.ts");
  const ex4 = await insert("bank_exams", { slug: "c4", chapter: "فصل التحديد", ord: 1, title: "امتحان محدد", minutes: 60, pos: 4 });
  const v4 = await insert("bank_versions", { exam_id: ex4, model: "A", kind: "mandatory", ok: 1 });
  await insert("bank_questions", { version_id: v4, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  const p = await insert("sched_items", { user_id: 301, exam_id: ex4, at: stamp(), status: "done", version_id: v4, started_at: stamp(), submitted_at: stamp() });
  const sees = async (uid: number) => ((await gradeAction({ initData: sign(uid), action: "list" })) as any).waiting.some((w: any) => w.id === p);
  assert.equal(await sees(41), true);
  await assert.rejects(gradeAction({ initData: sign(41), action: "only", exam: ex4, ids: [41], until: "" }), /لصاحب البوت/);
  await gradeAction({ initData: sign(1), action: "only", exam: ex4, ids: [42], until: "" });
  assert.equal(await sees(41), false);
  assert.equal(await sees(42), true);
  assert.equal(await sees(1), true);
  // لحد وقت: وقت فايت ما ينقبل، وإذا خلص الوقت ترجع للكل
  await assert.rejects(gradeAction({ initData: sign(1), action: "only", exam: ex4, ids: [42], until: "2020-01-01T10:00" }), /فايت/);
  const { kvSet } = await import("../lib/db.ts");
  await kvSet("grade_only", JSON.stringify({ [ex4]: { ids: [42], until: "2020-01-01 10:00" } }));
  assert.equal(await sees(41), true);
  await upd("sched_items", { id: p }, { status: "cancelled" });
});

test("📝 امتحن بنفسك: امتحان حي باسم طالب تجربة، والقسم قبل الكاميرا، ويگدر يعيده", async () => {
  const { startTestExam } = await import("../lib/gradeApi.ts");
  const { openRoom, takeOath } = await import("../lib/examRoom.ts");
  const { schedSettings } = await import("../lib/schedApi.ts");
  const s = await schedSettings();
  await put("students", { user_id: -9, name: "طالب تجربة 9", curr: "عربي", exam: "إلكتروني", created: stamp() });
  await assert.rejects(startTestExam(90, ver), /طالب تجربة/);
  const a = await startTestExam(-9, ver);
  const room: any = await openRoom(-9, a, s);
  assert.equal(room.sworn, false);
  assert.match(room.oath, /طالب تجربة 9/);
  assert.equal(((await takeOath(-9, a, s, room.oath)) as any).sworn, true);
  // يعيدها: الورقة القديمة تنمسح، والقسم يرجع يطلع
  const b = await startTestExam(-9, ver);
  assert.equal(await one("sched_items", { id: a }), null);
  assert.equal(((await openRoom(-9, b, s)) as any).sworn, false);
  const { remove } = await import("../lib/db.ts");
  await remove("sched_items", { id: b });
});

test("➕ زيد طالب تجربة: الرقم الجاي، وما يستخدم رقم نظام التصحيح", async () => {
  const { addTestStudent } = await import("../lib/gradeApi.ts");
  const nums = [];
  for (let i = 0; i < 9; i++) nums.push(await addTestStudent());
  assert.equal(new Set(nums).size, 9);
  assert.ok(!nums.includes(7));
});

test("🚦 فقاعة السيطرة: مقاس الصورة ينقرا، والكتابة تنحط بأمان", async () => {
  const { bubbleHtml, imageSize } = await import("../lib/documents.ts");
  const png = Buffer.alloc(30); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(800, 16); png.writeUInt32BE(1100, 20);
  assert.deepEqual(imageSize(png), { w: 800, h: 1100 });
  assert.deepEqual(imageSize(Buffer.from("xx")), { w: 900, h: 1200 });
  const h = bubbleHtml("data:image/png;base64,AA", "وقف <b>حبيبي</b>", 900, 1200);
  assert.ok(h.includes("&lt;b&gt;") && !h.includes("<b>حبيبي"));
});

test("🔬 المقارنة: المصحح الثاني يصحح بالسر، وما يكتب درجة ولا يوصل شي للطالب، ويتأجل إذا أكو أوراق حقيقية", async () => {
  const { compareState, setCalib, shadowOf } = await import("../lib/aiGrade.ts");
  await setAiOn(true);
  await setCalib(1);
  const ex3 = await insert("bank_exams", { slug: "c77", chapter: "الفصل السابع", ord: 1, title: "موضوع المقارنة", minutes: 60, pos: 7 });
  const v3 = await insert("bank_versions", { exam_id: ex3, model: "A", kind: "mandatory", ok: 1 });
  const q3 = await insert("bank_questions", { version_id: v3, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(q3, [{ text: "x = 1", points: 10 }], 1);
  await setChapterScope("c77", [ex3], 0);
  const mk = async (uid: number) => {
    const id = await insert("sched_items", { user_id: uid, exam_id: ex3, at: `${todayStr()} 10:00`, status: "done", version_id: v3, started_at: stamp(), submitted_at: stamp() });
    await insert("exam_answers", { item_id: id, q: 1, file: "ans/a.jpg", created: stamp() });
    return id;
  };
  aiReply = (route, body) => route === "/bot/grade" ? Response.json({ score: body.engine === "photo" ? 9 : 6, requires_review: false, review_reason: "", student_lines: ["x=1"], steps: [{ status: "partial", awarded: 6, possible: 10, reason: "x", expected: "", student: "x=1" }], usage: [] }) : Response.json({});
  const held = await mk(120);          // من أول الأوراق: تبقى للأستاذ
  const live = await mk(121);          // ورقة حقيقية: هذي الدكة تصححها
  ai.length = 0;
  await tick();
  assert.ok((await one("sched_items", { id: live }))!.graded_at);
  assert.ok(!ai.some((c) => c.body.engine === "photo"), "ما يشتغل والدكة بيها أوراق حقيقية");
  for (let i = 0; i < 12; i++) await tick();
  const sentBefore = tg.length;
  const photo = ai.filter((c) => c.body.engine === "photo");
  assert.ok(photo.length >= 1);
  assert.equal(photo[0].body.feedback, false);
  // الورقة المحجوزة: بدون درجة، وبدون مصحح، والتصحيح المخفي الحالي بقى مثل ما هو
  const row = (await one("sched_items", { id: held }))!;
  assert.deepEqual([row.grader_id, row.graded_at], [null, null]);
  assert.equal(await one("question_marks", { item_id: held, q: 1 }), null);
  assert.equal((await shadowOf(held))![0].score, 6);
  const { update: upd } = await import("../lib/db.ts");
  await upd("sched_items", { id: held }, { graded_at: stamp(), total: 8, grader_id: 1 });
  const c = await compareState(async () => "طالب", {});
  const r = c.rows.find((x: any) => x.id === held)!;
  assert.deepEqual([r.teacher, r.current, r.photo], [8, 6, 9]);
  assert.equal(c.photoGap !== null && c.currentGap !== null, true);
  await tick();
  assert.equal(tg.slice(sentBefore).filter((m) => String(m.p.chat_id) === "120").length, 0);
});

test("🔀 الحل النموذجي بطريقتين: كل طريقة تنحفظ بدرجة السؤال كاملة، والطالب ينحسب له على الطريقة اللي حل بيها", async () => {
  const { rubricFull, tryGrade, aiJudgeObjection, setCalib } = await import("../lib/aiGrade.ts");
  const { myPaper } = await import("../lib/examRoom.ts");
  await setCalib(0);
  const e9 = await insert("bank_exams", { slug: "c2m", chapter: "الأعداد المركبة", ord: 1, title: "قبل x و y", minutes: 60, pos: 1 });
  const vA = await insert("bank_versions", { exam_id: e9, model: "A", kind: "mandatory", ok: 1 });
  const vB = await insert("bank_versions", { exam_id: e9, model: "B", kind: "mandatory", ok: 1 });
  const qa = await insert("bank_questions", { version_id: vA, n: 1, max_mark: 15, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) });
  const qb = await insert("bank_questions", { version_id: vB, n: 1, max_mark: 15, q_file: "none/q.png", a_files: JSON.stringify(["ans/sol.png"]) });
  const first = [{ text: "(4i+2i^2)/(-2+i-6i+3i^2)", points: 3 }, { text: "(-2+4i)/(-5-5i) * (-5+5i)/(-5+5i)", points: 2 }, { text: "(10-30i-20)/50", points: 5 }, { text: "-1/5 - 3/5 i", points: 5 }];
  const second = [{ text: "2i/(-1-3i) * (-1+3i)/(-1+3i) * (2+i)/(2-i) * (2+i)/(2+i)", points: 3 }, { text: "(-6-2i)/10 * (3+4i)/5", points: 5 }, { text: "(-10-30i)/50", points: 4 }, { text: "-1/5 - 3/5 i", points: 3 }];
  const rows = (list: typeof first, got: number) => list.map((s, i) => ({ status: got >= 15 || i === 0 ? "correct" : "incorrect", awarded: got >= 15 ? s.points : i === 0 ? got : 0, possible: s.points, reason: "", reason_ar: "", expected: `EN ${s.text}`, student: "" }));
  // الطالب حل بالطريقة الثانية: بخطوات الأولى ياخذ 6، وبخطوات الثانية 15
  let viaFirst = 6, viaSecond = 15;
  aiReply = (route, body) => {
    if (route === "/bot/rubric") return Response.json({ steps: first, alternatives: [second], marks_written: true, issues: [], usage: [] });
    if (route === "/bot/objection") return Response.json({ accept: false, new_score: 15, reason: "الدرجة صحيحة", usage: [] });
    const main = body.steps[0].text === first[0].text;
    return Response.json({ score: main ? viaFirst : viaSecond, requires_review: false, review_reason: "", student_lines: ["x"], steps: rows(main ? first : second, main ? viaFirst : viaSecond), usage: [{ model: "m", calls: 1, input: 10, output: 0 }] });
  };
  // «طلّع الخطوات»: كل طريقة ترجع لحالها، وما تنحفظ لحد ما يدوس حفظ
  const d: any = await aiGradeAction({ initData: sign(1), action: "draft", id: qa });
  assert.deepEqual([d.draft.steps.map((s: any) => s.points), d.draft.alts.map((a: any) => a.map((s: any) => s.points))], [[3, 2, 5, 5], [[3, 5, 4, 3]]]);
  assert.match(d.notice, /2 طرق/);
  assert.equal(await rubricFull(qa), null);
  // طريقة مجموعها مو درجة السؤال ما تنحفظ
  await assert.rejects(aiGradeAction({ initData: sign(1), action: "save", id: qa, steps: first, alts: [second.slice(0, 3)] }), /بالطريقة الثانية 12 ولازم يساوي درجة السؤال 15/);
  const saved: any = await aiGradeAction({ initData: sign(1), action: "save", id: qa, steps: d.draft.steps, alts: d.draft.alts });
  const shown = saved.chapters.find((c: any) => c.slug === "c2m").exams[0].versions[0].questions[0];
  assert.deepEqual([shown.steps.length, shown.alts.length, shown.alts[0][1].points], [4, 1, 5]);
  // تعديل الطريقة الأولى من صفحة قديمة (ما ترسل الطرق الثانية): الطريقة الثانية تبقى
  await saveRubric(qa, [{ ...first[0], points: 4 }, { ...first[1], points: 1 }, first[2], first[3]], 1);
  assert.deepEqual([(await rubricFull(qa))!.steps[0].points, (await rubricFull(qa))!.alts.length], [4, 1]);
  await saveRubric(qa, first, 1);
  // «طلّع واحفظ خطوات كل أسئلة الموضوع» يحفظ الطريقتين هم
  await aiGradeAction({ initData: sign(1), action: "draftAll", id: e9 });
  assert.deepEqual((await rubricFull(qb))!.alts[0].map((s) => s.points), [3, 5, 4, 3]);

  // 🧪 التجربة: ينحسب له الأعلى، ومكتوب بأي طريقة
  const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 5, 5]);
  ai.length = 0;
  const t = await tryGrade(qa, [img]);
  assert.deepEqual([t.score, t.method, ai.filter((c) => c.route === "/bot/grade").length], [15, 2, 2]);
  assert.deepEqual(ai[1].body.steps.map((s: any) => s.points), [3, 5, 4, 3]);
  // أخذها كاملة بالطريقة الأولى: ما يسأل عن الثانية
  viaFirst = 15; ai.length = 0;
  const full = await tryGrade(qa, [img]);
  assert.deepEqual([full.score, full.method, ai.length], [15, undefined, 1]);
  // الطريقة الثانية ما زادته: تبقى درجة الأولى
  viaFirst = 6; viaSecond = 4;
  const low = await tryGrade(qa, [img]);
  assert.deepEqual([low.score, low.method], [6, undefined]);

  // ورقة حقيقية: الدرجة الأعلى توصل للطالب، وكلفة التصحيحين تنحسب، والحل المعروض والاعتراض على نفس الطريقة
  viaSecond = 15;
  await setAiOn(true);
  await setChapterScope("c2m", [e9], 0);
  const p = await insert("sched_items", { user_id: 90, exam_id: e9, at: `${todayStr()} 11:00`, status: "done", version_id: vA, started_at: stamp(), submitted_at: stamp() });
  await insert("exam_answers", { item_id: p, q: 1, file: "ans/a.jpg", created: stamp() });
  for (let i = 0; i < 4 && !(await one("sched_items", { id: p }))!.graded_at; i++) await tick();
  assert.deepEqual([(await one("sched_items", { id: p }))!.total, (await aiResultOf(p))![0].method], [15, 2]);
  const logged: any = await aiGradeAction({ initData: sign(1), action: "list" });
  assert.ok(logged.log.some((r: any) => r.kind === "sent" && r.item === p));
  const view: any = await myPaper(90, p);
  assert.deepEqual(view.ai[0].steps.map((s: any) => s.expected), second.map((s) => s.text));
  ai.length = 0;
  await aiJudgeObjection((await one("sched_items", { id: p }))!, 1, "أستحق أكثر", 15);
  assert.deepEqual([ai[0].route, ai[0].body.steps[0].text], ["/bot/objection", second[0].text]);
});

// ───── الوضع العادي من 2026-11-13: ولا ورقة تنرفض ولا تنتظر مصحح. فوگ، AI_HOLD_UNSURE=1 يفحص الطريقة القديمة (التحويل)
test("ورقة بيها ملاحظة تتصحح كلها وتوصل للطالب، والمسؤول يتبلغ بالسؤال والسبب", async () => {
  const { issueAlert } = await import("../lib/aiGrade.ts");
  delete process.env.AI_HOLD_UNSURE;
  try {
    const exN = await insert("bank_exams", { slug: "c9n", chapter: "فصل الملاحظات", ord: 1, title: "امتحان الملاحظات", minutes: 60, pos: 9 });
    const vN = await insert("bank_versions", { exam_id: exN, model: "A", kind: "mandatory", ok: 1 });
    const n1 = await insert("bank_questions", { version_id: vN, n: 1, max_mark: 60, q_file: "none/q1.png", a_files: "[]" });
    const n2 = await insert("bank_questions", { version_id: vN, n: 2, max_mark: 40, q_file: "none/q2.png", a_files: "[]" });
    await saveRubric(n1, [{ text: "x = 1", points: 60 }], 1);
    await saveRubric(n2, [{ text: "y = 2", points: 40 }], 1);
    await put("students", { user_id: 96, name: "طالب الملاحظة", exam: "إلكتروني", created: "2026-01-01 00:00" });
    await setAiOn(true);
    await setChapterScope("c9n", [exN], 41);
    const p = await insert("sched_items", { user_id: 96, exam_id: exN, at: `${todayStr()} 10:00`, status: "done", version_id: vN, started_at: stamp(), submitted_at: stamp() });
    for (const q of [1, 2]) await insert("exam_answers", { item_id: p, q, file: "ans/a.jpg", created: stamp() });
    aiReply = (route, body) => Response.json(body.max_points === 40
      ? { score: 10, requires_review: true, review_reason: "الخط ما ينقرا", steps: [], usage: [] }
      : { score: 48, requires_review: false, review_reason: "", steps: [], usage: [] });
    tg.length = 0;
    const r: any = await tick();
    assert.equal(r.unsure, 0);
    assert.equal(r.failed, 0);
    assert.equal(r.noted, 1);
    // الورقة اتصححت كلها بنفس الدكة: السؤالين انحفظت درجتهم وما راحت لمصحح
    const row = (await one("sched_items", { id: p }))!;
    assert.equal(row.grader_id, AI_GRADER);
    assert.ok(row.graded_at);
    assert.deepEqual((await find("question_marks", { item_id: p })).map((m) => [m.q, m.mark]).sort(), [[1, 48], [2, 10]]);
    // المسؤول عن الفصل يتبلغ بالسؤال ودرجته والسبب، ورسالته مو «حوّل ورقة»
    const msg = tg.find((c) => c.method === "sendMessage" && String(c.p.chat_id) === "41" && /وبيها ملاحظة/.test(c.p.text))!;
    assert.ok(msg, "المسؤول ما تبلغ");
    assert.match(msg.p.text, /طالب الملاحظة/);
    assert.match(msg.p.text, /س2 \(10\/40\): الخط ما ينقرا/);
    assert.match(msg.p.text, /وصلت درجتها للطالب/);
    assert.ok(!tg.some((c) => /حوّل ورقة/.test(String(c.p.text ?? ""))));
    assert.equal(issueAlert("x", "y", [{ n: 1, score: 5, max: 5, review: false, reason: "", lines: [], steps: [] }]), "");
  } finally {
    process.env.AI_HOLD_UNSURE = "1";
  }
});

test("حد الكلفة اليومي تنبيه بس: التصحيح ما يوگف", async () => {
  process.env.AI_DAILY_USD_CAP = "0.000001";
  try {
    tg.length = 0;
    const r: any = await tick();
    assert.equal(r.capped, undefined);   // قبل: يرجع capped وما يصحح شي
    assert.equal(r.off, undefined);
  } finally {
    delete process.env.AI_DAILY_USD_CAP;
  }
});

test("🔀 خدمة تعرف الطرق: كل طرق الحل تروح بطلب واحد، والدرجة على الطريقة اللي ترجعها الخدمة", async () => {
  const { tryGrade } = await import("../lib/aiGrade.ts");
  const e8 = await insert("bank_exams", { slug: "c8w", chapter: "فصل الطرق", ord: 1, title: "طرق بطلب واحد", minutes: 60, pos: 8 });
  const v8 = await insert("bank_versions", { exam_id: e8, model: "A", kind: "mandatory", ok: 1 });
  const q8 = await insert("bank_questions", { version_id: v8, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  const first = [{ text: "(x-2)(x-3) = 0", points: 6 }, { text: "x = 2 or x = 3", points: 4 }];
  const second = [{ text: "x = (5 ± 1)/2", points: 6 }, { text: "x = 2 or x = 3", points: 4 }];
  await saveRubric(q8, first, 1, [second]);
  aiReply = (route, body) => Response.json({ score: 10, method: body.alternatives ? 2 : 1, methods_checked: 1 + (body.alternatives?.length ?? 0), requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [] });
  ai.length = 0;
  const t = await tryGrade(q8, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7, 7])]);
  const calls = ai.filter((c) => c.route === "/bot/grade");
  assert.equal(calls.length, 1);                                        // طلب واحد بدل طلب لكل طريقة
  assert.deepEqual(calls[0].body.alternatives.map((w: any) => w.map((s: any) => s.text)), [second.map((s) => s.text)]);
  assert.deepEqual([t.score, t.method, t.ways], [10, 2, 2]);
});

test("ورقة بيها جواب ملف كامل (مو لسؤال معين) تتصحح: الملف يروح ويا كل سؤال", async () => {
  const { tryGrade: _unused } = await import("../lib/aiGrade.ts");
  const e7 = await insert("bank_exams", { slug: "c7w", chapter: "فصل الملف الكامل", ord: 1, title: "ملف كامل", minutes: 60, pos: 7 });
  const v7 = await insert("bank_versions", { exam_id: e7, model: "A", kind: "mandatory", ok: 1 });
  const a1 = await insert("bank_questions", { version_id: v7, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  const a2 = await insert("bank_questions", { version_id: v7, n: 2, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(a1, [{ text: "x = 1", points: 10 }], 1);
  await saveRubric(a2, [{ text: "y = 2", points: 10 }], 1);
  await setAiOn(true);
  await setChapterScope("c7w", [e7], 0);
  await put("students", { user_id: 97, name: "طالب الملف", exam: "إلكتروني", created: "2026-01-01 00:00" });
  const p = await insert("sched_items", { user_id: 97, exam_id: e7, at: `${todayStr()} 12:00`, status: "done", version_id: v7, started_at: stamp(), submitted_at: stamp() });
  await insert("exam_answers", { item_id: p, q: null, file: "ans/a.jpg", created: stamp() });     // صفحة الورقة كلها
  aiReply = (route, body) => Response.json({ score: 7, requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [] });
  ai.length = 0;
  for (let i = 0; i < 3 && !(await one("sched_items", { id: p }))!.graded_at; i++) await tick();
  const row = (await one("sched_items", { id: p }))!;
  assert.ok(row.graded_at, "الورقة ما اتصححت");
  assert.deepEqual((await find("question_marks", { item_id: p })).map((m) => [m.q, m.mark]).sort(), [[1, 7], [2, 7]]);
  assert.equal(ai.filter((c) => c.route === "/bot/grade").every((c) => c.body.images.length === 1), true);
});

// فحص الخطوات بالجبر: AI_RUBRIC_CHECK=1 (قرار صاحب البوت) يرفض الحفظ، و AI_RUBRIC_CHECK=note يحفظ ويبلغ صاحب البوت بس
test("فحص الخطوات بالجبر: «1» ما يحفظ الخطوة الغلط، «note» يحفظها ويبلغ صاحب البوت", async () => {
  const eR = await insert("bank_exams", { slug: "c6r", chapter: "فصل الفحص", ord: 1, title: "فحص الخطوات", minutes: 60, pos: 6 });
  const vR = await insert("bank_versions", { exam_id: eR, model: "A", kind: "mandatory", ok: 1 });
  const qR = await insert("bank_questions", { version_id: vR, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  const bad = [{ text: "x^2 = 4", points: 5 }, { text: "x = 3", points: 5 }];
  aiReply = (route) => Response.json(route === "/bot/rubric/check" ? { issues: [{ step: 2, severity: "error", message: "x = 3 ما تحقق x^2 = 4" }] } : {});
  const before = process.env.AI_RUBRIC_CHECK;
  try {
    process.env.AI_RUBRIC_CHECK = "1";
    await assert.rejects(saveRubric(qR, bad, 1), /الخطوة 2: x = 3 ما تحقق/);
    assert.equal(await rubricOf(qR), null);
    process.env.AI_RUBRIC_CHECK = "note";
    tg.length = 0;
    await saveRubric(qR, bad, 1);
    assert.deepEqual((await rubricOf(qR))!.map((s) => s.text), ["x^2 = 4", "x = 3"]);
    assert.ok(tg.some((c) => c.method === "sendMessage" && String(c.p.chat_id) === "1" && /فحص الجبر/.test(c.p.text)));
  } finally {
    if (before === undefined) delete process.env.AI_RUBRIC_CHECK; else process.env.AI_RUBRIC_CHECK = before;
  }
});

test("الاعتراض على ورقة جوابها ملف كامل (مو لسؤال معين): الملف يروح ويا الاعتراض", async () => {
  const { aiJudgeObjection } = await import("../lib/aiGrade.ts");
  const e5 = await insert("bank_exams", { slug: "c5w", chapter: "فصل اعتراض الملف", ord: 1, title: "اعتراض ملف كامل", minutes: 60, pos: 5 });
  const v5 = await insert("bank_versions", { exam_id: e5, model: "A", kind: "mandatory", ok: 1 });
  const b1 = await insert("bank_questions", { version_id: v5, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(b1, [{ text: "x = 1", points: 10 }], 1);
  const p = await insert("sched_items", { user_id: 98, exam_id: e5, at: `${todayStr()} 13:00`, status: "done", version_id: v5, started_at: stamp(), submitted_at: stamp() });
  await insert("exam_answers", { item_id: p, q: null, file: "ans/a.jpg", created: stamp() });
  aiReply = () => Response.json({ accept: true, new_score: 9, reason: "صح", usage: [] });
  ai.length = 0;
  const r = await aiJudgeObjection((await one("sched_items", { id: p }))!, 1, "أستحق أكثر", 7);
  assert.equal(ai[0].route, "/bot/objection");
  assert.equal(ai[0].body.images.length, 1);
  assert.deepEqual([r.accept, r.mark], [true, 9]);
});

test("⚖️ شدة التصحيح لكل موضوع: الأصل متساهل (حتى الموضوع الجديد)، وتتغير من صفحة الفصل، وتروح للخدمة ويا كل سؤال", async () => {
  const { tryGrade, aiSettings, strictOf } = await import("../lib/aiGrade.ts");
  const e4 = await insert("bank_exams", { slug: "c4s", chapter: "فصل الشدة", ord: 1, title: "شدة 1", minutes: 60, pos: 4 });
  const e4b = await insert("bank_exams", { slug: "c4s", chapter: "فصل الشدة", ord: 2, title: "شدة 2", minutes: 60, pos: 5 });
  const v4 = await insert("bank_versions", { exam_id: e4, model: "A", kind: "mandatory", ok: 1 });
  const s4 = await insert("bank_questions", { version_id: v4, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(s4, [{ text: "x = 1", points: 10 }], 1);
  aiReply = () => Response.json({ score: 5, requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [], methods_checked: 1 });
  // موضوع ما اختار له أحد شدة: متساهل
  assert.equal(await strictOf(e4), "lenient");
  ai.length = 0;
  await tryGrade(s4, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 3])]);
  assert.equal(ai.find((c) => c.route === "/bot/grade")!.body.strictness, "lenient");
  await setChapterScope("c4s", [e4, e4b], 0, { [e4]: "strict", [e4b]: "standard" });
  assert.deepEqual([await strictOf(e4), await strictOf(e4b)], ["strict", "standard"]);
  ai.length = 0;
  await tryGrade(s4, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 4, 4])]);
  assert.equal(ai.find((c) => c.route === "/bot/grade")!.body.strictness, "strict");
  // رجعها متساهل أو قيمة غلط: ترجع للأصل وما تنحفظ
  await setChapterScope("c4s", [e4], 0, { [e4]: "lenient", [e4b]: "nonsense" });
  assert.deepEqual((await aiSettings()).strict, {});
  // حفظ الفصل بدون شدة (صفحة قديمة) ما يمسح الشدة
  await setChapterScope("c4s", [e4], 0, { [e4]: "strict" });
  await setChapterScope("c4s", [e4], 0);
  assert.equal(await strictOf(e4), "strict");
});

test("⚖️ تبديل الشدة ما يعيد قراءة الورقة: نفس القراءة، ودرجات كل شدة منها (المتساهل ما ينزل تحت العادي)", async () => {
  const { tryGrade, atLevel } = await import("../lib/aiGrade.ts");
  const e3 = await insert("bank_exams", { slug: "c3l", chapter: "فصل القراءة", ord: 1, title: "قراءة وحدة", minutes: 60, pos: 3 });
  const v3 = await insert("bank_versions", { exam_id: e3, model: "A", kind: "mandatory", ok: 1 });
  const l3 = await insert("bank_questions", { version_id: v3, n: 1, max_mark: 8, q_file: "none/q.png", a_files: "[]" });
  await saveRubric(l3, [{ text: "x^2 = 4", points: 4 }, { text: "x = ±2", points: 4 }], 1);
  const by = { lenient: { score: 7, method: 1, awarded: [4, 3] }, standard: { score: 6, method: 1, awarded: [4, 2] }, strict: { score: 4, method: 1, awarded: [4, 0] } };
  aiReply = (route, body) => route === "/bot/grade"
    ? Response.json({ score: by[body.strictness as "lenient"].score, by_strictness: by, requires_review: false, review_reason: "", student_lines: [], usage: [], methods_checked: 1,
        steps: [{ status: "correct", awarded: 4, possible: 4 }, { status: "partially_correct", awarded: by[body.strictness as "lenient"].awarded[1], possible: 4 }] })
    : Response.json({});
  const img = [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 3, 3])];
  const before = process.env.AI_CACHE;
  process.env.AI_CACHE = "1";
  try {
    ai.length = 0;
    const a = await tryGrade(l3, img);                    // موضوع بلا شدة مختارة: متساهل
    await setChapterScope("c3l", [e3], 0, { [e3]: "strict" });
    const b = await tryGrade(l3, img);
    await setChapterScope("c3l", [e3], 0, { [e3]: "standard" });
    const c = await tryGrade(l3, img);
    assert.equal(ai.filter((x) => x.route === "/bot/grade").length, 1);   // انقرت مرة وحدة بس
    assert.deepEqual([a.score, b.score, c.score], [7, 4, 6]);
    assert.deepEqual([a.steps[1].awarded, b.steps[1].awarded, c.steps[1].awarded], [3, 0, 2]);
  } finally {
    if (before === undefined) delete process.env.AI_CACHE; else process.env.AI_CACHE = before;
  }
  // نتيجة بلا درجات الشدات (محرك الرسم أو خدمة قديمة) تبقى مثل ما هي
  const plain = { n: 1, score: 5, max: 8, review: false, reason: "", lines: [], steps: [], level: "standard" as const };
  assert.equal(atLevel(plain, "strict"), plain);
});

test("📚 فصل السؤال ونوعه: ينحفظون ويا الخطوات، يروحون للخدمة ويا كل ورقة، وتعديل الخطوات بدونهم ما يمسحهم", async () => {
  const { tryGrade, rubricFull } = await import("../lib/aiGrade.ts");
  const e9 = await insert("bank_exams", { slug: "c9ch", chapter: "فصل التكامل", ord: 1, title: "تكامل", minutes: 60, pos: 9 });
  const v9 = await insert("bank_versions", { exam_id: e9, model: "A", kind: "mandatory", ok: 1 });
  const q9 = await insert("bank_questions", { version_id: v9, n: 1, max_mark: 10, q_file: "none/q.png", a_files: "[]" });
  const steps = [{ text: "∫(3x^2 + 1)dx", points: 4 }, { text: "x^3 + x + c", points: 6 }];
  await saveRubric(q9, steps, 1, undefined, { figure: "none", chapter: "integration" });
  assert.deepEqual([(await rubricFull(q9))!.chapter, (await rubricFull(q9))!.figure], ["integration", "none"]);
  // صفحة قديمة ما ترسل الفصل: يبقى المحفوظ
  await saveRubric(q9, steps, 1);
  assert.equal((await rubricFull(q9))!.chapter, "integration");
  // فصل ما موجود يرجع تلقائي
  await saveRubric(q9, steps, 1, undefined, { chapter: "chapter9" });
  assert.equal((await rubricFull(q9))!.chapter, "auto");
  await saveRubric(q9, steps, 1, undefined, { chapter: "differential_equations", figure: "graph", fn: "y = x^2" });
  aiReply = () => Response.json({ score: 10, requires_review: false, review_reason: "", student_lines: [], steps: [], usage: [] });
  ai.length = 0;
  await tryGrade(q9, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 9])]);
  const call = ai.find((c) => c.route === "/bot/grade")!;
  assert.deepEqual([call.body.chapter, call.body.figure, call.body.figure_function], ["differential_equations", "graph", "y = x^2"]);
  // تلقائي ما ينرسل: الخدمة تعرف الفصل من كلمات الخطوات
  await saveRubric(q9, steps, 1, undefined, { chapter: "auto", figure: "auto", fn: "" });
  ai.length = 0;
  await tryGrade(q9, [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8])]);
  const plain = ai.find((c) => c.route === "/bot/grade")!;
  assert.deepEqual(["chapter" in plain.body, "figure" in plain.body], [false, false]);
});

test("الكلام يطابق الدرجة: «صح» يم خطوة نقصت درجتها يتبدل، و«غلط» يم خطوة كاملة يصير «صح»، والمدح على درجة ناقصة يتبدل", async () => {
  const { agreeSteps, agreeNote } = await import("../lib/aiGrade.ts");
  const base = { expected: "", student: "" } as any;
  const out = agreeSteps([
    { ...base, status: "correct", awarded: 1, possible: 3, reason_ar: "صح، أحسنت" },
    { ...base, status: "incorrect", awarded: 2, possible: 2, reason_ar: "غلط بالإشارة" },
    { ...base, status: "correct", awarded: 0, possible: 2, reason_ar: "ممتاز" },
    { ...base, status: "correct", awarded: 0, possible: 2, reason_en: "Correct" },
    { ...base, status: "uncertain", awarded: 0, possible: 2, reason_ar: "صح" },
  ]);
  assert.deepEqual(out.map((s) => [s.status, s.reason_ar ?? s.reason_en]),
    [["partially_correct", "ناقصة"], ["correct", "صح"], ["incorrect", "غلط"], ["incorrect", "Wrong"], ["uncertain", "صح"]]);
  assert.equal(agreeNote("ممتاز، أحسنت", 6, 10), "راجع الخطوات اللي نقصت درجتها");
  assert.equal(agreeNote("Excellent work", 6, 10), "Check the steps that lost marks");
  assert.equal(agreeNote("ممتاز", 10, 10), "ممتاز");
  assert.equal(agreeNote("انتبه للإشارة", 6, 10), "انتبه للإشارة");
});

test("📚 فصل السؤال يتحدد من فصل امتحانه: إعادة الفصل تاخذ فصلها، ونصف السنة تلقائي", async () => {
  const { chapterOfExam } = await import("../lib/aiGrade.ts");
  assert.equal(chapterOfExam("ch3", "الاشتقاق 1&2"), "derivatives");
  assert.equal(chapterOfExam("ch1", "ديموافر"), "complex");
  assert.equal(chapterOfExam("ch5", "المعادلات"), "differential_equations");
  assert.equal(chapterOfExam("ch3", "إعادة الفصل الثاني"), "conics");
  assert.equal(chapterOfExam("ch3", "نصف السنة"), "auto");
  assert.equal(chapterOfExam("", "امتحان"), "auto");
});

test("تصحيح قصي: خطوة نقصت درجتها ما ينكتب عليها «صح»، وقواعد الفصول موجودة لكل فصل", async () => {
  const { stepNoteAgrees, CHAPTER_RULES } = await import("../lib/qusayGrade.ts");
  assert.equal(stepNoteAgrees("صح", 0, 2), "غلط");
  assert.equal(stepNoteAgrees("ممتاز", 1, 2), "ناقصة");
  assert.equal(stepNoteAgrees("نسيت +c", 1, 2), "نسيت +c");
  for (const k of ["complex", "conics", "derivatives", "integration", "differential_equations"]) assert.ok(CHAPTER_RULES[k].length > 50, k);
  assert.match(CHAPTER_RULES.integration, /HALF/);
});

test("🔢 حاسبة الجواب النهائي: تحكم بس إذا متأكدة، وتخلي السؤال «ما متأكد» بلا ما تغير الدرجة", async () => {
  const { finalDiffers } = await import("../lib/sameValue.ts");
  const { calcCheck } = await import("../lib/qusayGrade.ts");
  const cases: [string, string, boolean][] = [
    ["x = 3/2", "x = 6/4", false], ["x = 3/2", "x = 2/3", true], ["x = ±2", "x = 2 , x = -2", false], ["x = ±2", "x = 2", false],
    ["r = 2√3 cm", "r = √12", false], ["r = 2√3 cm", "r = 3√2", true], ["A = π/4", "A = 0.785398", false],
    ["f'(x) = 3x^2 + 2", "f'(x) = 2 + 3x²", false], ["f'(x) = 3x^2 + 2", "f'(x) = 3x^2 - 2", true],
    ["y' = 2cos 2x", "y' = 2cos(2x)", false], ["y' = 2cos 2x", "y' = cos 2x", true],
    ["∫ = x^3/3 + c", "x^3/3 + 5 + c", false], ["نقطة نهاية عظمى (1, 3)", "عظمى", false],
  ];
  for (const [a, b, want] of cases) assert.equal(finalDiffers(a, b), want, `${a} | ${b}`);
  const q: any = { n: 1, max: 4, score: 4, answered: true, sure: true, reason: "", method: 1, steps: [{ text: "x = 3/2", points: 4, awarded: 4, note: "", w: "x = 2/3" }] };
  calcCheck([q]);
  assert.equal(q.sure, false);
  assert.equal(q.score, 4);
  assert.match(q.calc, /الحساب/);
});
