// الامتحانات: تنفتح بعد الشراء، مباشرة من المكتبة، أو برمز QR بوصل التوصيل لمن يوصل الطلب
import { LOCK_TEXT, examInProgress } from "./examLock.ts";
import { randomInt } from "node:crypto";
import { count, find, insert, insertIgnore, one, setSession, tx, update, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { BTN_EXAMS, STORE_URL, toLatinDigits } from "./config.ts";
import { noteFail, pendingCodes, tooManyFails } from "./data.ts";
import { chapterLabel, flowKb, mainKb, scanKb } from "./keyboards.ts";
import { firstRoundOnly } from "./orderRules.ts";
import { send, type Kb } from "./telegram.ts";
import { btn, esc, stamp } from "./util.ts";

const FAILS = "xfail";

/** الفصل اللي يفتحه المنتج، أو null. الدفاتر ورق، والامتحان الحضوري ينقدم بالمركز، فما يفتحون شي بالبوت */
export function examChapterOf(name: string | null | undefined) {
  const n = name ?? "";
  if (!n.includes("امتحانات") || n.includes("دفتر") || n.includes("حضوري")) return null;
  return chapterLabel(n)?.replace("الاول", "الأول") ?? null;
}
export function chaptersOf(items: Row[]) {
  return [...new Set(items.map((i) => examChapterOf(i.name)).filter((c): c is string => !!c))];
}
export async function grantExams(uid: number, chapters: string[], oid: number | null) {
  for (const ch of chapters) await insertIgnore("exam_access", { user_id: uid, chapter: ch }, { order_id: oid, created: stamp() });
}
const myChapters = async (uid: number) => (await find("exam_access", { user_id: uid }, { order: ["created", "chapter"] })).map((r) => r.chapter as string);

const chaptersText = (chapters: string[]) => chapters.map((c) => "• " + esc(c)).join("\n");

// ---------- البيع من المكتبة: تنفتح مباشرة
/** يرجع الفصول اللي انفتحت حتى البائع يشوفها */
export async function unlockFromSale(sid: number, items: Row[], oid: number) {
  const chapters = chaptersOf(items);
  if (!chapters.length) return chapters;
  await grantExams(sid, chapters, oid);
  // فصل تعويضي: صاحب البوت يوصله تنبيه حتى يتصل بالطالب
  await (await import("./makeup.ts")).notifyMakeupSale(oid);
  await send(sid, `🔓 <b>انفتحت امتحاناتك</b>\n${chaptersText(chapters)}\n\nاضغط «${BTN_EXAMS}» حتى تشوفها 👇`, { replyKb: await mainKb(sid) });
  return chapters;
}

// ---------- طلب التوصيل: رمز بالوصل
export async function createOrderCode(oid: number, items: Row[]) {
  const chapters = chaptersOf(items);
  // طلب المحاضرات هم إله كود بالوصل، حتى ملازمه تنفتح لمن يوصله الطلب
  if (!chapters.length && !items.some((i) => firstRoundOnly(i.name) && chapterLabel(i.name))) return null;
  // أرقام بس حتى ما يخربط بالكابيتال والسمول. الرمز يشتغل لصاحب الطلب فقط، والمحاولات محدودة
  const make = () => String(randomInt(100000, 1000000));
  let code = make();
  while (await one("order_codes", { code })) code = make();
  await insert("order_codes", { code, order_id: oid, chapters: JSON.stringify(chapters) });
  return code;
}
/** زر رسالة «تم إرسال طلبك إلى شركة التوصيل»، إذا الطلب بيه امتحانات */
export async function readyExtras(oid: number): Promise<{ text: string; kb?: Kb }> {
  const code = await one("order_codes", { order_id: oid, used_at: null });
  if (!code) return { text: "" };
  if (!JSON.parse(code.chapters || "[]").length) return {
    // طلب بلا امتحانات = محاضرات (طلب الملازم الورق بس ما إله كود). طلبه 2026-12-06: «ما طلبت ملزمة»، والزر «افتح الكاميرا»
    text: "\n\n🎬 <b>لمن يوصلك الطلب</b> اضغط الزر جوة، ووجه الكاميرا على الكود المطبوع بالوصل، وتنفتح محاضراتك.",
    kb: [[btn("📷 وصلني الطلب: افتح الكاميرا", `xs:${oid}`)]],
  };
  return {
    text: "\n\n📝 طلبك بيه امتحانات. <b>لمن يوصلك الطلب</b> اضغط الزر جوة، ووجه الكاميرا على الكود المطبوع بالوصل، وتنفتح امتحاناتك.",
    kb: [[btn("📷 وصلني الطلب: افتح الكاميرا", `xs:${oid}`)]],
  };
}
function normalCode(raw: string) {
  const c = toLatinDigits(raw).trim().toUpperCase().replace(/[\s-]/g, "").replace(/^QM/, "");
  return /^\d+$/.test(c) ? c : "QM-" + c;   // الوصولات القديمة بيها حروف
}
/** الرمز يشتغل بس لصاحب الطلب، وبعد ما يتجهز الطلب */
export async function redeemCode(chat: number, uid: number, raw: string) {
  if (await tooManyFails(FAILS, uid)) { await send(chat, "⚠️ حاولت هوايا برموز غلط. حاول بعد ساعة، أو تواصل ويا قصي العميري."); return; }
  const c = await one("order_codes", { code: normalCode(raw) });
  const ord = c && await one("orders", { id: c.order_id });
  const r: Row | null = ord ? { ...c!, user_id: ord.user_id, printed: ord.printed } : null;
  if (!r || r.user_id !== uid) {
    await noteFail(FAILS, uid);
    await send(chat, "⚠️ هذا الكود غلط، أو مو لطلبك. جرب مرة ثانية، أو اكتب الرمز المطبوع تحت الكود.");
    return;
  }
  if (r.printed === 2) { await setSession(uid, "", {}); await send(chat, "⚠️ هذا الطلب ملغي.", { replyKb: await mainKb(uid) }); return; }
  if (r.printed !== 1) { await send(chat, "⏳ طلبك لسه ما تجهز. جرب بعد ما يوصلك."); return; }
  await setSession(uid, "", {});
  const chapters: string[] = JSON.parse(r.chapters);
  if (r.used_at) {
    await send(chat, chapters.length ? "ℹ️ هذا الكود انستخدم قبل، وامتحاناته مفتوحة عندك." : "ℹ️ هذا الكود انستخدم قبل، ومحاضراتك مفتوحة عندك بـ«🛤 مساري».", { replyKb: await mainKb(uid) });
    if (chapters.length) await examsMenu(chat, uid);
    return;
  }
  await tx(async () => {
    await grantExams(uid, chapters, r.order_id);
    await update("order_codes", { code: r.code }, { used_at: stamp() });
  });
  // 🎬 محاضرات الطلب تنفتح بمشغل التطبيق من سيرفرنا (طلبه 2026-12-07)
  await (await import("./lectureGrant.ts")).grantAppLecturesSafe(uid);
  if (!chapters.length) {
    await logActivity(uid, `✅ استلم الطلب #${r.order_id} وفتح محاضراته برمز الوصل`);
    await send(chat, `✅ <b>تم استلام طلبك #${r.order_id}</b>\n\n` + "🔓 <b>انفتحت محاضراتك</b>\nتلگاها بـ«🛤 مساري».", { replyKb: await mainKb(uid) });
    return;
  }
  await logActivity(uid, `✅ استلم الطلب #${r.order_id} وفتح امتحانات ${chapters.join("، ")} برمز الوصل`);
  await send(chat, `✅ <b>تم استلام طلبك #${r.order_id}</b>\n\n🔓 <b>انفتحت امتحاناتك</b>\n${chaptersText(chapters)}`, { replyKb: await mainKb(uid) });
  await examsMenu(chat, uid);
}

// ---------- الطالب
export async function examsMenu(chat: number, uid: number) {
  if (await examInProgress(uid)) { await send(chat, LOCK_TEXT); return; }
  const chapters = await myChapters(uid), pend = await pendingCodes(uid);
  if (!chapters.length && !pend.length) { await send(chat, "ما عندك امتحانات مفتوحة بعد. تنفتح لمن تشتري امتحانات أي فصل من 🛒 المتجر أو من المكتبة."); return; }
  const kb: Kb = [...chapters.map((c, i) => [btn("📝 " + c, `xc:${i}`)]), ...pend.map((o) => [btn(`📷 وصلني الطلب #${o.id}: افتحه`, `xs:${o.id}`)])];
  await send(chat, chapters.length ? "<b>📝 امتحاناتك</b>\nاختر الفصل:" : "<b>📝 امتحاناتك</b>\nلمن يوصلك الطلب، اضغط الزر جوة 👇", { kb });
}
export async function examCb(chat: number, uid: number, d: string): Promise<string | null> {
  if (d === "xm") await examsMenu(chat, uid);
  else if (d.startsWith("xs:")) {
    const oid = Number(d.slice(3));
    const ord = await one("orders", { id: oid, user_id: uid });
    const c = ord && await one("order_codes", { order_id: oid });
    if (!c) return "الطلب غير موجود";
    const o = { printed: ord!.printed, used_at: c.used_at };
    if (o.used_at) {
      if (JSON.parse(c.chapters || "[]").length) await examsMenu(chat, uid);
      else await send(chat, "ℹ️ محاضراتك مفتوحة عندك بـ«🛤 مساري».");
      return null;
    }
    if (o.printed !== 1) return "طلبك لسه ما تجهز";
    await setSession(uid, "x:code", { oid });
    // 📱 طالب التطبيق: كاميرا التليگرام ما تشتغل بالتطبيق، فالزر يفتح «🧾 مشترياتي» وبيها «📷 افتح الكاميرا» (طلبه 2026-12-06)
    if (STORE_URL && (await (await import("./appChat.ts")).chatMode(chat)) === "app") {
      const { homeToken } = await import("./webAuth.ts");
      await send(chat, "📷 اضغط الزر جوة ووجه الكاميرا على الكود المطبوع بالوصل.\nأو اكتب هنا الرمز المطبوع تحت الكود، مثل <code>482917</code>:",
        { kb: [[{ text: "📷 افتح الكاميرا", web_app: { url: `${STORE_URL}/store/myorders?t=${encodeURIComponent(homeToken(uid))}` } }]], replyKb: flowKb() });
      return null;
    }
    await send(chat, (STORE_URL ?"📷 اضغط الزر جوة ووجه الكاميرا على الكود المطبوع بالوصل.\nأو " : "") + "اكتب هنا الرمز المطبوع تحت الكود، مثل <code>482917</code>:",
      { replyKb: STORE_URL ? scanKb(oid) : flowKb() });
  } else if (d.startsWith("xc:")) {
    const chapters = await myChapters(uid);
    const ch = chapters[Number(d.slice(3))];
    if (!ch) return "الفصل غير موجود";
    const n = await count("bank_exams", { chapter: ch });
    await send(chat, `📝 <b>${esc(ch)}</b>\nعدد الامتحانات: ${n}\nجدول امتحاناتك راح يطلع هنا.`, { kb: [[btn("⬅️ رجوع", "xm")]] });
  }
  return null;
}
