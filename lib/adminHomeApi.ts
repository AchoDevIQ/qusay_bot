// الصفحة الرئيسية للوحة التحكم: الأقسام حسب صلاحية كل واحد
import { stoppedCount } from "./checkpoints.ts";
import { birthdaysToday } from "./birthdays.ts";
import { POLL_PERM, openPolls } from "./polls.ts";
import { pendingGroups } from "./competition.ts";
import { count, find, setSession, sumOf, type Row } from "./db.ts";
import { ADMIN_IDS } from "./config.ts";
import { can, isAdmin, isRealStaff, isStaff, newOrdersCount, setGraderView, setStudentView, staffRow, viewedStaff, viewingAsGrader } from "./data.ts";
import { GRADER_TRY_TEXT, adminMenuFor } from "./admin.ts";
import { EXAM_PERM } from "./examBank.ts";
import { objectionsWaiting, waitingPapers } from "./gradeApi.ts";
import { mainKb } from "./keyboards.ts";
import { passRequestsCount } from "./passApi.ts";
import { send } from "./telegram.ts";
import { todayStr } from "./util.ts";
import { VIS_PERM, visRules } from "./studentVis.ts";
import { NOTICE_PERM } from "./notices.ts";
import { ensure, need } from "./webApi.ts";
import { verifyInitData } from "./webAuth.ts";

