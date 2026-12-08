// 👨‍👧 شريط «اربط ولي أمرك» بتطبيق الطالب (طلبه 2026-12-04): الكلام والرقم والطريقة من لوحة التحكم، فيتغيرن بلا تحديث للتطبيق.
//   الطالب اللي ولي أمره مو مربوط يشوف الكلام، وزر يفتح الطريقة اللي إنت مفعّلها (واتساب، تليگرام، لو اتصال عادي) على رقمك.
//   ولي الأمر يتواصل وياك، وإنت تنطيه رمز ولي الأمر من ملف الطالب (الرابط مخفي هسه، lib/guardLinkFlag.ts).
import { kvGet, kvSet, type Row } from "./db.ts";
import { authed, need } from "./webApi.ts";
import { GUARD_LINK_ON } from "./guardLinkFlag.ts";

const KEY = "guardian_contact";
export type Way = "wa" | "tg" | "call" | "link";
type Cfg = { text: string; phone: string; way: Way; tg: string };
const OLD_DEFAULT = "ولي أمرك لازم يتواصل ويانا على الرقم {الرقم}، حتى ننطيه رابط استلام درجاتك.";
/** الكلام الأصلي حسب الطريقة (طلبه 2026-12-04: «على الرقم» يفهمها اتصال، فبتليگرام لازم «على التليگرام») */
export const DEFAULTS = {
  wa: "ولي أمرك لازم يتواصل ويانا على الواتساب {الرقم}، حتى ننطيه رمز استلام درجاتك.",
  tg: "ولي أمرك لازم يتواصل ويانا على التليگرام {الرقم}، حتى ننطيه رمز استلام درجاتك.",
  call: "ولي أمرك لازم يتصل بينا على الرقم {الرقم}، حتى ننطيه رمز استلام درجاتك.",
  link: "انسخ رابط ولي أمرك ودزه إله بأي برنامج (تليگرام، واتساب، انستا...) حتى يستلم درجاتك على تلفونه. لا تفتحه إنت.",
} as const;
// الكلام الأصلي القديم (قبل ما ينخفي الرابط 2026-12-05): إذا محفوظ مثل ما هو يتبدل وحده للجديد
const OLD_DEFAULTS = ["ولي أمرك لازم يتواصل ويانا على الواتساب {الرقم}، حتى ننطيه رابط استلام درجاتك.", "ولي أمرك لازم يتواصل ويانا على التليگرام {الرقم}، حتى ننطيه رابط استلام درجاتك.", "ولي أمرك لازم يتصل بينا على الرقم {الرقم}، حتى ننطيه رابط استلام درجاتك."];
/** كلام أصلي (مو مكتوب بإيده): يتبدل وحده ويا الطريقة */
// ولو كتب رقمه بين الأقواس بدل {الرقم} (مثل «{0770…}») يبقى كلام أصلي
const isDefault = (t: string) => {
  const n = t.replace(/\{[^{}]*\}/g, "{الرقم}");
  return !n || n === OLD_DEFAULT || OLD_DEFAULTS.includes(n) || (Object.values(DEFAULTS) as string[]).includes(n);
};
const WAYS: Record<Way, string> = { wa: "💬 واتساب", tg: "✈️ تليگرام", call: "📞 اتصال", link: "📋 انسخ الرابط لولي أمرك" };

export async function contactCfg(): Promise<Cfg> {
  try {
    const j = JSON.parse(await kvGet(KEY) ?? "{}");
    // 🙈 الرابط مخفي هسه: إذا چانت الطريقة «انسخ الرابط» ترجع واتساب
    const ways: Way[] = GUARD_LINK_ON ? ["wa", "tg", "call", "link"] : ["wa", "tg", "call"];
    const way: Way = ways.includes(j.way) ? j.way : "wa", text = String(j.text ?? "");
    return { text: isDefault(text) ? DEFAULTS[way] : text, phone: String(j.phone ?? ""), way, tg: String(j.tg ?? "") };
  } catch { return { text: DEFAULTS.wa, phone: "", way: "wa", tg: "" }; }
}

