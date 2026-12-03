// 📜 ورق التعهد و🎓 الشهادات (2026-12-03): اللي ما عبر المعدل أو غاب بلا عذر يطلع، التعويض والمستقيل ما يطلعون،
// التعهد يوقف المنصة إذا اختار، والتوقيع (بكيو آر الطالب أو بالزر) يرجّعها
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-pledges-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
const sent: { chat: number; text: string }[] = [];
globalThis.fetch = (async (_u: unknown, init?: { body?: unknown }) => {
  try { const b = JSON.parse(String(init?.body ?? "{}")); if (b.chat_id) sent.push({ chat: Number(b.chat_id), text: String(b.text ?? "") }); } catch { /* */ }
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { initDb, put, insert, find } = await import("../lib/db.ts");
await initDb();
const { pledgesAction } = await import("../lib/pledges.ts");
const { activeStop } = await import("../lib/checkpoints.ts");
const { studentCode } = await import("../lib/inPerson.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("📜 التعهد: يطلع اللي ما عبر، يوقف ويرجع بالتوقيع، والشهادات بالدرجات", async () => {
  await insert("centers", { area_id: 1, name: "معهد النور", active: 1 });
  const cid = Number((await find("centers"))[0].id);
  const st = (uid: number, name: string) => put("students", { user_id: uid, name, curr: "عربي", grade: "السادس العلمي", gov: "بغداد", gender: "بنين", exam: "حضوري", center_id: cid, created: "2026-01-01 10:00" });
  await st(31, "ضعيف الدرجة"); await st(32, "غايب بلا عذر"); await st(33, "شاطر"); await st(34, "عنده تعويض"); await st(35, "غايب بعذر");
  await put("guardians", { guardian_id: 9031, student_id: 31, created: "2026-01-01" });
  await insert("bank_exams", { chapter: "الفصل الأول", ord: 1, title: "امتحان 1" });
  const ex = Number((await find("bank_exams"))[0].id);
  const item = (uid: number, x: Record<string, unknown>) => insert("sched_items", { user_id: uid, exam_id: ex, at: "2026-11-20 16:00", kind: "general", ...x });
  await item(31, { status: "done", total: 30, graded_at: "2026-11-21" });
  await item(32, { status: "missed" });
  await item(33, { status: "done", total: 95, graded_at: "2026-11-21" });
  await item(34, { status: "missed" }); await item(34, { status: "waiting", kind: "catchup" });
  await item(35, { status: "missed", exc_state: "approved" });

  const f = await pledgesAction({ initData: sign(1), action: "find", exams: [ex], place: cid, min: 50, absentMin: 1 }) as { cands: { id: number; need: boolean; absent: number }[] };
  assert.deepEqual(f.cands.filter((c) => c.need).map((c) => c.id).sort(), [31, 32]);
  assert.ok(!f.cands.some((c) => c.id === 34), "اللي عنده تعويض ما يطلع");
  assert.ok(!f.cands.find((c) => c.id === 35)?.need, "الغياب بعذر ما ينحسب");

  sent.length = 0;
  const made = await pledgesAction({ initData: sign(1), action: "create", exams: [ex], students: [31, 32], stop: true, min: 50, absentMin: 1 }) as { print: { id: number; name: string; qr: string; stop: boolean }[] };
  assert.equal(made.print.length, 2);
  assert.ok(made.print.every((p) => p.stop && p.qr));
  assert.ok(await activeStop(31), "توقفت المنصة على الطالب");
  assert.ok(sent.some((m) => m.chat === 9031 && m.text.includes("تعهد")), "ولي الأمر وصلته الرسالة");
  assert.ok(sent.some((m) => m.chat === 31 && m.text.includes("ورقة تعهد")), "الطالب وصلته الرسالة");

  // المساعد يمسح كيو آر الطالب: التعهد ينحسب موقع والإيقاف يرجع
  const s = await pledgesAction({ initData: sign(1), action: "sign", qr: studentCode(31) }) as { notice: string; list: { student: number; signed: string }[] };
  assert.match(s.notice, /موقّع/);
  assert.equal(await activeStop(31), null);
  assert.ok(s.list.find((p) => p.student === 31)?.signed);
  assert.ok(await activeStop(32), "الثاني بعده موقوف");
  await pledgesAction({ initData: sign(1), action: "sign", student: 32 });
  assert.equal(await activeStop(32), null);

  const c = await pledgesAction({ initData: sign(1), action: "certs", exams: [ex], place: cid, students: [33] }) as { certs: { name: string; avg: number }[] };
  assert.deepEqual(c.certs.map((x) => [x.name, x.avg]), [["شاطر", 95]]);
});
