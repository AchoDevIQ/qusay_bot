// 🚀 سيطرة التسريع (طلبه 2026-12-05): الطالب «المسرّع» هو طالب جدول خاص يمتحن امتحان قبل تاريخ مكانه (ويا الطلاب) لنفس الامتحان.
// صاحب البوت يحط شرط واحد بالدرجات (مو بالمية): «كل كم امتحان» و«أقل مجموع» (مثلاً كل 3 امتحانات لازم 250 من 300).
//   • باقي له امتحان واحد من المجموعة ومجموعه بعده ما وصل: توصله هو بس (مو ولي أمره) رسالة «انتبه» بيها الدرجة اللي لازم يجيبها.
//   • خلصت المجموعة وما وصل (لو ما بقى يگدر يوصل): يطلع من التسريع، فيصير «ويا الطلاب» بمكانه إجباري، وين ما وصلوا يمتحن وياهم
//     (حتى الامتحانات اللي سبقهم بيها يعيدها وياهم، والغياب ينحسب)، ودرجاته القديمة تبقى والجديدة تنضاف، والجدول الخاص ينقفل عليه.
//   • «↩️ رجعه للتسريع»: استثناء بيد صاحب البوت بس، والحساب يبدي من جديد.
// الغياب = صفر بالمجموع. الحساب يبدي من يوم تشغيل السيطرة (لو من يوم الاستثناء)، فاللي قبله ما ينحسب.
import { ADMIN_IDS } from "./config.ts";
import { find, kvGet, kvSet, one, type Row } from "./db.ts";
import { guardianOf, logActivity } from "./access.ts";
import { staffName, student } from "./data.ts";
import { itemState } from "./scheduleRules.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { intOf, need } from "./webApi.ts";

