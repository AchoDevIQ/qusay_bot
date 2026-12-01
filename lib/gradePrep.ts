// 🗺 خريطة الامتحان للمصحح (طلبه 2026-12-01): لكل مركز وفترة شنو النسخة، ويفتح أسئلتها وجوابها النموذجي حتى يعرف «من برا»
// شنو يمتحنون وما يظل يدور. بس للي عنده الصلاحية، لأن «اكو مصححين ما اقدر اعطيهم اياه قبل الامتحان خاف يعطوها للطلاب».
// والمصحح بدونها ما يگدر يفتح أسئلة نسخة أو جوابها قبل ما يبدي امتحانها، حتى لو عنده الرابط
import { find, one } from "./db.ts";
import { can, centerName, isAdmin } from "./data.ts";
import { files } from "./files.ts";
import { addMinutes } from "./scheduleRules.ts";
import { stamp } from "./util.ts";
import { authed, need } from "./webApi.ts";
import type { Row } from "./db.ts";

// ثلث فئات مصححين (طلبه 2026-12-01): بلا صلاحية ما يشوف شي، «🗺 الامتحان الحالي» يشوف خريطة الامتحان اللي بدا،
// و«🗺 الحالي والجاي» يشوف خريطته وخريطة الامتحان الجاي بعده. الخريطة: المركز، الفترة، النسخة، وجوابها النموذجي. بدون أعداد
export const PREP_PERM = "gprep", NOW_PERM = "gnow";
const NEXT_DAYS = 7;
/** 0 ما يشوف، 1 الحالي بس، 2 الحالي والجاي */
export async function prepLevel(uid: number): Promise<0 | 1 | 2> {
  if (await isAdmin(uid) || await can(uid, PREP_PERM)) return 2;
  return (await can(uid, NOW_PERM)) ? 1 : 0;
}
export const canPrep = async (uid: number) => (await prepLevel(uid)) > 0;

/** صفحات أسئلة النسخة: الصور اللي رفعها بإيده، وإلا صفحات الطالب المحفوظة بمجلد النموذج */
async function pagesOf(e: Row, v: Row): Promise<string[]> {
  for (const lang of ["ar", "en"]) {
    let custom: string[] = [];
    try { custom = JSON.parse(String(v["pages_" + lang] || "[]")); } catch { custom = []; }
    if (custom.length) return custom;
  }
  const dir = `${e.slug}/e${e.ord}/${v.model}/`;
  const re = /student_ar_(\d+)\.png$/;
  return (await files().list(dir)).filter((f) => re.test(f)).sort((a, b) => Number(re.exec(a)![1]) - Number(re.exec(b)![1]));
}
const versionsIn = (d: Row): Record<string, number> => { try { return JSON.parse(String(d.versions || "{}")); } catch { return {}; } };
type MapExam = { exam: number; which: "now" | "next"; rows: Row[] };

/** الامتحانات اللي بالخريطة: الحالي (بدا بأول مركز وما خلص بآخر مركز)، وللفئة الثانية الجاي بعده بكل فصل (يبدي خلال أسبوع) */
export async function mapExams(level: 0 | 1 | 2, today = stamp().slice(0, 10)): Promise<MapExam[]> {
  if (!level) return [];
  const by = new Map<number, Row[]>();
  for (const d of await find("place_dates")) if (Object.keys(versionsIn(d)).length) by.set(Number(d.exam_id), [...(by.get(Number(d.exam_id)) ?? []), d]);
  const span = (rows: Row[]) => { const days = rows.map((d) => String(d.day)).sort(); return { first: days[0], last: days[days.length - 1] }; };
  const out: MapExam[] = [];
  for (const [exam, rows] of by) { const s = span(rows); if (s.first <= today && today <= s.last) out.push({ exam, which: "now", rows }); }
  if (level >= 2) {
    const until = addMinutes(`${today} 00:00`, NEXT_DAYS * 24 * 60).slice(0, 10);
    const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), e]));
    const best = new Map<string, { exam: number; first: string; rows: Row[] }>();
    for (const [exam, rows] of by) {
      const s = span(rows);
      if (s.first <= today || s.first > until) continue;
      const ch = String(exams.get(exam)?.chapter ?? exams.get(exam)?.slug ?? "");
      const b = best.get(ch);
      if (!b || s.first < b.first) best.set(ch, { exam, first: s.first, rows });
    }
    for (const b of best.values()) out.push({ exam: b.exam, which: "next", rows: b.rows });
  }
  return out;
}
/** النسخ المكشوفة لكل فئة (للحماية) */
const openCache = new Map<number, { at: number; ids: Set<number> }>();
async function openVersions(level: 0 | 1 | 2, fresh = false): Promise<Set<number>> {
  const hit = openCache.get(level);
  if (!fresh && hit && Date.now() - hit.at < 60_000) return hit.ids;
  const ids = new Set<number>();
  for (const m of await mapExams(level)) for (const d of m.rows) for (const v of Object.values(versionsIn(d))) ids.add(Number(v));
  openCache.set(level, { at: Date.now(), ids });
  return ids;
}

