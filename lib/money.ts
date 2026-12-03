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
const PRINT_CAT = "📚 طباعة الملازم";   // نفس نوع دفعات المطبعة (inventory.ts)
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
// 🚀 بداية الحساب (طلبه 2026-12-04: «من أول ما نبدي باللوحة هاي، الفات ما لنا علاقة بيه»): أي شي قبلها ما ينحسب
const START_KEY = "money_start";
// طلبه 2026-12-04: «من هسه يبدي يحسب». إذا ما محدد غيرها، يبدي من هاليوم. فارغ (محفوظ) = من أول شي
const DEFAULT_START = "2026-12-04";
export const moneyStart = async () => { const v = await kvGet(START_KEY); if (v === null || v === undefined) return DEFAULT_START; return /^\d{4}-\d\d-\d\d$/.test(v) ? v : ""; };
let floor = "";
const inMonth = (at: unknown, month: string) => (!month || String(at ?? "").startsWith(month)) && (!floor || String(at ?? "") >= floor);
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

/** 🤖 صرفية الذكاء لشهر بالدينار (من البداية: كل شهر من شهر بداية الحساب) */
async function aiIqd(month: string) {
  const { spendReport } = await import("./aiSpendApi.ts");
  if (month) return floor && `${month}-31` < floor ? 0 : Math.round((await spendReport(`${month}-01`)).total.month * IQD_PER_USD);
  if (!floor) return Math.round((await spendReport()).total.all * IQD_PER_USD);
  let t = 0;
  for (let m = floor.slice(0, 7); m <= stamp().slice(0, 7); m = nextMonth(m)) t += (await spendReport(`${m}-01`)).total.month;
  return Math.round(t * IQD_PER_USD);
}
const nextMonth = (m: string) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };

const KINDS = [["lectures", "🎬 المحاضرات"], ["exams", "📝 الامتحانات"], ["both", "🎓 محاضرات وامتحانات سوية"], ["booklets", "📚 الملازم"], ["other", "📦 غيرها"]] as const;
type Kind = (typeof KINDS)[number][0];
type Parts = Record<Kind, number>;
const zero = (): Parts => ({ lectures: 0, exams: 0, both: 0, booklets: 0, other: 0 });
const add = (a: Parts, b: Partial<Parts>) => { for (const k of Object.keys(a) as Kind[]) a[k] += Number(b[k] ?? 0); return a; };
const sumP = (p: Parts) => Object.values(p).reduce((t, x) => t + x, 0);

/** 📊 التقرير (طلبه 2026-12-04: «شكد دخل لي، شكد طلع، شكد بقى»):
 *  الداخل من كل باب (التوصيل، المكتبات، البيع المباشر، الموزعين) ومن كل نوع (محاضرات، امتحانات، ملازم)،
 *  بس من لوحتنا ومن بداية الحساب: ما ناخذ شي من نظام صديقه (طلبه 2026-12-04)،
 *  وربح الملازم (اللي دخل منها ناقص المطبعة)، والطالع كله، والصافي. month فارغ = من البداية */
