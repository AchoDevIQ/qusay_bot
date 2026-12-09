// واجهة صفحة الطلاب: الأرقام، البحث، تعديل المعلومات، الحذف، وقوائم PDF
import { activeStop, liftStop, stopView } from "./checkpoints.ts";
import { deviceOf, unlockDevice } from "./deviceLock.ts";
import { find, one, remove, setSession, update, type Row, kvGet, kvSet } from "./db.ts";
import { activityOf, guardianOf, logActivity } from "./access.ts";
import { GOVS, GRADES, toLatinDigits } from "./config.ts";
import { areasWithCenters, can, centerName, isAdmin, placeOf, staffName, student } from "./data.ts";
import { deliverMsg, voiceOf } from "./directMsg.ts";
import { listPdf } from "./documents.ts";
import { deliverPassword } from "./password.ts";
import { saveStudent, studentFromForm } from "./student.ts";
import { api } from "./telegram.ts";
import { esc, stamp } from "./util.ts";
import { openException, startNowForTest } from "./examRoom.ts";
import { TEST_STUDENTS, addTestPaper, addTestStudent, clearInPersonTests, giveTestChapter, deleteTests, inPersonTests, makeInPersonOne, makeInPersonSet, makeTests, startInPersonTest, startTestExam } from "./gradeApi.ts";
import { fileToken, homeToken, manageToken, viewToken } from "./webAuth.ts";
import { studentPapers } from "./studentPapers.ts";
import { studentFile } from "./studentFile.ts";
import { aiWhyNot } from "./aiGrade.ts";
import { guardianState, whatsappOf } from "./guardianWatch.ts";
import { moveExam, retakeExam } from "./examMoves.ts";
import { prettyAt } from "./scheduleRules.ts";
import { studentCode } from "./inPerson.ts";
import QRCode from "qrcode";
import { SCHED_PERM, clearForManage, dropExam, droppedOf, placeExam, movePick, resetSchedule, setPerDay, setStudentHoliday, studentSchedule, undropExam } from "./schedApi.ts";
import { authed, intOf, need } from "./webApi.ts";

export const STUDENTS_PERM = "students";
/** رسالة لطالب واحد أو لولي أمره من صفحة الطلاب */
export const MSG_PERM = "msg";
const RECENT = 100;

// 🧪 حسابات التجربة (طلبه 2026-11-26: «تنظف لي لوحة الطلاب، التجريبي يكون وحده»): طلاب التجربة (رقمهم سالب)
// والحسابات الحقيقية اللي أشّرها «🧪 حساب تجربة» (مثل رقمه 901) ما تطلع بالقائمة ولا البحث ولا الإحصاء ولا الطباعة،
// تطلع بس جوه «🧪 التجريب» آخر الصفحة
const TEST_ACCTS = "test_accounts";
export async function testAccountIds(): Promise<number[]> { try { const l = JSON.parse((await kvGet(TEST_ACCTS)) ?? "[]"); return Array.isArray(l) ? l.map(Number) : []; } catch { return []; } }
export async function isTestAccount(uid: number) { return uid < 0 || (await testAccountIds()).includes(uid); }
async function realStudents(): Promise<Row[]> { const t = new Set(await testAccountIds()); return (await find("students")).filter((r) => r.user_id > 0 && !t.has(Number(r.user_id))); }

export async function studentsStats() {
  const rows = await realStudents();
  const f = (col: string, v: string) => rows.filter((r) => r[col] === v).length;
  return { all: rows.length, g6: f("grade", GRADES[0]), g5: f("grade", GRADES[1]), in: f("exam", "حضوري"),
    on: f("exam", "إلكتروني"), ar: f("curr", "عربي"), en: f("curr", "إنجليزي") };
}
export async function sendStudentsPdf(chat: number, fifth: boolean) {
  const real = await realStudents();
  const rows = (fifth ? real.filter((r) => r.grade === GRADES[1]) : real).sort((a, b) => (fifth ? 0 : String(a.grade).localeCompare(String(b.grade))) || String(a.name).localeCompare(String(b.name), "ar"));
  return await listPdf(chat, fifth ? "طلاب الخامس العلمي" : "كل الطلاب المسجلين", ["الاسم", "الصف", "المنهج", "المحافظة", "الهاتف 1", "الهاتف 2", "الامتحان"],
    await Promise.all(rows.map(async (r) => [r.name, r.grade, r.curr, placeOf(r), r.phone1, r.phone2, (r.exam ?? "") + (r.center_id ? " - " + await centerName(r.center_id) : "")])),
    fifth ? "students_5th" : "students_all");
}
const view = async (s: Row, admin = false) => ({
  // رمز ولي الأمر يشوفه صاحب البوت بس
  gcode: admin ? await (await import("./guardianPin.ts")).issuedCode(s.user_id) : "",
  // ✈️ مفتوحله «ولي أمري مسافر»؟ (مخفي عن الكل إلا اللي يفتحه صاحب البوت)
  travel: admin ? await (await import("./guardianLock.ts")).travelAllowed(s.user_id) : false,
  tonePick: admin ? (await kvGet((await import("./examAlarm.ts")).tonePickKey(s.user_id))) === "1" : false,
  id: s.user_id, username: s.username ?? "", name: s.name, curr: s.curr, grade: s.grade, gov: s.gov, side: s.side ?? "", area: s.area,
  phone1: s.phone1, phone2: s.phone2, exam: s.exam ?? "", gender: s.gender ?? "", guardian: !!await guardianOf(s.user_id),
  // 🔁 تغيير ولي الأمر ينتظر الجديد يفتح الرابط: رقمه
  gpend: (await import("./guardianChange.ts")).showPhone((await (await import("./guardianChange.ts")).pendingChange(Number(s.user_id)))?.phone ?? ""),
  // ✈️ مراسلة تليگرام من حسابك (طلبه 2026-12-05: «مو كبوت، كحساب اللي أنا فاتحه»): للطالب ولولي أمره
  tgChat: (await import("./makeup.ts")).tgChatUrl(Number(s.user_id), s.username ?? "", s.phone1 ?? ""),
  gtgChat: await (async () => { const g = await guardianOf(s.user_id); return g ? (await import("./makeup.ts")).tgChatUrl(Number(g.guardian_id)) : ""; })(),
  // 🔢 التسلسل، و⛔ موقوف (السيطرة)، و🚪 مستقيل
  serial: (await (await import("./serials.ts")).serialsMap())[String(s.user_id)] ?? null,
  stopped: !!await (await import("./checkpoints.ts")).activeStop(s.user_id),
  pace: (await paceMap()).get(Number(s.user_id)) ?? "",
  withdrawn: await (await import("./withdrawn.ts")).isWithdrawn(s.user_id), pilot: await (await import("./appLink.ts")).isPilot(s.user_id), moved: (await (await import("./moveStudents.ts")).movedUids()).has(Number(s.user_id)), sos: (await (await import("./studentVis.ts")).sosIds()).includes(s.user_id), door: !!await one("door_links", { user_id: s.user_id }), app: !!await one("app_links", { uid: s.user_id }), pin: !!await one("guardian_pins", { user_id: s.user_id }) && !!await (await import("./guardianPin.ts")).issuedCode(s.user_id), gw: await guardianOf(s.user_id) ? await guardianState(s.user_id) : null, wa: whatsappOf(s.phone2), device: await deviceOf(s.user_id), stop: stopView(await activeStop(s.user_id)), centerId: s.center_id ?? 0, center: await centerName(s.center_id), created: s.created, birth: s.birth ?? "", updated: s.updated ?? "",
});

/** 🚀 المسرّعين و🐢 المبطئين (طلبه 2026-12-05: «لازم قائمة للمسرعين وقائمة للمبطئين، وأريدهم مبينين»):
 *  مسرّع = جدوله خاص، أو مقدِّم امتحانات قبل جماعته. مبطئ = جدول بطيء (الخامس) */
