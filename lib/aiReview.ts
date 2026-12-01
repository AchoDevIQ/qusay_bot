// 🤖 مراجعة تصحيح الذكاء (طلبه 2026-11-26): كل أوراق مجموعة وحدة (امتحان + مكان + يوم وساعة) بصفحة وحدة طويلة،
// طالب ورا طالب: اسمه، ودرجته، وصفحات ورقته ويا علامات الذكاء الحمرة، ودرجة كل سؤال يگدر يبدلها ويحفظ بنفس المكان.
// والإعداد: درجات الذكاء توصل للطالب «مباشرة» (ويراجعها بعدين، والتعديل يوصل «تعديل درجة»)، لو «بعد ما أراجعها»:
// الورقة تنحجز وتنتظره، ويوصله «المجموعة جاهزة»، ومن يوافق توصل كلها. إذا ما راجعها خلال المدة اللي يحددها، توصل وحدها.
import { answerOnlyOf } from "./answerOnly.ts";
import { find, kvGet, kvSet, one, put, update, type Row } from "./db.ts";
import { AI_GRADER, QUSAY_GRADER, can, centerName, staffIds, student } from "./data.ts";
import { addMinutes } from "./scheduleRules.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { need } from "./webApi.ts";

export const REVIEW_PERM = "aireview";
export type ReviewCfg = { mode: "after" | "before"; hours: number };
const CFG = "ai_review_cfg";
const DEF: ReviewCfg = { mode: "after", hours: 24 };
const HOLD = "ai_review_hold";   // { itemId: وقت الحجز }
const SEEN = "ai_review_seen";
// 🧪 أوراق التجربة اللي وصلت قبل هذا الوقت ما تبين بالمراجعة (طلبه 2026-12-01: «أريد تيست نهائي» نظيف). ما تنمسح
const TEST_SINCE = "ai_review_test_since";
const testOld = async (it: Row) => it.user_id < 0 && !!it.graded_at && String(it.graded_at) < String((await kvGet(TEST_SINCE)) ?? "");   // المجموعات اللي راجعها
const UNSURE_OK = "ai_review_unsure_ok";   // { ورقة: [أسئلة] } «⚠️ ما متأكد» اللي شافها وشالها
const TOLD = "ai_review_told";   // المجموعات اللي انبلغ إنها جاهزة
const DAYS = 21;                 // المجموعات اللي تطلع: آخر 3 أسابيع

const readJson = async <T>(k: string, d: T): Promise<T> => { try { return JSON.parse((await kvGet(k)) ?? "") as T; } catch { return d; } };
export async function reviewCfg(): Promise<ReviewCfg> {
  const c = await readJson<Partial<ReviewCfg>>(CFG, {});
  return { mode: c.mode === "before" ? "before" : "after", hours: Math.min(168, Math.max(1, Number(c.hours) || DEF.hours)) };
}
export const heldMap = () => readJson<Record<string, string>>(HOLD, {});
const isAi = (it: Row) => it.grader_id === AI_GRADER || it.grader_id === QUSAY_GRADER;

/** المجموعة: الامتحان، والمكان (مركزه أو الإلكتروني)، والموعد */
async function placeOf(it: Row): Promise<{ key: string; label: string }> {
  const st = await student(it.user_id);
  if (it.catch_place === "online" || st?.exam !== "حضوري") return { key: "on", label: "💻 إلكتروني" };
  return { key: `c${st?.center_id ?? 0}`, label: `🏫 ${(await centerName(st?.center_id)) || "مركز"}` };
}
const groupKey = (it: Row, place: string) => `${it.exam_id}|${place}|${String(it.at ?? "").slice(0, 16)}`;
/** 🧪 أوراق طلاب التجربة: كلها بمجموعة وحدة، حتى يشوف شكل الصفحة ويجرب التعديل (طلبه 2026-11-26) */
const TEST_KEY = "0|test|";
const keyOf = async (it: Row) => (it.user_id < 0 ? TEST_KEY : groupKey(it, (await placeOf(it)).key));

