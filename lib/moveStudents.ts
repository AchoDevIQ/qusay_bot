// 🔁 نقل الطلاب من لوحة 1 (تطبيق صديقه، البيانات الحقيقية) للوحتنا (الباب 2: مسار «إصدار التجريب» وبيانات التجربة). طلبه 2026-12-04:
//   «أنا اللي أنقلهم، ما أريد يدوسون 7 ضربات». صفحة «🔁 نقل الطلاب» تقرا طلاب لوحة 1 (قراءة بس، ما نكتب بالحقيقية أبداً)،
//   ولكل واحد فصوله المشتراة وآخر امتحان امتحنه. النقل:
//   ١. ينسخ معلوماته لبيانات التجربة، وفصوله المشتراة ببلاش (student_access)، ما ينحسب بالفلوس أبداً (ماكو بيعة عدنا)
//   ٢. حسابه بالبوت يبقى نفسه (بنفس رقم حسابه)، وينفتحله امتحانات فصوله، ويصير «يجرب التطبيق الجديد»
//   ٣. المحاضرات اللي قبل الامتحان اللي وصله (لكل فصل) تنفتحله بمساري
//   ٤. التطبيق يسأل السيرفر: إذا «انتقل»، ينقل تلفونه وحده للمسار الثاني (يسجل دخول مرة وحدة بنفس رقمه وكلمته)
//   «↩️ رجّعه» يرجعه للباب 1 بنفس الطريقة
import { find, insert, kvGet, kvSet, one, remove, update, type Row } from "./db.ts";
import { stamp } from "./util.ts";
import { authed, need } from "./webApi.ts";

