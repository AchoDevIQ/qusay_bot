// ✈️ ربط التليگرام الإجباري (اتفاق قصي العميري 2026-12-06):
// الطالب الجديد اللي يسجل بالتطبيق، والطالب المنقول من لوحة 1، لازم يربط تليگرامه ويا بوتنا قبل ما يدخل التطبيق.
// التطبيق يطلّعله «آخر خطوة: اربط التليگرام» (الشكل ١)، يدوس «✈️ افتح التليگرام»، بالبوت يدوس «ابدأ»، ويرجع ينفتح التطبيق وحده.
// بعد الربط: كل رسالة تروحله (درجة، رسالة، تنبيه امتحان) توصله بالتليگرام وبـ«📬 رسائلي» سوه،
// واللي يكتبه أو يدوسه بالتليگرام البوت يستلمه كأنه من حسابه هو.
// زر التشغيل بصفحة «🔁 نقل الطلاب»، مطفي من الأصل.
import { randomBytes } from "node:crypto";
import { kvGet, kvSet, one } from "./db.ts";

export const APP_UID_BASE = 10_000_000_000_000;
const FORCE_KEY = "tg_force";

export const tgForceOn = async () => (await kvGet(FORCE_KEY)) === "1";
export const setTgForce = async (on: boolean) => kvSet(FORCE_KEY, on ? "1" : "0");

// تليگرام الطالب (والعكس). ذاكرة دقيقة حتى كل رسالة طالعة ما تسأل قاعدة البيانات
const cache = new Map<string, { v: number | null; at: number }>();
async function cached(key: string) {
  const c = cache.get(key);
  if (c && Date.now() - c.at < 60_000) return c.v;
  const raw = await kvGet(key).catch(() => null);
  const v = raw && Number(raw) > 0 ? Number(raw) : null;
  cache.set(key, { v, at: Date.now() });
  return v;
}
/** رقم تليگرام الطالب اللي ربطه، أو null */
export const linkedTg = (uid: number) => (Number.isSafeInteger(uid) && uid > 0 ? cached(`tg_of_${uid}`) : Promise.resolve(null));
/** الطالب اللي ربط هذا التليگرام، أو null */
export const uidOfTg = (tg: number) => (Number.isSafeInteger(tg) && tg > 0 ? cached(`uid_of_tg_${tg}`) : Promise.resolve(null));

/** هذا الطالب لازم يربط؟ طالب التطبيق الجديد (رقمه من 10^13) والمنقول من لوحة 1، والزر شغّال، وبعده ما ربط */
export async function needsTgLink(uid: number) {
  if (!uid || !await tgForceOn() || await linkedTg(uid)) return false;
  if (uid >= APP_UID_BASE && uid < 500_000_000_000_000) return true;
  return (await (await import("./moveStudents.ts")).movedUids()).has(uid);
}

/** رابط البوت الخاص بيه: نفس الرمز يبقى لحد ما يربط، حتى التطبيق لو يسأل كل شوية ما يتبدل */
export async function tgLinkUrl(uid: number) {
  let code = await kvGet(`tgl_for_${uid}`);
  if (!code || Number(await kvGet(`tgl_${code}`)) !== uid) {
    code = randomBytes(9).toString("base64url");
    await kvSet(`tgl_${code}`, String(uid));
    await kvSet(`tgl_for_${uid}`, code);
  }
  const bot = await kvGet("bot_username") || "Qusay_Alomairi_Bot";
  return `https://t.me/${bot}?start=tgl_${code}`;
}

/** 🗑 الطالب انمسح: تليگرامه ينفك وياه، حتى يگدر ينربط بحساب جديد (طلبه 2026-12-07) */
export async function unlinkTg(uid: number) {
  const tg = await linkedTg(uid);
  await kvSet(`tg_of_${uid}`, "0");
  cache.delete(`tg_of_${uid}`);
  if (tg) { await kvSet(`uid_of_tg_${tg}`, "0"); cache.delete(`uid_of_tg_${tg}`); }
}

