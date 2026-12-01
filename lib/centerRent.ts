// المراكز (المعاهد): لكل معهد مستلمين للتقارير (تليگرام واحد أو أكثر، وواتساب واحد أو أكثر)، وسعر إيجار لكل طالب بالشهر.
// 📋 التقرير اليومي (طلبه 2026-12-01): مرة وحدة باليوم، من يخلص آخر جروب (وقته + مدة الامتحان، مثلاً 5:00 + ساعة ونص = 6:30)،
//    بي الحاضرين بس (بلا غياب)، PDF يوصل وحده لكل المستلمين، وصاحب البوت يوصله إشعار «✅ وصل» ويا الملف.
// 📊 التقرير الشهري: كل طالب امتحن بالمعهد ولو مرة وحدة. يوصل وحده يوم 1 بالشهر الساعة 9 الصبح عن الشهر اللي فات،
//    والمبلغ = العدد × سعر المعهد. ومن يدفع ينحفظ الاستلام باليوم والساعة ويوصل للمستلمين
import { ADMIN_IDS } from "./config.ts";
import { find, insert, kvGet, kvSet, one, type Row } from "./db.ts";
import { centerName, isAdmin } from "./data.ts";
import { listPdfFile } from "./documents.ts";
import { addMinutes } from "./scheduleRules.ts";
import { send, upload } from "./telegram.ts";
import { randomInt } from "node:crypto";
import { esc, stamp, todayStr } from "./util.ts";
import { authed, need } from "./webApi.ts";

const KEY = "center_rent_cfg";
type Cfg = { managers: number[]; names: Record<string, string>; wa: string[]; price: number };
const money = (n: number) => n.toLocaleString("en-US");

async function allCfg(): Promise<Record<string, Partial<Cfg>>> {
  try { return JSON.parse(await kvGet(KEY) ?? "{}"); } catch { return {}; }
}
export async function rentCfg(cid: number): Promise<Cfg> {
  const c = (await allCfg())[String(cid)] ?? {};
  return { managers: Array.isArray(c.managers) ? c.managers.map(Number) : [], names: c.names ?? {}, wa: Array.isArray(c.wa) ? c.wa.map(String) : [], price: Number(c.price) || 0 };
}
const DAYS = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
const dayName = (at: string) => DAYS[(new Date(at.slice(0, 10) + "T00:00:00Z").getUTCDay() + 6) % 7];

// ---------- يوصل الملف لكل مستلمين المعهد، وصاحب البوت يوصله إشعار بالنتيجة
type PdfFile = { path: string; name: string; type: string };
type Report = { kind: string; date: string; count: number };
export async function deliver(cid: number, f: PdfFile, caption: string, rep: Report) {
  const cfg = await rentCfg(cid), name = await centerName(cid) || "المعهد";
  let tg = 0, wa = 0;
  const bad: string[] = [];
  for (const to of cfg.managers.filter((x) => !ADMIN_IDS.includes(x))) {
    try { if (await upload("sendDocument", { chat_id: String(to), caption, parse_mode: "HTML" }, "document", f.path, f.name, f.type)) tg++; else bad.push(`تليگرام ${cfg.names[String(to)] || to}`); }
    catch (e) { console.error(e); bad.push(`تليگرام ${cfg.names[String(to)] || to}`); }
  }
  if (cfg.wa.length) {
    const { sendWaReport, waCfg, waReady } = await import("./whatsapp.ts");
    const ready = waReady(await waCfg());
    for (const n of cfg.wa) {
      const err = ready ? await sendWaReport(n, f, [rep.kind, name, rep.date, String(rep.count)]) : "الواتساب مو مربوط";
      if (err) bad.push(`واتساب 0${n.slice(3)} (${err})`); else wa++;
    }
  }
  // 🔔 إشعار صاحب البوت (يوصل للتطبيق ويا التليگرام)
  const where = [tg ? `${tg} تليگرام` : "", wa ? `${wa} واتساب` : ""].filter(Boolean).join(" و");
  const note = [`✅ <b>${esc(rep.kind)} وصل للمعهد</b>`, caption, where ? `📨 وصل لـ ${where}` : "⚠️ المعهد ما عنده مستلمين، فوصلك إنت بس", ...bad.map((b) => `❌ ما وصل: ${esc(b)}`)].join("\n");
  for (const to of ADMIN_IDS) { try { await upload("sendDocument", { chat_id: String(to), caption: note, parse_mode: "HTML" }, "document", f.path, f.name, f.type); } catch (e) { console.error(e); } }
  return { tg, wa, bad };
}