/** كم ورقة محجوزة بيها سؤال ما متأكد منه (للوحة التحكم) */
export async function unsureHeldCount(): Promise<number> {
  let n = 0;
  for (const id of Object.keys(await heldMap())) { const it = await one("sched_items", { id: Number(id) }); if (it && (await unsureOf(it)).length) n++; }
  return n;
}
/** ⚠️ الأسئلة اللي الذكاء ما متأكد منها بهاي الورقة وسببها (طلبه 2026-12-01: حتى يعرف وين يركز وهو يراجع).
 *  تصحيح قصي: «ما متأكد» وسبب الحاسبة 🔢 إذا موجود. مؤمل: السؤال اللي ينراد يراجعه وسببه */
async function unsureOf(it: Row): Promise<{ n: number; why: string }[]> {
  const ok = new Set((await readJson<Record<string, number[]>>(UNSURE_OK, {}))[String(it.id)] ?? []);
  return (await unsureRaw(it)).filter((u) => !ok.has(u.n));
}
async function unsureRaw(it: Row): Promise<{ n: number; why: string }[]> {
  try {
    if (it.grader_id === QUSAY_GRADER) {
      const r = await (await import("./qusayGrade.ts")).qgResultOf(Number(it.id));
      return (r?.qs ?? []).filter((q) => q.answered && !q.sure).map((q) => ({ n: q.n, why: (q.calc || q.reason || "").slice(0, 240) }));
    }
    const a = JSON.parse((await kvGet(`ai_result_${it.id}`)) ?? "[]") as { n: number; review?: boolean; reason?: string }[];
    return (Array.isArray(a) ? a : []).filter((q) => q.review).map((q) => ({ n: Number(q.n), why: String(q.reason ?? "").slice(0, 240) }));
  } catch { return []; }
}
/** ✍️ العبارات اللي بأوراق هاي المجموعة (تصحيح قصي) وبعده ما كاتبها بخط إيده، من الأكثر تكرار (طلبه 2026-12-01:
 *  «بالمراجعة العبارات اللي يحتاجها، ركز لي العبارات اللي يحتاجها اكتبها بخط ايدي»). اللي ما يكتبها تبقى بالرقعة */
async function groupPhrases(papers: { id: number; name: string }[]) {
  const qg = await import("./qusayGrade.ts");
  const by = new Map<string, { t: string; n: number; who: string[] }>();
  for (const p of papers) {
    const it = await one("sched_items", { id: p.id });
    if (!it || it.grader_id !== QUSAY_GRADER) continue;
    const r = await qg.qgResultOf(p.id);
    if (!r) continue;
    for (const t of await qg.phrasesOf(r, Number(it.exam_id))) {
      const x = by.get(t) ?? { t, n: 0, who: [] };
      x.n++; if (x.who.length < 3) x.who.push(p.name.split(" · ")[0]);
      by.set(t, x);
    }
  }
  return [...by.values()].sort((a, b) => b.n - a.n).slice(0, 40);
}
/** إنهاء ورقة من صفحة المراجعة: نفس طريق الذكاء (بـ«بعد ما أراجعها» تنحجز وتبقى بالمراجعة) */
const aiFinishFn = async (uid: number, id: number) => aiFinish((await import("./gradeApi.ts")).finishByAi, uid, id);
async function inkRelease() { return await (await import("./qusayGrade.ts")).releaseAllWaits(aiFinishFn); }
/** بدل إنهاء الورقة مباشرة (من نظام التصحيح AI و«تصحيح قصي»): بوضع «بعد ما أراجعها» تنحجز وتنتظر */
export async function aiFinish(finish: (uid: number, itemId: number) => Promise<unknown>, uid: number, itemId: number) {
  const cfg = await reviewCfg();
  const it = await one("sched_items", { id: itemId });
  // طالب التجربة هم ينحجز مثل الحقيقي (طلبه 2026-12-01: «المفروض ما توصل»)، حتى يجرب الطريق كله
  if (cfg.mode !== "before" || !it || it.user_id === 0) return finish(uid, itemId);
  const held = await heldMap();
  held[String(itemId)] = stamp();
  await kvSet(HOLD, JSON.stringify(held));
  if (it.user_id > 0) await tellReady(it).catch((e) => console.error("ai review ready", e));
  return "held";
}