const PER_EXAM = 100;
export type AccelCfg = { on: boolean; every: number; min: number; since: string };
const CFG = "accel_cfg", OUTS = "accel_outs";
export async function accelCfg(): Promise<AccelCfg> {
  try { const j = JSON.parse(await kvGet(CFG) ?? "{}"); return { on: !!j.on, every: Number(j.every) || 3, min: Number(j.min) || 0, since: String(j.since ?? "") }; } catch { return { on: false, every: 3, min: 0, since: "" }; }
}
type State = { out?: string; why?: string; since?: string; warned?: number[] };
const key = (uid: number) => `accel_${uid}`;
async function stateOf(uid: number): Promise<State> { try { const j = JSON.parse(await kvGet(key(uid)) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
const saveState = (uid: number, s: State) => kvSet(key(uid), JSON.stringify(s));
async function outs(): Promise<number[]> { try { const j = JSON.parse(await kvGet(OUTS) ?? "[]"); return Array.isArray(j) ? j.map(Number) : []; } catch { return []; } }
/** طلع من التسريع: الجدول الخاص مقفول عليه */
export const accelLocked = async (uid: number) => !!(await stateOf(uid)).out;
export const ACCEL_LOCK = "🔒 طلعت من نظام التسريع، فامتحاناتك ويا الطلاب بمواعيد مكانك. الجدول الخاص مقفول عليك. إذا عندك سبب، تواصل ويا قصي العميري.";

/** امتحاناته اللي يمتحنها قبل تاريخ مكانه (بترتيبها). طالب «ويا الطلاب» ما عنده */
async function aheadItems(uid: number): Promise<Row[]> {
  const sc = await one("schedules", { user_id: uid });
  if (!sc || sc.mode === "general") return [];
  const st = await student(uid);
  if (!st) return [];
  const center = st.exam === "حضوري" ? Number(st.center_id ?? -1) : 0;
  const days = new Map((await find("place_dates", { center_id: center })).map((d) => [Number(d.exam_id), String(d.day)]));
  return (await find("sched_items", { user_id: uid }, { order: ["at"] }))
    .filter((i) => !i.kind && !i.retake_of && i.status !== "skipped" && days.has(Number(i.exam_id)) && String(i.at).slice(0, 10) < days.get(Number(i.exam_id))!);
}

/** مجموعته الحالية: كم امتحان انحسب منها، مجموعه، وشگد باقي له */
async function windowOf(uid: number, cfg: AccelCfg, state: State) {
  const { schedSettings } = await import("./schedApi.ts");
  const s = await schedSettings(), now = stamp();
  const from = [cfg.since, state.since ?? ""].sort().pop() ?? "";
  const items = (await aheadItems(uid)).filter((i) => String(i.at) >= from);
  const mark = (i: Row) => (i.graded_at ? Number(i.total) || 0 : i.status === "missed" || (i.status === "waiting" && itemState("waiting", i.at, s.window, now) === "missed") ? 0 : null);
  for (let k = 0; k < items.length; k += cfg.every) {
    const its = items.slice(k, k + cfg.every), marks = its.map(mark);
    const open = marks.filter((x) => x === null).length, sum = marks.reduce((n: number, x) => n + (x ?? 0), 0);
    const full = its.length === cfg.every;
    // مجموعة خلصت وعبرها: نكمل للي بعدها
    if (full && !open && sum >= cfg.min) continue;
    return { its, marks, open, sum, full, ahead: items.length };
  }
  return { its: [] as Row[], marks: [] as (number | null)[], open: 0, sum: 0, full: false, ahead: items.length };
}

/** ينحسب بعد كل تصحيح، وكل شوية من المؤقت (حتى الغياب ينحسب) */
export async function runAccel(uid: number): Promise<"warned" | "out" | null> {
  const cfg = await accelCfg();
  if (!cfg.on || cfg.every < 1 || cfg.min <= 0) return null;
  const state = await stateOf(uid);
  if (state.out) return null;
  const w = await windowOf(uid, cfg, state);
  if (!w.its.length || !w.full) return null;
  const max = cfg.every * PER_EXAM;
  // خلصت وما وصل، لو حتى لو جاب الكاملة بالباقي ما يوصل
  if (w.sum + w.open * PER_EXAM < cfg.min) { await accelOut(uid, cfg, w.sum, w.open); return "out"; }
  if (w.open === 1 && cfg.every > 1 && !(state.warned ?? []).includes(Number(w.its[0].id))) {
    const last = w.its[w.marks.indexOf(null)];
    const title = String((await one("bank_exams", { id: last.exam_id }))?.title ?? "");
    const needMark = cfg.min - w.sum;
    await saveState(uid, { ...state, warned: [...(state.warned ?? []), Number(w.its[0].id)] });
    // 📣 للطالب بس، مو لولي أمره (قراره 2026-12-05)
    try {
      await send(uid, `⚠️ <b>انتبه</b>\nحتى تبقى مستمر بنظام التسريع، لازم مجموعك بكل ${cfg.every} امتحانات يوصل <b>${cfg.min}</b> من ${max}.\nمجموعك لحد هسه <b>${w.sum}</b>، وباقي لك امتحان واحد: ${esc(title)}.\nدير بالك: لازم تجيب بيه <b>${needMark}</b> أو أكثر.`);
    } catch (e) { console.error("accel warn", uid, e); }
    await logActivity(uid, `⚠️ انتبه (التسريع): مجموعه ${w.sum}، ولازم يجيب ${needMark} بامتحان ${title} حتى يوصل ${cfg.min}`);
    return "warned";
  }
  return null;
}

async function accelOut(uid: number, cfg: AccelCfg, sum: number, open: number) {
  const st = await student(uid);
  const max = cfg.every * PER_EXAM;
  const why = open ? `مجموعه ${sum} من ${max}، وحتى لو جاب الكاملة بالباقي ما يوصل ${cfg.min}` : `مجموعه بـ${cfg.every} امتحانات ${sum} من ${max}، والمطلوب ${cfg.min}`;
  await saveState(uid, { ...await stateOf(uid), out: stamp(), why });
  await kvSet(OUTS, JSON.stringify([...new Set([...await outs(), uid])]));
  const { forceGeneral } = await import("./schedApi.ts");
  let problem: string | null = null;
  try { problem = await forceGeneral(uid); } catch (e) { console.error("accel out", uid, e); problem = "صار خطأ بتحويل جدوله"; }
  await logActivity(uid, `⛔ طلع من نظام التسريع: ${why}${problem ? ` (⚠️ جدوله ما تحول: ${problem})` : "، وصار ويا الطلاب بمواعيد مكانه"}`);
  const safe = async (chat: number, text: string) => { try { await send(chat, text); } catch (e) { console.error(e); } };
  const rest = "من هسه امتحاناتك ويا الطلاب بمواعيد مكانك: وين ما وصلوا تمتحن وياهم، حتى الامتحانات اللي سبقتهم بيها، والغياب ينحسب. درجاتك القديمة باقية، والدرجات الجديدة تنضاف لها.";
  await safe(uid, `⛔ <b>طلعت من نظام التسريع</b>\nمجموعك ${sum} من ${max}، والمطلوب ${cfg.min}.\n${rest}`);
  const g = await guardianOf(uid);
  if (g) await safe(g.guardian_id, `⛔ <b>${esc(st?.name ?? "الطالب")} طلع من نظام التسريع</b>\nمجموعه ${sum} من ${max}، والمطلوب ${cfg.min}.\nمن هسه امتحاناته ويا الطلاب بمواعيد مكانه، والغياب ينحسب. درجاته القديمة باقية.`);
  for (const a of ADMIN_IDS) await safe(a, `⛔ <b>طالب طلع من نظام التسريع</b>\nالطالب: ${esc(st?.name ?? "")}\n${esc(why)}\n${problem ? `⚠️ جدوله ما تحول ويا الطلاب: ${esc(problem)}. رتبه من ملفه.` : "صار ويا الطلاب بمواعيد مكانه."}\nترجعه من صفحة السيطرة ← «🚀 سيطرة التسريع» لو من ملفه.`);
}

/** ↩️ استثناء: صاحب البوت يرجعه للتسريع. الحساب يبدي من جديد، وجدوله ينفتح حتى ينترتب خاص */
export async function accelBack(uid: number, by: number) {
  const state = await stateOf(uid);
  need(state.out, "هذا الطالب مو طالع من التسريع");
  await saveState(uid, { since: stamp(), warned: [] });
  await kvSet(OUTS, JSON.stringify((await outs()).filter((x) => x !== uid)));
  const S = await import("./schedApi.ts");
  await S.leaveRejoin(uid);
  await logActivity(uid, `↩️ رجع لنظام التسريع باستثناء من ${await staffName(by)}`);
  try { await send(uid, "✅ <b>رجعت لنظام التسريع</b> باستثناء من قصي العميري. الحساب يبدي من جديد."); } catch (e) { console.error(e); }
  await S.resetSchedule(uid);
  return `↩️ رجع ${(await student(uid))?.name ?? ""} لنظام التسريع، وانفتح جدوله حتى ينترتب خاص من جديد (هو يرتبه، لو إنت من «🗓 أرتب جدوله أنا»)`;
}

/** حالته لملفه: مسرّع (ويا مجموعه)، لو طالع من التسريع */
export async function accelOf(uid: number) {
  const cfg = await accelCfg(), state = await stateOf(uid);
  if (state.out) return { state: "out" as const, at: state.out, why: state.why ?? "" };
  const w = await windowOf(uid, cfg, state);
  if (!w.ahead) return null;
  return { state: "on" as const, on: cfg.on, every: cfg.every, min: cfg.min, sum: w.sum, done: w.its.length - w.open, of: w.its.length };
}

export async function accelSave(body: Row) {
  const old = await accelCfg();
  const on = body.on === true || body.on === "1";
  const every = intOf(body.every, 1, 20, "كل كم امتحان: رقم من 1 إلى 20");
  const min = intOf(body.min, 0, every * PER_EXAM, `أقل مجموع: رقم من 0 إلى ${every * PER_EXAM}`);
  need(!on || min > 0, "اكتب أقل مجموع حتى تشتغل السيطرة");
  // الحساب يبدي من يوم التشغيل (لو من يوم تغيير الشرط): اللي قبله ما ينحسب عليهم
  const fresh = on && (!old.on || old.every !== every || old.min !== min);
  await kvSet(CFG, JSON.stringify({ on, every, min, since: fresh ? stamp() : old.since }));
  return on ? `✅ سيطرة التسريع شغالة: كل ${every} امتحانات لازم ${min} من ${every * PER_EXAM}${fresh ? ". الحساب يبدي من هسه" : ""}` : "⏸ سيطرة التسريع مطفية";
}

/** لصفحة السيطرة: الشرط، المسرّعين هسه، والطالعين */
export async function accelView() {
  const cfg = await accelCfg();
  const names = new Map((await find("students")).map((s) => [Number(s.user_id), String(s.name ?? "")]));
  const outList = [];
  for (const uid of await outs()) { const s = await stateOf(uid); if (s.out && names.has(uid)) outList.push({ uid, name: names.get(uid)!, at: s.out, why: s.why ?? "" }); }
  const fast = [];
  for (const sc of await find("schedules")) {
    const uid = Number(sc.user_id);
    if (sc.mode === "general" || uid <= 0 || !names.has(uid)) continue;
    const a = await accelOf(uid);
    if (a?.state === "on") fast.push({ uid, name: names.get(uid)!, sum: a.sum, done: a.done, of: a.of });
  }
  return { on: cfg.on, every: cfg.every, min: cfg.min, max: cfg.every * PER_EXAM, fast: fast.sort((a, b) => a.name.localeCompare(b.name)), outs: outList.sort((a, b) => b.at.localeCompare(a.at)) };
}

/** من المؤقت: كل طلاب الجدول الخاص (حتى الغياب ينحسب بلا تصحيح) */
export async function sweepAccel() {
  const cfg = await accelCfg();
  if (!cfg.on) return 0;
  const last = Number(await kvGet("accel_sweep")) || 0;
  if (Date.now() - last < 30 * 60 * 1000) return 0;
  await kvSet("accel_sweep", String(Date.now()));
  let n = 0;
  for (const sc of await find("schedules")) {
    if (sc.mode === "general" || Number(sc.user_id) <= 0) continue;
    try { if (await runAccel(Number(sc.user_id))) n++; } catch (e) { console.error("accel", sc.user_id, e); }
  }
  return n;
}
