import { SKIP, answerOnlyOf, missingQs, paperTotal, type MarkQ } from "./answerOnly.ts";
import { toLatinDigits } from "./config.ts";
// صفحة التصحيح: أول مصحح يفتح الورقة تصير إله، يضغط درجة كل سؤال، والبوت يجمع ويبلغ الطالب وولي أمره
import { titleFor } from "./examTitlesEn.ts";
import { ADMIN_IDS } from "./config.ts";
import { runCheckpoints } from "./checkpoints.ts";
import path from "node:path";
import { addMinutes } from "./scheduleRules.ts";
import { find, insert, kvGet, kvSet, one, put, remove, tx, update, type Row } from "./db.ts";
import { guardianOf, logActivity } from "./access.ts";
import { can, AI_GRADER, QUSAY_GRADER, examLabel, isAdmin, staffIds, staffName, staffRow, student } from "./data.ts";
import { send, sendAlbum, upload, type Kb } from "./telegram.ts";
import { deliverMsg, voiceOf } from "./directMsg.ts";
import { pickComment } from "./commentsApi.ts";
import { canHandle, openObjections, testObjection } from "./objections.ts";
import { balanceOf, dayOf, dayQuotas, gradeOnly, gradeScope, outCfg, outOf, payAction, payData, quotaStop, setGradeOnly, setOutCfg, setQuotaStop } from "./graderPay.ts";
import { files } from "./files.ts";
import { rescanPaper } from "./rescan.ts";
import { addVoice, clearPaperVoices, dropFromPaper, dropSaved, examVoices, paperVoices, sendPaperVoices, useVoice } from "./gradeVoices.ts";
import { CALIB_PERM, aiCalibIds, aiHeld, aiJudgeObjection, aiPartialOf, aiQuestions, aiResultOf } from "./aiGrade.ts";
import { guardianSent, holdGrade, nextHeld, SEEN_CAPTION, seenButton, unseenBefore } from "./guardianWatch.ts";
import { paperWaits } from "./guardianLock.ts";
import { editWaitText, holdForStudent, setWaiting, waitText, waitingOf } from "./gradeWait.ts";
import { plainMath, stamp, todayStr } from "./util.ts";
import { gradeCardPng } from "./documents.ts";
import { prettyAt } from "./scheduleRules.ts";
import { adminPageLink } from "./keyboards.ts";
import { ApiError, authed, ensure, need } from "./webApi.ts";
import { browserToken, fileToken } from "./webAuth.ts";
import { makeBrowserCode, useBrowserCode } from "./browserLink.ts";
import { setPenText } from "./inkText.ts";
import { qusayHeld, qgSettings, qusayJudgeObjection } from "./qusayGrade.ts";

export const GRADE_PERM = "grade";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isTest = (it: Row) => it.user_id < 0;
const MAX_INK = 400_000;
/** الأخطاء الشائعة: تعليقات كل مصحح يحفظها حتى يعيدها بضغطة */
// الأخطاء الشائعة لكل امتحان (موضوع): كل المصححين يشوفونها من يصححون نفس الامتحان، وما تطلع بامتحان ثاني
const errKey = (examId: number) => `grade_errors_exam_${examId}`;
async function errorsOf(examId: number): Promise<string[]> { try { const j = JSON.parse(await kvGet(errKey(examId)) ?? "[]"); return Array.isArray(j) ? j.map(String) : []; } catch { return []; } }
const nameOf = async (it: Row) => (await student(it.user_id))?.name ?? (isTest(it) ? `طالب تجربة ${-it.user_id}` : "طالب");

async function paperRow(it: Row) {
  const e = await one("bank_exams", { id: it.exam_id });
  const v = it.version_id ? await one("bank_versions", { id: it.version_id }) : null;
  const general = (await one("schedules", { user_id: it.user_id }))?.mode === "general";
  return { id: it.id, exam: it.exam_id, general, optional: it.kind === "optional", out: it.user_id > 0 && outOf(it), name: await nameOf(it), title: e?.title ?? "امتحان", chapter: e?.chapter ?? "", model: v?.model ?? "", submitted: it.submitted_at ?? "", total: it.total ?? null, graded: it.graded_at ?? "", test: isTest(it), grader: it.grader_id ? await staffName(it.grader_id) : "" };
}
/** يحجز الورقة لهذا المصحح بنفس اللحظة (معاملة وحدة): إذا مصحح ثاني سبقه، ترجع false وما تنفتح */
async function claimPaper(uid: number, id: number) {
  return await tx(async () => {
    const cur = await one("sched_items", { id });
    if (!cur || cur.status !== "done" || cur.graded_at || (cur.grader_id && cur.grader_id !== uid)) return false;
    if (!cur.grader_id) await update("sched_items", { id }, { grader_id: uid });
    return true;
  });
}
/** الأوراق اللي يگدر يصححها: ما اتصححت، وما أخذها غيره، ومن فصوله */
async function waitingFor(uid: number, papers: Row[]) {
  const scope = await gradeScope(uid);
  // أوراق ينتظرها نظام التصحيح AI ما تطلع. والورقة اللي حولها لهذا المصحح تطلعله حتى لو مو من فصوله
  const held = await aiHeld(papers);
  // وأوراق ينتظرها «تصحيح قصي» (دقيقة تقريباً)
  for (const id of await qusayHeld(papers)) held.add(id);
  // أول أوراق المواضيع اللي يصححها نظام التصحيح: بس لصاحب البوت وللمساعد اللي عنده صلاحية 🎓
  const calib = await aiCalibIds(papers);
  const mayCalib = ADMIN_IDS.includes(uid) || String((await staffRow(uid))?.perms ?? "").split(",").includes(CALIB_PERM);
  const list = papers.filter((p) => !p.graded_at && !held.has(p.id) && (p.grader_id === uid || (!p.grader_id && scope.can(p) && (mayCalib || !calib.has(p.id)))));
  // امتحان «🛑 يوقف من يوصل حصته»: المصحح اللي وصل حصته بذاك اليوم ما تطلعله أوراق جديدة منه (اللي ماسكها تبقى)
  const stop = new Set(await quotaStop());
  if (!stop.size || ADMIN_IDS.includes(uid)) return list;
  const full = new Map<string, boolean>();
  const out: Row[] = [];
  for (const p of list) {
    if (p.grader_id === uid || !stop.has(p.exam_id)) { out.push(p); continue; }
    const key = `${dayOf(p)}|${p.exam_id}`;
    if (!full.has(key)) { const e = (await dayQuotas(dayOf(p), papers)).get(uid)?.exams.get(p.exam_id); full.set(key, !!e && e.done >= e.target); }
    if (!full.get(key)) out.push(p);
  }
  return out;
}
/** الامتحانات اللي بيها أوراق تنتظر: المصحح يختار امتحان، مو طالب */
async function examGroups(waiting: Row[]) {
  const exams = new Map((await find("bank_exams")).map((e) => [e.id, e]));
  const general = new Set((await find("schedules", { mode: "general" })).map((s) => s.user_id));
  // الجدول العام والخاص كل واحد بروحه، وداخلهم حسب الموضوع حتى يصحح طلاب الموضوع سوا.
  // الترتيب: الموضوع اللي بيه أقدم ورقة مسلمة أول (مثل الاختياري اللي ينقدم بأي وقت)، حتى ما تتأخر ورقة على صاحبها
  // 🧪 أوراق التجربة بتجمع لحالها (طلبه 2026-11-26: «التجريبي وحده»)، تطلع جوه «🧪 التجريب» آخر الصفحة
  const groups = new Map<string, { exam: number; general: boolean; test: boolean; title: string; chapter: string; count: number; tests: number; order: number; oldest: string }>();
  for (const p of waiting) {
    const e = exams.get(p.exam_id), gen = general.has(p.user_id), test = isTest(p), key = `${p.exam_id}|${gen}|${test}`;
    const g = groups.get(key) ?? { exam: p.exam_id, general: gen, test, title: e?.title ?? "امتحان", chapter: e?.chapter ?? "", count: 0, tests: 0, order: (e?.pos ?? 0) * 1000 + (e?.ord ?? 0), oldest: "" };
    g.count++; if (isTest(p)) g.tests++;
    const at = String(p.submitted_at ?? "");
    if (at && (!g.oldest || at < g.oldest)) g.oldest = at;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.oldest || "~").localeCompare(b.oldest || "~") || a.order - b.order);
}
/** مربع صاحب البوت: الفصول وامتحاناتها، والمصححين، والامتحانات المحددة هسه */
async function onlyData() {
  const exams = (await find("bank_exams")).sort((a, b) => String(a.slug).localeCompare(String(b.slug)) || (a.pos ?? a.ord) - (b.pos ?? b.ord));
  const ids = (await staffIds(GRADE_PERM)).filter((id) => !ADMIN_IDS.includes(id));
  const graders = await Promise.all(ids.map(async (id) => ({ id, name: await staffName(id) })));
  const rules = Object.entries(await gradeOnly()).map(([exam, r]) => ({ exam: Number(exam), title: String(exams.find((e) => e.id === Number(exam))?.title ?? ""), until: r.until, names: r.ids.map((i) => graders.find((g) => g.id === i)?.name ?? String(i)) }));
  return { exams: exams.map((e) => ({ id: e.id as number, slug: String(e.slug), chapter: String(e.chapter ?? ""), title: String(e.title ?? "") })), graders, rules, out: await outCfg() };
}
async function listData(uid: number) {
  const papers = await find("sched_items", { status: "done" }, { order: ["submitted_at"] });
  const waiting = await waitingFor(uid, papers);
  const mine = papers.filter((p) => p.graded_at && (p.grader_id === uid)).slice(-30).reverse();
  return {
    canEdit: await can(uid, EDIT_PERM),
    canCheck: await can(uid, CHECK_PERM),
    only: await isAdmin(uid) ? await onlyData() : undefined,
    // 📋 كل الأوراق اللي ما تصححت لكل موضوع، حتى الماسكها مصحح (لصاحب البوت): ما تختفي إلا لما تتصحح (طلبه 2026-12-03)
    ungraded: await isAdmin(uid) ? await ungradedByExam(papers) : undefined,
    graderNames: await isAdmin(uid) ? await Promise.all((await staffIds(GRADE_PERM)).map(async (id) => ({ id, name: await staffName(id) }))) : undefined,
    objections: await objectionPapers(uid),
    // مصححة كلها وما انرسلت (النت انقطع عند المصحح): يفتحها ويضغط حفظ
    unsent: await Promise.all((await unsentPapers(uid)).map(paperRow)),
    groups: await examGroups(waiting),
    waiting: await Promise.all(waiting.map(paperRow)), done: await Promise.all(mine.map(paperRow)),
    owner: await isAdmin(uid), hasTests: papers.some(isTest), fileToken: fileToken(uid), penText: false,
    stickers: (await find("stickers", {})).sort((a, b) => a.lo - b.lo || a.id - b.id).map((s) => ({ id: s.id, name: s.name, lo: s.lo, hi: s.hi })),
    today: papers.filter((p) => p.grader_id === uid && String(p.graded_at ?? "").startsWith(stamp().slice(0, 10))).length,
    // 🎯 حصته اليوم: شگد لازم يصحح من أوراق اليوم وشگد صحح
    quota: await (async () => { const q = (await dayQuotas(stamp().slice(0, 10), papers)).get(uid); return q && q.target ? { target: q.target, done: q.done } : null; })(),
    quotaStop: await isAdmin(uid) ? await quotaStop() : undefined,
    contractDue: await (async () => { const C = await import("./graderContract.ts"); const c = await C.contract(); if (!c.v || await isAdmin(uid)) return false; return !(await C.signedOf(uid))?.current; })(),
  };
}
/** 📋 الأوراق اللي ما تصححت (مو التجربة)، لكل امتحان: بيد منو، ومن متى */
async function ungradedByExam(papers: Row[]) {
  const left = papers.filter((p) => !p.graded_at && Number(p.user_id) > 0);
  const byExam = new Map<number, Row[]>();
  for (const p of left) byExam.set(Number(p.exam_id), [...(byExam.get(Number(p.exam_id)) ?? []), p]);
  const out = [];
  for (const [exam, list] of byExam) {
    const e = await one("bank_exams", { id: exam });
    const rows = await Promise.all(list.sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at))).map(async (p) => ({
      id: Number(p.id), name: String((await student(p.user_id))?.name ?? `#${p.user_id}`), submitted: String(p.submitted_at ?? "").slice(0, 16),
      grader: p.grader_id ? (p.grader_id === AI_GRADER ? "🤖 نظام التصحيح AI" : p.grader_id === QUSAY_GRADER ? "🧠 تصحيح قصي" : await staffName(Number(p.grader_id))) : "",
      graderId: Number(p.grader_id) || 0,
    })));
    out.push({ exam, title: String(e?.title ?? "امتحان"), chapter: String(e?.chapter ?? ""), count: rows.length, held: rows.filter((x) => x.grader).length, oldest: rows[0]?.submitted ?? "", rows });
  }
  return out.sort((a, b) => a.oldest.localeCompare(b.oldest));
}
/** ↪️ صاحب البوت يحوّل ورقة ما تصححت لمصحح بالاسم، لو يرجّعها للكل (grader 0). درجاتها اللي انحطت تبقى */
async function assignPaper(uid: number, id: unknown, grader: unknown) {
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  const it = await one("sched_items", { id: Number(id) });
  need(it && it.status === "done", "الورقة غير موجودة");
  need(!it!.graded_at, "هذي الورقة مصححة");
  const to = Number(grader) || 0;
  if (to) need((await staffIds(GRADE_PERM)).includes(to), "هذا مو مصحح");
  await update("sched_items", { id: it!.id }, { grader_id: to || null });
  const v = await paperRow(it!);
  if (to) await send(to, `↪️ <b>قصي العميري حوّللك ورقة</b>
الطالب: ${esc(v.name)}
الامتحان: ${esc(v.title)}`, { kb: [[{ text: "✍️ افتح التصحيح", web_app: { url: adminPageLink("grade") } }]] }).catch(() => undefined);
  return to ? `↪️ انحولت الورقة لـ${await staffName(to)}` : "↩️ رجعت الورقة لكل المصححين";
}
/** الأوراق اللي عليها اعتراض ينتظر رد هذا المصحح */
async function objectionPapers(uid: number) {
  const ids = new Set((await find("objections", { status: "open" })).map((o) => o.item_id as number));
  const out = [];
  for (const id of ids) {
    const it = await one("sched_items", { id });
    if (!it || !await canHandle(uid, it)) continue;
    const qs = (await humanObjections(it)).map((o) => o.q as number);
    if (qs.length) out.push({ ...await paperRow(it), qs: qs.sort((a, b) => a - b) });
  }
  return out;
}
// اعتراض على سؤال صححه نظام التصحيح AI: يراجعه هو. إذا ما گدر مرتين، يرجع لصاحب البوت
const objTriesKey = (oid: number) => `ai_obj_try_${oid}`;
const OBJ_TRIES = 2;
/** ورقة صححها «تصحيح قصي» والأستاذ مختار إنه هو يراجع اعتراضاتها أول (طلبه 2026-11-22) */
const qusayReviews = async (it: Row) => it.grader_id === QUSAY_GRADER && (await qgSettings()).obj === "qusay";
/** الاعتراضات اللي يرد عليها إنسان: على أسئلة المصحح، أو أسئلة الذكاء اللي ما گدر يراجعها */
async function humanObjections(it: Row) {
  const ai = await aiQuestions(it);
  const qusay = await qusayReviews(it);
  const out: Row[] = [];
  for (const o of await openObjections(it.id)) if (o.reopened || !(qusay || ai.has(o.q)) || (Number(await kvGet(objTriesKey(o.id))) || 0) >= OBJ_TRIES) out.push(o);
  return out;
}
/** دكة المؤقت: نظام التصحيح AI يراجع الاعتراضات على أسئلته ويرد على الطالب */
export async function aiObjectionsTick(limit = 4) {
  const byItem = new Map<number, Row[]>();
  for (const o of await find("objections", { status: "open" }, { order: ["id"] })) {
    if (o.reopened || (Number(await kvGet(objTriesKey(o.id))) || 0) >= OBJ_TRIES) continue;
    byItem.set(o.item_id, [...byItem.get(o.item_id) ?? [], o]);
  }
  let done = 0;
  for (const [id, objs] of byItem) {
    if (done >= limit) break;
    const it = await one("sched_items", { id });
    if (!it?.graded_at) continue;
    const ai = await aiQuestions(it);
    // «تصحيح قصي» يراجع كل اعتراضات أوراقه، ونظام التصحيح AI أسئلته بس
    const qusay = await qusayReviews(it);
    const mine = objs.filter((o) => qusay || ai.has(o.q));
    if (!mine.length) continue;
    const lines: string[] = [];
    let accepted = 0;
    for (const o of mine) {
      try {
        const r = qusay ? await qusayJudgeObjection(it, o.q, String(o.text ?? ""), Number(o.old_mark ?? 0)) : await aiJudgeObjection(it, o.q, String(o.text ?? ""), Number(o.old_mark ?? 0));
        const by = qusay ? QUSAY_GRADER : AI_GRADER;
        if (r.accept) {
          await put("question_marks", { item_id: it.id, q: o.q, mark: r.mark });
          await update("objections", { id: o.id }, { status: "accepted", new_mark: r.mark, reason: r.reason || null, decided_at: stamp(), decided_by: by });
          lines.push(`✅ السؤال ${o.q}: انقبل اعتراضك، صارت درجته <b>${r.mark}</b> بدل ${o.old_mark}${r.reason ? `\n${esc(plainMath(r.reason))}` : ""}`);
          accepted++;
        } else {
          await update("objections", { id: o.id }, { status: "rejected", new_mark: o.old_mark, reason: r.reason || null, decided_at: stamp(), decided_by: by });
          lines.push(`❌ السؤال ${o.q}: انرفض اعتراضك وبقت درجته ${o.old_mark}${r.reason ? `\nالسبب: ${esc(plainMath(r.reason))}` : ""}`);
        }
        done++;
      } catch (e) {
        console.error("ai objection", o.id, e);
        const tries = (Number(await kvGet(objTriesKey(o.id))) || 0) + 1;
        await kvSet(objTriesKey(o.id), String(tries));
        if (tries >= OBJ_TRIES) for (const a of ADMIN_IDS) await send(a, `👤 <b>لصاحب البوت بس، ما توصل للطالب</b>\n⚠️ ${qusay ? "«تصحيح قصي»" : "نظام التصحيح AI"} ما گدر يراجع اعتراض السؤال ${o.q} على ورقة ${await nameOf(it)}، فصار ينتظرك بـ ✋ الاعتراضات.`);
      }
    }
    if (!lines.length) continue;
    const total = await itemTotal(it);
    await update("sched_items", { id: it.id }, { total });
    const view = await paperRow(it);
    await send(it.user_id, `${qusay ? "✋ <b>رد على اعتراضك</b>" : "🤖 <b>رد نظام التصحيح AI على اعتراضك</b>"}\nامتحان: ${esc(view.title)}\n\n${lines.join("\n\n")}\n\nدرجتك${accepted ? " الجديدة" : ""}: <b>${total}</b> من 100`, { extra: { protect_content: true } });
    const g = accepted ? await guardianOf(it.user_id) : null;
    if (g) {
      await send(g.guardian_id, `📝 <b>تعديل درجة بعد اعتراض</b>\nدرجة الطالب <b>${esc(view.name)}</b> في امتحان <b>${esc(view.title)}</b> صارت <b>${total}</b> من 100.`, { kb: seenButton(it.id), extra: { protect_content: true } });
      await guardianSent(it.user_id, g.guardian_id, it.id);
    }
    await logActivity(it.user_id, `${qusay ? "🧠 تصحيح قصي" : "🤖 نظام التصحيح AI"} رد على اعتراضه بامتحان ${view.title}: ${accepted} انقبل. الدرجة ${total}`);
  }
  return { done };
}
export const objectionsWaiting = async (uid: number) => (await objectionPapers(uid)).length;
/** «✏️ صلّح» من صفحة «تصحيح قصي» على ورقة وصلت درجتها (طلب الأستاذ 2026-11-23): الدرجة الرسمية تتغير،
 *  ويوصل للطالب وولي أمره مثل الاعتراض المقبول. نفس الدرجة: ما يصير شي */