type Tile = { page: string; icon: string; title: string; note?: string; hot?: boolean };
const ADMIN_SEC = "⚙️ الإدارة";
const SECTIONS: [string, string[]][] = [
  // 🎓 الطلاب أول قسم (طلبه 2026-12-04: «أحتاجه أكثر»)
  ["🎓 الطلاب", ["students", "move", "guardlink", "questions", "qareview", "signups", "passwords", "announce", "visibility", "polls", "birthdays", "competition"]],
  ["📝 الامتحانات والتصحيح", ["grade", "graders", "gprep", "aireview", "gnotes", "objections", "leaves", "exams", "schedule", "aigrade", "qusay", "lectures", "path", "alarm", "checkpoints"]],
  ["📚 المحتوى", ["applectures", "booklets", "board", "curriculum", "content"]],
  ["🏫 الحضوري والمراكز", ["attend", "centers", "rent"]],
  ["🛒 المتجر والمكتبات", ["orders", "sales", "libs", "products", "fees", "online"]],
  [ADMIN_SEC, ["money", "staff", "hours", "guide", "features"]],
];
const openTiles = async () => Object.entries(await visRules()).filter(([k, r]) => k !== "voice" && r.mode !== "off").length;
async function homeData(uid: number) {
  const groups: { title: string; tiles: Tile[] }[] = [];
  const shop: Tile[] = [], people: Tile[] = [], setup: Tile[] = [];
  const orders = await can(uid, "orders"), company = await can(uid, "company");
  if (orders || company) {
    const n = orders ? await newOrdersCount() : 0;
    shop.push({ page: "orders", icon: "🖨", title: "طلبات التوصيل", note: !orders ? "حساب الشركة" : n ? `عندك ${n} طلب جديد` : "ماكو جديد", hot: n > 0 });
  }
  if (await can(uid, "sales")) {
    const sold = await find("orders", { printed: 3 }, { where: (o) => o.office_id === null && String(o.created).startsWith(todayStr()) });
    shop.push({ page: "sales", icon: "💵", title: "البيع المباشر", note: `اليوم: ${sold.length} بيعة` });
  }
  if (await can(uid, "products")) shop.push({ page: "products", icon: "🛒", title: "المنتجات والأقسام" });
  if (await can(uid, "fees")) shop.push({ page: "fees", icon: "🚚", title: "أسعار التوصيل" });
  if (await can(uid, "online")) shop.push({ page: "online", icon: "💻", title: "فصول إلكترونية فقط" });
  if (await can(uid, EXAM_PERM)) people.push({ page: "exams", icon: "📝", title: "الامتحانات" });
  // 📝 ملاحظات التصحيح لكل امتحان: كتابة، فويس، صورة بخطه، توصل للمصححين وتصحيح قصي ومؤمل (طلبه 2026-12-01)
  // 📖 نسخ الامتحانات الجاية وأجوبتها: للي عنده الصلاحية بس (طلبه 2026-12-01)
  if (await (await import("./gradePrep.ts")).canPrep(uid)) people.push({ page: "gprep", icon: "🗺", title: "خريطة الامتحان", note: "لكل مركز وفترة: النسخة وجوابها النموذجي" });
  if (await can(uid, EXAM_PERM)) people.push({ page: "gnotes", icon: "🗒", title: "ملاحظات التصحيح", note: "بعد كل امتحان: شنو يغلطون بيه، للمصححين والذكاء" });
  // صاحب البوت: كل الاعتراضات بمربع لحاله
  if (await isAdmin(uid)) { const o = await objectionsWaiting(uid); people.push({ page: "objections", icon: "✋", title: "الاعتراضات", note: o ? `${o} تنتظر رد` : "ماكو اعتراضات", hot: o > 0 }); }
  // 📋 كل ورقة ما تصححت (حتى الماسكها مصحح): تبقى تطلع لحد ما تتصحح (طلبه 2026-12-03)
  if (await isAdmin(uid)) {
    const left = (await find("sched_items", { status: "done" })).filter((p) => !p.graded_at && Number(p.user_id) > 0);
    const exams = new Set(left.map((p) => p.exam_id)).size;
    people.push({ page: "grade", icon: "📋", title: "أوراق ما تصححت", note: left.length ? `${left.length} ورقة بـ${exams} موضوع` : "كل الأوراق مصححة", hot: left.length > 0 });
  }
  if (await can(uid, "grade")) {
    const n = await waitingPapers(uid), o = await objectionsWaiting(uid);
    const note = [n ? `${n} ورقة تنتظر` : "", o ? `${o} اعتراض` : ""].filter(Boolean).join(" · ") || "ماكو أوراق";
    people.push({ page: "grade", icon: "✍️", title: "التصحيح", note, hot: n + o > 0 });
  }
  // الملازم والجواب الآلي: صاحب البوت بس
  if (await isAdmin(uid)) people.push({ page: "booklets", icon: "📚", title: "الملازم والجواب الآلي" });
  if (await isAdmin(uid)) people.push({ page: "aigrade", icon: "🤖", title: "نظام التصحيح AI", note: "المواضيع والخطوات والسجل" });
  // 🤖 مراجعة تصحيح الذكاء: أوراق كل مجموعة بصفحة وحدة. «⏳» إذا بيها درجات تنتظر موافقته
  if (await isAdmin(uid) || await can(uid, "aireview")) { const R = await import("./aiReview.ts"); const n = Object.keys(await R.heldMap()).length; const un = n ? await R.unsureHeldCount() : 0; const ink = (await (await import("./qusayGrade.ts")).inkWaitIds()).size; people.push({ page: "aireview", icon: "🗂", title: "مراجعة تصحيح الذكاء", note: n || ink ? [n ? `⏳ ${n} درجة تنتظرك${un ? ` · ⚠️ ${un} بيها ما متأكد` : ""}` : "", ink ? `✍️ ${ink} ورقة تنتظر خطك` : ""].filter(Boolean).join(" · ") : "أوراق كل مجموعة بصفحة وحدة", hot: n + ink > 0 }); }
  // 🔎 حلول الذكاء للأسئلة العلمية: يشوفها ويصلحها (طلبه 2026-11-23)
  if (await can(uid, "qareview")) { const { revList } = await import("./qaReview.ts"); const n = (await revList()).filter((x) => !x.state).length; people.push({ page: "qareview", icon: "🔎", title: "حلول الذكاء", note: n ? `${n} حل ما شفته` : "شفت كل الحلول", hot: n > 0 }); }
  // 💰 الصرفية بالمجمل وكل شي لحاله (طلبه 2026-11-23)
  // 🔁 نقل الطلاب من لوحة 1 (تطبيق صديقه) للوحتنا (2026-12-04)
  if (await isAdmin(uid)) people.push({ page: "move", icon: "🔁", title: "نقل الطلاب", note: "من لوحة 1 (التطبيق القديم) للوحتنا، ببلاش" });
  // 👨‍👧 كلام شريط «اربط ولي أمرك» بتطبيق الطالب، ورقمك وطريقة التواصل (طلبه 2026-12-04)
  if (await isAdmin(uid)) people.push({ page: "guardlink", icon: "👨‍👧", title: "ربط ولي الأمر", note: "الكلام اللي يطلع للطالب، ورقمك والطريقة" });
  // 📰 المقالات والأسئلة الشائعة (بدل صفحات صديقه، 2026-12-04)
  if (await can(uid, "content")) people.push({ page: "content", icon: "📰", title: "المقالات والأسئلة الشائعة", note: "تطلع بالتطبيق للطالب قبل ما يشتري" });
  // 💸 المصروفات: كل الفلوس بمكان واحد (طلبه 2026-12-03). الصرفية وإيجار المعاهد صارت جوه
  if (await can(uid, "expense") || await can(uid, "money")) people.push({ page: "money", icon: "💸", title: "المصروفات", note: await isAdmin(uid) ? "المصاريف، أجور المساعدين والتصحيح، الذكاء، الإيجار، والتقرير" : "سجّل مصروف" });
  // 📝 السبورة: يكتب ويشرح، ويدز شرحه لطلاب محاضرات الفصل (طلبه 2026-11-25)
  if (await can(uid, "board")) people.push({ page: "board", icon: "📝", title: "السبورة", note: "اكتب واشرح، ودز شرحك لطلاب المحاضرات" });
  // 🎬 محاضرات التطبيق (المناهج والمحاضرات والاستنساخ) من لوحتنا بدل لوحة صديقه (طلبه 2026-12-02)
  if (await can(uid, "applectures")) people.push({ page: "applectures", icon: "🎬", title: "محاضرات التطبيق", note: "الفصول والمواضيع والمحاضرات، والاستنساخ لسنة جديدة" });
  if (await can(uid, "qusay")) people.push({ page: "qusay", icon: "🧠", title: "تصحيح قصي", note: "مصححك الثاني الرخيص: جربه بالسر وقارن" });
  if (await can(uid, "competition")) { const n = await pendingGroups(); people.push({ page: "competition", icon: "🏆", title: "المنافسة", note: n ? `${n} مجموعة تنتظر موافقتك` : "المجاميع وترتيب المراكز", hot: n > 0 }); }
  // 🚪 طلعوا من الامتحان: بالتطبيق بدل التليگرام (طلبه 2026-11-28)
  if (await can(uid, "leave")) { const n = await (await import("./examLeaves.ts")).openLeaves(); people.push({ page: "leaves", icon: "🚪", title: "طلعوا من الامتحان", note: n ? `${n} ينتظرون` : "ماكو أحد", hot: n > 0 }); }
  if (await can(uid, "birthdays")) { const n = await birthdaysToday(); people.push({ page: "birthdays", icon: "🎂", title: "أعياد الميلاد", note: n ? `اليوم: ${n}` : "ماكو اليوم", hot: n > 0 }); }
  if (await can(uid, POLL_PERM)) { const n = await openPolls(); people.push({ page: "polls", icon: "🗳", title: "التصويت", note: n ? `${n} مفتوح هسه` : "سوي تصويت للطلاب" }); }
  if (await can(uid, "signups")) {
    const n = (await find("exam_access")).filter((r) => String(r.created ?? "").startsWith(todayStr())).length;
    people.push({ page: "signups", icon: "📊", title: "تسجيلات الفصول", note: `اليوم: ${n}` });
    // 🔔 من «لوحة التحكم» مال صديقه (طلبه 2026-12-03): «جداول تعويض معلقة» و«تعويض اليوم» ويا «يحتاجك هسه» و«اليوم»
    const w = await waitingCount();
    people.push({ page: "signups", icon: "⏳", title: "ما سووا جدولهم", note: w ? `${w} طالب ما رتبوا جدولهم أو تعويضهم` : "كلهم رتبوا جداولهم", hot: w > 0 });
    const today = todayStr();
    const mk = (await find("sched_items", {}, { where: (i) => i.kind === "catchup" && String(i.at ?? "").startsWith(today) && i.status !== "skipped" })).length;
    people.push({ page: "signups", icon: "📅", title: "تعويض اليوم", note: `اليوم: ${mk} امتحان تعويض` });
    // 🔁 اللي اشتروا فصل تعويضي وينتظرون جدول تعويض: بـ«يحتاجك هسه» بالرئيسية (طلبه 2026-12-05: «ليش ما تخليهم بالصفحة الرئيسية»)
    const late = (await (await import("./makeup.ts")).lateBuyers()).filter((b) => !b.done).length;
    people.push({ page: "signups#makeup", icon: "🔁", title: "ينتظرون جدول تعويض", note: late ? `${late} طالب اشترى فصل تعويضي` : "ماكو أحد", hot: late > 0 });
  }
  if (await can(uid, "schedule")) people.push({ page: "schedule", icon: "🗓", title: "جدول الامتحانات" });
  // 🚦 المساعد بصلاحية «الموقوفين بالسيطرة»: ورقة التعهد ومسحها والشهادات (صاحب البوت عنده مربعه تحت)
  if (!await isAdmin(uid) && await can(uid, "pledges")) {
    const n = await stoppedCount();
    people.push({ page: "checkpoints", icon: "🚦", title: "الموقوفين بالسيطرة", note: n ? `${n} موقوف: ورقة التعهد ومسحها` : "ورقة التعهد والشهادات", hot: n > 0 });
  }
  if (await can(uid, NOTICE_PERM)) people.push({ page: "announce", icon: "🔔", title: "إشعارات الطلاب", note: "مؤقت يختفي بعد القراءة، أو دائمي لحد ما تمسحه" });
  if (await can(uid, VIS_PERM)) { const n = await openTiles(); people.push({ page: "visibility", icon: "👁", title: "شنو يشوف الطالب بالبوت", note: n ? `${n} مربع مفتوح للطلاب` : "كل المربعات مخفية", hot: n > 0 }); }
  // 📷 نسوا جهازهم وأوراقهم بعدها ما انرفعت (طلبه 2026-12-05)
  // صلاحية لحالها «📷 أوراق تنتظر الرفع»، وقصي العميري يشوفها دايماً
  if (await can(uid, "paperwait")) { const n = (await (await import("./manualPaper.ts")).papersWaiting()).length; people.push({ page: "papers", icon: "📷", title: "أوراق تنتظر الرفع", note: n ? `${n} طالب نسى جهازه، ارفع أوراقه` : "ماكو أحد", hot: n > 0 }); }
  if (await can(uid, "students")) people.push({ page: "students", icon: "🎓", title: "الطلاب", note: `${await count("students")} مسجل` });
  if (!await can(uid, "attend") && await can(uid, "camup")) people.push({ page: "attend", icon: "📷", title: "تصوير أوراق الحضوري", note: "صور ورقة الطالب سؤال سؤال" });
  if (await can(uid, "attend")) people.push({ page: "attend", icon: "🎫", title: "الحضوري", note: "الحضور والطباعة والسكانر" });
  else if (!await can(uid, "camup") && await can(uid, "station")) people.push({ page: "attend", icon: "🖨", title: "طباعة الليبل", note: "رابط المحطة لمتصفح Bluefy" });
  if (await can(uid, "centers")) people.push({ page: "centers", icon: "🏫", title: "المراكز الامتحانية" });
  // الطلاب ما يگدرون يطلبون هسه، فالمربع يطلع بس إذا بقى طلب قديم. يرجع مع ربط التطبيق
  if (await can(uid, "students")) {
    const n = await passRequestsCount();
    if (n) people.push({ page: "passwords", icon: "🔑", title: "طلبات كلمة المرور", note: `${n} طلب`, hot: true });
  }
  if (await can(uid, "q")) {
    const n = await count("questions", { status: "open" });
    people.push({ page: "questions", icon: "❓", title: "الأسئلة", note: n ? `${n} تنتظر جواب، جاوبها من هنا` : "ماكو أسئلة تنتظر", hot: n > 0 });
  }
  if (await isAdmin(uid)) {
    const sold = await find("orders", { printed: 3 }, { where: (o) => o.office_id !== null && String(o.created).startsWith(todayStr()) });
    setup.push({ page: "libs", icon: "🏬", title: "المكتبات", note: `اليوم: ${sold.length} بيعة · ${sumOf(sold, "total").toLocaleString("en-US")}` },
      { page: "graders", icon: "✍️", title: "المصححين", note: "تقرير المصححين، وإضافتهم وحساباتهم" }, { page: "staff", icon: "👥", title: "المساعدين والصلاحيات" }, { page: "hours", icon: "⏰", title: "أوقات الأسئلة ومجموعتها" }, { page: "curriculum", icon: "📚", title: "الفصول والمواضيع" }, { page: "terms", icon: "📜", title: "شروط التسجيل" }, { page: "upload", icon: "📤", title: "رفع الفصول" }, { page: "comments", icon: "💬", title: "تعليقات الدرجات" }, { page: "stickers", icon: "🖼", title: "مكتبة الملصقات" });
    const stopped = await stoppedCount();
    people.push({ page: "lectures", icon: "📺", title: "محاضرات الامتحانات", note: "السكة: المحاضرات قبل كل امتحان" });
    people.push({ page: "alarm", icon: "⏰", title: "منبه الامتحانات", note: "يرن وحده بموبايل الطالب قبل كل امتحان وبوقته" });
    people.push({ page: "path", icon: "🛤", title: "مساري والسيطرة", note: "مسار كل فصل مثل الطالب، وعلى كل امتحان «＋ سيطرة الإيقاف والعبور» و«🚀 سيطرة تسريع»" });
    // السيطرة صارت جوه «مساري» (طلبه 2026-11-25): «＋ إنشاء سيطرة» تحت كل امتحان. المربع يبقى بس إذا أكو موقوفين
    people.push({ page: "checkpoints", icon: "🚦", title: "الموقوفين بالسيطرة", note: stopped ? `${stopped} موقوف: ورقة التعهد ومسحها` : "ورقة التعهد والشهادات", hot: stopped > 0 });
  }
  if (await isAdmin(uid)) setup.unshift({ page: "guide", icon: "📖", title: "دليل البوت", note: "شرح كل قسم، وترسله للمساعدين" });
  if (await isAdmin(uid)) setup.unshift({ page: "features", icon: "✨", title: "مميزات التطبيق", note: "كل شي يسويه التطبيق، حسب الشخص" });
  // الأقسام مرتبة (طلبه 2026-12-01، على فكرة لوحة صديقه): كل مربع بقسمه، واللي ما إله قسم يروح للإدارة
  const all = [...shop, ...people, ...setup];
  const used = new Set<string>();
  for (const [title, pages] of SECTIONS) {
    const tiles = pages.map((p) => all.find((t) => t.page === p && !used.has(t.page + t.title))).filter((t): t is Tile => !!t);
    tiles.forEach((t) => used.add(t.page + t.title));
    if (tiles.length) groups.push({ title, tiles });
  }
  const rest = all.filter((t) => !used.has(t.page + t.title));
  if (rest.length) { const adm = groups.find((g) => g.title === ADMIN_SEC); if (adm) adm.tiles.push(...rest); else groups.push({ title: ADMIN_SEC, tiles: rest }); }
  // يشوف مثل مساعد معين: اسمه يطلع بالشريط فوك
  const as = await viewedStaff(uid);
  const asName = as ? String((await staffRow(uid))?.name ?? "").replace(/^صاحب البوت \(يشوف مثل (.*)\)$/, "$1") : "";
  // 🕘 الدوام: المساعد اللي أجره شهري لو على الساعة يسجل بداية ونهاية
  const shift = await (await import("./wages.ts")).shiftState(uid);
  return { groups, owner: await isAdmin(uid), asGrader: await viewingAsGrader(uid), asStaff: asName, asStudent: await can(uid, "asstudent"), shift };
}

