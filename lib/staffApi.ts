// صفحة المساعدين: الإضافة، الصلاحيات، الحساب والدفعات. للمدير بس
import { find, insert, kvGet, kvSet, one, put, remove, setSession, update, type Row } from "./db.ts";
import { ADMIN_IDS, PERMS, toLatinDigits } from "./config.ts";
import { setGraderView, setStudentView, staffAccount } from "./data.ts";
import { parseAmount } from "./office.ts";
import { mainKb } from "./keyboards.ts";
import { send } from "./telegram.ts";
import { money, stamp, todayStr } from "./util.ts";
import { authed, need } from "./webApi.ts";
import { allChapters, allTopics, card, graders, payAction, placeTree } from "./graderPay.ts";

const NAME_MAX = 60;
const nameOf = (raw: unknown) => {
  const t = String(raw ?? "").trim();
  need(t, "اكتب اسم المساعد");
  need(t.length <= NAME_MAX, "الاسم طويل، خليه أقصر");
  return t;
};
const amountOf = (raw: unknown) => {
  const a = parseAmount(String(raw ?? ""));
  need(a !== null && a >= 0, "اكتب مبلغ صحيح، مثل 10000000 أو 10 مليون");
  return a!;
};
/** «قبل ساعة»، «قبل 5 دقايق»... */
export function ago(at: string, now = stamp()) {
  const ms = (x: string) => new Date(x.slice(0, 16).replace(" ", "T") + ":00Z").getTime();
  const min = Math.max(0, Math.round((ms(now) - ms(at)) / 60000));
  if (min < 1) return "هسه";
  if (min < 60) return `قبل ${min} دقيقة`;
  const h = Math.floor(min / 60);
  if (h < 24) return `قبل ${h} ساعة`;
  return `قبل ${Math.floor(h / 24)} يوم`;
}
/** شغل كل مصحح: كم ورقة صحح اليوم (من الساعة 12 بالليل)، وشوكت آخر ورقة */
async function gradingWork() {
  const today = todayStr(), out = new Map<number, { today: number; last: string }>();
  for (const i of await find("sched_items")) {
    if (!i.grader_id || !i.graded_at) continue;
    const w = out.get(i.grader_id) ?? { today: 0, last: "" };
    if (String(i.graded_at).startsWith(today)) w.today++;
    if (String(i.graded_at) > w.last) w.last = String(i.graded_at);
    out.set(i.grader_id, w);
  }
  return out;
}
async function pageData() {
  const rows = await find("staff", {}, { order: ["name"] });
  const work = await gradingWork();
  const graderIds = new Set(await graders());
  const refundNotes = await (await import("./refunds.ts")).payNotes();
  return {
    chapters: await allChapters(), topics: await allTopics(), tree: await placeTree(),
    perms: Object.entries(PERMS).map(([key, label]) => ({ key, label })),
    staff: await Promise.all(rows.map(async (s) => ({
      id: s.user_id, name: s.name, perms: String(s.perms ?? "").split(",").filter(Boolean), door: !!await one("door_links", { user_id: s.user_id }),
      labelCenters: await (async () => { try { const j = JSON.parse((await kvGet(`label_centers_${s.user_id}`)) || "null"); return Array.isArray(j) && j.length ? j.map(Number) : null; } catch { return null; } })(),
      work: graderIds.has(s.user_id) || work.has(s.user_id) ? { today: work.get(s.user_id)?.today ?? 0, last: work.get(s.user_id)?.last ? ago(work.get(s.user_id)!.last) : "" } : null,
      account: await staffAccount(s.user_id),
      // محفظة التصحيح: اللي إله على التصحيح، تطلع برا جنب اسمه ويندفع بضغطة
      grade: graderIds.has(s.user_id) ? await card(s.user_id) : null,
      // ↩️ المبلغ اللي رجّعه لطالب (استرجاع فصل) يبين باسمه، مو دفعة عادية
      // ✋ اعتراضات أوراقه تروح لـ: self هو، owner قصي العميري بس، لو رقم مساعد ثاني
      objRoute: await (await import("./objections.ts")).objRoute(s.user_id),
      pays: (await find("staff_pay", { staff_id: s.user_id }, { order: ["-id"], limit: 8 })).map((p) => ({ id: p.id, amount: p.amount, created: p.created, note: refundNotes[String(p.id)] ?? "" })),
    }))),
  };
}
const liveStaff = async (id: number) => need(await one("staff", { user_id: id }), "المساعد غير موجود");