/** كل أوراق المجموعة انصححت: يوصل لصاحب البوت (ولصاحب الصلاحية) مرة وحدة */
async function tellReady(it: Row) {
  const place = await placeOf(it);
  const key = groupKey(it, place.key);
  const told = await readJson<string[]>(TOLD, []);
  if (told.includes(key)) return;
  const at = String(it.at ?? "").slice(0, 16);
  const same = (await find("sched_items", { exam_id: it.exam_id })).filter((x) => x.user_id > 0 && String(x.at ?? "").slice(0, 16) === at && x.kind !== "optional");
  for (const x of same) if (x.status === "done" && !x.graded_at && (await placeOf(x)).key === place.key && !(await heldMap())[String(x.id)]) return; // بعد بيها أوراق تنتظر التصحيح
  await kvSet(TOLD, JSON.stringify([...told, key].slice(-500)));
  const exam = await one("bank_exams", { id: it.exam_id });
  const { hours } = await reviewCfg();
  const text = `🤖 <b>تصحيح الذكاء خلص مجموعة</b>\n${esc(String(exam?.title ?? "امتحان"))}\n${esc(place.label)} · ${at}\n\nراجعها من ⚙️ لوحة التحكم ← «🤖 مراجعة تصحيح الذكاء». إذا ما راجعتها، توصل للطلاب وحدها بعد ${hours} ساعة، إلا الورقة اللي بيها سؤال «⚠️ ما متأكد»: هاي تنتظرك لحد ما تشوفها.`;
  const { ADMIN_IDS } = await import("./config.ts");
  for (const id of new Set([...ADMIN_IDS, ...await staffIds(REVIEW_PERM)])) await send(id, text).catch(() => undefined);
}

/** توصل الورقة المحجوزة للطالب (موافقة، أو خلصت المدة) */
async function release(itemId: number) {
  const held = await heldMap();
  if (!held[String(itemId)]) return false;
  delete held[String(itemId)];
  await kvSet(HOLD, JSON.stringify(held));
  const it = await one("sched_items", { id: itemId });
  if (!it || it.graded_at || !isAi(it)) return false;
  const { finishByAi } = await import("./gradeApi.ts");
  await finishByAi(Number(it.grader_id), itemId);
  // 📩 رسائله المنتظرة لهذا الطالب توصل ويا درجته
  await (await import("./reviewMsgs.ts")).sendQueued([itemId]).catch((e) => console.error(e));
  return true;
}
/** كل دقيقة: المحجوزة اللي خلصت مدتها توصل وحدها */
export async function releaseTick(now = stamp()) {
  const { hours } = await reviewCfg();
  let n = 0;
  for (const [id, at] of Object.entries(await heldMap())) {
    if (addMinutes(at.slice(0, 16), hours * 60) > now.slice(0, 16)) continue;
    // ⚠️ ورقة بيها سؤال الذكاء ما متأكد منه (وبعده ما شاله): الورقة كلها تنتظره، ما تنبعث وحدها أبداً (اتفاق 2026-12-01).
    // تنبعث من «📤 دز للطلاب»، أو بعد ما يدوس «شفته، شيل العلامة» على كل أسئلتها وتعدي المدة
    const it = await one("sched_items", { id: Number(id) });
    if (it && (await unsureOf(it)).length) continue;
    if (await release(Number(id)).catch((e) => { console.error("ai review release", id, e); return false; })) n++;
  }
  return n;
}