// ---------- 📋 التقرير اليومي: الحاضرين بس، من يخلص آخر جروب باليوم
/** امتحانات الحضوري: كل ورقة ويا مركز طالبها وجنسه */
async function inPersonItems(filter: (i: Row) => boolean) {
  const students = new Map((await find("students", { exam: "حضوري" })).map((s) => [s.user_id, s]));
  return (await find("sched_items")).filter((i) => students.has(i.user_id) && i.kind !== "optional" && filter(i))
    .map((i) => ({ ...i, st: students.get(i.user_id)! }) as Row & { st: Row });
}
const genderCount = (l: { st: Row }[], x: string) => l.filter((i) => i.st.gender === x).length;
export async function sweepDaily() {
  const today = todayStr(), now = stamp();
  const exams = new Map((await find("bank_exams")).map((e) => [e.id, e]));
  const items = await inPersonItems((i) => String(i.at).startsWith(today));
  let done: number[] = [];
  try { done = JSON.parse(await kvGet(`att_daily_${today}`) ?? "[]"); } catch { /* خربانة */ }
  const byCenter = new Map<number, typeof items>();
  for (const i of items) { const c = Number(i.st.center_id); if (!done.includes(c)) byCenter.set(c, [...byCenter.get(c) ?? [], i]); }
  let sent = 0;
  for (const [cid, list] of byCenter) {
    // آخر جروب: وقته + مدة امتحانه (أطول امتحان بيه)
    const end = list.reduce((m, i) => { const t = addMinutes(String(i.at).slice(0, 16), Number(exams.get(i.exam_id)?.minutes ?? 75)); return t > m ? t : m; }, "");
    if (now < end) continue;
    done.push(cid);
    await kvSet(`att_daily_${today}`, JSON.stringify(done)); // قبل الإرسال حتى ما يوصل مرتين
    const came = list.filter((i) => i.attended_at).sort((a, b) => String(a.at).localeCompare(String(b.at)) || String(a.st.name).localeCompare(String(b.st.name)));
    if (!came.length) continue;
    const name = await centerName(cid) || "المعهد";
    const date = `${dayName(today)} ${today}`;
    const head = `حضور ${name} — ${date}: ${came.length} طالب (بنين ${genderCount(came, "بنين")} · بنات ${genderCount(came, "بنات")})`;
    const rows = came.map((i) => [i.st.name, i.st.gender || "-", String(i.at).slice(11, 16), exams.get(i.exam_id)?.title ?? "امتحان", String(i.attended_at).slice(11, 16)]);
    const f = await listPdfFile(head, ["الطالب", "الجنس", "الجروب", "الامتحان", "وقت الحضور"], rows, `daily_${cid}_${today}`);
    const caption = `📋 <b>تقرير الحضور اليومي</b>\n🏫 ${esc(name)}\n🗓 ${date}\n✅ حضر <b>${came.length}</b> (بنين ${genderCount(came, "بنين")} · بنات ${genderCount(came, "بنات")})`;
    await deliver(cid, f, caption, { kind: "تقرير الحضور اليومي", date: today, count: came.length });
    sent++;
  }
  return sent;
}
/** المؤقت كل دقيقة: اليومي، ويوم 1 بالشهر الساعة 9 الشهري */
export async function sweepSessions() {
  const daily = await sweepDaily();
  const monthly = await sweepMonthly();
  return daily + monthly;
}

