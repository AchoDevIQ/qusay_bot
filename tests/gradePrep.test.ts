// 📖 نسخ الامتحانات الجاية للمصحح، والحماية قبل الامتحان (طلبه 2026-12-01)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-gprep-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", PDF_DIR: tmp, CONTENT_DIR: tmp });
delete process.env.FIREBASE_STORAGE_BUCKET;
const { initDb, insert, put } = await import("../lib/db.ts");
await initDb();
const { files } = await import("../lib/files.ts");
const { stamp } = await import("../lib/util.ts");
const { fileToken } = await import("../lib/webAuth.ts");
const { examFile } = await import("../lib/examApi.ts");
const P = await import("../lib/gradePrep.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  params.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update("1:test").digest()).update(check).digest("hex"));
  return params.toString();
};

test("📖 المصحح بالصلاحية يشوف الجروبات الجاية ونسخها ويفتح جوابها؛ وبدونها ما يفتح جواب نسخة قبل ما يبدي امتحانها", async () => {
  const e = await insert("bank_exams", { slug: "c2", chapter: "الفصل الثاني", ord: 13, title: "فاينل", info: "", minutes: 60, pos: 1 });
  const v = await insert("bank_versions", { exam_id: e, model: "A", kind: "mandatory", ok: 1, answer_pdf: "answers/c2/A.pdf" });
  await files().write("answers/c2/A.pdf", Buffer.from("%PDF-1.4"), "application/pdf");
  await files().write("c2/e13/A/student_ar_1.png", Buffer.from("png"), "image/png");
  await files().write("other/x.png", Buffer.from("png"), "image/png");
  const c = await insert("centers", { name: "البنوك", active: 1 });
  await put("place_dates", { center_id: c, exam_id: e, day: stamp().slice(0, 10), versions: JSON.stringify({ "16:00": v }) });
  await put("staff", { user_id: 41, name: "مصحح", perms: "grade" });
  await put("staff", { user_id: 42, name: "مصحح ثقة", perms: "grade,gprep" });
  // بدون الصلاحية: الصفحة ممنوعة، والجواب والأسئلة ما ينفتحون قبل الامتحان، وباقي الملفات عادي
  await assert.rejects(P.prepAction({ initData: sign(41) }), /نسخ الامتحانات الجاية/);
  await assert.rejects(examFile(fileToken(41), "answers/c2/A.pdf", "grade"), /بعد ما يبدي الامتحان/);
  await assert.rejects(examFile(fileToken(41), "c2/e13/A/student_ar_1.png", "grade"), /بعد ما يبدي الامتحان/);
  assert.ok((await examFile(fileToken(41), "other/x.png", "grade")).body.length);
  // بالصلاحية: يشوف الجروب ونسخته، ويفتح الجواب
  const d: any = await P.prepAction({ initData: sign(42) });
  assert.deepEqual(d.groups.map((g: any) => [g.center, g.slots.map((s: any) => [s.time, s.model])]), [["البنوك", [["16:00", "A"]]]]);
  assert.equal(d.versions[0].answer, "answers/c2/A.pdf");
  assert.deepEqual(d.versions[0].pages, ["c2/e13/A/student_ar_1.png"]);
  assert.ok((await examFile(fileToken(42), "answers/c2/A.pdf", "grade")).body.length);
  // صاحب البوت دائماً
  assert.ok((await P.prepAction({ initData: sign(1) })).groups.length);
});