export const LINK_OK = "✅ <b>انربط حسابك بكيوماث</b>\nارجع للتطبيق، ينفتح وحده.\nمن هسه درجاتك ورسائلك وتنبيهات امتحاناتك توصلك هنا وبالتطبيق 🌷";

/** الطالب داس «ابدأ» بالبوت من الرابط: tg = رقم تليگرامه */
export async function linkTg(tg: number, code: string): Promise<{ ok?: string; error?: string }> {
  const uid = Number(await kvGet(`tgl_${code}`));
  if (!uid) return { error: "⚠️ هذا الرابط قديم. ارجع للتطبيق ودوس «✈️ افتح التليگرام» مرة ثانية." };
  const st = await one("students", { user_id: uid }).catch(() => null);
  if (!st) return { error: "⚠️ ما لگيت حسابك. ارجع للتطبيق ودوس «✈️ افتح التليگرام» مرة ثانية." };
  if (tg !== uid) {
    const { isStaff } = await import("./data.ts");
    const { isGuardian } = await import("./access.ts");
    // تليگرام مال كادر أو ولي أمر أو طالب ثاني مسجل بالبوت: لو ينربط، رسائله تختلط ويا حسابه
    if (await isStaff(tg)) return { error: "⚠️ هذا التليگرام مال الكادر. اربط بتليگرام الطالب نفسه." };
    if (await isGuardian(tg)) return { error: "⚠️ هذا تليگرام ولي أمر. الطالب يربط بتليگرامه هو." };
    if (await one("students", { user_id: tg }).catch(() => null)) return { error: "⚠️ هذا التليگرام مربوط بحساب طالب ثاني." };
  }
  const other = await uidOfTg(tg);
  // 🗑 الطالب الثاني انمسح: ربطه القديم ما ينحسب (طلبه 2026-12-07: «مسحت الطالب وبعده يگول مربوط بطالب آخر»)
  if (other && other !== uid && await one("students", { user_id: other }).catch(() => null)) return { error: "⚠️ هذا التليگرام مربوط بحساب طالب ثاني." };
  if (other && other !== uid) await kvSet(`tg_of_${other}`, "0");
  const old = await linkedTg(uid);
  if (old && old !== tg) await kvSet(`uid_of_tg_${old}`, "0");
  await kvSet(`tg_of_${uid}`, String(tg));
  await kvSet(`uid_of_tg_${tg}`, String(uid));
  cache.delete(`tg_of_${uid}`); cache.delete(`uid_of_tg_${tg}`); if (old) cache.delete(`uid_of_tg_${old}`);
  (await import("./appChat.ts")).forgetMode(uid);
  return { ok: LINK_OK };
}

/** الرسالة طالعة لطالب ربط تليگرامه برقم غير رقم حسابه: تروح لتليگرامه */
export async function toLinkedChat<T extends Record<string, unknown>>(p: T): Promise<T> {
  let out = p;
  for (const k of ["chat_id", "from_chat_id"] as const) {
    const id = Number(p[k]);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const t = await linkedTg(id);
    if (t && t !== id) out = { ...out, [k]: t };
  }
  return out;
}

/** رسالة جاية من تليگرام طالب مربوط: تنحسب من حسابه هو (رقمه بالبوت) */
export async function asLinkedStudent(u: any) {
  const from = u?.message?.from ?? u?.callback_query?.from;
  if (!from?.id || String(u?.message?.text ?? "").startsWith("/start tgl_")) return;
  const uid = await uidOfTg(Number(from.id));
  if (!uid || uid === from.id) return;
  from.id = uid;
  const chat = u.message?.chat ?? u.callback_query?.message?.chat;
  if (chat?.type === "private") chat.id = uid;
}

/** صفحة «🔁 نقل الطلاب»: الزر، وكم واحد ربط */
export async function tgForceInfo() {
  return { on: await tgForceOn() };
}
