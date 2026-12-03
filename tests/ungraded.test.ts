// 📋 الأوراق اللي ما تصححت لكل موضوع (حتى الماسكها مصحح)، و↪️ تحويل ورقة لمصحح (2026-12-03)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-ungr-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put, insert, one } = await import("../lib/db.ts");
await initDb();
const { gradeAction } = await import("../lib/gradeApi.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("📋 كل ورقة ما تصححت تطلع بموضوعها، و↪️ تنحول لمصحح", async () => {
  await put("staff", { user_id: 301, name: "مصحح أ", perms: "grade" });
  await put("staff", { user_id: 302, name: "مصحح ب", perms: "grade" });
  await put("students", { user_id: 41, name: "طالب1", created: "2026-01-01" });
  await put("students", { user_id: 42, name: "طالب2", created: "2026-01-01" });
  const e = Number(await insert("bank_exams", { chapter: "الفصل الثالث", ord: 1, title: "رسم الدوال 1&2" }));
  const held = Number(await insert("sched_items", { user_id: 41, exam_id: e, at: "2026-12-01 16:00", status: "done", submitted_at: "2026-12-01 17:00", grader_id: 301 }));
  await insert("sched_items", { user_id: 42, exam_id: e, at: "2026-12-01 16:00", status: "done", submitted_at: "2026-12-01 17:05", graded_at: "2026-12-02", total: 90 });
  let r = await gradeAction({ initData: sign(1), action: "list" });
  assert.equal(r.ungraded.length, 1);
  assert.equal(r.ungraded[0].count, 1, "المصححة ما تطلع");
  assert.equal(r.ungraded[0].held, 1);
  assert.equal(r.ungraded[0].rows[0].grader, "مصحح أ");
  r = await gradeAction({ initData: sign(1), action: "assign", id: held, grader: 302 });
  assert.match(r.notice, /انحولت الورقة لـمصحح ب/);
  assert.equal((await one("sched_items", { id: held }))!.grader_id, 302);
  r = await gradeAction({ initData: sign(1), action: "assign", id: held, grader: 0 });
  assert.equal((await one("sched_items", { id: held }))!.grader_id ?? null, null);
  await assert.rejects(gradeAction({ initData: sign(301), action: "assign", id: held, grader: 301 }), /لصاحب البوت بس/);
});
