// 💸 المصروفات (طلبه 2026-12-03، بدل «المالية» بلوحة صديقه، وكل الفلوس بمكان واحد):
// 🧾 تسجيل مصروف بنوعه (وصورة الوصل). المساعد اللي صرف من فلوس البيع اللي بيده: ينقص من اللي بذمته.
// 👥 أجور المساعدين (wages.ts)، ✍️ أجور التصحيح، 🤖 الذكاء، 🏢 إيجار المعاهد: كلها هنا.
// 📋 كل الدفع بقائمة وحدة، و📊 التقرير: الداخل ناقص الطالع لكل شهر
import { randomUUID } from "node:crypto";
import { find, insert, kvGet, kvSet, one, update, type Row } from "./db.ts";
import { can, isAdmin } from "./data.ts";
import { files } from "./files.ts";
import { stamp } from "./util.ts";
import { authed, need } from "./webApi.ts";

export const MONEY_PERM = "money";      // يشوف المصروفات كلها (مثل المدير)
export const EXPENSE_PERM = "expense";  // يسجل مصروف بس
const CATS_KEY = "expense_cats";
const DEFAULT_CATS = ["📚 طباعة الملازم", "📄 ورق وطباعة", "🖨 حبر", "🚗 نقل", "☕ ضيافة", "🛠 صيانة", "📦 أخرى"];
const IQD_PER_USD = 1600;
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

export async function expenseCats(): Promise<string[]> {
  try { const j = JSON.parse(await kvGet(CATS_KEY) ?? "null"); if (Array.isArray(j) && j.length) return j.map(String); } catch { /* */ }
  return DEFAULT_CATS;
}

/** اللي صرفه المساعد من فلوس البيع اللي بيده (ينقص من اللي بذمته) */
export async function cashSpent(uid: number, since = "") {
  return (await find("expenses", { by_id: uid })).filter((e) => !Number(e.del) && Number(e.cash) === 1 && String(e.created) >= since).reduce((t, e) => t + Number(e.amount ?? 0), 0);
}

type Out = { at: string; kind: string; icon: string; what: string; amount: number; by?: string };
const inMonth = (at: unknown, month: string) => !month || String(at ?? "").startsWith(month);
const staffNames = async () => new Map((await find("staff")).map((s) => [Number(s.user_id), String(s.name ?? "")]));