/** المجموعات: آخر 3 أسابيع، الأحدث أول */
async function groups() {
  const held = await heldMap();
  const since = addMinutes(stamp().slice(0, 16), -DAYS * 24 * 60);
  const seen = new Set(await readJson<string[]>(SEEN, []));
  const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), e]));
  const map = new Map<string, { key: string; exam: number; title: string; chapter: string; place: string; at: string; count: number; held: number; unsure: number; ink: number }>();
  const wait = await (await import("./qusayGrade.ts")).inkWaitIds();
  for (const it of await find("sched_items", { status: "done" })) {
    if (!isAi(it)) continue;
    const h = !!held[String(it.id)], w = wait.has(Number(it.id));
    if (!h && !w && !(it.graded_at && (it.user_id < 0 || String(it.graded_at) >= since))) continue;
    if (!h && !w && await testOld(it)) continue;
    const key = await keyOf(it);
    const e = exams.get(Number(it.exam_id));
    const g = map.get(key) ?? (key === TEST_KEY
      ? { key, exam: 0, title: "🧪 أوراق التجربة", chapter: "طلاب التجربة، كل الامتحانات", place: "تجربة", at: "", count: 0, held: 0, unsure: 0, ink: 0 }
      : { key, exam: Number(it.exam_id), title: String(e?.title ?? "امتحان"), chapter: String(e?.chapter ?? ""), place: (await placeOf(it)).label, at: String(it.at ?? "").slice(0, 16), count: 0, held: 0, unsure: 0, ink: 0 });
    g.count++; if (h) g.held++; if (w) g.ink++;
    // ⚠️ الأوراق المحجوزة اللي بيها سؤال ما متأكد منه: تنتظره هو، ما تنبعث وحدها
    if (h && (await unsureOf(it)).length) g.unsure++;
    map.set(key, g);
  }
  return [...map.values()].map((g) => ({ ...g, seen: seen.has(g.key) })).sort((a, b) => (a.key === TEST_KEY ? 1 : 0) - (b.key === TEST_KEY ? 1 : 0) || b.at.localeCompare(a.at));
}

