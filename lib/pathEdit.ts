// 🛤 السكة للأستاذ (طلبه 2026-12-02: «المحاضرات والامتحانات بسكة كاملة، اللوحة تصير مثل الطالب»):
// من «مساري» نفسه: تحت كل موضوع «➕ محاضرة» (عربي، إنگليزي، لو كلاهما) تنضاف بالتطبيق بموضوعها،
// ▲▼ ترتيب المحاضرات، ✏️ تعديلها، و«➕ امتحان» / «↕️ مكانه» يحط امتحان الفصل بعد محاضرة معينة بموضوعه.
import { type Row } from "./db.ts";
import { isAdmin } from "./data.ts";
import { need } from "./webApi.ts";
import type { AppEnv } from "./appLink.ts";

export const PATH_EDITS = new Set(["addLec", "moveLec", "saveLec", "topicLecs", "placeExam", "unplaceExam", "addAtt", "delAtt", "boardLessons", "attachBoard", "syncQs"]);
export async function pathEditAction(uid: number, b: Row) {
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  const env: AppEnv = b.env === "staging" ? "staging" : "prod";
  const L = await import("./appLectures.ts");
  const P = await import("./pathApi.ts");
  const a = String(b.action);
  let notice = "";
  if (a === "topicLecs") return { topic: await L.topicLectures(env, b.subjectId) };
  // 📝 شروحات السبورة المحفوظة (حتى يربط وحدة بالمحاضرة)
  if (a === "boardLessons") {
    const { boardAction } = await import("./boardApi.ts");
    const st = await boardAction({ t: b.t, action: "state" }) as { lessons?: { id: string; title: string }[]; appEnv?: string };
    return { lessons: (st.lessons ?? []).map((x) => ({ id: x.id, title: x.title })), boardEnv: st.appEnv ?? "" };
  }
  // 📗📙 الوزاريات والإثرائيات لهاي المحاضرة (وتوأمها) من الملازم
  if (a === "syncQs") {
    const { syncLectureAtts } = await import("./boardAttach.ts");
    const { siteBase } = await import("./keyboards.ts");
    const ids = (Array.isArray(b.ids) ? b.ids : [b.id]).map(String);
    const r = await syncLectureAtts(env, siteBase(), ids);
    notice = r.added ? "✅ انضافت «📗 الوزاريات» و«📙 الإثرائيات» من ملازمك" : r.already ? "✅ موجودات من قبل" : "⚠️ ما لگينا أسئلة وزارية لو إثرائية لهاي المحاضرة بملازمك (لازم فهرس الملزمة يطابق اسم الموضوع ورقم المحاضرة)";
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
  if (a === "addLec") { await L.addLecture(env, b); notice = "✅ انضافت المحاضرة مسودة بآخر الموضوع. خليها «منشورة» حتى يشوفها الطالب"; }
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