/** 📋 كل فلس طلع (لشهر، لو الكل) */
export async function allPayments(month: string): Promise<Out[]> {
  const names = await staffNames();
  const who = (id: unknown) => names.get(Number(id)) || (Number(id) ? "قصي العميري" : "");
  const out: Out[] = [];
  for (const e of await find("expenses")) if (!Number(e.del) && inMonth(e.created, month)) out.push({ at: String(e.created), kind: "expense", icon: "🧾", what: `${e.cat ?? "مصروف"}${e.note ? `: ${e.note}` : ""}${Number(e.cash) ? " (من فلوس البيع)" : ""}`, amount: Number(e.amount), by: who(e.by_id) });
  for (const w of await find("wage_settlements")) if (inMonth(w.created, month)) out.push({ at: String(w.created), kind: "wage", icon: "👥", what: `أجور ${names.get(Number(w.user_id)) ?? "مساعد"}`, amount: Number(w.amount) });
  for (const g of await find("grader_settlements")) if (inMonth(g.created, month)) out.push({ at: String(g.created), kind: "grade", icon: "✍️", what: `أجور تصحيح ${names.get(Number(g.user_id)) ?? "مصحح"}`, amount: Number(g.amount ?? 0) });
  const centers = new Map((await find("centers")).map((c) => [Number(c.id), String(c.name)]));
  for (const r of await find("center_rent")) if (inMonth(r.created, month)) out.push({ at: String(r.created), kind: "rent", icon: "🏢", what: `إيجار ${centers.get(Number(r.center_id)) ?? "معهد"} (${r.month}، ${r.students} طالب)`, amount: Number(r.amount ?? 0) });
  for (const c of await find("company_settlements")) if (inMonth(c.created, month) && Number(c.fees)) out.push({ at: String(c.created), kind: "courier", icon: "🚚", what: `عمولة شركة التوصيل (${c.n} طلب)`, amount: Number(c.fees) });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** 🤖 صرفية الذكاء لشهر بالدينار */
async function aiIqd(month: string) {
  const { spendReport } = await import("./aiSpendApi.ts");
  const r = await spendReport(month ? `${month}-01` : undefined);
  return Math.round((month ? r.total.month : r.total.all) * IQD_PER_USD);
}

/** 📊 التقرير: الداخل من كل باب ناقص الطالع */
export async function moneyReport(month: string) {
  const orders = await find("orders");
  const sold = (f: (o: Row) => boolean) => orders.filter((o) => !o.ret && inMonth(o.created, month) && f(o)).reduce((t, o) => t + Number(o.total ?? 0), 0);
  const delivery = (await find("company_settlements")).filter((c) => inMonth(c.created, month)).reduce((t, c) => t + Number(c.gross ?? 0), 0);
  const income = [
    { key: "delivery", label: "🚚 التوصيل (اللي تحاسبنا عليه ويا الشركة)", amount: delivery },
    { key: "libs", label: "🏬 المكتبات (اللي تسلّمه بسعر الجملة)", amount: orders.filter((o) => !o.ret && inMonth(o.created, month) && Number(o.printed) === 3 && o.office_id !== null && o.office_id !== undefined).reduce((t, o) => t + (o.due !== null && o.due !== undefined ? Number(o.due) : Number(o.total ?? 0)), 0) },
    { key: "direct", label: "💵 البيع المباشر", amount: sold((o) => Number(o.printed) === 3 && (o.office_id === null || o.office_id === undefined)) },
    // 🚚 اللي استلمته من موزعين الجملة بالشهر
    { key: "dist", label: "🚚 موزعين الجملة (اللي استلمته)", amount: await (await import("./inventory.ts")).distIncome(month) },
  ];
  const pays = await allPayments(month);
  const sum = (k: string) => pays.filter((p) => p.kind === k).reduce((t, p) => t + p.amount, 0);
  const ai = await aiIqd(month);
  const outgo = [
    { key: "expense", label: "🧾 المصروفات", amount: sum("expense") },
    { key: "wage", label: "👥 أجور المساعدين", amount: sum("wage") },
    { key: "grade", label: "✍️ أجور التصحيح", amount: sum("grade") },
    { key: "ai", label: "🤖 الذكاء (تقريبي بالدينار)", amount: ai },
    { key: "rent", label: "🏢 إيجار المعاهد", amount: sum("rent") },
    { key: "courier", label: "🚚 عمولة شركة التوصيل", amount: sum("courier") },
  ];
  const tin = income.reduce((t, x) => t + x.amount, 0), tout = outgo.reduce((t, x) => t + x.amount, 0);
  // طلبات التوصيل اللي بعدها ما تحاسبت ويا الشركة (للعلم، ما تنحسب بالداخل)
  const open = orders.filter((o) => Number(o.printed) === 1 && !o.settle_id && !o.ret);
  return { income, outgo, totalIn: tin, totalOut: tout, net: tin - tout, waiting: { n: open.length, amount: open.reduce((t, o) => t + Number(o.total ?? 0), 0) } };
}

/** الأشهر اللي بيها حركة (الأحدث أول) */
async function months() {
  const set = new Set<string>([stamp().slice(0, 7)]);
  for (const t of ["expenses", "wage_settlements", "grader_settlements", "center_rent", "company_settlements"]) for (const r of await find(t)) if (r.created) set.add(String(r.created).slice(0, 7));
  return [...set].sort().reverse();
}

export async function moneyAction(input: Row | FormData) {
  const get = (k: string) => (input instanceof FormData ? input.get(k) : (input as Row)[k]);
  const uid = await authed(get("initData"), EXPENSE_PERM);
  const full = await isAdmin(uid) || await can(uid, MONEY_PERM);
  const owner = await isAdmin(uid);
  const a = String(get("action") ?? "list");
  const month = /^\d{4}-\d\d$/.test(String(get("month") ?? "")) ? String(get("month")) : stamp().slice(0, 7);
  let notice = "";
  if (a === "addExpense") {
    const amount = Math.round(Number(String(get("amount") ?? "").replace(/[,\s]/g, "")));
    need(Number.isFinite(amount) && amount > 0 && amount <= 100_000_000, "اكتب المبلغ");
    const cat = String(get("cat") ?? "");
    need((await expenseCats()).includes(cat), "اختار نوع المصروف");
    const note = String(get("note") ?? "").trim().slice(0, 300);
    let image: string | null = null;
    const f = get("image");
    if (f instanceof Blob && f.size) {
      need(f.size <= 8_000_000, "الصورة كبيرة");
      image = `expenses/${randomUUID()}.jpg`;
      await files().write(image, Buffer.from(await f.arrayBuffer()), "image/jpeg");
    }
    const cash = !owner && (get("cash") === "1" || get("cash") === true) ? 1 : 0;
    await insert("expenses", { amount, cat, note: note || null, image, by_id: uid, cash, created: stamp(), del: 0 });
    notice = `✅ انسجل مصروف ${fmt(amount)}${cash ? "، ونقص من اللي بذمتك" : ""}`;
  } else if (a === "delExpense") {
    const e = await one("expenses", { id: Number(get("id")) });
    need(e && !Number(e.del), "المصروف غير موجود");
    need(owner || Number(e!.by_id) === uid, "تمسح بس اللي سجلته إنت", 403);
    await update("expenses", { id: e!.id }, { del: 1 });
    notice = "🗑 انمسح المصروف";
  } else if (a === "cats") {
    need(owner, "الأنواع لصاحب البوت بس", 403);
    const list = (Array.isArray(get("cats")) ? get("cats") as unknown[] : []).map((x) => String(x).trim()).filter(Boolean).slice(0, 40);
    need(list.length, "خلي نوع واحد على الأقل");
    await kvSet(CATS_KEY, JSON.stringify([...new Set(list)]));
    notice = "✅ انحفظت الأنواع";
  } else if (a === "wageCfg" || a === "settleWage") {
    need(owner, "أجور المساعدين لصاحب البوت بس", 403);
    const W = await import("./wages.ts");
    const id = Number(get("id"));
    need(await one("staff", { user_id: id }), "المساعد غير موجود");
    notice = a === "wageCfg" ? await W.setWageCfg(id, input instanceof FormData ? Object.fromEntries(input.entries()) : input as Row) : await W.settleWage(uid, id, get("amount"));
  } else need(a === "list" || a === "report", "أمر غير معروف");
  // اللي عنده «يسجل مصروف» بس: يشوف مصاريفه هو
  const mine = (await find("expenses", { by_id: uid }, { order: ["-id"], limit: 30 })).filter((e) => !Number(e.del));
  const base = { notice, owner, full, cats: await expenseCats(), month, mine: mine.map(expView) };
  if (!full) return base;
  const names = await staffNames();
  return {
    ...base, months: await months(),
    expenses: (await find("expenses", {}, { order: ["-id"] })).filter((e) => !Number(e.del) && inMonth(e.created, month)).map((e) => ({ ...expView(e), by: names.get(Number(e.by_id)) || "قصي العميري" })),
    payments: await allPayments(month),
    report: await moneyReport(month),
    wages: owner ? await (await import("./wages.ts")).wagesData() : [],
  };
}
const expView = (e: Row) => ({ id: Number(e.id), amount: Number(e.amount), cat: String(e.cat ?? ""), note: String(e.note ?? ""), img: !!e.image, cash: !!Number(e.cash), created: String(e.created ?? "") });

/** صورة وصل المصروف */
export async function expenseImage(url: URL): Promise<Response> {
  const t = url.searchParams.get("t") ?? "";
  let uid: number;
  try { uid = await authed(t, EXPENSE_PERM); } catch { return new Response("no", { status: 403 }); }
  const e = await one("expenses", { id: Number(url.searchParams.get("id")) });
  if (!e?.image || Number(e.del)) return new Response("gone", { status: 404 });
  if (!(await isAdmin(uid) || await can(uid, MONEY_PERM) || Number(e.by_id) === uid)) return new Response("no", { status: 403 });
  const b = await files().read(String(e.image));
  return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } }) : new Response("gone", { status: 404 });
}
