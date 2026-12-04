// 📰 المقالات و❔ الأسئلة الشائعة (2026-12-04): المنشور بس يطلع للتطبيق، المسودة والمخفي لا، والترتيب بالأسهم
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-content-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb } = await import("../lib/db.ts");
await initDb();
const { contentAction, publicContent, contentImage } = await import("../lib/content.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("📰 المقالة المنشورة بصورتها تطلع، والمسودة لا، والأسئلة بالترتيب والمخفي ما يطلع", async () => {
  const fd = new FormData();
  fd.set("initData", sign(1)); fd.set("action", "articleSave"); fd.set("title", "شلون تذاكر الرياضيات"); fd.set("body", "خطوة خطوة..."); fd.set("published", "1"); fd.set("linkUrl", "https://example.com/r"); fd.set("linkLabel", "سجّل هسه");
  fd.append("image", new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }), "a.jpg");
  await contentAction(fd);
  await contentAction({ initData: sign(1), action: "articleSave", title: "مسودة", body: "بعدها", published: false });
  await contentAction({ initData: sign(1), action: "faqSave", q: "شلون أشتري؟", a: "من المتجر" });
  const r = await contentAction({ initData: sign(1), action: "faqSave", q: "وين الامتحانات؟", a: "بمساري" });
  // الثاني فوك، والأول مخفي
  await contentAction({ initData: sign(1), action: "faqMove", id: r.faqs[1].id, dir: "up" });
  const pub0 = await publicContent();
  assert.deepEqual(pub0.faqs.map((f) => f.question), ["وين الامتحانات؟", "شلون أشتري؟"]);
  await contentAction({ initData: sign(1), action: "faqToggle", id: r.faqs[0].id });
  const pub = await publicContent();
  assert.deepEqual(pub.faqs.map((f) => f.question), ["وين الامتحانات؟"]);
  assert.deepEqual(pub.posts.map((p) => p.title), ["شلون تذاكر الرياضيات"], "المسودة ما تطلع");
  assert.equal(pub.posts[0].linkLabel, "سجّل هسه");
  assert.equal(pub.posts[0].images.length, 1);
  const img = await contentImage(new URL(`https://x${pub.posts[0].images[0]}`));
  assert.equal(img.status, 200, "صورة المقالة تنفتح بلا دخول");
  await assert.rejects(() => contentAction({ initData: sign(1), action: "articleSave", title: "x", body: "y", linkUrl: "http://bad" }), /عنوان|https/);
});
