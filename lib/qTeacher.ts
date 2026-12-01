// ❓ المدرس يجاوب السؤال العلمي من التطبيق (طلبه 2026-12-01: «إيه بالتطبيق»). صفحة «❓ الأسئلة» بلوحة التحكم:
// الأسئلة اللي تنتظر، يفتح السؤال يشوف كتابة الطالب وصورته وكل المحادثة، ويجاوب كتابة و/أو صورة و/أو فويس.
// الجواب يوصل للطالب بمحادثة التطبيق (والبوت) ويا «✅ فهمت» و«🔁 عندي استفسار» مثل جواب المجموعة بالضبط،
// وينكتب هم بموضوع السؤال بمجموعة التليگرام حتى المجموعة تبقى تشتغل وياها. الصلاحية نفسها: ❓ الأسئلة العلمية (q).
import { count, find, type Row } from "./db.ts";
import { groupId, isAdmin, qWhere, question, setQ, staffName, student } from "./data.ts";
import { authed, need } from "./webApi.ts";
import { fileToken } from "./webAuth.ts";
import { api, send, upload } from "./telegram.ts";
import { btn, esc, words } from "./util.ts";
import { noteQ, qThread, tgPhoto } from "./qThread.ts";
import { logActivity } from "./access.ts";
import { voiceOf } from "./directMsg.ts";

const PERM = "q";
const PHOTO_MAX = 10 * 1024 * 1024;

async function pageData(uid: number, show: string, openId = 0, notice = "") {
  const g = await groupId();
  const base = g && String(g).startsWith("-100") ? `https://t.me/c/${String(g).slice(4)}/` : null;
  const status = show === "answered" ? "answered" : "open";
  const qs = await find("questions", { status }, { order: [status === "open" ? "id" : "-id"], limit: 100 });
  const questions = await Promise.all(qs.map(async (q) => {
    const th = await qThread(Number(q.id));
    const last = th.at(-1);
    return {
      id: Number(q.id), name: words(String((await student(q.user_id))?.name ?? "—")).slice(0, 3).join(" "), where: await qWhere(q), created: String(q.created ?? ""),
      follow: status === "open" && th.some((e) => e.follow), photo: th.some((e) => e.who === "s" && e.photo), preview: String((th.find((e) => e.who === "s")?.text ?? "")).slice(0, 80), lastBy: last?.who ?? "s",
    };
  }));
  let open = null;
  if (openId) {
    const q = await question(openId);
    need(q, "السؤال غير موجود");
    const s = await student(q!.user_id);
    open = {
      id: Number(q!.id), status: String(q!.status), name: String(s?.name ?? "—"), phone: String(s?.phone1 ?? ""), curr: String(s?.curr ?? ""), grade: String(s?.grade ?? ""),
      where: await qWhere(q!), created: String(q!.created ?? ""), link: base && q!.thread_id ? `${base}${q!.thread_id}` : null, thread: await qThread(openId),
    };
  }
  return {
    group: !!g, show: status, counts: { open: await count("questions", { status: "open" }), answered: await count("questions", { status: "answered" }) },
    questions, open, fileToken: fileToken(uid), notice,
  };
}

/** صفحة «❓ الأسئلة»: list | open | done */
export async function questionsPage(body: Row) {
  const uid = await authed(body?.initData, PERM);
  const show = String(body.show ?? "open");
  const a = String(body.action ?? "list");
  if (a === "open") return await pageData(uid, show, Number(body.id));
  if (a === "done") {
    const q = await question(Number(body.id));
    need(q, "السؤال غير موجود");
    const { finishQuestion } = await import("./questions.ts");
    await finishQuestion(q!);
    await setQ(q!.id, { status: "closed" });
    return await pageData(uid, show, 0, `✅ خلص السؤال #${q!.id}، واختفى من القائمة. إذا الطالب استفسر يرجعلك`);
  }
  need(a === "list", "أمر غير معروف");
  return await pageData(uid, show);
}