export async function moneyReport(month: string) {
  const { partsOf, savedParts } = await import("./data.ts");
  const orders = await find("orders");
  const mine = (f: (o: Row) => boolean) => orders.filter((o) => !o.ret && inMonth(o.created, month) && f(o));
  const channels: { key: string; label: string; parts: Parts; note?: string }[] = [];
  // 🚚 التوصيل: اللي تحاسبنا عليه ويا الشركة (أجزاؤه محفوظة بالتسوية)
  const del = zero();
  for (const c of (await find("company_settlements")).filter((c) => inMonth(c.created, month))) {
    const sp = savedParts(c) as Partial<Parts> | null;
    add(del, sp ?? { other: Number(c.gross ?? 0) });
    const rest = Number(c.gross ?? 0) - (sp ? sumP(add(zero(), sp)) : Number(c.gross ?? 0));
    if (rest > 0) del.other += rest;
  }
  channels.push({ key: "delivery", label: "🚚 شركة التوصيل", parts: del });
  // 🏬 المكتبات: اللي تسلّمه (سعر الجملة للملازم)
  channels.push({ key: "libs", label: "🏬 المكتبات", parts: add(zero(), await partsOf(mine((o) => Number(o.printed) === 3 && o.office_id !== null && o.office_id !== undefined)) as Partial<Parts>) });
  // 💵 البيع المباشر بالمعهد
  channels.push({ key: "direct", label: "💵 البيع المباشر", parts: add(zero(), await partsOf(mine((o) => Number(o.printed) === 3 && (o.office_id === null || o.office_id === undefined))) as Partial<Parts>) });
  // 🚚 موزعين الجملة: ملازم، اللي استلمته
  const dist = zero(); dist.booklets = await (await import("./inventory.ts")).distIncome(month, floor);
  channels.push({ key: "dist", label: "🚚 موزعين الجملة", parts: dist });

  const byKind = zero();
  for (const c of channels) add(byKind, c.parts);
  const totalIn = sumP(byKind);
  const pays = await allPayments(month);
  const sum = (f: (p: Out) => boolean) => pays.filter(f).reduce((t, p) => t + p.amount, 0);
  const printing = sum((p) => p.kind === "expense" && p.what.startsWith(PRINT_CAT));
  const ai = await aiIqd(month);
  const outgo = [
    { key: "printing", label: "📚 المطبعة (طباعة الملازم)", amount: printing },
    { key: "expense", label: "🧾 باقي المصاريف", amount: sum((p) => p.kind === "expense") - printing },
    { key: "wage", label: "👥 رواتب المدراء والمساعدين وأجورهم", amount: sum((p) => p.kind === "wage") },
    { key: "grade", label: "✍️ أجور المصححين", amount: sum((p) => p.kind === "grade") },
    { key: "ai", label: "🤖 الذكاء الاصطناعي (تقريبي)", amount: ai },
    { key: "rent", label: "🏢 إيجار المعاهد", amount: sum((p) => p.kind === "rent") },
    { key: "courier", label: "🚚 عمولة شركة التوصيل", amount: sum((p) => p.kind === "courier") },
  ];
  const totalOut = outgo.reduce((t, x) => t + x.amount, 0);
  // طلبات التوصيل اللي بعدها ما تحاسبت ويا الشركة (للعلم، ما تنحسب بالداخل)
  const open = orders.filter((o) => Number(o.printed) === 1 && !o.settle_id && !o.ret && (!floor || String(o.created) >= floor));
  return {
    channels: channels.map((c) => ({ key: c.key, label: c.label, amount: sumP(c.parts), note: c.note ?? "" })),
    kinds: KINDS.map(([k, label]) => ({ key: k, label, amount: byKind[k] })).filter((x) => x.amount || x.key !== "other"),
    booklets: { income: byKind.booklets, printing, profit: byKind.booklets - printing },
    // التوافق ويا الصفحة القديمة
    income: channels.map((c) => ({ key: c.key, label: c.label, amount: sumP(c.parts) })),
    outgo, totalIn, totalOut, net: totalIn - totalOut, start: floor,
    waiting: { n: open.length, amount: open.reduce((t, o) => t + Number(o.total ?? 0), 0) },
  };
}

/** الأشهر اللي بيها حركة (الأحدث أول) */
async function months() {
  const set = new Set<string>([stamp().slice(0, 7)]);
  for (const t of ["expenses", "wage_settlements", "grader_settlements", "center_rent", "company_settlements"]) for (const r of await find(t)) if (r.created && (!floor || String(r.created) >= floor)) set.add(String(r.created).slice(0, 7));
  return ["all", ...[...set].sort().reverse()];
}

