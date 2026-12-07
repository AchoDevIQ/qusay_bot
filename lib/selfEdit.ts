// ✏️ معلومات الطالب: صاحب البوت يحدد بالإعدادات («📜 شروط التسجيل») كل معلومة مقفولة لو مفتوحة لكل الطلاب
// (طلبه 2026-12-07: «بيدي أقفل وبيدي أفتح»). المفتوحة الطالب يعدلها بنفسه من «👤 معلوماتي»، والمقفولة تبقى منه بس.
// المنهج ونوع الامتحان والمركز ما ينفتحن: يغيرن امتحاناته وجدوله، فتغييرهن من ملف الطالب بس
import { GOVS, GRADES, SIDES } from "./config.ts";
import { kvGet, kvSet, put, type Row } from "./db.ts";
import { checkPhone, student } from "./data.ts";
import { need } from "./webApi.ts";
import { stamp } from "./util.ts";

export const SELF_FIELDS = [
  { k: "name", t: "الاسم" },
  { k: "grade", t: "صفك بالمدرسة هذه السنة" },
  { k: "gov", t: "المحافظة" },
  { k: "area", t: "العنوان" },
  { k: "phone1", t: "الهاتف 1", note: "رقم دخوله للتطبيق ما يتغير وياه" },
  { k: "phone2", t: "الهاتف 2" },
] as const;
export type SelfField = (typeof SELF_FIELDS)[number]["k"];
const KEY = "self_edit";

/** المعلومات المفتوحة للطلاب (الأصل: كلها مقفولة) */
export async function openFields(): Promise<SelfField[]> {
  try {
    const v = JSON.parse((await kvGet(KEY)) ?? "[]");
    return Array.isArray(v) ? v.filter((k): k is SelfField => SELF_FIELDS.some((f) => f.k === k)) : [];
  } catch { return []; }
}
export async function setOpenFields(list: unknown) {
  const ok = (Array.isArray(list) ? list : []).map(String).filter((k): k is SelfField => SELF_FIELDS.some((f) => f.k === k));
  await kvSet(KEY, JSON.stringify([...new Set(ok)]));
  return ok;
}

/** اللي تحتاجه صفحة «معلوماتي» حتى تطلّع خانات التعديل */
export async function editForm(s: Row) {
  const open = await openFields();
  if (!open.length) return null;
  return {
    open,
    values: { name: String(s.name ?? ""), grade: String(s.grade ?? ""), gov: String(s.gov ?? ""), side: String(s.side ?? ""), area: String(s.area ?? ""), phone1: String(s.phone1 ?? ""), phone2: String(s.phone2 ?? "") },
    grades: GRADES, govs: GOVS, sides: SIDES,
  };
}

const clean = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** الطالب يحفظ: بس المعلومات المفتوحة تتغير، والباقي يبقى مثل ما هو */
export async function saveSelf(uid: number, form: Row) {
  const s = await student(uid);
  need(s, "ما لگينا معلوماتك", 404);
  const open = await openFields();
  need(open.length, "🔒 تعديل المعلومات مقفول. لتغيير أي معلومة تواصل ويا قصي العميري.", 403);
  const ch: Row = {};
  if (open.includes("name") && form.name !== undefined) {
    const name = clean(form.name, 60);
    need(/^[؀-ۿ ]+$/.test(name) && name.split(" ").length >= 3, "اكتب اسمك الثلاثي بالعربي");
    ch.name = name;
  }
  if (open.includes("grade") && form.grade !== undefined) { need((GRADES as readonly string[]).includes(String(form.grade)), "اختار صفك"); ch.grade = String(form.grade); }
  if (open.includes("gov") && form.gov !== undefined) {
    need((GOVS as readonly string[]).includes(String(form.gov)), "اختار محافظتك");
    ch.gov = String(form.gov);
    ch.side = ch.gov === "بغداد" && (SIDES as readonly string[]).includes(String(form.side ?? "")) ? String(form.side) : "";
    if (ch.gov === "بغداد") need(ch.side, "اختار الرصافة لو الكرخ");
  }
  if (open.includes("area") && form.area !== undefined) { ch.area = clean(form.area, 120); need(ch.area, "اكتب عنوانك"); }
  for (const k of ["phone1", "phone2"] as const) {
    if (!open.includes(k) || form[k] === undefined) continue;
    const [p, err] = checkPhone(String(form[k]));
    need(p, String(err ?? "الرقم غلط").replace(/<[^>]+>/g, ""));
    ch[k] = p;
  }
  const changed = Object.keys(ch).filter((k) => String(ch[k] ?? "") !== String(s![k] ?? ""));
  if (!changed.length) return "ما تغير شي";
  await put("students", { ...s!, ...ch, updated: stamp() });
  const { logActivity } = await import("./access.ts");
  const label = (k: string) => k === "side" ? "جانب بغداد" : SELF_FIELDS.find((f) => f.k === k)?.t ?? k;
  await logActivity(uid, `✏️ عدّل معلوماته بنفسه: ${changed.map((k) => `${label(k)} «${String(s![k] ?? "") || "—"}» ← «${String(ch[k] ?? "") || "—"}»`).join("، ")}`);
  return "✅ انحفظت معلوماتك";
}
