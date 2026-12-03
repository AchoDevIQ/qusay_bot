// 📜 ورق التعهد و🎓 الشهادات (طلبه 2026-12-03، مثل «المطبوعات» بلوحة صديقه):
// التعهد: تختار امتحان أو أكثر ومركز، وأقل معدل وعدد غيابات بلا عذر. اللي ما عبرهن تطلعله ورقة تعهد تنطبع
// (بيها كيو آر الطالب)، ورسالة إله ولولي أمره: يراجع المعهد بأيام امتحانه ويوقّع. وتختار إذا تنوقف المنصة عليه لحد ما يوقّع
// (نفس إيقاف السيطرة). المساعد بالمركز يمسح كيو آر الورقة (أو بطاقة الطالب) لو يدوس «✅ وقّع»: تنحسب موقعة ويرجع.
// الشهادات: «شهادة تقدير» لكل طالب بالمركز بدرجات الامتحانات المختارة، باسم قصي العميري
import { find, insert, one, update, type Row } from "./db.ts";
import { stamp, esc } from "./util.ts";
import { authed, need } from "./webApi.ts";

export const PLEDGE_PERM = "pledges";

type ExamCell = { exam: number; title: string; date: string; total: number | null; absent: boolean; none?: boolean };
export type Cand = { id: number; name: string; serial: number | null; center: string; cells: ExamCell[]; sum: number; avg: number; absent: number; need: boolean; pending: boolean };

const ids = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))];
const OPEN = new Set(["waiting", "started", "exception", "attended"]);

/** الامتحانات بالترتيب (لكل فصل) والمراكز */
async function pickData() {
  const exams = (await find("bank_exams")).filter((e) => e.title).sort((a, b) => String(a.chapter).localeCompare(String(b.chapter)) || Number(a.ord ?? 0) - Number(b.ord ?? 0) || Number(a.id) - Number(b.id));
  const centers = (await find("centers", { active: 1 }, { order: ["id"] })).map((c) => ({ id: Number(c.id), name: String(c.name) }));
  return { exams: exams.map((e) => ({ id: Number(e.id), title: String(e.title), chapter: String(e.chapter ?? "") })), centers };
}

/** كل طالب امتحاناته المختارة بالمكان المختار: درجته لو غيابه، ومعدله وغياباته بلا عذر.
 *  place: -1 كل الأماكن، 0 الإلكتروني، أو رقم المركز. min/absentMin: شرط التعهد (null = ما يتحسب) */
