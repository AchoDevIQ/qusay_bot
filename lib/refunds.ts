// ↩️ استرجاع فصل من ملف الطالب (طلبه 2026-12-03: «الطلاب تضغط علينا واحنا نرجع لهم»):
// ينسد الفصل عن الطالب (محاضرات، امتحانات، لو الثنين) بكل مكان: البوت والتطبيق، والمبلغ اللي رجع للطالب
// ينحسب للمساعد اللي رجّعه، كأنه سلّمه لقصي العميري (ينقص من «بذمته»). وكلشي يرجع بدوسة «↩️ رجّعله الفصل».
//   محاضرات: ما تنحسب بالمسار ولا بمحاضرات التطبيق (lessonChapterIds بالتطبيق ينشال)
//   امتحانات: exam_access ينشال، وامتحاناته اللي بعدها ما صارت تنشال من جدوله (examChapterIds بالتطبيق ينشال)
//   الثنين: وملازمه هم تنسد
import { find, insert, insertIgnore, kvGet, kvSet, one, put, remove, type Row } from "./db.ts";
import { chapterOf } from "./appLink.ts";
import { stamp } from "./util.ts";
import { need } from "./webApi.ts";

export type RefundKind = "lec" | "exam" | "both";
export type Refund = {
  id: string; ch: number; kind: RefundKind; amount: number; staff: number; by: number; at: string; note: string;
  payId?: number; items?: Row[]; access?: Row[]; added?: string[]; app?: { lessons: string[]; exams: string[] } | null; appError?: string; undone?: string;
};
const key = (uid: number) => `refunds_${uid}`;
export const KIND_WORD: Record<RefundKind, string> = { lec: "المحاضرات", exam: "الامتحانات", both: "المحاضرات والامتحانات" };