const DAY_NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const dayName = (d: string) => { const t = new Date(`${d}T12:00:00Z`); return isNaN(t.getTime()) ? d : DAY_NAMES[t.getUTCDay()]; };
/** 🗺 الخريطة: لكل امتحان، كل مركز وفترة ونسختها (مثل جدول «ملخص الفترات والنسخ»، بدون أعداد) */
export async function prepAction(body: Row) {
  const uid = await authed(body?.initData, "grade");
  const level = await prepLevel(uid);
  need(level > 0, "ما عندك صلاحية «🗺 خريطة الامتحان»", 403);
  const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), e]));
  const versions = new Map((await find("bank_versions")).map((v) => [Number(v.id), v]));
  const names = new Map<number, string>();
  const nameOf = async (cid: number) => {
    if (!cid) return "💻 الإلكتروني";
    if (!names.has(cid)) names.set(cid, (await centerName(cid)) || String((await one("centers", { id: cid }))?.name ?? "مركز"));
    return names.get(cid)!;
  };
  const used = new Set<number>();
  const maps = [];
  for (const m of await mapExams(level)) {
    const e = exams.get(m.exam);
    if (!e) continue;
    const mins = Number(e.minutes) || 90;
    const rows = [];
    for (const d of m.rows) for (const [time, vid] of Object.entries(versionsIn(d))) {
      if (!versions.has(Number(vid))) continue;
      used.add(Number(vid));
      const day = String(d.day);
      rows.push({ center: await nameOf(Number(d.center_id)), day, dayName: dayName(day), from: time, to: addMinutes(`${day} ${time}`, mins).slice(11, 16), version: Number(vid), model: String(versions.get(Number(vid))!.model ?? "") });
    }
    rows.sort((a, b) => a.day.localeCompare(b.day) || a.from.localeCompare(b.from) || a.center.localeCompare(b.center, "ar"));
    maps.push({ exam: m.exam, which: m.which, title: String(e.title ?? ""), chapter: String(e.chapter ?? ""), rows });
  }
  maps.sort((a, b) => (a.which === b.which ? a.chapter.localeCompare(b.chapter, "ar") : a.which === "now" ? -1 : 1));
  const vers = [];
  for (const id of used) {
    const v = versions.get(id)!, e = exams.get(Number(v.exam_id));
    vers.push({ id, model: String(v.model ?? ""), title: String(e?.title ?? ""), pages: e ? await pagesOf(e, v) : [], answer: v.answer_pdf ? String(v.answer_pdf) : null });
  }
  const { fileToken } = await import("./webAuth.ts");
  return { level, maps, versions: vers, fileToken: fileToken(uid), notice: "" };
}

// ---------- 🔒 الحماية: ملف أسئلة نسخة أو جوابها النموذجي ما ينفتح للمصحح قبل ما يبدي امتحانها، إلا إذا عنده الصلاحية
let refCache: { at: number; exact: Map<string, number>; prefix: { p: string; v: number }[] } | null = null;
const startedCache = new Map<number, { at: number; ok: boolean }>();
const TTL = 60_000;
async function versionRefs() {
  if (refCache && Date.now() - refCache.at < TTL) return refCache;
  const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), e]));
  const exact = new Map<string, number>(), prefix: { p: string; v: number }[] = [];
  for (const v of await find("bank_versions")) {
    const id = Number(v.id);
    if (v.answer_pdf) exact.set(String(v.answer_pdf), id);
    for (const lang of ["ar", "en"]) { try { for (const r of JSON.parse(String(v["pages_" + lang] || "[]")) as string[]) exact.set(r, id); } catch { /* */ } }
    const e = exams.get(Number(v.exam_id));
    if (e) prefix.push({ p: `${e.slug}/e${e.ord}/${v.model}/`, v: id });
  }
  refCache = { at: Date.now(), exact, prefix };
  return refCache;
}
/** النسخة اللي هذا الملف أسئلتها أو جوابها النموذجي، أو null إذا مو ملف نسخة */
export async function versionOfRef(ref: string): Promise<number | null> {
  let c = await versionRefs();
  if (c.exact.has(ref)) return c.exact.get(ref)!;
  if (!/(^|\/)(student|answer|answers?)_[a-z]*_?\d*\.(png|jpe?g|pdf)$|\.pdf$/i.test(ref)) return null;
  // ملف يشبه ملف نسخة وما لگيناه: يمكن نسخة جديدة انرفعت هسه، فنقرا من جديد (حتى ما يعبر بلا حماية)
  refCache = null;
  c = await versionRefs();
  if (c.exact.has(ref)) return c.exact.get(ref)!;
  return c.prefix.find((x) => ref.startsWith(x.p))?.v ?? null;
}
async function examBegan(vid: number) {
  const hit = startedCache.get(vid);
  if (hit && Date.now() - hit.at < TTL) return hit.ok;
  const ok = (await find("sched_items", { version_id: vid })).some((x) => x.status === "started" || x.status === "done" || x.status === "uploading");
  startedCache.set(vid, { at: Date.now(), ok });
  return ok;
}
/** المصحح (صلاحية التصحيح بس) يفتح ملف نسخة؟ */
export async function graderMayOpen(uid: number, ref: string) {
  const vid = await versionOfRef(ref);
  if (vid === null) return true;
  if (await examBegan(vid)) return true;
  // بالصلاحية: صاحب البوت كلشي، والمصحح بس نسخ خريطته (الحالي، أو الحالي والجاي)
  if (await isAdmin(uid)) return true;
  const level = await prepLevel(uid);
  if (!level) return false;
  if ((await openVersions(level)).has(vid)) return true;
  return (await openVersions(level, true)).has(vid); // يمكن الجدول تغير هسه: نقرا من جديد مرة
}
