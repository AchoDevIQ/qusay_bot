// 👥 أجور المساعدين والدوام (طلبه 2026-12-03، جوه «💸 المصروفات»):
// كل مساعد إله أجر تختاره: راتب شهري ثابت، لو على الساعة (مثل المراقب)، لو بلا. وفوكها على كل طلب يجهزه، وعلى كل جدول تعويض يسويه.
// الدوام: «🟢 بدأت الدوام» و«🔴 خلصت الدوام» بلوحة تحكمه، وإنت يوصلك خبر بكل وحدة. إذا ما سجّل نهاية (لو بداية) هذاك اليوم ما ينحسب:
// البداية المفتوحة من يوم قبل تنلغي، وما يگدر يسجل نهاية بلا بداية. ونهاية الشهر تتحاسب وياه، والتسوية وتقريرها تروح للأرشيف
import { ADMIN_IDS } from "./config.ts";
import { find, insert, kvGet, kvSet, one, update, type Row } from "./db.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { need } from "./webApi.ts";

export type WageKind = "none" | "monthly" | "hourly";
export type WageCfg = { kind: WageKind; rate: number; perOrder: number; perMakeup: number; from: string };
const cfgKey = (uid: number) => `wage_${uid}`;
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const day = (at: unknown) => String(at ?? "").slice(0, 10);
const hm = (at: unknown) => String(at ?? "").slice(11, 16);

export async function wageCfg(uid: number): Promise<WageCfg> {
  let j: Partial<WageCfg> = {};
  try { j = JSON.parse(await kvGet(cfgKey(uid)) ?? "{}"); } catch { /* */ }
  const kind: WageKind = j.kind === "monthly" || j.kind === "hourly" ? j.kind : "none";
  return { kind, rate: Number(j.rate) || 0, perOrder: Number(j.perOrder) || 0, perMakeup: Number(j.perMakeup) || 0, from: String(j.from ?? "") };
}
const money = (v: unknown, what: string) => {
  const n = Number(String(v ?? "").replace(/[,\s]/g, "") || 0);
  need(Number.isFinite(n) && n >= 0 && n <= 100_000_000, `${what}: اكتب رقم`);
  return Math.round(n);
};
export async function setWageCfg(uid: number, body: Row) {
  const old = await wageCfg(uid);
  const kind: WageKind = body.kind === "monthly" || body.kind === "hourly" ? body.kind : "none";
  const cfg: WageCfg = { kind, rate: kind === "none" ? 0 : money(body.rate, kind === "monthly" ? "الراتب الشهري" : "أجر الساعة"), perOrder: money(body.perOrder, "سعر تجهيز الطلب"), perMakeup: money(body.perMakeup, "سعر جدول التعويض"), from: old.from || stamp() };
  need(kind === "none" || cfg.rate > 0, kind === "monthly" ? "اكتب الراتب الشهري" : "اكتب أجر الساعة");
  await kvSet(cfgKey(uid), JSON.stringify(cfg));
  return "✅ انحفظ أجره";
}

/** يحتاج يسجل دوام: اللي راتبه شهري لو على الساعة */
export const needsShift = async (uid: number) => !ADMIN_IDS.includes(uid) && (await wageCfg(uid)).kind !== "none" && !!await one("staff", { user_id: uid });

const openShift = async (uid: number) => (await find("staff_shifts", { user_id: uid }, { order: ["-id"] })).find((s) => !s.end && s.counted === null) ?? null;

/** البداية المفتوحة من يوم قبل: ما سجّل نهاية، فما تنحسب */
async function dropStale(uid: number, today: string) {
  const o = await openShift(uid);
  if (o && day(o.start) !== today) await update("staff_shifts", { id: o.id }, { counted: 0, note: "ما سجّل نهاية الدوام" });
}

export async function shiftState(uid: number) {
  if (!await needsShift(uid)) return null;
  await dropStale(uid, day(stamp()));
  const o = await openShift(uid);
  const today = (await find("staff_shifts", { user_id: uid })).filter((s) => day(s.start) === day(stamp()) && Number(s.counted) === 1);
  return { on: !!o, since: o ? hm(o.start) : "", todayHours: Math.round(today.reduce((t, s) => t + Number(s.hours ?? 0), 0) * 100) / 100 };
}

