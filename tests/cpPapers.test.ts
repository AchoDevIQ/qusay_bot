// 🚦 أوراق السيطرة (2026-12-03): ورقة التعهد للموقوف بدرجات سيطرته وكيو آره، المساعد بالصلاحية يمسحها فيرجع الطالب،
// ويرجّعه بدون مسح للاستثناء، وإعدادات السيطرة لصاحب البوت بس. والشهادات: اللي عبروا السيطرة لو المتفوقين بس
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-cppapers-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put, insert, find, kvSet } = await import("../lib/db.ts");
await initDb();
const { checkpointsAction, activeStop } = await import("../lib/checkpoints.ts");
const { studentCode } = await import("../lib/inPerson.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("🚦 ورقة التعهد ومسحها والشهادات من صفحة السيطرة", async () => {
  const st = (uid: number, name: string) => put("students", { user_id: uid, name, curr: "عربي", grade: "السادس العلمي", gov: "بغداد", gender: "بنين", exam: "إلكتروني", created: "2026-01-01 10:00" });
  await st(41, "موقوف أول"); await st(42, "موقوف ثاني"); await st(43, "عبر عادي"); await st(44, "متفوق");
  await insert("bank_exams", { chapter: "الفصل الأول", ord: 1, pos: 1, title: "امتحان أ" });
  await insert("bank_exams", { chapter: "الفصل الأول", ord: 2, pos: 1, title: "امتحان ب" });
  const [a, b] = (await find("bank_exams")).map((e) => Number(e.id));
  await kvSet("checkpoints_v2", JSON.stringify({ rules: { [b]: { min: 100, absent: 1, honor: { min: 90 } } } }));
  for (const [uid, ta, tb] of [[41, 20, 30], [43, 60, 70], [44, 95, 98]] as const) {
    await insert("sched_items", { user_id: uid, exam_id: a, at: "2026-11-10 16:00", kind: "general", status: "done", total: ta, graded_at: "2026-11-11" });
    await insert("sched_items", { user_id: uid, exam_id: b, at: "2026-11-17 16:00", kind: "general", status: "done", total: tb, graded_at: "2026-11-18" });
  }
  for (const uid of [41, 42]) await insert("student_stops", { user_id: uid, chapter: "الفصل الأول", block: b, score: 50, max: 200, need: 100, absent: 0, reason: "مجموعه أقل من المطلوب", lectures: 0, created: "2026-11-18 10:00", lifted: null, lifted_by: null });
  await insert("checkpoint_done", { user_id: 43, chapter: "الفصل الأول", block: b, score: 130, absent: 0, passed: 1 });
  await insert("checkpoint_done", { user_id: 44, chapter: "الفصل الأول", block: b, score: 193, absent: 0, passed: 1 });
  await put("staff", { user_id: 600, name: "مساعد المعهد", perms: "pledges" });

  // المساعد: يشوف الموقوفين بس، والإعدادات مسدودة عليه
  const l = await checkpointsAction({ initData: sign(600), action: "list" }) as { limited: boolean; stopped: unknown[]; cps: { exam: number; passed: number }[] };
  assert.equal(l.limited, true);
  assert.equal(l.stopped.length, 2);
  assert.deepEqual(l.cps.map((c) => [c.exam, c.passed]), [[b, 2]]);
  await assert.rejects(() => checkpointsAction({ initData: sign(600), action: "saveTexts", student: "x", guardian: "y" }), /صاحب البوت/);

  const p = await checkpointsAction({ initData: sign(600), action: "papers", ids: [41] }) as { papers: { id: number; qr: string; cells: { total: number | null }[] }[] };
  assert.equal(p.papers.length, 1);
  assert.deepEqual(p.papers[0].cells.map((c) => c.total), [20, 30]);
  assert.ok(p.papers[0].qr);

  // يمسح كيو آر الورقة: يرجع الطالب
  const s = await checkpointsAction({ initData: sign(600), action: "liftQr", qr: studentCode(41) }) as { notice: string };
  assert.match(s.notice, /رجعتله المنصة/);
  assert.equal(await activeStop(41), null);
  // بدون مسح (استثناء)
  await checkpointsAction({ initData: sign(600), action: "lift", id: 42 });
  assert.equal(await activeStop(42), null);

  const all = await checkpointsAction({ initData: sign(600), action: "certs", exam: b, top: false }) as { certs: { name: string; avg: number }[] };
  assert.deepEqual(all.certs.map((c) => [c.name, c.avg]), [["متفوق", 96.5], ["عبر عادي", 65]]);
  const top = await checkpointsAction({ initData: sign(600), action: "certs", exam: b, top: true }) as { certs: { name: string }[] };
  assert.deepEqual(top.certs.map((c) => c.name), ["متفوق"]);
});
