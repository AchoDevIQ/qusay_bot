// 🎬 صفحة «محاضرات التطبيق»: الأوامر. الصلاحية «🎬 محاضرات التطبيق» (صاحب البوت دايماً)
import { type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { authed, need } from "./webApi.ts";
import * as L from "./appLectures.ts";

export async function appLecturesAction(body: Row) {
  const uid = await authed(body?.initData, "applectures");
  const a = String(body.action ?? "list");
  // 🧪 داتا التجربة بس لحد ما ينطلق النظام (طلبه 2026-12-03): المحاضرات الحقيقية يشوفها طلاب صديقه القدامى
  if (a === "env") { need(body.env !== "prod", "لحد ما ينطلق نظامنا، التعديل على داتا التجربة بس، حتى طلاب صديقك ما يتأثرون"); await L.setLecturesEnv(body.env); }
  const env = await L.lecturesEnv();
  let notice = "";
  if (a === "save") { await L.saveLecture(env, body); notice = "✅ انحفظت المحاضرة"; }
  else if (a === "add") { await L.addLecture(env, body); notice = "✅ انضافت المحاضرة (مسودة: الطالب ما يشوفها لحد ما تخليها منشورة)"; }
  else if (a === "move") await L.moveLecture(env, body);
  else if (a === "addAtt") { await L.addAttachment(env, body); notice = "📎 انضاف المرفق"; }
  else if (a === "delAtt") { await L.deleteAttachment(env, body); notice = "🗑 انشال المرفق"; }
  else if (a === "addChapter") { await L.addChapter(env, body); notice = body.test ? "✅ انضاف الفصل تجريبي: الطالب يشوفه بلا ما يختار أوقات" : "✅ انضاف الفصل"; }
  else if (a === "chTest") { await L.setChapterTest(env, body); notice = body.test ? "🎁 صار تجريبي: الطالب يشوفه بلا ما يختار أوقات" : "✅ رجع فصل عادي"; }
  else if (a === "addTopic") { await L.addTopic(env, body); notice = "✅ انضاف الموضوع"; }
  else if (a === "clone") {
    const r = await L.cloneChapter(env, body);
    await logActivity(uid, `📋 استنسخ فصل محاضرات التطبيق لمنهج ثاني (${r.lectures} محاضرة)`);
    notice = `📋 انستنسخ الفصل: ${r.lectures} محاضرة بفيديواتها ومرفقاتها. هسه بدّل رابط اللي تصوّرها جديدة`;
  } else need(["list", "env", "curriculum", "topic"].includes(a), "أمر غير معروف");
  const years = await L.curriculaList(env);
  const cid = String(body.curriculumId ?? "");
  const sid = String(body.subjectId ?? "");
  return {
    env, years, notice,
    tree: cid ? await L.curriculumTree(env, cid) : null,
    topic: sid ? await L.topicLectures(env, sid) : null,
  };
}
