// 📝 ملاحظات التصحيح لكل امتحان (طلبه 2026-12-01): «بعد ما أرجع من كل امتحان أنطي ملاحظات: دير بالكم الطالب راح يغلط
// بفلان شي». كل ملاحظة: كتابة، لو فويس (صوته يسمعه المصحح، وكلامه المكتوب يقراه الذكاء)، لو صورة بخطه (المصحح يشوفها،
// والذكاء يقرا كتابتها). وهو يختار منو توصله: ✍️ المصححين، 🧠 تصحيح قصي، 🤖 مؤمل.
// الذكاء ما يسمع الصوت: يقرا الكلام المكتوب بس، فالفويس ينكتب وهو يحچي (ببلاش، من المتصفح) أو يكتب خلاصته
import { randomUUID } from "node:crypto";
import { find, kvGet, kvSet, one, type Row } from "./db.ts";
import { files } from "./files.ts";
import { authed, need } from "./webApi.ts";
import { EXAM_PERM } from "./examBank.ts";
import { stamp } from "./util.ts";

export type NoteTo = { graders: boolean; qusay: boolean; muammal: boolean };
export type GNote = { id: string; at: string; text: string; audio?: string; secs?: number; images?: string[]; to: NoteTo };
const key = (exam: number) => `gnotes_${exam}`;
const TEXT_MAX = 6000, MAX_NOTES = 40, IMG_MAX = 8 * 1024 * 1024, AUDIO_MAX = 25 * 1024 * 1024;