let paceMemo: { at: number; map: Promise<Map<number, "fast" | "slow">> } | null = null;
// القائمة تسأل عن كل طالب، فنحسبها مرة وحدة كل كم ثانية
function paceMap() {
  if (!paceMemo || Date.now() - paceMemo.at > 3000) paceMemo = { at: Date.now(), map: paceCalc() };
  return paceMemo.map;
}
async function paceCalc(): Promise<Map<number, "fast" | "slow">> {
  const out = new Map<number, "fast" | "slow">();
  for (const sc of await find("schedules")) {
    if (sc.mode === "private") out.set(Number(sc.user_id), "fast");
    else if (sc.mode === "slow") out.set(Number(sc.user_id), "slow");
  }
  for (const i of await find("sched_items", {}, { where: (x) => x.kind === "early" && x.status === "waiting" })) if (!out.has(Number(i.user_id))) out.set(Number(i.user_id), "fast");
  return out;
}
// sex: بنين / بنات. st (أزرار الحالة، طلبه 2026-12-02): active نشط، incomplete غير مكتمل (ما مسوي حساب لولي أمره)، stopped موقوف، withdrawn مستقيل
// pace: fast مسرّعين، slow مبطئين
type Filters = { curr?: string; grade?: string; exam?: string; gov?: string; sex?: string; st?: string; pace?: string };
/** البحث والفلاتر سوية. يرجع كل المطابقين، والصفحة تعرض أولهم */
async function matching(q: string, f: Filters) {
  paceMemo = null;   // كل بحث يحسب المسرّعين والمبطئين من جديد، والطلاب اللي تطلع بنفس الطلب تاخذ نفس الحساب
  const s = toLatinDigits(q.trim()).toLowerCase();
  const has = (v: unknown) => v !== null && String(v).toLowerCase().includes(s);
  const test = new Set(await testAccountIds());
  const serials = await (await import("./serials.ts")).ensureSerials();
  const sx = f.sex === "بنين" || f.sex === "بنات" ? f.sex : "";
  const { genderWord } = await import("./basics.ts");
  // أزرار الحالة: مين عنده ولي أمر، مين موقوف، مين مستقيل
  const guarded = f.st ? new Set((await find("guardians")).map((g) => Number(g.student_id))) : null;
  const stopped = f.st ? new Set((await find("student_stops", {}, { where: (x) => !x.lifted })).map((x) => Number(x.user_id))) : null;
  const gone = f.st ? new Set(await (await import("./withdrawn.ts")).withdrawnIds()) : null;
  const stOk = (id: number) => {
    if (!f.st) return true;
    const w = gone!.has(id), stp = stopped!.has(id), g = guarded!.has(id);
    if (f.st === "withdrawn") return w;
    if (f.st === "stopped") return stp && !w;
    if (f.st === "incomplete") return !g && !stp && !w;
    if (f.st === "active") return g && !stp && !w;
    return true;
  };
  const paces = f.pace ? await paceMap() : null;
  const rows = await find("students", {}, {
    where: (r) => r.user_id > 0 && !test.has(Number(r.user_id)) && (!s || has(r.name) || has(r.phone1) || has(r.phone2) || String(serials[String(r.user_id)] ?? "") === s) && (!f.curr || r.curr === f.curr) && (!f.grade || r.grade === f.grade) && (!f.exam || r.exam === f.exam) && (!f.gov || r.gov === f.gov) && (!sx || genderWord(r.gender) === sx),
    order: s || f.curr || f.grade || f.exam || f.gov || sx || f.st || f.pace ? ["name"] : ["-created"],
  });
  return rows.filter((r) => stOk(Number(r.user_id)) && (!paces || paces.get(Number(r.user_id)) === f.pace));
}
const filtersOf = (raw: unknown): Filters => { const f = (raw ?? {}) as Row; return { curr: f.curr || "", grade: f.grade || "", exam: f.exam || "", gov: f.gov || "", sex: f.sex || "", st: f.st || "", pace: f.pace === "fast" || f.pace === "slow" ? f.pace : "" }; };
async function sendPicked(chat: number, title: string, rows: Row[]) {
  return await listPdf(chat, title, ["الاسم", "الصف", "المنهج", "المحافظة", "الهاتف 1", "الهاتف 2", "الامتحان"],
    await Promise.all(rows.map(async (r) => [r.name, r.grade, r.curr, placeOf(r), r.phone1, r.phone2, (r.exam ?? "") + (r.center_id ? " - " + await centerName(r.center_id) : "")])), "students");
}
/** 📊 تصدير Excel (طلبه 2026-12-02): نتيجة البحث والفلاتر (أو الكل) بملف يفتح بالإكسل، كل طالب بسطر */
export async function studentsCsv(uid: number, q: string, rawFilters: unknown) {
  need(await can(uid, STUDENTS_PERM), "ما عندك صلاحية", 403);
  const rows = await matching(q, filtersOf(rawFilters));
  const serials = await (await import("./serials.ts")).serialsMap();
  const guarded = new Set((await find("guardians")).map((g) => Number(g.student_id)));
  const stopped = new Set((await find("student_stops", {}, { where: (x) => !x.lifted })).map((x) => Number(x.user_id)));
  const gone = new Set(await (await import("./withdrawn.ts")).withdrawnIds());
  const { genderWord } = await import("./basics.ts");
  const cell = (v: unknown) => { const t = String(v ?? "").replace(/\r?\n/g, " "); return /[",;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["التسلسل", "الاسم", "الجنس", "الصف", "المنهج", "المحافظة", "المنطقة", "هاتف الطالب", "هاتف ولي الأمر", "الامتحان", "المركز", "ولي الأمر", "الحالة", "تاريخ التسجيل"];
  const lines = [head.map(cell).join(",")];
  for (const r of rows) {
    const id = Number(r.user_id);
    const state = gone.has(id) ? "مستقيل" : stopped.has(id) ? "موقوف" : guarded.has(id) ? "نشط" : "غير مكتمل";
    // الأرقام تبقى نص (الصفر اللي بالأول ما يضيع)
    lines.push([serials[String(id)] ?? "", r.name, genderWord(r.gender) ?? "", r.grade, r.curr, r.gov, [r.side, r.area].filter(Boolean).join(" - "),
      r.phone1 ? `="${r.phone1}"` : "", r.phone2 ? `="${r.phone2}"` : "", r.exam ?? "", r.center_id ? await centerName(r.center_id) : "", guarded.has(id) ? "مربوط" : "لا", state, String(r.created ?? "").slice(0, 10)].map((v) => String(v).startsWith("=\"") ? v : cell(v)).join(","));
  }
  await logActivity(uid, `📊 صدّر قائمة الطلاب Excel (${rows.length})`);
  return { name: `students_${new Date().toISOString().slice(0, 10)}.csv`, body: "\uFEFF" + lines.join("\r\n") };
}
const resetsOf = (raw: unknown): string[] => { try { const l = JSON.parse(String(raw ?? "[]")); return Array.isArray(l) ? l.map(String) : []; } catch { return []; } };
/** 📱 جهاز التطبيق يطلع وحده من ينفتح ملف طالب التطبيق، ويا كم مرة انعاد تعيين جهازه. لو التطبيق ما رد: الغلط بس */
async function appDevOf(id: number) {
  if (!await one("app_links", { uid: id })) return null;
  const resets = resetsOf(await kvGet(`appdev_resets_${id}`));
  try {
    return { id, ...await (await import("./appDevice.ts")).appDeviceState(id), resets: resets.length, lastReset: resets.at(-1) ?? "" };
  } catch (e) {
    return { id, error: (e as Error).message || "ما گدرنا نوصل للتطبيق", resets: resets.length, lastReset: resets.at(-1) ?? "" };
  }
}
/** ↩️ استرجاع فصل بملفه: اللي انسترجع، والمساعدين (منو رجّع الفلوس)، وشنو عنده هسه من كل فصل */
async function refundOut(id: number) {
  const R = await import("./refunds.ts");
  const { chapterOf } = await import("./appLink.ts");
  const { lectureChapters } = await import("./access.ts");
  const { appChapters } = await import("./appLink.ts");
  const { scheduleChapters } = await import("./schedApi.ts");
  const lec = new Set([...(await lectureChapters(id)).map(chapterOf), ...await appChapters(id)]);
  const rev = await R.revokedOf(id);
  const exam = new Set(await scheduleChapters(id));
  const staff = await find("staff", {}, { order: ["name"] });
  const nameOf = (s: number) => (s ? String(staff.find((x) => Number(x.user_id) === s)?.name ?? `#${s}`) : "قصي العميري");
  const paid = await (await import("./paid.ts")).paidByChapter(id);
  return {
    id,
    list: (await R.refundsOf(id)).map((r) => ({ id: r.id, ch: chapterOf(r.ch), kind: R.KIND_WORD[r.kind], amount: r.amount, staff: nameOf(r.staff), at: r.at, note: r.note, undone: r.undone ?? "", appError: r.appError ?? "" })).reverse(),
    has: [1, 2, 3, 4, 5].map((n) => { const p = paid[n - 1]; return { n, label: chapterOf(n), lec: lec.has(chapterOf(n)) && !rev.lec.has(chapterOf(n)), exam: exam.has(chapterOf(n)), lecPaid: p.lec, examPaid: p.exam, app: p.app, lines: p.lines }; }),
  };
}
/** جدول الطالب بملفه، ويا اختيارات الإعادة (نسخ امتحاناته والمصححين والمصحح الثابت) */
async function schedOut(id: number) {
  const sc = await studentSchedule(id);
  // ✍️📷 الدرجة بالإيد ورفع الأوراق: لازم نعرف كل امتحان اتصحح لو لا
  const rows = new Map((await find("sched_items", { user_id: id })).map((r) => [Number(r.id), r]));
  const items = sc.items.map((i) => ({ ...i, graded: !!rows.get(Number(i.id))?.graded_at }));
  return { id, ...sc, items, accel: await (await import("./accel.ts")).accelOf(id), dropped: await droppedOf(id), view: `/store/myexams?t=${viewToken(id)}&view=1`, retake: await (await import("./retakeOpts.ts")).retakeOptions(sc.items.map((i: { exam: number }) => Number(i.exam))) };
}
/** طلاب التجربة: كل واحد ويا رابط يفتح صفحة امتحاناته كأنه هو */
async function testStudents() {
  const items = await find("sched_items"), access = await find("exam_access");
  return (await find("students")).filter((x) => x.user_id < 0).sort((a, b) => b.user_id - a.user_id).map((x) => {
    const mine = items.filter((i) => i.user_id === x.user_id);
    // الفصول اللي «مشتريها» من 📚، حتى صاحب البوت يعرف منو جاهز يجرب الجدول الخاص
    const chapters = access.filter((r) => r.user_id === x.user_id).map((r) => String(r.chapter));
    return { id: x.user_id as number, name: x.name as string, curr: String(x.curr ?? "عربي"), papers: mine.length, graded: mine.filter((i) => i.graded_at).length, chapters, link: `/store/myexams?t=${homeToken(x.user_id)}&owner=1`,
      // 🏠 رئيسيته كاملة (المتجر وكلشي) باللابتوب، مثل ما يشوفها هو (طلبه 2026-12-01: تلفون التجربة يطلع أسود من الحماية)
      home: `/store/home?t=${homeToken(x.user_id)}` };
  });
}
async function pageData(q: string, f: Filters, uid = 0) {
  const found = await matching(q, f);
  const rows = found.slice(0, RECENT);
  // فرعين: حضوري وإلكتروني، كل واحد بعدده
  const branches = f.pace ? await (async () => { const all = await matching(q, { ...f, exam: "" }); return { in: all.filter((r) => r.exam === "حضوري").length, on: all.filter((r) => r.exam !== "حضوري").length }; })() : null;
  const centers = await find("centers", { active: 1 }, { order: ["id"] });
  return {
    stats: await studentsStats(), results: await Promise.all(rows.map(async (r) => view(r, !!uid && await isAdmin(uid)))), found: found.length, branches, limit: RECENT, govs: GOVS,
    areas: (await areasWithCenters()).map((a) => ({ id: a.id, gov: a.gov, name: a.name, centers: centers.filter((c) => c.area_id === a.id).map((c) => ({ id: c.id, name: c.name })) })),
    tests: uid && await isAdmin(uid) ? await testStudents() : null,
    // حسابات حقيقية أشّرها «🧪 حساب تجربة»: تطلع بس جوه «🧪 التجريب»
    testAccts: await Promise.all((await testAccountIds()).map((i) => one("students", { user_id: i })).map(async (p) => { const r = await p; return r ? await view(r, !!uid && await isAdmin(uid)) : null; })).then((l) => l.filter(Boolean)),
    // 🎁 فصول التجربة ببلاش لكل حساب تجربة
    testCh: Object.fromEntries(await Promise.all((await testAccountIds()).map(async (i) => [String(i), await (await import("./testChapters.ts")).testChapters(i)] as const))),
    canMsg: uid ? await can(uid, MSG_PERM) : false,
    canGuard: uid ? await can(uid, "guardchange") : false,
    testVersions: uid && await isAdmin(uid) ? await testVersions() : null,
  };
}
/** الامتحانات ونماذجها، حتى صاحب البوت يرفع عليها ورقة تجربة من صور حقيقية */
async function testVersions() {
  // مرتبة حسب الفصل، وداخل الفصل حسب ترتيب المواضيع
  const list = (await find("bank_exams")).sort((a, b) => String(a.slug).localeCompare(String(b.slug)) || (a.pos ?? a.ord) - (b.pos ?? b.ord));
  const exams = new Map(list.map((e) => [e.id, e]));
  const order = [...exams.keys()];
  const qs = await find("bank_questions");
  return (await find("bank_versions", { kind: "mandatory" })).filter((v) => exams.has(v.exam_id))
    .sort((a, b) => order.indexOf(a.exam_id) - order.indexOf(b.exam_id) || String(a.model).localeCompare(String(b.model)))
    .map((v) => ({ id: v.id as number, exam: v.exam_id as number, slug: String(exams.get(v.exam_id)!.slug ?? ""), title: exams.get(v.exam_id)!.title as string, chapter: (exams.get(v.exam_id)!.chapter ?? "") as string, model: v.model as string,
      qs: qs.filter((q) => q.version_id === v.id).sort((a, b) => a.n - b.n).map((q) => ({ n: q.n as number, max: q.max_mark as number })) }))
    .filter((v) => v.qs.length);
}
/** «📩 رسالة»: كتابة أو فويس أو الاثنين، للطالب نفسه أو لولي أمره المربوط بالبوت. محمية ما تنحول */
async function messageAction(uid: number, form: FormData) {
  need(await can(uid, MSG_PERM), "ما عندك صلاحية الرسائل", 403);
  const id = Number(form.get("id"));
  const st = await student(id);
  need(st, "الطالب غير موجود");
  const toGuardian = form.get("to") === "guardian";
  const text = String(form.get("text") ?? "").trim().slice(0, 3000);
  const voice = voiceOf(form);
  need(text || voice, "اكتب رسالة أو سجل صوت");
  const g = toGuardian ? await guardianOf(id) : null;
  need(!toGuardian || g, "ولي أمره مو مربوط بالبوت. تگدر تراسله بالواتساب");
  const head = toGuardian ? `📩 <b>رسالة من قصي العميري</b>
بخصوص الطالب: <b>${esc(st!.name)}</b>` : "📩 <b>رسالة من قصي العميري</b>";
  await deliverMsg(toGuardian ? g!.guardian_id : id, `${head}${text ? `

${esc(text)}` : ""}`, voice);
  const by = await isAdmin(uid) ? "صاحب البوت" : await staffName(uid);
  const what = `${voice ? "فويس" : "رسالة"}${voice && text ? " ويا كتابة" : ""}`;
  await logActivity(id, toGuardian ? `📩 وصل ${what} لولي أمره من ${by}` : `📩 وصله ${what} من ${by}`);
  let f: Row = {};
  try { f = JSON.parse(String(form.get("filters") ?? "{}")); } catch { /* بدون فلاتر */ }
  return { ...await pageData(String(form.get("q") ?? ""), filtersOf(f), uid), notice: `✅ وصلت الرسالة ${toGuardian ? "لولي أمر" : "لـ"} ${st!.name}${id < 0 ? " (طالب تجربة، فوصلتك إنت)" : ""}` };
}
const TEST_MAX_PICS = 6, TEST_MAX_BYTES = 12 * 1024 * 1024;
/** رفع ورقة تجربة من صور حقيقية (صور جواب كل سؤال) */
export async function studentUpload(form: FormData) {
  const uid = await authed(form.get("initData"), STUDENTS_PERM);
  if (form.get("action") === "message") return await messageAction(uid, form);
  if (form.get("action") === "papersFor") {
    const { uploadFor } = await import("./manualPaper.ts");
    const pics: Buffer[] = [];
    for (const v of form.getAll("page")) if (v instanceof File && v.size) pics.push(Buffer.from(await v.arrayBuffer()));
    const sid = Number(form.get("id"));
    const notice = await uploadFor(uid, sid, Number(form.get("item")), pics);
    let filters = {};
    try { filters = JSON.parse(String(form.get("filters") ?? "{}")); } catch { /* */ }
    return { ...await pageData(String(form.get("q") ?? ""), filtersOf(filters), uid), notice, sched: await schedOut(sid) };
  }
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  need(form.get("action") === "testPaper", "أمر غير معروف");
  const byQ = new Map<number, Buffer[]>();
  for (const [k, v] of form.entries()) {
    const m = /^q_(\d+)$/.exec(k);
    if (!m || !(v instanceof File) || !v.size) continue;
    need(v.size <= TEST_MAX_BYTES, "صورة كبيرة هواية");
    const list = byQ.get(Number(m[1])) ?? [];
    need(list.length < TEST_MAX_PICS, `أكثر شي ${TEST_MAX_PICS} صور لكل سؤال`);
    list.push(Buffer.from(await v.arrayBuffer()));
    byQ.set(Number(m[1]), list);
  }
  const who = form.get("who") === "me" ? "me" : form.get("who") === "qusay" ? "qusay" : "ai";
  if (who === "qusay") {
    const Q = await import("./qusayGrade.ts");
    need(await Q.qgOn(), "«🧠 تصحيح قصي» طافي. شغله من صفحته أول");
    const why = await Q.versionWhyNot(Number(form.get("vid")));
    need(!why, `«🧠 تصحيح قصي» ما يگدر يصححها: ${why}`);
  }
  // ورقة تجربة لمؤمل: يصححها بأي موضوع (مثل قصي)، حتى لو الموضوع مو مأشر بصفحته. لازم بس خطوات الحل وخدمته شغالة (طلبه 2026-11-24)
  if (who === "ai") {
    const v = await one("bank_versions", { id: Number(form.get("vid")) });
    const why = v ? await aiWhyNot(v.exam_id, v.id) : null;
    need(!why || /مو مأشر/.test(why), `نظام التصحيح AI ما راح ياخذها: ${why}`);
  }
  const paperId = await addTestPaper(uid, Number(form.get("sid")), Number(form.get("vid")), byQ, who);
  // «⚡ هسه» لو «🌙 بالدفعة»: صاحب البوت يختار لكل ورقة تجربة
  const fast = who === "qusay" && form.get("now") !== "0";
  if (fast) await (await import("./qusayGrade.ts")).markNow([paperId]);
  const name = (await student(Number(form.get("sid"))))?.name ?? "";
  return { ...await pageData("", filtersOf({}), uid), notice: who === "qusay" ? `🧪 انرفعت ورقة ${name}. «🧠 تصحيح قصي» يصححها ${fast ? "خلال دقيقة أو دقيقتين" : "🌙 بالدفعة بنص الكلفة، خلال ساعة تقريباً (أكثر شي يوم)"}، ودرجتها توصلك بالبوت مثل ما توصل للطالب` : who === "ai" ? `🧪 انرفعت ورقة ${name}. نظام التصحيح AI ياخذها خلال دقيقة (إذا موضوعها مأشر وخطواته جاهزة وهو شغال)` : `🧪 انرفعت ورقة ${name}، وتنتظرك بـ ✍️ التصحيح` };
}

export async function studentAction(body: Row) {
  const uid = await authed(body?.initData, STUDENTS_PERM);
  const a = String(body.action ?? "");
  const id = Number(body.id);
  let notice = "";
  let tryCode: { k: number; img: string } | undefined;
  let gdev: { id: number; link: string; qr: string; pin?: string; wa?: string } | undefined;
  let gchg: { id: number; link: string; phone: string; qr: string; copy: string; wa?: string } | undefined;
  let tryCodes: { k: number; kind: string; img: string }[] | undefined;
  if (a === "save") {
    const old = await student(id);
    need(old, "الطالب غير موجود");
    const { errs, r } = await studentFromForm(body.form ?? {}, true);
    need(!errs.length, errs.join("، "));
    await saveStudent(id, old!.username, r, old);
    await logActivity(id, "✏️ الإدارة عدلت معلوماته");
    notice = "✅ انحفظت معلومات الطالب";
    if (r.center_id && r.center_id !== old!.center_id) {
      // الطالب يعرف بمركزه الجديد. إذا حاظر البوت، التعديل يبقى محفوظ
      try { await api("sendMessage", { chat_id: id, parse_mode: "HTML", text: `ℹ️ تم تغيير مركزك الامتحاني إلى: <b>${esc(await centerName(r.center_id))}</b>` }); } catch (e) { console.error(e); }
    }
  } else if (a === "del") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    await (await import("./studentWipe.ts")).wipeOurs(id);
    // ✈️ تليگرامه ينفك وياه، حتى التجربة من جديد ما تگول «مربوط بحساب طالب ثاني» (طلبه 2026-12-07)
    await (await import("./tgLink.ts")).unlinkTg(id);
    // 📱 ربطه بحساب التطبيق ينفك هم (طلبه 2026-12-04: «يحذف كامل حتى أسوي تسجيل من جديد»). حسابه بنظام التطبيق نفسه
    //    (الدخول والمعلومات) يتمسح من لوحة التطبيق ← الطالب ← «حذف الطالب»، لأن البوت ما عنده صلاحية عليه
    // 🗑 وحسابه بالتطبيق ينمسح هم بنفس الدوسة (طلبه ووافق صريح 2026-12-05: «من حذفته هنا غير ينحذف يم التطبيق همين»):
    //    صفه بقاعدة التطبيق وحساب دخوله وأوراقه، مثل «حذف الطالب» بلوحة التطبيق، فالتطبيق بتلفونه يطلعه وحده
    const links = await find("app_links", { uid: id });
    const { deleteAppAccount } = await import("./appDelete.ts");
    // 🔁 المنقول من لوحة 1 (لو اللي رجع لها): دخوله مشترك ويا التطبيق القديم، فحسابه بالتطبيق ما ينمسح أبداً من هنا،
    //    وإلا يروح حسابه الحقيقي يم صديقه. ينحذف من عدنا بس
    const { everMoved } = await import("./moveStudents.ts");
    let appGone = 0, kept = 0;
    for (const l of links) {
      if (await everMoved(String(l.fu))) kept++;
      else if (await deleteAppAccount(l)) appGone++;
      await remove("app_links", { fu: l.fu });
    }
    await logActivity(id, "🗑 انحذف تسجيله من الإدارة");
    const ours = "🗑 انحذف نهائياً من عدنا (معلوماته وجدوله وامتحاناته وولي أمره ومحادثته)";
    notice = !links.length ? `${ours}. ما عنده حساب بالتطبيق`
      : kept ? `${ours}. حسابه بالتطبيق القديم باقي مثل ما هو، لأنه طالب منقول من لوحة 1 ودخوله نفسه هناك`
      : appGone === links.length ? `${ours}، ومن التطبيق هم: حسابه ورقم دخوله انمسحن، والتطبيق بتلفونه يطلعه وحده (خلال ساعة بالأكثر). يگدر يسجل من جديد`
      : `${ours}. ⚠️ بس حسابه بالتطبيق ما انمسح (التطبيق ما رد). امسحه من لوحة التطبيق ← الطالب ← «حذف الطالب»، وإلا يرجع ينسجل كطالب جديد أول ما يفتح التطبيق`;
  } else if (a === "pass") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    need(await deliverPassword(id), "ما وصلت الرسالة، يمكن الطالب حاظر البوت. كلمته القديمة باقية");
    notice = "✅ وصلت الكلمة الجديدة للطالب بالبوت";
  } else if (a === "pdf") {
    // الملف ما يوصل إلا بطلب: الكل، أو نتيجة البحث والفلاتر، أو المحددين
    let rows: Row[];
    if (body.kind === "picked") {
      const ids = new Set(Array.isArray(body.ids) ? (body.ids as unknown[]).map(Number) : []);
      need(ids.size, "حدد طالب واحد على الأقل");
      rows = await find("students", {}, { where: (r) => ids.has(r.user_id), order: ["name"] });
    } else rows = body.kind === "found" ? await matching(String(body.q ?? ""), filtersOf(body.filters)) : await find("students", {}, { order: ["grade", "name"] });
    need(rows.length, "ماكو طلاب بهذا الاختيار");
    need(await sendPicked(uid, `قائمة الطلاب (${rows.length})`, rows), "ما گدرت أرسل الملف، حاول مرة ثانية");
    notice = "✅ الملف وصلك بمحادثة البوت";
  } else if (a === "log") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, log: { id, rows: await activityOf(id) } };
  } else if (a === "file") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, file: { id, fileToken: fileToken(uid), canEdit: await can(uid, "editgrade") && await can(uid, "grade"), ...await studentFile(id) }, appDev: await appDevOf(id), refunds: await isAdmin(uid) || await can(uid, "refund") ? await refundOut(id) : null };
  } else if (a === "papers") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, papers: { id, list: await studentPapers(id), fileToken: fileToken(uid) } };
  } else if (a === "sched") {
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "schedHol") {
    // الإدارة تغير عطلة طالب الجدول الخاص مباشرة، وجدوله ينعاد من باجر
    need(await isAdmin(uid) || await can(uid, SCHED_PERM), "ما عندك صلاحية الجدول", 403);
    const from = String(body.holFrom ?? ""), to = String(body.holTo ?? "");
    const t = await setStudentHoliday(id, { from, to });
    await (await import("./telegram.ts")).send(id, `🏖 <b>تغيرت عطلتك</b>: ${t}، وانعاد جدولك من باجر. افتح امتحاناتي وشوف المواعيد.`);
    notice = `🏖 تغيرت عطلته: ${t}`;
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "schedManage") {
    // 🗓 «أرتب جدوله أنا»: يفتح صفحة امتحانات الطالب حتى ترتب جدوله بداله. fresh: ترتيبه الحالي ينشال أول
    need(await isAdmin(uid) || await can(uid, SCHED_PERM), "ما عندك صلاحية الجدول", 403);
    need(await one("students", { user_id: id }), "الطالب غير موجود");
    if (body.fresh === true) await clearForManage(id, await staffName(uid));
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, go: `/store/myexams?t=${manageToken(id, uid)}&owner=1` };
  } else if (a === "examDrop" || a === "examUndrop") {
    need(await isAdmin(uid) || await can(uid, SCHED_PERM), "ما عندك صلاحية الجدول", 403);
    const { validAt } = await import("./examMoves.ts");
    notice = a === "examDrop" ? await dropExam(id, body.item, body.shift === true, await staffName(uid)) : await undropExam(id, body.item, body.at ? validAt(body.at) : null, await staffName(uid));
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "accelBack") {
    // ↩️ استثناء: يرجع للتسريع. لصاحب البوت بس
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    notice = await (await import("./accel.ts")).accelBack(id, uid);
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "examPlace") {
    need(await isAdmin(uid) || await can(uid, SCHED_PERM), "ما عندك صلاحية الجدول", 403);
    notice = await placeExam(id, body.item, body.online === true, await staffName(uid));
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "schedPick") {
    // الإدارة تغير وقت يوم من أيام طالب «ويا الطلاب» بأي وقت. إذا الوقت مكتمل، تنبيه وبعدها تگدر تثبته فوك العدد
    need(await isAdmin(uid) || await can(uid, SCHED_PERM), "ما عندك صلاحية الجدول", 403);
    const msg = await movePick(id, Number(body.d), String(body.time ?? ""), "owner", body.force === true);
    await (await import("./telegram.ts")).send(id, `🕐 <b>تغير وقت امتحاناتك</b>
${msg.replace("✅ ", "")}. افتح امتحاناتي وشوف المواعيد.`);
    notice = `${msg.replace("وقتك", "وقته").replace("امتحاناتك", "امتحاناته")}، ووصله خبر`;
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "examException") {
    await openException(uid, body.item);
    notice = "🔓 انفتح الامتحان للطالب، ووصله الخبر";
  } else if (a === "examRetake") {
    notice = `🔁 انحطت الإعادة ${prettyAt(await retakeExam(uid, body.item, body.at, body.where, { version: body.version, grader: body.grader, keep: body.keep }))}، ووصل الطالب خبر`;
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "examMove") {
    notice = `⏩ صار موعده ${prettyAt(await moveExam(uid, body.item, body.at))}، ووصل الطالب خبر`;
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "makeTests" || a === "deleteTests") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    if (a === "makeTests") { const n = await makeTests(); need(n, "ماكو نسخة إجبارية جاهزة بيها صور أسئلة"); notice = `🧪 انضافوا ${TEST_STUDENTS} طلاب تجربة، و${n} ورقة تنتظر التصحيح`; }
    else { await deleteTests(); notice = "🗑 انمسحوا طلاب التجربة وأوراقهم"; }
  } else if (a === "testGuardian") {
    // 👨‍👧 ولي أمر لطالب تجربة بدوسة (طلبه 2026-11-29): 3 درجات تجربة إذا ما عنده، رمز جديد، وأول درجة توصل،
    // ورابط ولي الأمر لتلفونه. حتى يشوف صفحة ولي الأمر وشكل الدرجات
    need(await isAdmin(uid), "لصاحب البوت بس", 403);
    const sid = Number(body.sid);
    need(sid < 0 && await student(sid), "اختار طالب تجربة");
    const { insert } = await import("./db.ts");
    let ids = (await find("sched_items", { user_id: sid })).filter((i) => i.graded_at && i.total !== null && i.total !== undefined).map((i) => Number(i.id));
    if (!ids.length) {
      const exams = (await find("bank_exams", {}, { order: ["pos", "ord"] })).filter((e) => e.chapter).slice(0, 3);
      const marks = [92, 78, 100];
      for (let i = 0; i < exams.length; i++) {
        const v = (await find("bank_versions", { exam_id: exams[i].id }))[0];
        const day = `2026-11-${String(20 + i * 3).padStart(2, "0")}`;
        ids.push(Number(await insert("sched_items", { user_id: sid, exam_id: exams[i].id, at: `${day} 16:00`, status: "done", version_id: v?.id ?? null, started_at: `${day} 16:02`, submitted_at: `${day} 17:10`, total: marks[i], graded_at: `${day} 20:00`, notified: "test" })));
      }
    }
    const { issuePin } = await import("./guardianPin.ts");
    const pin = await issuePin(sid);
    await kvSet(`guardian_watch_${sid}`, JSON.stringify({ unseen: [], held: ids, lastSeen: null, blockedAt: null, alerted: false }));
    await (await import("./gradeApi.ts")).releaseHeld(sid);
    const link = await (await import("./guardianPush.ts")).deviceLink(sid);
    gdev = { id: sid, link, qr: await QRCode.toDataURL(link, { margin: 2, width: 360 }), pin };
    notice = `👨‍👧 ولي أمر جاهز: رمزه ${pin}، و${ids.length} درجات تنتظره. صوّر الكيو آر بتلفونك`;
  } else if (a === "testGrade") {
    // 📝 درجة جديدة لولي أمر طالب التجربة (طلبه 2026-11-29: «شلون يجيني إشعار؟»): نفس طريق الدرجة الحقيقية،
    // فتوصل لصفحته مخفية ويوصله إشعار على تلفونه إذا مفعّل الإشعارات
    need(await isAdmin(uid), "لصاحب البوت بس", 403);
    const sid = Number(body.sid);
    need(sid < 0 && await student(sid), "اختار طالب تجربة");
    need(await guardianOf(sid), "هذا الطالب ما إله ولي أمر بعد. دوس «👨‍👧 ولي أمره ويا درجات» أول");
    const { insert } = await import("./db.ts");
    const used = new Set((await find("sched_items", { user_id: sid })).map((i) => Number(i.exam_id)));
    const exams = (await find("bank_exams", {}, { order: ["pos", "ord"] })).filter((e) => e.chapter);
    const e = exams.find((x) => !used.has(Number(x.id))) ?? exams[0];
    need(e, "ماكو امتحانات");
    const v = (await find("bank_versions", { exam_id: e!.id }))[0];
    const { stamp } = await import("./util.ts");
    const now = stamp(), total = 70 + Math.floor(Math.random() * 31);
    const id = Number(await insert("sched_items", { user_id: sid, exam_id: e!.id, at: now, status: "done", version_id: v?.id ?? null, started_at: now, submitted_at: now, total, graded_at: now, notified: "test" }));
    const wk = `guardian_watch_${sid}`;
    let w: Row = {};
    try { w = JSON.parse((await kvGet(wk)) ?? "{}"); } catch { w = {}; }
    await kvSet(wk, JSON.stringify({ unseen: [], held: [id, ...(Array.isArray(w.held) ? w.held : [])], lastSeen: w.lastSeen ?? null, blockedAt: null, alerted: false }));
    await (await import("./gradeApi.ts")).releaseHeld(sid);
    notice = `📝 وصلت درجة جديدة (${total}) لولي الأمر. إذا مفعّل الإشعارات بتلفونه، يوصله إشعار هسه`;
  } else if (a === "addTest") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const curr = body.curr === "إنجليزي" ? "إنجليزي" : "عربي";
    notice = `➕ انضاف طالب تجربة ${await addTestStudent(curr)} (منهج ${curr})`;
  } else if (a === "testCurr") {
    // يبدل منهج طالب التجربة: عربي ↔ إنجليزي
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const sid = Number(body.sid);
    need(sid < 0 && await one("students", { user_id: sid }), "اختار طالب تجربة");
    const curr = body.curr === "إنجليزي" ? "إنجليزي" : "عربي";
    await update("students", { user_id: sid }, { curr });
    notice = `✅ صار منهجه ${curr}`;
  } else if (a === "testChapter") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const sid = Number(body.sid), chapter = String(body.chapter ?? "");
    await giveTestChapter(sid, chapter);
    // جدوله ينفتح من جديد، حتى يختار الجدول الخاص ويرتبه ويا الفصل الجديد
    await resetSchedule(sid);
    notice = `📚 ${(await student(sid))?.name ?? "طالب التجربة"} صار مشتري ${chapter}، وجدوله مفتوح يرتبه. افتح امتحاناته كطالب (تنفتح صفحة «📝 امتحاناتي» مالته مباشرة)`;
  } else if (a === "tryInPerson") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const k = await startInPersonTest(Number(body.center), Number(body.vid), !!body.late);
    // كود حضوره مثل كود الطالب الحقيقي: يطلع على الشاشة، وكاميرا جهاز الحضور تقراه
    tryCode = { k, img: await QRCode.toDataURL(studentCode(-k), { margin: 2, width: 320 }) };
    notice = `🎫 طالب حضوري تجريبي ${k} جاهز${body.late ? "، وموعده بعد 3 ساعات" : ""}. اكتب الرقم ${k} بالمحطة أو بصفحة 🎫 الحضوري`;
  } else if (a === "tryInPersonClear") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const n = await clearInPersonTests(Number(body.center) || 0);
    tryCodes = [];
    notice = n ? `🗑 انمسحوا ${n} طلاب حضوري تجريبيين. سوي طلاب جدد وقت ما تريد` : "ماكو طلاب حضوري تجريبيين تنمسح";
  } else if (a === "tryInPersonKind" || a === "tryInPersonList" || a === "tryInPersonFresh") {
    // ✅ / ⏰ / 🚫: طالب جديد من النوع اللي يختاره، وبعدها كل طلاب التجربة بهذا المركز بأكوادهم
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    let made = 0, fresh = "";
    // 🔄 طلاب جدد (طلبه 2026-11-28: «من أمسحها يطلعولي طلاب جديدة وأتست عليهم»): يمسح كل طلاب التجربة الحضوريين،
    // ويسوي واحد من كل نوع بهذا المركز والامتحان. الآيباد بس إذا المركز ما مفتوحله التصوير بالتلفون
    if (a === "tryInPersonFresh") {
      await clearInPersonTests();
      const names: string[] = [];
      for (const [kind, label] of [["now", "✅ امتحانه هسه"], ["late", "⏰ جاي بغير وقته"], ["none", "🚫 غير مشترك"], ["ipad", "📱 بالآيباد"]] as const) {
        try { names.push(`${label}: ${await makeInPersonOne(Number(body.center), Number(body.vid), kind)}`); }
        catch (e) { if (kind !== "ipad") throw e; names.push("📱 بالآيباد: ما انسوى، هذا المركز مفتوحله التصوير بالتلفون"); }
      }
      fresh = `🔄 مسحت القدامى وسويت طلاب جدد: ${names.join(" · ")}. دوس على الطالب تحت حتى يطلع كوده كبير`;
    }
    if (a === "tryInPersonKind") made = await makeInPersonOne(Number(body.center), Number(body.vid), String(body.kind) as "now" | "late" | "none" | "ipad");
    const list = await inPersonTests(Number(body.center), Number(body.vid));
    const { siteBase } = await import("./keyboards.ts");
    // 📱 طالب الآيباد: رابط صفحة امتحاناته (كأنه الطالب نفسه) حتى يفتحها صاحب البوت بالآيباد ويشوف الأسئلة تنفتح
    tryCodes = await Promise.all(list.map(async (x) => {
      const open = x.kind === "ipad" ? `${siteBase()}/store/myexams?t=${encodeURIComponent(homeToken(-x.k))}&owner=1` : "";
      return { ...x, img: await QRCode.toDataURL(studentCode(-x.k), { margin: 2, width: 480 }), ...(open ? { open, openImg: await QRCode.toDataURL(open, { margin: 2, width: 480 }) } : {}) };
    }));
    if (made) notice = `🎫 طالب حضوري تجريبي ${made} جاهز. دوس على اسمه تحت حتى يطلع كوده كبير، ووجه عليه الكاميرا`;
    if (fresh) notice = fresh;
  } else if (a === "tryInPersonSet") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    const list = await makeInPersonSet(Number(body.center), Number(body.vid));
    tryCodes = await Promise.all(list.map(async (x) => ({ ...x, img: await QRCode.toDataURL(studentCode(-x.k), { margin: 2, width: 320 }) })));
    notice = `👥 جاهزين ${list.length} طلاب حضوريين. وجه كاميرا 🎫 الحضوري على كود كل واحد`;
  } else if (a === "tryExam") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    await startTestExam(Number(body.sid), Number(body.vid));
    notice = "📝 بدا الامتحان";
  } else if (a === "manualMark") {
    // ✍️ درجة بإيده لورقة صححها برّا السيستم (طلبه 2026-12-04): توصل للطالب وولي أمره مثل أي درجة
    notice = await (await import("./manualPaper.ts")).manualMark(uid, id, Number(body.item), body.total);
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, sched: await schedOut(id) };
  } else if (a === "examNow") {
    need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
    await startNowForTest(body.item);
    notice = "▶️ الامتحان بدا هسه للتجربة";
  } else if (a === "schedReset") {
    await resetSchedule(id);
    notice = "✅ انفتح جدوله، والطالب يرتبه من جديد";
  } else if (a === "perDay") {
    await setPerDay(id, intOf(body.value, 0, 10, "اكتب رقم من 0 إلى 10"));
    notice = "✅ انحفظ حد الامتحانات باليوم لهذا الطالب";
  } else if (a === "liftStop") {
    await liftStop(id, uid);
    notice = "✅ انفك الإيقاف، ووصل الطالب خبر";
  } else if (a === "appDevice" || a === "appDeviceReset" || a === "appDeviceSet") {
    // 📱 جهاز التطبيق من ملفه (طلبه 2026-12-02): إعادة التعيين، أكثر من جهاز، حماية الشاشة. نفس لوحة صديقه، من مكان واحد
    need(await student(id), "الطالب غير موجود");
    const d = await import("./appDevice.ts");
    if (a === "appDeviceReset") {
      await d.resetAppDevice(id);
      // كم مرة انعاد تعيين جهازه (من لوحتنا)
      await kvSet(`appdev_resets_${id}`, JSON.stringify([...resetsOf(await kvGet(`appdev_resets_${id}`)), stamp()].slice(-50)));
      await logActivity(id, "🔄 انعاد تعيين جهازه بالتطبيق: أول جهاز يدخل منه ينقفل عليه");
      notice = "🔄 انعاد تعيين جهازه: يگدر يدخل من جهازه الجديد";
    } else if (a === "appDeviceSet") {
      const multi = body.field === "multi";
      await d.setAppDeviceSetting(id, multi ? "allowMultipleDevices" : "disableScreenRecording", !!body.on);
      await logActivity(id, multi ? (body.on ? "📲 صار يگدر يدخل التطبيق من أكثر من جهاز" : "📲 رجع جهاز واحد بالتطبيق") : (body.on ? "🛡 حماية الشاشة رجعت شغالة" : "🛡 انطفت حماية الشاشة: يگدر يصوّر الشاشة"));
      notice = "✅ انحفظ";
    }
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, appDev: await appDevOf(id) };
  } else if (a === "appPw") {
    const { appLoginPassword } = await import("./appReg.ts");
    const r = await appLoginPassword(id);
    notice = `🔑 رمز دخول ${String((await student(id))?.name ?? "")} للتطبيق: ${r.password}  (رقمه ${r.phone}). يكتبه مرة وحدة إذا التطبيق طلب كلمة مرور، وبعدها يدخل برقمه بس`;
  } else if (a === "unlockDevice") {
    await unlockDevice(id);
    notice = "🔓 انفك قفل الجهاز. أول جهاز يفتح صفحاته ينقفل عليه";
  } else if (a === "pilot") {
    // يجرب التطبيق الجديد (البوت داخل التطبيق)، والباقين يبقى عدهم القديم
    const { setPilot } = await import("./appLink.ts");
    const n = await setPilot(id, !!body.on);
    await logActivity(id, body.on ? "🧪 صار يجرب التطبيق الجديد" : "🧪 رجع للتطبيق القديم");
    notice = body.on ? `🧪 صار يجرب التطبيق الجديد. يطلعله من يفتح التطبيق مرة ثانية. عدد اللي يجربون: ${n}` : `↩️ رجع للتطبيق القديم. عدد اللي يجربون: ${n}`;
  } else if (a === "sos") {
    // طوارئ لهذا الطالب بس: يشوف البوت كله
    const { setSos } = await import("./studentVis.ts");
    await setSos(id, !!body.on);
    await logActivity(id, body.on ? "🚨 انفتحله البوت كله (طوارئ)" : "🚨 انشالت الطوارئ عنه");
    notice = body.on ? "🚨 انفتحله البوت كله. بتليگرام إذا عنده، أو برابط المتصفح" : "✅ انشالت الطوارئ عنه";
  } else if (a === "doorMake") {
    // رابط بالمتصفح للطالب (بدل التطبيق إذا خربان عنده): يبطل القديم، ويفتحله البوت (طوارئ)
    const { makeDoor } = await import("./doorLink.ts");
    const { setSos } = await import("./studentVis.ts");
    const st = await student(id);
    need(st, "الطالب غير موجود", 404);
    const link = await makeDoor(id, String(st!.name ?? ""), body.fresh === true);
    await setSos(id, true);
    await logActivity(id, "🔗 انعمله رابط بالمتصفح");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice: "🔗 انعمل الرابط. انسخه ودزه للطالب (واتساب أو أي طريقة). أول مرة يفتحه يحط رمز سري من 4 أرقام.", doorLink: link, doorFor: id };
  } else if (a === "doorRevoke") {
    const { revokeDoor } = await import("./doorLink.ts");
    await revokeDoor(id);
    await logActivity(id, "🔗 انبطل رابطه بالمتصفح");
    notice = "⛔ انبطل الرابط، وما يشتغل بعد. الطوارئ تبقى مثل ما هي، شيلها إذا تريد";
  } else if (a === "signPhotos") {
    // صور توقيع ولي الأمر بوجهه (مشفرة)، لصاحب البوت يراجعها
    const { signPhotos } = await import("./guardianPin.ts");
    return { photos: await signPhotos(id) };
  } else if (a === "issuePin") {
    // رمز ولي الأمر: صاحب البوت بس يصنعه ويشوفه، وينطيه لولي الأمر
    need(await isAdmin(uid), "رمز ولي الأمر لصاحب البوت بس", 403);
    need(await student(id), "الطالب غير موجود");
    const { issuePin } = await import("./guardianPin.ts");
    const code = await issuePin(id);
    notice = `🔑 رمز ولي الأمر: ${code}. انطيه لولي الأمر بس. يفتح بيه «👨‍👧 ولي الأمر» بتطبيق ابنه. الرمز القديم بطل`;
  } else if (a === "guardianDevice") {
    // 📲 رابط ولي الأمر لتلفونه هو (طلبه 2026-11-29: «منين أطلع الرابط؟»): صاحب البوت ياخذه من ملف الطالب ويدزه.
    // ولي الأمر يفتحه بتلفونه ويكتب الرمز: يشوف الدرجات بس، ويضيفه للشاشة الرئيسية مثل تطبيق
    need(await isAdmin(uid), "لصاحب البوت بس", 403);
    need((await import("./guardLinkFlag.ts")).GUARD_LINK_ON, "رابط ولي الأمر مخفي هسه");
    const st = await student(id);
    need(st, "الطالب غير موجود");
    // ما عنده رمز بعد: ينصنع وحده (الرمز بس للفتح من تلفون ابنه؛ تلفون ولي الأمر ينفتح بالرابط بلا رمز)
    const P = await import("./guardianPin.ts");
    const code = await P.ensurePin(id);
    const link = await (await import("./guardianPush.ts")).deviceLink(id);
    // 💬 الواتساب (طلبه 2026-12-04): يفتح واتساب الإدارة على رقم ولي الأمر والرسالة جاهزة، ببلاش. وبعدها خابره
    const wa = (await import("./guardianWatch.ts")).whatsappOf(st!.phone2);
    const GC = await import("./guardianContact.ts"), k = GC.kid(st!.gender);
    const text = `السلام عليكم، ولي أمر ${k.who} ${st!.name} المحترم.
هذا رابط صفحتك، تستلم بيها درجات ${k.your} على تلفونك ببلاش، ويوصلك إشعار بكل درجة:
${link}

${GC.installSteps(k.title)}

إذا تريد تشوف الدرجات من تلفون ${k.your}: صفحة «ولي الأمر» ${k.girl ? "بتطبيقها" : "بتطبيقه"}، ورمزك ${code}.
لا تنطي الرابط ولا الرمز ${k.girl ? "لبنتك" : "لابنك"}.
قصي العميري`;
    gdev = { id, link, qr: await QRCode.toDataURL(link, { margin: 2, width: 360 }), pin: code, ...(wa ? { wa: `${wa}?text=${encodeURIComponent(text)}` } : {}) };
    notice = wa ? "📲 رابط ولي الأمر جاهز. دوس «💬 دزه بالواتساب»، وبعدها خابره" : "📲 رابط ولي الأمر جاهز. رقم ولي الأمر مو مسجل صح، فانسخ الرابط ودزه بيدك";
  } else if (a === "tonePick") {
    // 🎵 النغمات الخاصة (طلبه 2026-12-01): يشوف النغمات اللي حطيتها على «👤 طلاب معينين»
    need(await isAdmin(uid), "بس صاحب البوت", 403);
    const k = (await import("./examAlarm.ts")).tonePickKey(id);
    const on = (await kvGet(k)) !== "1";
    await kvSet(k, on ? "1" : "");
    notice = on ? "🎵 صار يشوف نغماتك الخاصة (اللي على «طلاب معينين»)" : "🔇 انسدت عنه النغمات الخاصة، ويرجع للنغمات العامة";
  } else if (a === "travelAllow") {
    need(await isAdmin(uid), "لصاحب البوت بس", 403);
    const g = await import("./guardianLock.ts");
    const on = !await g.travelAllowed(id);
    await kvSet(g.travelAllowedKey(id), on ? "1" : "");
    await logActivity(id, on ? "✈️ الإدارة فتحتله «ولي أمري مسافر»" : "✈️ الإدارة سدّت عنه «ولي أمري مسافر»");
    notice = on ? "✈️ انفتحله زر «ولي أمري مسافر» بامتحاناتي" : "✈️ انسد عنه زر «ولي أمري مسافر»";
  } else if (a === "resetPin") {
    const { resetPin } = await import("./guardianPin.ts");
    await resetPin(id);
    await logActivity(id, "🔐 الإدارة صفّرت رمز ولي الأمر");
    notice = "✅ انشال رمز ولي الأمر. حتى يرجع يفتح، اصنعله رمز جديد من «🔑 رمز ولي الأمر»";
  } else if (a === "guardChange" || a === "guardChangeShow") {
    // 🔁 تغيير ولي الأمر (طلبه 2026-12-05): رابط جديد مربوط برقم تلفون ولي الأمر الجديد
    const G = await import("./guardianChange.ts");
    need(await can(uid, G.CHANGE_PERM), "هذا يحتاج صلاحية «🔁 تغيير ولي الأمر»", 403);
    const st = await student(id);
    need(st, "الطالب غير موجود");
    const link = a === "guardChange" ? await G.startChange(uid, id, body.phone) : await G.changeLink(id);
    need(link, "ماكو تغيير ينتظر");
    const phone = G.showPhone((await G.pendingChange(id))!.phone);
    const k = (await import("./guardianContact.ts")).kid(st!.gender);
    const text = `السلام عليكم. هذا رابط ربط درجات ${k.who} ${st!.name} بالتليگرام:
${link}
افتحه من تليگرام رقمك هذا (${phone})، دوس «START»، وبعدها دوس «📱 شارك رقمي». بعدها توصلك ${k.his} أول بأول.
قصي العميري`;
    const wa = (await import("./guardianWatch.ts")).whatsappOf(phone);
    gchg = { id, link, phone, qr: await QRCode.toDataURL(link, { margin: 2, width: 360 }), copy: text, ...(wa ? { wa: `${wa}?text=${encodeURIComponent(text)}` } : {}) };
    notice = `🔗 رابط ولي الأمر الجديد جاهز. ${wa ? "دوس «💬 دزه بالواتساب»" : "انسخه ودزه"}، وما ينربط إلا إذا فتحه من تليگرام رقم ${phone}`;
  } else if (a === "guardChangeCancel") {
    const G = await import("./guardianChange.ts");
    need(await can(uid, G.CHANGE_PERM), "هذا يحتاج صلاحية «🔁 تغيير ولي الأمر»", 403);
    await G.cancelChange(uid, id);
    notice = "↩️ انلغى التغيير. ولي الأمر الحالي يبقى مثل ما هو";
  } else if (a === "unlink") {
    await remove("guardians", { student_id: id });
    await remove("guardian_pins", { user_id: id });
    await logActivity(id, "👨‍👧 الإدارة فكت ربط ولي الأمر");
    notice = "✅ انفك الربط. الطالب يگدر يدز الرابط لولي أمر ثاني";
  } else if (a === "testAcct") {
    // 🧪 «حساب تجربة»: يختفي من القائمة الحقيقية ويطلع جوه «🧪 التجريب»
    need(await isAdmin(uid), "بس صاحب البوت", 403);
    need(await student(id), "الطالب غير موجود");
    const list = (await testAccountIds()).filter((x) => x !== id);
    await kvSet(TEST_ACCTS, JSON.stringify(body.on ? [...list, id] : list));
    notice = body.on ? "🧪 صار حساب تجربة: ما يطلع بالقائمة، تلگاه جوه «🧪 التجريب» آخر الصفحة" : "✅ رجع حساب حقيقي";
  } else if (a === "viewLink") {
    // 🔗 «افتح حسابه بتلفوني»: صاحب البوت بس، رابط يوم واحد يفتح صفحات الطالب كأنه هو، وحساب الطالب ما يتقفل على تلفونه
    need(await isAdmin(uid), "بس صاحب البوت", 403);
    need(await student(id), "الطالب غير موجود");
    const { homeToken, ownerViewKey } = await import("./webAuth.ts");
    const { siteBase } = await import("./keyboards.ts");
    const link = `${siteBase()}/store/home?t=${encodeURIComponent(homeToken(id))}&ov=${ownerViewKey(id)}`;
    const qr = await (await import("qrcode")).default.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
    await logActivity(id, "👁 صاحب البوت فتح حسابه بتلفونه (رابط يوم واحد)");
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice: "🔗 الرابط جاهز: صوّره بتلفونك لو انسخه. يشتغل يوم واحد", viewLink: { id, link, qr } };
  } else if (a === "refund" || a === "refundUndo") {
    // ↩️ استرجاع فصل (طلبه 2026-12-03): يسد الفصل بكل مكان، والمبلغ ينحسب للمساعد اللي رجّعه للطالب
    need(await isAdmin(uid) || await can(uid, "refund"), "ما عندك صلاحية الاسترجاع", 403);
    const R = await import("./refunds.ts");
    const { chapterOf } = await import("./appLink.ts");
    if (a === "refund") {
      const r = await R.refundChapter(uid, id, body);
      const who = r.staff ? String((await one("staff", { user_id: r.staff }))?.name ?? "") : "قصي العميري";
      await logActivity(id, `↩️ انسترجع ${chapterOf(r.ch)} (${R.KIND_WORD[r.kind]})${r.amount ? `، ورجعتله ${r.amount.toLocaleString("en")} د.ع عن طريق ${who}` : ""}`);
      notice = `↩️ انسترجع ${chapterOf(r.ch)} (${R.KIND_WORD[r.kind]})${r.amount && r.staff ? `، و${r.amount.toLocaleString("en")} د.ع انحسبت لـ${who}` : ""}${r.appError ? `. ⚠️ التطبيق ما رد (${r.appError})، بس الفصل مسدود عدنا` : ""}`;
    } else {
      const r = await R.undoRefund(id, body.refundId);
      await logActivity(id, `↩️ رجعله ${chapterOf(r.ch)} (${R.KIND_WORD[r.kind]}) بعد الاسترجاع`);
      notice = `✅ رجعله ${chapterOf(r.ch)} (${R.KIND_WORD[r.kind]})${r.payId ? "، والمبلغ انشال من حساب المساعد" : ""}`;
    }
    return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, refunds: await refundOut(id) };
  } else if (a === "withdrawn") {
    // 🚪 مستقيل: كوده وأشياءه تبقى مفتوحة، بس ما ينحسب عليه غياب ولا سيطرة ولا ينجبر يسوي جدول
    need(await student(id), "الطالب غير موجود");
    await (await import("./withdrawn.ts")).setWithdrawn(id, !!body.on);
    await logActivity(id, body.on ? "🚪 صار مستقيل: كوده يبقى، وما ينحسب عليه غياب ولا امتحانات" : "↩️ رجع طالب عادي (مو مستقيل)");
    notice = body.on ? "🚪 صار مستقيل: أشياءه تبقى مفتوحة، وما ينحسب عليه غياب ولا سيطرة" : "✅ رجع طالب عادي، وينحسب عليه الغياب من هسه";
  } else if (a === "testCh") {
    // 🎁 فصل تجربة ببلاش: بس لحساب تجربة، حتى يجرب السؤال العلمي والملازم بالتطبيق كطالب
    need(await isAdmin(uid), "بس صاحب البوت", 403);
    need(await isTestAccount(id), "أشّره «🧪 حساب تجربة» أول");
    const ch = Number(body.ch);
    const { toggleTestChapter, CH_LABELS } = await import("./testChapters.ts");
    need(ch >= 1 && ch <= CH_LABELS.length, "الفصل غلط");
    await toggleTestChapter(id, ch, !!body.on);
    await logActivity(id, body.on ? `🎁 انفتحله ${CH_LABELS[ch - 1]} ببلاش (حساب تجربة)` : `🎁 انسدّ ${CH_LABELS[ch - 1]} التجريبي`);
    notice = body.on ? `🎁 انفتح ${CH_LABELS[ch - 1]} ببلاش لحساب التجربة: يگدر يسأل سؤال علمي بيه من التطبيق` : `✅ انسدّ ${CH_LABELS[ch - 1]} التجريبي`;
  } else need(a === "list", "أمر غير معروف");
  return { ...await pageData(String(body.q ?? ""), filtersOf(body.filters), uid), notice, tryCode, tryCodes, gdev, gchg };
}
