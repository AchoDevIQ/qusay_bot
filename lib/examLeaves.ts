// 🚪 صفحة «طلعوا من الامتحان» (طلبه 2026-11-28: «ليش توصلني على التليگرام؟ بالتطبيق أحسن»):
// كل طالب طلع برا صفحة الامتحان وهو يمتحن يصير سطر. «✅ تم» ينزله لورا (لحد ما تفرغ الصفحة)،
// و«📩 رسالة» يدزله رسالة كتابة لو صوت. تشوفها إنت، واللي عنده صلاحية «🚪 تنبيه: الطالب طلع من صفحة الامتحان».
// إذا طلع مرة ثانية بنفس الامتحان يرجع فوگ.
import { find, one, put, update, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { authed, need } from "./webApi.ts";
import { esc, nowIQ, stamp } from "./util.ts";
import { sexOf } from "./seats.ts";

export const LEAVE_PERM = "leave";

/** الطالب طلع (left) لو رجع (back، ويا كم ثانية غاب) */
export async function recordLeave(it: Row, phase: "left" | "back", secs: number, info: { name: string; exam: string; ipad: boolean; center: string }) {
  const old = await one("exam_leaves", { item_id: it.id });
  if (phase === "back") {
    if (old) await update("exam_leaves", { item_id: it.id }, { away_secs: (Number(old.away_secs) || 0) + Math.max(0, Math.round(secs)) });
    return;
  }
  const now = stamp();
  await put("exam_leaves", {
    item_id: it.id, user_id: it.user_id, name: info.name, exam: info.exam, ipad: info.ipad ? 1 : 0, center: info.center,
    first_at: old?.first_at ?? now, last_at: now, n: (Number(old?.n) || 0) + 1, away_secs: Number(old?.away_secs) || 0, msgs: Number(old?.msgs) || 0,
    // طلع مرة ثانية: يرجع فوگ حتى لو چان «تم»
    done_at: null, done_by: null,
  });
}

/** ❓ السؤال الآلي (طلبه 2026-12-05: «ليش ما ندز رسالة ليش طلعت من الامتحان؟ رد آلي كأنما… حتى يدرون إنه أنا تابعتهم»):
 *  كل مرة يطلع الطالب من امتحانه توصله رسالة باسم قصي العميري تسأله، للولد «طلعت» وللبنية «طلعتي».
 *  «إذا طلع أكثر من مرة، كل مرة توصل الرسالة» (نفس اليوم). الطلعات المتلاحقة بنفس الدقيقة ما تتكرر، مثل تنبيه ولي الأمر.
 *  الطالب ما يدري إنها آلية: توصله باسم قصي العميري، وكلمة «آلي» ما تنكتب بأي مكان */
export const whyQuestion = (gender: unknown) => (sexOf({ gender }) === "g" ? "ليش طلعتي من الامتحان؟" : "ليش طلعت من الامتحان؟");
export async function askWhy(it: Row, exam: string) {
  const r = await one("exam_leaves", { item_id: it.id });
  if (!r) return false;
  const uid = Number(it.user_id);
  if (!Number(r.asked)) await update("exam_leaves", { item_id: it.id }, { asked: 1 });
  const q = whyQuestion((await one("students", { user_id: uid }))?.gender);
  try {
    await (await import("./directMsg.ts")).deliverMsg(uid, `📩 <b>رسالة من قصي العميري</b>\nبخصوص امتحان: ${esc(exam)}\n\n${q}`, null);
  } catch (e) { console.error("leave ask", uid, e); }
  return true;
}

/** ✅ الطالب رد على رسالة الخروج (الآلية أو اللي كتبتها إنت): يوصله «وصل ردك» بدل رسالة الترحيب.
 *  بس إذا رسالتك وصلته بمحادثة التطبيق بآخر يومين، لأن رده ينحفظ هناك ويطلع إلك بصفحة «🚪» */
export const LEAVE_ACK = "✅ وصل ردك لقصي العميري.";
const isLeaveMsg = (m: Row) => m.dir === "out" && !m.del && String(m.text ?? "").includes("رسالة من قصي العميري") && String(m.text ?? "").includes("بخصوص امتحان");
const twoDaysAgo = () => stamp(new Date(nowIQ().getTime() - 48 * 3600 * 1000));
/** ✍️ أكو سؤال «ليش طلعت» بعده بلا جواب؟ (من رسائل محادثته). بيه تنفتح خانة الكتابة للطالب، وأول ما يرد تنسد (طلبه 2026-12-05:
 *  «بس من نقول ليش طلعت تنفتح له، اكتب لنا السبب، وسد المحادثة عنه») */
export function leavePending(msgs: Row[]) {
  const since = twoDaysAgo();
  const asked = msgs.filter((m) => isLeaveMsg(m) && String(m.created ?? "") >= since).reduce((mx, m) => Math.max(mx, Number(m.id)), 0);
  return !!asked && !msgs.some((m) => m.dir === "in" && !m.del && Number(m.id) > asked);
}
export async function leaveAck(uid: number): Promise<string | null> {
  const since = twoDaysAgo();
  const asked = (await find("app_msgs", { uid })).some((m) => isLeaveMsg(m) && String(m.created ?? "") >= since);
  return asked ? LEAVE_ACK : null;
}

/** كم طالب ينتظر (للوحة التحكم) */
export const openLeaves = async () => (await find("exam_leaves")).filter((r) => !r.done_at).length;

/** 💬 رد الطالب على رسالتك (طلبه 2026-12-05: «الطالب رجع جاوبني، وين ألگى الجواب؟»): اللي كتبه بمحادثة التطبيق
 *  بعد أول رسالة دزيتها له بخصوص هذا الامتحان. آخر 5، والصوت والصورة ينكتب إنهن وصلن */
export type LeaveReply = { at: string; text: string; media: string[] };
async function repliesOf(r: Row): Promise<LeaveReply[]> {
  if (!Number(r.msgs) && !Number(r.asked)) return [];
  const all = (await find("app_msgs", { uid: Number(r.user_id) })).filter((m) => !m.del).sort((a, b) => Number(a.id) - Number(b.id));
  const sent = all.find((m) => m.dir === "out" && String(m.created ?? "") >= String(r.first_at ?? "") && String(m.text ?? "").includes("بخصوص امتحان"));
  if (!sent) return [];
  const kinds = (m: Row) => { try { return (JSON.parse(String(m.media ?? "[]")) as { t?: string }[]).map((x) => (x.t === "photo" ? "🖼 صورة" : x.t === "voice" || x.t === "audio" ? "🎤 صوت" : "📎 ملف")); } catch { return []; } };
  return all.filter((m) => m.dir === "in" && Number(m.id) > Number(sent.id)).slice(-5).map((m) => ({ at: String(m.created ?? ""), text: String(m.text ?? "").slice(0, 500), media: kinds(m) }));
}

async function view(notice = "") {
  const rows = await find("exam_leaves");
  const replies = new Map<number, LeaveReply[]>();
  for (const r of rows) if (Number(r.msgs) || Number(r.asked)) replies.set(Number(r.item_id), await repliesOf(r));
  const pick = (r: Row) => ({ replies: replies.get(Number(r.item_id)) ?? [], item: r.item_id as number, name: String(r.name ?? ""), exam: String(r.exam ?? ""), ipad: !!r.ipad, center: String(r.center ?? ""), first: String(r.first_at ?? ""), last: String(r.last_at ?? ""), n: Number(r.n) || 0, away: Number(r.away_secs) || 0, msgs: Number(r.msgs) || 0, asked: !!Number(r.asked), done: String(r.done_at ?? "") });
  const open = rows.filter((r) => !r.done_at).sort((a, b) => String(b.last_at).localeCompare(String(a.last_at))).map(pick);
  const done = rows.filter((r) => r.done_at).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at))).slice(0, 60).map(pick);
  return { open, done, notice };
}

