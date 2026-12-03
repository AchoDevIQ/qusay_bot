// ↩️ استرجاع فصل من ملف الطالب (2026-12-03): يسد الفصل (محاضرات / امتحانات / الثنين) بكل مكان،
// المبلغ ينحسب للمساعد اللي رجّعه (ينقص من بذمته)، و«رجّعله» يرجّع كلشي مثل قبل
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-refunds-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put, insert, find } = await import("../lib/db.ts");
await initDb();
const { studentAction } = await import("../lib/studentApi.ts");
const { lectureChapters } = await import("../lib/access.ts");
const { scheduleChapters } = await import("../lib/schedApi.ts");
const { ownedChapters } = await import("../lib/notes.ts");
const { staffAccount } = await import("../lib/data.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("↩️ استرجاع الفصل: ينسد بكل مكان، المبلغ للمساعد، ورجّعله يرجّع كلشي", async () => {
  await put("students", { user_id: 21, name: "طالب يسترجع", curr: "عربي", grade: "السادس العلمي", gov: "بغداد", gender: "بنين", exam: "إلكتروني", created: "2026-01-01 10:00" });
  await put("staff", { user_id: 500, name: "مساعد المكتب", perms: "students,refund" });
  // سعر المحاضرات لحالها: «محاضرات وامتحانات» سوية تنقسم عليه (مثل حسابات البيع)
  await insert("products", { name: "محاضرات الفصل الأول", price: 60000 });
  // اشترى محاضرات وامتحانات الفصل الأول، وامتحانات الفصل الثاني
  await insert("orders", { user_id: 21, items: JSON.stringify([{ name: "محاضرات وامتحانات الفصل الأول", qty: 1, price: 100000 }]), total: 100000, printed: 3, created: "2026-01-02 10:00" });
  await put("exam_access", { user_id: 21, chapter: "الفصل الأول", order_id: null, created: "2026-01-02 10:00" });
  await put("exam_access", { user_id: 21, chapter: "الفصل الثاني", order_id: null, created: "2026-01-02 10:00" });
  const e1 = await insert("bank_exams", { chapter: "الفصل الأول", ord: 1, title: "امتحان 1" });
  const e2 = await insert("bank_exams", { chapter: "الفصل الأول", ord: 2, title: "امتحان 2" });
  await insert("sched_items", { user_id: 21, exam_id: e1, at: "2026-01-10 16:00", status: "done", total: 90 });
  const wait = await insert("sched_items", { user_id: 21, exam_id: e2, at: "2099-01-10 16:00", status: "waiting" });
  assert.deepEqual(await lectureChapters(21), [1]);
  assert.ok((await scheduleChapters(21)).includes("الفصل الأول"));

  // المحاضرات بس: الامتحانات تبقى
  // 💵 شكد دفع: 60,000 محاضرات و40,000 امتحانات
  let r = await studentAction({ initData: sign(1), action: "file", id: 21 });
  const p1 = r.refunds.has.find((x: any) => x.n === 1);
  assert.equal(p1.lecPaid, 60000);
  assert.equal(p1.examPaid, 40000);
  // الفصل الثاني ما دافع عليه بطلب: ما ينسترجع
  await assert.rejects(studentAction({ initData: sign(1), action: "refund", id: 21, ch: 2, kind: "exam" }), /ما لگينا شكد دفع/);
  r = await studentAction({ initData: sign(1), action: "refund", id: 21, ch: 1, kind: "lec" });
  assert.match(r.notice, /انسترجع الفصل الأول \(المحاضرات\)/);
  assert.deepEqual(await lectureChapters(21), []);
  assert.ok((await scheduleChapters(21)).includes("الفصل الأول"));
  assert.ok((await ownedChapters(21)).includes("الفصل الأول"), "الامتحانات باقية فالملازم باقية");
  // نفس الشي مرتين ما يصير
  await assert.rejects(studentAction({ initData: sign(1), action: "refund", id: 21, ch: 1, kind: "both" }), /مسترجع من قبل/);
  r = await studentAction({ initData: sign(1), action: "refundUndo", id: 21, refundId: r.refunds.list[0].id });
  assert.deepEqual(await lectureChapters(21), [1]);

  // الثنين، والمساعد رجّع 100,000: ينقص من بذمته
  const before = (await staffAccount(500)).owed;
  // المساعد فاتح الصفحة: يرجعله كل اللي دفعه (100,000) وينحسب على المساعد
  r = await studentAction({ initData: sign(500), action: "refund", id: 21, ch: 1, kind: "both", note: "ضغط" });
  assert.match(r.notice, /100,000 د\.ع انحسبت لـمساعد المكتب/);
  assert.equal((await staffAccount(500)).owed, before - 100000);
  assert.deepEqual(await lectureChapters(21), []);
  assert.ok(!(await scheduleChapters(21)).includes("الفصل الأول"));
  assert.ok((await scheduleChapters(21)).includes("الفصل الثاني"), "الفصل الثاني ما يتأثر");
  assert.ok(!(await ownedChapters(21)).includes("الفصل الأول"), "ملازم الفصل انسدت");
  const items = await find("sched_items", { user_id: 21 });
  assert.ok(!items.some((i) => i.id === wait), "الامتحان اللي بعده ما صار انشال");
  assert.ok(items.some((i) => i.exam_id === e1 && i.status === "done"), "اللي امتحنه يبقى بدرجته");
  assert.equal(r.refunds.list[0].staff, "مساعد المكتب");

  // رجّعله: كلشي يرجع، والمبلغ ينشال من حساب المساعد
  r = await studentAction({ initData: sign(1), action: "refundUndo", id: 21, refundId: r.refunds.list[0].id });
  assert.match(r.notice, /رجعله الفصل الأول/);
  assert.equal((await staffAccount(500)).owed, before);
  assert.deepEqual(await lectureChapters(21), [1]);
  assert.ok((await scheduleChapters(21)).includes("الفصل الأول"));
  assert.ok((await find("sched_items", { user_id: 21 })).some((i) => i.id === wait), "امتحانه رجع لجدوله");
});
