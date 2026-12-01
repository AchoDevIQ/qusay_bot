// 🧠 تحليل الخطوات مالتنا من ملف الحل النموذجي (طلبه 2026-12-01)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-draft-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", PDF_DIR: tmp, CONTENT_DIR: tmp, ANTHROPIC_API_KEY: "x" });
delete process.env.FIREBASE_STORAGE_BUCKET;
const { initDb, insert, kvGet, kvSet } = await import("../lib/db.ts");
await initDb();
const { files } = await import("../lib/files.ts");
const Q = await import("../lib/qusayGrade.ts");
const D = await import("../lib/stepDraft.ts");
let req: any = null, retry: any = null;
Q.setQgApi({
  create: async (r: any) => {
    // المرة الثانية: يعيد السؤال اللي مجموعه غلط بس
    if (/your steps add up/.test(r.messages[0].content[1].text)) { retry = r; return { id: "m2", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 500, output_tokens: 100 },
      content: [{ type: "text", text: JSON.stringify({ questions: [{ n: 2, steps: [{ text: "أ", points: 2, parts: [] }, { text: "ب", points: 3, parts: [] }] }] }) }] } as any; }
    req = r; return { id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "end_turn", usage: { input_tokens: 9000, output_tokens: 1500 },
    content: [{ type: "text", text: JSON.stringify({ questions: [
      { n: 1, steps: [{ text: "$C=\sqrt{6}$ ; $b^{2}=2$", points: 6, parts: [{ text: "$C=\sqrt{6}$", points: 2 }, { text: "$b^{2}=2$", points: 4 }] }, { text: "$F(2,-1)$", points: 4, parts: [] }] },
      { n: 2, steps: [{ text: "خطأ", points: 3, parts: [{ text: "أ", points: 1 }, { text: "ب", points: 1 }] }] },
    ] }) }] } as any; },
  batchCreate: async () => "x", batchGet: async () => ({ ended: false, results: [] }),
});

test("🧠 يحلل النموذج من الـ PDF: البلوكات ودرجاتها، والتقسيم بس إذا مجموعه صح، والسؤال اللي مجموعه غلط ما ينطبق؛ و«امشي عليها» يحفظ القديمة نسخة", async () => {
  const e = await insert("bank_exams", { slug: "c2", chapter: "الفصل الثاني", ord: 1, title: "فاينل", info: "", minutes: 60, pos: 1 });
  await files().write("answers/a.pdf", Buffer.from("%PDF-1.4 test"), "application/pdf");
  const v = await insert("bank_versions", { exam_id: e, model: "A", kind: "mandatory", ok: 1, answer_pdf: "answers/a.pdf" });
  const q1 = await insert("bank_questions", { version_id: v, n: 1, max_mark: 10, q_text: "جد المعادلة" });
  const q2 = await insert("bank_questions", { version_id: v, n: 2, max_mark: 5 });
  await kvSet(`ai_rubric_q_${q1}`, JSON.stringify({ steps: [{ text: "old", points: 10 }], alts: [], chapter: "conics" }));
  const d = await D.draftVersion(v);
  assert.equal(req.messages[0].content[0].type, "document", "الـ PDF يروح كله");
  assert.match(req.messages[0].content[1].text, /Question 1: maximum 10/);
  assert.deepEqual(d.qs[0].steps.map((s) => [s.points, s.parts?.length ?? 0]), [[6, 2], [4, 0]]);
  assert.ok(d.qs[0].ok);
  // س2 مجموعه 3 مو 5: رجع قراه مرة ثانية بس هو، وصار 5
  assert.match(retry.messages[0].content[1].text, /Question 2: your steps add up to 3 but its maximum is 5/);
  assert.doesNotMatch(retry.messages[0].content[1].text, /Question 1: your steps/);
  assert.ok(retry.messages[0].content[0].cache_control, "الملف بالكاش");
  assert.ok(d.qs[1].ok, "تصلّح بالمرة الثانية");
  assert.deepEqual(d.qs[1].steps.map((s) => s.points), [2, 3]);
  const view = await D.draftView(e);
  assert.equal(view[0].qs[0].saved[0].text, "old");
  assert.ok(view[0].iqd !== null);
  assert.equal(await D.useDraft(v), 2);
  const now = JSON.parse((await kvGet(`ai_rubric_q_${q1}`))!);
  assert.deepEqual(now.steps.map((s: any) => s.points), [2, 4, 4], "الأجزاء صارت خطوات");
  assert.equal(now.chapter, "conics", "فصل السؤال يبقى");
  assert.equal(JSON.parse((await kvGet(`ai_rubric_bak_q_${q1}`))!).steps[0].text, "old", "القديمة نسخة");
  assert.deepEqual(JSON.parse((await kvGet(`ai_rubric_q_${q2}`))!).steps.map((s: any) => s.points), [2, 3]);
});

test("🧠 «\rightarrow» اللي صار حرف تحكم يرجع أمره، والرياضيات الصح ما تتغير", () => {
  assert.equal(D.fixTex("a \rightarrow b"), "a \\rightarrow b", "حرف التحكم يرجع أمر");
  assert.equal(D.fixTex("\times 3 ; \frac{1}{2} ; \x08eta"), "\\times 3 ; \\frac{1}{2} ; \\beta");
  assert.equal(D.fixTex("$\\frac{1}{2} \\rightarrow x$"), "$\\frac{1}{2} \\rightarrow x$", "الصح ما يتغير");
});
