// الصفحة الرئيسية للطالب، وإرسال طلب المتجر للسيرفر مباشرة
import { checkDevice } from "./deviceLock.ts";
import { openFor } from "./polls.ts";
import { getSession, one, put, setSession, type Row } from "./db.ts";
import { canAsk, childrenOf, guardianCopy, guardianLink, guardianOf, guardianText, logActivity, needsGuardian } from "./access.ts";
import { allowUpdate } from "./bot.ts";
import { ADMIN_IDS, BTN_ME } from "./config.ts";
import { hasExamMenu, isRealStaff, setStudentView, student, viewingAsStudent } from "./data.ts";
import { sendProfileCard } from "./documents.ts";
import { examsMenu } from "./exams.ts";
import { adminPageLink, homeLink, mainKb, regLink, storeLink } from "./keyboards.ts";
import { issuePassword } from "./password.ts";
import { hasBooks } from "./notes.ts";
import { SCHED_FIRST, needsSchedule, scheduleChapters } from "./schedApi.ts";
import { askStart, myQuestions } from "./questions.ts";
import { onStoreOrder, saveStudent, showMe, studentFromForm } from "./student.ts";
import { api, send } from "./telegram.ts";
import { checkAnswers, loadTerms, termsRev } from "./terms.ts";
import { visibleTiles } from "./studentVis.ts";
import { stamp } from "./util.ts";
import { ensure, need } from "./webApi.ts";
import { isAppKey, verifyHomeToken } from "./webAuth.ts";

/** يسجل الطالب من الصفحة، ويرجع كلمة مروره ووين يروح بعد زر المتابعة */
async function registerFromPage(id: number, body: Row) {
  need(!await student(id), "معلوماتك محفوظة ومقفولة. لتغيير أي معلومة تواصل ويا قصي العميري.");
  need(body.rev === termsRev(await loadTerms()), "تعليمات التسجيل تغيرت. سكر الصفحة وافتح التسجيل من جديد.", 409);
  checkAnswers(await loadTerms(), body.answers);
  const { errs, r } = await studentFromForm(body.form ?? {}, false);
  need(!errs.length, errs.join("، "));
  need(r.gender, "اختار بنين لو بنات");
  need(r.birth, "اختار تاريخ ميلادك: اليوم والشهر والسنة");
  // الصفحة ما تعرف معرف تليجرام، وإذا ما وصلنا التسجيل يكمل بدونه
  const username = await api("getChat", { chat_id: id }).then((c: any) => c?.username ?? "").catch(() => "");
  const { state, data } = await getSession(id);
  const next = state.startsWith("r:") ? data.next : null;
  await saveStudent(id, username, r, null);
  const password = await issuePassword(id);
  await logActivity(id, "📝 سجل بالبوت");
  await setSession(id, "", {});
  // التسجيل انحفظ، فخطأ برسائل المحادثة ما يضيع كلمة المرور على الطالب
  try {
    await sendProfileCard(id, r, "✅ تم حفظ معلوماتك", `✅ <b>تم تسجيلك بنجاح</b>\nتگدر تشوف معلوماتك بأي وقت من زر «${BTN_ME}».`, await mainKb(id));
    if (next === "ask") await askStart(id, id);
  } catch (e) { console.error(e); }
  if (next === "ask") return { password, close: true };
  if (next === "shop") await setSession(id, "store", {});
  return { password, url: next === "shop" ? await storeLink(id) : homeLink(id) };
}

// كل مربعات/أيقونات الطالب اللي يگدر صاحب البوت يفتحها لو يسدها بتليگرام
const TILE_KEYS: string[] = ["shop", "ask", "myq", "me", "exams", "notes", "vote", "board", "path", "chat", "orders"];

/** 🏠 بيانات الرئيسية الجديدة (نفس رئيسية التطبيق): شاري لو لا، طلب ينتظر كوده، رسائل ما شافها،
 *  بطاقات «يهمك هسه» والعداد، وبطاقة الطالب (الاسم الكامل والتسلسل والصف) */