export async function leavesAction(body: Row) {
  const uid = await authed(body?.initData, LEAVE_PERM);
  const a = String(body.action ?? "list");
  if (a === "done" || a === "undo") {
    const r = await one("exam_leaves", { item_id: Number(body.item) });
    need(r, "هذا السطر غير موجود", 404);
    await update("exam_leaves", { item_id: r!.item_id }, a === "done" ? { done_at: stamp(), done_by: uid } : { done_at: null, done_by: null });
    return await view(a === "done" ? `✅ ${r!.name}: نزل لورا` : `↩️ ${r!.name}: رجع فوگ`);
  }
  need(a === "list", "أمر غير معروف");
  return await view();
}

/** 📩 رسالة للطالب اللي طلع (كتابة لو صوت) */
export async function leavesUpload(form: FormData) {
  await authed(form.get("initData"), LEAVE_PERM);
  need(form.get("action") === "message", "أمر غير معروف");
  const r = await one("exam_leaves", { item_id: Number(form.get("item")) });
  need(r, "هذا السطر غير موجود", 404);
  const { deliverMsg, voiceOf } = await import("./directMsg.ts");
  const text = String(form.get("text") ?? "").trim().slice(0, 3000);
  const voice = voiceOf(form);
  need(text || voice, "اكتب رسالة أو سجل صوت");
  const caption = `📩 <b>رسالة من قصي العميري</b>\nبخصوص امتحان: ${esc(String(r!.exam ?? ""))}${text ? `\n\n${esc(text)}` : ""}`;
  await deliverMsg(Number(r!.user_id), caption, voice);
  await logActivity(Number(r!.user_id), `📩 وصلته رسالة بخصوص طلعته من امتحان ${r!.exam ?? ""}`);
  await update("exam_leaves", { item_id: r!.item_id }, { msgs: (Number(r!.msgs) || 0) + 1 });
  return await view(Number(r!.user_id) < 0 ? `🧪 ${r!.name} طالب تجربة: الرسالة ما توصل لأحد، بس انحسبت` : `✅ وصلت الرسالة إلى ${r!.name}`);
}
