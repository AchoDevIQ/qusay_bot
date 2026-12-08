// غرفة الامتحان للطالب الإلكتروني: الدخول بوقته، النسخة، صور الأسئلة، ورفع الأجوبة بدون أي كود
import { titleFor } from "./examTitlesEn.ts";
import { answerOnlyOf } from "./answerOnly.ts";
import { sameOath } from "./oathText.ts";
import { deviceItem, ipadExam, paperMarkKey, phoneExam, photosAllowed } from "./inPerson.ts";
import { notifyGraders } from "./graderPay.ts";
import { activeStop, allowWhileStopped, checkStopped } from "./checkpoints.ts";
import { checkDevice, checkPhone } from "./deviceLock.ts";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { find, insert, kvGet, kvSet, one, put, remove, update, type Row } from "./db.ts";
import { guardianOf, logActivity } from "./access.ts";
import { STORE_URL } from "./config.ts";
import { AI_GRADER, QUSAY_GRADER, can, staffIds, student } from "./data.ts";
import { files } from "./files.ts";
import { adminPageLink } from "./keyboards.ts";
import { addMinutes, ampm, answersClose, itemState, pickMandatory, type SchedSettings } from "./scheduleRules.ts";
import { send, sendMany } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { gradedPages } from "./gradeApi.ts";
import { studentPapers } from "./studentPapers.ts";
import { aiPartialOf, aiResultOf, methodSteps, rubricFull } from "./aiGrade.ts";
import { ApiError, ensure, need } from "./webApi.ts";
import { cronKey, verifyHomeToken, verifyViewToken } from "./webAuth.ts";

export const LATE_TEXT = "فات وقت الدخول لهذا الامتحان.";
export const CLOSED_TEXT = "انتهى وقت الامتحان المحدد، وأعطيناك وقت إضافي، ولم ترسل الإجابة.";
const MAX_UPLOAD = 15 * 1024 * 1024;

