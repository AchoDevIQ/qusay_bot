// 🔁 تغيير ولي الأمر (طلبه 2026-12-05: «كان على أبوه يريد يربطه على أمه… الابن يقوم يغيره متقصد»).
// ثلاث حمايات حتى الطالب ما يحوّل درجاته لصديقه:
//   ١- التغيير بس من ملف الطالب، لقصي العميري وللمساعد اللي عنده صلاحية «🔁 تغيير ولي الأمر».
//   ٢- ينكتب رقم تلفون ولي الأمر الجديد، والجديد يدوس «📱 شارك رقمي» بالتليگرام: إذا رقم تليگرامه مو نفسه ما ينربط.
//   ٣- ولي الأمر القديم يبقى يستلم لحد ما الجديد ينربط، وبعدها يوصله خبر إنه انلغى ربطه.
// ورابط «par_» العادي مال هذا الطالب يبطل من يبدي أول تغيير، حتى الأب (لو الطالب) ما يرجع يربط بيه
import { randomBytes } from "node:crypto";
import { kvGet, kvSet, one, put, remove } from "./db.ts";
import { guardianOf, logActivity } from "./access.ts";
import { ADMIN_IDS, toLatinDigits } from "./config.ts";
import { send } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { need } from "./webApi.ts";

export const CHANGE_PERM = "guardchange";
const pendKey = (sid: number) => `guard_change_${sid}`;
const parOffKey = (sid: number) => `guard_par_off_${sid}`;
type Pending = { phone: string; token: string; by: number; at: string };

/** آخر 10 أرقام (7xxxxxxxxx): «07701234567» و«+964 770 123 4567» نفس الشي */
export function phoneKey(p: unknown) {
  const d = toLatinDigits(String(p ?? "")).replace(/\D/g, "");
  return d.length >= 10 ? d.slice(-10) : "";
}
export const showPhone = (k: string) => (k ? `0${k}` : "");

export async function pendingChange(sid: number): Promise<Pending | null> {
  try { const j = JSON.parse(await kvGet(pendKey(sid)) ?? "null"); return j?.token ? j : null; } catch { return null; }
}
/** رابط «par_» العادي بطل لهذا الطالب؟ */
export const parOff = async (sid: number) => !!await kvGet(parOffKey(sid));

async function botName() { return await kvGet("bot_username") || "Qusay_Alomairi_Bot"; }
export async function changeLink(sid: number) {
  const p = await pendingChange(sid);
  return p ? `https://t.me/${await botName()}?start=pac_${sid}_${p.token}` : "";
}

/** يبدي التغيير: رابط جديد مربوط برقم ولي الأمر الجديد. القديم يبقى يستلم لحد ما الجديد ينربط */
export async function startChange(by: number, sid: number, phone: unknown) {
  const st = await one("students", { user_id: sid });
  need(st, "الطالب غير موجود");
  const k = phoneKey(phone);
  need(/^7\d{9}$/.test(k), "اكتب رقم تلفون ولي الأمر الجديد، مثل 07701234567");
  const old = await guardianOf(sid);
  await kvSet(pendKey(sid), JSON.stringify({ phone: k, token: randomBytes(9).toString("base64url"), by, at: stamp() } satisfies Pending));
  await kvSet(parOffKey(sid), "1");
  const { staffName } = await import("./data.ts");
  await logActivity(sid, `🔁 ${await staffName(by)} ${old ? "بدا تغيير ولي الأمر" : "طلع رابط ربط ولي الأمر"} لرقم ${showPhone(k)}`);
  return await changeLink(sid);
}
export async function cancelChange(by: number, sid: number) {
  if (!await pendingChange(sid)) return;
  await kvSet(pendKey(sid), "");
  const { staffName } = await import("./data.ts");
  await logActivity(sid, `↩️ ${await staffName(by)} ألغى تغيير ولي الأمر`);
}

async function tellStaff(text: string) {
  let to: number[] = ADMIN_IDS;
  try { to = await (await import("./data.ts")).staffIds(CHANGE_PERM); } catch (e) { console.error(e); }
  for (const a of to) await send(a, text).catch(() => undefined);
}

