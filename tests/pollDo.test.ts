// ⚡ «سوّي إلهم» بالتصويت: أي شغل للي اختاروا اختيار، لو لقائمة
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-polldo-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
delete process.env.FIREBASE_STORAGE_BUCKET;
const sent: { method: string; p: any }[] = [];
globalThis.fetch = (async (url: string, init: any) => {
  sent.push({ method: String(url).split("/").pop()!, p: JSON.parse(init?.body ?? "{}") });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }));
}) as typeof fetch;
const { initDb, insert, find, kvGet } = await import("../lib/db.ts");
await initDb();
const D = await import("../lib/pollDo.ts");

test("⚡ سوّي إلهم: يفتحلهم امتحان بموعد، ويشيل اللي ما تريده، ويحطهم بقائمة، والقائمة ترجعلها", async () => {
  const e = await insert("bank_exams", { slug: "ch3", chapter: "الفصل الثالث", ord: 1, title: "التطبيقات", info: "", minutes: 60, pos: 1 });
  const { put } = await import("../lib/db.ts");
  for (const u of [81, 82, 83]) await put("students", { user_id: u, name: `ط${u}`, exam: "إلكتروني", created: "x" });
  const poll = await insert("polls", { question: "منو يمتحن الجمعة؟", options: JSON.stringify(["نعم", "لا"]), centers: "[]", gender: "", curr: "", chapters: "[]", buys: "[]", acts: "[]", status: "closed", created: "x" });
  for (const [u, c] of [[81, 0], [82, 0], [83, 1]]) await insert("poll_votes", { poll_id: poll, user_id: u, choice: c, at: "x" });
  const at = "2099-01-02 16:00";
  const r = await D.pollDo({ poll, opt: 0, what: "exam", exam: e, at, place: "center", skip: "82" });
  assert.match(r.notice, /انطبق على 1/);
  const items = await find("sched_items", { exam_id: e });
  assert.deepEqual(items.map((x: any) => [x.user_id, String(x.at).slice(0, 16)]), [[81, at]], "82 انشال، و83 قال لا");
  // نفس الامتحان بنفس الموعد مرة ثانية: ما يتكرر
  const again = await D.pollDo({ poll, opt: 0, what: "exam", exam: e, at });
  assert.match(again.notice, /ما انطبق على 1/);
  assert.equal((await D.doLogOf(poll, 0)).length, 2);
  // الموعد الفايت ما ينقبل
  await assert.rejects(D.pollDo({ poll, opt: 0, what: "exam", exam: e, at: "2000-01-01 10:00" }), /بعد هسه/);
  // قائمة، وبعدين شغل على القائمة
  await D.pollDo({ poll, opt: 0, what: "list", name: "جماعة الجمعة" });
  const lists = await D.listsView();
  assert.equal(lists.length, 1);
  assert.deepEqual(lists[0].ids.sort(), [81, 82]);
  await D.pollDo({ list: lists[0].id, what: "list", name: "جماعة الجمعة" });
  assert.equal((await D.listsView())[0].ids.length, 2, "ما يتكرر بالقائمة");
  await D.listDel(lists[0].id);
  assert.equal((await D.listsView()).length, 0);
  assert.ok(await kvGet(`poll_do_${poll}_0`));
});