/** آخر وقت لرفع الأجوبة. الاستثناء يبدي من لحظة دخوله، والباقي من موعد الامتحان حتى الكل ينتهي سوية */
export function closeOf(item: Row, minutes: number, s: SchedSettings) {
  return answersClose(item.opened_at ? item.started_at || item.opened_at : item.at, minutes, s.extra);
}
/** يسد الامتحانات اللي انتهى وقتها: اللي دز جواب مخلص، واللي ما دز فايت */
export async function closeFinished(uid: number, s: SchedSettings) {
  const now = stamp();
  for (const it of await find("sched_items", { user_id: uid, status: "started" })) {
    const e = await one("bank_exams", { id: it.exam_id });
    if (now < closeOf(it, e?.minutes ?? 75, s)) continue;
    const sent = (await find("exam_answers", { item_id: it.id })).length > 0;
    // 🏫 الحضوري بالآيباد أو بتلفونه بالمركز فتح الأسئلة وما دز شي: حاضر بس ياخذ صفر (طلبه 2026-12-05).
    // الإلكتروني اللي ما دز: غياب
    if (!sent && await atCenterDevice(it)) { await zeroAtCenter(it, now); continue; }
    await update("sched_items", { id: it.id }, { status: sent ? "done" : "missed", submitted_at: sent ? now : null });
    if (sent) try { await notifyGraders(); } catch (x) { console.error(x); }
  }
  for (const it of await find("sched_items", { user_id: uid, status: "exception" })) {
    if (now >= addMinutes(it.opened_at, s.excWindow)) await update("sched_items", { id: it.id }, { status: "missed" });
  }
  // 🏫 طالب الآيباد أو التلفون بالمركز: سجلوا حضوره وما فتح الأسئلة لحد ما خلص الوقت: حاضر (للإيجار) بس درجته صفر (طلبه 2026-12-05).
  // إلا إذا انطبعتله ورقة أو انفتحت أسئلته على جهاز ثاني (نسى جهازه): يبقى «حاضر» وأوراقه تنرفع من ملفه «📷 ارفع أوراقه» أو من السكانر
  for (const it of await find("sched_items", { user_id: uid, status: "attended" })) {
    if (!it.attended_at || !await atCenterDevice(it)) continue;
    const e = await one("bank_exams", { id: it.exam_id });
    if (now < answersClose(it.attended_at, e?.minutes ?? 75, s.extra)) continue;
    if (await kvGet(paperMarkKey(it.id))) continue;
    await zeroAtCenter(it, now);
  }
}
/** امتحان بالمركز بالآيباد أو بالتلفون (مو الإلكتروني من البيت، ومو الورقة المطبوعة) */
export async function atCenterDevice(it: Row) {
  if (it.catch_place === "online") return false;
  return await isIpadItem(it) || await isPhoneItem(it);
}
/** حاضر بلا أجوبة: يتسلم كورقة فارغة وياخذ صفر بلا ذكاء ولا مصحح */
async function zeroAtCenter(it: Row, now: string) {
  await update("sched_items", { id: it.id }, { status: "done", submitted_at: now });
  const e = await one("bank_exams", { id: it.exam_id });
  await logActivity(Number(it.user_id), `0️⃣ حضر امتحان ${e?.title ?? ""} بالمركز وما دز ولا جواب: صفر`);
  try { await (await import("./gradeApi.ts")).gradeBlank(it.id); } catch (x) { console.error(x); }
}
/** حالة الامتحان بعين الطالب */
export function roomState(it: Row, s: SchedSettings, now = stamp()) {
  if (it.status === "started" || it.status === "exception") return "open";
  if (it.status === "missed") return "missed";
  return itemState(it.status, it.at, s.window, now);
}
export async function versionOf(it: Row, e: Row) {
  // 🔁 إعادة اختارلها صاحب البوت نسخة معينة
  const pickedV = Number(await kvGet(`item_ver_${it.id}`)) || 0;
  if (pickedV && await one("bank_versions", { id: pickedV, exam_id: e.id })) return pickedV;
  // 🛟 طالب التعويض: نسخة التعويض اللي اختارها قصي العميري (للفصل لو للموضوع)، من البنك التعويضي وإلا الأصلي
  if (it.kind === "catchup") { const mv = await (await import("./makeupVersions.ts")).makeupVersionOf(e); if (mv) return mv; }
  const sc = await one("schedules", { user_id: it.user_id });
  let wanted: number | null = null;
  // 🚀 الفصل المبكر ينقدم قبل جماعته: ياخذ نسخة الجدول الخاص، مو نسخة وقت مكانه
  if (sc?.mode === "general" && it.kind !== "early") {
    const d = await one("place_dates", { center_id: sc.center_id, exam_id: e.id });
    wanted = JSON.parse(d?.versions || "{}")[String(it.at).slice(11)] ?? null;
  } else wanted = JSON.parse(e.group_versions || "{}").private ?? null;
  return pickMandatory(await find("bank_versions", { exam_id: e.id }) as { id: number; kind: string; ok: unknown }[], wanted);
}
/** صور صفحات نسخة الطالب بمنهجه */
async function pagesOf(e: Row, v: Row, curr: string) {
  const langs = curr === "إنجليزي" ? ["en", "ar"] : ["ar"];
  for (const lang of langs) {
    const custom: string[] = JSON.parse(v["pages_" + lang] || "[]");
    if (custom.length) return custom;
    const dir = `${e.slug}/e${e.ord}/${v.model}/`;
    const re = new RegExp(`student_${lang}_(\\d+)\\.png$`);
    const found = (await files().list(dir)).filter((f) => re.test(f)).sort((a, b) => Number(re.exec(a)![1]) - Number(re.exec(b)![1]));
    if (found.length) return found;
  }
  return [];
}
// القسم: قبل ما تنفتح الأسئلة، الطالب يكتب بيده الجملة كاملة «أني الطالب (اسمه الرباعي) أقسم بالله أنني لن أغش في هذا الامتحان»
const oathKey = (item: number) => `oath_${item}`;
export const oathSentence = (name: string) => `أني الطالب ${String(name ?? "").replace(/\s+/g, " ").trim()} أقسم بالله أنني لن أغش في هذا الامتحان`;
export async function takeOath(uid: number, id: unknown, s: SchedSettings, typed: unknown) {
  const it = await liveRoom(uid, id, s);
  if (!await kvGet(oathKey(it.id))) {
    const st = await student(it.user_id);
    need(sameOath(String(typed ?? ""), oathSentence(st?.name ?? "")), "رتب جملة القسم كاملة، كل كلمة بمكانها");
    await kvSet(oathKey(it.id), stamp());
    const e = await one("bank_exams", { id: it.exam_id });
    await logActivity(uid, `🤲 كتب جملة القسم إنه ما يغش بامتحان ${e?.title ?? ""}`);
  }
  return await roomView(it, s);
}
/** امتحان الحضوري بالآيباد (مو التعويض الإلكتروني، ومو اللي انفتحله من البيت) */
async function isIpadItem(it: Row) {
  return it.catch_place === "ipad" || (it.catch_place !== "online" && it.catch_place !== "phone" && it.kind !== "catchup" && await ipadExam(Number(it.user_id)));
}
/** 📱 امتحان الحضوري بالجدول الخاص بتلفونه بالمركز: ينفتح بعد الحضور مثل الآيباد، بس يصور أجوبته مثل الإلكتروني */
async function isPhoneItem(it: Row) {
  // ⏩ المقدَّم اللي اختاره «بمركزي بتلفوني»
  if (it.catch_place === "phone") return true;
  if (it.catch_place !== "ipad" && it.catch_place !== "online" && it.kind !== "catchup" && it.kind !== "optional" && await phoneExam(Number(it.user_id))) return true;
  // 📱 امتحان «جيبوا أجهزتكم»
  return await deviceItem(it);
}
async function roomView(it: Row, s: SchedSettings) {
  const e = (await one("bank_exams", { id: it.exam_id }))!;
  const v = (await one("bank_versions", { id: it.version_id }))!;
  const st = await student(it.user_id);
  const qs = await find("bank_questions", { version_id: v.id }, { order: ["n"] });
  const answers = await find("exam_answers", { item_id: it.id }, { order: ["id"] });
  const sworn = !!await kvGet(oathKey(it.id));
  return {
    // 📖 شرح الإرسال: بس بأول امتحان للطالب (طلبه 2026-11-28)، مو كل امتحان لأن وقته محسوب
    penIntro: !await kvGet(`pen_intro_${it.user_id}`),
    optional: it.kind === "optional",
    id: it.id, sid: it.user_id, title: titleFor(e, st?.curr), model: v.model, oath: oathSentence(st?.name ?? ""), sworn: !!await kvGet(oathKey(it.id)), gallery: s.gallery, closeAt: closeOf(it, e.minutes ?? 75, s), now: stamp(), minutes: e.minutes ?? 75, extra: s.extra, answerOnly: answerOnlyOf(e),
    // صور الأسئلة ما توصل للصفحة أصلاً قبل القسم. وبالآيباد ما توصل نهائياً (طلبه 2026-11-28: «حتى لا تتسرب»):
    // كل سؤال مكتوب فوگ ورقته، فصورة الأسئلة كاملة ما يحتاجها
    pages: await kvGet(oathKey(it.id)) && !await isIpadItem(it) ? await pagesOf(e, v, st?.curr ?? "") : [],
    questions: qs.map((q) => ({ n: q.n, max: q.max_mark ?? 0, answers: answers.filter((a) => a.q === q.n).map((a) => ({ id: a.id, file: a.file })),
      // ورقة الكتابة بالقلم: صورة السؤال (بعد القسم بس)، ونصه إذا انرفع من الوورد
      // مكتوب من الوورد إذا انرفع (بلغة منهجه)، وإلا صورة السؤال
      img: !sworn ? null : typedText(q, st?.curr) ? typedRef(q.id, st?.curr) : q.q_file && !String(q.q_file).startsWith("tg:") ? String(q.q_file) : null })),
    // هدر ورقة الكتابة بالقلم: نفس هدر الفصل بالورقة المصححة، واسمه الرباعي
    head: { slug: String(e.slug ?? ""), chapter: String(e.chapter ?? ""), title: titleFor(e, st?.curr), info: st?.curr === "إنجليزي" ? String(e.title_en || e.info || "") : String(e.info ?? ""), name: String(st?.name ?? ""), lang: st?.curr === "إنجليزي" ? "en" : "ar" },
  };
}
async function ownItem(uid: number, id: unknown) {
  const it = await one("sched_items", { id: Number(id), user_id: uid });
  need(it, "الامتحان غير موجود");
  return it!;
}
/** يدخل الطالب: أول مرة تنحدد نسخته ويبدي وقته */
export async function openRoom(uid: number, id: unknown, s: SchedSettings, tablet?: unknown) {
  // التعويض إلكتروني حتى لطالب الحضوري، إلا اللي اختار يعوض حضوري بمركزه بالآيباد
  const row = await one("sched_items", { id: Number(id), user_id: uid });
  const catchup = row?.kind === "catchup";
  // «💻 إلكتروني من بيته»: الإدارة فتحتله هذا الامتحان إلكتروني حتى لو هو حضوري
  const online = row?.catch_place === "online";
  const ipad = online ? false : row?.catch_place === "ipad" ? true : catchup || row?.catch_place === "phone" ? false : await ipadExam(uid);
  // 📱 الجدول الخاص بلا آيباد: بتلفونه بالمركز
  const phone = !!row && !ipad && (await isPhoneItem(row));
  need(catchup || online || (await student(uid))?.exam !== "حضوري" || ipad || phone || await photosAllowed(uid), "امتحانك حضوري، ينقدم بالمركز");
  await closeFinished(uid, s);
  let it = await ownItem(uid, id);
  if (ipad || phone) {
    // الحضوري بالآيباد (أو بتلفونه): الأسئلة تنفتح بس بعد ما يسجلون حضوره بالمركز، والوقت يبدي من هسه
    need(["attended", "started", "done"].includes(String(it.status)), phone ? "أسئلتك تنفتح بتلفونك من يسجلون حضورك بالمركز" : "أسئلتك تنفتح بالآيباد من يسجلون حضورك بالمركز");
    // بالمركز ينفتح من الآيباد بس: الصفحة تقيس الشاشة (التلفون ضيق، الآيباد عريض)
    if (ipad && it.status === "attended") need(tablet === true || tablet === "1", "📱 امتحانك بالمركز ينفتح من الآيباد بس، مو من التلفون. افتحه من الآيباد", 403);
    // 📱 بتلفونه: يبقى حاضر حتى لو ما فتحها، بس بعد ما يخلص وقتها ما تنفتح (حتى ما يفتحها من بيته بعدين)
    if (phone && it.status === "attended") {
      const e0 = await one("bank_exams", { id: it.exam_id });
      need(!it.attended_at || stamp() < answersClose(String(it.attended_at), e0?.minutes ?? 75, s.extra), "خلص وقت هذا الامتحان. إنت مسجل حاضر، وإذا حليت على ورقة فالإدارة ترفع أوراقك من ملفك");
    }
    if (it.status === "attended") {
      const now = stamp();
      await update("sched_items", { id: it.id }, { status: "started", started_at: now, opened_at: now });
      const e = await one("bank_exams", { id: it.exam_id });
      await logActivity(uid, `📱 فتح امتحان ${e?.title ?? ""} ${phone ? "بتلفونه" : "بالآيباد"} بالمركز`);
      it = await ownItem(uid, id);
    }
    // الحضوري بالآيباد ما يطلعله القسم (طلبه 2026-11-28): المراقب بالمركز، فالأسئلة تنفتح مباشرة. الإلكتروني بس يحلف
    if (!await kvGet(oathKey(it.id))) await kvSet(oathKey(it.id), phone ? "حضوري بالتلفون" : "حضوري بالآيباد");
  }
  const state = roomState(it, s);
  need(state !== "locked", "الامتحان لسه ما بدا");
  need(state !== "done", "سلمت هذا الامتحان");
  need(state !== "missed", it.started_at ? CLOSED_TEXT : LATE_TEXT);
  if (it.status === "waiting" || it.status === "exception") {
    const e = await one("bank_exams", { id: it.exam_id });
    const version = e ? await versionOf(it, e) : null;
    need(version, "أسئلة هذا الامتحان لسه ما جاهزة. تواصل ويا قصي العميري");
    await update("sched_items", { id: it.id }, { status: "started", version_id: version, started_at: stamp() });
    await logActivity(uid, `📝 دخل امتحان ${e!.title}`);
    it = await ownItem(uid, id);
  }
  return await roomView(it, s);
}
async function liveRoom(uid: number, id: unknown, s: SchedSettings) {
  await closeFinished(uid, s);
  const it = await ownItem(uid, id);
  need(it.status === "started", it.status === "done" ? "سلمت هذا الامتحان" : CLOSED_TEXT, 403);
  return it;
}
/**
 * الطالب طلع من صفحة الامتحان وهو يمتحن (راح لتطبيق ثاني أو سكّر التليجرام): تنبيه إله، وخبر لصاحب البوت
 * وللمساعد اللي عنده صلاحية «🚪»، ولولي أمره إذا مربوط. ما نگول غش: «ما نعرف السبب».
 * بنفس الدقيقة الخروج ينحسب بس الرسائل ما تتكرر. الرجوع ينكتب بسجله ويا المدة.
 */
