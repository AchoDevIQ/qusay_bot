// 🛤 السكة للأستاذ (طلبه 2026-12-02: «المحاضرات والامتحانات بسكة كاملة، اللوحة تصير مثل الطالب»):
// من «مساري» نفسه: تحت كل موضوع «➕ محاضرة» (عربي، إنگليزي، لو كلاهما) تنضاف بالتطبيق بموضوعها،
// ▲▼ ترتيب المحاضرات، ✏️ تعديلها، و«➕ امتحان» / «↕️ مكانه» يحط امتحان الفصل بعد محاضرة معينة بموضوعه.
import { type Row } from "./db.ts";
import { isAdmin } from "./data.ts";
import { need } from "./webApi.ts";
import type { AppEnv } from "./appLink.ts";

export const PATH_EDITS = new Set(["addLec", "moveLec", "saveLec", "topicLecs", "placeExam", "unplaceExam"]);
export async function pathEditAction(uid: number, b: Row) {
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  const env: AppEnv = b.env === "staging" ? "staging" : "prod";
  const L = await import("./appLectures.ts");
  const P = await import("./pathApi.ts");
  const a = String(b.action);
  let notice = "";
  if (a === "topicLecs") return { topic: await L.topicLectures(env, b.subjectId) };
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
