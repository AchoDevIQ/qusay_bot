// 🔄 الصورة المدورة تتعدل وحدها قبل تصحيح قصي (طلبه 2026-12-01)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-turn-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", PDF_DIR: tmp, CONTENT_DIR: tmp });
delete process.env.FIREBASE_STORAGE_BUCKET;
const { initDb, insert, one, kvGet } = await import("../lib/db.ts");
await initDb();
const { files } = await import("../lib/files.ts");
const { createCanvas, loadImage } = await import("@napi-rs/canvas");
const T = await import("../lib/photoTurn.ts");

/** صورة 200×100: مربع أحمر باليسار فوگ */
async function pic() {
  const cv = createCanvas(200, 100), c = cv.getContext("2d");
  c.fillStyle = "#fff"; c.fillRect(0, 0, 200, 100);
  c.fillStyle = "#f00"; c.fillRect(0, 0, 40, 40);
  return await cv.encode("jpeg", 95);
}
const redAt = async (b: Buffer, x: number, y: number) => {
  const im = await loadImage(b); const cv = createCanvas(im.width, im.height); const c = cv.getContext("2d"); c.drawImage(im, 0, 0);
  const d = c.getImageData(x, y, 1, 1).data; return d[0] > 200 && d[1] < 80;
};

test("🔄 تنلف ربع لفة مع عقرب الساعة: الطول والعرض يتبادلون، والزاوية اليسرى فوگ تصير اليمنى فوگ", async () => {
  const r = await T.rotateJpeg(await pic(), 90);
  const im = await loadImage(r);
  assert.deepEqual([im.width, im.height], [100, 200]);
  assert.ok(await redAt(r, 90, 10), "يمين فوگ");
  assert.ok(!(await redAt(r, 10, 10)));
  const u = await T.rotateJpeg(await pic(), 180);
  assert.ok(await redAt(u, 190, 90), "مقلوبة: يمين جوة");
});

test("🔄 ورقة: الصورة اللي يگول عليها 90 تنلف وتصير هي صورة الجواب، والعدلة تبقى، ومرة وحدة بس", async () => {
  await files().write("ans/t1.jpg", await pic(), "image/jpeg");
  await files().write("ans/t2.jpg", await pic(), "image/jpeg");
  const a1 = await insert("exam_answers", { item_id: 77, q: 1, file: "ans/t1.jpg", created: "x" });
  const a2 = await insert("exam_answers", { item_id: 77, q: 2, file: "ans/t2.jpg", created: "x" });
  let calls = 0, images = 0;
  const create = async (req: any) => { calls++; images = req.messages[0].content.filter((c: any) => c.type === "image").length; return { content: [{ type: "text", text: JSON.stringify({ rot: [90, 0] }) }], usage: { input_tokens: 500, output_tokens: 10 } }; };
  const r = await T.turnPhotos(77, create, "m");
  assert.equal(r.turned, 1);
  assert.equal(images, 2, "صورتين مصغرات بطلب واحد");
  assert.deepEqual(r.tokens, { in: 500, out: 10 });
  const f1 = String((await one("exam_answers", { id: a1 }))!.file);
  assert.equal(f1, "ans/t1_r90.jpg");
  assert.deepEqual(await loadImage((await files().read(f1))!).then((im) => [im.width, im.height]), [100, 200]);
  assert.equal(String((await one("exam_answers", { id: a2 }))!.file), "ans/t2.jpg", "العدلة تبقى");
  assert.equal((await T.turnPhotos(77, create, "m")).turned, 0);
  assert.equal(calls, 1, "مرة وحدة للورقة");
  assert.ok(await kvGet("photo_turn_77"));
  // ورقة بلا صور تنقرا: ولا طلب
  await insert("exam_answers", { item_id: 78, q: 1, file: "ans/none.jpg", created: "x" });
  assert.equal((await T.turnPhotos(78, create, "m")).turned, 0);
  assert.equal(calls, 1);
});