export async function examLeft(uid: number, id: unknown, s: SchedSettings, phase: unknown, secs: unknown) {
  const it = await liveRoom(uid, id, s);
  // 🧪 الامتحان الاختياري ما بيه طلعة (طلبه 2026-12-05: «ما نقول الطالب طلع من الامتحان الاختياري، ما توصل رسائل»):
  // لا سطر بصفحة «🚪»، ولا تنبيه إله ولا لولي أمره ولا لأحد، ولا سؤال «ليش طلعت»
  if (it.kind === "optional") return { ok: true };
  const e = await one("bank_exams", { id: it.exam_id });
  const title = String(e?.title ?? "الامتحان");
  const leaveInfo = async () => {
    const st0 = await student(uid);
    const ipad0 = await isIpadItem(it);
    const cn = (ipad0 || await isPhoneItem(it)) && st0?.center_id ? String((await one("centers", { id: st0.center_id }))?.name ?? "") : "";
    return { name: String(st0?.name ?? `طالب #${uid}`), exam: title, ipad: ipad0, center: cn };
  };
  const { recordLeave } = await import("./examLeaves.ts");
  if (phase === "back") {
    await recordLeave(it, "back", Number(secs) || 0, await leaveInfo());
    await logActivity(uid, `↩️ رجع لصفحة امتحان ${title} بعد ${Math.max(0, Math.round(Number(secs) || 0))} ثانية`);
    return { ok: true };
  }
  const key = `left_${it.id}`;
  let prev: { n?: number; at?: number } = {};
  try { prev = JSON.parse(await kvGet(key) ?? "{}"); } catch { /* أول مرة */ }
  const n = (Number(prev.n) || 0) + 1, now = Date.now();
  const quiet = !!prev.at && now - prev.at < 60_000;
  await kvSet(key, JSON.stringify({ n, at: quiet ? prev.at : now }));
  await logActivity(uid, `🚪 طلع من صفحة امتحان ${title} وهو يمتحن${n > 1 ? ` (المرة ${n})` : ""}`);
  await recordLeave(it, "left", 0, await leaveInfo());
  if (quiet) return { ok: true, n };
  const st = await student(uid);
  const name = esc(st?.name ?? `طالب #${uid}`), when = ampm(stamp().slice(11, 16)), g = await guardianOf(uid);
  const tell = async (to: number, text: string) => { try { await send(to, text); } catch (x) { console.error(x); } };
  // بالمركز (الآيباد): المراقب اللي سجل حضوره يعرف هم
  const watcher = Number(it.attended_by) || 0;
  // 🏫 مسؤول المركز (طلبه 2026-11-28): الحضوري بالمركز، الخبر يوصل لمدير مركزه هم (نفس المدير اللي توصله تقارير الإيجار)
  const byPhone = await isPhoneItem(it), dev = byPhone ? "بتلفونه" : "بالآيباد";
  const atCenter = st?.exam === "حضوري" && (byPhone || await isIpadItem(it));
  const centerHeads = atCenter ? (await (await import("./centerRent.ts")).rentCfg(Number(st!.center_id))).managers : [];
  await tell(uid, `⚠️ <b>طلعت برا صفحة الامتحان</b>\nوصل تنبيه ${["لأستاذك", g && "لولي أمرك", centerHeads.length && "لمسؤول المركز", watcher && "للمراقب"].filter(Boolean).join(" و")} إنك طلعت برا صفحة الامتحان وإنت تمتحن. ارجع للامتحان هسه وكمّل.`);
  // ❓ وسؤال آلي باسم قصي العميري «ليش طلعت من الامتحان؟» كل مرة يطلع (طلبه 2026-12-05)
  await (await import("./examLeaves.ts")).askWhy(it, title);
  const leaveStaff = await staffIds("leave");
  if (watcher && !leaveStaff.includes(watcher)) await tell(watcher, `🚪 <b>${name} طلع من صفحة الامتحان</b>\n${esc(title)} · الساعة ${when}${n > 1 ? ` · المرة ${n}` : ""}\nهو يمتحن ${dev} بالمركز، وإنت سجلت حضوره. شوفه.`);
  for (const m of centerHeads) if (m !== watcher && !leaveStaff.includes(m)) await tell(m, `🚪 <b>${name} طلع برا صفحة الامتحان</b>\n${esc(title)} · الساعة ${when}${n > 1 ? ` · المرة ${n}` : ""}\nهو يمتحن ${dev} بمركزكم. شوفوه.`);
  // إنت وأصحاب صلاحية «🚪»: بصفحة «🚪 طلعوا من الامتحان» بالتطبيق بدل التليگرام (طلبه 2026-11-28)
  if (g) await tell(Number(g.guardian_id), `السلام عليكم 🌷\nنحب نبلغكم إن <b>${name}</b> طلع من صفحة الامتحان وهو يمتحن (${esc(title)}) الساعة ${when}، وما نعرف السبب.`);
  return { ok: true, n };
}
export async function deleteAnswer(uid: number, item: unknown, answer: unknown, s: SchedSettings) {
  const it = await liveRoom(uid, item, s);
  await remove("exam_answers", { id: Number(answer), item_id: it.id });
  return await roomView(it, s);
}
export async function submitRoom(uid: number, item: unknown, s: SchedSettings) {
  const it = await liveRoom(uid, item, s);
  // الورقة الفارغة تتسلم هم (طلبه 2026-11-28: «يجوز يسلم ورقة فارغة»)، وتاخذ صفر بلا ذكاء ولا مصحح، فما تكلف فلوس
  const blank = !(await find("exam_answers", { item_id: it.id })).length;
  // بس امتحان الآيباد الحضوري (الإلكتروني يصور أجوبته، وزر تسليمه يطلع بعد ما يجاوب)
  const ipad = it.catch_place === "ipad" || (it.catch_place !== "online" && it.catch_place !== "phone" && it.kind !== "catchup" && await ipadExam(uid));
  need(!blank || ipad, "ما دزيت ولا جواب");
  await update("sched_items", { id: it.id }, { status: "done", submitted_at: stamp() });
  const e = await one("bank_exams", { id: it.exam_id });
  await logActivity(uid, `✅ سلم امتحان ${e?.title ?? ""}${blank ? " (ورقة فارغة: صفر)" : ""}`);
  if (blank) { await (await import("./gradeApi.ts")).gradeBlank(it.id); return; }
  try { await notifyGraders(); } catch (x) { console.error(x); }
  // أول امتحان: لازم يربط ولي أمره، فتوصله رسالة بزر «حوّل لولي أمرك»
  try { const { guardianOf, sendGuardianAsk } = await import("./access.ts"); if (!await guardianOf(uid)) await sendGuardianAsk(uid); } catch (x) { console.error(x); }
}
const kindOf = (b: Buffer) => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "jpg" : b.subarray(0, 4).toString("latin1") === "\x89PNG" ? "png" : null);
/** صورة جواب سؤال واحد. الجواب ينحفظ باسم الطالب والامتحان والسؤال تلقائياً */
export async function uploadAnswer(form: FormData, s: SchedSettings) {
  await ensure();
  const uid = verifyHomeToken(form.get("token"));
  need(uid !== null, "هذا الرابط قديم. اكتب /start بالبوت وافتح القائمة من جديد", 401);
  await checkDevice(uid!, form.get("device"));
  await checkPhone(uid!, form.get("pf"));
  await checkStopped(uid!, form.get("item"));
  const it = await liveRoom(uid!, form.get("item"), s);
  need(await kvGet(oathKey(it.id)), "رتب جملة القسم أول، وبعدها تنفتح الكاميرا");
  const q = Number(form.get("q"));
  need(await one("bank_questions", { version_id: it.version_id, n: q }), "السؤال غير موجود");
  const f = form.get("file");
  need(f instanceof Blob && f.size > 0 && f.size <= MAX_UPLOAD, "الصورة لازم أصغر من 15 ميگا");
  const buf = Buffer.from(await (f as Blob).arrayBuffer());
  const kind = kindOf(buf);
  need(kind, "لازم صورة");
  // ورقة «✏️ اكتب بالقلم» بيها السؤال مكتوب فوك، فنعلمها حتى المصحح ما يطلعله السؤال مرة ثانية
  const pen = /^pen_q\d+\./.test(String((f as File).name ?? ""));
  const ref = path.posix.join("student_answers", String(uid), String(it.id), `q${q}_${pen ? "pen_" : ""}${randomUUID()}.${kind}`);
  await files().write(ref, buf, kind === "png" ? "image/png" : "image/jpeg");
  // صورة وحدة لكل سؤال: الجديدة تبدل القديمة
  await remove("exam_answers", { item_id: it.id, q });
  await insert("exam_answers", { item_id: it.id, q, file: ref, created: stamp() });
  return await roomView(it, s);
}
/** صور الأسئلة والأجوبة: بس لصاحب الامتحان، وبس ملفات امتحانه */
export async function roomFile(token: unknown, itemId: unknown, ref: unknown, pf?: unknown, device?: unknown) {
  await ensure();
  // صاحب البوت يشوف ورقة الطالب مثل ما تطلعله (👁 عرض بس): بدون قفل جهاز ولا تلفون
  const viewed = verifyViewToken(token);
  const uid = viewed ?? verifyHomeToken(token);
  need(uid !== null, "الرابط انتهى", 401);
  if (viewed === null) {
    await checkPhone(uid!, pf);
    await checkDevice(uid!, device);
  }
  const it = await one("sched_items", { id: Number(itemId), user_id: uid! });
  need(it?.version_id, "ما عندك صلاحية", 403);
  const e = (await one("bank_exams", { id: it!.exam_id }))!;
  const v = (await one("bank_versions", { id: it!.version_id }))!;
  const st = await student(uid!);
  const vqs = await find("bank_questions", { version_id: v.id });
  const qFiles = [...vqs.map((q) => String(q.q_file ?? "")).filter((f) => f && !f.startsWith("tg:")), ...vqs.filter((q) => typedText(q, st?.curr)).map((q) => typedRef(q.id, st?.curr))];
  // طالب الآيباد وهو يمتحن: صور الأسئلة كاملة ممنوعة حتى لو عنده رابطها
  const noPages = it!.status !== "done" && await isIpadItem(it!);
  const allowed = [...(noPages ? [] : await pagesOf(e, v, st?.curr ?? "")), ...qFiles, ...(await find("exam_answers", { item_id: it!.id })).map((a) => a.file as string), ...await gradedPages(it!.id), ...(it!.graded_at && v.answer_pdf ? [String(v.answer_pdf)] : [])];
  need(typeof ref === "string" && allowed.includes(ref), "ما عندك صلاحية", 403);
  if (String(ref).startsWith("qt/")) {
    const q = vqs.find((x) => typedRef(x.id, st?.curr) === ref)!;
    const png = await typedPng(q, st?.curr);
    if (png) return { body: png, type: "image/png" };
    // ما گدر يرسمه: صورة السؤال الأصلية
    const old = q.q_file && !String(q.q_file).startsWith("tg:") ? await files().read(String(q.q_file)) : null;
    need(old, "الملف غير موجود", 404);
    return { body: old!, type: /\.png$/i.test(String(q.q_file)) ? "image/png" : "image/jpeg" };
  }
  const body = await files().read(ref as string);
  need(body, "الملف غير موجود", 404);
  return { body: body!, type: /\.png$/i.test(ref as string) ? "image/png" : /\.pdf$/i.test(ref as string) ? "application/pdf" : "image/jpeg" };
}

