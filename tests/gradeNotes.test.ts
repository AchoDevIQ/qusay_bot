// 📝 ملاحظات التصحيح لكل امتحان: توصل للمصححين وتصحيح قصي ومؤمل حسب اختياره
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-gnotes-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.FIREBASE_STORAGE_BUCKET;
const sent: { method: string; p: any }[] = [];
globalThis.fetch = (async (url: string, init: any) => {
  sent.push({ method: String(url).split("/").pop()!, p: JSON.parse(init?.body ?? "{}") });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { initDb, insert } = await import("../lib/db.ts");
await initDb();
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  params.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update("1:test").digest()).update(check).digest("hex"));
  return params.toString();
};
const N = await import("../lib/gradeNotes.ts");

test("📝 ملاحظة لكل امتحان: كتابة، ومنو توصله (المصححين، قصي، مؤمل)، وتنعدل وتنحذف", async () => {
  const e = await insert("bank_exams", { slug: "ch3", chapter: "الفصل الثالث", ord: 1, title: "التطبيقات", info: "", minutes: 60, pos: 1 });
  const fd = new FormData();
  fd.set("initData", sign(1)); fd.set("action", "add"); fd.set("exam", String(e));
  fd.set("text", "الطالب ينسى يهمل الجذر السالب"); fd.set("to", JSON.stringify({ graders: true, qusay: true, muammal: false }));
  const r: any = await N.gnotesUpload(fd);
  assert.match(r.notice, /انحفظت/);
  assert.equal(r.notes.length, 1);
  assert.equal((await N.graderNotes(e)).length, 1);
  assert.match(await N.qusayNotesText(e), /يهمل الجذر/);
  assert.equal(await N.muammalNote(e), "", "مؤمل مو مختار");
  // تعديل: توصل لمؤمل هم
  const id = r.notes[0].id;
  await N.gnotesAction({ initData: sign(1), action: "edit", exam: e, id, text: "انتبهوا للجذر السالب", to: { graders: false, qusay: true, muammal: true } });
  assert.equal((await N.graderNotes(e)).length, 0, "المصححين شلناهم");
  assert.match(await N.muammalNote(e), /جذر السالب/);
  // فارغة ما تنحفظ
  const empty = new FormData();
  empty.set("initData", sign(1)); empty.set("action", "add"); empty.set("exam", String(e));
  await assert.rejects(N.gnotesUpload(empty), /اكتب ملاحظة/);
  await N.gnotesAction({ initData: sign(1), action: "del", exam: e, id });
  assert.equal((await N.notesOf(e)).length, 0);
});
