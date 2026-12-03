// 🛤 السكة للأستاذ (طلبه 2026-12-02: «المحاضرات والامتحانات بسكة كاملة، اللوحة تصير مثل الطالب»):
// من «مساري» نفسه: تحت كل موضوع «➕ محاضرة» (عربي، إنگليزي، لو كلاهما) تنضاف بالتطبيق بموضوعها،
// ▲▼ ترتيب المحاضرات، ✏️ تعديلها، و«➕ امتحان» / «↕️ مكانه» يحط امتحان الفصل بعد محاضرة معينة بموضوعه.
import { type Row } from "./db.ts";
import { isAdmin } from "./data.ts";
import { need } from "./webApi.ts";
import type { AppEnv } from "./appLink.ts";

export const PATH_EDITS = new Set(["addLec", "moveLec", "saveLec", "topicLecs", "placeExam", "unplaceExam", "addAtt", "delAtt", "boardLessons", "attachBoard", "syncQs", "syncAllQs", "delLec", "copyLec", "allTopics", "videoPrep", "videoDone"]);
export async function pathEditAction(uid: number, b: Row) {
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  const P = await import("./pathApi.ts");
  // 🧪 كل تعديلات الأستاذ على داتا التجربة لحد ما ينطلق النظام (طلبه 2026-12-03): طلاب صديقه ما يتأثرون
  const env: AppEnv = P.TEACHER_ENV;
  const L = await import("./appLectures.ts");
  const a = String(b.action);
  let notice = "";
  if (a === "topicLecs") return { topic: await L.topicLectures(env, b.subjectId) };
  // 🎥 رفع فيديو للمشغّل الخاص: توقيع الرفع، وبعده رقم الفيديو بالمحاضرة
  if (a === "videoPrep") return await (await import("./bunnyUpload.ts")).prepareVideoUpload(String(b.title ?? "محاضرة"), env === "staging");
  if (a === "videoDone") { await L.setLectureBunny(env, b); return { topic: await L.topicLectures(env, b.subjectId), notice: "🎥 انرفع الفيديو للمشغّل الخاص. ياخذ كم دقيقة لحد ما يجهز ويشتغل" }; }
  // 📋 مواضيع كل الفصول (حتى ينسخ المحاضرة لأي موضوع)، و🔗 محاضراتها (للمحاضرة المرتبطة)
  if (a === "allTopics") {
    const { appLectures } = await import("./boardAttach.ts");
    return { chapters: (await appLectures(env)).map((c) => ({ ch: c.ch, topics: c.topics.map((t) => ({ id: t.id, name: t.name, lectures: t.lectures.map((l) => ({ id: l.id, title: l.title, track: l.track })) })) })) };
  }
  // 📝 شروحات السبورة المحفوظة (حتى يربط وحدة بالمحاضرة)
  if (a === "boardLessons") {
    const { boardAction } = await import("./boardApi.ts");
    const st = await boardAction({ t: b.t, action: "state" }) as { lessons?: { id: string; title: string }[]; appEnv?: string };
    return { lessons: (st.lessons ?? []).map((x) => ({ id: x.id, title: x.title })), boardEnv: st.appEnv ?? "" };
  }
  // 📗📙 كل المحاضرات مرة وحدة (أول ما يفتح الأستاذ السكة): «الملزمة» و«حلّي» القدام يتبدلن بالوزاريات والإثرائيات
  if (a === "syncAllQs") {
    const { kvGet, kvSet } = await import("./db.ts");
    // ⛔ المحاضرات الحقيقية يشوفها طلاب صديقه القدامى هم (طلبه 2026-12-03: «المفروض ما يتحدث يمهم نهائيا»):
    // مرفقاتنا (الدفتر والوزاريات والإثرائيات والملزمة وحلّي) ما تنضاف هناك أبداً، واللي انضاف ينشال مرة وحدة.
    // طلابنا يلگوها بتبويب «الأسئلة» تحت الفيديو (lec?view=q)، وهذا ما يوصل لطلاب صديقه
    if (env === "prod") {
      return { cleared: await (await import("./boardAttach.ts")).clearProdOnce() };
    }
    // v3 (2026-12-03): ويا «📘 دفتر المحاضرات»
    const key = `lq_v3_${env}`, was = Number(await kvGet(key)) || 0;
    // خلص (1) لو دا يشتغل من أقل من 15 دقيقة: ما يعيد
    if (was === 1 || Date.now() - was < 15 * 60_000) return { ok: true };
    await kvSet(key, String(Date.now()));
    const { syncLectureAtts } = await import("./boardAttach.ts");
    const { siteBase } = await import("./keyboards.ts");
    try { const r = await syncLectureAtts(env, siteBase()); await kvSet(key, "1"); return r; } catch (e) { await kvSet(key, ""); throw e; }
  }
  // 📗📙 الوزاريات والإثرائيات لهاي المحاضرة (وتوأمها) من الملازم
  if (a === "syncQs") {
    need(env !== "prod", "بالمحاضرات الحقيقية ما تنضاف، لأن طلاب صديقك القدامى يشوفوها. طلابنا يلگوها بتبويب «الأسئلة» تحت الفيديو");
    const { syncLectureAtts } = await import("./boardAttach.ts");
    const { siteBase } = await import("./keyboards.ts");
    const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).map(String);
    const r = await syncLectureAtts(env, siteBase(), ids);
    notice = r.added ? "✅ صار بالمحاضرة «📘 دفتر المحاضرات» و«📗 الوزاريات» و«📙 الإثرائيات» من ملازمك" : r.already ? (b.auto ? "" : "✅ موجودات من قبل") : "⚠️ ما لگينا أسئلة وزارية لو إثرائية لهاي المحاضرة بملازمك (لازم فهرس الملزمة يطابق اسم الموضوع ورقم المحاضرة)";
    return { topic: await L.topicLectures(env, b.subjectId), notice };
  }
  if (a === "addAtt" || a === "delAtt" || a === "attachBoard") {
    if (a === "addAtt") { await L.addAttachment(env, b); notice = "📎 انضاف المرفق"; }
    else if (a === "delAtt") { await L.deleteAttachment(env, b); notice = "🗑 انشال المرفق"; }
    else {
      // نفس «دز» بصفحة السبورة: نسخة ثابتة من الشرح تنزل بملحقات المحاضرة (العربي والإنگليزي)
      const { boardAppEnv } = await import("./boardAttach.ts");
      const be = await boardAppEnv();
      need(be === env, be ? `السبورة مربوطة بـ${be === "prod" ? "المحاضرات الحقيقية" : "داتا التجربة"}، وهسه إنت على ${env === "prod" ? "الحقيقية" : "التجربة"}` : "ربط السبورة بملحقات التطبيق مطفي (من صفحة السبورة)");
      const { boardAction } = await import("./boardApi.ts");
      await boardAction({ t: b.t, action: "send", id: b.lesson, appLecture: Array.isArray(b.ids) ? b.ids : [b.id] });
      notice = "📝 انربط شرح السبورة بالمحاضرة: الطالب يلگاه بملحقاتها";
    }
    return { topic: await L.topicLectures(env, b.subjectId), notice };
  }
  if (a === "delLec") { const n = await L.deleteLectures(env, b); notice = n > 1 ? "🗑 انحذفت المحاضرة (العربي والإنگليزي)" : "🗑 انحذفت المحاضرة"; }
  else if (a === "copyLec") { await L.copyLectures(env, b); notice = "📋 انسخت المحاضرة بآخر الموضوع الثاني (مسودة). خليها «منشورة» حتى يشوفها الطالب"; }
  else if (a === "addLec") { await L.addLecture(env, b); notice = "✅ انضافت المحاضرة مسودة بآخر الموضوع. خليها «منشورة» حتى يشوفها الطالب"; }
  else if (a === "moveLec") await L.moveLecture(env, b);
  else if (a === "saveLec") { await L.saveLecture(env, b); notice = "✅ انحفظت المحاضرة"; }
  else if (a === "placeExam") {
    const id = Number(b.examId), after = Math.max(1, Math.floor(Number(b.after) || 1)), topic = String(b.topic ?? "").trim();
    need(Number.isInteger(id) && id > 0 && topic, "اختار الامتحان والموضوع");
    await P.setExamPlace(id, { topic, after });
    notice = `✅ صار الامتحان بعد المحاضرة ${after} من «${topic}»`;
  } else if (a === "unplaceExam") { await P.setExamPlace(Number(b.examId), null); notice = "↩️ رجع الامتحان لمكانه حسب اسمه"; }
  P.forgetAppLectures();
  return { ...await P.pathFor(uid, b.ch, env), notice };
}