/** كم طالب اشترى امتحانات وما رتب جدوله أو تعويضه (يتحسب كل 10 دقايق، لأن يمر على كل الطلاب) */
async function waitingCount(): Promise<number> {
  const { kvGet, kvSet } = await import("./db.ts");
  try { const c = JSON.parse((await kvGet("attn_waiting")) ?? "null"); if (c && Date.now() - Number(c.at) < 10 * 60_000) return Number(c.n) || 0; } catch { /* يتحسب من جديد */ }
  const n = (await (await import("./noSchedule.ts")).waitingSchedule()).length;
  await kvSet("attn_waiting", JSON.stringify({ at: Date.now(), n }));
  return n;
}

export async function adminHomeAction(body: Row) {
  await ensure();
  const uid = verifyInitData(body?.initData);
  need(uid !== null, "هذا الرابط انتهى. اكتب /start بالبوت وافتح الصفحة من جديد", 401);
  // «↩️ ارجع لحسابي» من وضع الطالب: وهو طالب هسه ما ينحسب إداري، فالرجوع يمشي بالحساب الحقيقي
  need(await isStaff(uid!) || (body.action === "endStudent" && await isRealStaff(uid!)), "ما عندك صلاحية", 403);
  if (body.action === "asGrader" || body.action === "endGrader") {
    need(ADMIN_IDS.includes(uid!), "هذا لصاحب البوت بس", 403);
    const on = body.action === "asGrader";
    await setStudentView(uid!, false);
    await setGraderView(uid!, on);
    await setSession(uid!, "", {});
    await send(uid!, on ? GRADER_TRY_TEXT : "✅ رجعت لحسابك الإداري.", { replyKb: await mainKb(uid!) });
    const [t, kb] = await adminMenuFor(uid!);
    await send(uid!, t, { kb });
    return await homeData(uid!);
  }
  if (body.action === "endStudent") {
    await setStudentView(uid!, false);
    await setSession(uid!, "", {});
    await send(uid!, "✅ رجعت لحسابك الإداري.", { replyKb: await mainKb(uid!) }).catch(() => undefined);
    return await homeData(uid!);
  }
  if (body.action === "asStudent") {
    need(await can(uid!, "asstudent"), "ما عندك صلاحية «👁 شوف البوت كطالب»", 403);
    await setGraderView(uid!, false);
    // صاحب البوت بلا ملف طالب: ينسواله ملف تجربة مخفي حتى يسأل ويستلم الجواب بنفسه
    if (ADMIN_IDS.includes(uid!)) await (await import("./testChapters.ts")).ensureOwnerStudent(uid!);
    await setStudentView(uid!, true);
    await setSession(uid!, "", {});
    await send(uid!, "👁 <b>صرت تشوف البوت مثل الطالب.</b>\nكل الأزرار والرسائل مثله بالضبط. ولمن تخلص، اضغط زر الرجوع جوة.", { replyKb: await mainKb(uid!) });
    return { groups: [], closed: true };
  }
  if (body.action === "shiftIn" || body.action === "shiftOut") {
    const W = await import("./wages.ts");
    const notice = body.action === "shiftIn" ? await W.shiftIn(uid!) : await W.shiftOut(uid!);
    return { ...await homeData(uid!), notice };
  }
  need(body.action === "list", "أمر غير معروف");
  return await homeData(uid!);
}
