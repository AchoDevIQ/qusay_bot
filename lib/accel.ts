// 🚀 سيطرة التسريع (طلبه 2026-12-05): الطالب «المسرّع» هو طالب جدول خاص يمتحن امتحان قبل تاريخ مكانه (ويا الطلاب) لنفس الامتحان.
// مثل السيطرة العادية بالضبط (تعديله بنفس اليوم: «مو أكتب فوق… جوا كل امتحان تخلي لي سيطرة التسريع وأنا أختار»):
// صاحب البوت يحط «🚀 سيطرة تسريع» جوه أي امتحان يختاره، وتشمل امتحانات الفصل من بعد سيطرة التسريع اللي قبلها لحد هذا الامتحان
// («كل بداية سطر هي من جديد»)، وإلها أقل مجموع بالدرجات (مو بالمية): 4 امتحانات = من 400، 10 = من 1000.
//   • باقي له امتحان واحد من السيطرة ومجموعه بعده ما وصل: توصله هو بس (مو ولي أمره) رسالة «انتبه» بيها الدرجة اللي لازم يجيبها.
//   • خلصت وما وصل (لو ما بقى يگدر يوصل): يطلع من التسريع، فيصير «ويا الطلاب» بمكانه إجباري، وين ما وصلوا يمتحن وياهم
//     (حتى الامتحانات اللي سبقهم بيها يعيدها وياهم، والغياب ينحسب)، ودرجاته القديمة تبقى والجديدة تنضاف، والجدول الخاص ينقفل عليه.
//   • «↩️ رجعه للتسريع»: استثناء بيد صاحب البوت بس. «مو الحساب يبدي من جديد: كأنما يكمل الجدول، هاي السيطرة عبرها، سماحية ويكمل»:
//     السيطرة اللي طلع عليها تنحسب معبورة، وجدوله الخاص يرجع مثل ما چان.
// الغياب = صفر بالمجموع. السيطرة تنحسب بس على اللي امتحن آخر امتحان بيها بعد ما انحطت، فاللي خلصها قبل ما ينحسب عليه.
import { ADMIN_IDS } from "./config.ts";
import { find, insert, kvGet, kvSet, one, put, remove, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { staffName, student } from "./data.ts";
import { itemState } from "./scheduleRules.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { intOf, need } from "./webApi.ts";

const PER_EXAM = 100;
type Rule = { min: number; since: string };
const RULES = "accel_rules", OUTS = "accel_outs";
async function rulesOf(): Promise<Record<string, Rule>> { try { const j = JSON.parse(await kvGet(RULES) ?? "{}"); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; } }
type Snap = { sched: Row; items: { exam_id: number; at: string; catch_place?: string | null; early?: boolean }[]; early?: Row | null };
type State = { out?: string; why?: string; block?: number; waived?: number[]; warned?: number[]; snap?: Snap | null };
const key = (uid: number) => `accel_${uid}`;
async function stateOf(uid: number): Promise<State> { try { const j = JSON.parse(await kvGet(key(uid)) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
const saveState = (uid: number, s: State) => kvSet(key(uid), JSON.stringify(s));
async function outs(): Promise<number[]> { try { const j = JSON.parse(await kvGet(OUTS) ?? "[]"); return Array.isArray(j) ? j.map(Number) : []; } catch { return []; } }
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
/** «الأحد 2026-12-13 الساعة 16:00» */
const dayLine = (at: string) => `${DAYS[new Date(`${at.slice(0, 10)}T12:00:00Z`).getUTCDay()]} ${at.slice(0, 10)} الساعة ${at.slice(11, 16)}`;
/** طلع من التسريع: الجدول الخاص مقفول عليه */
export const accelLocked = async (uid: number) => !!(await stateOf(uid)).out;
export const ACCEL_LOCK = "🔒 طلعت من نظام التسريع، فامتحاناتك ويا الطلاب بمواعيد مكانك. الجدول الخاص مقفول عليك. إذا عندك سبب، تواصل ويا قصي العميري.";

type Seg = { exam: number; chapter: string; title: string; from: string; ids: number[]; min: number; since: string };
/** سيطرات التسريع بترتيبها: كل وحدة من بعد اللي قبلها بنفس الفصل لحد امتحانها */
async function segments(): Promise<Seg[]> {
  const rules = await rulesOf();
  if (!Object.keys(rules).length) return [];
  const { bookExams } = await import("./checkpoints.ts");
  const out: Seg[] = [];
  for (const [chapter, list] of await bookExams()) {
    let from = 0;
    list.forEach((e, i) => {
      const r = rules[String(e.id)];
      if (!r) return;
      out.push({ exam: Number(e.id), chapter, title: String(e.title ?? ""), from: String(list[from].title ?? ""), ids: list.slice(from, i + 1).map((x) => Number(x.id)), min: Number(r.min) || 0, since: String(r.since ?? "") });
      from = i + 1;
    });
  }
  return out;
}

/** لكل سيطرة تسريع تخصه: مجموعه، كم باقي، وهل خلصت. تخصه إذا آخر امتحان بيها عنده قبل تاريخ مكانه، وموعده بعد ما انحطت السيطرة */
async function progress(uid: number) {
  const sc = await one("schedules", { user_id: uid });
  if (!sc) return [];
  const all = await find("sched_items", { user_id: uid }, { order: ["at"] });
  // «ويا الطلاب» مسرّع بس إذا مقدّم امتحانات (⏩ قدّم امتحانات الفصل الجاي)
  if (sc.mode === "general" && !all.some((i) => i.kind === "early")) return [];
  const st = await student(uid);
  if (!st) return [];
  const segs = await segments();
  if (!segs.length) return [];
  const center = st.exam === "حضوري" ? Number(st.center_id ?? -1) : 0;
  const days = new Map((await find("place_dates", { center_id: center })).map((d) => [Number(d.exam_id), String(d.day)]));
  const { schedSettings } = await import("./schedApi.ts");
  const s = await schedSettings(), now = stamp();
  // أول محاولة رسمية لكل امتحان (الإعادة ما تنحسب بالسيطرة، مثل السيطرة العادية)
  const first = new Map<number, Row>();
  for (const i of all) if ((!i.kind || i.kind === "early") && !i.retake_of && i.status !== "skipped" && !first.has(Number(i.exam_id))) first.set(Number(i.exam_id), i);
  const mark = (i: Row) => (i.graded_at ? Number(i.total) || 0 : i.status === "missed" || (i.status === "waiting" && itemState("waiting", i.at, s.window, now) === "missed") ? 0 : null);
  const out = [];
  for (const g of segs) {
    const its = g.ids.map((id) => first.get(id));
    const last = its[its.length - 1];
    if (its.some((i) => !i) || !last) continue;   // امتحان منها بعده ما انحط بجدوله
    const day = days.get(g.exam);
    if (!day || String(last.at).slice(0, 10) >= day || String(last.at) < g.since) continue;   // مو سابق مكانه، لو خلصها قبل ما تنحط السيطرة
    const marks = (its as Row[]).map(mark);
    out.push({ g, its: its as Row[], marks, open: marks.filter((x) => x === null).length, sum: marks.reduce((n: number, x) => n + (x ?? 0), 0) });
  }
  return out;
}

/** ينحسب بعد كل تصحيح، وكل شوية من المؤقت (حتى الغياب ينحسب) */
export async function runAccel(uid: number): Promise<"warned" | "out" | null> {
  const state = await stateOf(uid);
  if (state.out) return null;
  const waived = new Set(state.waived ?? []);
  let did: "warned" | null = null;
  for (const p of await progress(uid)) {
    if (p.g.min <= 0 || waived.has(p.g.exam)) continue;
    const max = p.g.ids.length * PER_EXAM;
    // خلصت وما وصل، لو حتى لو جاب الكاملة بالباقي ما يوصل
    if (p.sum + p.open * PER_EXAM < p.g.min) { await accelOut(uid, p.g, p.sum, p.open); return "out"; }
    if (p.open === 1 && p.g.ids.length > 1 && p.sum < p.g.min && !(state.warned ?? []).includes(p.g.exam)) {
      const left = p.its[p.marks.indexOf(null)];
      const title = String((await one("bank_exams", { id: left.exam_id }))?.title ?? "");
      const needMark = p.g.min - p.sum;
      state.warned = [...(state.warned ?? []), p.g.exam];
      await saveState(uid, state);
      // 📣 للطالب بس، مو لولي أمره (قراره 2026-12-05)
      try {
        await send(uid, `⚠️ <b>انتبه</b>\nحتى تبقى مستمر بنظام التسريع، لازم مجموعك بهاي الـ${p.g.ids.length} امتحانات يوصل <b>${p.g.min}</b> من ${max}.\nمجموعك لحد هسه <b>${p.sum}</b>، وباقي لك امتحان واحد: ${esc(title)}.\nدير بالك: لازم تجيب بيه <b>${needMark}</b> أو أكثر.`);
      } catch (e) { console.error("accel warn", uid, e); }
      await logActivity(uid, `⚠️ انتبه (التسريع): مجموعه ${p.sum}، ولازم يجيب ${needMark} بامتحان ${title} حتى يوصل ${p.g.min}`);
      did = "warned";
    }
  }
  return did;
}

async function accelOut(uid: number, g: Seg, sum: number, open: number) {
  const st = await student(uid);
  const max = g.ids.length * PER_EXAM;
  const why = `سيطرة التسريع بعد «${g.title}» (${g.chapter}): ${open ? `مجموعه ${sum} من ${max}، وحتى لو جاب الكاملة بالباقي ما يوصل ${g.min}` : `مجموعه ${sum} من ${max}، والمطلوب ${g.min}`}`;
  // 📌 جدوله الخاص ينحفظ، حتى إذا رجع باستثناء يكمل من نفس مكانه
  const sched = await one("schedules", { user_id: uid });
  const now = stamp();
  const S0 = await import("./schedApi.ts");
  const snap: Snap | null = sched ? { sched, early: await S0.earlyRecord(uid) as Row | null,
    items: (await find("sched_items", { user_id: uid, status: "waiting" })).filter((i) => ((!i.fixed && !i.kind) || i.kind === "early") && String(i.at) > now && (sched.mode !== "general" || i.kind === "early"))
      .map((i) => ({ exam_id: Number(i.exam_id), at: String(i.at), catch_place: i.catch_place ?? null, ...(i.kind === "early" ? { early: true } : {}) })) } : null;
  await saveState(uid, { ...await stateOf(uid), out: now, why, block: g.exam, snap });
  await kvSet(OUTS, JSON.stringify([...new Set([...await outs(), uid])]));
  const { forceGeneral } = await import("./schedApi.ts");
  let problem: string | null = null;
  try { problem = await forceGeneral(uid); } catch (e) { console.error("accel out", uid, e); problem = "صار خطأ بتحويل جدوله"; }
  await logActivity(uid, `⛔ طلع من نظام التسريع: ${why}${problem ? ` (⚠️ جدوله ما تحول: ${problem})` : "، وصار ويا الطلاب بمواعيد مكانه"}`);
  const safe = async (chat: number, text: string) => { try { await send(chat, text); } catch (e) { console.error(e); } };
  // 📣 لازم يعرف إن جدوله تغير وحده (طلبه 2026-12-05: «يجوز يجي الامتحان وبعد مو تسريع… جدولك يتحدث تلقائيا ويصير ويا البقية»)
  const next = problem ? null : (await find("sched_items", { user_id: uid, status: "waiting" }, { order: ["at"] })).find((i) => String(i.at) > now && i.kind !== "optional") ?? null;
  const nextLine = next ? `\n\n🗓 <b>أول امتحان إلك ويا الطلاب:</b> ${esc(String((await one("bank_exams", { id: next.exam_id }))?.title ?? ""))}\n${dayLine(String(next.at))}` : "";
  const rest = "🔄 <b>جدولك تحدث وحده:</b> مواعيدك المقدَّمة انلغت، وصارت امتحاناتك ويا الطلاب بمواعيد مكانك. وين ما وصلوا تمتحن وياهم، حتى الامتحانات اللي سبقتهم بيها تعيدها وياهم، والغياب ينحسب. درجاتك القديمة باقية، والدرجات الجديدة تنضاف لها.";
  await safe(uid, `⛔ <b>طلعت من نظام التسريع</b>\nمجموعك بـ${g.ids.length} امتحانات ${sum} من ${max}، والمطلوب ${g.min}.\n\n${rest}${nextLine}\n\nافتح «جدول امتحاناتك» وشوف المواعيد الجديدة.`);
  // 👪 ولي أمره ما توصله رسالة عن التسريع (قراره 2026-12-05: «ما يحتاج… ولي الأمر يهتم للدرجات»)
  for (const a of ADMIN_IDS) await safe(a, `⛔ <b>طالب طلع من نظام التسريع</b>\nالطالب: ${esc(st?.name ?? "")}\n${esc(why)}\n${problem ? `⚠️ جدوله ما تحول ويا الطلاب: ${esc(problem)}. رتبه من ملفه.` : "صار ويا الطلاب بمواعيد مكانه."}\nترجعه من صفحة السيطرة ← «🚀 التسريع» لو من ملفه.`);
}

/** ↩️ استثناء: صاحب البوت يرجعه للتسريع. السيطرة اللي طلع عليها تنحسب معبورة (سماحية)، وجدوله الخاص يرجع ويكمل من مكانه */
export async function accelBack(uid: number, by: number) {
  const state = await stateOf(uid);
  need(state.out, "هذا الطالب مو طالع من التسريع");
  const outAt = state.out!, snap = state.snap ?? null;
  await saveState(uid, { waived: [...new Set([...(state.waived ?? []), ...(state.block ? [state.block] : [])])], warned: state.warned ?? [] });
  await kvSet(OUTS, JSON.stringify((await outs()).filter((x) => x !== uid)));
  const S = await import("./schedApi.ts");
  await S.leaveRejoin(uid);
  const name = (await student(uid))?.name ?? "";
  await logActivity(uid, `↩️ رجع لنظام التسريع باستثناء من ${await staffName(by)}، والسيطرة اللي طلع عليها انحسبت معبورة`);
  if (!snap) {
    try { await send(uid, "✅ <b>رجعت لنظام التسريع</b> باستثناء من قصي العميري."); } catch (e) { console.error(e); }
    await S.resetSchedule(uid);
    return `↩️ رجع ${name} لنظام التسريع، وانفتح جدوله حتى ينترتب خاص (هو يرتبه، لو إنت من «🗓 أرتب جدوله أنا»)`;
  }
  // جدوله الخاص يرجع مثل ما چان: المواعيد اللي بعدها ما إجت ترجع، واللي امتحنه ويا الطلاب بهالفترة يبقى
  const now = stamp();
  const taken = new Set((await find("sched_items", { user_id: uid })).filter((i) => !i.kind && i.status !== "waiting" && i.status !== "skipped" && String(i.at) >= outAt).map((i) => Number(i.exam_id)));
  // الجدول الخاص يرجع كله. «ويا الطلاب» المقدِّم: بس امتحاناته المقدَّمة ترجع لمواعيدها المقدَّمة
  const priv = snap.sched.mode !== "general";
  if (priv) { await remove("sched_items", { user_id: uid, status: "waiting" }, { where: (r) => !r.fixed && !r.kind }); await put("schedules", snap.sched); }
  let back = 0, lost = 0;
  for (const it of snap.items) {
    if (taken.has(it.exam_id)) continue;
    if (it.at <= now) { lost++; continue; }
    if (it.early) await remove("sched_items", { user_id: uid, status: "waiting", exam_id: it.exam_id }, { where: (r) => !r.fixed && !r.kind });
    await insert("sched_items", { user_id: uid, exam_id: it.exam_id, at: it.at, status: "waiting", ...(it.early ? { kind: "early", fixed: 1 } : {}), ...(it.catch_place ? { catch_place: it.catch_place } : {}) });
    back++;
  }
  if (snap.early && snap.items.some((x) => x.early)) await S.earlyPut(uid, snap.early as never);
  try { await send(uid, `✅ <b>رجعت لنظام التسريع</b> باستثناء من قصي العميري.\nمواعيدك المقدَّمة رجعت مثل ما چانت${lost ? "، بس بعض المواعيد فاتت: افتح امتحاناتي ورتبها" : ". افتح امتحاناتي وشوف المواعيد"}.`); } catch (e) { console.error(e); }
  return `↩️ رجع ${name} لنظام التسريع ويكمل ${priv ? "جدوله الخاص" : "امتحاناته المقدَّمة"} من مكانه: رجع ${back} موعد${lost ? `، و${lost} فات وقته فلازم ينترتب من جديد` : ""}`;
}

/** لمساري: سيطرات التسريع اللي تنحسب عليه هسه (مسرّع بيها وما عبرها بسماحية)، ومجموعه بيها */
export async function accelMine(uid: number) {
  const state = await stateOf(uid);
  if (state.out) return new Map<number, { min: number; count: number; sum: number; open: number }>();
  const waived = new Set(state.waived ?? []);
  return new Map((await progress(uid)).filter((p) => p.g.min > 0 && !waived.has(p.g.exam)).map((p) => [p.g.exam, { min: p.g.min, count: p.g.ids.length, sum: p.sum, open: p.open }]));
}

/** حالته لملفه: مسرّع (ويا مجموعه بسيطرته الحالية)، لو طالع من التسريع */
export async function accelOf(uid: number) {
  const state = await stateOf(uid);
  if (state.out) return { state: "out" as const, at: state.out, why: state.why ?? "" };
  const waived = new Set(state.waived ?? []);
  const all = await progress(uid);
  if (!all.length) return null;
  const cur = all.find((p) => !waived.has(p.g.exam) && (p.open > 0 || p.sum < p.g.min)) ?? null;
  return { state: "on" as const, cp: cur ? { title: cur.g.title, min: cur.g.min, max: cur.g.ids.length * PER_EXAM, sum: cur.sum, done: cur.its.length - cur.open, of: cur.its.length } : null };
}

/** 💾 سيطرة تسريع جوه امتحان: أقل مجموع من (عدد امتحاناتها × 100). 🗑 حذفها */
export async function accelSave(body: Row) {
  const id = Number(body.exam);
  const view = await accelExams();
  need(view[String(id)], "الامتحان غير موجود");
  const rules = await rulesOf();
  if (body.action === "accelDel") {
    need(rules[String(id)], "ماكو سيطرة تسريع بعد هذا الامتحان");
    delete rules[String(id)];
    await kvSet(RULES, JSON.stringify(rules));
    return "🗑 انحذفت سيطرة التسريع";
  }
  const max = view[String(id)].count * PER_EXAM;
  const min = intOf(body.min, 1, max, `أقل مجموع: رقم من 1 إلى ${max}`);
  // الحساب على اللي يمتحن آخر امتحان بيها من هسه. تعديل الدرجة ما يغير تاريخها
  rules[String(id)] = { min, since: rules[String(id)]?.since ?? stamp() };
  await kvSet(RULES, JSON.stringify(rules));
  return `✅ سيطرة التسريع انحفظت: بهاي الـ${view[String(id)].count} امتحانات لازم ${min} من ${max}`;
}

/** لكل امتحان: كم امتحان تشمل سيطرة التسريع إذا انحطت بعده (من بعد اللي قبلها)، ومن أي امتحان، وشرطها إذا موجودة */
export async function accelExams(): Promise<Record<string, { count: number; from: string; min: number | null }>> {
  const rules = await rulesOf();
  const { bookExams } = await import("./checkpoints.ts");
  const out: Record<string, { count: number; from: string; min: number | null }> = {};
  for (const [, list] of await bookExams()) {
    let from = 0;
    list.forEach((e, i) => {
      const r = rules[String(e.id)];
      out[String(e.id)] = { count: i + 1 - from, from: String(list[from].title ?? ""), min: r ? Number(r.min) : null };
      if (r) from = i + 1;
    });
  }
  return out;
}

/** منو ينفحص: طلاب الجدول الخاص والبطيء، وطلاب «ويا الطلاب» اللي مقدّمين امتحانات */
async function fastIds() {
  const ids = new Set<number>();
  for (const sc of await find("schedules")) if (sc.mode !== "general" && Number(sc.user_id) > 0) ids.add(Number(sc.user_id));
  for (const i of await find("sched_items", { kind: "early" })) if (Number(i.user_id) > 0) ids.add(Number(i.user_id));
  return [...ids];
}
/** لصفحة السيطرة: سيطرات التسريع جوه الامتحانات، المسرّعين هسه، والطالعين */
export async function accelView() {
  const names = new Map((await find("students")).map((s) => [Number(s.user_id), String(s.name ?? "")]));
  const outList = [];
  for (const uid of await outs()) { const s = await stateOf(uid); if (s.out && names.has(uid)) outList.push({ uid, name: names.get(uid)!, at: s.out, why: s.why ?? "" }); }
  const fast = [];
  if ((await segments()).length) for (const uid of await fastIds()) {
    if (!names.has(uid)) continue;
    const a = await accelOf(uid);
    if (a?.state === "on") fast.push({ uid, name: names.get(uid)!, cp: a.cp });
  }
  return { exams: await accelExams(), fast: fast.sort((a, b) => a.name.localeCompare(b.name)), outs: outList.sort((a, b) => b.at.localeCompare(a.at)) };
}

/** من المؤقت: كل طلاب الجدول الخاص (حتى الغياب ينحسب بلا تصحيح) */
export async function sweepAccel() {
  if (!Object.keys(await rulesOf()).length) return 0;
  const last = Number(await kvGet("accel_sweep")) || 0;
  if (Date.now() - last < 30 * 60 * 1000) return 0;
  await kvSet("accel_sweep", String(Date.now()));
  let n = 0;
  for (const uid of await fastIds()) {
    try { if (await runAccel(uid)) n++; } catch (e) { console.error("accel", uid, e); }
  }
  return n;
}
