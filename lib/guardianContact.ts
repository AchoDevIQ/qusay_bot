// 👨‍👧 شريط «اربط ولي أمرك» بتطبيق الطالب (طلبه 2026-12-04): الكلام والرقم والطريقة من لوحة التحكم، فيتغيرن بلا تحديث للتطبيق.
//   الطالب اللي ولي أمره مو مربوط يشوف الكلام، وزر يفتح الطريقة اللي إنت مفعّلها (واتساب، تليگرام، لو اتصال عادي) على رقمك.
//   ولي الأمر يتواصل وياك، وإنت تدزله رابط استلام الدرجات من ملف الطالب.
import { kvGet, kvSet, type Row } from "./db.ts";
import { authed, need } from "./webApi.ts";

const KEY = "guardian_contact";
export type Way = "wa" | "tg" | "call";
type Cfg = { text: string; phone: string; way: Way; tg: string };
const OLD_DEFAULT = "ولي أمرك لازم يتواصل ويانا على الرقم {الرقم}، حتى ننطيه رابط استلام درجاتك.";
/** الكلام الأصلي حسب الطريقة (طلبه 2026-12-04: «على الرقم» يفهمها اتصال، فبتليگرام لازم «على التليگرام») */
export const DEFAULTS = {
  wa: "ولي أمرك لازم يتواصل ويانا على الواتساب {الرقم}، حتى ننطيه رابط استلام درجاتك.",
  tg: "ولي أمرك لازم يتواصل ويانا على التليگرام {الرقم}، حتى ننطيه رابط استلام درجاتك.",
  call: "ولي أمرك لازم يتصل بينا على الرقم {الرقم}، حتى ننطيه رابط استلام درجاتك.",
} as const;
/** كلام أصلي (مو مكتوب بإيده): يتبدل وحده ويا الطريقة */
// ولو كتب رقمه بين الأقواس بدل {الرقم} (مثل «{0770…}») يبقى كلام أصلي
const isDefault = (t: string) => {
  const n = t.replace(/\{[^{}]*\}/g, "{الرقم}");
  return !n || n === OLD_DEFAULT || (Object.values(DEFAULTS) as string[]).includes(n);
};
const WAYS: Record<Way, string> = { wa: "💬 واتساب", tg: "✈️ تليگرام", call: "📞 اتصال" };

export async function contactCfg(): Promise<Cfg> {
  try {
    const j = JSON.parse(await kvGet(KEY) ?? "{}");
    const way: Way = (["wa", "tg", "call"] as Way[]).includes(j.way) ? j.way : "wa", text = String(j.text ?? "");
    return { text: isDefault(text) ? DEFAULTS[way] : text, phone: String(j.phone ?? ""), way, tg: String(j.tg ?? "") };
  } catch { return { text: DEFAULTS.wa, phone: "", way: "wa", tg: "" }; }
}

/** معرف تليگرام بلا @ (حروف إنگليزية وأرقام و _، من 5 لـ 32) */
export const cleanTg = (v: unknown) => String(v ?? "").trim().replace(/^@+/, "").replace(/^https?:\/\/t\.me\//i, "");
/** رابط الطريقة: 07… ← واتساب 9647… / تليگرام بالمعرف (إذا موجود، لأن الرقم ممكن يكون مخفي بتليگرام) لو +9647… / اتصال 07… */
export function wayUrl(way: Way, phone: string, tg = ""): string {
  // تليگرام برابطه الخاص (tg://): يفتح تطبيق تليگرام مباشرة. رابط t.me بتلفونه (2026-12-04) فتح قائمة «اختار تطبيق» بدل تليگرام
  if (way === "tg" && tg) return `tg://resolve?domain=${tg}`;
  const d = phone.replace(/\D/g, "");
  if (!/^07\d{9}$/.test(d)) return "";
  return way === "wa" ? `https://wa.me/964${d.slice(1)}` : way === "tg" ? `tg://resolve?phone=964${d.slice(1)}` : `tel:${d}`;
}

/** للتطبيق: الكلام (والرقم بمكانه)، اسم الزر، ورابطه. بلا رقم: الكلام بس والزر يفتح صفحة ولي الأمر */
export async function guardianNote() {
  const c = await contactCfg();
  const url = wayUrl(c.way, c.phone, c.tg);
  // بتليگرام بالمعرف: {الرقم} يصير @المعرف
  const shown = c.way === "tg" && c.tg ? `@${c.tg}` : c.phone;
  // الأقواس تنشال: لو كتب رقمه بمكان {الرقم} وخلى الأقواس، الطالب ما يشوفها
  const text = c.text.replaceAll("{الرقم}", shown || "الإدارة").replace(/\{([^{}]*)\}/g, "$1");
  return { text, label: url ? WAYS[c.way] : "ولي الأمر", url };
}

export async function guardLinkAction(body: Row) {
  await authed(body?.initData, "owner");
  const a = String(body.action ?? "list");
  let notice = "";
  if (a === "save") {
    const text = String(body.text ?? "").trim().slice(0, 400);
    const phone = String(body.phone ?? "").replace(/\D/g, "");
    need(!phone || /^07\d{9}$/.test(phone), "الرقم لازم يكون 11 رقم ويبدي بـ 07");
    const way = String(body.way ?? "wa") as Way;
    need(way in WAYS, "اختار الطريقة");
    const tg = cleanTg(body.tg);
    need(!tg || /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(tg), "المعرف لازم يكون حروف إنگليزية وأرقام بس، مثل qusay_math");
    need(way !== "tg" || tg || phone, "اكتب معرفك بتليگرام لو رقمك");
    await kvSet(KEY, JSON.stringify({ text: isDefault(text) ? "" : text, phone, way, tg }));
    notice = "✅ انحفظ. يطلع للطلاب من يفتحون التطبيق، بلا تحديث";
  } else need(a === "list", "أمر غير معروف");
  return { notice, ...await contactCfg(), preview: await guardianNote(), defs: DEFAULTS };
}
