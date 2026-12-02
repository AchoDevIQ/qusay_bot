// ❓ المدرس يجاوب السؤال العلمي من التطبيق (صفحة «❓ الأسئلة»)، و🎁 فصل تجربة ببلاش لحساب التجربة بس
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-qteacher-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.FIREBASE_STORAGE_BUCKET;
delete process.env.ANTHROPIC_API_KEY;
type Call = { method: string; p: any };
const calls: Call[] = [];
let nextId = 100;
globalThis.fetch = (async (url: string, init: any) => {
  const method = String(url).split("/").pop()!;
  const p = init?.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : "<file>"])) : JSON.parse(init?.body ?? "{}");
  calls.push({ method, p });
  const result = method === "getMe" ? { username: "test_bot" } : { message_id: ++nextId, message_thread_id: ++nextId, ...(method === "sendPhoto" ? { photo: [{ file_id: "small" }, { file_id: `PH${nextId}` }] } : {}) };
  return new Response(JSON.stringify({ ok: true, result }));
}) as typeof fetch;
const { handleUpdate } = await import("../lib/bot.ts");
const { questionsPage, questionsAnswer } = await import("../lib/qTeacher.ts");
const { qThread } = await import("../lib/qThread.ts");
const { studentAction } = await import("../lib/studentApi.ts");
const { testChapters } = await import("../lib/testChapters.ts");
const { canAsk } = await import("../lib/access.ts");
const { initDb, find, kvSet, put, update } = await import("../lib/db.ts");
await initDb();
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const msg = async (uid: number, text: string) => await handleUpdate({ message: { message_id: ++nextId, chat: { id: uid, type: "private" }, from: { id: uid, username: "u" + uid }, text } });
const cb = async (uid: number, data: string) => await handleUpdate({ callback_query: { id: "c", from: { id: uid }, message: { chat: { id: uid }, message_id: 50 }, data } });
const group = async (uid: number, text: string) => await handleUpdate({ message: { message_id: ++nextId, chat: { id: -1001, type: "supergroup", is_forum: true }, from: { id: uid }, text } });

await msg(2, "/start");
await handleUpdate({ message: { message_id: ++nextId, chat: { id: 2, type: "private" }, from: { id: 2 }, web_app_data: { data: JSON.stringify({ k: "reg", sx: "بنين", n: "علي حسن محمد كاظم", cu: "عربي", gr: "السادس العلمي", g: "البصرة", s: "", a: "العشار قرب الجسر", p1: "07701234567", p2: "07801234567", e: "", c: 0 }) } } });
await group(1, "/setgroup");

test("سؤال الطالب ينحفظ، والمدرس يشوفه ويجاوبه من التطبيق كتابة وصورة، ويوصل للطالب وللمجموعة", async () => {
  const ch = (await find("chapters")).sort((a, b) => a.ord - b.ord)[0];
  const t = (await find("topics")).find((x) => x.chapter_id === ch.id)!;
  await msg(2, "❓ سؤال علمي"); await cb(2, `qc:${ch.id}`); await cb(2, `qt:${t.id}`); await cb(2, `ql:${t.id}:1`);
  await msg(2, "جد قيمة x اذا 2x=4");
  const q = (await find("questions")).at(-1)!;
  assert.equal(q.status, "open");
  assert.deepEqual((await qThread(q.id)).map((e) => [e.who, e.text]), [["s", "جد قيمة x اذا 2x=4"]]);

  // المساعد بلا صلاحية الأسئلة ما يفتح الصفحة
  await assert.rejects(questionsPage({ initData: sign(5), action: "list" }), (e: any) => e.status === 403);
  const list = await questionsPage({ initData: sign(1), action: "list" });
  assert.equal(list.counts.open, 1);
  assert.equal(list.questions[0].preview, "جد قيمة x اذا 2x=4");
  const open = await questionsPage({ initData: sign(1), action: "open", id: q.id });
  assert.equal(open.open!.thread.length, 1);

  // جواب بالكتابة
  calls.length = 0;
  const f = new FormData(); f.set("initData", sign(1)); f.set("id", String(q.id)); f.set("text", "نقسم على 2 فتصير x=2");
  const r = await questionsAnswer(f);
  const toStudent = calls.filter((c) => String(c.p.chat_id) === "2");
  assert.match(toStudent[0].p.text, /جواب سؤالك #\d+/);
  assert.equal(toStudent[1].p.text, "نقسم على 2 فتصير x=2");
  assert.deepEqual(toStudent[1].p.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data), [`qok:${q.id}`, `qf:${q.id}`]);
  assert.ok(calls.some((c) => String(c.p.chat_id) === "-1001" && /📱 <b>جواب من التطبيق/.test(c.p.text ?? "") && c.p.message_thread_id === q.thread_id));
  assert.ok(calls.some((c) => c.method === "editForumTopic" && /✅/.test(c.p.name)));
  assert.equal((await find("questions", { id: q.id }))[0].status, "answered");
  assert.match(r.notice, /وصل جوابك لـ علي حسن محمد/);

  // جواب بصورة: الطالب ياخذ الصورة ويا الأزرار، والصورة تنحفظ برقم ملفها حتى تنعرض بالصفحة
  calls.length = 0;
  const f2 = new FormData(); f2.set("initData", sign(1)); f2.set("id", String(q.id)); f2.set("text", "شوف الحل"); f2.set("photo", new File([Buffer.from("jpg")], "a.jpg", { type: "image/jpeg" }));
  await questionsAnswer(f2);
  const photo = calls.find((c) => c.method === "sendPhoto" && c.p.chat_id === "2")!;
  assert.equal(photo.p.caption, "شوف الحل");
  assert.match(photo.p.reply_markup, /qok:/);
  const th = await qThread(q.id);
  assert.deepEqual(th.slice(1).map((e) => [e.who, !!e.app, !!e.photo]), [["t", true, false], ["t", true, true]]);

  // لازم شي بالجواب
  const f3 = new FormData(); f3.set("initData", sign(1)); f3.set("id", String(q.id));
  await assert.rejects(questionsAnswer(f3), /اكتب جوابك/);

  // ✅ خلصت: يطلع من القائمة
  const done = await questionsPage({ initData: sign(1), action: "done", id: q.id, show: "answered" });
  assert.equal(done.counts.answered, 0);
  assert.equal((await find("questions", { id: q.id }))[0].status, "closed");
});