async function orbitInfo(id: number, s: Row) {
  const { ownedChapters } = await import("./notes.ts");
  const owns = (await ownedChapters(id).catch(() => [])).length > 0;
  const { codeWaiting } = await import("./appLink.ts");
  const { unreadChat } = await import("./appChat.ts");
  const { nowCards } = await import("./appNow.ts");
  const { serialsMap } = await import("./serials.ts");
  return {
    owns, codeWait: !owns && await codeWaiting(id).catch(() => false),
    chat: await unreadChat(id).catch(() => 0),
    now: await nowCards(id).catch((e) => { console.error("now cards", e); return []; }),
    full: String(s.name ?? "").trim(), serial: (await serialsMap())[String(id)] ?? null, grade: String(s.grade ?? ""),
  };
}

export async function homeAction(body: Row) {
  await ensure();
  const uid = verifyHomeToken(body?.token);
  need(uid !== null, "هذا الرابط قديم. اكتب /start بالبوت وافتح القائمة من جديد", 401);
  const id = uid!;
  need(allowUpdate(id), "ضغطت هوايا، انتظر شوية", 429);
  await checkDevice(id, body.device);
  const a = String(body.action ?? "");
  // 👁 «شوف كطالب»: يرجع مدرس (إداري) من الرئيسية نفسها، لأن لوحة التحكم تعتبره طالب لحد ما يرجع (طلبه 2026-12-01)
  if (a === "endStudent") {
    need(await isRealStaff(id) && await viewingAsStudent(id), "إنت مو بوضع الطالب", 403);
    await setStudentView(id, false);
    return { ok: true, close: false };
  }
  // البوت احتياط للتطبيق: المربع اللي ما فتحه صاحب البوت لهذا الطالب ما يشتغل (طلب المتجر يتبع المتجر)
  // من التطبيق كلشي مفتوح: الإخفاء لتليگرام بس
  const fromApp = typeof body.device === "string" && body.device.startsWith("app-") && isAppKey(id, body.device.slice(4));
  const shown = async () => (fromApp ? new Set<string>(TILE_KEYS) : await visibleTiles(id) as Set<string>);
  const tile = a === "order" || a === "stockWait" ? "shop" : a;
  if (TILE_KEYS.includes(tile)) need((await shown()).has(tile), "هذا القسم مو مفتوح هسه", 403);
  // سلّم أول امتحان وبعده ما ربط ولي أمره: كلشي مقفول لحد ما يربطه
  if (a === "ask" || a === "exams" || a === "notes") need(!await needsGuardian(id), "🔒 اربط ولي أمرك أول، من القائمة الرئيسية");
  // بنين لو بنات والصف ناقصات (طالب قديم): بطاقتها فوك بالرئيسية، وامتحاناتي ما يرتبها لحد ما يختار
  const { missingBasics, setBasics } = await import("./basics.ts");
  if (a === "setBasics") { await setBasics(id, body); return { ok: true }; }
  // اشترى امتحانات وما اختار أوقاته: ما ينفتح شي غير امتحاناتي
  if (["shop", "order", "ask", "myq", "me", "notes", "vote", "path", "chat", "orders"].includes(a)) need(!await needsSchedule(id), SCHED_FIRST, 409);
  // ولي الأمر ما استلم درجة من 3 أيام: المتجر والتصويت مقفولين (الدراسة لا)
  if (["shop", "order", "vote"].includes(a)) await (await import("./guardianLock.ts")).needNoOld(id);
  // 🔒 ولي الأمر ما استلم 3 درجات: كلشي مقفول غير الامتحانات (طلبه 2026-11-29) وصفحة ولي الأمر والقائمة نفسها
  if (!["list", "guardian", "guardInfo", "regInfo", "exams"].includes(a)) await (await import("./guardianLock.ts")).needStudyOpen(id);
  if (a === "list") {
    // صاحب البوت إله ملف طالب تجربة («👁 شوف كطالب»)، بس يطلع بس وهو يشوف كطالب. غيرها رئيسيته مثل قبل
    const s = ADMIN_IDS.includes(id) && !await viewingAsStudent(id) ? null : await student(id);
    if (!s) {
      // «👁 شوف كطالب»: صاحب البوت ولي أمر طالب تجربة، بس هسه يجرب مثل الطالب (طلبه 2026-11-24)
      const kids = await viewingAsStudent(id) ? [] : await childrenOf(id);
      if (kids.length) return { name: "", exams: false, ask: false, myq: false, children: await Promise.all(kids.map(async (k) => (await student(k.student_id))?.name ?? "—")) };
      return { name: "", exams: false, ask: true, myq: false, fresh: true, show: [...await shown()] };
    }
    const basics = missingBasics(s);
    // ورا أول امتحان: لازم يربط ولي أمره قبل كل شي
    const needLink = await needsGuardian(id);
    const needSched = await needsSchedule(id);
    return {
      // المربعات المفتوحة لهذا الطالب (البوت احتياط للتطبيق). قبل ما يختار أوقاته: امتحاناتي بس
      // 🏠 الرئيسية الجديدة تبين كل الأيقونات وتقفلها هي (قبل ما يختار أوقاته: الامتحانات بس مفتوحة)
      show: [...await shown()],
      needSched, basics,
      // من التطبيق: ولي الأمر يربط برمزه على هذا التلفون (صفحة «👨‍👧 ولي الأمر»)، مو برابط تليگرام
      appGuard: fromApp,
      // 🪪 كودي (طلبه 2026-11-29): زر صغير بالرئيسية يفتح كوده كبير للمكتبة (ولطالب الحضوري نفسه كود الحضور)
      code: await (await import("./inPerson.ts")).qrOf(id),
      // 🔒 ولي الأمر ما استلم 3 درجات: الرئيسية تطلّع مربع القفل (يشتغل هسه بلا نشر نسخة التطبيق)
      lock: await (async () => { const g = await import("./guardianLock.ts"); return await g.studyLocked(id) ? g.STUDY_LOCK : ""; })(),
      // «عبد» وحدها ما تصير نداء: عبد الله تبقى كلمتين
      viewAs: await viewingAsStudent(id) && await isRealStaff(id),
      name: String(s.name).split(" ").slice(0, String(s.name).startsWith("عبد ") ? 2 : 1).join(" "), exams: await hasExamMenu(id) || (await scheduleChapters(id)).length > 0, ask: await canAsk(id), myq: !!await one("questions", { user_id: id }), notes: await hasBooks(id), board: true, vote: (await openFor(id)).length,
      link: needLink ? await guardianLink(id) : null,
      // 🏠 الرئيسية الجديدة (نفس التطبيق، طلبه 2026-12-08): الأيقونات مقفولة لحد ما يشتري، العداد و«يهمك هسه»، وبطاقة الطالب
      ...(await orbitInfo(id, s)),
      // نفس رسالة المحادثة بالضبط، باسمه الكامل
      linkText: needLink ? guardianText(String(s.name).trim()) : null,
      linkCopy: needLink ? guardianCopy(String(s.name).trim(), await guardianLink(id)) : null,
    };
  }
  if (a === "regInfo") {
    const terms = await loadTerms();
    return { terms, rev: termsRev(terms), registered: !!await student(id) };
  }
  if (a === "register") return await registerFromPage(id, body);
  // 👨‍👧 أيقونة «ولي الأمر» بالبوت: مربوط لو لا، ورابط الربط بالتليگرام
  if (a === "guardInfo") {
    const s = await student(id);
    need(s, "سجل معلوماتك أول");
    if (await guardianOf(id)) return { linked: true };
    const link = await guardianLink(id);
    return { linked: false, link, text: guardianText(String(s!.name).trim()), copy: guardianCopy(String(s!.name).trim(), link) };
  }
  if (a === "shop") {
    if (!await student(id)) {
      await setSession(id, "r:form", { next: "shop", edit: false });
      return { url: await regLink(id) };
    }
    await setSession(id, "store", {});
    await logActivity(id, "🛒 فتح المتجر");
    return { url: await storeLink(id) };
  }
  if (a === "stockWait") {
    // «🔔 بلّغني لما يتوفر» من المتجر
    const s = await student(id);
    need(s, "سجل معلوماتك أول");
    const ok = await (await import("./stock.ts")).waitFor(id, Number(body.pid), s!.curr);
    return { notice: ok ? "🔔 تمام، أول ما يتوفر يوصلك خبر" : "✅ هذا متوفر هسه، تگدر تطلبه" };
  }
  if (a === "order") {
    need(body.order && typeof body.order === "object", "الطلب ناقص");
    // الردود توصل بالمحادثة مثل كل طلب، والصفحة تتسكر
    const oid = await onStoreOrder(id, id, JSON.stringify(body.order), { username: (await student(id))?.username ?? "" });
    // ✅ انحفظ: الصفحة تطلع «تم استلام طلبك» مالتنا (طلبه 2026-12-06)، وإلا الرد (غلط، أسعار تغيرت) بالمحادثة
    return oid ? { oid } : { close: true };
  }
  if (a === "pass") {
    // الطلب ينتظر الإدارة، وتكراره ما يسوي طلب ثاني
    if (!await student(id)) {
      await setSession(id, "r:form", { next: null, edit: false });
      return { url: await regLink(id) };
    }
    await put("pass_requests", { user_id: id, created: stamp() });
    await send(id, "✅ وصل طلبك. راح توصلك كلمة المرور الجديدة هنا برسائلك لمن توافق الإدارة.");
    return { close: true };
  }
  // غير المسجل: كل المربعات تفتح التسجيل، بدون رسائل
  if (!await student(id)) {
    await setSession(id, "r:form", { next: a === "ask" ? "ask" : null, edit: false });
    return { url: await regLink(id) };
  }
  if (a === "exams" && (await scheduleChapters(id)).length) {
    await logActivity(id, "📝 فتح امتحاناتي");
    return { url: adminPageLink("myexams", id) };
  }
  if (a === "notes") return { url: adminPageLink("notes", id) };
  // 🏠 أيقونات الرئيسية الجديدة: نفس صفحات التطبيق
  const PAGES: Record<string, [string, string]> = { path: ["path", "🛤 فتح مساري"], chat: ["chat", "📬 فتح رسائلي"], orders: ["myorders", "🧾 فتح مشترياتي"], me: ["myinfo", "👤 فتح معلوماتي"], inbox: ["inbox", "🔔 فتح الإشعارات"] };
  if (PAGES[a]) { await logActivity(id, PAGES[a][1]); return { url: adminPageLink(PAGES[a][0], id) }; }
  // 📝 السبورة: نفس سبورة الأستاذ، وشروحاته اللي دزها توصل هنا (طلبه 2026-11-25)
  if (a === "board") { await logActivity(id, "📝 فتح السبورة"); return { url: adminPageLink("board", id) }; }
  // ❓ سؤال علمي: صفحة بشكل الأستاذ (طلبه 2026-11-24). اللي بعده ما مسجل، يسجل بالبوت أول مثل قبل
  if (a === "ask" && await student(id)) { await setSession(id, "", {}); await logActivity(id, "❓ فتح سؤال علمي"); return { url: adminPageLink("ask", id) }; }
  if (a === "vote") {
    // صفحة «🗳 التصويت»: نفسها بالتطبيق والبوت، يصوت منها
    await logActivity(id, "🗳 فتح التصويت");
    return { url: adminPageLink("vote", id) };
  }
  if (a === "ask") {
    await setSession(id, "", {});
    await askStart(id, id);
  } else if (a === "myq") await myQuestions(id, id);
  else if (a === "me") await showMe(id, id);
  else if (a === "exams") await examsMenu(id, id);
  else need(false, "أمر غير معروف");
  await logActivity(id, { ask: "❓ فتح سؤال علمي", myq: "📂 فتح أسئلتي", me: "👤 فتح معلوماتي", exams: "📝 فتح امتحاناتي" }[a] ?? a);
  return { close: true };
}
