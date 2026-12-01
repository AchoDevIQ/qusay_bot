// 🧵 محادثة السؤال العلمي محفوظة بالسيرفر (طلبه 2026-12-01: المدرس يجاوب من التطبيق مو بس بمجموعة التليگرام).
// كل سؤال: سؤال الطالب (كتابة و/أو صورة)، وجوابات المدرس، واستفسارات الطالب. تطلع بصفحة «❓ الأسئلة».
// الصورة تنحفظ برقم ملف التليگرام (tg:) وتنعرض من /api/exams/file مثل صفحة «🔎 حلول الذكاء».
import { kvGet, kvSet } from "./db.ts";
import { stamp } from "./util.ts";

export type QEntry = { who: "s" | "t"; text?: string; photo?: string; voice?: boolean; follow?: boolean; by?: string; app?: boolean; at: string };
const key = (qid: number) => `q_thread_${qid}`;

export async function qThread(qid: number): Promise<QEntry[]> {
  try { const l = JSON.parse((await kvGet(key(qid))) || "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
}
/** يضيف رسالة لمحادثة السؤال. الخطأ هنا ما يوقف السؤال ولا الجواب */
export async function noteQ(qid: number, e: Omit<QEntry, "at">) {
  try {
    const l = await qThread(qid);
    const clean = Object.fromEntries(Object.entries({ ...e, text: e.text ? String(e.text).slice(0, 4000) : undefined }).filter(([, v]) => v !== undefined && v !== "" && v !== false));
    l.push({ ...(clean as Omit<QEntry, "at">), at: stamp() });
    await kvSet(key(qid), JSON.stringify(l.slice(-40)));
  } catch (err) { console.error("q thread", err); }
}
/** رقم ملف أكبر صورة برسالة تليگرام (اللي يرجعها sendPhoto، أو رسالة الطالب) */
export const tgPhoto = (r: unknown): string => {
  const p = (r as { photo?: { file_id?: string }[] } | null)?.photo;
  return Array.isArray(p) && p.length ? String(p[p.length - 1]?.file_id ?? "") : "";
};