export async function moneyAction(input: Row | FormData) {
  const get = (k: string) => (input instanceof FormData ? input.get(k) : (input as Row)[k]);
  const uid = await authed(get("initData"), EXPENSE_PERM);
  const full = await isAdmin(uid) || await can(uid, MONEY_PERM);
  const owner = await isAdmin(uid);
  const a = String(get("action") ?? "list");
  // month: شهر، لو «all» من البداية (فارغ)
  const month = get("month") === "all" ? "" : /^\d{4}-\d\d$/.test(String(get("month") ?? "")) ? String(get("month")) : stamp().slice(0, 7);
  let notice = "";
  if (a === "start") {
    // 🚀 بداية الحساب: صاحب البوت يحددها (فارغ = كلشي)
    need(owner, "بداية الحساب لصاحب البوت بس", 403);
    const v = String(get("start") ?? "").trim();
    need(!v || /^\d{4}-\d\d-\d\d$/.test(v), "اختار التاريخ");
    await kvSet(START_KEY, v);
    notice = v ? `🚀 الحساب يبدي من ${v}، وكل شي قبله ما ينحسب` : "الحساب صار من أول شي";
  }
  floor = await moneyStart();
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
  } else need(a === "list" || a === "report" || a === "start", "أمر غير معروف");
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

/** 📊 تقرير الشهر يوصل لصاحب البوت وحده (طلبه 2026-12-04: «إي يوصلني»): يوم 1 بالشهر الساعة 9 الصبح، عن الشهر اللي فات.
 *  شكد دخل (من كل باب ومن كل نوع)، وربح الملازم، وشكد طلع، وشكد بقى. مرة وحدة لكل شهر */
export async function monthlyMoneyTick(now = stamp()) {
  if (now.slice(8, 10) !== "01" || now.slice(11, 16) < "09:00") return 0;
  const y = Number(now.slice(0, 4)), m = Number(now.slice(5, 7));
  const month = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const key = `money_report_sent_${month}`;
  if (await kvGet(key)) return 0;
  await kvSet(key, now);
  floor = await moneyStart();
  if (floor && `${month}-31` < floor) return 0;   // الشهر كله قبل بداية الحساب
  const text = await monthlyText(month);
  const { ADMIN_IDS } = await import("./config.ts");
  const { send } = await import("./telegram.ts");
  for (const a of ADMIN_IDS) { try { await send(a, text); } catch (e) { console.error("money report", e); } }
  return 1;
}
export async function monthlyText(month: string) {
  const r = await moneyReport(month);
  const lines = (l: { label: string; amount: number }[]) => l.filter((x) => x.amount).map((x) => `• ${x.label}: ${fmt(x.amount)}`);
  return [
    `📊 <b>تقرير شهر ${month}</b>`,
    "",
    `⬇️ <b>دخل: ${fmt(r.totalIn)}</b>`,
    ...lines(r.channels),
    ...(r.kinds.some((x) => x.amount) ? ["", "من كل نوع:", ...lines(r.kinds)] : []),
    "",
    `📚 <b>الملازم:</b> دخل ${fmt(r.booklets.income)}، المطبعة ${fmt(r.booklets.printing)}، ${r.booklets.profit >= 0 ? "الربح" : "الخسارة"} ${fmt(Math.abs(r.booklets.profit))}`,
    "",
    `⬆️ <b>طلع: ${fmt(r.totalOut)}</b>`,
    ...lines(r.outgo),
    "",
    r.net >= 0 ? `✅ <b>بقالك: ${fmt(r.net)}</b>` : `⚠️ <b>خسارة: ${fmt(-r.net)}</b>`,
    ...(r.waiting.n ? ["", `🚚 بعد ${r.waiting.n} طلب توصيل (${fmt(r.waiting.amount)}) ما تحاسبنا عليهم ويا الشركة.`] : []),
    "",
    "التفاصيل: ⚙️ لوحة التحكم ← 💸 المصروفات ← 📊 التقرير",
  ].join("\n");
}