export async function refundsOf(uid: number): Promise<Refund[]> {
  try { const l = JSON.parse((await kvGet(key(uid))) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
}
const save = (uid: number, l: Refund[]) => kvSet(key(uid), JSON.stringify(l));

/** الفصول المسترجعة (اللي بعدها ما رجعت): lec محاضراتها مسدودة، exam امتحاناتها مسدودة. الأسماء مثل «الفصل الأول» */
export async function revokedOf(uid: number): Promise<{ lec: Set<string>; exam: Set<string>; full: Set<string> }> {
  const lec = new Set<string>(), exam = new Set<string>();
  if (!uid) return { lec, exam, full: new Set() };
  for (const r of await refundsOf(uid)) {
    if (r.undone) continue;
    const label = chapterOf(r.ch);
    if (r.kind !== "exam") lec.add(label);
    if (r.kind !== "lec") exam.add(label);
  }
  return { lec, exam, full: new Set([...lec].filter((c) => exam.has(c))) };
}

/** امتحانات الفصل (من البنك): «الفصل الأول» */
async function chapterExamIds(label: string) {
  const { labelChapters } = await import("./scheduleRules.ts");
  return new Set((await find("bank_exams")).filter((e) => labelChapters(String(e.chapter ?? "")).includes(label)).map((e) => Number(e.id)));
}

/** بالتطبيق: يشيل الفصل من student_access (lessonChapterIds / examChapterIds) ويرجع اللي شاله، حتى يرجعه وقت «رجّعله» */
async function appRemove(uid: number, ch: number, kind: RefundKind): Promise<{ lessons: string[]; exams: string[] } | null> {
  const link = await one("app_links", { uid });
  if (!link?.fu) return null;
  const D = await import("./appDevice.ts");
  const base = await D.target(uid), fu = await D.fuOf(uid);
  const r = await D.call("GET", `${base}/student_access/${fu}`);
  if (r.status === 404) return { lessons: [], exams: [] };
  need(r.ok, "ما گدرنا نقرا مشتريات الطالب بالتطبيق");
  const f = ((await r.json()) as Row).fields ?? {};
  const arr = (x: Row | undefined): string[] => ((x?.arrayValue?.values ?? []) as Row[]).map((v) => String(v.stringValue ?? "")).filter(Boolean);
  const lessons = arr(f.lessonChapterIds), exams = arr(f.examChapterIds);
  const { chapterOrders } = await import("./appLectures.ts");
  const env = link.env === "staging" ? "staging" : "prod";
  const orders = await chapterOrders(env, [...new Set([...lessons, ...exams])]);
  const mine = (id: string) => orders[id]?.order === ch && !orders[id]?.test;
  const gone = { lessons: kind !== "exam" ? lessons.filter(mine) : [], exams: kind !== "lec" ? exams.filter(mine) : [] };
  if (!gone.lessons.length && !gone.exams.length) return gone;
  await appWrite(uid, lessons.filter((x) => !gone.lessons.includes(x)), exams.filter((x) => !gone.exams.includes(x)));
  return gone;
}
async function appWrite(uid: number, lessons: string[], exams: string[]) {
  const D = await import("./appDevice.ts");
  const base = await D.target(uid), fu = await D.fuOf(uid);
  const val = (l: string[]) => ({ arrayValue: { values: l.map((s) => ({ stringValue: s })) } });
  const w = await D.call("PATCH", `${base}/student_access/${fu}?updateMask.fieldPaths=lessonChapterIds&updateMask.fieldPaths=examChapterIds`,
    { fields: { lessonChapterIds: val(lessons), examChapterIds: val(exams) } });
  need(w.ok, "ما گدرنا نغير مشتريات الطالب بالتطبيق، حاول مرة ثانية");
}
async function appRestore(uid: number, gone: { lessons: string[]; exams: string[] }) {
  if (!gone.lessons.length && !gone.exams.length) return;
  const D = await import("./appDevice.ts");
  const base = await D.target(uid), fu = await D.fuOf(uid);
  const r = await D.call("GET", `${base}/student_access/${fu}`);
  const f = r.ok ? ((await r.json()) as Row).fields ?? {} : {};
  const arr = (x: Row | undefined): string[] => ((x?.arrayValue?.values ?? []) as Row[]).map((v) => String(v.stringValue ?? "")).filter(Boolean);
  await appWrite(uid, [...new Set([...arr(f.lessonChapterIds), ...gone.lessons])], [...new Set([...arr(f.examChapterIds), ...gone.exams])]);
}

/** ↩️ يسترجع الفصل: by اللي داسه. المبلغ نفس اللي دفعه الطالب بالضبط (ما ينكتب باليد، حتى ماكو غلط)،
 *  وينحسب لحساب اللي داس (المساعد اللي فاتح الصفحة). قصي العميري نفسه ما ينحسب على أحد */
export async function refundChapter(by: number, uid: number, b: Row): Promise<Refund> {
  need(await one("students", { user_id: uid }), "الطالب غير موجود");
  const ch = Number(b.ch), kind = (["lec", "exam", "both"].includes(String(b.kind)) ? String(b.kind) : "") as RefundKind;
  need(ch >= 1 && ch <= 5, "اختار الفصل");
  need(kind, "اختار شنو ينسترجع: المحاضرات، الامتحانات، لو الثنين");
  const label = chapterOf(ch);
  const { paidByChapter, refundAmount } = await import("./paid.ts");
  const paid = (await paidByChapter(uid)).find((x) => x.ch === ch)!;
  const amount = refundAmount(paid, kind);
  need(amount > 0 || paid.app, `ما لگينا شكد دفع على ${label} (${KIND_WORD[kind]})، فما ينسترجع من هنا`);
  const { isAdmin } = await import("./data.ts");
  const staff = await isAdmin(by) ? 0 : by;
  const list = await refundsOf(uid);
  need(!list.some((r) => !r.undone && r.ch === ch && (r.kind === "both" || kind === "both" || r.kind === kind)), `${label} مسترجع من قبل`);
  const r: Refund = { id: Math.random().toString(36).slice(2, 10), ch, kind, amount, staff, by, at: stamp(), note: String(b.note ?? "").trim().slice(0, 200) };
  // امتحانات: صلاحية الفصل، وامتحاناته اللي بعدها ما صارت (اللي امتحنها تبقى بدرجاتها)
  if (kind !== "lec") {
    const { labelChapters } = await import("./scheduleRules.ts");
    r.access = (await find("exam_access", { user_id: uid })).filter((a) => labelChapters(String(a.chapter)).includes(label));
    r.added = [];
    for (const a of r.access) {
      await remove("exam_access", { user_id: uid, chapter: a.chapter });
      // «الفصل الرابع والخامس» سوية: الفصل الثاني يبقى مفتوح لحاله
      for (const other of labelChapters(String(a.chapter)).filter((c) => c !== label)) {
        if (!(await one("exam_access", { user_id: uid, chapter: other }))) { await insertIgnore("exam_access", { user_id: uid, chapter: other }, { order_id: a.order_id ?? null, created: a.created ?? stamp() }); r.added.push(other); }
      }
    }
    const ids = await chapterExamIds(label);
    r.items = (await find("sched_items", { user_id: uid })).filter((i) => ids.has(Number(i.exam_id)) && i.status === "waiting");
    for (const i of r.items) await remove("sched_items", { id: i.id });
  }
  // بالتطبيق نفسه (إذا عنده حساب بيه). لو ما رد، يبقى مسدود عدنا والغلط ينكتب
  try { r.app = await appRemove(uid, ch, kind); } catch (e) { r.appError = (e as Error).message; }
  // 💰 المبلغ ينحسب للمساعد اللي رجّعه: كأنه سلّمه (ينقص من «بذمته»)
  if (amount && staff) {
    r.payId = Number(await insert("staff_pay", { staff_id: staff, amount, created: r.at }));
    const m = await payNotes();
    m[String(r.payId)] = `↩️ استرجاع ${label} (${KIND_WORD[kind]}) لـ${String((await one("students", { user_id: uid }))?.name ?? "طالب")}`;
    await kvSet(PAYS, JSON.stringify(m));
  }
  await save(uid, [...list, r]);
  return r;
}

/** ↩️ رجّعله الفصل: كلشي يرجع مثل قبل (الصلاحية، الامتحانات اللي انشالت، التطبيق، وحساب المساعد) */
export async function undoRefund(uid: number, id: unknown): Promise<Refund> {
  const list = await refundsOf(uid);
  const r = list.find((x) => x.id === String(id) && !x.undone);
  need(r, "هذا الاسترجاع مو موجود");
  for (const c of r!.added ?? []) await remove("exam_access", { user_id: uid, chapter: c });
  for (const a of r!.access ?? []) await put("exam_access", a);
  for (const i of r!.items ?? []) if (!(await one("sched_items", { id: i.id }))) await put("sched_items", i);
  if (r!.app) await appRestore(uid, r!.app);
  if (r!.payId) {
    await remove("staff_pay", { id: r!.payId });
    const m = await payNotes(); delete m[String(r!.payId)]; await kvSet(PAYS, JSON.stringify(m));
  }
  r!.undone = stamp();
  await save(uid, list);
  return r!;
}

/** الدفعات اللي هي استرجاع لطالب (حتى تبين بحساب المساعد): رقم الدفعة ← شنو هي */
const PAYS = "refund_pays";
export async function payNotes(): Promise<Record<string, string>> {
  try { const m = JSON.parse((await kvGet(PAYS)) ?? "{}"); return m && typeof m === "object" ? m : {}; } catch { return {}; }
}
