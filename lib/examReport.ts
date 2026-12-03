// 📊 تقرير الامتحان (طلبه 2026-12-03، مثل «تقرير الامتحان» بلوحة صديقه): لكل مكان (مركز لو إلكتروني) ووقت:
// كم طالب إله، كم امتحن، كم غاب، كم بعده ينتظر، كم تصحح، ومعدل وأعلى درجة المصححة. الاختبار الذاتي وطلاب التجربة ما ينحسبون
import { find } from "./db.ts";
import { centerName } from "./data.ts";

export async function examReport(examId: number) {
  const items = (await find("sched_items", { exam_id: examId })).filter((i) => i.kind !== "optional" && Number(i.user_id) > 0 && i.status !== "skipped");
  const students = new Map((await find("students")).map((s) => [Number(s.user_id), s]));
  const names = new Map<number, string>();
  const placeOf = async (i: (typeof items)[number]) => {
    const st = students.get(Number(i.user_id));
    if (st?.exam !== "حضوري" || !st.center_id) return "💻 إلكتروني";
    const cid = Number(st.center_id);
    if (!names.has(cid)) names.set(cid, `🏫 ${await centerName(cid) || "مركز"}`);
    return names.get(cid)!;
  };
  const groups = new Map<string, { place: string; at: string; rows: typeof items }>();
  for (const i of items) {
    const place = await placeOf(i), at = String(i.at ?? "").slice(0, 16);
    const k = `${place}|${at}`;
    const g = groups.get(k) ?? { place, at, rows: [] };
    g.rows.push(i);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => a.at.localeCompare(b.at) || a.place.localeCompare(b.place)).map((g) => {
    const graded = g.rows.filter((i) => i.graded_at && i.total !== null && i.total !== undefined).map((i) => Number(i.total));
    return {
      place: g.place, at: g.at, total: g.rows.length,
      took: g.rows.filter((i) => i.status === "done" || i.status === "started").length,
      missed: g.rows.filter((i) => i.status === "missed").length,
      waiting: g.rows.filter((i) => i.status === "waiting").length,
      graded: graded.length,
      avg: graded.length ? Math.round((graded.reduce((t, x) => t + x, 0) / graded.length) * 10) / 10 : null,
      max: graded.length ? Math.max(...graded) : null,
    };
  });
}
