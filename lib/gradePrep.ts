// 📖 نسخ الامتحانات الجاية وأجوبتها النموذجية للمصحح (طلبه 2026-12-01): المصحح يشوف لكل مركز ووقت شنو النسخة اللي راح يمتحنون بيها،
// ويفتح أسئلتها وجوابها النموذجي حتى يتحضر. بس للي عنده صلاحية «📖 النسخ قبل الامتحان»، لأن «اكو مصححين ما اقدر اعطيهم اياه
// قبل الامتحان خاف يعطوها للطلاب». والمصحح بدونها ما يگدر يفتح أسئلة نسخة أو جوابها قبل ما يبدي امتحانها، حتى لو عنده الرابط
import { find, one } from "./db.ts";
import { can, centerName, isAdmin } from "./data.ts";
import { files } from "./files.ts";
import { addMinutes } from "./scheduleRules.ts";
import { stamp } from "./util.ts";
import { authed, need } from "./webApi.ts";
import type { Row } from "./db.ts";

export const PREP_PERM = "gprep";
const DAYS = 14;
export const canPrep = async (uid: number) => (await isAdmin(uid)) || (await can(uid, PREP_PERM));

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

/** الجروبات اللي راح تمتحن بالأيام الجاية: اليوم، الامتحان، المركز، وكل وقت ونسخته */
export async function prepAction(body: Row) {
  const uid = await authed(body?.initData, "grade");
  need(await canPrep(uid), "ما عندك صلاحية «📖 نسخ الامتحانات الجاية»", 403);
  const today = stamp().slice(0, 10);
  const until = addMinutes(`${today} 00:00`, DAYS * 24 * 60).slice(0, 10);
  const exams = new Map((await find("bank_exams")).map((e) => [Number(e.id), e]));
  const versions = new Map((await find("bank_versions")).map((v) => [Number(v.id), v]));
  const groups: { day: string; exam: number; title: string; chapter: string; center: string; slots: { time: string; version: number; model: string }[] }[] = [];
  const used = new Set<number>();
  for (const d of await find("place_dates")) {
    const day = String(d.day ?? "");
    if (day < today || day > until) continue;
    const e = exams.get(Number(d.exam_id));
    if (!e) continue;
    let map: Record<string, number> = {};
    try { map = JSON.parse(String(d.versions || "{}")); } catch { map = {}; }
    const slots = Object.entries(map).map(([time, vid]) => ({ time, version: Number(vid), model: String(versions.get(Number(vid))?.model ?? "") }))
      .filter((s) => versions.has(s.version)).sort((a, b) => a.time.localeCompare(b.time));
    if (!slots.length) continue;
    slots.forEach((s) => used.add(s.version));
    groups.push({ day, exam: Number(e.id), title: String(e.title ?? ""), chapter: String(e.chapter ?? ""), center: Number(d.center_id) ? (await centerName(Number(d.center_id))) || String((await one("centers", { id: Number(d.center_id) }))?.name ?? "مركز") : "💻 الإلكتروني", slots });
  }
  groups.sort((a, b) => a.day.localeCompare(b.day) || a.chapter.localeCompare(b.chapter, "ar") || a.center.localeCompare(b.center, "ar"));
  const vers = [];
  for (const id of used) {
    const v = versions.get(id)!, e = exams.get(Number(v.exam_id));
    vers.push({ id, model: String(v.model ?? ""), title: String(e?.title ?? ""), pages: e ? await pagesOf(e, v) : [], answer: v.answer_pdf ? String(v.answer_pdf) : null });
  }
  const { fileToken } = await import("./webAuth.ts");
  return { groups, versions: vers, fileToken: fileToken(uid), notice: "" };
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
  const c = await versionRefs();
  if (c.exact.has(ref)) return c.exact.get(ref)!;
  if (!/(^|\/)(student|answer|answers?)_[a-z]*_?\d*\.(png|jpe?g|pdf)$|\.pdf$/i.test(ref)) return null;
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
  if (await canPrep(uid)) return true;
  return await examBegan(vid);
}
