// 📦 المخزن الأوسع (طلبه 2026-12-04، بدل «المخزون» بلوحة صديقه، وكل شي بمكانه):
// ١. 📥 استلام دفعة من المطبعة (بالمنتج نفسه): العدد ينضاف للمخزن، والمبلغ يروح للمصروفات «📚 طباعة الملازم»، وكلفة النسخة تطلع
// ٢. 📦 النسخ اللي عند كل مكتبة لو مساعد يبيع مباشر: سلّمته كم، باع كم، باقي عده كم (البيعة من يمه تنقص وحدها)
// ٣. 🚚 موزعين الجملة (بصفحة المكتبات): ياخذون بسعر خاص ويبيعون هم، كم أخذ، كم دفع، كم باقي عليه
import { find, insert, one, update, type Row } from "./db.ts";
import { setStock, STOCK_LANGS } from "./stock.ts";
import { stamp } from "./util.ts";
import { need } from "./webApi.ts";

export const PRINT_CAT = "📚 طباعة الملازم";
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const langOf = (v: unknown) => { const l = String(v ?? ""); need((STOCK_LANGS as readonly string[]).includes(l), "اختار المنهج"); return l; };
const int = (v: unknown, what: string, min = 1) => {
  const n = Math.round(Number(String(v ?? "").replace(/[,\s]/g, "")));
  need(Number.isFinite(n) && n >= min && n <= 100_000_000, `${what}: اكتب رقم`);
  return n;
};
const liveProduct = async (pid: number) => { const p = await one("products", { id: pid, active: 1 }); need(p, "المنتج غير موجود"); return p!; };
const stockCount = async (pid: number, lang: string) => { const r = await one("product_stock", { product_id: pid, lang }); return r?.count === null || r?.count === undefined ? null : Number(r.count); };

// ---------- ١. دفعة من المطبعة
export async function receiveBatch(by: number, b: Row) {
  const pid = Number(b.id), lang = langOf(b.lang);
  const p = await liveProduct(pid);
  const qty = int(b.qty, "عدد النسخ");
  const cost = int(b.cost, "المبلغ", 0);
  const supplier = String(b.supplier ?? "").trim().slice(0, 80);
  const day = /^\d{4}-\d\d-\d\d$/.test(String(b.day ?? "")) ? String(b.day) : stamp().slice(0, 10);
  const cur = await stockCount(pid, lang);
  await setStock(pid, lang, { count: (cur ?? 0) + qty });
  let expense: number | null = null;
  if (cost > 0) {
    expense = Number(await insert("expenses", { amount: cost, cat: PRINT_CAT, note: `${p.name} (${lang}) ${qty} نسخة${supplier ? ` من ${supplier}` : ""}`, image: null, by_id: by, cash: 0, created: `${day} ${stamp().slice(11)}`, del: 0 })) || null;
  }
  await insert("stock_batches", { product_id: pid, lang, qty, cost, supplier: supplier || null, day, created: stamp(), by_id: by, expense_id: expense });
  return `📥 انضافت ${qty} نسخة لـ«${p.name}» (${lang})${cost ? `، و${fmt(cost)} راحت للمصروفات` : ""}`;
}

/** الدفعات وكلفة النسخة (من كل الدفعات اللي إلها مبلغ) */
async function batchesView(pid: number, lang: string) {
  const list = (await find("stock_batches", { product_id: pid, lang })).sort((a, b) => Number(b.id) - Number(a.id));
  const paid = list.filter((x) => Number(x.cost) > 0);
  const q = paid.reduce((t, x) => t + Number(x.qty), 0);
  return {
    unit: q ? Math.round(paid.reduce((t, x) => t + Number(x.cost), 0) / q) : null,
    list: list.slice(0, 10).map((x) => ({ qty: Number(x.qty), cost: Number(x.cost), supplier: String(x.supplier ?? ""), day: String(x.day ?? "") })),
  };
}

