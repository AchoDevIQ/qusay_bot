// 👨‍👧 شريط «اربط ولي أمرك» بتطبيق الطالب (طلبه 2026-12-04): الكلام والرقم والطريقة من لوحة التحكم، فيتغيرن بلا تحديث للتطبيق.
//   الطالب اللي ولي أمره مو مربوط يشوف الكلام، وزر يفتح الطريقة اللي إنت مفعّلها (واتساب، تليگرام، لو اتصال عادي) على رقمك.
//   ولي الأمر يتواصل وياك، وإنت تدزله رابط استلام الدرجات من ملف الطالب.
import { kvGet, kvSet, type Row } from "./db.ts";
import { authed, need } from "./webApi.ts";

const KEY = "guardian_contact";
export type Way = "wa" | "tg" | "call";
type Cfg = { text: string; phone: string; way: Way };
export const DEFAULT_TEXT = "ولي أمرك لازم يتواصل ويانا على الرقم {الرقم}، حتى ننطيه رابط استلام درجاتك.";
const WAYS: Record<Way, string> = { wa: "💬 واتساب", tg: "✈️ تليگرام", call: "📞 اتصال" };

export async function contactCfg(): Promise<Cfg> {
  try {
    const j = JSON.parse(await kvGet(KEY) ?? "{}");
    return { text: String(j.text ?? "") || DEFAULT_TEXT, phone: String(j.phone ?? ""), way: (["wa", "tg", "call"] as Way[]).includes(j.way) ? j.way : "wa" };
  } catch { return { text: DEFAULT_TEXT, phone: "", way: "wa" }; }
}

/** رابط الطريقة على الرقم: 07… ← واتساب 9647… / تليگرام +9647… / اتصال 07… */
export function wayUrl(way: Way, phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (!/^07\d{9}$/.test(d)) return "";
  return way === "wa" ? `https://wa.me/964${d.slice(1)}` : way === "tg" ? `https://t.me/+964${d.slice(1)}` : `tel:${d}`;
}

/** للتطبيق: الكلام (والرقم بمكانه)، اسم الزر، ورابطه. بلا رقم: الكلام بس والزر يفتح صفحة ولي الأمر */
export async function guardianNote() {
  const c = await contactCfg();
  const url = wayUrl(c.way, c.phone);
  return { text: c.text.replaceAll("{الرقم}", c.phone || "الإدارة"), label: url ? WAYS[c.way] : "ولي الأمر", url };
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
    await kvSet(KEY, JSON.stringify({ text: text || DEFAULT_TEXT, phone, way }));
    notice = "✅ انحفظ. يطلع للطلاب من يفتحون التطبيق، بلا تحديث";
  } else need(a === "list", "أمر غير معروف");
  return { notice, ...await contactCfg(), preview: await guardianNote(), def: DEFAULT_TEXT };
}