export async function ownerFixMark(itemId: number, q: number, mark: number) {
  const it = await one("sched_items", { id: itemId });
  if (!it) return null;
  const row = await one("question_marks", { item_id: itemId, q });
  const old = row ? Number(row.mark) : null;
  if (old === mark) return null;
  await put("question_marks", { item_id: itemId, q, mark });
  const total = await itemTotal(it);
  await update("sched_items", { id: itemId }, { total });
  if (isTest(it)) return { total, old };
  const view = await paperRow(it);
  const g = await guardianOf(it.user_id);
  if (g) {
    await send(g.guardian_id, `📝 <b>تعديل درجة</b>
الأستاذ راجع ورقة الطالب <b>${esc(view.name)}</b> في امتحان <b>${esc(view.title)}</b>، وصارت درجته <b>${total}</b> من 100.`, { kb: seenButton(it.id), extra: { protect_content: true } });
    await guardianSent(it.user_id, g.guardian_id, it.id);
  }
  // الطالب: الدرجة الجديدة توصله ورا ما ولي أمره يستلمها
  if (await paperWaits(it.user_id, it.id)) { await send(it.user_id, editWaitText(esc(view.title))); await holdForStudent(it.user_id, { id: it.id, kind: "edit" }); }
  else await send(it.user_id, `✏️ <b>الأستاذ راجع ورقتك</b>
امتحان: ${esc(view.title)}

السؤال ${q}: صارت درجته <b>${mark}</b>${old !== null ? ` بدل ${old}` : ""}

درجتك الجديدة: <b>${total}</b> من 100`, { extra: { protect_content: true } });
  await logActivity(it.user_id, `✏️ الأستاذ صلّح درجة السؤال ${q} بامتحان ${view.title}: ${old ?? "—"} ← ${mark}. الدرجة ${total}`);
  return { total, old };
}
/** معلومات هدر الورقة المصححة: الفصل والمنهج */
async function headerInfo(it: Row) {
  const e = await one("bank_exams", { id: it.exam_id });
  const st = await student(it.user_id);
  // الهدر الإنجليزي يكتب العنوان الإنجليزي
  return { slug: e?.slug ?? "", info: st?.curr === "إنجليزي" ? String(e?.title_en || e?.info || "") : e?.info ?? "", lang: st?.curr === "إنجليزي" ? "en" : "ar", sid: it.user_id };
}
async function paperView(it: Row, withObj = false, editing = false) {
  // كل الطلبات سوا بدل وحدة ورا وحدة، حتى الورقة تنفتح أسرع
  const [qs, answers, markRows, objs, v, part, inkRows, errors, voices, ai, st, row, header, exam] = await Promise.all([
    find("bank_questions", { version_id: it.version_id }, { order: ["n"] }),
    find("exam_answers", { item_id: it.id }, { order: ["id"] }),
    find("question_marks", { item_id: it.id }),
    // بالاعتراض: الدرجة اللي غيرها المصحح تبين، وما تنحفظ بالورقة لحد ما يحفظ الرد
    withObj ? humanObjections(it) : Promise.resolve([] as Row[]),
    one("bank_versions", { id: it.version_id }),
    aiPartialOf(it.id),
    find("paper_ink", { item_id: it.id }),
    errorsOf(it.exam_id), voicesOf(it), aiResultOf(it.id), student(it.user_id), paperRow(it), headerInfo(it),
    one("bank_exams", { id: it.exam_id }),
  ]);
  const marks = new Map(markRows.map((m) => [m.q, m.mark]));
  for (const o of objs) if (o.new_mark !== null) marks.set(o.q, o.new_mark);
  const ink: Record<number, string> = {};
  for (const r of inkRows) ink[r.page] = r.ink;
  const answered = answeredOf(answers);
  return {
    ink, errors, ...voices, ai, inPerson: st?.exam === "حضوري",
    // 📝 ملاحظات قصي العميري لهذا الامتحان (صفحة «ملاحظات التصحيح»)، اللي اختار توصل للمصححين
    gnotes: (await (await import("./gradeNotes.ts")).graderNotes(Number(it.exam_id))).map(({ id, text, audio, images }) => ({ id, text, audio, images })),
    objections: objs.sort((a, b) => a.q - b.q).map((o) => ({ q: o.q, text: o.text ?? "", voice: o.voice ?? null, old: o.old_mark, ...(o.reopened ? { was: o.new_mark !== null && o.new_mark !== o.old_mark ? "accepted" : "rejected", reason: o.reason ?? "" } : {}) })),
    ...row, answerPdf: v?.answer_pdf ?? null, ...header,
    whole: answers.filter((a) => !a.q).map((a) => a.file),
    // byAi: صححه نظام التصحيح AI، فالمصحح ما يغيره (يصحح بس الأسئلة اللي حوّلها)
    questions: qs.map((q) => ({ n: q.n, max: q.max_mark, image: q.q_file, answers: answers.filter((a) => a.q === q.n).map((a) => a.file), mark: marks.get(q.n) ?? null, answered: answered(q.n), byAi: !editing && !!part && !part.includes(q.n) })), editing,
    answerOnly: answerOnlyOf(exam),
  };
}
/** جاوب على السؤال؟ بس إذا الأجوبة صور لكل سؤال؛ إذا الورقة كاملة (حضوري) ما نعرف */
const answeredOf = (answers: Row[]) => (n: number) => (answers.some((a) => !a.q) ? undefined : answers.some((a) => a.q === n));
/** مجموع الورقة من درجاتها المحفوظة، ويا قاعدة «أجب عن K أسئلة» */
export async function itemTotal(it: Row) {
  const qs = await find("bank_questions", { version_id: it.version_id }, { order: ["n"] });
  const answered = answeredOf(await find("exam_answers", { item_id: it.id }));
  const marks = new Map((await find("question_marks", { item_id: it.id })).map((m) => [m.q, m.mark]));
  const mq: MarkQ[] = qs.map((q) => ({ n: q.n, mark: marks.get(q.n) ?? null, answered: answered(q.n) }));
  return paperTotal(mq, answerOnlyOf(await one("bank_exams", { id: it.exam_id })));
}
const voicesOf = async (it: Row) => ({ voices: (await examVoices(it.exam_id)).map(({ id, name, ref }) => ({ id, name, ref })), myVoices: (await paperVoices(it.id)).map((v) => ({ name: v.name, ref: v.ref })) });
/** الورقة لازم تكون لهذا المصحح، حتى ما يكتب اثنين على نفس الورقة */
async function myPaper(uid: number, raw: unknown) {
  const it = await one("sched_items", { id: Number(raw) });
  need(it?.status === "done", "الورقة غير موجودة");
  need(it!.grader_id === uid, "هذي الورقة أخذها مصحح ثاني", 409);
  return it!;
}
// تعديل ورقة مصححة: صاحب الصلاحية يفتحها، وتبقى مفتوحة إله لحد ما يحفظها
const EDIT_PERM = "editgrade";
/** فحص المصححين: صاحب البوت أو اللي عنده هاي الصلاحية يشوف أوراق كل مصحح ويقلب بيها عشوائي */
export const CHECK_PERM = "gcheck";
const checkedKey = (g: number) => `gcheck_${g}`;
async function checkedOf(g: number): Promise<Set<number>> {
  try { const j = JSON.parse(await kvGet(checkedKey(g)) ?? "[]"); return new Set(Array.isArray(j) ? j.map(Number) : []); } catch { return new Set(); }
}
const avgOf = (ps: Row[]) => (ps.length ? Math.round(ps.reduce((t, p) => t + (Number(p.total) || 0), 0) / ps.length) : null);
/** المصححين وكم ورقة صحح كل واحد، وإذا اختار مصحح: مواضيعه ويا معدله ومعدل باقي المصححين بنفس الموضوع */
export async function checkData(rawGrader?: unknown) {
  const graded = (await find("sched_items", { status: "done" })).filter((p) => p.graded_at && !isTest(p));
  const gOf = (p: Row) => Number(p.grader_id) || 0;
  const by = new Map<number, Row[]>();
  for (const p of graded) { const g = gOf(p); if (!by.has(g)) by.set(g, []); by.get(g)!.push(p); }
  const graders = await Promise.all([...by].map(async ([g, ps]) => {
    const seen = await checkedOf(g);
    return { id: g, name: g ? await staffName(g) : "بدون مصحح", count: ps.length, checked: ps.filter((p) => seen.has(p.id)).length, last: ps.map((p) => String(p.graded_at)).sort().at(-1) ?? "" };
  }));
  graders.sort((a, b) => b.count - a.count);
  const grader = rawGrader === undefined || rawGrader === null || rawGrader === "" ? null : Number(rawGrader);
  let topics: Row[] | null = null;
  if (grader !== null && by.has(grader)) {
    const seen = await checkedOf(grader);
    const exams = new Map((await find("bank_exams")).map((e) => [e.id, e]));
    const per = new Map<number, Row[]>();
    for (const p of by.get(grader)!) { if (!per.has(p.exam_id)) per.set(p.exam_id, []); per.get(p.exam_id)!.push(p); }
    topics = [...per].map(([exam, ps]) => ({
      exam, title: String(exams.get(exam)?.title ?? "امتحان"), chapter: String(exams.get(exam)?.chapter ?? ""), count: ps.length,
      checked: ps.filter((p) => seen.has(p.id)).length, avg: avgOf(ps), others: avgOf(graded.filter((p) => p.exam_id === exam && gOf(p) !== grader)),
    })).sort((a, b) => a.chapter.localeCompare(b.chapter) || a.title.localeCompare(b.title));
  }
  return { graders, grader: grader !== null && by.has(grader) ? grader : null, name: grader !== null ? graders.find((g) => g.id === grader)?.name ?? "" : "", topics };
}
/** ورقة عشوائية من أوراق هذا المصحح (وهذا الموضوع إذا اختاره)، من اللي بعده ما شافها. تنحسب إنه شافها */
export async function checkRandom(rawGrader: unknown, rawExam: unknown) {
  const grader = Number(rawGrader) || 0, exam = Number(rawExam) || 0;
  const ps = (await find("sched_items", { status: "done" })).filter((p) => p.graded_at && !isTest(p) && (Number(p.grader_id) || 0) === grader && (!exam || p.exam_id === exam));
  need(ps.length, "ماكو أوراق صححها هذا المصحح هنا");
  const seen = await checkedOf(grader);
  const fresh = ps.filter((p) => !seen.has(p.id));
  const pool = fresh.length ? fresh : ps;
  const it = pool[Math.floor(Math.random() * pool.length)];
  seen.add(it.id);
  await kvSet(checkedKey(grader), JSON.stringify([...seen].slice(-3000)));
  return { it, again: !fresh.length };
}
const editKey = (item: number) => `grade_edit_${item}`;
const isEditing = async (uid: number, item: number) => Number(await kvGet(editKey(item))) === uid && await can(uid, EDIT_PERM);
/** ورقة يشتغل عليها: قبل الدرجة لازم تكون لهذا المصحح، وبعدها بس إذا عليها اعتراض ينتظر وهو يگدر يرد عليه */
async function workPaper(uid: number, raw: unknown) {
  const it = await one("sched_items", { id: Number(raw) });
  need(it?.status === "done", "الورقة غير موجودة");
  if (it!.graded_at) {
    if (await isEditing(uid, it!.id)) return { it: it!, obj: false };
    need((await humanObjections(it!)).length, "الورقة مخلصة");
    need(await canHandle(uid, it!), "ما عندك صلاحية على هذي الورقة", 403);
    return { it: it!, obj: true };
  }
  if (await isEditing(uid, it!.id)) return { it: it!, obj: false };   // ورقة ذكاء محجوزة تنتظر المراجعة
  need(it!.grader_id === uid, "هذي الورقة أخذها مصحح ثاني", 409);
  return { it: it!, obj: false };
}
// ✏️ التعديل من «🗂 مراجعة تصحيح الذكاء» (طلبه 2026-11-27): كل شي ينحفظ بصمت، وما يوصل للطالب إلا من يدوس «📤 دز للطلاب» بالمجموعة
const quietKey = (item: number) => `grade_quiet_${item}`;
const PENDING = "ai_review_notify";
/** أوراق انعدلت بصمت وتنتظر «📤 دز للطلاب»: رقم الورقة ← درجتها قبل أول تعديل */
export async function pendingEdits(): Promise<Record<string, number>> {
  try { const v = JSON.parse((await kvGet(PENDING)) ?? "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
/** ورقة انعدلت بصمت: تنحفظ درجتها قبل أول تعديل (إذا بعدها ما انحفظت) */
export async function notePending(id: number, before: number) {
  const p = await pendingEdits();
  if (p[String(id)] !== undefined) return;
  p[String(id)] = before;
  await kvSet(PENDING, JSON.stringify(p));
}
/** «تعديل درجة» للطالب وولي أمره (نفس رسالة التعديل العادي) */
export async function notifyEdit(it: Row, old: number) {
  const view = await paperView(it);
  const total = Number(it.total);
  if (total === old) return false;
  const text = `✏️ <b>تعديل درجة</b>
امتحان: <b>${esc(view.title)}</b>
درجتك صارت <b>${total}</b> من 100 (كانت ${old}).`;
  if (await paperWaits(it.user_id, it.id)) { await send(it.user_id, editWaitText(esc(view.title))); await holdForStudent(it.user_id, { id: it.id, kind: "edit" }); }
  else await send(it.user_id, text);
  const g = await guardianOf(it.user_id);
  if (g) await send(g.guardian_id, `✏️ <b>تعديل درجة</b>
درجة الطالب <b>${esc(String(view.name))}</b> في امتحان <b>${esc(view.title)}</b> صارت <b>${total}</b> من 100.`);
  try { await runCheckpoints(it.user_id); await (await import("./accel.ts")).runAccel(it.user_id); } catch (e) { console.error(e); }
  return true;
}
/** «📤 دز للطلاب»: التعديلات الصامتة لهاي الأوراق توصل هسه. يرجع شگد وصل */
export async function sendPendingEdits(ids: number[]) {
  const p = await pendingEdits();
  let n = 0;
  for (const id of ids) {
    if (p[String(id)] === undefined) continue;
    const it = await one("sched_items", { id });
    const old = Number(p[String(id)]);
    delete p[String(id)];
    if (it?.graded_at && await notifyEdit(it, old).catch((e) => { console.error(e); return false; })) n++;
  }
  await kvSet(PENDING, JSON.stringify(p));
  return n;
}
/** أوراق تجربة بدون طلاب حقيقيين: الجواب صورة السؤال نفسه، حتى تنجرب الشاشة وما توصل رسالة لأحد */
/** طلاب تجربة: 3 طلاب، لكل واحد ورقة مسلمة بكل امتحان جاهز (جوابها الحل النموذجي).
 *  مثل الطلاب الحقيقيين: صاحب البوت يفتح صفحتهم ويعترض كأنه الطالب. أرقامهم سالبة، فما توصلهم رسائل وما تنحسب بالأجور */
export const TEST_STUDENTS = 3;
const TEST_EXAMS = 8;
export async function makeTests() {
  await deleteTests();
  const versions = (await find("bank_versions", { kind: "mandatory", ok: 1 })).sort((x, y) => (y.answer_pdf ? 1 : 0) - (x.answer_pdf ? 1 : 0));
  const picked: Row[] = [];
  for (const v of versions) {
    if (picked.length >= TEST_EXAMS || picked.some((x) => x.exam_id === v.exam_id)) continue;
    const qs = await find("bank_questions", { version_id: v.id });
    if (qs.length && qs.every((q) => q.q_file)) picked.push(v);
  }
  if (!picked.length) return 0;
  let papers = 0;
  for (let k = 1; k <= TEST_STUDENTS; k++) {
    const uid = -k;
    await put("students", { user_id: uid, name: `طالب تجربة ${k}`, curr: "عربي", grade: "السادس العلمي", gov: "بغداد", area: "تجربة", phone1: "", phone2: "", exam: "إلكتروني", created: stamp() });
    for (const v of picked) {
      const id = await insert("sched_items", { user_id: uid, exam_id: v.exam_id, at: stamp(), status: "done", version_id: v.id, started_at: stamp(), submitted_at: stamp() });
      if (v.answer_pdf) await insert("exam_answers", { item_id: id, q: 0, file: v.answer_pdf, created: stamp() });
      else for (const q of await find("bank_questions", { version_id: v.id }, { order: ["n"] })) await insert("exam_answers", { item_id: id, q: q.n, file: q.q_file, created: stamp() });
      papers++;
    }
  }
  return papers;
}
/** ورقة تجربة من صور حقيقية: صاحب البوت يرفع جواب كل سؤال لطالب تجربة، ويختار منو يصححها:
 *  «ai» ياخذها نظام التصحيح AI (إذا الموضوع مأشر وخطواته جاهزة)، و«me» تروح لصاحب البوت نفسه وما يمسها نظام التصحيح،
 *  و«qusay» ياخذها «🧠 تصحيح قصي» ويصححها طبيعي (درجتها توصل لطالب التجربة، يعني لصاحب البوت) */
export async function addTestPaper(owner: number, sid: number, vid: number, byQ: Map<number, Buffer[]>, who: "ai" | "me" | "qusay") {
  need(sid < 0 && await student(sid), "اختار طالب تجربة");
  const v = await one("bank_versions", { id: vid });
  need(v, "اختار الامتحان");
  const qs = await find("bank_questions", { version_id: vid }, { order: ["n"] });
  need(qs.length, "هذا النموذج ما بيه أسئلة");
  need([...byQ.values()].some((x) => x.length), "ارفع صورة جواب سؤال واحد على الأقل");
  for (const n of byQ.keys()) need(qs.some((q) => q.n === n), `السؤال ${n} مو بهذا النموذج`);
  // ورقته القديمة بنفس الامتحان تنشال، حتى تبقى ورقة وحدة
  for (const old of await find("sched_items", { user_id: sid, exam_id: v!.exam_id })) {
    for (const t of ["exam_answers", "question_marks", "paper_ink", "objections"]) await remove(t, { item_id: old.id });
    await remove("sched_items", { id: old.id });
  }
  // «uploading» لحد ما تنرفع كل الصور: قبلها نظام التصحيح چان ياخذها فاضية ويعطي صفر
  const id = await insert("sched_items", { user_id: sid, exam_id: v!.exam_id, at: stamp(), status: "uploading", version_id: vid, started_at: stamp(), submitted_at: stamp(), grader_id: who === "me" ? owner : who === "qusay" ? QUSAY_GRADER : AI_GRADER });
  for (const [n, pics] of byQ) for (const [i, b] of pics.entries()) {
    const ref = `test_papers/${id}/q${n}_${i + 1}_${Date.now()}.jpg`;
    await files().write(ref, b, "image/jpeg");
    await insert("exam_answers", { item_id: id, q: n, file: ref, created: stamp() });
  }
  await update("sched_items", { id }, { status: "done" });
  return id;
}
/** يزيد طالب تجربة واحد بالرقم الجاي، بدون ما يمس الباقين. الرقم 7 ما ينستخدم لأن -7 رقم نظام التصحيح AI */
/** curr: منهجه (طلب الأستاذ 2026-11-23: «قلي منهج عربي لو إنجليزي حتى يفرق»)، فتفصيل ورقته يطلع بلغته */
export async function addTestStudent(curr = "عربي") {
  const used = (await find("students")).filter((x) => x.user_id < 0).map((x) => -x.user_id as number);
  need(used.length < 30, "وصلت 30 طالب تجربة");
  let k = 1;
  while (used.includes(k) || k === 7) k++;
  await put("students", { user_id: -k, name: `طالب تجربة ${k}`, curr: curr === "إنجليزي" ? "إنجليزي" : "عربي", grade: "السادس العلمي", gov: "بغداد", area: "تجربة", phone1: "", phone2: "", exam: "إلكتروني", created: stamp() });
  return k;
}
/** «📚 اعطيه فصل»: طالب التجربة يصير مشتري الفصل (بدون طلب)، حتى صاحب البوت يجرب الجدول الخاص بصفحته */
export async function giveTestChapter(sid: number, chapter: string) {
  need(sid < 0 && await student(sid), "اختار طالب تجربة");
  need(chapter && (await find("bank_exams")).some((e) => e.chapter === chapter), "اختار الفصل");
  // طالب التجربة يصير مشتري هذا الفصل بس، مثل طالب حقيقي اشترى فصل واحد
  await remove("exam_access", { user_id: sid });
  await put("exam_access", { user_id: sid, chapter, order_id: null, created: stamp() });
}
/** «🎫 طالب حضوري تجريبي»: طالب حضوري بالمركز المختار، وامتحان اليوم ينتظر حضوره، حتى تنجرب قراءة الحضور والليبل.
 *  نفس الطالب للمركز يرجع ينستعمل، وورقته القديمة بنفس الامتحان تنشال. يرجع رقمه اللي ينكتب بصفحة الحضوري */
export async function startInPersonTest(centerId: number, vid: number, late = false) {
  need(await one("centers", { id: centerId }), "اختار المركز");
  const v = await one("bank_versions", { id: vid });
  need(v, "اختار الامتحان");
  const had = (await find("students")).find((x) => x.user_id < 0 && x.exam === "حضوري" && x.center_id === centerId);
  const k = had ? -had.user_id as number : await addTestStudent();
  if (!had) await update("students", { user_id: -k }, { exam: "حضوري", center_id: centerId, name: `طالب حضوري تجريبي ${k}` });
  for (const old of await find("sched_items", { user_id: -k, exam_id: v!.exam_id })) {
    for (const t of ["exam_answers", "question_marks", "paper_ink", "objections"]) await remove(t, { item_id: old.id });
    await remove("sched_items", { id: old.id });
  }
  // مشتري الفصل، حتى امتحان الجلسة يقبله
  const e = await one("bank_exams", { id: v!.exam_id });
  await put("exam_access", { user_id: -k, chapter: e?.chapter ?? "", order_id: null, created: stamp() });
  await insert("sched_items", { user_id: -k, exam_id: v!.exam_id, at: late ? addMinutes(stamp(), 180) : stamp(), status: "waiting", version_id: vid, notified: "test" });
  return k;
}
/** «👥 4 طلاب حضوريين»: أربع طلاب تجربة بالمركز، كل واحد بحالة: بوقته، بوقته، بغير وقته، وما عنده امتحان اليوم.
 *  كل طالب إله كود حضور ثابت، فتقراه كاميرا الحضور وتشوف شنو يصير. نفس الطلاب يرجعون ينستعملون إذا انعاد */
export const SET_KINDS = ["now", "now", "late", "none"] as const;
export async function makeInPersonSet(centerId: number, vid: number) {
  need(await one("centers", { id: centerId }), "اختار المركز");
  const v = await one("bank_versions", { id: vid });
  need(v, "اختار الامتحان");
  const mine = (await find("students")).filter((x) => x.user_id < 0 && x.exam === "حضوري" && x.center_id === centerId).map((x) => -x.user_id as number).sort((a, b) => a - b);
  const out: { k: number; kind: (typeof SET_KINDS)[number] }[] = [];
  for (const [i, kind] of SET_KINDS.entries()) {
    let k = mine[i];
    if (!k) { k = await addTestStudent(); await update("students", { user_id: -k }, { exam: "حضوري", center_id: centerId, name: `طالب حضوري تجريبي ${k}` }); }
    for (const old of await find("sched_items", { user_id: -k, exam_id: v!.exam_id })) {
      for (const t of ["exam_answers", "question_marks", "paper_ink", "objections"]) await remove(t, { item_id: old.id });
      await remove("sched_items", { id: old.id });
    }
    // الثلاثة الأولين مشترين الفصل، والرابع غير مشترك
    const e = await one("bank_exams", { id: v!.exam_id });
    if (kind !== "none") await put("exam_access", { user_id: -k, chapter: e?.chapter ?? "", order_id: null, created: stamp() });
    else await remove("exam_access", { user_id: -k, chapter: e?.chapter ?? "" });
    if (kind !== "none") await insert("sched_items", { user_id: -k, exam_id: v!.exam_id, at: kind === "late" ? addMinutes(stamp(), 180) : stamp(), status: "waiting", version_id: vid, notified: "test" });
    out.push({ k, kind });
  }
  return out;
}
/** 🎫 طالب حضوري تجريبي من النوع اللي يختاره (طلبه 2026-11-28: «أنا أصنع»): كل دوسة طالب جديد.
 *  now: امتحانه هسه، late: جاي بغير وقته (موعده بعد 3 ساعات)، none: غير مشترك بالفصل */
export async function makeInPersonOne(centerId: number, vid: number, kind: "now" | "late" | "none" | "ipad") {
  need(await one("centers", { id: centerId }), "اختار المركز");
  const v = await one("bank_versions", { id: vid });
  need(v, "اختار الامتحان");
  need(["now", "late", "none", "ipad"].includes(kind), "اختار نوع الطالب");
  // 📱 يمتحن بالآيباد: لازم مركزه ما مفتوحله التصوير بالتلفون (وإلا يصور جوابه بدل الآيباد)
  if (kind === "ipad") need(!(await (await import("./inPerson.ts")).centerCfg(centerId)).photos, "هذا المركز مفتوحله التصوير بالتلفون، فطلابه ما يمتحنون بالآيباد. اختار مركز ثاني");
  const k = await addTestStudent();
  await update("students", { user_id: -k }, { exam: "حضوري", center_id: centerId, name: `طالب حضوري تجريبي ${k}` });
  const e = await one("bank_exams", { id: v!.exam_id });
  if (kind !== "none") {
    await put("exam_access", { user_id: -k, chapter: e?.chapter ?? "", order_id: null, created: stamp() });
    await insert("sched_items", { user_id: -k, exam_id: v!.exam_id, at: kind === "late" ? addMinutes(stamp(), 180) : stamp(), status: "waiting", version_id: vid, notified: "test" });
  }
  if (kind === "ipad") await (await import("./inPerson.ts")).setIpadExam(-k, true);
  return k;
}
/** 🗑 يمسح طلاب التجربة الحضوريين (طلبه 2026-11-28: «كل ما أفوت أصنع طلاب جديدة»): بكل المراكز، لو بمركز وحد.
 *  طلاب التجربة الإلكترونيين (أوراق مراجعة الذكاء وغيرها) ما ينمسون. يرجع كم طالب انمسح */
export async function clearInPersonTests(centerId = 0) {
  let n = 0;
  for (const s of (await find("students")).filter((x) => x.user_id < 0 && x.exam === "حضوري" && (!centerId || x.center_id === centerId))) {
    const sid = Number(s.user_id);
    for (const it of await find("sched_items", { user_id: sid })) {
      for (const t of ["exam_answers", "question_marks", "paper_ink", "objections"]) await remove(t, { item_id: it.id });
      await remove("sched_items", { id: it.id });
    }
    await remove("exam_access", { user_id: sid });
    await (await import("./inPerson.ts")).setIpadExam(sid, false).catch(() => undefined);
    await remove("students", { user_id: sid });
    n++;
  }
  return n;
}
/** طلاب التجربة الحضوريين بهذا المركز، وحالة كل واحد ويا هذا الامتحان */
export async function inPersonTests(centerId: number, vid: number) {
  const v = await one("bank_versions", { id: vid });
  const e = v ? await one("bank_exams", { id: v.exam_id }) : null;
  const out: { k: number; kind: "now" | "late" | "none" | "ipad" | "other" }[] = [];
  const { ipadExam } = await import("./inPerson.ts");
  for (const s of (await find("students")).filter((x) => x.user_id < 0 && x.exam === "حضوري" && x.center_id === centerId)) {
    const sid = Number(s.user_id);
    const access = e ? (await find("exam_access", { user_id: sid })).some((a) => a.chapter === e.chapter) : false;
    const it = v ? (await find("sched_items", { user_id: sid, exam_id: v.exam_id })).find((x) => x.status === "waiting") : null;
    const kind = !access ? "none" : !it ? "other" : String(it.at) > addMinutes(stamp(), 60) ? "late" : await ipadExam(sid) ? "ipad" : "now";
    // «امتحانه هسه» يبقى هسه: كل ما يفتح القائمة لو يسوي طالب، موعده يتجدد (وإلا الوقت يمر ويصير «بغير وقته»)
    if (it && kind !== "late" && String(it.at) < stamp()) await update("sched_items", { id: it.id }, { at: stamp() });
    out.push({ k: -sid, kind });
  }
  return out.sort((a, b) => b.k - a.k);
}
/** «📝 امتحن بنفسك»: صاحب البوت يدخل امتحان حي باسم طالب تجربة: الأسئلة، القسم، الكاميرا، التسليم، مثل الطالب بالضبط.
 *  ورقة نفس الطالب القديمة بنفس الامتحان تنشال، فيگدر يعيد التجربة */
export async function startTestExam(sid: number, vid: number) {
  need(sid < 0 && await student(sid), "اختار طالب تجربة");
  const v = await one("bank_versions", { id: vid });
  need(v, "اختار الامتحان");
  for (const old of await find("sched_items", { user_id: sid, exam_id: v!.exam_id })) {
    for (const t of ["exam_answers", "question_marks", "paper_ink", "objections"]) await remove(t, { item_id: old.id });
    await remove("sched_items", { id: old.id });
  }
  const now = stamp();
  return await insert("sched_items", { user_id: sid, exam_id: v!.exam_id, at: now, status: "started", version_id: vid, started_at: now, opened_at: now, notified: "test" });
}
export async function deleteTests() {
  for (const it of (await find("sched_items")).filter(isTest)) {
    await remove("exam_answers", { item_id: it.id });
    await remove("question_marks", { item_id: it.id });
    await remove("paper_ink", { item_id: it.id });
    await remove("objections", { item_id: it.id });
    await remove("sched_items", { id: it.id });
  }
  for (const st of (await find("students")).filter((x) => x.user_id < 0)) await remove("students", { user_id: st.user_id });
}

/** الرابط انفتح بمتصفح التلفون: يتبدل بجلسة 12 ساعة لنفس الحساب، إذا بعده عنده صلاحية التصحيح */
export async function gradeBrowserOpen(body: Row) {
  await ensure();
  const uid = await useBrowserCode(body?.code);
  need(uid !== null, "هذا الرابط انتهى أو انفتح قبل. ارجع لتليگرام ودوس «🌐 افتحها بمتصفح التلفون» مرة ثانية", 401);
  need(await can(uid!, GRADE_PERM), "ما عندك صلاحية التصحيح", 403);
  return { t: browserToken(uid!) };
}

export async function gradeAction(body: Row) {
  const uid = await authed(body?.initData, GRADE_PERM);
  const a = String(body.action ?? "");
  // «🌐 افتحها بمتصفح التلفون»: رابط لنفس الحساب، يشتغل مرة وحدة ولمدة دقيقتين
  if (a === "browserLink") return { code: await makeBrowserCode(uid) };
  let notice = "";
  let paper: Row | null = null;
  if (a === "ink") {
    // رسم القلم على صفحة وحدة: ينحفظ وحده أثناء التصحيح، فيرجع بسرعة بدون القائمة
    const { it } = await workPaper(uid, body.id);
    const page = Number(body.page);
    need(Number.isInteger(page) && page >= 0 && page < 500, "صفحة غير معروفة");
    const ink = String(body.ink ?? "");
    need(ink.length <= MAX_INK, "الرسم كبير هواية على هذي الصفحة");
    try { need(Array.isArray(JSON.parse(ink || "[]").items ?? []), "رسم غير مفهوم"); } catch { need(false, "رسم غير مفهوم"); }
    await put("paper_ink", { item_id: it.id, page, ink });
    await kvSet(touchKey(it.id), stamp());
    return { ok: true };
  }
  if (a === "penText" || a === "inkText") {
    // تحويل كتابة القلم لنص انشال (2026-11-19): كل قراية جانت بفلوس (ذكاء اصطناعي)، وصاحب البوت يريده مجاني بس
    await setPenText(uid, false);
    throw new ApiError(400, "تحويل كتابة القلم لنص انشال، الكتابة تبقى قلم");
  }
  if (a === "assign") return { ...await listData(uid), paper: null, notice: await assignPaper(uid, body.id, body.grader) };
  if (a === "saveError" || a === "delError") {
    const text = String(body.text ?? "").trim().slice(0, 300);
    need(text, "اكتب التعليق");
    const it = await one("sched_items", { id: Number(body.id) });
    need(it?.exam_id, "الورقة غير موجودة");
    const list = (await errorsOf(it!.exam_id)).filter((x) => x !== text);
    if (a === "saveError") list.unshift(text);
    await kvSet(errKey(it!.exam_id), JSON.stringify(list.slice(0, 100)));
    return { ...await listData(uid), paper: null, errors: list.slice(0, 100), notice: a === "saveError" ? "✅ انحفظ بالأخطاء الشائعة" : "" };
  }
  if (a === "voiceUse" || a === "voiceDrop") {
    const { it } = await workPaper(uid, body.id);
    if (a === "voiceUse") await useVoice(it.id, it.exam_id, body.vid); else await dropFromPaper(it.id, body.n);
    return { ok: true, ...await voicesOf(it) };
  }
  if (a === "free") {
    // فحص خفيف كل كم ثانية: الأوراق اللي بعدها فاضية (ما اتصححت وما أخذها مصحح ثاني)، حتى القائمة تشيل اللي انحجزت
    const rows = await find("sched_items", { status: "done" });
    return { free: rows.filter((p) => !p.graded_at && (!p.grader_id || p.grader_id === uid)).map((p) => p.id as number) };
  }
  if (a === "voiceDel") {
    const it = await one("sched_items", { id: Number(body.id) });
    need(it?.exam_id, "الورقة غير موجودة");
    await dropSaved(it!.exam_id, body.vid);
    return { ok: true, ...await voicesOf(it!) };
  }
  if (a === "open") {
    const it = await one("sched_items", { id: Number(body.id) });
    need(it?.status === "done", "الورقة غير موجودة");
    need(!it!.grader_id || it!.grader_id === uid, "هذي الورقة أخذها مصحح ثاني", 409);
    if (!it!.graded_at) {
      need((await waitingFor(uid, [it!])).length, "هذا الموضوع مو من مواضيعك", 403);
      need(await claimPaper(uid, it!.id), "هذي الورقة أخذها مصحح ثاني", 409);
    }
    paper = await paperView((await one("sched_items", { id: it!.id }))!);
  } else if (a === "openNext") {
    // الورقة الجاية: السيرفر يختار أول ورقة فاضية ويحجزها بنفس اللحظة، فمصححين اثنين ما ياخذون نفس الورقة
    const skip = new Set((Array.isArray(body.skip) ? body.skip : []).map(Number));
    const exam = Number(body.exam) || 0, general = body.general === true || body.general === "true" ? true : body.general === false || body.general === "false" ? false : null;
    const test = body.test === true ? true : body.test === false ? false : null;
    const gen = new Set((await find("schedules", { mode: "general" })).map((x) => x.user_id));
    const all = (await waitingFor(uid, await find("sched_items", { status: "done" }, { order: ["submitted_at"] })))
      .filter((p) => !skip.has(p.id) && (!exam || p.exam_id === exam) && (general === null || gen.has(p.user_id) === general) && (test === null || isTest(p) === test));
    // ورقة حاجزها هو من قبل أول، وبعدها الفاضيات بالترتيب
    for (const p of [...all.filter((x) => x.grader_id === uid), ...all.filter((x) => !x.grader_id)]) {
      if (!await claimPaper(uid, p.id)) continue;
      paper = await paperView((await one("sched_items", { id: p.id }))!);
      break;
    }
    if (!paper) return { paper: null, done: true, notice };
  } else if (a === "find") {
    // البحث عن طالب حتى تتعدل ورقته المصححة
    need(await can(uid, EDIT_PERM), "ما عندك صلاحية تعديل التصحيح", 403);
    const q = toLatinDigits(String(body.q ?? "").trim()).toLowerCase();
    need(q.length >= 2, "اكتب حرفين على الأقل");
    const has = (v: unknown) => v !== null && String(v).toLowerCase().includes(q);
    const students = (await find("students")).filter((s) => has(s.name) || has(s.phone1) || has(s.phone2)).slice(0, 30);
    const exams = new Map((await find("bank_exams")).map((e) => [e.id, e]));
    const models = new Map((await find("bank_versions")).map((v) => [v.id, v.model]));
    const found = [];
    for (const s of students) for (const it of (await find("sched_items", { user_id: s.user_id })).filter((i) => i.graded_at)) {
      const e = exams.get(it.exam_id);
      found.push({ id: it.id as number, name: s.name as string, title: e?.title ?? "امتحان", chapter: e?.chapter ?? "", model: models.get(it.version_id) ?? "", total: it.total as number, graded: String(it.graded_at) });
    }
    return { ...await listData(uid), paper: null, notice: found.length ? "" : "ما لگيت أوراق مصححة", found };
  } else if (a === "openEdit") {
    need(await can(uid, EDIT_PERM), "ما عندك صلاحية تعديل التصحيح", 403);
    const it = await one("sched_items", { id: Number(body.id) });
    const heldAi = !!body.quiet && it?.status === "done" && !it.graded_at && !!(await (await import("./aiReview.ts")).heldMap())[String(it.id)];
    need(it?.status === "done" && (it.graded_at || heldAi), "هذي الورقة بعدها ما اتصححت");
    await kvSet(editKey(it!.id), String(uid));
    await kvSet(quietKey(it!.id), body.quiet ? "1" : "");
    paper = await paperView(it!, false, true);
  } else if (a === "openObj") {
    const { it, obj } = await workPaper(uid, body.id);
    need(obj, "ماكو اعتراض على هذي الورقة");
    paper = await paperView(it, true);
  } else if (a === "mark") {
    const { it, obj } = await workPaper(uid, body.id);
    const q = await one("bank_questions", { version_id: it.version_id, n: Number(body.q) });
    need(q, "السؤال غير موجود");
    const mark = Number(body.mark);
    // «⏭ ترك» بس بامتحان «أجب عن K أسئلة»
    const skipOk = mark === SKIP && !obj && !!answerOnlyOf(await one("bank_exams", { id: it.exam_id }));
    need(skipOk || (Number.isInteger(mark) && mark >= 0 && mark <= q!.max_mark), `الدرجة من 0 إلى ${q!.max_mark}، رقم كامل`);
    const part = obj || await isEditing(uid, it.id) ? null : await aiPartialOf(it.id);
    need(!part || part.includes(q!.n) || await isAdmin(uid), "هذا السؤال صححه نظام التصحيح AI، إنت صحح بس الأسئلة اللي حوّلها إلك");
    if (obj) {
      // بالاعتراض تتغير بس درجة السؤال المعترض عليه
      const o = (await humanObjections(it)).find((x) => x.q === q!.n);
      need(o, "الطالب ما اعترض على هذا السؤال");
      await update("objections", { id: o!.id }, { new_mark: mark });
    } else await put("question_marks", { item_id: it.id, q: q!.n, mark });
    if (!obj) await kvSet(touchKey(it.id), stamp());
    // الدرجة تنحفظ بس: المصحح ما يحتاج الورقة والقائمة ترجعله بكل دوسة (چانت تأخر الحفظ)
    return { ok: true };
  } else if (a === "rescan") {
    // السكنر طلع غلط: الورقة تنمسح وترجع للي رفعها حتى يعيدها
    const it = await myPaper(uid, body.id);
    const n = await rescanPaper(uid, it as never, stamp());
    notice = n < 0 ? `🔁 انمسحت أوراق ${await nameOf(it)}، وانفتح إله الامتحان من جديد حتى يعيد رفعها` : `🔁 انمسحت أوراق ${await nameOf(it)}، ووصلت رسالة لـ ${n} من اللي يرفعون السكنر حتى يعيدون رفعها`;
  } else if (a === "release") {
    const it = await myPaper(uid, body.id);
    need(!it.graded_at, "الورقة مخلصة");
    await remove("question_marks", { item_id: it.id });
    await remove("paper_ink", { item_id: it.id });
    await clearPaperVoices(it.id);
    // ورقة طالب تجربة: تبقى محجوزة إله (تخطيها ما يرجعها للقائمة، فما يأخذها «تصحيح قصي» لو مصحح ثاني، طلبه 2026-11-23)
    if (!isTest(it)) await update("sched_items", { id: it.id }, { grader_id: null });
    notice = isTest(it) ? "⏭ تخطيتها. ورقة التجربة تبقى إلك بالقائمة" : "↩️ رجعت الورقة للقائمة";
  } else if (a === "prepare") {
    // قبل الحفظ: المقولة والملصق حتى الصفحة تركب صورة الغلاف
    const { it, obj } = await workPaper(uid, body.id);
    if (obj) { const v = await paperView(it, true); return { total: paperTotal(v.questions, v.answerOnly), comment: "", sticker: 0, sent: 0 }; }
    const view = await paperView(it);
    const left = missingQs(view.questions, view.answerOnly);
    need(!left.length, `باقي درجة الأسئلة: ${left.join("، ")}`);
    const total = paperTotal(view.questions, view.answerOnly);
    const c = await pickComment(it.user_id, total);
    return { total, comment: c?.text ?? "", sticker: c?.sticker?.id ?? 0, sent: c?.id ?? 0 };
  } else if (a === "finish") {
    notice = await finishPaper(uid, body.id, [], Number(body.comment) || 0);
  } else if (a === "decide") {
    notice = await decidePaper(uid, body.id, [], body.rejects);
  } else if (a === "testObj") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const it = await one("sched_items", { id: Number(body.id) });
    need(it && isTest(it) && it.graded_at, "هذا بس لأوراق التجربة المصححة");
    notice = `🧪 انضاف ${await testObjection(it!)} اعتراض تجربة. تلگاه فوك بالاعتراضات`;
  } else if (a === "makeTests" || a === "deleteTests") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    if (a === "makeTests") {
      const made = await makeTests();
      need(made, "ماكو نسخة إجبارية جاهزة بيها صور أسئلة");
      notice = `🧪 انضافت ${made} أوراق تجربة`;
    } else {
      await deleteTests();
      notice = "🗑 انمسحت أوراق التجربة";
    }
  } else if (a === "contract" || a === "contractSign" || a === "contractSave" || a === "contractCopy" || a === "contractPreview" || a === "contractOwnSign" || a === "quotaStop") {
    // 📜 العقد، و🛑 «يوقف من يوصل حصته» لكل امتحان
    const C = await import("./graderContract.ts");
    const owner = await isAdmin(uid);
    if (a === "contractSave") { need(owner, "صيغة العقد لصاحب البوت بس", 403); await C.saveContract(body.text); notice = "✅ انحفظ العقد. المصححين يوصلهم ويوقعون عليه"; }
    if (a === "contractSign") { await C.sign(uid, body.name, body.sig); notice = "✅ وقعت العقد. نسخته محفوظة"; }
    if (a === "contractOwnSign") { need(owner, "لصاحب البوت بس", 403); await C.setOwnerSig(body.sig); notice = "✅ انحفظ توقيعك. يطلع بمربع الطرف الأول بكل العقود"; }
    if (a === "quotaStop") { need(owner, "لصاحب البوت بس", 403); await setQuotaStop(Number(body.exam), !!body.on); notice = body.on ? "🛑 هذا الامتحان: المصحح يوقف من يوصل حصته" : "✅ هذا الامتحان: المصحح يكمل بعد حصته ويعوض البطيئين"; }
    const c = await C.contract();
    const copyOf = a === "contractCopy" ? (owner ? Number(body.grader) : uid) : 0;
    // 👁 شكل العقد قبل الحفظ: الصيغة اللي يكتبها هسه، باسم مصحح يختاره (لو «فلان الفلاني» مثال)
    let preview: { text: string; id: number; name: string } | undefined;
    if (a === "contractPreview") {
      need(owner, "لصاحب البوت بس", 403);
      const g = Math.max(0, Math.round(Number(body.grader) || 0));
      preview = { text: await C.filledFor(g, String(body.text ?? c.text)), id: g, name: g ? await staffName(g) : "" };
    }
    return {
      ...await listData(uid), paper: null, notice,
      contract: {
        text: c.text, v: c.v, updated: c.updated, mine: await C.filledFor(uid), signed: await C.signedOf(uid), own: await C.ownerSig(),
        ...(owner ? { graders: await Promise.all((await (await import("./graderPay.ts")).humanGraders()).map(async (id) => ({ id, name: await staffName(id), signed: await C.signedOf(id) }))) } : {}),
        ...(copyOf ? { copy: await C.signedCopy(copyOf), copyId: copyOf } : {}),
        ...(preview ? { preview } : {}),
      },
    };
  } else if (a === "pay") {
    return { ...await listData(uid), paper: null, notice: "", pay: await payData(uid) };
  } else if (a === "setRate" || a === "settle") {
    return { ...await listData(uid), paper: null, notice: await payAction(uid, body), pay: await payData(uid) };
  } else if (a === "history") {
    return { ...await listData(uid), paper: null, notice: "", history: await historyOf(uid, body.day, body.all === true) };
  } else if (a === "objLog") {
    return { ...await listData(uid), paper: null, notice: "", objLog: await objLogOf(uid, body.day, body.q) };
  } else if (a === "reopenObj") {
    // يرجع لاعتراض رد عليه حتى يعدله: ورقة عبرها، أو غلط بالدرجة
    const it = await one("sched_items", { id: Number(body.id) });
    need(it?.graded_at, "الورقة غير موجودة");
    need(await canHandle(uid, it!), "ما عندك صلاحية على هذي الورقة", 403);
    const mine = await reopenable(uid, it!);
    need(mine.length, "ماكو رد تگدر تعدله على هذي الورقة");
    for (const o of mine) await update("objections", { id: o.id }, { status: "open", reopened: 1 });
    await logActivity(it!.user_id, `✏️ ${await staffName(uid)} فتح رده على اعتراضه بامتحان ${(await paperRow(it!)).title} حتى يعدله`);
    paper = await paperView(it!, true);
  } else if (a === "only") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const exam = Number(body.exam);
    need(await one("bank_exams", { id: exam }), "اختار الامتحان");
    const allowed = new Set(await staffIds(GRADE_PERM));
    const ids = (Array.isArray(body.ids) ? body.ids.map(Number) : []).filter((i: number) => allowed.has(i));
    const until = String(body.until ?? "").replace("T", " ").slice(0, 16);
    need(!until || until > stamp(), "الوقت لازم يكون جاي، مو فايت");
    await setGradeOnly(exam, ids, until);
    notice = ids.length ? `✅ أوراق هذا الامتحان تطلع لـ ${ids.length} مصحح بس${until ? ` لحد ${until}` : ""}` : "✅ رجع لكل المصححين";
  } else if (a === "check" || a === "checkRandom") {
    need(await can(uid, CHECK_PERM), "ما عندك صلاحية فحص المصححين", 403);
    if (a === "checkRandom") {
      const { it, again } = await checkRandom(body.grader, body.exam);
      paper = await paperView(it);
      if (again) notice = "كل أوراقه هنا شفتها، هاي وحدة منها من جديد";
    }
    return { ...await listData(uid), paper, notice, check: await checkData(body.grader) };
  } else if (a === "outSave") {
    // مصححين أوراق الاستثناء والتعويض: لكل الفصول، ولكل فصل إذا يريد غيرهم
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const allowed = new Set(await staffIds(GRADE_PERM));
    const pick = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(Number))].filter((i) => allowed.has(i)) : []);
    const chapters = Object.fromEntries(Object.entries((body.chapters && typeof body.chapters === "object" ? body.chapters : {}) as Record<string, unknown>).map(([c, v]) => [c, pick(v)]).filter(([, v]) => (v as number[]).length));
    await setOutCfg({ ids: pick(body.ids), chapters });
    notice = pick(body.ids).length || Object.keys(chapters).length ? "✅ انحفظ: أوراق الاستثناء والتعويض تروح للمصححين اللي اخترتهم" : "✅ رجعت أوراق الاستثناء والتعويض حسب مركز الطالب";
  } else need(a === "list", "أمر غير معروف");
  // فتح ورقة: الورقة بس، والقائمة اللي عند المصحح تبقى (هي اللي چانت تأخر الفتح)
  if (body.light && (a === "open" || a === "openNext")) return { paper, notice };
  return { ...await listData(uid), paper, notice };
}
/** صور الورقة المصححة تنحفظ يم صاحب البوت، حتى يشوفها من صفحة الطالب. بعد الاعتراض تتبدل بالجديدة */
const pagesKey = (itemId: number) => `graded_pages_${itemId}`;
async function keepPages(itemId: number, photos: Buffer[]) {
  if (!photos.length) return;
  const at = Date.now();
  const refs: string[] = [];
  for (const [i, b] of photos.entries()) {
    const png = b[0] === 0x89 && b[1] === 0x50;
    const ref = `graded/${itemId}/${at}_${i + 1}.${png ? "png" : "jpg"}`;
    await files().write(ref, b, png ? "image/png" : "image/jpeg");
    refs.push(ref);
  }
  await kvSet(pagesKey(itemId), JSON.stringify(refs));
}
export async function gradedPages(itemId: number): Promise<string[]> {
  try { const j = JSON.parse(await kvGet(pagesKey(itemId)) ?? "[]"); return Array.isArray(j) ? j.map(String) : []; } catch { return []; }
}
/** صورة الملصق جاهزة تنحط بالبطاقة. إذا ماكو أو ما انقرت، البطاقة تطلع بدونه */
async function stickerData(s: Row | null | undefined) {
  if (!s?.file) return "";
  const ext = path.extname(String(s.file)).slice(1).toLowerCase();
  if (!["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "";
  try {
    const b = await files().read(String(s.file));
    return b ? `data:image/${ext === "jpg" ? "jpeg" : ext};base64,${b.toString("base64")}` : "";
  } catch { return ""; }
}
/** حفظ الورقة: المجموع، وتوصل للطالب وولي أمره صور ورقته المصححة ويا المقولة. أوراق التجربة توصل للمصحح نفسه */
/** حفظ ورقة مصححة بعد تعديلها: الدرجة والصور تتبدل، وإذا الدرجة تغيرت يوصل خبر للطالب وولي أمره */
async function finishEdit(uid: number, it: Row, photos: Buffer[]) {
  const view = await paperView(it);
  const left = missingQs(view.questions, view.answerOnly);
  need(!left.length, `باقي درجة الأسئلة: ${left.join("، ")}`);
  const total = paperTotal(view.questions, view.answerOnly);
  const old = Number(it.total);
  await update("sched_items", { id: it.id }, { total });
  await keepPages(it.id, photos);
  const quiet = await kvGet(quietKey(it.id)) === "1";
  // الصامت (مراجعة الذكاء): التعديل والصمت يبقون، لأن أسئلة ثانية من نفس الورقة ممكن بعدها مفتوحة وتنحفظ وراه
  if (!quiet) await kvSet(editKey(it.id), "");
  await logActivity(it.user_id, `✏️ ${await staffName(uid)} عدل تصحيح امتحان ${view.title}: ${old} ← ${total}`);
  if (quiet) {
    const p = await pendingEdits();
    if (p[String(it.id)] === undefined && total !== old) { p[String(it.id)] = old; await kvSet(PENDING, JSON.stringify(p)); }
    return `✅ انحفظ: ${total} من 100. يوصل للطالب من تدوس «📤 دز للطلاب» بالمجموعة`;
  }
  if (total === old) return `✅ انحفظ التعديل، والدرجة بقت ${total} من 100`;
  const text = `✏️ <b>تعديل درجة</b>\nامتحان: <b>${esc(view.title)}</b>\nدرجتك صارت <b>${total}</b> من 100 (كانت ${old}).`;
  if (await paperWaits(it.user_id, it.id)) { await send(it.user_id, editWaitText(esc(view.title))); await holdForStudent(it.user_id, { id: it.id, kind: "edit" }); }
  else await send(it.user_id, text);
  const g = await guardianOf(it.user_id);
  if (g) await send(g.guardian_id, `✏️ <b>تعديل درجة</b>\nدرجة الطالب <b>${esc(String(view.name))}</b> في امتحان <b>${esc(view.title)}</b> صارت <b>${total}</b> من 100.`);
  try { await runCheckpoints(it.user_id); await (await import("./accel.ts")).runAccel(it.user_id); } catch (e) { console.error(e); }
  return `✅ انحفظ التعديل: ${old} ← ${total}، ووصل الخبر للطالب`;
}
async function finishPaper(uid: number, raw: unknown, photos: Buffer[], commentId: number) {
  const row = await one("sched_items", { id: Number(raw) });
  if (row?.graded_at && await isEditing(uid, row.id)) return await finishEdit(uid, row, photos);
  if (row && !row.graded_at && await isEditing(uid, row.id)) {
    // ورقة ذكاء محجوزة: الصفحات بس. التعديل يبقى مفتوح، لأن أسئلة ثانية من نفس الورقة ممكن بعدها مفتوحة
    await keepPages(row.id, photos);
    await logActivity(row.user_id, `✏️ ${await staffName(uid)} عدل تصحيح الذكاء قبل ما يوصل`);
    return "✅ انحفظ. يوصل للطالب من تدوس «📤 دز للطلاب» بالمجموعة";
  }
  const it = await myPaper(uid, raw);
  need(!it.graded_at, "الورقة مخلصة");
  const view = await paperView(it);
  const left = missingQs(view.questions, view.answerOnly);
  need(!left.length, `باقي درجة الأسئلة: ${left.join("، ")}`);
  const total = paperTotal(view.questions, view.answerOnly);
  await update("sched_items", { id: it.id }, { total, graded_at: stamp() });
  await keepPages(it.id, photos);
  // 🖋 صححها الأستاذ بإيده: علاماته وملاحظاته تنقرا وتنضاف لخط إيده، ودرجاته تصير مثال لتصحيح قصي
  if (ADMIN_IDS.includes(uid)) { const { queueHarvest } = await import("./inkHarvest.ts"); await queueHarvest(it.id).catch(() => false); }
  await deliverGrade(it, total, view.title, String(view.name), commentId);
  return `✅ انحفظت الدرجة ${total} من 100`;
}

/** 📤 الدرجة توصل للطالب وولي أمره (بطاقة الدرجة، «📩 اضغط هنا لاستلام الدرجة»، الانتظار، السيطرة).
 *  نفسها للتصحيح العادي وللدرجة اللي يحطها قصي العميري بإيده من ملف الطالب (طلبه 2026-12-04) */
export async function deliverGrade(it: Row, total: number, title: string, fallbackName: string, commentId = 0) {
  const head = `📝 <b>تم تصحيح امتحان ${title}</b>\nالدرجة: <b>${total}</b> من 100`;
  const chosen = commentId ? await one("grade_comments", { id: commentId }) : null;
  const c = chosen ? { text: chosen.text as string, sticker: chosen.sticker_id ? await one("stickers", { id: chosen.sticker_id }) : null }
    : await pickComment(it.user_id, total);
  // 🛤 الدرجة مكانها مساري يم امتحانها (طلبه 2026-12-05: «الدرجة بالسيطرة ويا الامتحانات، مكان واحد… الرسائل إلها قيمة»):
  // المقولة تنحفظ ويا الامتحان وتطلع هناك «كلمة قصي العميري»، والطالب توصله رسالة قصيرة بلا رقم. ولي الأمر مثل قبل (بطاقة الدرجة)
  await update("sched_items", { id: it.id }, { quote: c?.text ?? null });
  const st = await student(it.user_id);
  const when = String(it.started_at || it.attended_at || it.at || "");
  const cardInfo = { name: String(st?.name ?? fallbackName), exam: titleFor(await one("bank_exams", { id: it.exam_id }), st?.curr) || title, center: (await examLabel(it.user_id)).replace(/^حضوري — /, ""), total, at: when.length >= 16 ? prettyAt(when) : when };
  const card = await gradeCardPng(it.id, cardInfo);
  {
    const g = await guardianOf(it.user_id);
    if (g) {
      // ولي الأمر: البطاقة بدون مقولة، ووياها زر «✅ استلمت الدرجة». إذا اللي قبلها بعده ما داس عليها، هاي تنتظر
      const prev = await unseenBefore(it.user_id);
      if (prev && prev !== it.id) await holdGrade(it.user_id, g.guardian_id, it.id, prev);
      else {
        // 📩 الدرجة مخفية لحد ما يدوس «اضغط هنا لاستلام الدرجة» (طلبه 2026-12-06): الدوسة تنحسب استلام وتطلعله البطاقة
        await send(g.guardian_id, newGradeText(String(st?.name ?? fallbackName), title), { kb: seenButton(it.id), extra: { protect_content: true } });
        await guardianSent(it.user_id, g.guardian_id, it.id);
      }
    }
    // الطالب: درجته توصله ورا ما ولي أمره يستلمها (إذا عنده ولي أمر يستلم)، وبدالها رسالة بلا رقم
    if (await paperWaits(it.user_id, it.id)) {
      await send(it.user_id, waitText(title));
      await holdForStudent(it.user_id, { id: it.id, kind: "card", c: c?.text ?? "", sticker: (c?.sticker?.id as number | undefined) ?? null });
    } else {
      // 🎨 الطالب: بطاقة الدرجة الملونة ويا الملصق وكلمة قصي العميري، بالتليگرام وبـ«📬 رسائلي» (طلبه 2026-12-06: «تطلع بمكانين»)،
      // وتبقى هم بمساري يم الامتحان
      const sticker = await stickerData(c?.sticker);
      const scard = sticker || c?.text ? (await gradeCardPng(it.id, { ...cardInfo, sticker, quote: c?.text }, "_s")) ?? card : card;
      await deliverCard(it.user_id, "", pathBtnOf(it), scard, `📝 <b>تم تصحيح امتحان ${title}</b>\n` + gradeLines(total, c?.text));
      await sendPaperVoices(it.user_id, it.id);
    }
    await logActivity(it.user_id, `📝 تم تصحيح امتحان ${title}: ${total} من 100`);
    try { await runCheckpoints(it.user_id); await (await import("./accel.ts")).runAccel(it.user_id); } catch (e) { console.error(e); }
  }
}

/** بطاقة الدرجة وحدها، وبلا كتابة جنبها لأن كلشي بيها. إذا ما انرسمت، توصل الكتابة بدالها */
async function deliverCard(chat: number, caption: string, kb: Kb, pic: Buffer | null, fallback: string) {
  if (pic && await upload("sendPhoto", { chat_id: String(chat), ...(caption ? { caption, parse_mode: "HTML" } : {}), protect_content: "true", reply_markup: JSON.stringify({ inline_keyboard: kb }) }, "photo", pic, "grade.png", "image/png")) return;
  await send(chat, fallback, { kb, extra: { protect_content: true } });
}
const paperBtnOf = (it: Row): Kb => [[{ text: "📂 شوف ورقتك المصححة", web_app: { url: `${adminPageLink("myexams", it.user_id)}&paper=${it.id}` } }]];
/** 🎨 إذا البطاقة ما انرسمت: الدرجة وكلمة قصي العميري كتابة */
const gradeLines = (total: number, quote?: string | null) => `درجتك: <b>${total}</b> من 100${quote ? `\n\n💬 <b>كلمة قصي العميري:</b> ${esc(quote)}` : ""}`;
/** 🛤 رسالة الطالب بلا رقم: الدرجة وكلمة قصي العميري يشوفهن بمساري يم امتحانه */
export const gradedText = (title: string) => `📝 <b>اتصححت ورقتك بامتحان ${title}</b>\nدرجتك وكلمة قصي العميري تلگاهن بـ «🛤 مساري» يم الامتحان.`;
const pathBtnOf = (it: Row): Kb => [[{ text: "🛤 شوف درجتك بمساري", web_app: { url: adminPageLink("path", it.user_id) } }], ...paperBtnOf(it)];

/** ولي الأمر استلم (لو انفك ربطه، لو حظر البوت): درجات الطالب اللي كانت تنتظر توصله هسه */
export async function releaseStudent(sid: number) {
  const list = await waitingOf(sid);
  if (!list.length) return;
  const keep = [];
  for (const w of list) {
    if (await paperWaits(sid, w.id)) { keep.push(w); continue; }
    const it = await one("sched_items", { id: w.id });
    if (!it || it.total === null || it.total === undefined) continue;
    try {
      const st = await student(sid);
      const e = await one("bank_exams", { id: it.exam_id });
      const exam = titleFor(e, st?.curr) || String(e?.title ?? "امتحان");
      const total = Number(it.total);
      if (w.kind === "edit") { await send(sid, `✏️ <b>تعديل درجة</b>\nامتحان: <b>${esc(exam)}</b>\nدرجتك صارت <b>${total}</b> من 100.`, { extra: { protect_content: true } }); continue; }
      // 🎨 ولي أمره استلم: بطاقة الدرجة الملونة ويا الملصق وكلمة قصي العميري توصله (طلبه 2026-12-06)، وتبقى بمساري هم
      const when = String(it.started_at || it.attended_at || it.at || "");
      const info = { name: String(st?.name ?? ""), exam, center: (await examLabel(sid)).replace(/^حضوري — /, ""), total, at: when.length >= 16 ? prettyAt(when) : when };
      const quote = String(w.c || it.quote || "");
      const sticker = await stickerData(w.sticker ? await one("stickers", { id: w.sticker }) : null);
      const scard = await gradeCardPng(it.id, { ...info, sticker, quote: quote || undefined }, "_s");
      await deliverCard(sid, "", pathBtnOf(it), scard, `🔓 <b>ولي أمرك استلم درجة امتحان ${esc(exam)}</b>\n` + gradeLines(total, quote));
      await sendPaperVoices(sid, it.id);
    } catch (e) { console.error("release grade", w.id, e); keep.push(w); }
  }
  await setWaiting(sid, keep);
}

/** ولي الأمر داس «استلمت»: الدرجة اللي كانت تنتظر توصله هسه (وحدة وحدة، كل وحدة يدوس استلمت عليها) */
export async function releaseHeld(sid: number) {
  const g = await guardianOf(sid);
  if (!g) return;
  const id = await nextHeld(sid);
  if (id === null) return;
  const it = await one("sched_items", { id });
  if (!it || it.total === null || it.total === undefined) return;
  const st = await student(sid);
  const e = await one("bank_exams", { id: it.exam_id });
  const when = String(it.started_at || it.attended_at || it.at || "");
  const info = { name: String(st?.name ?? ""), exam: titleFor(e, st?.curr), center: (await examLabel(sid)).replace(/^حضوري — /, ""), total: Number(it.total), at: when.length >= 16 ? prettyAt(when) : when };
  await send(g.guardian_id, newGradeText(info.name, info.exam), { kb: seenButton(it.id), extra: { protect_content: true } });
  await guardianSent(sid, g.guardian_id, it.id);
}

/** 📩 رسالة ولي الأمر قبل الاستلام: بلا درجة، بس زر «اضغط هنا لاستلام الدرجة» */
const newGradeText = (name: string, exam: string) => `📩 <b>وصلت درجة جديدة</b>
الطالب: <b>${esc(name)}</b>
الامتحان: <b>${esc(exam)}</b>

${SEEN_CAPTION}`;
/** ✅ ولي الأمر داس «اضغط هنا لاستلام الدرجة»: تنحسب استلام (guardianSeen)، وهسه تطلعله بطاقة الدرجة (بلا مقولة) */
export async function guardianCard(gid: number, itemId: number) {
  const it = await one("sched_items", { id: itemId });
  if (!it || it.total === null || it.total === undefined) return;
  const st = await student(Number(it.user_id));
  const e = await one("bank_exams", { id: it.exam_id });
  const when = String(it.started_at || it.attended_at || it.at || "");
  const info = { name: String(st?.name ?? ""), exam: titleFor(e, st?.curr) || String(e?.title ?? "امتحان"), center: (await examLabel(Number(it.user_id))).replace(/^حضوري — /, ""), total: Number(it.total), at: when.length >= 16 ? prettyAt(when) : when };
  const card = await gradeCardPng(it.id, info);
  await deliverCard(gid, "", [], card, `📝 <b>تم تصحيح امتحان ${esc(info.exam)}</b>
الدرجة: <b>${info.total}</b> من 100
الطالب: <b>${esc(info.name)}</b>`);
}

/** المصحح الآلي يحفظ الورقة مثل أي مصحح: الدرجة والمقولة توصل للطالب وولي أمره */
export const paperName = nameOf;
export const finishByAi = (uid: number, itemId: number) => finishPaper(uid, itemId, [], 0);
/** ورقة فارغة (ما دز ولا جواب): كل أسئلتها صفر، وتنحفظ باسم نظام التصحيح بلا ما تروح للذكاء.
 *  إذا «بعد ما أراجعها» شغالة، تنحجز مثل باقي أوراق الذكاء */
export async function gradeBlank(itemId: number) {
  const it = await one("sched_items", { id: itemId });
  if (!it || it.graded_at) return;
  for (const q of await find("bank_questions", { version_id: it.version_id })) await put("question_marks", { item_id: itemId, q: q.n, mark: 0 });
  await update("sched_items", { id: itemId }, { grader_id: AI_GRADER });
  await (await import("./aiReview.ts")).aiFinish(finishByAi, AI_GRADER, itemId);
}

/** الحفظ ويا صور الورقة المصححة اللي ركبتها صفحة التصحيح */
export async function gradeUpload(form: FormData) {
  const uid = await authed(form.get("initData"), GRADE_PERM);
  if (form.get("action") === "message") return await messageStudent(uid, form);
  if (form.get("action") === "voice") {
    const { it } = await workPaper(uid, form.get("id"));
    await addVoice(it.id, it.exam_id, form.get("voice"), form.get("name"), form.get("keep") === "1");
    return { ok: true, ...await voicesOf(it) };
  }
  const act = form.get("action");
  need(act === "finish" || act === "decide", "أمر غير معروف");
  const photos: Buffer[] = [];
  for (const f of form.getAll("photo")) {
    need(f instanceof Blob && f.size <= 9_000_000, "صورة كبيرة");
    photos.push(Buffer.from(await (f as Blob).arrayBuffer()));
  }
  need(photos.length <= 40, "صور هواية");
  if (act === "decide") return { ok: true, notice: await decidePaper(uid, form.get("id"), photos, form.get("rejects")) };
  const notice = await finishPaper(uid, form.get("id"), photos, Number(form.get("comment")) || 0);
  return { ok: true, notice };
}

/** رد المصحح على الاعتراض: الدرجة اللي تغيرت تنقبل وحدها، واللي ما تغيرت لازم تنرفض. الطالب يوصله الرد،
 *  وإذا انقبل شي توصله ورقته من جديد ويا ولي أمره */
async function decidePaper(uid: number, raw: unknown, photos: Buffer[], rejectsRaw: unknown) {
  const { it, obj } = await workPaper(uid, raw);
  need(obj, "ماكو اعتراض على هذي الورقة");
  let rejects: Record<string, string> = {};
  try { const j = typeof rejectsRaw === "string" ? JSON.parse(rejectsRaw || "{}") : rejectsRaw ?? {}; if (j && typeof j === "object") rejects = j as Record<string, string>; } catch { /* بدون رفض */ }
  const open = (await humanObjections(it)).sort((a, b) => a.q - b.q);
  const reopened = open.some((o) => o.reopened);
  const before = Number(it.total ?? 0);
  const changed = (o: Row) => o.new_mark !== null && o.new_mark !== o.old_mark;
  const left = open.filter((o) => !changed(o) && !(String(o.q) in rejects)).map((o) => o.q);
  need(!left.length, `غير الدرجة أو ارفض اعتراض السؤال: ${left.join("، ")}`);
  const lines: string[] = [];
  let accepted = 0;
  for (const o of open) {
    if (changed(o)) {
      await put("question_marks", { item_id: it.id, q: o.q, mark: o.new_mark });
      await update("objections", { id: o.id }, { status: "accepted", decided_at: stamp(), decided_by: uid });
      lines.push(`✅ السؤال ${o.q}: انقبل اعتراضك، صارت درجته <b>${o.new_mark}</b> بدل ${o.old_mark}`);
      accepted++;
    } else {
      const reason = String(rejects[String(o.q)] ?? "").trim().slice(0, 500);
      // چان منقبل وهسه انرفض: الدرجة ترجع مثل ما چانت قبل الاعتراض
      if (o.reopened) await put("question_marks", { item_id: it.id, q: o.q, mark: o.old_mark });
      await update("objections", { id: o.id }, { status: "rejected", new_mark: o.old_mark, reason: reason || null, decided_at: stamp(), decided_by: uid });
      lines.push(`❌ السؤال ${o.q}: انرفض اعتراضك وبقت درجته ${o.old_mark}${reason ? `\nالسبب: ${esc(reason)}` : ""}`);
    }
  }
  const total = await itemTotal(it);
  await update("sched_items", { id: it.id }, { total });
  if (accepted || reopened) await keepPages(it.id, photos);
  const view = await paperRow(it);
  const text = `${reopened ? "✏️ <b>المصحح عدّل رده على اعتراضك</b>" : "✋ <b>رد المصحح على اعتراضك</b>"}\nامتحان: ${esc(view.title)}\n\n${lines.join("\n")}\n\nدرجتك${accepted ? " الجديدة" : ""}: <b>${total}</b> من 100`;
  const deliver = async (chat: number, caption: string) => {
    // تعليق الألبوم أكثر شي 1024 حرف، فالطويل يروح برسالة وراه
    if ((accepted || reopened) && photos.length) {
      const short = caption.length <= 1000;
      if (await sendAlbum(chat, photos, short ? caption : `📝 ورقتك بعد الاعتراض · الدرجة ${total} من 100`)) { if (!short) await send(chat, caption, { extra: { protect_content: true } }); return; }
    }
    await send(chat, caption, { extra: { protect_content: true } });
  };
  {
    await deliver(it.user_id, text);
    // 🔬 «هذا سؤال علمي»: زر يفتحله «❓ سؤال علمي» مباشرة
    if (Object.values(rejects).some((r) => String(r).trim().startsWith("🔬"))) {
      await send(it.user_id, "❓ اسأل سؤالك العلمي من هنا، وتوصلك إجابته ويا الشرح 👇", { kb: [[{ text: "❓ اسأله سؤال علمي", web_app: { url: adminPageLink("ask", it.user_id) } }]] }).catch(() => undefined);
    }
    // ولي الأمر: الدرجة الجديدة بس، باسم الطالب الرباعي والامتحان، بدون تفاصيل الاعتراض
    const g = (reopened ? total !== before : accepted) ? await guardianOf(it.user_id) : null;
    if (g) await send(g.guardian_id, `📝 <b>تعديل درجة بعد اعتراض</b>\nدرجة الطالب <b>${esc(view.name)}</b> في امتحان <b>${esc(view.title)}</b> صارت <b>${total}</b> من 100.`, { kb: seenButton(it.id), extra: { protect_content: true } });
    if (g) await guardianSent(it.user_id, g.guardian_id, it.id);
    await logActivity(it.user_id, `${reopened ? "✏️ المصحح عدّل رده" : "✋ رد المصحح"} على اعتراضه بامتحان ${view.title}: ${accepted} انقبل، ${open.length - accepted} انرفض. الدرجة ${total}`);
  }
  return `✅ انحفظ الرد: ${accepted} انقبل، ${open.length - accepted} انرفض. الدرجة ${total} من 100`;
}

/** رسالة من المصحح للطالب: كتابة، وتسجيل صوت، وزر يفتح محادثة تلگرام. ورقة التجربة توصل للمصحح نفسه.
 *  objection: رد بالفويس على الاعتراض، فالعنوان يگول هيچ */
async function messageStudent(uid: number, form: FormData) {
  const row = await one("sched_items", { id: Number(form.get("id")) });
  need(row?.status === "done", "الورقة غير موجودة");
  // 📩 من «مراجعة تصحيح الذكاء» (quiet): ورقة صححها الذكاء، حتى المحجوزة. الرسالة تنتظر «📤 دز للطلاب»
  const quiet = form.get("quiet") === "1" && (row!.grader_id === AI_GRADER || row!.grader_id === QUSAY_GRADER) && await can(uid, "aireview");
  need(quiet || row!.grader_id === uid || (row!.graded_at && await canHandle(uid, row!)), "هذي الورقة أخذها مصحح ثاني", 409);
  const it = row!;
  const text = String(form.get("text") ?? "").trim().slice(0, 3000);
  const voice = voiceOf(form);
  need(text || voice, "اكتب رسالة أو سجل صوت");
  const btnText = String(form.get("btnText") ?? "").trim().slice(0, 40);
  const user = String(form.get("btnUser") ?? "").trim().replace(/^@/, "").replace(/^https?:\/\/t\.me\//, "");
  if (btnText || user) need(btnText && /^[A-Za-z0-9_]{4,32}$/.test(user), "الزر يحتاج نص واسم مستخدم تلگرام صحيح");
  const view = await paperRow(it);
  const kb = btnText ? { inline_keyboard: [[{ text: btnText, url: `https://t.me/${user}` }]] } : undefined;
  const objection = form.get("objection") === "1";
  const caption = `📩 <b>${objection ? "رد المصحح على اعتراضك" : "رسالة من المصحح"}</b>
بخصوص امتحان: ${esc(view.title)}${text ? `

${esc(text)}` : ""}`;
  if (quiet) {
    await (await import("./reviewMsgs.ts")).queueMsg(it.id, caption, voice);
    return { ok: true, notice: "✅ انحفظت الرسالة. توصل للطالب ويا درجته من تدوس «📤 دز للطلاب»" };
  }
  await deliverMsg(it.user_id, caption, voice, kb);
  await logActivity(it.user_id, `📩 وصلته ${objection ? "رد بالفويس على اعتراضه" : "رسالة من المصحح"} بخصوص ${view.title}`);
  return { ok: true, notice: isTest(it) ? "🧪 وصلت الرسالة إلك إنت، لأنه طالب تجربة" : "✅ وصلت الرسالة للطالب" };
}

// ---------- ورقة مصححة كلها وما انرسلت للطالب (طلب الأستاذ 2026-11-19: «من ندز الأوراق ما توصل بسبب النت»)
// صفحة التصحيح تعيد الإرسال وحدها، بس إذا المصحح سد الجهاز أو راح النت طويل: بعد 20 دقيقة من آخر درجة أو رسم،
// يوصل خبر للمصحح ولصاحب البوت، والورقة تطلع بقائمته بـ «📤 مصححة وما انرسلت» حتى يفتحها ويضغط حفظ
const touchKey = (item: number) => `grade_touch_${item}`;
const UNSENT_MIN = 20;
/** أوراق هذا المصحح (أو الكل لصاحب البوت) اللي كل أسئلتها اتصححت وبعدها ما انرسلت */
async function unsentPapers(uid: number | null) {
  const out: Row[] = [];
  for (const p of await find("sched_items", { status: "done" })) {
    if (p.graded_at || !p.grader_id || isTest(p) || (uid !== null && p.grader_id !== uid)) continue;
    if (!await kvGet(touchKey(p.id))) continue;
    const qs = await find("bank_questions", { version_id: p.version_id }, { order: ["n"] });
    const marks = new Map((await find("question_marks", { item_id: p.id })).map((m) => [m.q, m.mark]));
    const answered = answeredOf(await find("exam_answers", { item_id: p.id }));
    const mq: MarkQ[] = qs.map((q) => ({ n: q.n, mark: marks.get(q.n) ?? null, answered: answered(q.n) }));
    if (qs.length && !missingQs(mq, answerOnlyOf(await one("bank_exams", { id: p.exam_id }))).length) out.push(p);
  }
  return out;
}
/** دكة المؤقت: ورقة مصححة كلها، وآخر شغل عليها قبل 20 دقيقة، وما انرسلت: خبر مرة وحدة */
export async function unsentTick(now = stamp()) {
  let told = 0;
  for (const p of await unsentPapers(null)) {
    const last = String(await kvGet(touchKey(p.id)) ?? "");
    if (!last || last > addMinutes(now, -UNSENT_MIN) || await kvGet(`grade_unsent_told_${p.id}`)) continue;
    await kvSet(`grade_unsent_told_${p.id}`, now);
    const v = await paperRow(p);
    const text = `📤 <b>ورقة مصححة كلها وما انرسلت للطالب</b>\nالطالب: ${esc(v.name)}\nالامتحان: ${esc(v.title)}\nالمصحح: ${esc(v.grader)}\n\nيمكن النت انقطع عند المصحح. الدرجات والرسم محفوظة. افتح ✍️ التصحيح، تلگاها فوك بـ «📤 مصححة وما انرسلت»، افتحها واضغط حفظ.`;
    for (const id of new Set([p.grader_id as number, ...ADMIN_IDS])) await send(id, text, { kb: [[{ text: "✍️ افتح التصحيح", web_app: { url: adminPageLink("grade") } }]] }).catch((e) => console.error("unsent alert", e));
    told++;
  }
  return told;
}

export const waitingPapers = async (uid: number) => (await waitingFor(uid, await find("sched_items", { status: "done" }))).length;

/** الردود اللي يگدر يرجعلها ويعدلها: صاحب البوت كلها، والمصحح ردوده هو اللي بعده ما انحاسب عليها */
async function reopenable(uid: number, it: Row) {
  const owner = await isAdmin(uid);
  return (await find("objections", { item_id: it.id })).filter((o) => o.status !== "open" && (owner || (o.decided_by === uid && !o.paid_id)));
}

/** أيام الشهر لحد اليوم (إذا الشهر هو الحالي)، والأشهر اللي قبله كلها، ويا أزرار الشهر اللي قبله واللي بعده */
function monthOf(rawDay: unknown, count: (month: string) => Map<string, number>) {
  const today = todayStr();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDay ?? "")) && String(rawDay) <= today ? String(rawDay) : today;
  const month = day.slice(0, 7);
  const counts = count(month);
  const last = month === today.slice(0, 7) ? Number(today.slice(8, 10)) : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(last - i).padStart(2, "0")}`).map((d) => ({ d, n: counts.get(d) ?? 0 }));
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const next = month < today.slice(0, 7) ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7) : "";
  return { day, days, prev: `${prev}-01`, next: next ? (next === today.slice(0, 7) ? today : `${next}-01`) : "" };
}

/** سجل الاعتراضات يوم يوم (طلب الأستاذ 2026-11-18): المصحح اعتراضات أوراقه، وصاحب البوت الكل ومنو رد.
 *  الاعتراض ينحسب بيوم الرد عليه، واللي بعده ينتظر بيوم ما اعترض الطالب. ومنه يرجع للاعتراض ويعدل رده */
async function objLogOf(uid: number, rawDay: unknown, rawQ?: unknown) {
  const owner = await isAdmin(uid);
  const papers = new Map((await find("sched_items", { status: "done" })).filter((p) => p.graded_at && (owner || p.grader_id === uid)).map((p) => [p.id as number, p]));
  const objs = (await find("objections", {})).filter((o) => papers.has(o.item_id));
  const dayOf = (o: Row) => String(o.decided_at || o.created || "").slice(0, 10);
  const m = monthOf(rawDay, (month) => {
    const c = new Map<string, number>();
    for (const o of objs) { const d = dayOf(o); if (d.startsWith(month)) c.set(d, (c.get(d) ?? 0) + 1); }
    return c;
  });
  // البحث باسم الطالب: كل اعتراضاته بكل الأيام، مو بس هذا اليوم
  const q = toLatinDigits(String(rawQ ?? "").trim()).toLowerCase();
  const studentName = new Map<number, string>();
  for (const o of objs) if (!studentName.has(o.item_id)) studentName.set(o.item_id, await nameOf(papers.get(o.item_id)!));
  const today = q.length >= 2 ? objs.filter((o) => studentName.get(o.item_id)!.toLowerCase().includes(q)) : objs.filter((o) => dayOf(o) === m.day);
  // الطلاب اللي يعترضون هواية بهذا الشهر: الأكثر أول
  const people = new Map<number, { name: string; n: number; ok: number }>();
  for (const o of objs.filter((x) => dayOf(x).startsWith(m.day.slice(0, 7)))) {
    const sid = papers.get(o.item_id)!.user_id as number;
    const x = people.get(sid) ?? { name: studentName.get(o.item_id)!, n: 0, ok: 0 };
    x.n++; if (o.status === "accepted") x.ok++;
    people.set(sid, x);
  }
  const byItem = new Map<number, Row[]>();
  for (const o of today) byItem.set(o.item_id, [...byItem.get(o.item_id) ?? [], o]);
  const names = new Map<number, string>();
  const nameOfStaff = async (id: number | null) => { if (id == null) return ""; if (!names.has(id)) names.set(id, await staffName(id)); return names.get(id)!; };
  const rows = await Promise.all([...byItem].map(async ([id, list]) => {
    const it = papers.get(id)!;
    const handle = await canHandle(uid, it);
    const can = handle && (await reopenable(uid, it)).length > 0;
    const qs = await Promise.all(list.sort((a, b) => a.q - b.q).map(async (o) => ({
      q: o.q, text: o.text ?? "", old: o.old_mark, mark: o.status === "open" ? null : o.new_mark, status: o.status, reason: o.reason ?? "", edited: !!o.reopened,
      by: await nameOfStaff(o.decided_by ?? null), at: String(o.decided_at || o.created || "").slice(11, 16),
    })));
    return { ...await paperRow(it), qs, at: qs.map((q) => q.at).sort().at(-1) ?? "", canEdit: can, canAnswer: handle };
  }));
  rows.sort((a, b) => b.at.localeCompare(a.at));
  const n = (s: string) => today.filter((o) => o.status === s).length;
  return { ...m, q: q.length >= 2 ? q : "", owner, count: today.length, ok: n("accepted"), no: n("rejected"), open: n("open"), rows,
    people: [...people.values()].sort((a, b) => b.n - a.n).slice(0, 30) };
}

/** سجل التصحيح: المصحح يشوف أوراقه، وصاحب البوت يشوف كل الأوراق ومنو صححها، ويا حالة الاعتراضات */
/** السجل يوم يوم: أول ما يفوت أوراق اليوم، وفوك أيام هذا الشهر يرجع بيها. والمصحح يشوف المبلغ اللي إله */
/** all: صاحب البوت يشوف أوراق كل المصححين (والذكاء). بالأصل أوراقه هو بس، حتى العد يكون إله (طلبه 2026-11-23) */
async function historyOf(uid: number, rawDay: unknown, all0 = false) {
  const owner = await isAdmin(uid);
  const everyone = owner && all0;
  const today = todayStr();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(rawDay ?? "")) && String(rawDay) <= today ? String(rawDay) : today;
  const mine = (await find("sched_items", { status: "done" })).filter((p) => p.graded_at && (everyone || p.grader_id === uid));
  const all = mine.filter((p) => String(p.graded_at).startsWith(day)).sort((a, b) => String(b.graded_at).localeCompare(String(a.graded_at)));
  const rows = all;
  const objs = await find("objections", {});
  const month = day.slice(0, 7);
  const counts = new Map<string, number>();
  for (const p of mine) { const d = String(p.graded_at).slice(0, 10); if (d.startsWith(month)) counts.set(d, (counts.get(d) ?? 0) + 1); }
  // أيام الشهر لحد اليوم (إذا الشهر هو الحالي)، والأشهر اللي قبله تبين كلها
  const last = month === today.slice(0, 7) ? Number(today.slice(8, 10)) : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(last - i).padStart(2, "0")}`).map((d) => ({ d, n: counts.get(d) ?? 0 }));
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const next = month < today.slice(0, 7) ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7) : "";
  const due = owner ? null : (await balanceOf(uid)).amount;
  return {
    day, days, prev: `${prev}-01`, next: next ? (next === today.slice(0, 7) ? today : `${next}-01`) : "", due,
    page: 0, pages: 1, count: all.length, owner, everyone,
    rows: await Promise.all(rows.map(async (p) => {
      const mine = objs.filter((o) => o.item_id === p.id);
      return { ...await paperRow(p), objOpen: mine.filter((o) => o.status === "open").length, objOk: mine.filter((o) => o.status === "accepted").length, objNo: mine.filter((o) => o.status === "rejected").length };
    })),
  };
}
