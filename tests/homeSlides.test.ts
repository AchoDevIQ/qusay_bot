// 🖼 الشريط الإعلاني (2026-12-04): تنضاف من صفحة الإشعارات، توقف وتشتغل، للكل لو للي شاري بس، وترتيبها بالأسهم
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-slides-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, put } = await import("../lib/db.ts");
await initDb();
const { announceAction, slidesFor, noticeImage } = await import("../lib/notices.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
const add = async (title: string, aud: string) => {
  const fd = new FormData();
  fd.set("initData", sign(1)); fd.set("action", "slideAdd"); fd.set("title", title); fd.set("aud", aud); fd.set("linkUrl", "https://example.com/x");
  fd.set("image", new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }), "s.jpg");
  return await announceAction(fd) as { slides: { id: number; active: boolean }[] };
};

test("🖼 الشريط: يضيف، يوقف، للي شاري بس، والترتيب", async () => {
  await put("students", { user_id: 51, name: "طالب ما شاري", curr: "عربي", grade: "السادس العلمي", gov: "بغداد", gender: "بنين", exam: "إلكتروني", created: "2026-01-01" });
  await add("أولى", "all");
  const r = await add("ثانية", "bought");
  assert.equal(r.slides.length, 2);
  // اللي ما شاري يشوف الأولى بس
  assert.deepEqual((await slidesFor(51)).map((s) => s.title), ["أولى"]);
  const img = await noticeImage(new URL(`https://x${(await slidesFor(51))[0].image}`));
  assert.equal(img.status, 200, "صورة الشريحة تنفتح بلا رمز");
  // الترتيب: الثانية فوك
  await announceAction({ initData: sign(1), action: "slideMove", id: r.slides[1].id, dir: "up" });
  await announceAction({ initData: sign(1), action: "slideAud", id: r.slides[1].id });
  assert.deepEqual((await slidesFor(51)).map((s) => s.title), ["ثانية", "أولى"]);
  // توقف
  await announceAction({ initData: sign(1), action: "slideToggle", id: r.slides[0].id });
  assert.deepEqual((await slidesFor(51)).map((s) => s.title), ["ثانية"]);
  await announceAction({ initData: sign(1), action: "slideDel", id: r.slides[1].id });
  assert.deepEqual(await slidesFor(51), []);
});