// ---------- ٢. اللي عند كل مكتبة لو مساعد
/** holder: «office:رقم» مكتبة، «staff:رقم» مساعد يبيع مباشر */
async function holders() {
  const offices = (await find("offices", { active: 1 })).map((o) => ({ key: `office:${o.id}`, name: `🏬 ${o.name}` }));
  const staff = (await find("staff")).filter((s) => String(s.perms ?? "").split(",").includes("sales")).map((s) => ({ key: `staff:${s.user_id}`, name: `💵 ${s.name}` }));
  return [...offices, ...staff];
}
const itemIs = (it: Row, p: Row) => (it.id ? Number(it.id) === Number(p.id) : String(it.name) === String(p.name));
/** كم باع من هالمنتج (هالمنهج) من بعد أول تسليم */
async function soldBy(holder: string, p: Row, lang: string, since: string) {
  const [kind, id] = holder.split(":");
  const rows = await find("orders", { printed: 3 }, { where: (o) => !o.ret && String(o.created) >= since && String(o.curr ?? "") === lang && (kind === "office" ? Number(o.office_id) === Number(id) : (o.office_id === null || o.office_id === undefined) && Number(o.seller) === Number(id)) });
  let n = 0;
  for (const o of rows) for (const it of JSON.parse(String(o.items || "[]")) as Row[]) if (itemIs(it, p)) n += Number(it.qty) || 1;
  return n;
}
export async function handOver(by: number, b: Row) {
  const pid = Number(b.id), lang = langOf(b.lang);
  const p = await liveProduct(pid);
  const holder = String(b.holder ?? "");
  const h = (await holders()).find((x) => x.key === holder);
  need(h, "اختار المكتبة لو المساعد");
  const qty = int(b.qty, "عدد النسخ");
  const back = b.back === true;
  if (back) {
    const v = (await heldView(pid, lang)).find((x) => x.key === holder);
    need(v && v.left >= qty, `عده ${v?.left ?? 0} بس`);
  }
  await insert("stock_held", { product_id: pid, lang, holder, qty: back ? -qty : qty, created: stamp(), by_id: by, note: String(b.note ?? "").slice(0, 120) || null });
  return back ? `↩️ رجّع ${h!.name} ${qty} نسخة من «${p.name}»` : `📦 سلّمت ${h!.name} ${qty} نسخة من «${p.name}» (${lang})`;
}
async function heldView(pid: number, lang: string) {
  const p = await one("products", { id: pid });
  const moves = await find("stock_held", { product_id: pid, lang });
  const out = [];
  for (const h of await holders()) {
    const mine = moves.filter((m) => m.holder === h.key);
    if (!mine.length) continue;
    const given = mine.filter((m) => Number(m.qty) > 0).reduce((t, m) => t + Number(m.qty), 0);
    const back = -mine.filter((m) => Number(m.qty) < 0).reduce((t, m) => t + Number(m.qty), 0);
    const since = mine.map((m) => String(m.created)).sort()[0];
    const sold = p ? await soldBy(h.key, p, lang, since) : 0;
    out.push({ key: h.key, name: h.name, given, back, sold, left: Math.max(0, given - back - sold) });
  }
  return out;
}

/** للمنتج بصفحة المنتجات: الدفعات واللي عند كل واحد، لكل منهج */
export async function inventoryOf(pid: number) {
  const out: Record<string, unknown> = {};
  for (const l of STOCK_LANGS) {
    const held = await heldView(pid, l);
    const count = await stockCount(pid, l);
    const away = held.reduce((t, h) => t + h.left, 0);
    out[l] = { batches: await batchesView(pid, l), held, home: count === null ? null : Math.max(0, count - away) };
  }
  return out;
}
export const holderList = holders;

