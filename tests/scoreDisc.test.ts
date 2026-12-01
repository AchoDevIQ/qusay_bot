// 🎁 خصم التفوق بالسيطرة (طلبه 2026-12-01)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-sdisc-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "https://x.test", PDF_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
const calls: { method: string; p: any }[] = [];
globalThis.fetch = (async (url: string, init: any) => { calls.push({ method: String(url).split("/").pop()!, p: JSON.parse(init?.body ?? "{}") }); return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })); }) as typeof fetch;
const { initDb, insert, put } = await import("../lib/db.ts");
await initDb();
const SD = await import("../lib/scoreDisc.ts");
const { send } = await import("../lib/telegram.ts");
const { onStoreOrder } = await import("../lib/student.ts");

test("🎁 جاب 90% أو أكثر بالسيطرة: خصم 2% مرة وحدة لكل سيطرة، ورسالة له ولولي أمره؛ وأقل من 90 ما ياخذ", async () => {
  const tell = (to: number, t: string) => send(to, t);
  assert.equal(await SD.grantScoreDisc(50, "علي حسن", "الفصل الأول", 1, 85, tell, 60), 0, "85% ما ياخذ");
  assert.equal(await SD.creditOf(50), null);
  calls.length = 0;
  assert.equal(await SD.grantScoreDisc(50, "علي حسن", "الفصل الأول", 2, 92, tell, 60), 2);
  assert.deepEqual(calls.map((c) => c.p.chat_id), [50, 60], "له ولولي أمره");
  assert.match(calls[0].p.text, /خصم 2%/);
  assert.equal(await SD.grantScoreDisc(50, "علي حسن", "الفصل الأول", 2, 95, tell, 60), 0, "نفس السيطرة مرة وحدة");
  assert.equal((await SD.creditOf(50))!.pct, 2);
});

test("🎁 الخصم على المحاضرات والامتحانات بس: 100,000 امتحانات تصير 98,000، والملزمة بسعرها، والتوصيل بلا خصم؛ ويخلص بعد الطلب", async () => {
  const r = SD.withScoreDisc([{ name: "الفصل الأول - امتحانات إلكتروني", price: 100000, qty: 1 }, { name: "ملزمة الفصل الأول", price: 10000, qty: 1 }], { pct: 2, ch: "x", at: "x" });
  assert.deepEqual(r.items.map((i) => i.price), [98000, 10000]);
  assert.equal(r.off, 2000);
  // ملخص الطلب بالبوت: 100,000 + توصيل 4,000 = 104,000، بخصم التفوق 102,000
  await put("fees", { gov: "بغداد", fee: 4000 });
  const cat = await insert("cats", { name: "قسم", active: 1 });
  const pid = await insert("products", { name: "الفصل الأول - امتحانات إلكتروني", price: 100000, cat_id: cat, mode: "both", active: 1, hidden: 0 });
  await put("students", { user_id: 50, name: "علي حسن محمد كاظم", curr: "عربي", gov: "بغداد", side: "الكرخ", area: "المنصور", phone1: "07709776677", phone2: "07709999998", exam: "إلكتروني", created: "x" });
  calls.length = 0;
  await onStoreOrder(50, 50, JSON.stringify({ p1: "07709776677", p2: "07709999998", i: [[pid, 1]], t: 102000, ag: 1, tm: 1, mn: 1 }), { username: "" });
  // المجموع من الصفحة (102,000) طابق السيرفر، فالطلب كمل
  const { find } = await import("../lib/db.ts");
  const o = (await find("orders", { user_id: 50 }))[0];
  assert.deepEqual([o.subtotal, o.fee, o.total], [98000, 4000, 102000]);
  assert.equal(JSON.parse(o.items)[0].sd, 2);
  assert.equal(await SD.creditOf(50), null, "مرة وحدة: خلص بهذا الطلب");
});
