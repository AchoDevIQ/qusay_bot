// ✍️📷 من ملف الطالب: درجة بالإيد لورقة برّا السيستم، ورفع أوراق الطالب بداله (طلبه 2026-12-04)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-manual-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, FILES_DIR: tmp, SETTINGS_FILE: path.join(tmp, "none") });
const sent: { url: string; body: string }[] = [];
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  const b = init?.body;
  sent.push({ url: String(url), body: typeof b === "string" ? b : b instanceof FormData ? [...b.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => `${k}=${v}`).join("&") : "" });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

const { one, put, insert, find } = await import("../lib/db.ts");
const { ensure } = await import("../lib/webApi.ts");
const { manualMark, uploadFor } = await import("../lib/manualPaper.ts");
const { pendingSeen } = await import("../lib/guardianWatch.ts");
await ensure();

const SID = 10_000_000_000_077, GID = 10_000_000_000_078, ADMIN = 1;
await put("students", { user_id: SID, name: "زهراء علي حسن", curr: "عربي", exam: "إلكتروني", gender: "بنات", created: "2026-01-01 10:00:00" });
await put("guardians", { guardian_id: GID, student_id: SID });
const exam = await insert("bank_exams", { title: "الأعداد المركبة", chapter: "الفصل الأول", slug: "c1", pos: 1, ord: 1 });
const item = await insert("sched_items", { user_id: SID, exam_id: exam, at: "2026-12-01 16:00", status: "missed" });

test("✍️ الدرجة بالإيد: تنحفظ، والورقة تصير مصححة، ووصلت لولي الأمر وياها زر الاستلام", async () => {
  await assert.rejects(manualMark(ADMIN, SID, item, 120), /من 0 إلى 100/);
  await assert.rejects(manualMark(ADMIN, SID + 1, item, 90), /مو لهذا الطالب/);
  const msg = await manualMark(ADMIN, SID, item, 87);
  assert.match(msg, /87 من 100/);
  const it = await one("sched_items", { id: item });
  assert.equal(it?.total, 87);
  assert.ok(it?.graded_at);
  assert.equal(it?.status, "done");
  assert.deepEqual(await pendingSeen(SID), [item]);
  // حسابات التطبيق: الرسائل تنحفظ بمحادثة التطبيق
  const toG = (await find("app_msgs", { uid: GID })).map((m) => String(m.kb ?? ""));
  assert.ok(toG.some((kb) => kb.includes(`gs:${item}`)), "زر «📩 اضغط هنا لاستلام الدرجة» وصل لولي الأمر");
  assert.ok((await find("app_msgs", { uid: SID })).length > 0, "الطالب وصله خبر");
  await assert.rejects(manualMark(ADMIN, SID, item, 50), /اتصحح قبل/);
});

test("📷 رفع الأوراق بداله: الصفحات تنحفظ والورقة تروح للتصحيح", async () => {
  const it2 = await insert("sched_items", { user_id: SID, exam_id: exam, at: "2026-12-02 16:00", status: "started", version_id: 5 });
  await assert.rejects(uploadFor(ADMIN, SID, it2, []), /صفحة وحدة/);
  await assert.rejects(uploadFor(ADMIN, SID, it2, [Buffer.from("not an image")]), /JPG/);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const msg = await uploadFor(ADMIN, SID, it2, [jpg, jpg]);
  assert.match(msg, /انرفعت 2 صفحة/);
  const row = await one("sched_items", { id: it2 });
  assert.equal(row?.status, "done");
  assert.ok(row?.submitted_at);
  assert.equal(row?.graded_at ?? null, null);
  const pages = await find("exam_answers", { item_id: it2 });
  assert.equal(pages.length, 2);
  assert.ok(pages.every((p) => p.q === 0 && String(p.file).startsWith(`student_answers/${SID}/${it2}/`)));
});
