// 🛟 نسخ التعويض (2026-12-03): التعويضية أول، وإذا ماكو فالإجبارية. الحرف للفصل لو للموضوع، وإذا ما موجود ياخذ اللي قبله
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-mkv-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, insert } = await import("../lib/db.ts");
await initDb();
const M = await import("../lib/makeupVersions.ts");

test("🛟 الحرف نفسه، وإلا اللي قبله، وإلا أول نسخة", () => {
  const list = ["A", "B", "C"].map((m, i) => ({ id: i + 1, model: m, kind: "makeup", ok: 1 }));
  assert.equal(M.pickLetter(list, "B")!.model, "B");
  assert.equal(M.pickLetter(list, "D")!.model, "C", "D ما موجود: ياخذ C");
  assert.equal(M.pickLetter(list, "")!.model, "A");
  assert.equal(M.pickLetter([{ id: 9, model: "C", kind: "makeup", ok: 1 }], "A")!.model, "C", "ماكو قبله: أول نسخة");
});

test("🛟 من التعويضية إذا موجودة، وإلا من الإجبارية، والموضوع يغلب الفصل", async () => {
  const e1 = Number(await insert("bank_exams", { chapter: "الفصل الأول", ord: 1, title: "امتحان 1" }));
  const e2 = Number(await insert("bank_exams", { chapter: "الفصل الأول", ord: 2, title: "امتحان 2" }));
  const v = async (exam: number, model: string, kind: string) => Number(await insert("bank_versions", { exam_id: exam, model, kind, ok: 1 }));
  await v(e1, "A", "mandatory"); const e1B = await v(e1, "B", "makeup"); const e1C = await v(e1, "C", "makeup");
  const e2A = await v(e2, "A", "mandatory"); const e2B = await v(e2, "B", "mandatory");
  await M.setMakeupLetter({ chapter: "الفصل الأول", letter: "C" });
  assert.equal(await M.makeupVersionOf({ id: e1, chapter: "الفصل الأول" }), e1C);
  assert.equal(await M.makeupVersionOf({ id: e2, chapter: "الفصل الأول" }), e2B, "ماكو تعويضية: الإجبارية، وC ما موجود فياخذ B");
  await M.setMakeupLetter({ exam: e1, letter: "B" });
  assert.equal(await M.makeupVersionOf({ id: e1, chapter: "الفصل الأول" }), e1B, "الموضوع يغلب الفصل");
  await M.setMakeupLetter({ chapter: "الفصل الأول", letter: "A" });
  assert.equal(await M.makeupVersionOf({ id: e2, chapter: "الفصل الأول" }), e2A);
});

test("🛠 امتحان ما يدخل بالتعويض، و📊 تقرير الامتحان لكل مكان ووقت", async () => {
  await M.setNoMakeup(77, true);
  assert.deepEqual(await M.noMakeupList(), [77]);
  await M.setNoMakeup(77, false);
  assert.deepEqual(await M.noMakeupList(), []);
  const { put } = await import("../lib/db.ts");
  const ex = Number(await insert("bank_exams", { chapter: "الفصل الثاني", ord: 1, title: "امتحان التقرير" }));
  await put("students", { user_id: 501, name: "أ", exam: "إلكتروني", created: "2026-01-01" });
  await put("students", { user_id: 502, name: "ب", exam: "إلكتروني", created: "2026-01-01" });
  await put("students", { user_id: 503, name: "ج", exam: "إلكتروني", created: "2026-01-01" });
  await insert("sched_items", { user_id: 501, exam_id: ex, at: "2026-12-01 16:00", status: "done", graded_at: "2026-12-02", total: 80 });
  await insert("sched_items", { user_id: 502, exam_id: ex, at: "2026-12-01 16:00", status: "done", graded_at: "2026-12-02", total: 100 });
  await insert("sched_items", { user_id: 503, exam_id: ex, at: "2026-12-01 16:00", status: "missed" });
  await insert("sched_items", { user_id: 503, exam_id: ex, at: "2026-12-01 18:00", status: "done", kind: "optional" });
  const rows = await (await import("../lib/examReport.ts")).examReport(ex);
  assert.deepEqual(rows, [{ place: "💻 إلكتروني", at: "2026-12-01 16:00", total: 3, took: 2, missed: 1, waiting: 0, graded: 2, avg: 90, max: 100 }]);
});

test("🗓 كل المراكز بالأسابيع: كل أسبوع (يبدي السبت) سطر، وكل مكان عمود", async () => {
  const { put } = await import("../lib/db.ts");
  const { placesOverview } = await import("../lib/schedApi.ts");
  const ex = Number(await insert("bank_exams", { chapter: "الفصل الخامس", ord: 1, title: "تكامل 1" }));
  const ex2 = Number(await insert("bank_exams", { chapter: "الفصل الخامس", ord: 2, title: "تكامل 2" }));
  await put("place_dates", { center_id: 0, exam_id: ex, day: "2026-12-06", versions: "{}" });
  await put("place_dates", { center_id: 0, exam_id: ex2, day: "2026-12-13", versions: "{}" });
  const o = await placesOverview();
  const w = o.weeks.filter((x) => x.cells[0].some((c) => c.title.startsWith("تكامل")));
  assert.deepEqual(w.map((x) => x.start), ["2026-12-05", "2026-12-12"], "الأسبوع يبدي السبت");
  assert.equal(w[0].cells[0][0].title, "تكامل 1");
});
