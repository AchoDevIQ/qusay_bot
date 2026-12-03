// 📦 المخزن (2026-12-04): دفعة المطبعة تزيد العدد وتروح للمصروفات، النسخ اللي عند المكتبة تنقص ببيعها،
// وموزع الجملة ياخذ من المخزن ويدفع، واللي استلمته يطلع بالتقرير
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "qmath-inv-"));
Object.assign(process.env, { DB_PATH: ":memory:", TOKEN: "1:test", ADMIN: "1", STORE_URL: "", PDF_DIR: tmp, CONTENT_DIR: tmp, CHROME_PATH: path.join(tmp, "none"), ASSETS_DIR: path.join(tmp, "none"), SETTINGS_FILE: path.join(tmp, "none") });
globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }))) as typeof fetch;
const { initDb, insert, find } = await import("../lib/db.ts");
await initDb();
const { productAction } = await import("../lib/productApi.ts");
const { libAction } = await import("../lib/libApi.ts");
const { moneyAction } = await import("../lib/money.ts");
(await import("../lib/appLectures.ts")).setLecturesDcForTest(async () => ({ orders: [] }));
const sign = (uid: number) => {
  const params = new URLSearchParams({ auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: uid }) });
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const key = createHmac("sha256", "WebAppData").update("1:test").digest();
  params.set("hash", createHmac("sha256", key).update(check).digest("hex"));
  return params.toString();
};
type Inv = { batches: { unit: number | null }; held: { key: string; given: number; sold: number; left: number }[]; home: number | null };
type P = { id: number; name: string; stock: Record<string, { count: number | null }>; inv: Record<string, Inv> };
const prod = (r: unknown, id: number) => (r as { cats: { products: P[] }[] }).cats.flatMap((c) => c.products).find((p) => p.id === id)!;

test("📦 الدفعة، النسخ عند المكتبة، وموزع الجملة", async () => {
  const cat = Number(await insert("cats", { name: "الملازم", active: 1 }));
  const pid = Number(await insert("products", { name: "ملزمة الفصل الأول", price: 15000, cat_id: cat, active: 1, mode: "both" }));
  const office = Number(await insert("offices", { name: "مكتبة النور", lim: 0, active: 1 }));
  // 📥 دفعة 500 نسخة بمليون
  const b = await productAction({ initData: sign(1), action: "batch", id: pid, lang: "عربي", qty: "500", cost: "1000000", supplier: "مطبعة الرافدين" });
  let p = prod(b, pid);
  assert.equal(p.stock["عربي"].count, 500);
  assert.equal(p.inv["عربي"].batches.unit, 2000);
  const exp = (await find("expenses")).find((e) => e.cat === "📚 طباعة الملازم");
  assert.equal(Number(exp?.amount), 1000000, "المبلغ راح للمصروفات");
  // 📦 سلّمت المكتبة 50، وباعت 3
  await productAction({ initData: sign(1), action: "hand", id: pid, lang: "عربي", holder: `office:${office}`, qty: "50" });
  await insert("orders", { name: "طالب", items: JSON.stringify([{ id: pid, name: "ملزمة الفصل الأول", qty: 3 }]), total: 45000, printed: 3, office_id: office, curr: "عربي", created: "2099-01-01 10:00:00" });
  const l = await productAction({ initData: sign(1), action: "list" });
  p = prod(l, pid);
  const h = p.inv["عربي"].held.find((x) => x.key === `office:${office}`)!;
  assert.deepEqual([h.given, h.sold, h.left], [50, 3, 47]);
  assert.equal(p.inv["عربي"].home, 500 - 47);
  await assert.rejects(() => productAction({ initData: sign(1), action: "hand", id: pid, lang: "عربي", holder: `office:${office}`, qty: "60", back: true }), /عده 47 بس/);
  // 🚚 موزع ياخذ 100 بـ10000 ويدفع 600000
  await libAction({ initData: sign(1), action: "distAdd", name: "أبو علي", phone: "0770" });
  const d0 = (await find("distributors"))[0];
  await libAction({ initData: sign(1), action: "distSale", dist: d0.id, id: pid, lang: "عربي", qty: "100", price: "10000" });
  const r = await libAction({ initData: sign(1), action: "distPay", dist: d0.id, amount: "600000" }) as { distributors: { owes: number; total: number }[] };
  assert.deepEqual([r.distributors[0].total, r.distributors[0].owes], [1000000, 400000]);
  p = prod(await productAction({ initData: sign(1), action: "list" }), pid);
  assert.equal(p.stock["عربي"].count, 400, "اللي أخذه الموزع نقص من المخزن");
  const m = await moneyAction({ initData: sign(1), action: "list", month: (await find("dist_pays"))[0].created.slice(0, 7) }) as { report: { income: { key: string; amount: number }[] } };
  assert.equal(m.report.income.find((x) => x.key === "dist")?.amount, 600000);
});
