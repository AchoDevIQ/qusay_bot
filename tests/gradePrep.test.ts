// 🗺 خريطة الامتحان للمصحح بثلث فئات، والحماية قبل الامتحان (طلبه 2026-12-01)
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
const { addMinutes } = await import("../lib/scheduleRules.ts");
const { fileToken } = await import("../lib/webAuth.ts");
const { examFile } = await import("../lib/examApi.ts");
const P = await import("../lib/gradePrep.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  params.set("hash", createHmac("sha256", createHmac("sha256", "WebAppData").update("1:test").digest()).update(check).digest("hex"));
  return params.toString();
};
const day = (n: number) => addMinutes(`${stamp().slice(0, 10)} 00:00`, n * 1440).slice(0, 10);

test("🗺 الخريطة: بلا صلاحية ما يشوف شي، «الحالي» يشوف الامتحان اللي بدا، و«الحالي والجاي» يشوف الجاي هم؛ والملفات نفس الشي", async () => {
  const exam = async (ord: number, title: string, model: string) => {
    const e = await insert("bank_exams", { slug: "c2", chapter: "الفصل الثاني", ord, title, info: "", minutes: 90, pos: ord });
    const v = await insert("bank_versions", { exam_id: e, model, kind: "mandatory", ok: 1, answer_pdf: `answers/c2/${model}.pdf` });
    await files().write(`answers/c2/${model}.pdf`, Buffer.from("%PDF-1.4"), "application/pdf");
    return { e, v };
  };
  const now = await exam(1, "1&2", "A"), next = await exam(2, "3&4", "B"), far = await exam(3, "5&6", "C");
  await files().write("c2/e1/A/student_ar_1.png", Buffer.from("png"), "image/png");
  const zay = await insert("centers", { name: "زيونة", active: 1 }), ban = await insert("centers", { name: "معهد البنوك", active: 1 });
  // الحالي: بدا أمس بزيونة، والبنوك باچر. الجاي: بعد 3 أيام. الأبعد: بعد 6 أيام
  await put("place_dates", { center_id: zay, exam_id: now.e, day: day(-1), versions: JSON.stringify({ "11:00": now.v }) });
  await put("place_dates", { center_id: ban, exam_id: now.e, day: day(1), versions: JSON.stringify({ "09:30": now.v }) });
  await put("place_dates", { center_id: zay, exam_id: next.e, day: day(3), versions: JSON.stringify({ "11:00": next.v }) });
  await put("place_dates", { center_id: zay, exam_id: far.e, day: day(6), versions: JSON.stringify({ "11:00": far.v }) });
  await put("staff", { user_id: 41, name: "مصحح", perms: "grade" });
  await put("staff", { user_id: 43, name: "مصحح الحالي", perms: "grade,gnow" });
  await put("staff", { user_id: 42, name: "مصحح الحالي والجاي", perms: "grade,gprep" });
  // ١) بلا صلاحية
  await assert.rejects(P.prepAction({ initData: sign(41) }), /خريطة الامتحان/);
  await assert.rejects(examFile(fileToken(41), "answers/c2/A.pdf", "grade"), /بعد ما يبدي الامتحان/);
  await assert.rejects(examFile(fileToken(41), "c2/e1/A/student_ar_1.png", "grade"), /بعد ما يبدي الامتحان/);
  // ٢) الحالي بس: خريطة «1&2» كاملة بكل المراكز، والفترة من وقت البداية لنهاية الامتحان، وبدون أعداد
  const a: any = await P.prepAction({ initData: sign(43) });
  assert.deepEqual(a.maps.map((m: any) => [m.title, m.which]), [["1&2", "now"]]);
  assert.deepEqual(a.maps[0].rows.map((r: any) => [r.center, r.from, r.to, r.model]), [["زيونة", "11:00", "12:30", "A"], ["معهد البنوك", "09:30", "11:00", "A"]]);
  assert.ok(!("students" in a.maps[0].rows[0]), "بدون أعداد");
  assert.ok((await examFile(fileToken(43), "answers/c2/A.pdf", "grade")).body.length);
  await assert.rejects(examFile(fileToken(43), "answers/c2/B.pdf", "grade"), /بعد ما يبدي الامتحان/);
  // ٣) الحالي والجاي: «3&4» هم، و«5&6» لا
  const b: any = await P.prepAction({ initData: sign(42) });
  assert.deepEqual(b.maps.map((m: any) => [m.title, m.which]), [["1&2", "now"], ["3&4", "next"]]);
  assert.ok((await examFile(fileToken(42), "answers/c2/B.pdf", "grade")).body.length);
  await assert.rejects(examFile(fileToken(42), "answers/c2/C.pdf", "grade"), /بعد ما يبدي الامتحان/);
  assert.ok(b.versions.find((v: any) => v.model === "A").pages.includes("c2/e1/A/student_ar_1.png"));
  // صاحب البوت كلشي
  assert.ok((await examFile(fileToken(1), "answers/c2/C.pdf", "grade")).body.length);
});
