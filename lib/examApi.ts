// واجهة صفحة إدارة الامتحانات: كل طلب لازم صاحبه يكون عنده صلاحية الامتحانات
import { defaultEnTitle } from "./examTitlesEn.ts";
import { growExam, matchWord, saveWord } from "./wordImport.ts";
import { answerOnlyOf, fullMarks } from "./answerOnly.ts";
import { AUDIO } from "./objections.ts";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { CONTENT_DIR, TOKEN } from "./config.ts";
import { find, insert, kvGet, kvSet, lastTwoOptional, maxOf, one, remove, sumOf, tx, update, type Row } from "./db.ts";
import { can } from "./data.ts";
import { EXAM_PERM, deleteVersion, logEdit } from "./examBank.ts";
import { BOOK, OLD_ONLY_PROBLEMS } from "./bookOutline.ts";
import { files } from "./files.ts";
import { api } from "./telegram.ts";
import { ApiError, authed, ensure, intOf, need } from "./webApi.ts";
import { fileToken, verifyFileToken } from "./webAuth.ts";
import { ONLINE_KEY, SKIP_KEY, WITH_KEY, examWith, onlineOkExams, skippableExams } from "./skipExams.ts";
import { autoInsertExam } from "./schedApi.ts";
import { syncAnswer, syncPages, syncPdf, syncQuestion } from "./versionSync.ts";

export { ApiError };

const generalMinutes = async () => Number(await kvGet("exam_minutes")) || 75;
// ord يحدد مكان ملفات الامتحان فما يتغير، والترتيب بالجدول من pos
const examPos = (e: Row): number => e.pos ?? e.ord;

const chapterExams = async (slug: string) => (await find("bank_exams", { slug })).sort((a, b) => examPos(a) - examPos(b) || a.id - b.id);
const pageList = (v: Row, lang: "ar" | "en"): string[] => JSON.parse(v["pages_" + lang] || "[]");
const maxPos = (list: Row[]) => list.reduce((m, e) => Math.max(m, examPos(e)), 0);

export async function examList(uid: number) {
  const exams = (await find("bank_exams", {}, { order: ["slug"] })).sort((a, b) => (a.slug === b.slug ? examPos(a) - examPos(b) || a.id - b.id : 0));
  const stored = new Set((await Promise.all([...new Set(exams.map((e) => e.slug as string))].map((s) => files().list(`${s}/`)))).flat());
  const versions = await find("bank_versions", {}, { order: ["model"] });
  const questions = await find("bank_questions", {}, { order: ["n"] });
  const qBy = new Map<number, Row[]>(), vBy = new Map<number, Row[]>();
  for (const q of questions) qBy.set(q.version_id, [...(qBy.get(q.version_id) ?? []), q]);
  for (const v of versions) vBy.set(v.exam_id, [...(vBy.get(v.exam_id) ?? []), v]);
  const skip = await skippableExams(), onl = await onlineOkExams();
  const withCh = await examWith();
  const chapters: Row[] = [];
  for (const e of exams) {
    let c = chapters.find((x) => x.slug === e.slug);
    if (!c) { c = { slug: e.slug, chapter: e.chapter, exams: [] }; chapters.push(c); }
    const dir = `${e.slug}/e${e.ord}`;
    c.exams.push({
      id: e.id, ord: e.ord, title: e.title, info: e.info, titleEn: String(e.title_en ?? "") || defaultEnTitle(e), minutes: e.minutes, privateVersion: JSON.parse(e.group_versions || "{}").private ?? 0, skippable: skip.includes(e.id), onlineOk: onl.includes(e.id), withChapter: withCh[String(e.id)] ?? "", answerOnly: answerOnlyOf(e),
      versions: (vBy.get(e.id) ?? []).map((v) => {
        const pdf = (lang: "ar" | "en") => v["pdf_" + lang] || (lang === "ar" || v.has_en ? `${dir}/${v.model}/student_${lang}.pdf` : null);
        // صور الصفحات تنعرض داخل الصفحة. إذا انرفع PDF بديل، ينفتح الملف نفسه
        const pages = (lang: "ar" | "en") => {
          if (pageList(v, lang).length) return pageList(v, lang);
          if (v["pdf_" + lang]) return [];
          const out: string[] = [];
          for (let i = 1; stored.has(`${dir}/${v.model}/student_${lang}_${i}.png`); i++) out.push(`${dir}/${v.model}/student_${lang}_${i}.png`);
          return out;
        };
        return {
          id: v.id, model: v.model, kind: v.kind, ok: !!v.ok, issues: JSON.parse(v.issues || "[]"), manual: !!v.manual,
          pdfAr: v.manual && !v.pdf_ar ? null : pdf("ar"), pdfEn: v.manual && !v.pdf_en ? null : pdf("en"),
          pagesAr: pages("ar"), pagesEn: pages("en"), answerPdf: v.answer_pdf ?? null, video: v.video ?? "",
          questions: (qBy.get(v.id) ?? []).map((q) => ({ id: q.id, n: q.n, max: q.max_mark, q: q.q_file, edited: !!q.edited })),
        };
      }),
    });
  }
  const slugs = new Set(exams.map((e) => e.slug));
  return { makeup: await (await import("./makeupVersions.ts")).makeupCfg(), noMakeup: await (await import("./makeupVersions.ts")).noMakeupList(), chapters, generalMinutes: await generalMinutes(), fileToken: fileToken(uid), lastTwoDone: !!await kvGet("last_two_done"), bookMissing: !await kvGet("book_loaded_v2") && (!!await kvGet("book_loaded") || BOOK.some((c) => !slugs.has(c.slug))) };
}

