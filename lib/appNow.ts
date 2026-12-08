// «يهمك هسه» (طلب الأستاذ 2026-11-17، بدل إعلانات التطبيق القديمة): بالرئيسية شريط بطاقات جنب بعض يسحبها الطالب،
// البوت يختار وحده الأهم إله هسه، كل بطاقة تودّيه لمكانها:
//   ١. امتحان مفتوح هسه  ٢. امتحاناته اليوم وباچر (إذا عنده امتحانين، مثلاً تعويض الفصل الأول والثالث، بطاقتين جنب بعض)
//   ٣. إشعارات ما قراها (تطلع هنا، وما يحتاج يفوت للإشعارات)  ٤. درجة طلعت بآخر يومين  ٥. طلب بعده يتجهز
//   ٦. إذا ماكو شي من فوك: امتحانه الجاي
import { find, one, type Row } from "./db.ts";
import { student } from "./data.ts";
import { roomState } from "./examRoom.ts";
import { plain } from "./appPush.ts";
import { schedSettings } from "./schedApi.ts";
import { addDays, ampm, prettyDay } from "./scheduleRules.ts";
import { stamp, todayStr } from "./util.ts";
import { paperWaits } from "./guardianLock.ts";

// atMs: وقت الامتحان (ملي ثانية) للامتحان اللي بعده ما بدا، حتى التطبيق يطلع عداد «باقي على امتحانك» بالثانية (طلبه 2026-12-06)
export type NowCard = { kind: "exam" | "vote" | "notice" | "grade" | "order" | "next"; title: string; text: string; go: "exams" | "inbox" | "orders"; hot?: boolean; id?: number; atMs?: number; exam?: string; day?: string };
/** «2026-12-08 16:00» بتوقيت بغداد → ملي ثانية */
export const atMs = (at: string) => Date.parse(`${at.replace(" ", "T").slice(0, 16)}:00+03:00`) || undefined;
const MAX = 8;