// ---------- الشهر: كل طالب حضر ولو مرة
const MONTH = /^\d{4}-\d{2}$/;
type Items = Awaited<ReturnType<typeof inPersonItems>>;
async function monthOf(cid: number, month: string, preloaded?: Items) {
  const items = preloaded ?? await inPersonItems((i) => String(i.attended_at ?? "").startsWith(month));
  const mine = items.filter((i) => Number(i.st.center_id) === cid && String(i.attended_at ?? "").startsWith(month));
  const byStudent = new Map<number, { name: string; gender: string; times: number; days: string[] }>();
  for (const i of mine) {
    const s = byStudent.get(i.user_id) ?? { name: String(i.st.name ?? ""), gender: String(i.st.gender ?? ""), times: 0, days: [] };
    s.times++; s.days.push(String(i.at).slice(5, 10));
    byStudent.set(i.user_id, s);
  }
  const list = [...byStudent.entries()].map(([id, s]) => ({ id, ...s })).sort((a, b) => a.gender.localeCompare(b.gender) || a.name.localeCompare(b.name));
  return { list, boys: list.filter((s) => s.gender === "بنين").length, girls: list.filter((s) => s.gender === "بنات").length };
}
async function monthlyFile(cid: number, month: string) {
  const m = await monthOf(cid, month), cfg = await rentCfg(cid), name = await centerName(cid);
  const title = `حضور ${name} لشهر ${month}: ${m.list.length} طالب (بنين ${m.boys} · بنات ${m.girls}) × ${money(cfg.price)} = ${money(m.list.length * cfg.price)} دينار`;
  // كم امتحان إله بالجدول بهذا الشهر، حتى المركز يشوف «حضر 6 من 8»
  const planned = new Map<number, number>();
  for (const i of await inPersonItems((x) => String(x.at ?? "").startsWith(month))) {
    if (Number(i.st.center_id) !== cid) continue;
    planned.set(i.user_id, (planned.get(i.user_id) ?? 0) + 1);
  }
  const rows = m.list.map((s) => [s.name, s.id, s.gender || "-", `${s.times} من ${Math.max(s.times, planned.get(s.id) ?? 0)}`, s.days.join("، ")]);
  const f = await listPdfFile(title, ["الطالب", "الرقم", "الجنس", "الامتحانات اللي حضرها", "الأيام"], rows, `attendance_${cid}_${month}`);
  return { f, m, title };
}
/** التقرير الشهري لكل المستلمين وصاحب البوت */
async function sendMonthly(cid: number, month: string) {
  const { f, m, title } = await monthlyFile(cid, month);
  return await deliver(cid, f, `📊 <b>التقرير الشهري</b>\n${esc(title)}`, { kind: "التقرير الشهري", date: month, count: m.list.length });
}
const prevMonth = (today: string) => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
/** يوم 1 بالشهر من الساعة 9 الصبح: الشهري عن الشهر اللي فات، مرة وحدة لكل معهد */
export async function sweepMonthly(now = stamp()) {
  const today = now.slice(0, 10);
  if (today.slice(8, 10) !== "01" || now.slice(11, 16) < "09:00") return 0;
  const month = prevMonth(today), key = `rent_monthly_auto_${month}`;
  let done: number[] = [];
  try { done = JSON.parse(await kvGet(key) ?? "[]"); } catch { /* */ }
  let sent = 0;
  const items = await inPersonItems((i) => String(i.attended_at ?? "").startsWith(month));
  for (const c of await find("centers", { active: 1 })) {
    const cid = Number(c.id);
    if (done.includes(cid)) continue;
    done.push(cid);
    await kvSet(key, JSON.stringify(done));
    if (!(await monthOf(cid, month, items)).list.length) continue;
    await sendMonthly(cid, month);
    sent++;
  }
  return sent;
}