/** الأوامر اللي ما بيها ملفات. يرجع القائمة المحدثة */
export async function examAction(body: Row) {
  let notice = "";
  const uid = await authed(body?.initData, EXAM_PERM);
  const a = String(body.action ?? "");
  const id = Number(body.id);
  if (a === "list") return await examList(uid);
  // 🎬 فيديو حل النسخة (رابط يوتيوب): يطلع للطالب ويا الحل النموذجي بعد التصحيح (طلبه 2026-12-03)
  if (a === "video") {
    // 🎬 الفيديو لكل النسخ، لو نسخة وحدة، لو نسخ معينة (طلبه 2026-12-03). الفيديو اختياري
    const ids = (Array.isArray(body.ids) ? body.ids as unknown[] : [id]).map(Number).filter((x) => Number.isInteger(x) && x > 0);
    need(ids.length, "اختار نسخة وحدة على الأقل");
    for (const v of ids) need(await one("bank_versions", { id: v }), "النسخة غير موجودة");
    const u = String(body.url ?? "").trim();
    need(!u || /^https:\/\/(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com)\//.test(u), "حط رابط يوتيوب");
    for (const v of ids) await update("bank_versions", { id: v }, { video: u || null });
    await logEdit(uid, `نسخ ${ids.join("،")}: فيديو الحل ${u ? "انحط" : "انشال"}`);
    return { ...await examList(uid), notice: u ? `✅ انحط فيديو الحل لـ${ids.length} نسخة` : `🗑 انشال فيديو الحل من ${ids.length} نسخة` };
  }
  // 🛠 الامتحان ما يدخل بجدول التعويض (الطالب المتأخر ما ينحطله)
  if (a === "noMakeup") {
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    await (await import("./makeupVersions.ts")).setNoMakeup(id, !!body.on);
    return { ...await examList(uid), notice: body.on ? "✅ هذا الامتحان ما يدخل بالتعويض" : "✅ رجع يدخل بالتعويض" };
  }
  // 📊 تقرير الامتحان: لكل مكان ووقت
  if (a === "report") return { ...await examList(uid), report: { id, rows: await (await import("./examReport.ts")).examReport(id) } };
  // 🛟 حرف نسخة التعويض: للفصل كله، لو لموضوع (امتحان)
  if (a === "makeupLetter") { await (await import("./makeupVersions.ts")).setMakeupLetter(body); return { ...await examList(uid), notice: "✅ انحفظت نسخة التعويض" }; }
  if (a === "kind") {
    const v = await one("bank_versions", { id });
    need(v, "النسخة غير موجودة");
    // 🛟 «to»: إجباري، اختياري، لو تعويضي. بلاه يتبدل بين الإجباري والاختياري مثل قبل
    const next = ["mandatory", "optional", "makeup"].includes(String(body.to)) ? String(body.to) : v!.kind === "mandatory" ? "optional" : "mandatory";
    await update("bank_versions", { id }, { kind: next });
    await logEdit(uid, `نسخة ${id}: ${next}`);
  } else if (a === "ok") {
    const v = await one("bank_versions", { id });
    need(v, "النسخة غير موجودة");
    if (!v!.ok) {
      const qs = await find("bank_questions", { version_id: id });
      need(qs.length, "ضيف سؤال واحد على الأقل");
      const k = answerOnlyOf(await one("bank_exams", { id: v!.exam_id }));
      need(fullMarks(qs.map((q) => Number(q.max_mark) || 0), k) === 100, k ? `مجموع درجات أكبر ${k} أسئلة لازم يكون 100` : "مجموع الدرجات لازم يكون 100");
      need(v!.answer_pdf, "ارفع الجواب النموذجي PDF");
      need(!v!.manual || pageList(v!, "ar").length || v!.pdf_ar, "ارفع صور نسخة الطالب بالعربي");
    }
    await update("bank_versions", { id }, { ok: v!.ok ? 0 : 1, issues: v!.ok ? JSON.stringify(["موقوفة من الإدارة"]) : "[]" });
    await logEdit(uid, `نسخة ${id}: ${v!.ok ? "إيقاف" : "جاهزة"}`);
  } else if (a === "minutes") {
    const n = intOf(body.value, 5, 600, "الوقت لازم يكون بالدقائق، من 5 إلى 600");
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    await update("bank_exams", { id }, { minutes: n });
    await logEdit(uid, `امتحان ${id}: الوقت ${n} دقيقة`);
  } else if (a === "minutesAll") {
    // الامتحان اللي إله وقت خاص يبقى على وقته
    const n = intOf(body.value, 5, 600, "الوقت لازم يكون بالدقائق، من 5 إلى 600");
    await tx(async () => {
      await update("bank_exams", { minutes: await generalMinutes() }, { minutes: n });
      await kvSet("exam_minutes", String(n));
    });
    await logEdit(uid, `الوقت العام للامتحانات ${n} دقيقة`);
  } else if (a === "marks") {
    const ex = await one("bank_exams", { id });
    need(ex, "الامتحان غير موجود");
    need(Array.isArray(body.marks) && body.marks.length, "اكتب الدرجات");
    const marks = (body.marks as unknown[]).map((m) => intOf(m, 1, 100, "كل درجة لازم رقم كامل من 1 إلى 100"));
    const k = answerOnlyOf(ex);
    need(fullMarks(marks, k) === 100, k ? `مجموع درجات أكبر ${k} أسئلة لازم يكون 100 (الطالب يجاوب عن ${k})` : "مجموع الدرجات لازم يكون 100");
    need(!body.kind || ["mandatory", "optional", "makeup"].includes(String(body.kind)), "نوع غير معروف");
    await tx(async () => {
      // الإجباري والاختياري كل واحد إله درجاته، حتى لو عدد الأسئلة نفسه. تتطبق على نسخ نفس النوع ونفس عدد الأسئلة
      for (const v of await find("bank_versions", body.kind ? { exam_id: id, kind: String(body.kind) } : { exam_id: id })) {
        const qs = await find("bank_questions", { version_id: v.id }, { order: ["n"] });
        if (qs.length !== marks.length) continue;
        for (const [i, q] of qs.entries()) await update("bank_questions", { id: q.id }, { max_mark: marks[i], edited: 1 });
      }
    });
    await logEdit(uid, `امتحان ${id}${body.kind ? ` (${body.kind})` : ""}: الدرجات ${marks.join(",")}`);
  } else if (a === "moveExam") {
    const e = await one("bank_exams", { id });
    need(e, "الامتحان غير موجود");
    await tx(async () => {
      const list = await chapterExams(e!.slug);
      const i = list.findIndex((x) => x.id === id), j = i + (body.dir === "up" ? -1 : 1);
      if (j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      for (const [p, x] of list.entries()) if (x.pos !== p + 1) await update("bank_exams", { id: x.id }, { pos: p + 1 });
    });
    await logEdit(uid, `امتحان ${id}: نقل ${body.dir === "up" ? "لفوق" : "لجوة"}`);
  } else if (a === "addExam") {
    const title = String(body.title ?? "").trim().slice(0, 80);
    need(title, "اكتب عنوان الامتحان");
    const en = String(body.en ?? "").trim().slice(0, 80);
    const n = intOf(body.minutes, 5, 600, "الوقت لازم يكون بالدقائق، من 5 إلى 600");
    const c = await one("bank_exams", { slug: String(body.slug ?? "") });
    need(c, "الفصل غير موجود");
    const ord = maxOf(await find("bank_exams", { slug: String(body.slug) }), "ord") + 1;
    const list = await chapterExams(String(body.slug));
    // قبل أو بعد امتحان بالفصل، وإلا بآخره
    const near = list.findIndex((x) => x.id === Number(body.near));
    const at = near < 0 ? list.length : body.side === "before" ? near : near + 1;
    let added = 0;
    await tx(async () => {
      const id = await insert("bank_exams", { slug: String(body.slug), chapter: c!.chapter, ord, title, info: en, minutes: n, manual: 1, pos: maxPos(list) + 1 });
      added = id;
      const order = [...list.slice(0, at), { id }, ...list.slice(at)];
      for (const [p, x] of order.entries()) if ((x as Row).pos !== p + 1) await update("bank_exams", { id: x.id }, { pos: p + 1 });
    });
    // بالجدول ينحط وحده: ياخذ يوم الامتحان اللي بعده، والباقي يزحف، بكل الأماكن وبالجداول الخاصة
    const placed = await autoInsertExam(added);
    notice = placed ? `✅ انضاف ${title}، وانحط بجدول الامتحانات قبل ${placed.before} بـ ${placed.places} مكان${placed.students ? ` و${placed.students} جدول خاص` : ""}، والباقي زحف` : `✅ انضاف ${title}. بجدول الامتحانات بعده ما إله موعد`;
    await logEdit(uid, `امتحان جديد: ${title}${near >= 0 ? ` (${body.side === "before" ? "قبل" : "بعد"} ${list[near].title})` : ""}`);
  } else if (a === "loadBook") {
    // مرة وحدة: اللي ينحذف بعدها ما يرجع
    let added = 0;
    const minutes = await generalMinutes();
    await tx(async () => {
      added = 0;
      if (await kvGet("book_loaded")) {
        // انضاف قبل: بس تصحيح الفصل الثالث، حتى اللي انحذف ما يرجع
        const ch3 = BOOK.find((c) => c.slug === "ch3")!;
        const list = await chapterExams("ch3");
        const wrong = list.find((e) => e.title === OLD_ONLY_PROBLEMS);
        const right = ch3.exams.find(([t]) => t.startsWith("فقط مسائل"))!;
        if (wrong) await update("bank_exams", { id: wrong.id }, { title: right[0], info: right[1] });
        const i = ch3.exams.findIndex(([t]) => t.endsWith("7&8") && t.startsWith("تطبيقات"));
        const before = list.find((e) => e.title === ch3.exams[i - 1][0]);
        if (before && !list.some((e) => e.title === ch3.exams[i][0])) {
          const at = examPos(before);
          for (const e of list) if (examPos(e) > at) await update("bank_exams", { id: e.id }, { pos: examPos(e) + 1 });
          await insert("bank_exams", { slug: "ch3", chapter: ch3.chapter, ord: maxOf(list, "ord") + 1, title: ch3.exams[i][0], info: ch3.exams[i][1], minutes, manual: 1, pos: at + 1 });
          added++;
        }
        await kvSet("book_loaded_v2", "1");
        return;
      }
      for (const c of BOOK) {
        const old = await find("bank_exams", { slug: c.slug });
        let ord = maxOf(old, "ord"), pos = maxPos(old);
        for (const [title, info] of c.exams) {
          if (old.some((e) => e.title === title)) continue;
          await insert("bank_exams", { slug: c.slug, chapter: c.chapter, ord: ++ord, title, info, minutes, manual: 1, pos: ++pos });
          added++;
        }
      }
      await kvSet("book_loaded", "1");
      await kvSet("book_loaded_v2", "1");
    });
    await logEdit(uid, `جدول الكتاب: ${added} امتحان`);
  } else if (a === "addChapter") {
    const chapter = String(body.chapter ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    const title = String(body.title ?? "").trim().slice(0, 80);
    need(chapter, "اكتب اسم الفصل");
    need(title, "اكتب عنوان أول امتحان بالفصل");
    const all = await find("bank_exams");
    need(!all.some((e) => e.chapter === chapter), "هذا الفصل موجود");
    let n = 1;
    while (all.some((e) => e.slug === `ch${n}`) || BOOK.some((c) => c.slug === `ch${n}`)) n++;
    await insert("bank_exams", { slug: `ch${n}`, chapter, ord: 1, title, info: "", minutes: await generalMinutes(), manual: 1, pos: 1 });
    await logEdit(uid, `فصل جديد: ${chapter}`);
  } else if (a === "renameChapter") {
    const chapter = String(body.chapter ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
    need(chapter, "اكتب اسم الفصل");
    const slug = String(body.slug ?? "");
    need(await one("bank_exams", { slug }), "الفصل غير موجود");
    need(!(await find("bank_exams")).some((e) => e.chapter === chapter && e.slug !== slug), "هذا الاسم موجود");
    await update("bank_exams", { slug }, { chapter });
    await logEdit(uid, `اسم فصل ${slug}: ${chapter}`);
  } else if (a === "delChapter") {
    const list = await find("bank_exams", { slug: String(body.slug ?? "") });
    need(list.length, "الفصل غير موجود");
    await tx(async () => {
      for (const e of list) {
        for (const v of await find("bank_versions", { exam_id: e.id })) await deleteVersion(v.id);
        await remove("sched_items", { exam_id: e.id, status: "waiting" });
        await remove("bank_exams", { id: e.id });
      }
    });
    await logEdit(uid, `حذف فصل ${list[0].chapter}`);
  } else if (a === "renameExam") {
    const title = String(body.title ?? "").trim().slice(0, 80);
    need(title, "اكتب عنوان الامتحان");
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    // الاسم الإنجليزي يطلع لطلاب المنهج الإنجليزي (بمكانه الخاص، مو بمعلومات الامتحان)
    const en = body.en === undefined ? undefined : String(body.en).trim().slice(0, 80);
    await update("bank_exams", { id }, en === undefined ? { title } : { title, title_en: en });
    await logEdit(uid, `امتحان ${id}: العنوان ${title}${en ? ` / ${en}` : ""}`);
  } else if (a === "answerOnly") {
    // «أجب عن K أسئلة فقط» (مثل نصف السنة 6 والإجابة عن 5). 0 = كل الأسئلة
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    const k = intOf(body.value ?? 0, 0, 50, "عدد الأسئلة رقم كامل");
    if (k) {
      const counts = await Promise.all((await find("bank_versions", { exam_id: id })).map(async (v) => (await find("bank_questions", { version_id: v.id })).length));
      // يصير قبل لا تنضاف الأسئلة الزايدة (مثلاً نصف السنة 5 بالبوت، وبعدها تصير 6 من الوورد)
      need(counts.some((c) => c >= k), `الامتحان بي أقل من ${k} أسئلة`);
    }
    const started = (await find("sched_items", { exam_id: id })).some((it) => it.started_at || it.submitted_at);
    need(!started, "اكو طلاب امتحنوا هذا الامتحان، فما تتغير قاعدته");
    await update("bank_exams", { id }, { answer_only: k || null });
    await logEdit(uid, `امتحان ${id}: ${k ? `الإجابة عن ${k} أسئلة فقط` : "كل الأسئلة"}`);
  } else if (a === "skippable") {
    // الأصل: الامتحان ما ينحذف. صاحب الصلاحية يأشر على امتحان (مثلاً مكرر) فطالب الجدول الخاص يگدر يشيله
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    const list = await skippableExams();
    await kvSet(SKIP_KEY, JSON.stringify(body.on ? [...new Set([...list, id])] : list.filter((x) => x !== id)));
    await logEdit(uid, `امتحان ${id}: ${body.on ? "يمكن حذفه" : "لا يمكن حذفه"}`);
  } else if (a === "onlineOk") {
    // 💻 الأصل: الطالب الحضوري ما يحول امتحانه إلكتروني. صاحب الصلاحية يأشر على امتحان فيگدر يمتحنه من بيته
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    const list = await onlineOkExams();
    await kvSet(ONLINE_KEY, JSON.stringify(body.on ? [...new Set([...list, id])] : list.filter((x) => x !== id)));
    await logEdit(uid, `امتحان ${id}: ${body.on ? "الحضوري يگدر يحوله إلكتروني" : "الحضوري ما يگدر يحوله إلكتروني"}`);
  } else if (a === "examWith") {
    // الامتحان يطلع ويا فصل ثاني (مثلاً إعادة الفصل الأول يطلع لمشتري الفصل الثالث). فارغ = ويا فصله
    const e = await one("bank_exams", { id });
    need(e, "الامتحان غير موجود");
    const ch = String(body.chapter ?? "");
    need(!ch || ch.startsWith("الفصل"), "اختار الفصل");
    const map = await examWith();
    if (ch && ch !== e!.chapter) map[String(id)] = ch; else delete map[String(id)];
    await kvSet(WITH_KEY, JSON.stringify(map));
    await logEdit(uid, `امتحان ${id}: ${ch && ch !== e!.chapter ? `يطلع ويا ${ch}` : "يطلع ويا فصله"}`);
  } else if (a === "privateVersion") {
    // نسخة الطالب اللي جدوله خاص. نسخ المجاميع من صفحة جدول الامتحانات
    const e = await one("bank_exams", { id });
    need(e, "الامتحان غير موجود");
    const version = Number(body.version);
    if (version) {
      const v = await one("bank_versions", { id: version, exam_id: id });
      need(v && v.kind === "mandatory", "اختار نسخة إجبارية من هذا الامتحان");
    }
    await update("bank_exams", { id }, { group_versions: JSON.stringify(version ? { private: version } : {}) });
    await logEdit(uid, `امتحان ${id}: نسخة الخاص ${version}`);
  } else if (a === "lastTwoOptional") {
    const moved = await lastTwoOptional();
    await logEdit(uid, `آخر نسختين اختياري: ${moved} نسخة`);
  } else if (a === "privateChapter") {
    // نسخة الجدول الخاص لكل الفصل دفعة وحدة، وتتبدل بأي وقت
    const list = await find("bank_exams", { slug: String(body.slug ?? "") });
    need(list.length, "الفصل غير موجود");
    const model = String(body.model ?? "");
    await tx(async () => {
      for (const e of list) {
        const v = model ? await one("bank_versions", { exam_id: e.id, model, kind: "mandatory" }) : null;
        await update("bank_exams", { id: e.id }, { group_versions: JSON.stringify(v ? { private: v.id } : {}) });
      }
    });
    await logEdit(uid, `فصل ${body.slug}: نسخة الخاص ${model || "أول جاهزة"}`);
  } else if (a === "addVersion") {
    need(await one("bank_exams", { id }), "الامتحان غير موجود");
    const versions = await find("bank_versions", { exam_id: id }, { order: ["model"] });
    const unfinished = versions.find((v) => !v.ok);
    need(!unfinished, `كمل نسخة ${unfinished?.model} أول، واضغط «النسخة جاهزة»`);
    const models = (versions).map((v) => v.model as string);
    const model = Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").find((x) => !models.includes(x));
    need(model, "ماكو حرف باقي");
    const kind = body.kind === "optional" ? "optional" : body.kind === "makeup" ? "makeup" : "mandatory";
    await insert("bank_versions", { exam_id: id, model: model!, kind, ok: 0, issues: JSON.stringify(["لسه تنضاف أسئلتها"]), manual: 1 });
    await logEdit(uid, `امتحان ${id}: نسخة جديدة ${model} (${kind})`);
  } else if (a === "delQuestion") {
    const q = await one("bank_questions", { id });
    need(q, "السؤال غير موجود");
    await tx(async () => {
      await remove("bank_questions", { id });
      await update("bank_questions", { version_id: q!.version_id }, (r) => ({ n: r.n - 1 }), { where: (r) => r.n > q!.n });
    });
    await logEdit(uid, `نسخة ${q!.version_id}: حذف س ${q!.n}`);
  } else if (a === "delVersion") {
    need(await one("bank_versions", { id }), "النسخة غير موجودة");
    await tx(async () => await deleteVersion(id));
    await logEdit(uid, `حذف نسخة ${id}`);
  } else if (a === "delExam") {
    const e = await one("bank_exams", { id });
    need(e, "الامتحان غير موجود");
    await tx(async () => {
      for (const v of await find("bank_versions", { exam_id: id })) await deleteVersion(v.id);
      await remove("sched_items", { exam_id: id, status: "waiting" });
      await remove("bank_exams", { id });
    });
    await logEdit(uid, `حذف امتحان ${e!.title}`);
  } else throw new ApiError(400, "أمر غير معروف");
  return { ...await examList(uid), notice };
}

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".pdf": "application/pdf" };

// ---------- رفع الملفات
const MAX_UPLOAD = 15 * 1024 * 1024;
/** نوع الملف من محتواه، مو من اسمه */
function sniff(b: Buffer) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  return null;
}
async function saveUpload(f: unknown, kinds: string[]) {
  need(f instanceof Blob && f.size > 0, "اختار الملف");
  const blob = f as Blob;
  need(blob.size <= MAX_UPLOAD, "الملف أكبر من 15 ميگا");
  const buf = Buffer.from(await blob.arrayBuffer());
  const ext = sniff(buf);
  need(ext && kinds.includes(ext), kinds.includes("pdf") ? "لازم ملف PDF" : "لازم صورة PNG أو JPG");
  const ref = `uploads/${randomUUID()}.${ext}`;
  await files().write(ref, buf, TYPES[`.${ext}`]);
  return ref;
}
const IMAGES = ["png", "jpg"];
export async function examUpload(form: FormData) {
  const uid = await authed(form.get("initData"), EXAM_PERM);
  const a = String(form.get("action") ?? "");
  const id = Number(form.get("id"));
  if (a === "addQuestion") {
    need(await one("bank_versions", { id }), "النسخة غير موجودة");
    const mark = intOf(form.get("mark"), 1, 100, "الدرجة لازم رقم كامل من 1 إلى 100");
    const q = await saveUpload(form.get("q"), IMAGES);
    const n = maxOf(await find("bank_questions", { version_id: id }), "n") + 1;
    await insert("bank_questions", { version_id: id, n, max_mark: mark, q_file: q, a_files: "[]", edited: 1 });
    await logEdit(uid, `نسخة ${id}: سؤال جديد ${n}`);
  } else if (a === "replaceQ") {
    need(await one("bank_questions", { id }), "السؤال غير موجود");
    await update("bank_questions", { id }, { q_file: await saveUpload(form.get("file"), IMAGES), edited: 1 });
    await logEdit(uid, `سؤال ${id}: صورة جديدة`);
    // النص المكتوب وخطوات التصحيح تتبع الصورة الجديدة
    return { ...await examList(uid), notice: "✅ انبدلت صورة السؤال\n" + await syncQuestion(id) };
  } else if (a === "pagesAr" || a === "pagesEn") {
    need(await one("bank_versions", { id }), "النسخة غير موجودة");
    const files = form.getAll("file");
    need(files.length, "اختار صور النسخة");
    const saved: string[] = [];
    for (const x of files) saved.push(await saveUpload(x, IMAGES));
    await update("bank_versions", { id }, { [a === "pagesAr" ? "pages_ar" : "pages_en"]: JSON.stringify(saved) });
    await logEdit(uid, `نسخة ${id}: صور نسخة الطالب ${a}`);
    // ملف الطباعة وصور الأسئلة تتبع الصفحات الجديدة
    const notice = await syncPages(id, a === "pagesAr" ? "ar" : "en", saved);
    await logEdit(uid, `نسخة ${id}: ${notice.split("\n")[0].slice(0, 200)}`);
    return { ...await examList(uid), notice };
  } else if (a === "answerPdf") {
    need(await one("bank_versions", { id }), "النسخة غير موجودة");
    await update("bank_versions", { id }, { answer_pdf: await saveUpload(form.get("file"), ["pdf"]) });
    await logEdit(uid, `نسخة ${id}: الجواب النموذجي PDF`);
    // صور الحل القديمة وخطوات التصحيح تتبع الجواب الجديد
    return { ...await examList(uid), notice: await syncAnswer(id) };
  } else if (a === "pdfAr" || a === "pdfEn") {
    need(await one("bank_versions", { id }), "النسخة غير موجودة");
    const ref = await saveUpload(form.get("file"), ["pdf"]);
    await update("bank_versions", { id }, { [a === "pdfAr" ? "pdf_ar" : "pdf_en"]: ref });
    await logEdit(uid, `نسخة ${id}: رفع نسخة الطالب ${a}`);
    // صفحات الامتحان اللي يشوفها الطالب وصور الأسئلة تتبع الملف الجديد
    const notice = await syncPdf(id, a === "pdfAr" ? "ar" : "en", ref);
    await logEdit(uid, `نسخة ${id}: ${notice.split("\n")[0].slice(0, 200)}`);
    return { ...await examList(uid), notice };
  } else if (a === "wordPreview" || a === "wordSave" || a === "wordGrow") {
    // «📄 أسئلة من الوورد»: ملف الفصل بالعربي والإنجليزي، المطابقة تطلع قبل، والحفظ للمطابق بس
    const doc = async (f: FormDataEntryValue | null) => (f instanceof Blob && f.size ? Buffer.from(await f.arrayBuffer()) : null);
    const ar = await doc(form.get("ar")), en = await doc(form.get("en"));
    need(ar || en, "اختار ملف الوورد (العربي أو الإنجليزي أو الاثنين)");
    for (const b of [ar, en]) need(!b || (b.length < 30_000_000 && b.subarray(0, 2).toString() === "PK"), "الملف لازم Word ‏(docx)");
    const chapter = String(form.get("chapter") ?? ""), exam = Number(form.get("exam") || 0);
    need(chapter || exam, "اختار الفصل");
    let grown = null;
    if (a === "wordGrow") {
      grown = await growExam(ar, en, chapter, exam, Number(form.get("grow")));
      await logEdit(uid, `امتحان ${grown.exam} (${grown.title}): عدد الأسئلة من ${grown.from} إلى ${grown.to} مثل الوورد، الدرجات ${grown.marks.join(",")}`);
    }
    const saved = a === "wordSave" ? await saveWord(ar, en, chapter, exam) : null;
    const r = saved ?? await matchWord(ar, en, chapter, exam);
    const word = { rows: r.rows, extraAr: r.extraAr, extraEn: r.extraEn, saved: saved ? { ar: saved.savedAr, en: saved.savedEn } : null, grow: r.grow, grown };
    if (saved) await logEdit(uid, `أسئلة من الوورد ${chapter || `امتحان ${exam}`}: ${saved.savedAr} نسخة عربي، ${saved.savedEn} نسخة إنجليزي`);
    return { ...await examList(uid), word };
  } else throw new ApiError(400, "أمر غير معروف");
  return await examList(uid);
}

// ---------- قراءة الملفات
/** يرجع محتوى ملف من المحتوى السري، بس لصاحب الصلاحية، وبس من داخل مجلد المحتوى */
export async function examFile(token: unknown, ref: unknown, perm = EXAM_PERM) {
  await ensure();
  const uid = verifyFileToken(token);
  need(uid !== null, "الرابط انتهى", 401);
  need(await can(uid!, perm), "ما عندك صلاحية", 403);
  need(typeof ref === "string" && ref, "ملف غير معروف");
  // الشرطة المعكوسة تنحسب فاصل مجلدات على كل نظام: على لينكس هي حرف عادي بالاسم، فـ "..\secret.png" يعدّي فحص
  // «داخل مجلد المحتوى» وبعدين ينقرا "../secret.png" من برّا المجلد. نحولها قبل الفحص، مو بعده
  const r = (ref as string).replace(/\\/g, "/");
  if (r.startsWith("tg:") || /^[\w-]{20,}$/.test(r)) {
    const info: any = await api("getFile", { file_id: r.replace(/^tg:/, "") });
    need(info?.file_path, "الملف غير موجود", 404);
    const res = await fetch(`https://api.telegram.org/file/bot${TOKEN}/${info.file_path}`);
    need(res.ok, "الملف غير موجود", 404);
    const ext = path.extname(info.file_path).toLowerCase();
    return { body: Buffer.from(await res.arrayBuffer()), type: TYPES[ext] ?? "application/octet-stream" };
  }
  const root = path.resolve(CONTENT_DIR);
  const full = path.resolve(root, r);
  need(full.startsWith(root + path.sep), "ملف غير معروف", 403);
  // صوت الاعتراضات يسمعه المصحح بس، وما ينرفع من صفحات الامتحانات
  const type = TYPES[path.extname(full).toLowerCase()] ?? (/^(objections|gradevoices)\//.test(r) ? AUDIO[path.extname(full).toLowerCase()] : undefined);
  need(type, "ملف غير معروف", 403);
  // 📖 المصحح بدون صلاحية «النسخ قبل الامتحان» ما يفتح أسئلة نسخة أو جوابها النموذجي قبل ما يبدي امتحانها (طلبه 2026-12-01)
  if (perm === "grade") { const { graderMayOpen } = await import("./gradePrep.ts"); need(await graderMayOpen(uid!, r), "هذا الملف ينفتح بعد ما يبدي الامتحان", 403); }
  const body = await files().read(path.relative(root, full).replace(/\\/g, "/"));
  need(body, "الملف غير موجود", 404);
  return { body: body!, type };
}