const SHARE_KB = { keyboard: [[{ text: "📱 شارك رقمي", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true };
export const PHONE_STATE = "g:phone";

/** ولي الأمر الجديد فتح الرابط: نطلب رقمه. يرجع رسالة الخطأ إذا الرابط بطل */
export async function openChange(uid: number, code: string): Promise<{ sid?: number; error?: string }> {
  const m = /^(-?\d+)_([A-Za-z0-9_-]+)$/.exec(code);
  const sid = m ? Number(m[1]) : NaN;
  const p = Number.isSafeInteger(sid) ? await pendingChange(sid) : null;
  if (!p || p.token !== m![2]) return { error: "⚠️ هذا الرابط بطل. اطلب رابط جديد من قصي العميري." };
  if (uid === sid) return { error: "⚠️ هذا الرابط لولي الأمر، مو للطالب." };
  const st = await one("students", { user_id: sid });
  const { kid } = await import("./guardianContact.ts");
  await send(uid, `👨‍👧 حتى تنربط بدرجات ${kid(st?.gender).who} <b>${esc(String(st?.name ?? ""))}</b>، دوس الزر الجوه «📱 شارك رقمي».\nنتأكد بيه إن رقم تليگرامك هو الرقم اللي سجلناه عدنا لولي الأمر.`, { replyKb: SHARE_KB });
  return { sid };
}

/** وصل رقمه: إذا نفس الرقم ينربط ويحل محل القديم، وإلا ينرفض ويوصل تنبيه */
export async function onContact(uid: number, sid: number, contact: { user_id?: number; phone_number?: string }): Promise<{ ok?: string; error?: string }> {
  const p = await pendingChange(sid);
  const st = await one("students", { user_id: sid });
  if (!p || !st) return { error: "⚠️ هذا الرابط بطل. اطلب رابط جديد من قصي العميري." };
  if (contact.user_id !== uid) return { error: "⚠️ شارك رقمك إنت بالزر «📱 شارك رقمي»، مو رقم واحد ثاني." };
  const got = phoneKey(contact.phone_number);
  if (got !== p.phone) {
    await logActivity(sid, `⚠️ واحد رقمه ${showPhone(got)} حاول ينربط كولي أمر، والرقم المكتوب ${showPhone(p.phone)}`);
    await tellStaff(`⚠️ <b>محاولة ربط ولي أمر برقم غلط</b>\nالطالب: <b>${esc(String(st.name ?? ""))}</b>\nالرقم اللي كتبتوه: ${showPhone(p.phone)}\nرقم تليگرام اللي فتح الرابط: ${showPhone(got) || "ماكو"}\nما انربط. إذا هو صحيح، غيّر الرقم من ملف الطالب ← «👤 معلوماته».`);
    return { error: "⚠️ رقمك مو نفس الرقم المسجل لولي الأمر، فما انربطت. تواصل ويا قصي العميري." };
  }
  const old = await guardianOf(sid);
  await remove("guardians", { student_id: sid });
  await put("guardians", { guardian_id: uid, student_id: sid, created: stamp() });
  await kvSet(pendKey(sid), "");
  await logActivity(sid, `👨‍👧 انربط ولي أمر ${old ? "جديد" : ""} برقم ${showPhone(got)} (تأكدنا من رقمه)`.replace("  ", " "));
  const { kid } = await import("./guardianContact.ts");
  const k = kid(st.gender);
  const { isPinGuardian } = await import("./guardianPin.ts");
  if (old && Number(old.guardian_id) !== uid && !isPinGuardian(Number(old.guardian_id))) {
    await send(Number(old.guardian_id), `⚠️ انلغى ربطكم بدرجات ${k.who} <b>${esc(String(st.name ?? ""))}</b>، وصارت ${k.his} توصل لولي أمر ثاني.\nإذا ما طلبتوا هذا، راسلوا قصي العميري.`).catch(() => undefined);
  }
  if (!old) try { await (await import("./guardianBuys.ts")).releaseBuys(sid); } catch (e) { console.error(e); }
  await tellStaff(`✅ انربط ولي الأمر ${old ? "الجديد " : ""}للطالب <b>${esc(String(st.name ?? ""))}</b> برقم ${showPhone(got)}`);
  await send(sid, "✅ انربط ولي أمرك. افتح القائمة وكمل 🌷").catch(() => undefined);
  return { ok: String(st.name ?? "") };
}
