// 🏬 سعر الجملة (2026-12-04): المكتبة تبيع للطالب بسعر المفرد، وتسلّم سعر الجملة بس (الملازم)، والباقي بسعره كامل
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-whole-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, insert, put, find } = await import("../lib/db.ts");
await initDb();
const { posSale } = await import("../lib/office.ts");
const { officeUnsettled } = await import("../lib/data.ts");
const { productAction } = await import("../lib/productApi.ts");
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};

test("🏬 المكتبة تسلّم سعر الجملة للملزمة، وسعر غيرها كامل", async () => {
  const cat = Number(await insert("cats", { name: "الكل", active: 1 }));
  const book = Number(await insert("products", { name: "ملزمة الفصل الأول", price: 15000, cat_id: cat, active: 1, mode: "both" }));
  const other = Number(await insert("products", { name: "دفتر", price: 5000, cat_id: cat, active: 1, mode: "both" }));
  await productAction({ initData: sign(1), action: "save", id: book, name: "ملزمة الفصل الأول", price: "15000", mode: "both", catId: cat, wholesale: "12000" });
  await assert.rejects(() => productAction({ initData: sign(1), action: "save", id: book, name: "ملزمة الفصل الأول", price: "15000", mode: "both", catId: cat, wholesale: "16000" }), /أقل من سعر المفرد/);
  const office = Number(await insert("offices", { name: "مكتبة النور", lim: 0, active: 1 }));
  await put("office_users", { user_id: 900, office_id: office, name: "صاحب المكتبة" });
  await put("students", { user_id: 61, name: "طالب", curr: "عربي", grade: "السادس العلمي", gov: "بغداد", gender: "بنين", exam: "إلكتروني", phone1: "0770", created: "2026-01-01" });
  const r = await posSale(900, { sid: 61, i: [[book, 2], [other, 1]] });
  assert.ok(!r.error, r.error);
  const o = (await find("orders", { office_id: office }))[0];
  assert.equal(Number(o.total), 35000, "الطالب دفع سعر المفرد");
  assert.equal(Number(o.due), 29000, "المكتبة تسلّم 2×12000 + 5000");
  assert.equal((await officeUnsettled(office)).total, 29000);
});