// ---------- السؤال مكتوب من الوورد: صورته ترتسم مرة وحدة وتنحفظ، وإذا تغير نصه ترتسم من جديد
const typedLang = (curr: unknown) => (curr === "إنجليزي" ? "en" : "ar");
const typedText = (q: Row, curr: unknown) => String((typedLang(curr) === "en" ? q.q_text_en : q.q_text) ?? "").trim();
const typedRef = (qid: number, curr: unknown) => `qt/${qid}/${typedLang(curr)}`;
async function typedPng(q: Row, curr: unknown): Promise<Buffer | null> {
  const text = typedText(q, curr), lang = typedLang(curr);
  // v2: سطر المعادلة بالعربي صار من اليسار لليمين، فالصور القديمة تنرسم من جديد
  const key = `qtext/v2_${q.id}_${lang}_${createHash("sha1").update(text).digest("hex").slice(0, 12)}.png`;
  const cached = await files().read(key);
  if (cached) return cached;
  const { questionPng } = await import("./documents.ts");
  const png = await questionPng(text, lang);
  if (png) await files().write(key, png, "image/png");
  return png;
}

/** «📂 ورقتي»: كل شي يخص امتحان سلمه الطالب: درجته، درجة كل سؤال، ورقته المصححة (أو جوابه إذا بعده ما اتصحح)، والأسئلة */
export async function myPaper(uid: number, itemId: unknown) {
  const it = await one("sched_items", { id: Number(itemId), user_id: uid });
  need(it?.version_id && (it.submitted_at || it.status === "done"), "هذا الامتحان بعده ما مسلم", 404);
  const p = (await studentPapers(uid)).find((x) => x.id === it!.id);
  need(p, "ما لگينا ورقتك", 404);
  const e = (await one("bank_exams", { id: it!.exam_id }))!;
  const v = (await one("bank_versions", { id: it!.version_id }))!;
  return {
    id: p!.id, title: p!.title, chapter: p!.chapter, submitted: p!.submitted, graded: p!.graded, total: p!.total,
    marks: p!.marks, objections: p!.objections, pages: p!.pages, gradedPages: p!.gradedPages,
    questions: await pagesOf(e, v, (await student(uid))?.curr ?? ""),
    // صححها نظام التصحيح AI: الطالب يشوف كل خطوة صح لو غلط وليش
    ai: await aiShown(it!),
    // ملف الحلول الكامل بتقسيم الدرجات: بعد التصحيح بس، سواء صححها نظام التصحيح AI لو مصحح
    solutions: it!.graded_at && v.answer_pdf ? String(v.answer_pdf) : null,
    // 🎬 فيديو حل النسخة: بعد التصحيح بس
    video: it!.graded_at && v.video ? String(v.video) : null,
  };
}
/** تصحيح «🧠 تصحيح قصي» بشكل عرض نظام التصحيح AI: الخطوة من خطوات الأستاذ، وجنبها شنو سوى الطالب وليش هالدرجة */
async function qusayShown(it: Row, review = false) {
  const qg = await import("./qusayGrade.ts");
  const r = await qg.qgResultOf(it.id);
  // صفحة المراجعة تشوف حتى الورقة اللي تنتظر خطه (بعدها ما انبعثت)
  if (!r || (!r.sent && !(review && r.kind === "live"))) return [];
  const answers = await find("exam_answers", { item_id: it.id }, { order: ["id"] });
  // 🖍 ورقته مصححة بالأحمر: من التصحيح نفسه إذا العلامات شغالة، ولطالب التجربة من «🖍 جرب العلامات» كمان
  const demo = it.user_id < 0 ? await qg.qgMarksOf(it.id) : null;
  // طالب التجربة: «🖍 جرب العلامات» الأحدث يطلع هو، علاماته وملاحظاته ودرجاته
  const fresh = demo && (!r.pages?.length || String(demo.at) >= String(r.at)) ? demo : null;
  const mk = fresh ?? (r.pages?.length ? { qs: r.qs, pages: r.pages } : null);
  // ✓ ✗ والمدح والملاحظات بخط إيد الأستاذ («✍️ خط إيدي»)، إذا كاتبها
  const ink = mk ? await qg.inkFor(Number(it.exam_id)) : [];
  const hidden = await qg.hiddenMarks(it.id);
  const edits = await qg.markEdits(it.id); // ✏️ تعديلات الأستاذ على العلامات
  // تصحيح قصي كله بالعربي، لكل الطلاب حتى طالب المنهج الإنجليزي (طلبه 2026-11-23: «لا يكتب ولا كلمة بالإنجليزي»).
  // خطواته المكتوبة بالإنجليزي تنترجم مرة وحدة بكلمات الكتاب العراقي
  const lang = "ar" as const;
  const shownQs = (fresh ? fresh.qs : r.qs).filter((q) => q.answered);
  const flat = await qg.stepsIn(lang, shownQs.flatMap((q) => q.steps.map((st) => st.text)));
  let k = 0;
  const tr = shownQs.map((q) => q.steps.map(() => flat[k++]));
  return shownQs.map((q, qi) => ({
    n: q.n, score: q.score, max: q.max, note: q.reason ?? "",
    photos: answers.filter((a) => a.q === q.n).map((a) => a.file as string),
    ...(mk ? { marked: qg.applyEdits(qg.dropHidden(qg.marksByPage(mk.qs, mk.pages, q.n, answers.filter((a) => a.q === q.n).map((a) => a.file as string), ink), hidden), edits) } : {}),
    steps: q.steps.map((st, si) => ({ status: "", awarded: st.awarded, possible: st.points, expected: tr[qi][si], student: qg.wLines(st.w ?? ""), reason: st.note })), by: "qusay" as const,
  }));
}
/** 🤖 مراجعة تصحيح الذكاء: ورقة المجموعة كلها (حتى المحجوزة قبل ما توصل للطالب) */
export const aiReviewShown = (it: Row) => aiShown(it, true);
/** تصحيح نظام التصحيح AI اللي يشوفه الطالب: كل الورقة إذا هو صححها، أو بس أسئلته إذا حوّل الباقي لمصحح */
async function aiShown(it: Row, review = false) {
  // review: «🤖 مراجعة تصحيح الذكاء» تشوف الورقة حتى قبل ما توصل للطالب
  if (!it.graded_at && !review) return [];
  // صححها «🧠 تصحيح قصي»: الطالب يشوف نفس العرض، كل سؤال وكل خطوة شگد انطى عليها وليش
  if (it.grader_id === QUSAY_GRADER) return await qusayShown(it, review);
  const part = await aiPartialOf(it.id);
  if (it.grader_id !== AI_GRADER && !part) return [];
  const answers = await find("exam_answers", { item_id: it.id }, { order: ["id"] });
  const qs = new Map((await find("bank_questions", { version_id: it.version_id })).map((q) => [q.n as number, q.id as number]));
  // 🖍 تصحيح مؤمل مرسوم على الورقة بطريقة «تصحيح قصي» (إذا انرسم)
  const qg = await import("./qusayGrade.ts");
  const mk = await qg.muMarksOf(it.id);
  const ink = mk ? await qg.inkFor(Number(it.exam_id)) : [];
  const hidden = await qg.hiddenMarks(it.id), edits = await qg.markEdits(it.id); // ✏️ تعديلات الأستاذ على العلامات
  return await Promise.all(((await aiResultOf(it.id)) ?? []).filter((q) => !part || !part.includes(q.n)).map(async (q) => {
    // عمود الحل النموذجي: خطواتك المحفوظة نفسها (مو صياغة الذكاء بالإنگليزي)
    // (بطريقة الحل اللي انحسبت بيها درجته، إذا الحل النموذجي بيه أكثر من طريقة)
    const saved = qs.has(q.n) ? await rubricFull(qs.get(q.n)!) : null;
    const mine = saved ? methodSteps(saved, q.method) : null;
    const sameCount = !!mine && mine.length === q.steps.length;
    return {
      n: q.n, score: q.score, max: q.max, note: /[؀-ۿ]/.test(String(q.note ?? "")) ? q.note ?? "" : "",
      photos: answers.filter((a) => a.q === q.n).map((a) => a.file as string),
      ...(mk ? { marked: qg.applyEdits(qg.dropHidden(qg.marksByPage(mk.qs, mk.pages, q.n, answers.filter((a) => a.q === q.n).map((a) => a.file as string), ink), hidden), edits) } : {}),
      steps: q.steps.map((st, i) => ({ status: st.status, awarded: st.awarded, possible: st.possible,
        expected: sameCount ? mine![i].text : st.expected, student: st.student_tex || st.student, reason: [st.reason_ar, st.reason].find((t) => /[؀-ۿ]/.test(String(t ?? ""))) ?? "", // عربي بس، الإنگليزي ما يطلع للطالب
        // خطوة ما انقرت: الطالب يشوف رسالة «أرسل صورة ثانية» بدل كتابة ما تنقرا
        failed: !!st.analysis_failed, message: st.student_message ?? "" })),
    };
  }));
}

