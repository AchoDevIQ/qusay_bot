// المراكز: التقرير اليومي (الحاضرين بس، بعد آخر جروب) والشهري لمستلمين التليگرام والواتساب، وحساب الإيجار ودفعه
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-cr-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.NO_WORD_CHECK;
delete process.env.FIREBASE_STORAGE_BUCKET;
const calls: { method: string; p: any }[] = [];
globalThis.fetch = (async (url: string, init: any) => {
  const p = init.body instanceof FormData ? Object.fromEntries([...init.body.entries()].map(([k, v]) => [k, typeof v === "string" ? v : "<file>"])) : JSON.parse(init.body);
  calls.push({ method: String(url).split("/").pop()!, p });
  if (String(url).includes("graph.facebook.com")) return new Response(JSON.stringify(String(url).endsWith("/media") ? { id: "M1" } : { messages: [{ id: "w1" }] }));
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { rentAction, sweepSessions, sweepMonthly, joinCenterByCode } = await import("../lib/centerRent.ts");
const { initDb, insert, put, find, kvGet } = await import("../lib/db.ts");
const { todayStr } = await import("../lib/util.ts");
await initDb();
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const r = (uid: number, action: string, x: object = {}) => rentAction({ initData: sign(uid), action, ...x }) as Promise<any>;
const area = await insert("areas", { gov: "بغداد", name: "زيونة", active: 1 });
const center = await insert("centers", { area_id: area, name: "معهد زيونة", active: 1 });
const ex = await insert("bank_exams", { slug: "c1", chapter: "الفصل الأول", ord: 1, title: "الأوميگا", minutes: 1, pos: 1 });
const today = todayStr(), month = today.slice(0, 7);
for (const [uid, name, gender] of [[60, "علي", "بنين"], [61, "زهراء", "بنات"], [62, "حسين", "بنين"]] as const) {
  await put("students", { user_id: uid, name, gender, exam: "حضوري", center_id: center, created: "x" });
}
// جلسة اليوم الصبح: اثنين حضروا وواحد غاب
await insert("sched_items", { user_id: 60, exam_id: ex, at: `${today} 00:00`, status: "attended", attended_at: `${today} 00:00` });
await insert("sched_items", { user_id: 61, exam_id: ex, at: `${today} 00:00`, status: "attended", attended_at: `${today} 00:00` });
await insert("sched_items", { user_id: 62, exam_id: ex, at: `${today} 00:00`, status: "waiting" });

test("صفحة المراكز لصاحب البوت بس، ويحفظ المدير والسعر", async () => {
  await put("staff", { user_id: 30, name: "مساعد", perms: "attend" });
  await assert.rejects(r(30, "list"), (e: any) => e.status === 403);
  await assert.rejects(r(1, "save", { center, managers: "abc", price: 4000 }), /أرقام بس/);
  const s = await r(1, "save", { center, managers: "500 501", price: 4000 });
  const c = s.centers.find((x: any) => x.id === center);
  assert.deepEqual([c.managers.map((m: any) => m.id), c.price, c.students, c.boys, c.girls, c.amount], [[500, 501], 4000, 2, 1, 1, 8000]);
  await assert.rejects(r(1, "save", { center, managers: "500 501", wa: "0771", price: 4000 }), /رقم الواتساب 0771 غلط/);
  const w = await r(1, "save", { center, managers: "500 501", wa: "07701234567 ٠٧٨١٢٣٤٥٦٧٨", price: 4000 });
  assert.deepEqual(w.centers.find((x: any) => x.id === center).wa, ["07701234567", "07812345678"]);
});

test("اليومي: بعد آخر جروب يوصل مرة وحدة، بي الحاضرين بس، والواتساب ينتظر الربط، وصاحب البوت يوصله إشعار", async () => {
  calls.length = 0;
  assert.equal(await sweepSessions(), 1);
  const docs = calls.filter((c) => c.method === "sendDocument");
  assert.deepEqual(docs.map((d) => Number(d.p.chat_id)).sort(), [1, 500, 501]);
  assert.match(docs.find((d) => d.p.chat_id === "500")!.p.caption, /تقرير الحضور اليومي[\s\S]*حضر <b>2<\/b> \(بنين 1 · بنات 1\)/);
  const html = fs.readdirSync(tmp).filter((f) => f.startsWith("daily_") && f.endsWith(".html")).map((f) => fs.readFileSync(path.join(tmp, f), "utf8")).join("");
  assert.match(html, /علي/);
  assert.doesNotMatch(html, /حسين/); // الغايب ما يطلع
  const note = docs.find((d) => d.p.chat_id === "1")!.p.caption;
  assert.match(note, /✅ <b>تقرير الحضور اليومي وصل للمعهد<\/b>[\s\S]*وصل لـ 2 تليگرام[\s\S]*ما وصل: واتساب 07701234567 \(الواتساب مو مربوط\)/);
  calls.length = 0;
  assert.equal(await sweepSessions(), 0);
  assert.equal(calls.length, 0);
});

test("الواتساب: من ينربط، التقرير يوصل بالقالب والملف، والرابط يضيف موظف التليگرام", async () => {
  await assert.rejects(r(1, "waSave", { phoneId: "abc" }), /أرقام بس/);
  const s1 = await r(1, "waSave", { phoneId: "123456789", token: "EAAB" + "x".repeat(40), template: "center_report" });
  assert.equal(s1.wa.ready, true);
  assert.equal(s1.wa.token, undefined);
  calls.length = 0;
  const { deliver } = await import("../lib/centerRent.ts");
  const f = path.join(tmp, "x.pdf"); fs.writeFileSync(f, "pdf");
  const d = await deliver(center, { path: f, name: "x.pdf", type: "application/pdf" }, "تجربة", { kind: "تقرير الحضور اليومي", date: today, count: 2 });
  assert.deepEqual([d.tg, d.wa, d.bad.length], [2, 2, 0]);
  const msgs = calls.filter((c) => c.method === "messages").map((c) => c.p);
  assert.deepEqual(msgs.map((m) => m.to).sort(), ["9647701234567", "9647812345678"]);
  assert.equal(msgs[0].template.name, "center_report");
  assert.equal(msgs[0].template.components[0].parameters[0].document.id, "M1");
  assert.deepEqual(msgs[0].template.components[1].parameters.map((x: any) => x.text), ["تقرير الحضور اليومي", "معهد زيونة (زيونة)", today, "2"]);
  // رابط الربط بالتليگرام
  const l = await r(1, "link", { center });
  const code = l.link.split("cm_")[1];
  calls.length = 0;
  await joinCenterByCode(700, 700, code, { first_name: "أحمد" });
  const c = (await r(1, "list")).centers.find((x: any) => x.id === center);
  assert.deepEqual(c.managers.find((m: any) => m.id === 700), { id: 700, name: "أحمد" });
  assert.equal(await kvGet("cminv_" + code), "");
  await joinCenterByCode(701, 701, code, {});
  assert.match(calls.at(-1)!.p.text, /غير صالح/);
  await r(1, "save", { center, managers: "500 501", wa: "", price: 4000 });
});

test("الشهري يوصل وحده يوم 1 الساعة 9 عن الشهر اللي فات، مرة وحدة", async () => {
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 10);
  calls.length = 0;
  assert.equal(await sweepMonthly(`${next} 08:59`), 0);
  assert.equal(await sweepMonthly(`${next.slice(0, 8)}15 10:00`), 0);
  assert.equal(await sweepMonthly(`${next} 09:00`), 1);
  const docs = calls.filter((c) => c.method === "sendDocument");
  assert.deepEqual(docs.map((d) => Number(d.p.chat_id)).sort(), [1, 500, 501]);
  assert.match(docs.find((d) => d.p.chat_id === "500")!.p.caption, /التقرير الشهري[\s\S]*2 طالب/);
  assert.equal(await sweepMonthly(`${next} 09:30`), 0);
});

test("الشهر: التقرير يوصل إلك وللمدير، والدفع ينسجل ويوصله خبر بالمبلغ والوقت", async () => {
  calls.length = 0;
  const rep = await r(1, "report", { center, month });
  assert.match(rep.notice, /التقرير الشهري/);
  const docs = calls.filter((c) => c.method === "sendDocument");
  assert.deepEqual(docs.map((d) => Number(d.p.chat_id)).sort(), [1, 500, 501]);
  assert.match(docs[0].p.caption, /2 طالب \(بنين 1 · بنات 1\) × 4,000 = 8,000 دينار/);
  // بالقائمة: كم امتحان حضر من اللي إله بالجدول هذا الشهر
  await insert("sched_items", { user_id: 60, exam_id: ex, at: `${today} 23:59`, status: "missed" });
  await r(1, "report", { center, month });
  const html = fs.readdirSync(tmp).filter((f) => f.endsWith(".html")).map((f) => fs.readFileSync(path.join(tmp, f), "utf8")).join("");
  assert.match(html, /الامتحانات اللي حضرها/);
  assert.match(html, /1 من 2/);
  calls.length = 0;
  const p = await r(1, "pay", { center, month });
  assert.match(p.notice, /8,000 دينار/);
  assert.equal(p.centers.find((x: any) => x.id === center).paid.length, 1);
  const msg = calls.filter((c) => c.method === "sendMessage");
  assert.deepEqual(msg.map((m) => m.p.chat_id).sort(), [500, 501]);
  assert.match(msg[0].p.text, /تم تسليم إيجار[\s\S]*8,000 دينار[\s\S]*الساعة/);
  assert.equal((await find("center_rent", { center_id: center })).length, 1);
});