export async function nowCards(uid: number, now = stamp()): Promise<NowCard[]> {
  const s = await schedSettings();
  const today = now.slice(0, 10) || todayStr(), tomorrow = addDays(today, 1);
  const st = await student(uid);
  const inPerson = st?.exam === "حضوري";
  const ip = await import("./inPerson.ts");
  const byPhone = inPerson && await ip.phoneExam(uid);
  // 📱 امتحان «جيبوا أجهزتكم» لمركزه (مو طالب الآيباد ولا المركز المفتوحله التصوير من البيت)
  const dcfg = inPerson && !byPhone && !await ip.ipadExam(uid) && !await ip.photosAllowed(uid) ? await ip.deviceCfg() : {};
  const exams = new Map((await find("bank_exams")).map((e) => [e.id as number, e]));
  const items = (await find("sched_items", { user_id: uid })).filter((i) => i.kind !== "optional" && i.notified !== "test" && i.status !== "skipped")
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const title = (i: Row) => String(exams.get(i.exam_id)?.title ?? "امتحان");
  const where = (i: Row) => (i.kind === "catchup" ? (i.catch_place === "ipad" ? "تعويض حضوري بمركزك بالآيباد" : "تعويض إلكتروني") : i.catch_place === "online" ? "إلكتروني من بيتك" : i.catch_place === "ipad" ? "بمركزك بالآيباد" : i.catch_place === "phone" ? "بمركزك بتلفونك" : inPerson ? (byPhone || ip.deviceOn(dcfg, i.exam_id, st?.center_id) ? "بمركزك، جيب تلفونك وياك: أسئلتك تنفتح بيه من يسجلون حضورك" : "بمركزك") : "إلكتروني");
  // 📱 يمتحن بجهازه بالمركز («جيبوا أجهزتكم» أو جدوله الخاص): ملاحظة بين قوسين يم اسم الامتحان (طلبه 2026-12-08)
  const bring = (i: Row) => inPerson && i.kind !== "catchup" && i.catch_place !== "online" && i.catch_place !== "ipad" && (i.catch_place === "phone" || byPhone || ip.deviceOn(dcfg, i.exam_id, st?.center_id)) ? " (📱 جيب جهازك وياك)" : "";
  const when = (at: string) => `${at.slice(0, 10) === today ? "اليوم" : at.slice(0, 10) === tomorrow ? "غداً إن شاء الله" : prettyDay(at.slice(0, 10))} الساعة ${ampm(at.slice(11, 16))}`;
  const out: NowCard[] = [];
  // 🔑 طلب توصيل انرسل وكوده بعده ما تفعّل: أول بطاقة، تودي لـ«🧾 مشترياتي» وبيها «📷 افتح الكاميرا» (طلبه 2026-12-06: «يطلع على السطح»)
  for (const o of (await find("orders", { user_id: uid, printed: 1 })).filter((x) => String(x.created ?? "") >= addDays(today, -60))) {
    if (await one("order_codes", { order_id: o.id, used_at: null })) out.push({ kind: "order", id: Number(o.id), hot: true, title: "🔑 وصلك طلبك؟ فعّل الكود", text: `طلب رقم ${o.id}: دوس هنا ← «📷 افتح الكاميرا» على الكود اللي بالوصل`, go: "orders" });
  }
  // ١. مفتوح هسه
  for (const i of items) {
    if (i.status === "done" || i.graded_at) continue;
    if (roomState(i, s, now) !== "open") continue;
    const center = where(i).includes("مركزك");
    out.push({ kind: "exam", hot: true, id: Number(i.id), title: `📝 ${title(i)}`, text: center ? "امتحانك هسه بمركزك" : "امتحانك مفتوح هسه، ادخل", go: "exams" });
  }
  // ٢. اليوم وباچر
  for (const i of items) {
    const at = String(i.at ?? "");
    if (i.status !== "waiting" || at <= now || at.slice(0, 10) > tomorrow) continue;
    out.push({ kind: "exam", hot: true, id: Number(i.id), title: `📝 ${title(i)}`, text: `${when(at)} · ${where(i)}`, go: "exams", atMs: atMs(at), exam: title(i) + bring(i), day: `${prettyDay(at.slice(0, 10))} · ${ampm(at.slice(11, 16))}` });
  }
  // تصويت ينتظر صوته: التطبيق يفتح «الإشعارات» (صفحتنا)، وفوكها زر التصويت. ما يحتاج تحديث للتطبيق
  const { openFor } = await import("./polls.ts");
  for (const p of (await openFor(uid)).slice(0, 2)) out.push({ kind: "vote", id: p.id, hot: true, title: "🗳 تصويت ينتظر صوتك", text: plain(p.question, 120), go: "inbox" });
  // ٣. إشعارات ما قراها
  const { myNotices } = await import("./notices.ts");
  for (const n of (await myNotices(uid)).filter((x) => !x.read).slice(0, 3)) out.push({ kind: "notice", id: n.id, title: n.kind === "keep" ? "📌 إشعار" : "🔔 إشعار جديد", text: plain(n.text, 120), go: "inbox" });
  // ٤. درجة طلعت بآخر يومين
  const since = `${addDays(today, -2)} ${now.slice(11, 16)}`;
  for (const i of items.filter((x) => x.graded_at && String(x.graded_at) >= since).reverse().slice(0, 2)) {
    const waits = await paperWaits(uid, Number(i.id));
    out.push({ kind: "grade", id: Number(i.id), title: "✅ طلعت درجتك", text: waits ? `${title(i)}: توصلك أول ما ولي أمرك يستلمها` : `${title(i)}: ${Number(i.total) || 0} من 100`, go: "exams" });
  }
  // ٥. طلب بعده يتجهز
  for (const o of (await find("orders", { user_id: uid })).filter((x) => !Number(x.printed) && String(x.created ?? "") >= addDays(today, -30))) {
    out.push({ kind: "order", id: Number(o.id), title: "⏳ طلبك يتجهز", text: `طلب رقم ${o.id}، تگدر تشوفه بـ«🧾 مشترياتي»`, go: "orders" });
  }
  // ٦. ماكو شي: امتحانه الجاي
  if (!out.some((c) => c.kind === "exam")) {
    const next = items.find((i) => i.status === "waiting" && String(i.at ?? "") > now);
    if (next) out.push({ kind: "next", id: Number(next.id), hot: true, title: "📅 امتحانك الجاي", text: `${title(next)} · ${when(String(next.at))} · ${where(next)}`, go: "exams", atMs: atMs(String(next.at)), exam: title(next) + bring(next), day: `${prettyDay(String(next.at).slice(0, 10))} · ${ampm(String(next.at).slice(11, 16))}` });
  }
  return out.slice(0, MAX);
}