/** المدرس دز جوابه من الصفحة: كتابة و/أو صورة و/أو فويس */
export async function questionsAnswer(form: FormData) {
  const uid = await authed(form.get("initData"), PERM);
  const q = await question(Number(form.get("id")));
  need(q, "السؤال غير موجود");
  const text = String(form.get("text") ?? "").trim().slice(0, 3500);
  const p = form.get("photo");
  const photo = p instanceof Blob && p.size ? p : null;
  need(!photo || photo.size <= PHOTO_MAX, "الصورة كبيرة هواية");
  const voice = voiceOf(form);
  need(text || photo || voice, "اكتب جوابك، لو صوّره، لو سجّل فويس");
  const s = await student(q!.user_id);
  const en = s?.curr === "إنجليزي";
  const to = Number(q!.user_id);
  const kb = JSON.stringify({ inline_keyboard: [[btn(en ? "✅ Understood" : "✅ فهمت", `qok:${q!.id}`), btn(en ? "🔁 I have a question" : "🔁 عندي استفسار", `qf:${q!.id}`)]] });
  const head = `💬 <b>${en ? "Answer to your question" : "جواب سؤالك"} #${q!.id}</b>\n📍 ${esc(await qWhere(q!, en))}`;
  const photoBuf = photo ? Buffer.from(await photo.arrayBuffer()) : null;
  const voiceBuf = voice ? Buffer.from(await voice.arrayBuffer()) : null;
  const vType = voice?.type || "audio/ogg";
  const vExt = /mp4|m4a|aac/.test(vType) ? "m4a" : /ogg/.test(vType) ? "ogg" : /mpeg|mp3/.test(vType) ? "mp3" : "webm";
  const vMethod = vExt === "webm" ? "sendDocument" : "sendVoice";
  const vField = vMethod === "sendVoice" ? "voice" : "document";

  // للطالب: العنوان، بعدين الصورة، بعدين الفويس، والكتابة تحت آخر واحد، والأزرار على آخر رسالة
  const caption = text ? esc(text) : "";
  await send(to, head);
  let res: unknown = null;
  if (photoBuf) res = await upload("sendPhoto", { chat_id: String(to), parse_mode: "HTML", ...(!voiceBuf && caption ? { caption } : {}), ...(!voiceBuf ? { reply_markup: kb } : {}) }, "photo", photoBuf, "answer.jpg", photo!.type || "image/jpeg");
  if (voiceBuf) res = await upload(vMethod, { chat_id: String(to), parse_mode: "HTML", ...(caption ? { caption } : {}), reply_markup: kb }, vField, voiceBuf, `voice.${vExt}`, vType);
  if (!photoBuf && !voiceBuf) res = await send(to, caption, { extra: { reply_markup: JSON.parse(kb) } });
  need(res, "ما وصل الجواب للطالب، جرب مرة ثانية");

  // نسخة بموضوع السؤال بالمجموعة (والصورة ترجع برقم ملف التليگرام حتى تنعرض بالصفحة)
  const by = await isAdmin(uid) ? "" : await staffName(uid);
  let groupPhoto = "";
  const g = await groupId();
  if (g && q!.thread_id) {
    const th = String(q!.thread_id);
    const note = `📱 <b>جواب من التطبيق${by ? ` (${esc(by)})` : ""}:</b>${caption ? `\n${caption}` : ""}`;
    if (photoBuf) groupPhoto = tgPhoto(await upload("sendPhoto", { chat_id: String(g), message_thread_id: th, parse_mode: "HTML", caption: note.slice(0, 1000) }, "photo", photoBuf, "answer.jpg", photo!.type || "image/jpeg"));
    else await api("sendMessage", { chat_id: g, message_thread_id: q!.thread_id, parse_mode: "HTML", text: note });
    if (voiceBuf) await upload(vMethod, { chat_id: String(g), message_thread_id: th }, vField, voiceBuf, `voice.${vExt}`, vType);
    if (q!.status === "open") {
      const { topicTitleDone } = await import("./questions.ts");
      await api("editForumTopic", { chat_id: g, message_thread_id: q!.thread_id, name: await topicTitleDone(q!) });
    }
  }
  await noteQ(q!.id, { who: "t", text, photo: groupPhoto, voice: !!voiceBuf, by, app: true });
  await setQ(q!.id, { status: "answered" });
  const what = [text && "كتابة", photoBuf && "صورة", voiceBuf && "فويس"].filter(Boolean).join(" و");
  await logActivity(to, `💬 وصله جواب سؤاله #${q!.id} (${what}) من التطبيق${by ? `، ${by}` : ""}`);
  return await pageData(uid, String(form.get("show") ?? "open"), q!.id, `✅ وصل جوابك لـ ${words(String(s?.name ?? "الطالب")).slice(0, 3).join(" ")}${to < 0 ? " (طالب تجربة، فوصلك إنت)" : ""}`);
}