async function pageData(month: string) {
  const paid = await find("center_rent", { month });
  const items = await inPersonItems((i) => String(i.attended_at ?? "").startsWith(month));
  const centers = [];
  for (const c of await find("centers", { active: 1 })) {
    const m = await monthOf(c.id, month, items), cfg = await rentCfg(c.id);
    const p = paid.filter((x) => x.center_id === c.id).map((x) => ({ id: x.id as number, students: x.students as number, amount: x.amount as number, created: x.created as string }));
    centers.push({ id: c.id as number, name: await centerName(c.id), managers: cfg.managers.map((id) => ({ id, name: cfg.names[String(id)] ?? "" })), wa: cfg.wa.map((n) => "0" + n.slice(3)), price: cfg.price, students: m.list.length, boys: m.boys, girls: m.girls, amount: m.list.length * cfg.price, paid: p });
  }
  return { month, months: lastMonths(), centers, wa: await (await import("./whatsapp.ts")).waPublic(), notice: "" };
}
const lastMonths = () => { const t = todayStr(); const y = Number(t.slice(0, 4)), mo = Number(t.slice(5, 7)); return [0, 1, 2, 3].map((k) => { const d = new Date(Date.UTC(y, mo - 1 - k, 1)); return d.toISOString().slice(0, 7); }); };

export async function rentAction(body: Row) {
  const uid = await authed(body?.initData, "owner");
  need(await isAdmin(uid), "هذا لصاحب البوت بس", 403);
  const a = String(body.action ?? "");
  const month = MONTH.test(String(body.month ?? "")) ? String(body.month) : todayStr().slice(0, 7);
  let notice = "";
  const center = async () => { const id = Number(body.center); need(await one("centers", { id }), "المركز غير موجود"); return id; };
  if (a === "save") {
    const id = await center();
    const managers = [...new Set(String(body.managers ?? "").split(/[\s,،]+/).filter(Boolean).map(Number))];
    need(managers.every((x) => Number.isSafeInteger(x) && x > 0), "رقم حساب المدير لازم أرقام بس");
    const { waNumber } = await import("./whatsapp.ts");
    const waRaw = String(body.wa ?? "").split(/[\s,،]+/).filter(Boolean);
    const bad = waRaw.find((x) => !waNumber(x));
    need(!bad, `رقم الواتساب ${bad} غلط، اكتبه مثل 07xxxxxxxxx`);
    const wa = [...new Set(waRaw.map((x) => waNumber(x)!))];
    const price = Number(body.price ?? 0);
    need(Number.isInteger(price) && price >= 0 && price <= 10_000_000, "السعر لازم رقم كامل بالدينار");
    const all = await allCfg();
    const old = await rentCfg(id);
    all[String(id)] = { managers, names: Object.fromEntries(managers.filter((x) => old.names[String(x)]).map((x) => [String(x), old.names[String(x)]])), wa, price };
    await kvSet(KEY, JSON.stringify(all));
    notice = `✅ انحفظ ${await centerName(id)}`;
  } else if (a === "report") {
    const id = await center();
    const d = await sendMonthly(id, month);
    notice = `📄 التقرير الشهري وصلك، ووصل لـ ${d.tg} تليگرام${d.wa ? ` و${d.wa} واتساب` : ""}${d.bad.length ? ` (ما وصل لـ ${d.bad.length})` : ""}`;
  } else if (a === "pay") {
    const id = await center();
    const m = await monthOf(id, month), cfg = await rentCfg(id);
    need(m.list.length, "ماكو حضور بهذا الشهر");
    need(cfg.price > 0, "حط سعر الطالب للمركز أول");
    const amount = m.list.length * cfg.price, at = stamp();
    await insert("center_rent", { center_id: id, month, students: m.list.length, price: cfg.price, amount, created: at, by_id: uid });
    const text = `💵 <b>تم تسليم إيجار ${esc(await centerName(id))}</b>\nشهر ${month}: ${m.list.length} طالب (بنين ${m.boys} · بنات ${m.girls}) × ${money(cfg.price)} = <b>${money(amount)} دينار</b>\n🕓 ${at.slice(0, 10)} الساعة ${at.slice(11, 16)}`;
    for (const to of cfg.managers) { try { await send(to, text); } catch (e) { console.error(e); } }
    notice = `✅ انسجل دفع ${money(amount)} دينار`;
  } else if (a === "link") {
    // 🔗 رابط يفتحه موظف المعهد بالتليگرام فينضاف وحده (مرة وحدة، 3 أيام)
    const id = await center();
    let code = String(randomInt(10000000, 100000000));
    while (await kvGet("cminv_" + code)) code = String(randomInt(10000000, 100000000));
    await kvSet("cminv_" + code, `${id}:${Math.floor(Date.now() / 1000)}`);
    return { ...await pageData(month), link: `https://t.me/${await kvGet("bot_username") || "Qusay_Alomairi_Bot"}?start=cm_${code}`, linkFor: id, notice: "🔗 انسخ الرابط ودزه لموظف المعهد" };
  } else if (a === "waSave") {
    const err = await (await import("./whatsapp.ts")).saveWaCfg(body);
    need(!err, err ?? "");
    notice = "✅ انحفظ ربط الواتساب";
  } else if (a === "waTest") {
    const { waNumber, sendWaReport } = await import("./whatsapp.ts");
    const n = waNumber(body.phone);
    need(n, "اكتب رقم واتساب مثل 07xxxxxxxxx");
    const f = await listPdfFile("تجربة تقرير المعهد", ["الطالب", "الجنس"], [["طالب تجربة", "بنين"]], "wa_test");
    const err = await sendWaReport(n!, f, ["تجربة", "معهد تجربة", todayStr(), "1"]);
    need(!err, `ما وصل: ${err}`);
    notice = "✅ وصلت رسالة التجربة للواتساب";
  } else need(a === "list", "أمر غير معروف");
  return { ...await pageData(month), notice };
}