export async function candidates(examIds: number[], place: number, min: number | null, absentMin: number | null, only?: number[]): Promise<Cand[]> {
  need(examIds.length, "اختار امتحان واحد على الأقل");
  const exams = new Map((await find("bank_exams")).filter((e) => examIds.includes(Number(e.id))).map((e) => [Number(e.id), e]));
  const items = (await find("sched_items")).filter((i) => exams.has(Number(i.exam_id)) && Number(i.user_id) > 0 && i.kind !== "optional" && i.status !== "skipped");
  const { testAccountIds } = await import("./studentApi.ts");
  const { withdrawnIds } = await import("./withdrawn.ts");
  const skip = new Set([...await testAccountIds(), ...await withdrawnIds()]);
  const serials = await (await import("./serials.ts")).serialsMap();
  const centers = new Map((await find("centers")).map((c) => [Number(c.id), String(c.name)]));
  const pending = new Set((await find("pledges")).filter((p) => !p.signed).map((p) => Number(p.user_id)));
  const byUser = new Map<number, Row[]>();
  for (const i of items) byUser.set(Number(i.user_id), [...(byUser.get(Number(i.user_id)) ?? []), i]);
  const out: Cand[] = [];
  for (const [uid, its] of byUser) {
    if (skip.has(uid) || (only && !only.includes(uid))) continue;
    // 🛟 اللي عنده تعويض بعده ما خلص لهالامتحانات: غيابه مقصود، ما يطلعله تعهد
    if (its.some((i) => (i.kind === "catchup" || i.retake_of) && OPEN.has(String(i.status)))) continue;
    const st = await one("students", { user_id: uid });
    if (!st) continue;
    const inPerson = st.exam === "حضوري" && st.center_id;
    if (place === 0 && inPerson) continue;
    if (place > 0 && !(inPerson && Number(st.center_id) === place)) continue;
    const cells: ExamCell[] = examIds.map((eid) => {
      const e = exams.get(eid);
      const mine = its.filter((i) => Number(i.exam_id) === eid).sort((a, b) => Number(b.id) - Number(a.id));
      const it = mine.find((i) => i.graded_at && i.total !== null && i.total !== undefined) ?? mine[0];
      const title = String(e?.title ?? "امتحان");
      if (!it) return { exam: eid, title, date: "", total: null, absent: false, none: true };
      const graded = !!it.graded_at && it.total !== null && it.total !== undefined;
      const absent = !graded && it.status === "missed" && it.exc_state !== "approved";
      return { exam: eid, title, date: String(it.at ?? "").slice(0, 10), total: graded ? Number(it.total) : null, absent };
    });
    const counted = cells.filter((c) => !c.none && (c.total !== null || c.absent));
    if (!counted.length) continue;
    const sum = counted.reduce((t, c) => t + (c.total ?? 0), 0);
    const avg = Math.round((sum / counted.length) * 10) / 10;
    const absent = counted.filter((c) => c.absent).length;
    const needs = (min !== null && avg < min) || (absentMin !== null && absentMin > 0 && absent >= absentMin);
    out.push({ id: uid, name: String(st.name ?? ""), serial: serials[String(uid)] ?? null, center: inPerson ? centers.get(Number(st.center_id)) ?? "" : "💻 إلكتروني", cells, sum, avg, absent, need: needs, pending: pending.has(uid) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/** يسوي التعهد لكل طالب مختار: يحفظه، ويوقف المنصة إذا اختار، ويدز للطالب ولولي أمره */
async function createPledges(by: number, examIds: number[], studentIds: number[], stop: boolean, min: number | null, absentMin: number | null) {
  need(studentIds.length, "اختار طالب واحد على الأقل");
  const rows = await candidates(examIds, -1, min, absentMin, studentIds);
  need(rows.length, "ما لگيت هالطلاب بهالامتحانات");
  const { activeStop, instituteOf } = await import("./checkpoints.ts");
  const { boughtLectures, guardianOf, logActivity } = await import("./access.ts");
  const { send } = await import("./telegram.ts");
  const chapter = String((await one("bank_exams", { id: examIds[0] }))?.chapter ?? "");
  const made: number[] = [];
  for (const r of rows) {
    const titles = r.cells.filter((c) => !c.none).map((c) => c.title).join("، ");
    let stopId: number | null = null;
    if (stop && !await activeStop(r.id)) {
      const lectures = await boughtLectures(r.id) ? 1 : 0;
      await insert("student_stops", { user_id: r.id, chapter, block: 0, score: r.sum, max: r.cells.filter((c) => !c.none).length * 100, need: min ?? 0, absent: r.absent, reason: `تعهد: ${titles}`, lectures, created: stamp(), lifted: null, lifted_by: null });
      stopId = Number((await activeStop(r.id))?.id ?? 0) || null;
    }
    await insert("pledges", { user_id: r.id, exam_ids: JSON.stringify(examIds), detail: JSON.stringify({ cells: r.cells, sum: r.sum, avg: r.avg, absent: r.absent, min, absentMin }), center: r.center, stop_id: stopId, created: stamp(), by_id: by, signed: null, signed_by: null });
    const p = (await find("pledges", { user_id: r.id }, { order: ["-id"] }))[0];
    made.push(Number(p?.id));
    const st = await one("students", { user_id: r.id });
    const inst = await instituteOf(st);
    const why = [r.cells.some((c) => c.total !== null) ? `معدله ${r.avg} من 100` : "", r.absent ? `غاب ${r.absent} مرة بلا عذر` : ""].filter(Boolean).join("، ");
    const stopLine = stopId ? "\n\n⛔ وتوقفت عليه المنصة (المحاضرات والامتحانات) لحد ما توقّعون التعهد." : "\n\nبخلاف ذلك راح تنوقف المنصة على الطالب.";
    const safe = async (to: number, text: string) => { try { await send(to, text); } catch (e) { console.error("pledge msg", e); } };
    await safe(r.id, `📜 <b>صدرت عليك ورقة تعهد</b>\n\nالامتحانات: ${esc(titles)}\n${esc(why)}\n\nلازم يحضر ولي أمرك إلى ${esc(inst.name)} بأيام امتحانك ويوقّع التعهد:\n${esc(inst.times)}${stopId ? "\n\n⛔ توقفت عليك المحاضرات والامتحانات لحد ما يوقّع." : ""}`);
    const g = await guardianOf(r.id);
    if (g) await safe(Number(g.guardian_id), `📜 <b>تم إصدار تعهد لابنكم ${esc(r.name)}</b>\n\nالامتحانات: ${esc(titles)}\n${esc(why)}\n\nيرجى مراجعة ${esc(inst.name)} اللي يمتحن بيه الطالب، بنفس أيام امتحانه:\n${esc(inst.times)}${stopLine}`);
    await logActivity(r.id, `📜 صدر عليه تعهد (${titles}: ${why})${stopId ? "، وتوقفت عليه المنصة لحد ما يوقّع ولي أمره" : ""}`);
  }
  return made;
}

/** ✅ ولي الأمر وقّع: كل تعهدات الطالب اللي بعدها ما توقعت (لو تعهد واحد)، ويرجع إيقافه إذا كان من التعهد */
async function signPledges(by: number, studentId: number, pledgeId?: number) {
  const list = (await find("pledges", { user_id: studentId })).filter((p) => !p.signed && (!pledgeId || Number(p.id) === pledgeId));
  need(list.length, "هذا الطالب ما عليه تعهد ينتظر توقيع");
  const { activeStop, liftStop } = await import("./checkpoints.ts");
  for (const p of list) await update("pledges", { id: p.id }, { signed: stamp(), signed_by: by });
  const s = await activeStop(studentId);
  if (s && list.some((p) => Number(p.stop_id) === Number(s.id))) await liftStop(studentId, by);
  const { logActivity } = await import("./access.ts");
  await logActivity(studentId, `✅ ولي أمره وقّع التعهد${list.length > 1 ? ` (${list.length})` : ""}`);
  const st = await one("students", { user_id: studentId });
  return `✅ ${String(st?.name ?? "الطالب")}: التعهد انحسب موقّع${s && list.some((p) => Number(p.stop_id) === Number(s.id)) ? "، والمنصة رجعتله" : ""}`;
}

/** التعهدات (آخر 400): اللي تنتظر توقيع أول */
async function pledgeList() {
  const all = (await find("pledges")).sort((a, b) => Number(!!a.signed) - Number(!!b.signed) || Number(b.id) - Number(a.id)).slice(0, 400);
  const names = new Map<number, string>();
  for (const p of all) if (!names.has(Number(p.user_id))) names.set(Number(p.user_id), String((await one("students", { user_id: p.user_id }))?.name ?? "طالب"));
  return all.map((p) => {
    let d: { cells?: ExamCell[]; avg?: number; absent?: number } = {};
    try { d = JSON.parse(String(p.detail ?? "{}")); } catch { /* */ }
    return { id: Number(p.id), student: Number(p.user_id), name: names.get(Number(p.user_id)) ?? "", center: String(p.center ?? ""), exams: (d.cells ?? []).filter((c) => !c.none).map((c) => c.title).join("، "), avg: d.avg ?? null, absent: d.absent ?? 0, stop: !!p.stop_id, created: String(p.created ?? ""), signed: String(p.signed ?? "") };
  });
}

/** بيانات الطباعة: ورقة لكل تعهد (بيها كيو آر الطالب حتى ينمسح بالمركز) */
async function printPledges(pids: number[]) {
  const { qrOf } = await import("./inPerson.ts");
  const { instituteOf } = await import("./checkpoints.ts");
  const serials = await (await import("./serials.ts")).serialsMap();
  const out = [];
  for (const id of pids) {
    const p = await one("pledges", { id });
    if (!p) continue;
    const uid = Number(p.user_id);
    const st = await one("students", { user_id: uid });
    let d: { cells?: ExamCell[]; avg?: number; absent?: number; min?: number | null } = {};
    try { d = JSON.parse(String(p.detail ?? "{}")); } catch { /* */ }
    out.push({ id, name: String(st?.name ?? ""), serial: serials[String(uid)] ?? null, center: String(p.center ?? ""), inst: (await instituteOf(st)).name, cells: (d.cells ?? []).filter((c) => !c.none), avg: d.avg ?? null, absent: d.absent ?? 0, min: d.min ?? null, stop: !!p.stop_id, created: String(p.created ?? "").slice(0, 10), qr: await qrOf(uid) });
  }
  return out;
}

/** 🎓 الشهادات: لكل طالب مختار درجاته بالامتحانات المختارة ومعدله */
async function certificates(examIds: number[], place: number, studentIds: number[]) {
  need(studentIds.length, "اختار طالب واحد على الأقل");
  const rows = await candidates(examIds, place, null, null, studentIds);
  const chapter = String((await one("bank_exams", { id: examIds[0] }))?.chapter ?? "");
  return rows.map((r) => ({ name: r.name, serial: r.serial, center: r.center, cells: r.cells.filter((c) => !c.none), avg: r.avg, absent: r.absent, chapter }));
}

/** 🛤 مساري: إذا عليه تعهد بعده ما توقّع */
export async function pendingPledge(uid: number) {
  const p = (await find("pledges", { user_id: uid })).find((x) => !x.signed);
  if (!p) return null;
  const { instituteOf } = await import("./checkpoints.ts");
  return { inst: (await instituteOf(await one("students", { user_id: uid }))).name, stop: !!p.stop_id };
}

export const pendingPledges = async () => (await find("pledges")).filter((p) => !p.signed).length;

export async function pledgesAction(body: Row) {
  const uid = await authed(body.initData, PLEDGE_PERM);
  const a = String(body.action ?? "list");
  const exs = ids(body.exams);
  const place = Number.isInteger(Number(body.place)) ? Number(body.place) : -1;
  const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  let notice = "", extra: Row = {};
  if (a === "find") extra = { cands: await candidates(exs, place, num(body.min), num(body.absentMin)) };
  else if (a === "create") {
    const made = await createPledges(uid, exs, ids(body.students), body.stop === true, num(body.min), num(body.absentMin));
    notice = `📜 انسوى ${made.length} تعهد، ووصلت الرسالة للطالب وولي أمره${body.stop === true ? "، وتوقفت عليهم المنصة لحد ما يوقّعون" : ""}`;
    extra = { print: await printPledges(made) };
  } else if (a === "print") extra = { print: await printPledges(ids(body.ids)) };
  else if (a === "sign") {
    let sid = Number(body.student);
    if (body.qr) {
      const { studentFromQr } = await import("./inPerson.ts");
      const s = await studentFromQr(body.qr);
      need(s !== null, "هذا مو رمز طالب");
      sid = Number(s);
    }
    need(sid > 0, "الطالب غير موجود");
    notice = await signPledges(uid, sid, body.id ? Number(body.id) : undefined);
  } else if (a === "certs") extra = { certs: await certificates(exs, place, ids(body.students)) };
  return { ...await pickData(), list: await pledgeList(), notice, ...extra };
}