export async function notesOf(exam: number): Promise<GNote[]> {
  try { const l = JSON.parse((await kvGet(key(exam))) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
}
const save = (exam: number, l: GNote[]) => kvSet(key(exam), JSON.stringify(l));
const toOf = (raw: unknown): NoteTo => {
  const r = (typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : raw ?? {}) as Partial<NoteTo>;
  return { graders: r.graders !== false, qusay: r.qusay !== false, muammal: r.muammal !== false };
};

/** للمصحح: الملاحظات اللي توصله، بالصوت والصور */
export const graderNotes = async (exam: number) => (await notesOf(exam)).filter((n) => n.to.graders);
/** لتصحيح قصي: كلام الملاحظات، يروح ويا قواعد الموضوع */
export async function qusayNotesText(exam: number): Promise<string> {
  const l = (await notesOf(exam)).filter((n) => n.to.qusay && n.text.trim());
  if (!l.length) return "";
  return `\n\nQUSAY'S NOTES FOR THIS EXAM (written after the exam, about what students will get wrong and how to grade it; they have the same force as his rules above):\n${l.map((n) => `- ${n.text.trim().replace(/\s*\n\s*/g, " / ")}`).join("\n")}`;
}
/** لمؤمل: ما عنده مكان لملاحظات الأستاذ، فتروح كملاحظته على مثال (أكثر شي 480 حرف) */
export async function muammalNote(exam: number): Promise<string> {
  const t = (await notesOf(exam)).filter((n) => n.to.muammal && n.text.trim()).map((n) => n.text.trim().replace(/\s+/g, " ")).join(" | ");
  return t.length > 480 ? `${t.slice(0, 477)}...` : t;
}

/** الامتحانات للاختيار: كل فصل وامتحاناته بالترتيب، وكم ملاحظة بكل واحد */
async function examsList() {
  const exams = (await find("bank_exams", {})).sort((a, b) => String(a.slug).localeCompare(String(b.slug)) || Number(a.ord) - Number(b.ord));
  const out: { id: number; slug: string; chapter: string; title: string; n: number }[] = [];
  for (const e of exams) out.push({ id: Number(e.id), slug: String(e.slug ?? ""), chapter: String(e.chapter ?? ""), title: String(e.title ?? ""), n: (await notesOf(Number(e.id))).length });
  return out;
}
async function data(exam: number, notice = "") {
  return { exams: await examsList(), exam, notes: exam ? await notesOf(exam) : [], fileToken: "", notice };
}

export async function gnotesAction(body: Row): Promise<Row> {
  const uid = await authed(body?.initData, EXAM_PERM);
  const a = String(body.action ?? "list");
  const exam = Number(body.exam) || 0;
  const tok = (await import("./webAuth.ts")).fileToken(uid);
  if (a === "list") return { ...await data(exam), fileToken: tok };
  need(await one("bank_exams", { id: exam }), "اختار الامتحان");
  const l = await notesOf(exam);
  const i = l.findIndex((n) => n.id === String(body.id));
  if (a === "del") {
    need(i >= 0, "الملاحظة غير موجودة");
    l.splice(i, 1); await save(exam, l);
    return { ...await data(exam, "🗑 انحذفت الملاحظة"), fileToken: tok };
  }
  if (a === "edit") {
    need(i >= 0, "الملاحظة غير موجودة");
    l[i] = { ...l[i], text: String(body.text ?? "").slice(0, TEXT_MAX), to: toOf(body.to) };
    await save(exam, l);
    return { ...await data(exam, "💾 انحفظ التعديل"), fileToken: tok };
  }
  need(false, "أمر غير معروف");
  return {};
}

/** ملاحظة جديدة: كتابة + فويس (اختياري) + صور (اختياري). الصورة بخط اليد: الذكاء يقرا كتابتها حتى تروح لقصي ومؤمل */
export async function gnotesUpload(form: FormData) {
  const uid = await authed(form.get("initData"), EXAM_PERM);
  need(form.get("action") === "add", "أمر غير معروف");
  const exam = Number(form.get("exam"));
  need(await one("bank_exams", { id: exam }), "اختار الامتحان");
  const l = await notesOf(exam);
  need(l.length < MAX_NOTES, "وصلت 40 ملاحظة لهذا الامتحان، احذف القديمة");
  let text = String(form.get("text") ?? "").trim().slice(0, TEXT_MAX);
  const note: GNote = { id: randomUUID().slice(0, 8), at: stamp(), text, to: toOf(form.get("to")) };
  const voice = form.get("voice");
  if (voice instanceof Blob && voice.size > 0) {
    need(voice.size <= AUDIO_MAX, "الفويس كبير كلش، سجله أقصر");
    const ext = /mp4|m4a|aac/.test(voice.type) ? "m4a" : /ogg/.test(voice.type) ? "ogg" : "webm";
    note.audio = `gradevoices/notes/${randomUUID()}.${ext}`;
    await files().write(note.audio, Buffer.from(await voice.arrayBuffer()), voice.type || "audio/webm");
    note.secs = Math.round(Number(form.get("secs")) || 0) || undefined;
  }
  const imgs = form.getAll("image").filter((x) => x instanceof Blob && x.size > 0).slice(0, 6) as unknown as Blob[];
  let usd = 0;
  if (imgs.length) {
    const { readNotesScan } = await import("./qusayGrade.ts");
    note.images = [];
    const read: string[] = [];
    for (const f of imgs) {
      need(f.size <= IMG_MAX, "الصورة أكبر من 8 ميگا");
      const buf = Buffer.from(await f.arrayBuffer());
      const ext = /png/.test(f.type) ? "png" : "jpg";
      const ref = `uploads/${randomUUID()}.${ext}`;
      await files().write(ref, buf, ext === "png" ? "image/png" : "image/jpeg");
      note.images.push(ref);
      // كتابته على الصورة: يقراها الذكاء مرة وحدة (كم فلس) حتى توصل لقصي ومؤمل
      try { const r = await readNotesScan("image", `note.${ext}`, buf.toString("base64")); usd += r.usd; if (r.text.trim()) read.push(r.text.trim()); } catch (e) { console.error("gnote image read", e); }
    }
    if (read.length) text = [text, ...read].filter(Boolean).join("\n").slice(0, TEXT_MAX);
    note.text = text;
  }
  need(note.text || note.audio || note.images?.length, "اكتب ملاحظة، لو سجل فويس، لو ارفع صورة");
  await save(exam, [...l, note]);
  if (usd > 0) { const { addSpend } = await import("./aiSpend.ts"); await addSpend("qa", usd); }
  const warn = note.audio && !note.text ? " ⚠️ الفويس بلا كلام مكتوب: المصححين يسمعوه، بس الذكاء (قصي ومؤمل) ما يسمع الصوت، فاكتب خلاصته لو دوس «🗣 احچي ويتحول كتابة»" : "";
  return { ...await data(exam, `✅ انحفظت الملاحظة${imgs.length ? " (الذكاء قرا كتابة الصورة، تأكد منها تحت)" : ""}.${warn}`), fileToken: (await import("./webAuth.ts")).fileToken(uid) };
}
