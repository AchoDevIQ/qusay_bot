// القفل الجزئي إذا ولي الأمر ما استلم الدرجة (قرار الأستاذ 2026-11-17). الدراسة ما تنقفل أبداً (محاضرات، ملازم، امتحانات):
//   • الورقة المصححة بالتفصيل والاعتراض عليها: ينفتحن ورا ما ولي الأمر يستلم الدرجة.
//   • إذا درجة مرت عليها 3 أيام وما استلمها: ينقفل المتجر والتصويت والمنافسة لحد ما يستلم.
//   • «✈️ ولي أمري مسافر»: الطالب يطلب، وصاحب البوت يأجّل القفل أسبوع أو أسبوعين.
import { ADMIN_IDS } from "./config.ts";
import { kvGet, kvSet, one } from "./db.ts";
import { guardianOf, logActivity } from "./access.ts";
import { pendingSeen } from "./guardianWatch.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { need } from "./webApi.ts";

export const LOCK_DAYS = 3;
export const PAPER_WAIT = "✍️ ورقتك المصححة تنفتح ورا ما ولي أمرك يستلم الدرجة (يدوس «✅ استلمت»).";
export const OLD_WAIT = `✍️ ولي أمرك ما استلم درجة من ${LOCK_DAYS} أيام. المتجر والتصويت والمنافسة ينفتحن ورا ما يستلمها. إذا مسافر، دوس «✈️ ولي أمري مسافر» بامتحاناتي.`;
const travelKey = (sid: number) => `guardian_travel_${sid}`;

/** الدرجة تنتظر استلام ولي الأمر؟ (بس إذا عنده ولي أمر مربوط) */
export async function paperWaits(sid: number, itemId: number) {
  if (!await guardianOf(sid)) return false;
  return (await pendingSeen(sid)).includes(itemId);
}
// ✈️ «ولي أمري مسافر» (طلبه 2026-11-29: «بعدد الامتحانات مو أسابيع»): صاحب البوت يأجّل القفل N امتحانات،
// يعني القفل يصير من تتراكم N درجات زيادة فوگ الـ3. من يستلم ولي الأمر كل درجاته، التأجيل ينتهي وحده
async function travelExtra(sid: number): Promise<number> {
  const v = (await kvGet(travelKey(sid))) || "";
  try { const j = JSON.parse(v); if (j && Number(j.extra) > 0) return Number(j.extra); } catch { /* قديم */ }
  // التأجيل القديم بالتاريخ: يبقى لحد تاريخه
  if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v >= stamp().slice(0, 10)) return 1000;
  return 0;
}
/** نص التأجيل للطالب (فارغ: ماكو تأجيل) */
export async function travelUntil(sid: number) {
  const n = await travelExtra(sid);
  return !n ? "" : n >= 1000 ? String((await kvGet(travelKey(sid))) || "") : `${n} امتحانات زيادة`;
}
/** درجة مرت عليها 3 أيام وما استلمها، وما مأجّل لأن مسافر */
export async function oldUnseen(sid: number, now = Date.now()) {
  if (!await guardianOf(sid)) return false;
  if (await travelExtra(sid)) return false;
  for (const id of await pendingSeen(sid)) {
    const it = await one("sched_items", { id });
    const at = Date.parse(String(it?.graded_at ?? "").replace(" ", "T") + ":00+03:00");
    if (Number.isFinite(at) && now - at > LOCK_DAYS * 86400_000) return true;
  }
  return false;
}
// 🔒 قفل التطبيق (طلبه 2026-11-29، بدل «الدراسة ما تنقفل أبداً»): ولي الأمر ما استلم 3 درجات ← التطبيق كله ينقفل على الطالب
// غير الامتحانات (حتى ما يفوته امتحان بموعده)، ويبقى باب «👨‍👧 ولي الأمر» حتى يستلم من تلفون ابنه. ينفتح وحده أول ما يستلم
export const LOCK_GRADES = 3;
export const STUDY_LOCK = `التطبيق مقفول: ولي أمرك ما استلم ${LOCK_GRADES} درجات. خلي ولي أمرك يفتح أيقونة الدرجات بتلفونه («درجات ابني» لو «درجات بنتي»، لو «👨‍👧 ولي الأمر» من هنا) ويدوس «📩 اضغط هنا لاستلام الدرجة»، والتطبيق ينفتحلك وحده. الامتحانات مفتوحة.`;
export async function studyLocked(sid: number) {
  if (!await guardianOf(sid)) return false;
  const pending = (await pendingSeen(sid)).length, extra = await travelExtra(sid);
  if (!pending && extra && extra < 1000) { await kvSet(travelKey(sid), ""); return false; }
  return pending >= LOCK_GRADES + extra;
}
export async function needStudyOpen(sid: number) { need(!await studyLocked(sid), STUDY_LOCK, 423); }
export async function needSeenPaper(sid: number, itemId: unknown) { need(!await paperWaits(sid, Number(itemId)), PAPER_WAIT, 423); }
export async function needNoOld(sid: number) { need(!await oldUnseen(sid), OLD_WAIT, 423); }

// ✈️ الزر مخفي عن كل الطلاب (طلبه 2026-11-29: «هواي طلاب يستخدموها»): صاحب البوت يفتحه لطالب معين من ملفه
export const travelAllowedKey = (sid: number) => `travel_allowed_${sid}`;
export const travelAllowed = async (sid: number) => (await kvGet(travelAllowedKey(sid))) === "1";
/** الطالب يگول ولي أمره مسافر: يوصل خبر لصاحب البوت ويا أزرار التأجيل */
export async function askTravel(sid: number) {
  const st = await one("students", { user_id: sid });
  await logActivity(sid, "✈️ طلب: ولي أمري مسافر");
  for (const a of ADMIN_IDS) await send(a, `✈️ <b>الطالب «${esc(String(st?.name ?? sid))}» يگول ولي أمره مسافر</b>\nبعده ما استلم درجاته، فالمتجر والتصويت والمنافسة مقفولة عنده. تأجّل القفل؟`, {
    kb: [[{ text: "⏸ أجّل 3 امتحانات", callback_data: `gtr:${sid}:e3` }, { text: "⏸ أجّل 4 امتحانات", callback_data: `gtr:${sid}:e4` }], [{ text: "❌ لا", callback_data: `gtr:${sid}:0` }]],
  });
}
/** صاحب البوت قرر: يأجّل القفل لحد تاريخ، أو لا. الطالب يوصله الخبر */
export async function decideTravel(sid: number, exams: number) {
  if (exams > 0) {
    await kvSet(travelKey(sid), JSON.stringify({ extra: exams, at: stamp() }));
    await logActivity(sid, `✈️ الإدارة أجّلت قفل ولي الأمر ${exams} امتحانات`);
    await send(sid, `✈️ تمام، أجّلنا القفل ${exams} امتحانات. ولي أمرك يستلم الدرجات أول ما يرجع.`);
    return `⏸ تأجّل ${exams} امتحانات`;
  }
  await kvSet(travelKey(sid), "");
  await send(sid, "✈️ ما تأجّل القفل. خلي ولي أمرك يستلم الدرجة من صفحة «👨‍👧 ولي الأمر».");
  return "❌ ما تأجّل";
}
