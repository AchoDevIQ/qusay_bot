// 🛟 نسخ التعويض (طلبه 2026-12-03، مكان «بنك الامتحانات الاحتياطية» بلوحة صديقه):
// كل امتحان إله نسخ «تعويضية» (kind: makeup) حتى طالب التعويض ياخذ نسخة ما شافها أحد. إذا الامتحان ما بيه
// نسخ تعويضية، ياخذ من النسخ الإجبارية (البنك الأصلي).
// قصي العميري يختار حرف النسخة: للفصل كله (مثلاً الأول A)، أو لكل موضوع لحاله (امتحان: B). يغيره وقت ما يريد.
// إذا الحرف ما موجود بامتحان (مثلاً D وهو بيه A B C)، ياخذ الحرف اللي قبله (C)، وإذا ماكو قبله ياخذ أول نسخة.
import { find, kvGet, kvSet, one, type Row } from "./db.ts";

export type MakeupCfg = { chapters: Record<string, string>; exams: Record<string, string> };
const KEY = "makeup_versions";
const LETTER = /^[A-Z]$/;

export async function makeupCfg(): Promise<MakeupCfg> {
  try {
    const j = JSON.parse((await kvGet(KEY)) ?? "{}");
    return { chapters: j?.chapters && typeof j.chapters === "object" ? j.chapters : {}, exams: j?.exams && typeof j.exams === "object" ? j.exams : {} };
  } catch { return { chapters: {}, exams: {} }; }
}
/** يحفظ حرف الفصل (chapter) لو حرف موضوع (exam). الحرف الفارغ يشيل الاختيار */
export async function setMakeupLetter(b: Row) {
  const cfg = await makeupCfg();
  const letter = String(b.letter ?? "").trim().toUpperCase();
  if (letter && !LETTER.test(letter)) throw new Error("حرف النسخة غلط");
  if (b.chapter) { if (letter) cfg.chapters[String(b.chapter)] = letter; else delete cfg.chapters[String(b.chapter)]; }
  else if (Number(b.exam)) { if (letter) cfg.exams[String(Number(b.exam))] = letter; else delete cfg.exams[String(Number(b.exam))]; }
  await kvSet(KEY, JSON.stringify(cfg));
  return cfg;
}

type V = { id: number; model: string; kind: string; ok: unknown };
/** النسخ اللي يختار منها التعويض: التعويضية، وإذا ماكو فالإجبارية */
export const makeupPool = (versions: V[]) => {
  const m = versions.filter((v) => v.kind === "makeup" && v.ok);
  return { bank: m.length ? "makeup" as const : "mandatory" as const, list: (m.length ? m : versions.filter((v) => v.kind === "mandatory" && v.ok)).sort((a, b) => String(a.model).localeCompare(String(b.model))) };
};
/** الحرف المطلوب، وإذا ما موجود: أقرب حرف قبله، وإذا ماكو: أول نسخة */
export function pickLetter(list: V[], letter: string) {
  if (!list.length) return null;
  if (!letter) return list[0];
  const exact = list.find((v) => v.model === letter);
  if (exact) return exact;
  const before = list.filter((v) => String(v.model) < letter);
  return before.length ? before[before.length - 1] : list[0];
}
/** نسخة طالب التعويض بهذا الامتحان. null: ماكو نسخة جاهزة (يبقى الاختيار العادي) */
export async function makeupVersionOf(e: Row): Promise<number | null> {
  const cfg = await makeupCfg();
  const letter = cfg.exams[String(e.id)] ?? cfg.chapters[String(e.chapter ?? "")] ?? "";
  const v = pickLetter(makeupPool(await find("bank_versions", { exam_id: e.id }) as V[]).list, letter);
  return v ? Number(v.id) : null;
}
export const examOf = (id: number) => one("bank_exams", { id });

// 🛠 امتحانات ما تدخل بجدول التعويض (طلبه 2026-12-03، مثل «تفعيل الامتحان في جدول التعويض» بلوحة صديقه)
const NO_KEY = "no_makeup_exams";
export async function noMakeupList(): Promise<number[]> {
  try { const l = JSON.parse((await kvGet(NO_KEY)) ?? "[]"); return Array.isArray(l) ? l.map(Number) : []; } catch { return []; }
}
export async function setNoMakeup(exam: number, on: boolean) {
  const l = new Set(await noMakeupList());
  if (on) l.add(exam); else l.delete(exam);
  await kvSet(NO_KEY, JSON.stringify([...l]));
}
