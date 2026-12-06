// صفحتا الطلبات ومبيعات المكتب والمكتبات
import { find, insert, one, tx, update, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { markPrinted } from "./admin.ts";
import { can, cats, isAdmin, myOffice, officeUnsettled, lecturePrices, orderItems, orderParts, partsOf, placeOf, products, savedParts, searchStudents, staffName } from "./data.ts";
import { listPdf, sendColorReceipt, sendOrdersPdf, sendPaperReceipt } from "./documents.ts";
import { posSale, settleDetail } from "./office.ts";
import { itemLabel, priceReport, type PriceLine } from "./orderRules.ts";
import { num, shiftDay, stamp, todayStr } from "./util.ts";
import { ensure, need } from "./webApi.ts";
import { verifyInitData } from "./webAuth.ts";

type PriceItems = Parameters<typeof priceReport>[0][number];
const NEW_LIMIT = 60, PRINTED_LIMIT = 100;
const orderView = async (o: Row) => ({
  id: o.id, created: o.created, name: o.name, curr: o.curr ?? "", place: placeOf(o), area: o.area, phone1: o.phone1, phone2: o.phone2, username: o.username ?? "", userId: o.user_id,
  items: orderItems(o).map((i) => ({ name: itemLabel(i), qty: i.qty, price: i.price })), subtotal: o.subtotal, fee: o.fee, total: o.total,
  printedBy: o.printed_by ? await staffName(o.printed_by) : "", settled: !!o.settle_id, printed: o.printed ?? 0,
  coNo: o.co_no ?? "", ret: !!o.ret, retAt: o.ret_at ?? "", retGot: !!o.ret_got, retGotAt: o.ret_got_at ?? "",
  // 🚚 انرسل للشركة، لو ✅ استلمه الطالب (قرا الكيو آر)
  state: await (async () => { const d = await (await import("./orderStatus.ts")).deliveryState(o); return d.text && !o.ret ? `${d.text}${d.at ? ` ${String(d.at).slice(5, 16)}` : ""}` : ""; })(),
});
const list = async (rows: Row[]) => await Promise.all(rows.map(orderView));

/** حساب شركة التوصيل: كل الطلبات اللي انسلمت للشركة ولسه ما تحاسبنا عليها. الراجع ❌ ما ينحسب */
const RET_GOT_LIMIT = 30;
/** رقم وصل الشركة كعدد، حتى ينحسب «من وصل إلى وصل» بأرقامهم. اللي بيه حروف ما يدخل بالمدى */
export const coNum = (co: unknown) => /^\d{1,15}$/.test(String(co ?? "")) ? Number(co) : NaN;
const retLite = (o: Row) => ({ id: o.id, coNo: o.co_no ?? "", name: o.name, retAt: o.ret_at ?? "", retGot: !!o.ret_got, retGotAt: o.ret_got_at ?? "", items: orderItems(o).map((i) => `${i.name} ×${i.qty}`).join("، ") });
async function companyData() {
  const open = await find("orders", { printed: 1, settle_id: null }, { where: (o) => !o.ret, order: ["id"] });
  const lectures = await lecturePrices();
  const rets = await find("orders", { printed: 1, ret: 1 }, { order: ["-id"] });
  // وين وصلت بالحساب: آخر وصل محاسب برقمنا، وأكبر رقم شركة محاسب
  const done = await find("orders", { printed: 1 }, { where: (o) => !!o.settle_id, order: ["-id"] });
  const coDone = done.map((o) => coNum(o.co_no)).filter((n) => !Number.isNaN(n));
  return {
    last: done[0] ? { id: done[0].id, coNo: done[0].co_no ?? "", co: coDone.length ? Math.max(...coDone) : null } : null,
    // كل الراجع بشكل خفيف، حتى يطلع «الراجع بهذا المدى» لأي مدى تختاره
    retAll: rets.map(retLite),
    open: open.map((o) => ({ id: o.id, coNo: o.co_no ?? "", name: o.name, total: o.total, fee: o.fee, parts: orderParts(o, lectures), items: orderItems(o).map((i) => ({ name: i.name, qty: i.qty, price: i.price })) })),
    // الراجع اللي بعده عند الشركة كله، واللي استلمته آخر 30
    returns: await list([...rets.filter((o) => !o.ret_got), ...rets.filter((o) => o.ret_got).slice(0, RET_GOT_LIMIT)]),
    retWaiting: rets.filter((o) => !o.ret_got).length,
    archive: (await find("company_settlements", {}, { order: ["-id"], limit: 20 })).map((s) => ({ id: s.id, from: s.from_id, to: s.to_id, by: s.basis ?? "", rets: s.rets ?? null, n: s.n, gross: s.gross, fees: s.fees, net: s.net, created: s.created, parts: savedParts(s) })),
  };
}
/** الطلب داخل المدى؟ حسب وصلنا، أو حسب وصل الشركة */
export const inRange = (o: Row, by: string, from: number, to: number) => {
  const n = by === "co" ? coNum(o.co_no) : Number(o.id);
  return n >= from && n <= to;
};
async function settleCompany(fromRaw: unknown, toRaw: unknown, expect: unknown, skipRaw: unknown, byRaw: unknown) {
  const from = Number(fromRaw), to = Number(toRaw), by = byRaw === "co" ? "co" : "";
  need(Number.isSafeInteger(from) && Number.isSafeInteger(to) && from <= to, "اكتب رقم أول وصل وآخر وصل صح");
  // اللي شلت عنه الصح (بعده ما واصل) يبقى للحساب الجاي
  const skip = new Set(Array.isArray(skipRaw) ? (skipRaw as unknown[]).map(Number) : []);
  const rows = await find("orders", { printed: 1, settle_id: null }, { where: (o) => inRange(o, by, from, to) && !o.ret && !skip.has(o.id), order: ["id"] });
  const rets = (await find("orders", { printed: 1, ret: 1 }, { where: (o) => inRange(o, by, from, to) })).length;
  need(rows.length, "ماكو طلبات غير محاسب عليها بهذا المدى");
  const gross = rows.reduce((s, o) => s + o.total, 0), fees = rows.reduce((s, o) => s + o.fee, 0), net = gross - fees;
  need(net === Number(expect), "الأرقام تغيرت. راجع المبلغ واضغط مرة ثانية");
  const parts = JSON.stringify(await partsOf(rows));
  await tx(async () => {
    const id = await insert("company_settlements", { from_id: from, to_id: to, basis: by || null, rets, n: rows.length, gross, fees, net, created: stamp(), parts });
    for (const o of rows) await update("orders", { id: o.id }, { settle_id: id });
  });
  return `✅ انسجل الحساب: ${rows.length} طلب، استلمت ${num(net)}`;
}

// ---------- رقم وصل الشركة، البحث، والراجع
const COMPANY_ONLY = new Set(["settle", "allPrices", "ret", "retGot"]);
const SHARED = new Set(["list", "search", "coNo"]);
const SEARCH_LIMIT = 30;
const AR = "٠١٢٣٤٥٦٧٨٩", FA = "۰۱۲۳۴۵۶۷۸۹";
/** رقم الوصل: أرقام وحروف بس، بلا مسافات، والأرقام العربية تصير إنجليزية */
export const cleanCoNo = (raw: unknown) => String(raw ?? "")
  .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d))).replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
  .replace(/[\s#\-–]/g, "").slice(0, 30);
const digits = (s: string) => s.replace(/\D/g, "");

/** يدور برقم وصل الشركة، أو رقم وصلنا، أو الاسم، أو الهاتف. طلبات التوصيل بس، مو بيع المكتبات */
export async function searchOrders(raw: unknown) {
  const q = String(raw ?? "").trim();
  need(q, "اكتب رقم الوصل أو الاسم أو الهاتف");
  const co = cleanCoNo(q), d = digits(co), low = q.toLowerCase();
  const all = await find("orders", {}, { where: (o) => o.printed !== 3, order: ["-id"] });
  const score = (o: Row) => {
    const c = String(o.co_no ?? "");
    if (co && c === co) return 0;                                  // رقم الشركة بالضبط أول شي
    if (d && String(o.id) === d) return 1;                          // رقم وصلنا
    if (co && c && c.includes(co)) return 2;
    if (d.length >= 4 && [o.phone1, o.phone2].some((p) => digits(String(p ?? "")).includes(d))) return 3;
    if (!d && String(o.name ?? "").toLowerCase().includes(low)) return 4;
    return -1;
  };
  const hits = all.map((o) => [score(o), o] as const).filter(([s]) => s >= 0).sort((x, y) => x[0] - y[0]).slice(0, SEARCH_LIMIT).map(([, o]) => o);
  return await list(hits);
}
/** طلب انسلم للشركة: مطبوع، مو ملغي ولا بيعة مكتبة */
async function companyOrder(id: number) {
  const o = await one("orders", { id });
  need(o && o.printed !== 3, "الطلب غير موجود");
  need(o!.printed === 1, o!.printed === 2 ? "هذا الطلب ملغي" : "هذا الطلب بعده ما انطبع، يعني ما انسلم للشركة");
  return o!;
}
async function setCoNo(uid: number, id: number, raw: unknown) {
  await companyOrder(id);
  const no = cleanCoNo(raw);
  if (no) {
    const other = await one("orders", { co_no: no }, { where: (o) => o.id !== id });
    need(!other, `هذا الرقم مسجل على وصلنا #${other?.id}. صلح ذاك أول`);
  }
  await update("orders", { id }, { co_no: no || null });
  await logActivity(uid, `🚚 وصل الشركة للطلب #${id}: ${no || "انشال"}`);
  return no ? `✅ انحفظ: وصلنا #${id} = وصل الشركة ${no}` : `✅ انشال رقم الشركة من وصلنا #${id}`;
}
/** ❌ راجع: يطلع من الحساب ويا الشركة، والطلب يبقى محفوظ */
async function setReturned(uid: number, id: number, on: boolean) {
  const o = await companyOrder(id);
  if (on) {
    need(!o.settle_id, "هذا الوصل انحسب ويا الشركة قبل، ما يصير راجع");
    if (!o.ret) await update("orders", { id }, { ret: 1, ret_at: stamp() });
  } else {
    need(!o.ret_got, "أشرت ✅ إنك استلمت البضاعة. شيل ✅ أول");
    await update("orders", { id }, { ret: 0, ret_at: null });
  }
  await logActivity(uid, `🚚 الطلب #${id}${o.co_no ? ` (الشركة ${o.co_no})` : ""}: ${on ? "❌ راجع" : "شال الراجع"}`);
  return on ? `❌ وصلنا #${id} صار راجع، وطلع من حساب الشركة` : `↩️ وصلنا #${id} رجع للحساب ويا الشركة`;
}
/** ✅ استلمت البضاعة الراجعة من الشركة */
async function setRetGot(uid: number, id: number, on: boolean) {
  const o = await companyOrder(id);
  need(o.ret, "أشر ❌ راجع أول");
  await update("orders", { id }, on ? { ret_got: 1, ret_got_at: stamp() } : { ret_got: 0, ret_got_at: null });
  await logActivity(uid, `🚚 الطلب #${id}: ${on ? "✅ استلم البضاعة الراجعة" : "شال ✅ الاستلام"}`);
  return on ? `✅ وصلنا #${id}: استلمت البضاعة الراجعة` : `↩️ وصلنا #${id}: البضاعة بعدها عند الشركة`;
}

async function ordersData(uid: number) {
  const owner = await isAdmin(uid), orders = await can(uid, "orders");
  // الجديدة مشتركة حتى يطبعها أي واحد. المطبوعة: كل واحد يشوف اللي طبعه، والمدير يشوف الكل
  const printed = orders ? await find("orders", owner ? { printed: 1 } : { printed: 1, printed_by: uid }, { order: ["-id"], limit: PRINTED_LIMIT }) : [];
  return {
    fresh: orders ? await list(await find("orders", {}, { where: (o) => !o.printed, order: ["id"], limit: NEW_LIMIT })) : [],
    printed: await list(printed), owner,
    company: await can(uid, "company") ? await companyData() : null,
  };
}
const idList = (raw: unknown) => {
  const ids = Array.isArray(raw) ? [...new Set((raw as unknown[]).map(Number))].filter(Number.isSafeInteger) : [];
  need(ids.length, "حدد طلب واحد على الأقل");
  return ids;
};
async function pageUser(body: Row) {
  await ensure();
  const uid = verifyInitData(body?.initData);
  need(uid !== null, "هذا الرابط انتهى. اكتب /start بالبوت وافتح الصفحة من جديد", 401);
  return uid!;
}
export async function orderAction(body: Row) {
  const uid = await pageUser(body);
  const a = String(body.action ?? "");
  const company = await can(uid, "company");
  if (COMPANY_ONLY.has(a)) need(company, "ما عندك صلاحية", 403);
  else need(await can(uid, "orders") || (company && SHARED.has(a)), "ما عندك صلاحية", 403);
  let notice = "";
  let allPrices: PriceLine[] | null = null;
  let found: Awaited<ReturnType<typeof list>> | null = null;
  if (a === "settle") notice = await settleCompany(body.from, body.to, body.net, body.skip, body.by);
  else if (a === "search") { /* تحت */ }
  else if (a === "coNo") notice = await setCoNo(uid, Number(body.id), body.no);
  else if (a === "ret") notice = await setReturned(uid, Number(body.id), !!body.on);
  else if (a === "retGot") notice = await setRetGot(uid, Number(body.id), !!body.on);
  else if (a === "pdf") {
    const live = new Set((await find("orders", {}, { where: (o) => !o.printed })).map((o) => o.id));
    const ids = idList(body.ids).filter((i) => live.has(i));
    need(ids.length, "الطلبات المحددة ما بقت بالجديدة");
    need(await sendOrdersPdf(uid, ids), "ما گدرت أرسل الملف. اكتب /start للبوت وحاول مرة ثانية");
    for (const id of ids) await update("orders", { id }, { printed_by: uid, printed_at: stamp() });
    await logActivity(uid, `🖨 طبع PDF لـ ${ids.length} طلب`);
    notice = "✅ الملف وصلك بمحادثة البوت. اطبعه، وبعدها اضغط «تم الطباعة»";
  } else if (a === "reprint") {
    const owner = await isAdmin(uid);
    const mine = new Set((await find("orders", owner ? { printed: 1 } : { printed: 1, printed_by: uid })).map((o) => o.id));
    const ids = idList(body.ids).filter((i) => mine.has(i));
    need(ids.length, "الطلبات المحددة مو بالمطبوعة عندك");
    need(await sendOrdersPdf(uid, ids, true), "ما گدرت أرسل الملف. اكتب /start للبوت وحاول مرة ثانية");
    await logActivity(uid, `🖨 إعادة طباعة ${ids.length} طلب`);
    notice = "✅ ملف إعادة الطباعة وصلك بمحادثة البوت";
  } else if (a === "done") {
    const ids = idList(body.ids);
    const { ready, gone } = await markPrinted(ids);
    for (const id of ready) await update("orders", { id }, { printed_by: uid, printed_at: stamp() });
    notice = `✅ انتقلت ${ready.length} طلبات للمطبوعة`;
    if (gone.length) notice = `⚠️ لا ترسل هاي الطلبات، الطالب ألغاها: ${gone.map((i) => "#" + i).join("، ")}. ${notice}`;
  } else if (a === "back") {
    const o = await one("orders", { id: Number(body.id) });
    need(o?.printed === 1, "الطلب مو بالمطبوعة");
    need(!o!.settle_id, "هذا الطلب انحسب ويا الشركة، ما يرجع");
    need(!o!.ret, "هذا الطلب راجع ❌. شيل الراجع أول");
    await update("orders", { id: Number(body.id) }, { printed: 0, printed_by: null, printed_at: null });
    notice = "↩️ رجع للطلبات الجديدة";
  } else if (a === "allPrices") {
    // يقرا كل الطلبات، فما يشتغل إلا لمن تطلبه
    allPrices = priceReport((await find("orders", { printed: 1 }, { order: ["id"] })).map(orderItems) as PriceItems[]);
  } else need(a === "list", "أمر غير معروف");
  // البحث يبقى مفتوح بعد أي تغيير، حتى تشوف النتيجة الجديدة
  if (a === "search" || String(body.q ?? "").trim()) found = await searchOrders(body.q);
  return { ...await ordersData(uid), notice, allPrices, found };
}

// ---------- مبيعات المكتب والمكتبات
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const itemsText = (r: Row) => orderItems(r).map((i) => `${i.name} ×${i.qty}`).join("، ");

/** شغل كل مساعد بهذا اليوم: بيعاته، الطلبات اللي طبعها، وملفات PDF */
async function teamReport(day: string, sales: Row[]) {
  const staff = await find("staff", {}, { order: ["name"] });
  return await Promise.all(staff.map(async (s) => {
    const sold = sales.filter((r) => r.seller === s.user_id);
    const printed = await find("orders", { printed_by: s.user_id }, { where: (o) => String(o.printed_at).startsWith(day) });
    const pdfs = await find("activity", { user_id: s.user_id }, { where: (l) => String(l.created).startsWith(day) && String(l.what).startsWith("🖨") });
    return { id: s.user_id, name: s.name, sold: sold.length, total: sold.reduce((t, r) => t + r.total, 0), printed: printed.length, pdfs: pdfs.length };
  }));
}
async function salesData(uid: number, off: Row | null, rawDay: unknown, q: unknown) {
  const today = todayStr();
  const day = typeof rawDay === "string" && DAY.test(rawDay) && rawDay <= today ? rawDay : today;
  // المكتبة تشوف بيعها بس
  const all = await find("orders", off ? { printed: 3, office_id: off.id } : { printed: 3 }, { order: ["id"] });
  const rows = all.filter((o) => String(o.created).startsWith(day));
  const days = new Map<string, { day: string; n: number; total: number }>();
  for (const o of all) {
    const d = String(o.created).slice(0, 10);
    const r = days.get(d) ?? { day: d, n: 0, total: 0 };
    r.n++;
    r.total += o.total;
    days.set(d, r);
  }
  const by = new Map<number | null, number>();
  for (const r of rows) by.set(r.seller, (by.get(r.seller) ?? 0) + r.total);
  const s = String(q ?? "").trim();
  let shop: Row | null = null;
  if (off) {
    const un = await officeUnsettled(off.id);
    shop = {
      name: off.name, open: un.total, openN: un.n, openParts: un.parts, left: off.lim ? Math.max(off.lim - un.total, 0) : null,
      archive: (await find("settlements", { office_id: off.id }, { order: ["-id"], limit: 30 })).map((x) => ({ id: x.id, amount: x.amount, n: x.n, created: x.created, parts: savedParts(x) })),
    };
  }
  return {
    today, day, prev: shiftDay(day, -1), next: day < today ? shiftDay(day, 1) : null, shop,
    total: rows.reduce((t, r) => t + r.total, 0), parts: await partsOf(rows), prices: priceReport(all.map(orderItems) as PriceItems[]),
    sales: await Promise.all(rows.map(async (r) => ({ id: r.id, time: String(r.created).slice(11), name: r.name, total: r.total, seller: await staffName(r.seller), items: itemsText(r) }))),
    sellers: await Promise.all([...by].map(async ([k, total]) => ({ name: await staffName(k), total }))),
    team: await isAdmin(uid) ? await teamReport(day, rows) : [],
    days: [...days.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 31),
    // rd: خصم طالب العام لكل طالب ([رقم المنتج، سعر أول نسخة])، والسيرفر يحسبه من جديد بالبيع
    // 📷 كود الطالب «QS:...» من الكاميرا: الطالب نفسه بس، والكود الغلط ما يطلع شي
    results: s ? await Promise.all(((await import("./inPerson.ts")).isStudentQr(s) ? await (async () => { const id = await (await import("./inPerson.ts")).studentFromQr(s); return id === null ? [] : await find("students", { user_id: id }); })() : await searchStudents(s)).map(async (x) => ({ id: x.user_id, name: x.name, phone: x.phone1, gov: off ? "" : x.gov, rd: (await import("./returnDisc.ts")).discPairs(await (await import("./returnDisc.ts")).discountsFor(Number(x.user_id))) }))) : [],
    catalog: await Promise.all((await cats()).map(async (c) => ({ name: c.name, items: (await products(c.id)).map((p) => ({ id: p.id, name: p.name, price: p.price })) }))),
  };
}
/** كشف مبيعات يوم: نفسه للبوت وللفتح بالصفحة */
async function salesDayTable(off: Row | null, day: string) {
  const rows = await find("orders", off ? { printed: 3, office_id: off.id } : { printed: 3 }, { where: (o) => String(o.created).startsWith(day), order: ["id"] });
  need(rows.length, "ما أكو مبيعات بهذا اليوم");
  const out = await Promise.all(rows.map(async (r) => [`#${r.id}`, String(r.created).slice(11), r.name, itemsText(r), num(r.total), await staffName(r.seller)]));
  return { title: `مبيعات ${off ? off.name : "المكتب"} — ${day} — المجموع ${num(rows.reduce((s, r) => s + r.total, 0))}`, head: ["رقم", "الوقت", "الطالب", "المنتجات", "المبلغ", "البائع"], out };
}
/** 🖨 ملف طلبات التوصيل ينفتح بالتطبيق (طلبه 2026-12-02: «ليش على البوت؟ يرفع PDF بالتطبيق ويسألني إخفاؤها لو لا»).
 *  re=1 إعادة طباعة المطبوعة. غيرها: الجديدة بس، وينسجل منو طبعها، والصفحة تسأله «✅ تم الطباعة (إخفاؤها)» لو «↩️ لا، خليها» */
export async function ordersFile(uid: number, q: URLSearchParams, saveOnly = false) {
  need(await can(uid, "orders"), "ما عندك صلاحية", 403);
  const reprint = q.get("re") === "1";
  const want = idList(String(q.get("ids") ?? "").split(","));
  let ids: number[];
  if (reprint) {
    const owner = await isAdmin(uid);
    const mine = new Set((await find("orders", owner ? { printed: 1 } : { printed: 1, printed_by: uid })).map((o) => o.id));
    ids = want.filter((i) => mine.has(i));
    need(ids.length, "الطلبات المحددة مو بالمطبوعة عندك");
    if (saveOnly) return { ids, reprint, html: "" };
    await logActivity(uid, `🖨 إعادة طباعة ${ids.length} طلب (بالتطبيق)`);
  } else {
    const live = new Set((await find("orders", {}, { where: (o) => !o.printed })).map((o) => o.id));
    ids = want.filter((i) => live.has(i));
    need(ids.length, "الطلبات المحددة ما بقت بالجديدة");
    if (saveOnly) return { ids, reprint, html: "" };
    for (const id of ids) await update("orders", { id }, { printed_by: uid, printed_at: stamp() });
    await logActivity(uid, `🖨 طبع ${ids.length} طلب (بالتطبيق)`);
  }
  return { ids, reprint, html: await (await import("./documents.ts")).ordersPageHtml(ids) };
}

/** 📄 ملف يفتح بالصفحة نفسها (جهاز البيع بلا تليگرام، طلبه 2026-11-26: «احنا ما نشتغل على البوت»):
 *  kind = day (كشف يوم) | settle (كشف محاسبة) | color (الوصل الملون). يرجع {path, name, type} */
export async function salesFile(uid: number, q: URLSearchParams) {
  const off = await myOffice(uid);
  need(off || await can(uid, "sales"), "ما عندك صلاحية", 403);
  const kind = q.get("kind");
  if (kind === "day") {
    const day = String(q.get("day") ?? "");
    need(DAY.test(day), "اليوم غير معروف");
    const d = await salesDayTable(off, day);
    return await (await import("./documents.ts")).listPdfFile(d.title, d.head, d.out, "sales_" + day);
  }
  if (kind === "settle") {
    need(off, "ما عندك صلاحية", 403);
    const f = await (await import("./office.ts")).settleFile(off!.id, Number(q.get("id")));
    need(f, "المحاسبة غير موجودة", 404);
    return f!;
  }
  need(kind === "color", "نوع الملف غير معروف");
  const o = await one("orders", { id: Number(q.get("id")), printed: 3 });
  need(o && (!off || o.office_id === off.id), "البيعة غير موجودة", 404);
  const { receiptImageFile } = await import("./documents.ts");
  const p = await receiptImageFile(o!, orderItems(o!));
  need(p, "ما گدرنا نسوي صورة الوصل", 500);
  return { path: p!, name: `receipt_${o!.id}.png`, type: "image/png" };
}
export async function salesAction(body: Row) {
  const uid = await pageUser(body);
  const off = await myOffice(uid);
  need(off || await can(uid, "sales"), "ما عندك صلاحية", 403);
  const a = String(body.action ?? "");
  let extra: Row = { notice: "" };
  if (a === "sale") {
    const items = Array.isArray(body.items) ? body.items : [];
    const r = await posSale(uid, { sid: body.sid, i: items });
    need(!r.error, String(r.error ?? "").replace(/^[⚠️⛔ ]+/u, ""));
    extra = { notice: r.sent ? `✅ تم البيع #${r.oid}، والوصل وصل للطالب` : `✅ تم البيع #${r.oid}. ⚠️ الوصل ما وصل للطالب، ممكن حاظر البوت`, soldId: r.oid };
  } else if (a === "pdf") {
    const day = String(body.day ?? "");
    need(DAY.test(day), "اليوم غير معروف");
    const d = await salesDayTable(off, day);
    const sent = await listPdf(uid, d.title, d.head, d.out, "sales_" + day);
    need(sent, "ما گدرت أرسل الملف، حاول مرة ثانية");
    extra = { notice: "✅ الملف وصلك بمحادثة البوت" };
  } else if (a === "receipt") {
    const id = Number(body.id);
    const o = await one("orders", { id });
    need(o?.printed === 3 && (!off || o.office_id === off.id), "البيعة غير موجودة");
    const ok = body.kind === "color" ? await sendColorReceipt(uid, id) : await sendPaperReceipt(uid, id, body.kind === "framed");
    need(ok, "ما گدرت أرسل الوصل. اكتب /start للبوت وحاول مرة ثانية");
    extra = { notice: "✅ الوصل وصلك بمحادثة البوت. افتحه واطبعه" };
  } else if (a === "settlePdf") {
    need(off, "ما عندك صلاحية", 403);
    need(await settleDetail(uid, off!.id, Number(body.id)), "ما گدرت أرسل الملف، حاول مرة ثانية");
    extra = { notice: "✅ الملف وصلك بمحادثة البوت" };
  } else need(a === "list", "أمر غير معروف");
  return { ...await salesData(uid, off, body.day, body.q), ...extra };
}