// ---------- الإدارة
/** فتح امتحان فايت لطالب عنده عذر مقنع */
export async function openException(admin: number, itemId: unknown) {
  need(await can(admin, "exception"), "ما عندك صلاحية الاستثناء", 403);
  const it = await one("sched_items", { id: Number(itemId) });
  need(it?.status === "missed", "هذا الامتحان مو فايت");
  // الحضوري: الفتح هسه يصير إلكتروني من بيته (يصور أجوبته). وينعلم إنه استثناء حتى يروح لمصححين الاستثناء
  const away = (await student(it!.user_id))?.exam === "حضوري";
  await update("sched_items", { id: it!.id }, { status: "exception", opened_at: stamp(), started_at: null, exc_by: admin, ...(away ? { catch_place: "online" } : {}) });
  await allowWhileStopped(it!.user_id, it!.id);
  const e = await one("bank_exams", { id: it!.exam_id });
  await logActivity(it!.user_id, `🔓 الإدارة فتحت له امتحان ${e?.title ?? ""} باستثناء`);
  await send(it!.user_id, `🔓 <b>انفتح إلك امتحان ${e?.title ?? ""}</b>. ادخل عليه هسه من امتحاناتي.`, { kb: roomButton(it!.user_id) });
}
const roomButton = (uid: number) => (STORE_URL ? [[{ text: "📝 امتحاناتي", web_app: { url: adminPageLink("myexams", uid) } }]] : undefined);