/** مجموع ورقة تنتظر خطه: درجة الذكاء لكل سؤال، إلا اللي عدلته بالمراجعة */
async function waitTotal(it: Row) {
  const r = await (await import("./qusayGrade.ts")).qgResultOf(Number(it.id));
  const mine = new Map((await find("question_marks", { item_id: it.id })).map((m) => [Number(m.q), Number(m.mark)]));
  return (r?.qs ?? []).reduce((t, q) => t + Math.max(0, mine.get(q.n) ?? q.score), 0);
}
/** 🤖 تصحيح مؤمل لورقة صححها تصحيح قصي (المقارنة السرية «🔬»): يقرا اللي صححه محركه بس، ما يمسه (طلبه 2026-12-01: «أريد أشوف مؤمل شلون صحح») */
type MuStep = { awarded?: number; possible?: number; expected?: string; student?: string; reason?: string };
async function muSideOf(it: Row) {
  if (it.grader_id !== QUSAY_GRADER) return null;
  let r: { n: number; score: number; max: number; steps?: MuStep[] }[] | null = null;
  try { r = JSON.parse((await kvGet(`ai_photo_${it.id}`)) ?? "null"); } catch { r = null; }
  if (!Array.isArray(r) || !r.length) return null;
  return {
    total: Math.round(r.reduce((t, q) => t + Number(q.score || 0), 0) * 10) / 10,
    qs: r.map((q) => ({ n: Number(q.n), score: Number(q.score || 0), max: Number(q.max || 0),
      lost: (q.steps ?? []).filter((s) => Number(s.awarded ?? 0) < Number(s.possible ?? 0)).map((s) => ({ got: Number(s.awarded ?? 0), of: Number(s.possible ?? 0), exp: String(s.expected ?? "").slice(0, 300), stu: String(s.student ?? "").slice(0, 300), why: String(s.reason ?? "").slice(0, 300) })) })),
  };
}
/** أوراق المجموعة: طالب ورا طالب */
async function groupPapers(key: string, only?: number) {
  const [exam, place, at] = key.split("|");
  const test = key === TEST_KEY;
  const held = await heldMap();
  const wait = await (await import("./qusayGrade.ts")).inkWaitIds();
  const { aiReviewShown } = await import("./examRoom.ts");
  const { itemTotal } = await import("./gradeApi.ts");
  const out = [];
  for (const it of await find("sched_items", test ? { status: "done" } : { exam_id: Number(exam) })) {
    if (it.status !== "done" || !isAi(it) || (only && Number(it.id) !== only)) continue;
    const w = wait.has(Number(it.id));
    if (test ? it.user_id >= 0 || (!it.graded_at && !w && !held[String(it.id)]) : it.user_id <= 0 || String(it.at ?? "").slice(0, 16) !== at) continue;
    if (!it.graded_at && !held[String(it.id)] && !w) continue;
    if (test && !held[String(it.id)] && !w && await testOld(it)) continue;
    if (!test && (await placeOf(it)).key !== place) continue;
    const marks = new Map((await find("question_marks", { item_id: it.id })).map((m) => [Number(m.q), Number(m.mark)]));
    const qs = await aiReviewShown(it);
    const max = new Map((await find("bank_questions", { version_id: it.version_id })).map((q) => [Number(q.n), Number(q.max_mark)]));
    // ✏️ القلم على الورقة بمكانها (طلبه 2026-11-27): ترتيب صفحاتها نفس شاشة التصحيح (رقم الصفحة اللي تنحفظ بيه الكتابة)، وكتابته المحفوظة
    const ans = await find("exam_answers", { item_id: it.id }, { order: ["id"] });
    const bankQs = await find("bank_questions", { version_id: it.version_id }, { order: ["n"] });
    const whole = ans.filter((a) => !a.q).map((a) => String(a.file));
    const pg = {
      whole,
      qs: bankQs.map((q) => ({ n: Number(q.n), answers: ans.filter((a) => Number(a.q) === Number(q.n)).map((a) => String(a.file)), answered: whole.length ? null : ans.some((a) => Number(a.q) === Number(q.n)) })),
      answerOnly: answerOnlyOf(await one("bank_exams", { id: it.exam_id })),
      ink: Object.fromEntries((await find("paper_ink", { item_id: it.id })).map((r) => [Number(r.page), String(r.ink ?? "")])),
    };
    out.push({
      id: Number(it.id), name: String((await student(it.user_id))?.name ?? "طالب") + (test ? ` · ${String((await one("bank_exams", { id: it.exam_id }))?.title ?? "")}` : ""), held: !!held[String(it.id)], inkWait: w,
      by: it.grader_id === QUSAY_GRADER ? "🧠 تصحيح قصي" : "🤖 مؤمل",
      total: it.graded_at ? Number(it.total ?? 0) : w ? await waitTotal(it) : await itemTotal(it),
      questions: qs.map((q) => ({ n: q.n, max: max.get(q.n) ?? q.max, mark: marks.get(q.n) ?? q.score, note: q.note ?? "", photos: q.photos, marked: (q as { marked?: unknown }).marked ?? null })),
      pg,
      unsure: await unsureOf(it),
      mu: await muSideOf(it),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** يحفظ درجات أسئلة ورقة: المحجوزة تتعدل بصمت (لسه ما وصلت)، والواصلة توصل «تعديل درجة» للطالب وولي أمره */
/** درجة سؤال بورقة واصلة: تنحفظ ويتحدث المجموع، والدرجة القديمة تنحفظ حتى «📤 دز للطلاب» يگولهم كانت شگد */
async function quietMark(itemId: number, it: Row, q: number, mark: number) {
  const G = await import("./gradeApi.ts");
  const before = Number(it.total ?? 0);
  await put("question_marks", { item_id: itemId, q, mark });
  await update("sched_items", { id: itemId }, { total: await G.itemTotal(it) });
  await G.notePending(itemId, before);
}
async function saveMarks(itemId: number, raw: unknown) {
  const it = await one("sched_items", { id: itemId });
  need(it && isAi(it), "الورقة غير موجودة");
  const want = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const max = new Map((await find("bank_questions", { version_id: it!.version_id })).map((q) => [Number(q.n), Number(q.max_mark)]));
  const held = !!(await heldMap())[String(itemId)];
  const { itemTotal } = await import("./gradeApi.ts");
  let changed = 0;
  for (const [k, v] of Object.entries(want)) {
    const q = Number(k), mark = Number(v);
    need(max.has(q), `السؤال ${q} غير موجود`);
    need(Number.isFinite(mark) && mark >= 0 && mark <= max.get(q)!, `درجة السؤال ${q} لازم بين 0 و${max.get(q)}`);
    const old = await one("question_marks", { item_id: itemId, q });
    if (old && Number(old.mark) === mark) continue;
    // كلها بصمت (طلبه 2026-11-27): الورقة اللي وصلت تتحدث درجتها، والطالب يوصله «تعديل درجة» من «📤 دز للطلاب»
    if (!held && it!.graded_at) await quietMark(itemId, it!, q, mark);
    else await put("question_marks", { item_id: itemId, q, mark });
    changed++;
  }
  const now = (await one("sched_items", { id: itemId }))!;
  const w = (await (await import("./qusayGrade.ts")).inkWaitIds()).has(itemId);
  return { changed, total: now.graded_at ? Number(now.total ?? 0) : w ? await waitTotal(now) : await itemTotal(now) };
}

export async function aiReviewAction(body: Row) {
  const { authed } = await import("./webApi.ts");
  const uid = await authed(body?.initData, REVIEW_PERM);
  const a = String(body.action ?? "list");
  const { isAdmin } = await import("./data.ts");
  const owner = await isAdmin(uid);
  let notice = "";
  if (a === "cfg") {
    need(owner, "الإعداد بس لصاحب البوت", 403);
    const mode = body.mode === "before" ? "before" : "after";
    const hours = Math.round(Number(body.hours));
    need(hours >= 1 && hours <= 168, "المدة من ساعة لحد 168 ساعة (أسبوع)");
    await kvSet(CFG, JSON.stringify({ mode, hours }));
    // رجع «مباشرة»: اللي محجوزة توصل هسه
    if (mode === "after") for (const id of Object.keys(await heldMap())) await release(Number(id));
    notice = "✅ انحفظ الإعداد";
  } else if (a === "group") {
    const key = String(body.key ?? "");
    need(key === TEST_KEY || /^\d+\|(on|c\d+)\|[\d -:]+$/.test(key), "المجموعة غير موجودة");
    const seen = await readJson<string[]>(SEEN, []);
    if (!seen.includes(key)) await kvSet(SEEN, JSON.stringify([...seen, key].slice(-1000)));
    const g = (await groups()).find((x) => x.key === key);
    const papers = await groupPapers(key);
    // تعديلات صامتة (✏️ صحح) تنتظر «📤 دز للطلاب»
    const pend = await (await import("./gradeApi.ts")).pendingEdits();
    // ويا الرسائل اللي تنتظر (📩 للأوراق اللي وصلت قبل)
    const { queuedPapers } = await import("./reviewMsgs.ts");
    const pending = papers.filter((p) => pend[String(p.id)] !== undefined).length + await queuedPapers(papers.filter((p) => !p.held && pend[String(p.id)] === undefined).map((p) => p.id));
    // 🧪 أوراق التجربة: العبارات من الأوراق اللي بعدها تنتظره بس (الواصلة قبل ما تنسأل مرة ثانية)
    return { group: g ? { ...g, pending } : null, papers, phrases: await groupPhrases(key === TEST_KEY ? papers.filter((p) => p.held || p.inkWait) : papers), fileToken: (await import("./webAuth.ts")).fileToken(uid) };
  } else if (a === "save") {
    const r = await saveMarks(Number(body.item), body.marks);
    return { saved: r, notice: r.changed ? `✅ انحفظ، الدرجة ${r.total}` : "ما تغير شي" };
  } else if (a === "markFix" || a === "markHide" || a === "markAdd" || a === "markDrop" || a === "markReset") {
    // ✏️ تعديل التصحيح نفسه على الورقة: تبديل علامة، شيلها، إضافة علامته، أو رجوع لتصحيح الذكاء
    const item = Number(body.item);
    const it = await one("sched_items", { id: item });
    need(it && isAi(it), "الورقة غير موجودة");
    const qg = await import("./qusayGrade.ts");
    try {
      if (a === "markFix") await qg.fixMark(item, String(body.key ?? ""), body.kind, body.note);
      if (a === "markHide") await qg.hideMark(item, String(body.key ?? ""));
      if (a === "markAdd") await qg.addMark(item, body.ref, body.x, body.y, body.kind, body.note);
      if (a === "markDrop") await qg.dropAdded(item, Number(body.n));
      if (a === "markReset") await qg.resetMarks(item);
    } catch (e) { need(false, (e as Error).message); }
    return { paper: (await groupPapers(String(body.key2 ?? ""), item))[0] ?? null, notice: a === "markReset" ? "↩️ رجعت لتصحيح الذكاء" : "✅ انحفظ التصحيح" };
  } else if (a === "unsureOk") {
    // ✅ شاف السؤال اللي الذكاء ما متأكد منه: العلامة الكبيرة تنشال (طلبه 2026-12-01: «علامة كبيرة على الورقة ممكن أشيلها»)
    const item = Number(body.item), n = Number(body.n);
    need(Number.isInteger(item) && Number.isInteger(n), "الورقة غير موجودة");
    const all = await readJson<Record<string, number[]>>(UNSURE_OK, {});
    all[String(item)] = [...new Set([...(all[String(item)] ?? []), n])];
    await kvSet(UNSURE_OK, JSON.stringify(all));
    return { paper: (await groupPapers(String(body.key2 ?? ""), item))[0] ?? null, notice: "✅ انشالت العلامة" };
  } else if (a === "handAdd") {
    // ✍️ عبارة مكتوبة بالرقعة: يكتبها بخط إيده مرة، وتتبدل بخطه بكل مكان مكتوبة بيه هاي العبارة (طلبه 2026-11-28):
    // كل الأوراق وكل المواضيع، الحالية والجاية (تنحفظ بـ «✍️ خط إيدي» العام، والعلامات تنرسم وقت العرض)
    const text = String(body.text ?? "").trim();
    need(text, "ماكو عبارة");
    const { addInk } = await import("./qusayGrade.ts");
    try { await addInk(0, { kind: "note", text, w: body.w, h: body.h, s: body.s, c: body.c, wd: body.wd }); } catch (e) { need(false, (e as Error).message); }
    const sent = await inkRelease();
    return { notice: `✅ انحفظت بخطك. وين ما مكتوبة هاي العبارة صارت بخطك${sent ? ` · ${sent} ورقة خلصت عباراتها وانبعثت` : ""}` };
  } else if (a === "inkSend") {
    // 📤 دزها بالرقعة: الورقة اللي تنتظر خطه تنبعث هسه، والعبارات الناقصة بالرقعة
    const item = Number(body.item);
    const it = await one("sched_items", { id: item });
    need(it, "الورقة غير موجودة");
    const qg = await import("./qusayGrade.ts");
    const n = await qg.releaseWaits(Number(it!.exam_id), true, aiFinishFn, item);
    return { paper: (await groupPapers(String(body.key2 ?? ""), item))[0] ?? null, notice: n ? "📤 انبعثت بالرقعة" : "✅ انبعثت قبل" };
  } else if (a === "approve") {
    const key = String(body.key ?? "");
    const papers = await groupPapers(key);
    const RM = await import("./reviewMsgs.ts");
    const msgsBefore = await RM.queuedCount(papers.map((p) => p.id));
    let n = 0;
    for (const p of papers) if (p.held && await release(p.id)) n++;
    // والأوراق اللي وصلت قبل وعدلتها بصمت: «تعديل درجة» يوصل هسه
    const e = await (await import("./gradeApi.ts")).sendPendingEdits(papers.map((p) => p.id));
    // 📩 الرسائل المنتظرة (المحجوزة وصلت ويا release فوك)
    await RM.sendQueued(papers.map((p) => p.id));
    const m = msgsBefore - await RM.queuedCount(papers.map((p) => p.id));
    const parts = [n ? `${n} درجة` : "", e ? `${e} تعديل درجة` : "", m ? `${m} رسالة` : ""].filter(Boolean);
    notice = parts.length ? `✅ وصلت للطلاب: ${parts.join(" و")}` : "ماكو شي ينتظر بهاي المجموعة";
  } else need(a === "list", "أمر غير معروف");
  return { cfg: await reviewCfg(), owner, groups: await groups(), notice };
}
