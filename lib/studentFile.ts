// ملف الطالب: كل شي يخصه بمكان واحد بصفحة الطلاب: درجاته، أوراقه، مشترياته، غياباته، إيقافاته، أسئلته، وسجل عملياته
import { activityOf } from "./access.ts";
import { find, one, type Row } from "./db.ts";
import { orderItems } from "./data.ts";
import { firstRoundOnly, itemLabel } from "./orderRules.ts";
import { studentPapers } from "./studentPapers.ts";

const ORDER_STATE: Record<number, string> = { 0: "طلب جديد", 1: "انطبع للتوصيل", 2: "ملغي", 3: "بيعة مكتبة" };

export async function studentFile(uid: number) {
  const [papers, orders, items, stops, questions, log, views] = await Promise.all([
    studentPapers(uid),
    find("orders", { user_id: uid }, { order: ["-id"] }),
    find("sched_items", { user_id: uid }),
    find("student_stops", { user_id: uid }, { order: ["-id"] }),
    find("questions", { user_id: uid }, { order: ["-id"] }),
    activityOf(uid, 300),
    find("lecture_views", { user_id: uid }),
  ]);
  const exams = new Map<number, Row>();
  for (const it of items) if (!exams.has(it.exam_id)) { const e = await one("bank_exams", { id: it.exam_id }); if (e) exams.set(it.exam_id, e); }
  const absences = items.filter((i) => i.status === "missed" && !i.graded_at).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .map((i) => ({ id: i.id as number, title: exams.get(i.exam_id)?.title ?? "امتحان", chapter: exams.get(i.exam_id)?.chapter ?? "", at: String(i.at ?? "") }));
  const attended = items.filter((i) => i.attended_at).sort((a, b) => String(b.attended_at).localeCompare(String(a.attended_at)))
    .map((i) => ({ id: i.id as number, title: exams.get(i.exam_id)?.title ?? "امتحان", at: String(i.attended_at) }));
  // المشتريات: المحاضرات والامتحانات بس، بدون الملازم والدفاتر والتوصيل
  const bought = orders.map((o) => {
    const list = orderItems(o).filter((i) => firstRoundOnly(i.name));
    return { id: o.id as number, created: String(o.created ?? ""), state: ORDER_STATE[o.printed as number] ?? "", cancelled: o.printed === 2, total: list.reduce((t, i) => t + (Number(i.price) || 0) * (Number(i.qty) || 1), 0), items: list.map((i) => `${itemLabel(i)} ×${i.qty}`) };
  }).filter((o) => o.items.length);
  const graded = papers.filter((p) => p.total !== null);
  return {
    papers,
    orders: bought,
    spent: bought.filter((o) => !o.cancelled).reduce((t, o) => t + o.total, 0),
    absences, attended,
    stops: stops.map((s) => ({ id: s.id as number, chapter: String(s.chapter ?? ""), score: s.score ?? 0, max: s.max ?? 0, absent: s.absent ?? 0, reason: String(s.reason ?? ""), created: String(s.created ?? ""), lifted: String(s.lifted ?? "") })),
    questions: questions.map((q) => ({ id: q.id as number, status: String(q.status ?? ""), created: String(q.created ?? "") })),
    log,
    // مشاهداته للمحاضرات بالتطبيق: كم مرة فتحها، ولوين وصل منها
    lectures: views.sort((a, b) => String(b.last_at).localeCompare(String(a.last_at))).map((v) => ({ title: String(v.title || "محاضرة"), subject: String(v.subject ?? ""), times: Number(v.times ?? 0), percent: Number(v.percent ?? 0), last: String(v.last_at ?? "") })),
    // أعطال التطبيق بتلفونه (آخر 20)
    crashes: await (await import("./appCrash.ts")).crashesOf(uid),
    // خصم طالب العام: شنو اشترى السنة اللي فاتت (عليه خصم هالسنة)، وشنو اشترى هالسنة (عليه خصم السنة الجاية)
    retDisc: await (await import("./returnDisc.ts")).retFileInfo(uid),
    // 🔁 درجاته بالتطبيق القديم إذا انتقل من لوحة 1
    oldMarks: await (await import("./moveStudents.ts")).oldMarks(uid),
    average: graded.length ? Math.round(graded.reduce((t, p) => t + Number(p.total), 0) / graded.length) : null,
  };
}