/** معرف تليگرام بلا @ (حروف إنگليزية وأرقام و _، من 5 لـ 32) */
export const cleanTg = (v: unknown) => String(v ?? "").trim().replace(/^@+/, "").replace(/^https?:\/\/t\.me\//i, "");
/** رابط الطريقة: 07… ← واتساب 9647… / تليگرام بالمعرف (إذا موجود، لأن الرقم ممكن يكون مخفي بتليگرام) لو +9647… / اتصال 07…
 *  msg: رسالة تنكتب جاهزة بمربع الكتابة (واتساب وتليگرام، الاتصال ما بيه) */
export function wayUrl(way: Exclude<Way, "link">, phone: string, tg = "", msg = ""): string {
  const q = msg ? `text=${encodeURIComponent(msg)}` : "";
  // تليگرام برابطه الخاص (tg://): يفتح تطبيق تليگرام مباشرة. رابط t.me بتلفونه (2026-12-04) فتح قائمة «اختار تطبيق» بدل تليگرام
  if (way === "tg" && tg) return `tg://resolve?domain=${tg}${q ? `&${q}` : ""}`;
  const d = phone.replace(/\D/g, "");
  if (!/^07\d{9}$/.test(d)) return "";
  return way === "wa" ? `https://wa.me/964${d.slice(1)}${q ? `?${q}` : ""}` : way === "tg" ? `tg://resolve?phone=964${d.slice(1)}${q ? `&${q}` : ""}` : `tel:${d}`;
}

/** ✍️ الرسالة الجاهزة بالواتساب والتليگرام (طلبه 2026-12-04): بيها اسم الطالب الكامل، حتى تعرف هذا ولي أمر منو قبل ما يگلك */
export const guardianMsg = (name: string, gender?: unknown) =>
  `السلام عليكم، آني ولي أمر ${kid(gender).who} ${name.trim().replace(/\s+/g, " ")}. أريد رمز استلام ${kid(gender).his}.`;

/** 👦👧 كلمات ولي الأمر حسب الطالب (طلبه 2026-12-04: «يجوز هي بنته»): الطالب يختار ذكر لو أنثى بالتسجيل. ما معروف: ابن */
export function kid(gender: unknown) {
  const g = String(gender ?? "").trim();
  const girl = ["بنات", "أنثى", "انثى", "female", "f", "girl"].includes(g.toLowerCase());
  return girl
    ? { girl, my: "بنتي", your: "بنتك", who: "الطالبة", his: "درجاتها", title: "درجات بنتي" }
    : { girl, my: "ابني", your: "ابنك", who: "الطالب", his: "درجاته", title: "درجات ابني" };
}

/** 📲 خطوات تنزيل صفحة ولي الأمر على تلفونه، أندرويد وآيفون (طلبه 2026-12-04: «نعلمه شلون ينزله إذا أندرويد وشلون إذا آبل»).
 *  نفس الخطوات بكل رسالة فيها رابط ولي الأمر (رسالة الطالب، وواتساب الإدارة من ملف الطالب). title: اسم الأيقونة (درجات ابني / بنتي) */
export const installSteps = (title = "درجات ابني") => `📲 شلون تنزلها على تلفونك:

🤖 إذا التلفون أندرويد (سامسونگ، شاومي، وغيرها):
١- اضغط الرابط وتنفتح الصفحة.
٢- إذا انفتحت داخل الواتساب لو التليگرام: اضغط الزر «🌐 افتح بكروم» فوگ بالصفحة (لو ⋮ فوگ ← «فتح في Chrome»).
٣- بكروم اضغط الزر الأصفر «📲 ضيفها لشاشة تلفوني» ← «تثبيت». إذا ما طلع الزر: اضغط ⋮ فوگ ← «إضافة إلى الشاشة الرئيسية» (لو «تثبيت التطبيق») ← «إضافة».
٤- اطلع لشاشة التلفون وافتح أيقونة «${title}».
٥- اضغط «🔔 فعّل الإشعارات» ← «سماح».

🍎 إذا التلفون آيفون:
١- اضغط الرابط. لازم ينفتح بسفاري: إذا انفتح داخل الواتساب لو التليگرام، اضغط البوصلة 🧭 تحت لو «فتح في Safari».
٢- بسفاري اضغط ☰ تحت (لو زر المشاركة ⬆️) ← «مشاركة».
٣- انزل شوية واضغط «إضافة إلى الشاشة الرئيسية» ← «إضافة».
٤- اطلع لشاشة التلفون وافتح أيقونة «${title}» (بالآيفون الإشعارات تشتغل بس من الأيقونة).
٥- اضغط «🔔 فعّل الإشعارات» ← «سماح».`;

/** 📤 رسالة الطالب لولي أمره ويا رابط صفحته وخطوات التنزيل (بلا الرمز: الرمز بس للإدارة، حتى الطالب ما يفتح صفحة ولي الأمر بتطبيقه) */
export const shareMsg = (name: string, link: string, gender?: unknown) => {
  const k = kid(gender);
  return `السلام عليكم، هذا رابط صفحة ولي أمر ${k.who} ${name.trim().replace(/\s+/g, " ")}. تستلم بيها ${k.his} على تلفونك ببلاش، ويوصلك إشعار بكل درجة:
${link}

${installSteps(k.title)}

لا تنطي الرابط لأحد.
قصي العميري`;
};

/** للتطبيق: الكلام (والرقم بمكانه)، اسم الزر، ورابطه، و copy (الرسالة اللي ينسخها الطالب، بطريقة «📋 الطالب ينسخ الرابط»). بلا رقم: الكلام بس والزر يفتح صفحة ولي الأمر.
 *  name: اسم الطالب الكامل، ينكتب بالرسالة الجاهزة (بلاه الرابط يفتح المحادثة فارغة).
 *  sid: الطالب، لطريقة «📤 الطالب يدز الرابط»: الزر يفتح الواتساب والرسالة جاهزة بيها رابط ولي أمره */
export async function guardianNote(name = "", sid?: number, gender?: unknown) {
  const c = await contactCfg();
  // 📋 الطالب ينسخ رابط ولي أمره ويدزه إله بالبرنامج اللي يريده (طلبه 2026-12-04: «دكمة نسخ، وهو يختار وين يدزها»).
  //    نفس الرابط اللي يطلع بملف الطالب «📲 رابط ولي الأمر لتلفونه»، فإذا ما وصل لولي الأمر، الإدارة تنطيه نفسه.
  //    ما عنده رمز بعد: ينصنع وحده (مثل ملف الطالب). التطبيق الجديد ينسخ copy؛ القديم (قبل التحديث السريع) يفتح url: مشاركة الواتساب
  if (c.way === "link") {
    let url = "", copy = "";
    if (sid !== undefined) {
      await (await import("./guardianPin.ts")).ensurePin(sid);
      copy = shareMsg(name, await (await import("./guardianPush.ts")).deviceLink(sid), gender);
      url = `https://wa.me/?text=${encodeURIComponent(copy)}`;
    }
    return { text: c.text.replace(/\{([^{}]*)\}/g, "$1"), label: WAYS.link, url, copy };
  }
  const url = wayUrl(c.way, c.phone, c.tg, name.trim() ? guardianMsg(name, gender) : "");
  // بتليگرام بالمعرف: {الرقم} يصير @المعرف
  const shown = c.way === "tg" && c.tg ? `@${c.tg}` : c.phone;
  // الأقواس تنشال: لو كتب رقمه بمكان {الرقم} وخلى الأقواس، الطالب ما يشوفها
  const text = c.text.replaceAll("{الرقم}", shown || "الإدارة").replace(/\{([^{}]*)\}/g, "$1");
  return { text, label: url ? WAYS[c.way] : "ولي الأمر", url };
}

// ✈️ «الطالب يربط ولي أمره بالتليگرام» (طلب قصي العميري 2026-12-08): مفتاح بيده، مطفي بالأصل.
//    شغّال: صفحة «ولي الأمر» بتطبيق الطالب يطلع بيها زر يفتح التليگرام والرسالة جاهزة ويا رابط البوت (par_)،
//    ولي الأمر يدوس الرابط ← «ابدأ» ← ينربط. نفس ربط ولي الأمر اللي چان بالبوت لطلاب التليگرام
const TG_KEY = "guard_tg_on";
export const guardTgOn = async () => (await kvGet(TG_KEY)) === "1";
/** زر التليگرام بصفحة ولي الأمر: بس إذا المفتاح شغّال وولي أمره بعده مو مربوط */
export async function guardTgShare(sid: number): Promise<{ url: string; web: string; copy: string } | null> {
  if (!await guardTgOn()) return null;
  if (await (await import("./guardianPin.ts")).guardianReady(sid)) return null;
  const { one } = await import("./db.ts");
  const s = await one("students", { user_id: sid });
  if (!s) return null;
  const { guardianLink, guardianText, guardianCopy } = await import("./access.ts");
  const link = await guardianLink(sid), name = String(s.name ?? "").trim() || "ابنكم", text = guardianText(name);
  const q = `url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  // tg:// يفتح تطبيق تليگرام مباشرة (رابط t.me چان يطلّع «اختار تطبيق»)، والثاني احتياط إذا ما فتح
  return { url: `tg://msg_url?${q}`, web: `https://t.me/share/url?${q}`, copy: guardianCopy(name, link) };
}

// 🔑 «ولي الأمر يكتب الرمز بتطبيق ابنه» (طلب قصي العميري 2026-12-08): مفتاح بيده، شغّال بالأصل.
//    مطفي: صفحة «ولي الأمر» ما تبين خطوات الرمز وأزرار الأرقام، إلا لولي الأمر اللي فتح بالرمز قبل (يبقى مربوط وتوصله درجاته)
const PIN_OFF_KEY = "guard_pin_off";
export const guardPinOn = async () => (await kvGet(PIN_OFF_KEY)) !== "1";
/** صفحة ولي الأمر تبين طريقة الرمز؟ */
export async function guardPinUi(sid: number) {
  return await guardPinOn() || await (await import("./guardianPin.ts")).guardianOpened(sid);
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
  } else if (a === "tgOn" || a === "tgOff") {
    await kvSet(TG_KEY, a === "tgOn" ? "1" : "");
    notice = a === "tgOn" ? "✅ تشغّل: الطالب يگدر يدز رابط التليگرام لولي أمره من صفحة «ولي الأمر»" : "⏹ انطفى: زر التليگرام ما يطلع للطلاب";
  } else if (a === "pinOn" || a === "pinOff") {
    await kvSet(PIN_OFF_KEY, a === "pinOff" ? "1" : "");
    notice = a === "pinOn" ? "✅ تشغّل: ولي الأمر يگدر يكتب الرمز بصفحة «ولي الأمر» بتطبيق ابنه" : "⏹ انطفى: صفحة «ولي الأمر» ما تبين الرمز. اللي فتح بالرمز قبل يبقى مربوط";
  } else need(a === "list", "أمر غير معروف");
  return { notice, ...await contactCfg(), preview: await guardianNote(), defs: DEFAULTS, tgOn: await guardTgOn(), pinOn: await guardPinOn() };
}
