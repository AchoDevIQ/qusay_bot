// 💵 شكد دفع الطالب على كل فصل (طلبه 2026-12-03: «حتى نرجع له نعرف ايش قد نرجع له»): من طلباته (المتجر، التوصيل،
// والبيع بالمكتب)، بسعر البيعة نفسها (بعد أي خصم). «محاضرات وامتحانات» سوية تنقسم مثل حسابات البيع:
// المحاضرات بسعرها لحالها والباقي امتحانات. الفصلين سوية («الرابع والخامس») المبلغ ينقسم عليهم بالتساوي.
// اللي اشتراه من التطبيق (لوحة صديقه) مبلغه مو عدنا: يطلع «📱 من التطبيق».
import { find, one, type Row } from "./db.ts";
import { chapterKey, lectureChapterPrices, moneyKind } from "./orderRules.ts";
import { labelChapters } from "./scheduleRules.ts";
import { chapterOf } from "./appLink.ts";

export type PaidLine = { name: string; amount: number; at: string; order: number };
export type ChapterPaid = { ch: number; label: string; lec: number; exam: number; lines: PaidLine[]; app: boolean };

export async function paidByChapter(uid: number): Promise<ChapterPaid[]> {
  const st = await one("students", { user_id: uid });
  const out: ChapterPaid[] = [1, 2, 3, 4, 5].map((ch) => ({ ch, label: chapterOf(ch), lec: 0, exam: 0, lines: [], app: false }));
  if (!st) return out;
  const lecPrice = lectureChapterPrices((await find("products")) as { name: string; price: number }[]);
  const orders = await find("orders", { user_id: uid }, { where: (o) => o.printed !== 2 && String(o.created) >= String(st.created), order: ["id"] });
  for (const o of orders) for (const it of JSON.parse(o.items || "[]") as Row[]) {
    const kind = moneyKind(it.name);
    if (kind !== "lectures" && kind !== "exams" && kind !== "both") continue;
    const key = chapterKey(it.name);
    if (!key) continue;
    const chs = labelChapters(key);
    const total = Number(it.price) * (Number(it.qty) || 1);
    const lp = kind === "both" ? lecPrice.get(key) : undefined;
    const lec = kind === "lectures" ? total : kind === "both" ? Math.min(total, (lp ?? 0) * (Number(it.qty) || 1)) : 0;
    const exam = total - lec;
    for (const label of chs) {
      const c = out.find((x) => x.label === label);
      if (!c) continue;
      c.lec += Math.round(lec / chs.length);
      c.exam += Math.round(exam / chs.length);
      c.lines.push({ name: String(it.name), amount: Math.round(total / chs.length), at: String(o.created).slice(0, 16), order: Number(o.id) });
    }
  }
  // 📱 مشتريات التطبيق (مبلغها مو عدنا)
  for (const r of await find("app_links", { uid })) {
    for (const label of JSON.parse(String(r.chapters || "[]")) as string[]) { const c = out.find((x) => x.label === label); if (c) c.app = true; }
  }
  return out;
}

/** المبلغ اللي يرجع للطالب إذا انسترجع الفصل: نفس اللي دفعه بالضبط */
export const refundAmount = (p: ChapterPaid, kind: "lec" | "exam" | "both") => (kind === "lec" ? p.lec : kind === "exam" ? p.exam : p.lec + p.exam);