const KEY = "moved_students";        // { [fu]: { uid, at, by, opens, back? } }
type Move = { uid: number; at: string; by: number; opens: Record<string, number>; back?: string; name: string };
async function moves(): Promise<Record<string, Move>> { try { const j = JSON.parse(await kvGet(KEY) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
const saveMoves = (m: Record<string, Move>) => kvSet(KEY, JSON.stringify(m));

const norm = (t: string) => t.replace(/[ًٌٍَُِّْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
const ORD = ["", "الفصل الأول", "الفصل الثاني", "الفصل الثالث", "الفصل الرابع", "الفصل الخامس"];
const dcQ = async (env: "prod" | "staging", q: string, v: Row = {}, write = false) => (await import("./appLectures.ts")).appDc(env, q, v, write);

// ---------- قراءة لوحة 1 (الحقيقية، قراءة بس)
let cache: { at: number; list: Row[] } | null = null;
async function oldStudents(): Promise<Row[]> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.list;
  const all: Row[] = [];
  for (let offset = 0; offset < 50_000; offset += 1000) {
    const d = await dcQ("prod", `query { students(limit: 1000, offset: ${offset}) { id firebaseUid fullName phone province status serial } }`);
    const page = (d.students as Row[] | undefined) ?? [];
    all.push(...page);
    if (page.length < 1000) break;
  }
  cache = { at: Date.now(), list: all };
  return all;
}

export async function searchOld(q: string) {
  const t = norm(q), digits = q.replace(/\D/g, "");
  need(t.length >= 2, "اكتب حرفين أو أكثر من الاسم، لو رقم التلفون");
  const mv = await moves();
  return (await oldStudents())
    .filter((s) => norm(String(s.fullName ?? "")).includes(t) || (digits.length >= 4 && String(s.phone ?? "").replace(/\D/g, "").includes(digits)) || String(s.serial ?? "") === q.trim())
    .slice(0, 40)
    .map((s) => ({ fu: String(s.firebaseUid), name: String(s.fullName ?? ""), phone: String(s.phone ?? ""), province: String(s.province ?? ""), serial: s.serial ?? null, moved: !!mv[String(s.firebaseUid)] && !mv[String(s.firebaseUid)].back }));
}

async function accessOf(env: "prod" | "staging", fu: string) {
  const D = await import("./appDevice.ts");
  const r = await D.call("GET", `${D.fsBase(env)}/student_access/${encodeURIComponent(fu)}`);
  if (r.status === 404) return { lessons: [] as string[], exams: [] as string[] };
  need(r.ok, "ما گدرنا نقرا مشتريات الطالب من التطبيق");
  const f = ((await r.json()) as Row).fields ?? {};
  const arr = (x: Row | undefined): string[] => ((x?.arrayValue?.values ?? []) as Row[]).map((v) => String(v.stringValue ?? "").toLowerCase()).filter(Boolean);
  return { lessons: arr(f.lessonChapterIds), exams: arr(f.examChapterIds) };
}

const STUDENT_FIELDS = "id firebaseUid fullName phone parentPhone province district gender birthDate gradeLevel curriculumLanguage telegramId status serial curriculum { id arabicTitle academicYear { id name } } academicYear { id name }";

/** طالب لوحة 1 بالتفصيل: فصوله المشتراة (محاضرات / امتحانات)، والامتحانات اللي امتحنها، واقتراح «لحد أي امتحان تنفتح المحاضرات» */
export async function oldDetail(fu: string) {
  const st = ((await dcQ("prod", `query ($fu: String!) { students(where: { firebaseUid: { eq: $fu } }, limit: 1) { ${STUDENT_FIELDS} } }`, { fu })).students as Row[] | undefined)?.[0];
  need(st, "الطالب مو موجود بلوحة 1");
  const acc = await accessOf("prod", fu);
  const chapters = st!.curriculum?.id ? (((await dcQ("prod", `query ($c: UUID!) { chapters(where: { curriculum: { id: { eq: $c } } }, limit: 100) { id orderPosition isTestChapter } }`, { c: st!.curriculum.id })).chapters ?? []) as Row[]) : [];
  const owned = chapters.filter((c) => !c.isTestChapter && ORD[Number(c.orderPosition)]).map((c) => ({ n: Number(c.orderPosition), label: ORD[Number(c.orderPosition)], lec: acc.lessons.includes(String(c.id).toLowerCase()), exam: acc.exams.includes(String(c.id).toLowerCase()) })).filter((c) => c.lec || c.exam);
  const taken0 = await takenOf(st!);
  const { bookExams } = await import("./checkpoints.ts");
  const book = await bookExams();
  const out = [];
  for (const c of owned) {
    const ours = (book.get(c.label) ?? []).map((e) => ({ id: Number(e.id), title: String(e.title ?? "") }));
    const taken = taken0.filter((t) => t.n === c.n).map((t) => ({ ...t, i: ours.findIndex((e) => e.id === t.exam) }));
    const last = Math.max(-1, ...taken.map((x) => x.i));
    // الاقتراح: الامتحان الجاي بعد آخر واحد امتحنه، ومحاضراته اللي قبله تنفتح. إذا ما امتحن ولا واحد: أول امتحان
    const next = ours[last + 1] ?? null;
    out.push({ ...c, exams: ours, taken: taken.map((x) => ({ title: x.title, total: x.total, at: x.at, matched: x.i >= 0 })), suggest: next ? next.id : last >= 0 ? -1 : 0 });
  }
  const mv = (await moves())[fu];
  return { fu, name: String(st!.fullName ?? ""), phone: String(st!.phone ?? ""), province: String(st!.province ?? ""), lang: st!.curriculumLanguage === "en" ? "إنجليزي" : "عربي", chapters: out, moved: !!mv && !mv.back, movedAt: mv?.at ?? "", opens: mv && !mv.back ? mv.opens ?? {} : null };
}

// ---------- النقل
/** امتحاناته بلوحة 1 (المسلّمة)، وكل واحد شنو يقابله من امتحاناتنا بنفس الفصل (بالاسم). exam = 0 إذا ما لگيناه */
async function takenOf(st: Row) {
  const papers = ((await dcQ("prod", `query ($id: UUID!) { answerPapers(where: { student: { id: { eq: $id } }, submittedAt: { isNull: false } }, limit: 500) { submittedAt totalDegree exam { arabicTitle chapter { orderPosition } } } }`, { id: st.id })).answerPapers ?? []) as Row[];
  const { bookExams } = await import("./checkpoints.ts");
  const book = await bookExams();
  return papers.map((p) => {
    const n = Number(p.exam?.chapter?.orderPosition);
    const title = String(p.exam?.arabicTitle ?? "");
    const ours = (book.get(ORD[n] ?? "") ?? []) as Row[];
    const hit = ours.find((e) => norm(String(e.title ?? "")) === norm(title)) ?? ours.find((e) => norm(String(e.title ?? "")).includes(norm(title)) || norm(title).includes(norm(String(e.title ?? ""))));
    return { n, label: ORD[n] ?? "", title, total: p.totalDegree === null || p.totalDegree === undefined ? null : Number(p.totalDegree), at: String(p.submittedAt ?? "").slice(0, 10), exam: hit ? Number(hit.id) : 0 };
  }).sort((a, b) => a.at.localeCompare(b.at));
}

/** 🔁 درجاته بالتطبيق القديم تنحفظ عدنا (طلبه 2026-12-04: «ينقلون درجاتهم»): بملفه، بمساري، وبصفحة ولي أمره. منفصلة عن تصحيحنا */
export async function saveOldMarks(uid: number, st: Row) {
  await remove("old_marks", { user_id: uid });
  for (const t of await takenOf(st)) {
    if (!t.label) continue;
    await insert("old_marks", { user_id: uid, chapter: t.label, exam_id: t.exam || null, title: t.title, total: t.total, at: t.at, created: stamp() });
  }
}

/** 🔗 الطالب المنقول انحذف تسجيله ورجع انربط برقم جديد: درجاته القديمة وسجل نقله يلحگونه للرقم الجديد
 *  (طلبه 2026-12-04: «قصي كاطع چان عنده درجتين… لازم ما تروح الدرجات») */
export async function followUid(fu: string, uid: number) {
  const m = await moves();
  const mv = m[fu];
  if (!mv || mv.back || !uid || Number(mv.uid) === uid) return false;
  await update("old_marks", { user_id: Number(mv.uid) }, { user_id: uid });
  m[fu] = { ...mv, uid };
  await saveMoves(m);
  return true;
}

/** الدرجات القديمة لطالب منقول (الأقدم أول) */
export async function oldMarks(uid: number) {
  return (await find("old_marks", { user_id: uid }, { order: ["at", "id"] })).map((r) => ({ chapter: String(r.chapter ?? ""), exam: Number(r.exam_id) || 0, title: String(r.title ?? ""), total: r.total === null || r.total === undefined ? null : Number(r.total), at: String(r.at ?? "") }));
}

/** يكتب بالتجربة بس: الطالب (إذا مو موجود) وفصوله المشتراة ببلاش بنفس المنهج والفصول هناك */
async function copyToStaging(st: Row, acc: { lessons: string[]; exams: string[] }) {
  const fu = String(st.firebaseUid);
  // المنهج نفسه بالتجربة (بالاسم، ونفس السنة إذا موجودة)، وفصوله بنفس الترتيب
  const curTitle = String(st.curriculum?.arabicTitle ?? "");
  const curs = curTitle ? (((await dcQ("staging", `query ($t: String!) { curricula(where: { arabicTitle: { eq: $t } }, limit: 20) { id academicYear { id name } } }`, { t: curTitle })).curricula ?? []) as Row[]) : [];
  const cur = curs.find((c) => c.academicYear?.name === st.curriculum?.academicYear?.name) ?? curs[0];
  need(cur, `المنهج «${curTitle || "؟"}» مو موجود ببيانات التجربة`);
  const prodCh = ((await dcQ("prod", `query ($c: UUID!) { chapters(where: { curriculum: { id: { eq: $c } } }, limit: 100) { id orderPosition } }`, { c: st.curriculum.id })).chapters ?? []) as Row[];
  const stgCh = ((await dcQ("staging", `query ($c: UUID!) { chapters(where: { curriculum: { id: { eq: $c } } }, limit: 100) { id orderPosition } }`, { c: cur!.id })).chapters ?? []) as Row[];
  const map = (ids: string[]) => ids.map((id) => { const p = prodCh.find((c) => String(c.id).toLowerCase() === id); return p ? stgCh.find((c) => Number(c.orderPosition) === Number(p.orderPosition))?.id : null; }).filter((x): x is string => !!x).map(String);
  const has = ((await dcQ("staging", `query ($fu: String!) { students(where: { firebaseUid: { eq: $fu } }, limit: 1) { id } }`, { fu })).students as Row[] | undefined)?.[0];
  if (!has) {
    await dcQ("staging", `mutation ($d: Student_Data!) { student_insert(data: $d) }`, { d: {
      firebaseUid: fu, fullName: st.fullName, phone: st.phone, parentPhone: st.parentPhone ?? "", province: st.province, district: st.district ?? null,
      gender: st.gender, birthDate: st.birthDate, gradeLevel: st.gradeLevel ?? null, gradeConfirmed: true, curriculumLanguage: st.curriculumLanguage ?? "ar",
      telegramId: st.telegramId ?? null, status: st.status ?? "active", academicYearId: cur!.academicYear?.id ?? st.academicYear?.id, curriculumId: cur!.id,
    } }, true);
  }
  const D = await import("./appDevice.ts");
  const val = (l: string[]) => ({ arrayValue: { values: l.map((s) => ({ stringValue: s })) } });
  const w = await D.call("PATCH", `${D.fsBase("staging")}/student_access/${encodeURIComponent(fu)}?updateMask.fieldPaths=lessonChapterIds&updateMask.fieldPaths=examChapterIds`,
    { fields: { lessonChapterIds: val(map(acc.lessons)), examChapterIds: val(map(acc.exams)) } });
  need(w.ok, "ما گدرنا نكتب فصوله ببيانات التجربة، حاول مرة ثانية");
}

const cleanOpens = (opens: Record<string, number>) => {
  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(opens ?? {})) if (ORD.includes(k) && Number.isInteger(Number(v))) clean[k] = Number(v);
  return clean;
};

/** ✏️ تغيير امتحان البداية بعد النقل (طلبه 2026-12-05: چان لازم «↩️ رجّعه» وينقله من جديد).
 *  الامتحانات اللي صارت قبل بدايته الجديدة: مواعيدها اللي بعدها ما إجت تنشال من جدوله (اللي امتحنه لو فاته يبقى مثل ما هو).
 *  واللي رجعت تدخل (قدّمت بدايته): تطلع له بالباقي ويرتبها مثل أي امتحان جديد */
export async function changeOpens(by: number, fu: string, opens: Record<string, number>) {
  const m = await moves();
  need(m[fu] && !m[fu].back, "هذا الطالب مو منقول");
  const uid = Number(m[fu].uid);
  const S = await import("./schedApi.ts");
  const before = (await S.boughtExams(uid)).map((e) => Number(e.id));
  m[fu].opens = { ...m[fu].opens, ...cleanOpens(opens) };
  await saveMoves(m);
  const after = new Set((await S.boughtExams(uid)).map((e) => Number(e.id)));
  const dropped = new Set(before.filter((x) => !after.has(x)));
  const now = stamp();
  const n = dropped.size ? await remove("sched_items", { user_id: uid, status: "waiting" }, { where: (r) => dropped.has(Number(r.exam_id)) && r.kind !== "optional" && String(r.at) > now }) : 0;
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, `✏️ تغير امتحان بدايته بعد النقل${n ? `، وانشال ${n} موعد من جدوله` : ""}`);
  return `✅ انحفظ امتحان بداية ${m[fu].name}${n ? `، وانشال ${n} موعد من جدوله (امتحانات صارت قبل بدايته)` : ""}`;
}

export async function moveStudent(by: number, fu: string, opens: Record<string, number>) {
  const st = ((await dcQ("prod", `query ($fu: String!) { students(where: { firebaseUid: { eq: $fu } }, limit: 1) { ${STUDENT_FIELDS} } }`, { fu })).students as Row[] | undefined)?.[0];
  need(st, "الطالب مو موجود بلوحة 1");
  const acc = await accessOf("prod", fu);
  await copyToStaging(st!, acc);
  // حسابه بالبوت: نفس الرقم إذا موجود، وفصوله وامتحاناتها (ببلاش، بلا بيعة)
  const chapters = st!.curriculum?.id ? (((await dcQ("prod", `query ($c: UUID!) { chapters(where: { curriculum: { id: { eq: $c } } }, limit: 100) { id orderPosition isTestChapter } }`, { c: st!.curriculum.id })).chapters ?? []) as Row[]) : [];
  const lab = (ids: string[]) => [...new Set(chapters.filter((c) => !c.isTestChapter && ids.includes(String(c.id).toLowerCase())).map((c) => ORD[Number(c.orderPosition)]).filter(Boolean))];
  const L = await import("./appLink.ts");
  const uid = await L.linkAppStudent("staging", {
    appId: String(st!.id ?? "").toLowerCase(), fu, telegramId: String(st!.telegramId ?? ""), name: String(st!.fullName ?? ""), phone: String(st!.phone ?? ""), parentPhone: String(st!.parentPhone ?? ""),
    province: String(st!.province ?? ""), grade: String(st!.gradeLevel ?? ""), lang: st!.curriculumLanguage === "en" ? "en" : "ar", gender: String(st!.gender ?? ""), birth: String(st!.birthDate ?? ""),
    chapters: lab([...acc.lessons, ...acc.exams]), examChapters: lab(acc.exams), lessonChapters: lab(acc.lessons), serial: Number(st!.serial) || 0,
  });
  await L.setPilot(uid, true);
  await saveOldMarks(uid, st!);
  const m = await moves();
  m[fu] = { uid, at: stamp(), by, opens: cleanOpens(opens), name: String(st!.fullName ?? "") };
  await saveMoves(m);
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, "🔁 انتقل من لوحة 1 (التطبيق القديم) للوحتنا، وفصوله ببلاش، ودرجاته القديمة وياه");
  return `🔁 انتقل ${st!.fullName} ودرجاته القديمة وياه. من يفتح التطبيق ينتقل تلفونه وحده، ويسجل دخول مرة وحدة بنفس رقمه وكلمته`;
}

export async function moveBack(fu: string) {
  const m = await moves();
  need(m[fu] && !m[fu].back, "هذا الطالب مو منقول");
  m[fu].back = stamp();
  await saveMoves(m);
  const L = await import("./appLink.ts");
  await L.setPilot(m[fu].uid, false);
  await remove("old_marks", { user_id: m[fu].uid });
  const gone = await leaveOurs(fu, Number(m[fu].uid));
  return `↩️ رجع ${m[fu].name} للوحة 1${gone ? "، وانشال من لوحتنا كله (معلوماته وجدوله وامتحاناته عدنا وولي أمره ورسائله). تگدر تنقله من جديد كأنه أول مرة" : "، بس حسابه باقي عدنا لأن عنده مشتريات بالبوت"}. من يفتح التطبيق يرجع تلفونه للإصدار الرسمي`;
}
/** 🧹 الراجع للوحة 1 ينشال من لوحتنا كله (طلبه 2026-12-05: «المفروض يختفي من لوحتنا ويرجع لوحته هو… كأنما أصفر وأتست من جديد»).
 *  حسابه بالتطبيق ما ينلمس (دخوله نفسه بالتطبيق القديم)، ونسخته ببيانات التجربة تبقى (النقل الجاي يستعملها).
 *  اللي عنده بيعة بالبوت ما ينشال: فصوله اللي دفع بيها عدنا تبقى */
async function leaveOurs(fu: string, uid: number) {
  if ((await find("orders", { user_id: uid })).length) return false;
  await (await import("./studentWipe.ts")).wipeOurs(uid);
  await remove("app_links", { fu });
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, "↩️ رجع للوحة 1 (التطبيق القديم) وانشال من لوحتنا");
  return true;
}
/** 🧹 اللي رجع قبل هذا التعديل وبعده موجود عدنا: زر «شيله من لوحتنا» */
export async function cleanBack(fu: string) {
  const m = await moves();
  need(m[fu]?.back, "هذا الطالب مو راجع للوحة 1");
  const uid = Number((await one("app_links", { fu }))?.uid ?? m[fu].uid);
  need(await leaveOurs(fu, uid), "عنده مشتريات بالبوت، فحسابه يبقى عدنا. إذا تريد تحذفه، احذفه من صفحة الطلاب");
  return `🧹 انشال ${m[fu].name} من لوحتنا كله. تگدر تنقله من جديد كأنه أول مرة`;
}
/** انتقل بيوم من الأيام (حتى لو رجع): دخوله بالتطبيق مشترك ويا التطبيق القديم، فحسابه هناك ما ينمسح من عدنا */
export async function everMoved(fu: string) { return !!(await moves())[fu]; }
/** راجع للوحة 1 وما إله حساب عدنا: ما ينربط من جديد لحد ما تنقله مرة ثانية */
export async function returned(fu: string) { return !!(await moves())[fu]?.back; }

