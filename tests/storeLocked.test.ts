// 🛒 الطالب المسجل: معلوماته المقفولة (الاسم والمنهج والعنوان) ما تنفحص بالطلب، حتى لو بيها نقص (طلبه 2026-12-01: «الطلب ما يكتمل»)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-storelock-"));
Object.assign(process.env, {
  DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp,
  CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none"),
});
const calls: { method: string; p: any }[] = [];
let nextId = 100;
globalThis.fetch = (async (url: string, init: any) => {
  const method = String(url).split("/").pop()!;
  const p = init?.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(init?.body ?? "{}");
  calls.push({ method, p });
  return new Response(JSON.stringify({ ok: true, result: method === "getMe" ? { username: "test_bot" } : { message_id: ++nextId } }));
}) as typeof fetch;
const { initDb, insert, put, find } = await import("../lib/db.ts");
await initDb();
const { onStoreOrder } = await import("../lib/student.ts");

test("🛒 طالب مسجل اسمه بيه رقم وجانبه مو مختار: طلبه ينقبل بمعلوماته المحفوظة، والجديد ينفحص مثل قبل", async () => {
  const cat = await insert("cats", { name: "قسم" });
  const pid = await insert("products", { name: "ملزمة الفصل الأول", price: 5000, cat_id: cat, mode: "both" });
  await put("students", { user_id: 77, name: "طالب تجربة 18", curr: "عربي", gov: "بغداد", side: "", area: "تجربة", phone1: "07709776677", phone2: "07709999998", exam: "إلكتروني", created: "x" });
  const order = { n: "", cu: "", g: "", s: "", a: "", p1: "07709776677", p2: "07709999998", i: [[pid, 1]], t: 9000, ag: 1, tm: 1, mn: 1 };
  calls.length = 0;
  await onStoreOrder(77, 77, JSON.stringify(order), { username: "" });
  const said = JSON.stringify(calls);
  assert.ok(!said.includes("ما اكتمل الطلب"), said.slice(0, 400));
  assert.match(said, /ملخص طلبك[\s\S]*طالب تجربة 18/, "وصل لملخص الطلب بمعلوماته المحفوظة");
  // طالب جديد (مو مسجل) بلا جانب: ينفحص مثل قبل
  calls.length = 0;
  await onStoreOrder(78, 78, JSON.stringify({ ...order, n: "علي حسن محمد جاسم", cu: "عربي", g: "بغداد", s: "", a: "الكرادة" }), { username: "" });
  assert.ok(JSON.stringify(calls).includes("اختر الرصافة أو الكرخ"));
});