export async function staffAction(body: Row) {
  const me = await authed(body?.initData, "owner");
  const a = String(body.action ?? "");
  const id = Number(body.id);
  let notice = "";
  if (a === "add") {
    const nid = Number(toLatinDigits(String(body.id ?? "")).trim());
    need(Number.isSafeInteger(nid) && nid >= 10000, "رقم الحساب لازم أرقام بس. خلي المساعد يكتب /myid بالبوت");
    need(!ADMIN_IDS.includes(nid), "هذا حساب المدير");
    need(!await one("staff", { user_id: nid }), "هذا المساعد موجود");
    // ✍️ من صفحة المصححين: ينضاف مصحح (التصحيح والاعتراضات)
    await put("staff", { user_id: nid, name: nameOf(body.name), perms: body.grader ? "grade,objections" : "q" });
    await kvSet(`staff_since_${nid}`, stamp());
    await send(nid, "✅ تمت إضافتك مساعد بالبوت. اضغط الزر جوة 👇", { replyKb: await mainKb(nid) });
    notice = body.grader ? "✅ انضاف المصحح بصلاحية التصحيح والاعتراضات" : "✅ انضاف المساعد بصلاحية الأسئلة بس. لازم تضيفه هم لمجموعة الأسئلة";
  } else if (a === "viewAs") {
    // صاحب البوت يشوف اللوحة والبوت بصلاحيات هذا المساعد، لحد ما يدوس «↩️ ارجع لحسابي»
    await liveStaff(id);
    const s = await one("staff", { user_id: id });
    await setStudentView(me, false);
    await setGraderView(me, id);
    await setSession(me, "", {});
    await send(me, `👁 <b>صرت تشوف البوت مثل ${String(s?.name ?? id)}</b>، بصلاحياته بالضبط.
إذا غيرت صلاحياته، ارجع لحسابك وغيرها، وبعدها شوف مرة ثانية. ولمن تخلص، اضغط «↩️ ارجع لحسابي».`, { replyKb: await mainKb(me) });
    return { open: "admin" };
  } else if (a === "rename") {
    await liveStaff(id);
    await update("staff", { user_id: id }, { name: nameOf(body.name) });
  } else if (a === "perms") {
    await liveStaff(id);
    const list = Array.isArray(body.perms) ? (body.perms as unknown[]).map(String) : [];
    need(list.every((p) => p in PERMS), "صلاحية غير معروفة");
    await update("staff", { user_id: id }, { perms: [...new Set(list)].sort().join(",") });
    // 🏷 مراكز الليبل: null كل المراكز، وإلا اللي أشر عليهن
    if (body.labelCenters !== undefined) {
      const lc = Array.isArray(body.labelCenters) ? [...new Set((body.labelCenters as unknown[]).map(Number).filter((n) => Number.isInteger(n) && n > 0))] : [];
      if (Array.isArray(body.labelCenters)) need(lc.length, "أشّر مركز واحد على الأقل، لو اختار «كل المراكز»");
      await kvSet(`label_centers_${id}`, lc.length ? JSON.stringify(lc) : "");
    }
    // ✋ منو يرد على اعتراضات أوراقه (طلبه 2026-12-03): هو، لو مساعد ثاني، لو قصي العميري بس
    if (body.objRoute !== undefined) await (await import("./objections.ts")).setObjRoute(id, body.objRoute === "self" ? "" : body.objRoute);
    notice = "✅ انحفظت الصلاحيات";
  } else if (a === "del") {
    await liveStaff(id);
    // اسمه يبقى على أوراقه وحساباته، بس يختفي من القائمة (طلبه 2026-12-02: «يبقى اسمه يم انه صحح هاي الورقة»)
    const gone = await one("staff", { user_id: id });
    if (gone?.name) await kvSet(`former_staff_${id}`, String(gone.name));
    await remove("staff", { user_id: id });
    await (await import("./doorLink.ts")).revokeDoor(id);
    // يختفي زر اللوحة من عنده هسه، مو لحد ما يكتب /start
    await send(id, "ℹ️ انشال حسابك من المساعدين.", { replyKb: await mainKb(id) });
  } else if (a === "pay") {
    await liveStaff(id);
    const amt = amountOf(body.amount);
    need(amt > 0, "اكتب المبلغ");
    await insert("staff_pay", { staff_id: id, amount: amt, created: stamp() });
    await send(id, `✅ قصي العميري سجّل استلام <b>${money(amt)}</b> منك.\n🔴 باقي بذمتك: <b>${money((await staffAccount(id)).owed)}</b>`);
    notice = "✅ انسجلت الدفعة";
  } else if (a === "limit") {
    await liveStaff(id);
    await kvSet(`limit_${id}`, String(amountOf(body.amount)));
    notice = "✅ انحفظ الرصيد المسموح";
  } else if (a === "gradePay" || a === "gradeRate") {
    await liveStaff(id);
    notice = await payAction(me, { ...body, grader: id, action: a === "gradePay" ? "settle" : "setRate" });
  } else if (a === "report") {
    // 📊 تقرير المصححين بفترة
    return { ...await pageData(), report: await (await import("./gradersReport.ts")).gradersReport(body.from, body.to) };
  } else if (a === "addNoTg") {
    // مساعد ما عنده تليگرام: رقم جديد، وياخذ رابط دخول ورمز
    const door = await import("./doorLink.ts");
    const nid = await door.newStaffId();
    const name = nameOf(body.name);
    // يبدي بلا أي صلاحية (طلبه 2026-11-28: «شعلي بالأسئلة العلمية؟»): صاحب البوت يختارله صلاحياته
    await put("staff", { user_id: nid, name, perms: body.grader ? "grade,objections" : "" });
    await kvSet(`staff_since_${nid}`, stamp());
    const link = await door.makeDoor(nid, name);
    const QR = (await import("qrcode")).default;
    return { ...await pageData(), notice: "✅ انضاف المساعد بلا صلاحيات. افتح اسمه واختار صلاحياته، ودزله الرابط", door: { id: nid, name, link, qr: await QR.toDataURL(link, { margin: 1, width: 360 }) } };
  } else if (a === "doorMake" || a === "doorMine") {
    // رابط دخول بدون تليگرام: نفس الرابط الثابت إذا عنده، وجديد (يبطل القديم) بس بـ fresh. doorMine: لصاحب البوت نفسه
    const uid = a === "doorMine" ? me : id;
    if (a === "doorMake") await liveStaff(uid);
    const name = a === "doorMine" ? "صاحب البوت" : String((await one("staff", { user_id: uid }))?.name ?? "");
    const fresh = body.fresh === true;
    const link = await (await import("./doorLink.ts")).makeDoor(uid, name, fresh);
    const QR = (await import("qrcode")).default;
    return { ...await pageData(), notice: fresh ? "🔄 هذا رابط دخوله الجديد. الرابط القديم ما يشتغل بعد، ويطلب رمز جديد" : "🔗 هذا رابط دخوله الثابت. يبقى يشتغل على طول، لحد ما تدوس «🔄 رابط جديد» أو «⛔ أبطل»", door: { id: uid, name, link, qr: await QR.toDataURL(link, { margin: 1, width: 360 }) } };
  } else if (a === "doorRevoke") {
    await (await import("./doorLink.ts")).revokeDoor(id);
    notice = "⛔ انبطل رابط دخوله. ما يگدر يدخل بيه بعد";
  } else need(a === "list", "أمر غير معروف");
  return { ...await pageData(), notice };
}