const tellOwner = async (text: string) => { for (const a of ADMIN_IDS) { try { await send(a, text); } catch (e) { console.error("shift msg", e); } } };
const nameOf = async (uid: number) => String((await one("staff", { user_id: uid }))?.name ?? uid);

export async function shiftIn(uid: number) {
  need(await needsShift(uid), "ما عندك دوام ينحسب");
  const now = stamp();
  await dropStale(uid, day(now));
  need(!await openShift(uid), "إنت مسجل بداية الدوام من قبل");
  await insert("staff_shifts", { user_id: uid, start: now, end: null, hours: null, counted: null, note: null });
  await tellOwner(`🟢 <b>${esc(await nameOf(uid))}</b> بدأ الدوام ${hm(now)}`);
  return `🟢 انسجلت بداية دوامك ${hm(now)}. لا تنسى «🔴 خلصت الدوام» قبل ما تطلع، وإلا هاليوم ما ينحسب`;
}

export async function shiftOut(uid: number) {
  const now = stamp();
  const o = await openShift(uid);
  need(o, "ما مسجل بداية دوام اليوم، فهاليوم ما ينحسب");
  if (day(o!.start) !== day(now)) {
    await update("staff_shifts", { id: o!.id }, { counted: 0, note: "ما سجّل نهاية الدوام" });
    need(false, "بدايتك كانت بيوم قبل وما سجلت نهايتها، فما انحسبت. سجل بداية جديدة");
  }
  const hours = Math.round(((Date.parse(now.replace(" ", "T")) - Date.parse(String(o!.start).replace(" ", "T"))) / 3_600_000) * 100) / 100;
  await update("staff_shifts", { id: o!.id }, { end: now, hours: Math.max(0, hours), counted: 1 });
  await tellOwner(`🔴 <b>${esc(await nameOf(uid))}</b> خلص الدوام ${hm(now)} (من ${hm(o!.start)}، ${hours} ساعة)`);
  return `🔴 انسجلت نهاية دوامك ${hm(now)}: ${hours} ساعة`;
}

/** شكد إله من آخر تسوية: الساعات، الراتب، تجهيز الطلبات، جداول التعويض */
export async function wageDue(uid: number) {
  const cfg = await wageCfg(uid);
  const last = (await find("wage_settlements", { user_id: uid }, { order: ["-id"] }))[0];
  const since = String(last?.created ?? cfg.from ?? "");
  // بعد التسوية: اللي بعدها بس. قبل أي تسوية: من يوم انحط أجره (حتى نفس الثانية)
  const after = (at: unknown) => (last ? String(at ?? "") > since : String(at ?? "") >= since);
  const shifts = (await find("staff_shifts", { user_id: uid })).filter((s) => Number(s.counted) === 1 && after(s.end));
  const hours = Math.round(shifts.reduce((t, s) => t + Number(s.hours ?? 0), 0) * 100) / 100;
  const missed = (await find("staff_shifts", { user_id: uid })).filter((s) => Number(s.counted) === 0 && after(s.start)).length;
  const months = cfg.kind === "monthly" && since ? fullMonths(since, stamp()) : 0;
  const orders = cfg.perOrder ? (await find("orders", { printed_by: uid })).filter((o) => o.printed_at && after(o.printed_at)).length : 0;
  const makeups = cfg.perMakeup ? (await find("makeup_by", { by_id: uid })).filter((m) => after(m.created)).length : 0;
  const base = cfg.kind === "hourly" ? Math.round(hours * cfg.rate) : cfg.kind === "monthly" ? months * cfg.rate : 0;
  const total = base + orders * cfg.perOrder + makeups * cfg.perMakeup;
  return { cfg, since, hours, missed, days: new Set(shifts.map((s) => day(s.start))).size, months, orders, makeups, base, total };
}