// ---------- ٣. موزعين الجملة
export async function distAction(by: number, a: string, b: Row) {
  if (a === "distAdd") {
    const name = String(b.name ?? "").trim();
    need(name.length >= 2 && name.length <= 60, "اكتب اسم الموزع");
    await insert("distributors", { name, phone: String(b.phone ?? "").trim().slice(0, 30) || null, gov: String(b.gov ?? "").trim().slice(0, 30) || null, note: String(b.note ?? "").trim().slice(0, 200) || null, active: 1, created: stamp() });
    return `✅ انضاف الموزع ${name}`;
  }
  const d = await one("distributors", { id: Number(b.dist) });
  need(d && Number(d.active) === 1, "الموزع غير موجود");
  if (a === "distSale") {
    const pid = Number(b.id), lang = langOf(b.lang);
    const p = await liveProduct(pid);
    const qty = int(b.qty, "العدد"), price = int(b.price, "سعر النسخة", 0);
    const cur = await stockCount(pid, lang);
    if (cur !== null) { need(cur >= qty, `بالمخزن ${cur} بس`); await setStock(pid, lang, { count: cur - qty }); }
    await insert("dist_sales", { dist_id: d!.id, product_id: pid, lang, qty, price, total: qty * price, created: stamp(), by_id: by, del: 0 });
    return `🚚 ${d!.name} أخذ ${qty} نسخة من «${p.name}» × ${fmt(price)} = ${fmt(qty * price)}`;
  }
  if (a === "distPay") {
    const amount = int(b.amount, "المبلغ");
    await insert("dist_pays", { dist_id: d!.id, amount, created: stamp(), by_id: by });
    return `💵 استلمت من ${d!.name} ${fmt(amount)}`;
  }
  if (a === "distSaleDel") {
    const s = await one("dist_sales", { id: Number(b.sale) });
    need(s && Number(s.dist_id) === Number(d!.id) && !Number(s.del), "البيعة غير موجودة");
    const cur = await stockCount(Number(s!.product_id), String(s!.lang));
    if (cur !== null) await setStock(Number(s!.product_id), String(s!.lang), { count: cur + Number(s!.qty) });
    await update("dist_sales", { id: s!.id }, { del: 1 });
    return "🗑 انمسحت البيعة ورجع عددها للمخزن";
  }
  if (a === "distOff") { await update("distributors", { id: d!.id }, { active: 0 }); return "🗑 انشال الموزع"; }
  need(false, "أمر غير معروف");
  return "";
}
export async function distributorsView() {
  const products = new Map((await find("products")).map((p) => [Number(p.id), String(p.name)]));
  const sales = (await find("dist_sales")).filter((s) => !Number(s.del));
  const pays = await find("dist_pays");
  return (await find("distributors", { active: 1 }, { order: ["name"] })).map((d) => {
    const mine = sales.filter((s) => Number(s.dist_id) === Number(d.id)).sort((a, b) => Number(b.id) - Number(a.id));
    const paid = pays.filter((p) => Number(p.dist_id) === Number(d.id));
    const total = mine.reduce((t, s) => t + Number(s.total), 0), got = paid.reduce((t, p) => t + Number(p.amount), 0);
    return {
      id: Number(d.id), name: String(d.name), phone: String(d.phone ?? ""), gov: String(d.gov ?? ""), note: String(d.note ?? ""),
      total, paid: got, owes: total - got,
      sales: mine.slice(0, 30).map((s) => ({ id: Number(s.id), product: products.get(Number(s.product_id)) ?? "", lang: String(s.lang), qty: Number(s.qty), price: Number(s.price), total: Number(s.total), at: String(s.created) })),
      pays: paid.sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 20).map((p) => ({ amount: Number(p.amount), at: String(p.created) })),
    };
  });
}
/** للتقرير المالي: اللي استلمته من الموزعين بالشهر */
export async function distIncome(month: string, floor = "") {
  return (await find("dist_pays")).filter((p) => (!month || String(p.created).startsWith(month)) && (!floor || String(p.created) >= floor)).reduce((t, p) => t + Number(p.amount ?? 0), 0);
}
