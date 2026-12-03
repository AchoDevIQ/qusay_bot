// 🚦 أوراق السيطرة (طلبه 2026-12-03: «كل شي بمكان واحد»، مثل «المطبوعات» بلوحة صديقه بس جوه السيطرة):
// 📜 ورقة التعهد = ورقة إيقاف السيطرة: لكل موقوف ورقة تنطبع بيها درجات امتحانات سيطرته وكيو آره. ولي الأمر يوقّعها بالمعهد،
//    والمساعد يمسح الكيو آر بكاميرة تلفونه (لو الآيباد) من صفحة السيطرة: يرجع الطالب. ويگدر يرجّعه بدون مسح للاستثناءات.
// 🎓 الشهادات: لكل سيطرة، شهادة تقدير للي عبروها (لو المتفوقين بس) بدرجات امتحاناتها
import { find, one, type Row } from "./db.ts";
import { need } from "./webApi.ts";

export const CP_STAFF_PERM = "pledges";
type Cell = { exam: number; title: string; date: string; total: number | null; absent: boolean };

/** درجات الطالب بامتحانات وحدة سيطرة */
async function cellsOf(uid: number, ids: number[]): Promise<Cell[]> {
  const items = (await find("sched_items", { user_id: uid })).filter((i) => ids.includes(Number(i.exam_id)) && i.kind !== "optional" && i.status !== "skipped");
  const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), String(e.title ?? "امتحان")]));
  return ids.map((eid) => {
    const mine = items.filter((i) => Number(i.exam_id) === eid).sort((a, b) => Number(b.id) - Number(a.id));
    const it = mine.find((i) => i.graded_at && i.total !== null && i.total !== undefined) ?? mine[0];
    const graded = !!it?.graded_at && it.total !== null && it.total !== undefined;
    return { exam: eid, title: exams.get(eid) ?? "امتحان", date: String(it?.at ?? "").slice(0, 10), total: graded ? Number(it!.total) : null, absent: !!it && !graded && it.status === "missed" && it.exc_state !== "approved" };
  });
}

const segs = async () => {
  const { segmentsOf, bookExams, loadCfg } = await import("./checkpoints.ts");
  return segmentsOf(await bookExams(), await loadCfg());
};

/** 📜 أوراق التعهد للموقوفين (كلهم، لو طلاب معينين) */
export async function stopPapers(only?: number[]) {
  const { instituteOf } = await import("./checkpoints.ts");
  const { qrOf } = await import("./inPerson.ts");
  const serials = await (await import("./serials.ts")).serialsMap();
  const all = await segs();
  const out: { id: number; name: string; serial: number | null; inst: string; chapter: string; reason: string; score: number; max: number; need: number; absent: number; lectures: boolean; created: string; cells: Cell[]; qr: string }[] = [];
  for (const s of (await find("student_stops", {}, { order: ["-id"] })).filter((x) => !x.lifted && (!only || only.includes(Number(x.user_id))))) {
    const uid = Number(s.user_id);
    if (out.some((p) => p.id === uid)) continue;
    const st = await one("students", { user_id: uid });
    const seg = all.find((g) => g.chapter === s.chapter && g.exam === Number(s.block));
    out.push({
      id: uid, name: String(st?.name ?? ""), serial: serials[String(uid)] ?? null, inst: (await instituteOf(st)).name,
      chapter: String(s.chapter ?? ""), reason: String(s.reason ?? ""), score: Number(s.score ?? 0), max: Number(s.max ?? 0), need: Number(s.need ?? 0), absent: Number(s.absent ?? 0),
      lectures: !!s.lectures, created: String(s.created ?? "").slice(0, 10), cells: seg ? await cellsOf(uid, seg.ids) : [], qr: await qrOf(uid),
    });
  }
  return out;
}

/** السيطرات (للشهادات): كل وحدة وكم واحد عبرها */
export async function cpList() {
  const done = await find("checkpoint_done");
  return (await segs()).map((g) => ({ exam: g.exam, chapter: g.chapter, title: g.title, from: g.from, n: g.ids.length, passed: done.filter((d) => d.chapter === g.chapter && Number(d.block) === g.exam && Number(d.passed) === 1).length }));
}

/** 🎓 شهادات سيطرة: اللي عبروها، لو المتفوقين بس (معدلهم من حد المتفوقين فما فوق، والأصل 90) */
export async function cpCerts(exam: number, top: boolean) {
  const g = (await segs()).find((x) => x.exam === exam);
  need(g, "السيطرة غير موجودة");
  const min = (g!.honor?.min ?? 90) * g!.ids.length;
  const { withdrawnIds } = await import("./withdrawn.ts");
  const { testAccountIds } = await import("./studentApi.ts");
  const skip = new Set([...await withdrawnIds(), ...await testAccountIds()]);
  const serials = await (await import("./serials.ts")).serialsMap();
  const centers = new Map((await find("centers")).map((c) => [Number(c.id), String(c.name)]));
  const rows = (await find("checkpoint_done")).filter((d) => d.chapter === g!.chapter && Number(d.block) === exam && Number(d.passed) === 1 && Number(d.user_id) > 0 && !skip.has(Number(d.user_id)) && (!top || Number(d.score) >= min));
  const out = [];
  for (const d of rows) {
    const uid = Number(d.user_id);
    const st: Row | null = await one("students", { user_id: uid });
    if (!st) continue;
    out.push({ name: String(st.name ?? ""), serial: serials[String(uid)] ?? null, center: st.exam === "حضوري" && st.center_id ? centers.get(Number(st.center_id)) ?? "" : "💻 إلكتروني", chapter: g!.chapter, cells: await cellsOf(uid, g!.ids), avg: Math.round((Number(d.score) / g!.ids.length) * 10) / 10 });
  }
  need(out.length, top ? "ماكو متفوقين بهاي السيطرة" : "بعد ماكو أحد عبر هاي السيطرة");
  return out.sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name, "ar"));
}

/** 📷 المساعد مسح كيو آر ورقة التعهد (لو بطاقة الطالب): يرجع الطالب */
export async function liftByQr(qr: unknown, by: number) {
  const { studentFromQr } = await import("./inPerson.ts");
  const uid = await studentFromQr(qr);
  need(uid !== null, "هذا مو رمز طالب");
  const { liftStop } = await import("./checkpoints.ts");
  await liftStop(Number(uid), by);
  const { logActivity } = await import("./access.ts");
  await logActivity(Number(uid), "📜 ولي أمره وقّع ورقة التعهد، وانمسحت بالمعهد");
  return `✅ ${String((await one("students", { user_id: uid }))?.name ?? "الطالب")}: ولي أمره وقّع، ورجعتله المنصة`;
}