/** للتجربة: صاحب البوت يخلي الامتحان يبدي هسه */
export async function startNowForTest(itemId: unknown) {
  const it = await one("sched_items", { id: Number(itemId) });
  need(it?.status === "waiting", "هذا الامتحان مو بالانتظار");
  await put("sched_items", { ...it!, at: stamp(), notified: "test" });
}

/** ⏰ قبل الامتحان بـ10 دقايق (طلبه 2026-11-25): رسالة بالمحادثة وإشعار مستعجل على التلفون، حتى يتجهز.
 * مرة وحدة لكل امتحان (reminded). الحضوري والموقوف ما توصلهم */
/** ⏳ قبل ما تخلص السماحية بـ5 دقايق (طلبه 2026-12-05): الإلكتروني اللي بعده ما فتح الأسئلة يرنله تنبيه ثاني بنغمة الامتحان،
 *  وبعدها ولا شي. ماكو تنبيه قبل الامتحان («يرن فقط بوقت الامتحان، لا قبله ولا بعده») */
export const GRACE_LEFT = 5;
export async function notifyGrace(key: unknown, s: SchedSettings, limit = 1200) {
  await ensure();
  if (key !== cronKey()) throw new ApiError(401, "no");
  if (s.window <= GRACE_LEFT) return { sent: 0, due: 0 };
  const now = stamp();
  // «reminded» قبل وقت الامتحان = تنبيه «قبل بـ10 دقايق» القديم، فهذا بعده ما وصله
  const due = (await find("sched_items", { status: "waiting" }))
    .filter((it) => it.notified && (!it.reminded || String(it.reminded) < String(it.at))
      && now >= addMinutes(String(it.at), s.window - GRACE_LEFT) && now < addMinutes(String(it.at), s.window)).slice(0, limit);
  const exams = new Map<unknown, Row | null>();
  const jobs: { uid: number; title: string }[] = [];
  for (const it of due) {
    await update("sched_items", { id: it.id }, { reminded: now });
    if (!await alarmWanted(it)) continue;
    if (!exams.has(it.exam_id)) exams.set(it.exam_id, await one("bank_exams", { id: it.exam_id }));
    jobs.push({ uid: it.user_id, title: String(exams.get(it.exam_id)?.title ?? "") });
  }
  const { examGracePush } = await import("./appPush.ts");
  for (let i = 0; i < jobs.length; i += 20) await Promise.all(jobs.slice(i, i + 20).map((j) => examGracePush(j.uid, j.title, GRACE_LEFT).catch(() => false)));
  const sent = await sendMany(jobs, (j) => send(j.uid, `⏳ <b>باقي ${GRACE_LEFT} دقايق وتنسد أسئلة امتحانك: ${esc(j.title)}</b>
بعدك ما فتحتها. ادخل هسه.`, { kb: roomButton(j.uid) }));
  return { sent, due: jobs.length };
}
/** منو يوصله تنبيه الامتحان: الإلكتروني، والحضوري بس بامتحانه اللي يمتحنه من بيته.
 *  الموقوف بالسيطرة والمستقيل ما يوصلهم شي (طلبه 2026-12-05) */