// ---------- 🆕 الطلاب الجدد على لوحتنا (طلب قصي العميري 2026-12-07، خطة صديقه): مفتاح بصفحة «🔁 نقل الطلاب»، مطفي بالأصل.
//   من يشتغل: كل طالب يسجل جديد من التطبيق، حتى من الإصدار الرسمي، ينسجل ببيانات التجربة (لوحة 2) مو بالحقيقية،
//   والتطبيق ينقل تلفونه وحده لإصدار التجريب (يسجل دخول برقمه مرة وحدة). فلوحة 1 ما يوصلها طالب جديد بعد.
//   النقل الوحده يحتاج نسخة التطبيق اللي بيها تحويل المسار (لازم تنشر على الإصدار الرسمي)
const NEW_KEY = "new_to_staging", NEW_FU = "new_staging_fu";
export const newToStagingOn = async () => (await kvGet(NEW_KEY)) === "1";
async function newFus(): Promise<Record<string, string>> { try { const j = JSON.parse(await kvGet(NEW_FU) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
/** سجل جديد ببيانات التجربة من تلفون على الإصدار الرسمي: التطبيق ينقله */
export async function markNewStaging(fu: string) { const m = await newFus(); if (!m[fu]) { m[fu] = stamp(); await kvSet(NEW_FU, JSON.stringify(m)); } }
export async function newStagingCount() { return Object.keys(await newFus()).length; }

/** للتطبيق: «staging» ينتقل للباب 2، «stable» يرجع للباب 1، لو ماكو شي */
export async function trackFor(fu: string, env: "prod" | "staging"): Promise<"staging" | "stable" | null> {
  const m = (await moves())[fu];
  if (!m) return env !== "staging" && (await newFus())[fu] ? "staging" : null;
  if (!m.back && env !== "staging") return "staging";
  if (m.back && env === "staging") return "stable";
  return null;
}

/** 🛤 مساري: لحد أي امتحان تنفتح المحاضرات لهذا الطالب بهذا الفصل (0 = ولا شي، -1 = كلها) */
export async function openUntil(uid: number, label: string): Promise<number | null> {
  const m = Object.values(await moves()).find((x) => x.uid === uid && !x.back);
  if (!m || !(label in m.opens)) return null;
  return Number(m.opens[label]);
}
/** 🗓 جدول المنقول: لكل فصل، الامتحان اللي يبدي منه (0 = من أول الفصل، -1 = خلّص الفصل كله). null = مو منقول */
export async function movedOpens(uid: number): Promise<Record<string, number> | null> {
  const m = Object.values(await moves()).find((x) => Number(x.uid) === uid && !x.back);
  return m ? m.opens ?? {} : null;
}
export async function movedUids() { return new Set(Object.values(await moves()).filter((x) => !x.back).map((x) => x.uid)); }

export async function moveAction(body: Row) {
  const uid = await authed(body.initData, "owner");
  const a = String(body.action ?? "list");
  let notice = "", extra: Row = {};
  if (a === "search") extra = { found: await searchOld(String(body.q ?? "")) };
  else if (a === "detail") extra = { detail: await oldDetail(String(body.fu ?? "")) };
  else if (a === "move") { notice = await moveStudent(uid, String(body.fu ?? ""), (body.opens ?? {}) as Record<string, number>); extra = { detail: await oldDetail(String(body.fu ?? "")) }; }
  else if (a === "opens") { notice = await changeOpens(uid, String(body.fu ?? ""), (body.opens ?? {}) as Record<string, number>); extra = { detail: await oldDetail(String(body.fu ?? "")) }; }
  else if (a === "back") notice = await moveBack(String(body.fu ?? ""));
  else if (a === "clean") notice = await cleanBack(String(body.fu ?? ""));
  else if (a === "pw") {
    const m = (await moves())[String(body.fu ?? "")];
    need(m, "هذا الطالب مو منقول");
    const link = await one("app_links", { fu: String(body.fu) });
    const { appLoginPassword } = await import("./appReg.ts");
    const r = await appLoginPassword(link ? Number(link.uid) : Number(m.uid));
    notice = `🔑 رمز دخول ${m.name} للتطبيق: ${r.password}  (رقمه ${r.phone}). يكتبه مرة وحدة إذا التطبيق طلب كلمة مرور، وبعدها تلفونه ينتقل وحده ويدخل برقمه بس`;
  }
  else if (a === "newToStaging") {
    await kvSet(NEW_KEY, body.on === true ? "1" : "");
    notice = body.on === true ? "🆕 تمام: كل طالب يسجل جديد من هسه ينسجل بلوحتنا، وتلفونه ينتقل لإصدار التجريب وحده" : "⏸ رجع الطالب الجديد ينسجل بلوحة 1 مثل قبل";
  }
  else need(a === "list", "أمر غير معروف");
  const linked = new Map((await find("app_links")).map((l) => [String(l.fu), Number(l.uid)]));
  const here = new Set((await find("students")).map((s) => Number(s.user_id)));
  // here: راجع وبعده موجود عدنا (رجع قبل ما «رجّعه» يصير يشيله): يطلعله زر «🧹 شيله من لوحتنا»
  const { linkedTg, tgForceOn } = await import("./tgLink.ts");
  const list = await Promise.all(Object.entries(await moves()).map(async ([fu, x]) => ({ fu, name: x.name, at: x.at, back: x.back ?? "", here: !!x.back && here.has(linked.get(fu) ?? Number(x.uid)), tg: !!await linkedTg(linked.get(fu) ?? Number(x.uid)) })));
  list.sort((p, q) => q.at.localeCompare(p.at));
  return { notice, moved: list, tgForce: await tgForceOn(), newOn: await newToStagingOn(), newCount: await newStagingCount(), ...extra };
}