/** أشهر كاملة بين تاريخين (من 3/11 لـ 3/12 = شهر) */
export function fullMonths(from: string, to: string) {
  const [fy, fm, fd] = [Number(from.slice(0, 4)), Number(from.slice(5, 7)), Number(from.slice(8, 10))];
  const [ty, tm, td] = [Number(to.slice(0, 4)), Number(to.slice(5, 7)), Number(to.slice(8, 10))];
  return Math.max(0, (ty - fy) * 12 + (tm - fm) - (td < fd ? 1 : 0));
}

/** التسوية: تنحفظ بالأرشيف ويا تقرير كامل يوصل للمساعد. المبلغ يگدر يتغير (مثلاً راتب شهر ناقص) */
export async function settleWage(by: number, uid: number, amountArg?: unknown) {
  const d = await wageDue(uid);
  const amount = amountArg === undefined || amountArg === null || amountArg === "" ? d.total : money(amountArg, "المبلغ");
  need(amount > 0, "ماكو مبلغ إله هسه");
  const name = await nameOf(uid);
  const lines = [
    `🧾 <b>تسوية أجور ${esc(name)}</b>`,
    `الفترة: من ${day(d.since) || "البداية"} لـ ${day(stamp())}`,
    d.cfg.kind === "hourly" ? `⏱ ${d.hours} ساعة بـ${d.days} يوم × ${fmt(d.cfg.rate)} = ${fmt(d.base)}` : "",
    d.cfg.kind === "monthly" ? `📅 راتب شهري ${fmt(d.cfg.rate)} × ${d.months} شهر = ${fmt(d.base)}` : "",
    d.orders ? `📦 تجهيز ${d.orders} طلب × ${fmt(d.cfg.perOrder)} = ${fmt(d.orders * d.cfg.perOrder)}` : "",
    d.makeups ? `🛟 ${d.makeups} جدول تعويض × ${fmt(d.cfg.perMakeup)} = ${fmt(d.makeups * d.cfg.perMakeup)}` : "",
    d.missed ? `⚠️ ${d.missed} يوم ما انحسب (ما سجّل بداية لو نهاية)` : "",
    amount !== d.total ? `المحسوب ${fmt(d.total)}، والمدفوع ${fmt(amount)}` : "",
    `💵 <b>المدفوع: ${fmt(amount)} دينار</b>`,
  ].filter(Boolean).join("\n");
  await insert("wage_settlements", { user_id: uid, amount, hours: d.hours, orders: d.orders, makeups: d.makeups, months: d.months, base: d.base, report: lines, created: stamp(), by_id: by });
  try { await send(uid, lines); } catch (e) { console.error("wage report", e); }
  return `✅ انحاسب ${name}: ${fmt(amount)} دينار، والتقرير وصله وانحفظ بالأرشيف`;
}

/** القسم بالمصروفات: كل مساعد أجره وشكد إله، ودوام اليوم، والأرشيف */
export async function wagesData() {
  const staff = await find("staff", {}, { order: ["name"] });
  const today = day(stamp());
  const shifts = await find("staff_shifts");
  const rows = [];
  for (const s of staff) {
    const uid = Number(s.user_id);
    const d = await wageDue(uid);
    const mine = shifts.filter((x) => Number(x.user_id) === uid).sort((a, b) => Number(b.id) - Number(a.id));
    rows.push({
      id: uid, name: String(s.name ?? ""), perms: String(s.perms ?? "").split(",").filter(Boolean), cfg: d.cfg, due: { ...d, cfg: undefined },
      today: mine.filter((x) => day(x.start) === today).map((x) => ({ start: hm(x.start), end: hm(x.end), hours: x.hours === null ? null : Number(x.hours), counted: x.counted === null ? null : Number(x.counted) })),
      shifts: mine.slice(0, 40).map((x) => ({ day: day(x.start), start: hm(x.start), end: hm(x.end), hours: x.hours === null ? null : Number(x.hours), counted: x.counted === null ? null : Number(x.counted), note: String(x.note ?? "") })),
      archive: (await find("wage_settlements", { user_id: uid }, { order: ["-id"], limit: 20 })).map((w) => ({ id: Number(w.id), amount: Number(w.amount), created: String(w.created), report: String(w.report ?? "").replace(/<[^>]+>/g, "") })),
    });
  }
  return rows;
}