export async function alarmWanted(it: Row) {
  const st = await student(it.user_id);
  if (!st || (st.exam === "حضوري" && it.catch_place !== "online")) return false;
  if (await activeStop(it.user_id)) return false;
  return !await (await import("./withdrawn.ts")).isWithdrawn(Number(it.user_id));
}

/** رسالة «بدأ الامتحان». يشغلها مؤقت من برا لأن السيرفر ينام: /api/cron?key=... */
export async function notifyStarted(key: unknown, s: SchedSettings, limit = 1200) {
  await ensure();
  if (key !== cronKey()) throw new ApiError(401, "no");
  const now = stamp();
  // ناخذ اللي بدأ وقتهم ونعلّمهم أول، وبعدين ندز بدفعات. إذا هواية (أكثر من limit) الباقي بالدقيقة الجاية
  const due = (await find("sched_items", { status: "waiting", notified: null }))
    .filter((it) => itemState("waiting", it.at, s.window, now) === "open").slice(0, limit);
  const exams = new Map<unknown, Row | null>();
  const jobs: { uid: number; title: string }[] = [];
  for (const it of due) {
    await update("sched_items", { id: it.id }, { notified: now });
    if (!await alarmWanted(it)) continue;
    if (!exams.has(it.exam_id)) exams.set(it.exam_id, await one("bank_exams", { id: it.exam_id }));
    jobs.push({ uid: it.user_id, title: String(exams.get(it.exam_id)?.title ?? "") });
  }
  // إشعار التلفون أول (مستعجل، يوصل دائماً)، وبعده رسالة المحادثة
  const { examPush } = await import("./appPush.ts");
  for (let i = 0; i < jobs.length; i += 20) await Promise.all(jobs.slice(i, i + 20).map((j) => examPush(j.uid, j.title, s.window).catch(() => false)));
  const sent = await sendMany(jobs, (j) => send(j.uid, `🟢 <b>بدأ امتحانك: ${j.title}</b>
ادخل عليه خلال ${s.window} دقيقة.`, { kb: roomButton(j.uid) }));
  return { sent, due: jobs.length };
}
