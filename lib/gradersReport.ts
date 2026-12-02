// 📊 تقرير المصححين (طلبه 2026-12-02، من لوحة صديقه): كل المصححين بجدول واحد بفترة يختارها:
// كم ورقة صحح، كم اعتراض اجاه، كم انقبل ونسبته، معدله باليوم، وآخر مرة صحح. أوراق طلاب التجربة ما تنحسب.
// المصحح اللي انمسح يبقى باسمه (الاسم ينحفظ وقت المسح).
import { find } from "./db.ts";
import { staffName } from "./data.ts";
import { need } from "./webApi.ts";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export async function gradersReport(fromRaw: unknown, toRaw: unknown) {
  const from = String(fromRaw ?? ""), to = String(toRaw ?? "");
  need(DAY.test(from) && DAY.test(to) && from <= to, "اختار الفترة: من يوم لـ يوم");
  const items = await find("sched_items", {}, { where: (i) => Number(i.user_id) > 0 && i.grader_id != null && !!i.graded_at && String(i.graded_at).slice(0, 10) >= from && String(i.graded_at).slice(0, 10) <= to });
  const ids = new Set(items.map((i) => Number(i.id)));
  const objs = ids.size ? await find("objections", {}, { where: (o) => ids.has(Number(o.item_id)) }) : [];
  const days = Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1);
  const by = new Map<number, { papers: number; last: string; objections: number; accepted: number }>();
  const itemGrader = new Map(items.map((i) => [Number(i.id), Number(i.grader_id)]));
  for (const i of items) {
    const g = Number(i.grader_id), r = by.get(g) ?? { papers: 0, last: "", objections: 0, accepted: 0 };
    r.papers++;
    if (String(i.graded_at) > r.last) r.last = String(i.graded_at);
    by.set(g, r);
  }
  for (const o of objs) {
    const r = by.get(itemGrader.get(Number(o.item_id)) ?? NaN);
    if (!r) continue;
    r.objections++;
    if (o.status === "accepted") r.accepted++;
  }
  const rows = await Promise.all([...by.entries()].map(async ([id, r]) => ({
    id, name: await staffName(id), papers: r.papers, objections: r.objections, accepted: r.accepted,
    // نسبة الاعتراضات اللي انقبلت من أوراقه: كل ما قلت، تصحيحه أدق
    acceptedPct: r.papers ? Math.round((r.accepted * 1000) / r.papers) / 10 : 0,
    perDay: Math.round((r.papers * 10) / days) / 10, last: r.last.slice(0, 16),
  })));
  rows.sort((a, b) => b.papers - a.papers);
  return { from, to, days, rows, total: rows.reduce((t, r) => t + r.papers, 0) };
}