test("جواب المدرس بالمجموعة ينحفظ هم بمحادثة السؤال", async () => {
  const q = (await find("questions")).at(-1)!;
  await update("questions", { id: q.id }, { thread_id: 777, status: "open" });
  await handleUpdate({ message: { message_id: ++nextId, chat: { id: -1001, type: "supergroup", is_forum: true }, from: { id: 1 }, message_thread_id: 777, is_topic_message: true, text: "جواب من المجموعة" } });
  assert.equal((await qThread(q.id)).at(-1)!.text, "جواب من المجموعة");
});

test("🎁 فصل تجربة ببلاش: بس لحساب التجربة، ويفتح السؤال العلمي", async () => {
  await put("students", { user_id: 3, name: "حساب تجربة", curr: "عربي", grade: "السادس العلمي", phone1: "07000000901", created: "2026-01-01 00:00" });
  assert.equal(await canAsk(3), false);
  // حساب حقيقي: ما يقبل، وحتى لو المفتاح محفوظ ما ينحسب
  await assert.rejects(studentAction({ initData: sign(1), action: "testCh", id: 3, ch: 3, on: true }), /حساب تجربة/);
  await kvSet("test_ch_3", "[3]");
  assert.deepEqual(await testChapters(3), []);
  assert.equal(await canAsk(3), false);
  // يصير حساب تجربة ← يفتح الفصل
  await studentAction({ initData: sign(1), action: "testAcct", id: 3, on: true });
  const r = await studentAction({ initData: sign(1), action: "testCh", id: 3, ch: 1, on: true });
  assert.deepEqual(r.testCh["3"], [1, 3]);
  assert.equal(await canAsk(3), true);
  const { ownedChapters } = await import("../lib/notes.ts");
  assert.ok((await ownedChapters(3)).includes("الفصل الأول"));
  await studentAction({ initData: sign(1), action: "testCh", id: 3, ch: 3, on: false });
  assert.deepEqual(await testChapters(3), [1]);
  // المساعد ما يگدر
  await assert.rejects(studentAction({ initData: sign(5), action: "testCh", id: 3, ch: 2, on: true }));
});

test("👁 شوف كطالب لصاحب البوت: ينسواله ملف طالب تجربة مخفي، يسأل بأي وقت، ورئيسيته العادية ما تتغير", async () => {
  const { adminHomeAction } = await import("../lib/adminHomeApi.ts");
  const { homeAction } = await import("../lib/homeApi.ts");
  const { homeToken } = await import("../lib/webAuth.ts");
  const { askInfo } = await import("../lib/questions.ts");
  const { testAccountIds } = await import("../lib/studentApi.ts");
  await kvSet("q_hours", JSON.stringify({ on: false, days: [], from: "00:00", to: "00:01" }));
  await adminHomeAction({ initData: sign(1), action: "asStudent" });
  const s = (await find("students", { user_id: 1 }))[0];
  assert.equal(s.name, "قصي العميري (تجربة)");
  assert.ok((await testAccountIds()).includes(1));
  const info: any = await askInfo(1);
  assert.ok(info.chapters?.length, JSON.stringify(info));
  const asStudent: any = await homeAction({ token: homeToken(1), action: "list" });
  assert.equal(asStudent.fresh, undefined);
  assert.equal(asStudent.viewAs, true);
  // يرجع مدرس من الرئيسية نفسها
  await homeAction({ token: homeToken(1), action: "endStudent" });
  await adminHomeAction({ initData: sign(1), action: "asStudent" });
  await adminHomeAction({ initData: sign(1), action: "endStudent" });
  const normal: any = await homeAction({ token: homeToken(1), action: "list" });
  assert.equal(normal.fresh, true);
  // ما يطلع بقائمة الطلاب الحقيقية
  const list = await studentAction({ initData: sign(1), action: "list" });
  assert.ok(!list.results.some((x: any) => x.id === 1));
});