/** 🔗 موظف المعهد فتح رابط الربط بالتليگرام: ينضاف لمستلمين تقارير المعهد */
export async function joinCenterByCode(chat: number, uid: number, code: string, user: Row) {
  const key = "cminv_" + code.replace(/\D/g, "");
  const v = await kvGet(key);
  if (!v) { await send(chat, "⚠️ الرابط غير صالح أو انستخدم قبل. اطلب رابط جديد من قصي العميري."); return; }
  const [cid, ts] = v.split(":").map(Number);
  if (Date.now() / 1000 - ts > 3 * 86400 || !await one("centers", { id: cid })) { await send(chat, "⚠️ الرابط انتهى. اطلب رابط جديد من قصي العميري."); return; }
  await kvSet(key, "");
  const all = await allCfg(), c = await rentCfg(cid);
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ").slice(0, 60) || (user.username ? "@" + user.username : String(uid));
  all[String(cid)] = { ...c, managers: [...new Set([...c.managers, uid])], names: { ...c.names, [String(uid)]: String(name) } };
  await kvSet(KEY, JSON.stringify(all));
  const cn = await centerName(cid) || "المعهد";
  await send(chat, `✅ <b>تم الربط</b>\nصرت تستلم تقارير <b>${esc(cn)}</b> هنا:\n📋 تقرير الحضور اليومي بعد آخر جروب\n📊 التقرير الشهري يوم 1 بكل شهر`);
  for (const a of ADMIN_IDS) { try { await send(a, `🔗 ${esc(String(name))} انربط وصار يستلم تقارير ${esc(cn)} بالتليگرام.`); } catch { /* */ } }
}
