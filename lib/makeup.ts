// الفصل التعويضي: فصل بدينا بيه، وبعدها طلاب يسجلون متأخرين فيحتاجون جدول تعويضي.
// صاحب البوت يأشر الفصل «تعويضي»، ومن بعدها كل طالب يشتري امتحانات هذا الفصل (امتحانات، لو محاضرات وامتحانات) يطلع بقائمة
// بيها اسمه وتليفونه وتليگرامه حتى يتصلون بيه:
// - من المكتبة/المكتب: يوصل تنبيه وقت البيع.
// - من التوصيل: ثاني يوم من تجهيز الطلب يوصل تقرير بأسمائهم، وياهو فعّل الكود وياهو بعد ما فعّل.
import { ADMIN_IDS } from "./config.ts";
import { find, kvGet, kvSet, one, type Row } from "./db.ts";
import { chaptersOf } from "./exams.ts";
import { adminPageLink } from "./keyboards.ts";
import { send } from "./telegram.ts";
import { esc, stamp, todayStr } from "./util.ts";

const KEY = "makeup_chapters";
const REPORTED = "makeup_reported";
const REPORT_AT = "09:00";
export const MAKEUP_PERM = "signups";

/** الفصول اللي أشّرها صاحب البوت تعويضية بيده: الفصل ← من وكت */
async function manualMakeup(): Promise<Record<string, string>> {
  try { const j = JSON.parse(await kvGet(KEY) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; }
}
/** الفصول التعويضية: اليدوية، واللي عدّت «أيام التعويض» من بدايتها. الفصل ← من وكت صار تعويضي */
export async function makeupChapters(): Promise<Record<string, string>> {
  return { ...await (await import("./chapterStages.ts")).autoMakeup(), ...await manualMakeup() };
}
export async function setMakeup(chapter: string, on: boolean) {
  const m = await manualMakeup();
  if (on) m[chapter] = m[chapter] ?? stamp(); else delete m[chapter];
  await kvSet(KEY, JSON.stringify(m));
}
/** منو يوصله التنبيه: صاحب البوت والمساعدين اللي عندهم صلاحية تسجيلات الفصول */
async function readers() {
  const staff = (await find("staff")).filter((s) => String(s.perms ?? "").split(",").includes(MAKEUP_PERM)).map((s) => Number(s.user_id));
  return [...new Set([...ADMIN_IDS, ...staff])];
}
const itemsOf = (o: Row): Row[] => { try { const j = JSON.parse(String(o.items ?? "[]")); return Array.isArray(j) ? j : []; } catch { return []; } };

// key: «o»+الطلب، لو «a»+الطالب+وقت الشراء من التطبيق. tg: رقم حسابه الثابت بالتليگرام (ما يتغير لو بدّل معرّفه)، 0 = ماكو.
// wa/wa2: رقمه للواتساب. done: وقت ما أشّروه «✅ تم» (سوولَه جدول)
export type LateBuyer = { key: string; oid: number; uid: number; name: string; phone: string; phone2: string; username: string; tg: number; wa: string; wa2: string; source: string; library: boolean; at: string; activated: boolean; chapters: string[]; done: string };
/** رقم عراقي للواتساب: 07xxxxxxxxx ← 9647xxxxxxxxx */
export function waNumber(phone: unknown) {
  const d = String(phone ?? "").replace(/[٠-٩]/g, (c) => String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/\D/g, "");
  if (/^07\d{9}$/.test(d)) return "964" + d.slice(1);
  if (/^7\d{9}$/.test(d)) return "964" + d;
  if (/^9647\d{9}$/.test(d)) return d;
  if (/^009647\d{9}$/.test(d)) return d.slice(2);
  return "";
}
const APP_UID_BASE = 10_000_000_000_000;
/** رقم تليگرامه الثابت: طالب البوت رقمه هو رقم تليگرامه. طالب التطبيق بلا تليگرام ماكو */
const tgOf = (uid: number) => (uid > 0 && uid < APP_UID_BASE ? uid : 0);
/** ✈️ رابط يفتح محادثة تليگرام ويا هذا الشخص من حسابك اللي فاتحه بهذا الجهاز (مو البوت). بالمعرف أول، بعدين برقم تليگرامه، بعدين بتلفونه */
export function tgChatUrl(uid: number, username = "", phone = ""): string {
  const u = String(username ?? "").trim().replace(/^@+/, "");
  if (/^[A-Za-z0-9_]{5,32}$/.test(u)) return `tg://resolve?domain=${u}`;
  const id = tgOf(Number(uid));
  if (id) return `tg://user?id=${id}`;
  const d = String(phone ?? "").replace(/\D/g, "");
  return /^07\d{9}$/.test(d) ? `tg://resolve?phone=964${d.slice(1)}` : "";
}
const DONE_KEY = "makeup_done";
async function doneMap(): Promise<Record<string, string>> { try { const j = JSON.parse(await kvGet(DONE_KEY) ?? "{}"); return j && typeof j === "object" ? j : {}; } catch { return {}; } }
/** «✅ تم»: سوولَه جدول تعويضه، فيطلع من قائمة اللي ينتظرون. on=false يرجعه */
export async function setMakeupDone(key: string, on: boolean) {
  const m = await doneMap();
  if (on) m[key] = stamp(); else delete m[key];
  await kvSet(DONE_KEY, JSON.stringify(m));
}

/** طالب واحد من طلب واحد، إذا الطلب بيه فصل تعويضي اشتراه بعد ما صار تعويضي */
async function buyerOf(o: Row, m: Record<string, string>): Promise<LateBuyer | null> {
  const library = Number(o.printed) === 3;
  // اشترى بعد ما صار الفصل تعويضي (وقت الطلب). والتاريخ اللي يطلع: يوم البيع، أو يوم تجهيز طلب التوصيل
  const bought = String(o.created ?? "");
  const at = String((library ? o.created : o.printed_at ?? o.created) ?? "");
  const chapters = chaptersOf(itemsOf(o)).filter((c) => m[c] && bought >= m[c]);
  if (!chapters.length) return null;
  const st = o.user_id ? await one("students", { user_id: o.user_id }) : null;
  const office = o.office_id ? await one("offices", { id: o.office_id }) : null;
  const code = library ? null : await one("order_codes", { order_id: o.id });
  const phone = String(o.phone1 ?? st?.phone1 ?? ""), phone2 = String(o.phone2 ?? st?.phone2 ?? "");
  return {
    key: `o${o.id}`, done: "", tg: tgOf(Number(o.user_id ?? 0)), wa: waNumber(phone), wa2: waNumber(phone2),
    oid: o.id as number, uid: Number(o.user_id ?? 0), name: String(st?.name ?? o.name ?? `#${o.user_id}`),
    phone, phone2, username: String(o.username ?? st?.username ?? "").replace(/^@/, ""),
    source: library ? (office ? `🏬 ${office.name}` : "🏪 المكتب") : "🚚 توصيل", library, at,
    // المكتبة تفتح الفصل وقت البيع. التوصيل ينفتح لمن الطالب يفعّل الكود اللي بالوصل
    activated: library || !!code?.used_at, chapters,
  };
}
/** كل اللي اشتروا فصول تعويضية: بيع المكتبة/المكتب، وطلبات التوصيل اللي تجهزت */
export async function lateBuyers(): Promise<LateBuyer[]> {
  const m = await makeupChapters();
  if (!Object.keys(m).length) return [];
  const out: LateBuyer[] = [];
  for (const o of await find("orders", {}, { where: (r) => Number(r.printed) === 3 || Number(r.printed) === 1 })) {
    const b = await buyerOf(o, m);
    if (b) out.push(b);
  }
  // 📱 اللي اشتروا من التطبيق (طلبه 2026-12-05: «من أي مكان يوصلني تنبيه»)
  for (const a of await appBuys()) out.push(await appBuyer(a));
  const done = await doneMap();
  for (const b of out) b.done = done[b.key] ?? "";
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
// ---------- 📱 مشتريات التطبيق: ماكو طلب عدنا، فتنحفظ وقت ما تنفتح الفصول من مزامنة التطبيق
const APP_KEY = "makeup_app";
type AppBuy = { uid: number; chapters: string[]; at: string };
async function appBuys(): Promise<AppBuy[]> { try { const j = JSON.parse(await kvGet(APP_KEY) ?? "[]"); return Array.isArray(j) ? j : []; } catch { return []; } }
async function appBuyer(a: AppBuy): Promise<LateBuyer> {
  const st = await one("students", { user_id: a.uid });
  const phone = String(st?.phone1 ?? ""), phone2 = String(st?.phone2 ?? "");
  return {
    key: `a${a.uid}:${a.at}`, oid: 0, uid: a.uid, name: String(st?.name ?? `#${a.uid}`), phone, phone2, username: String(st?.username ?? "").replace(/^@/, ""),
    tg: tgOf(a.uid), wa: waNumber(phone), wa2: waNumber(phone2), source: "📱 التطبيق", library: true, at: a.at, activated: true, chapters: a.chapters, done: "",
  };
}
/** فصول انفتحت هسه من التطبيق: اللي تعويضي منها (وانشرى بعد ما صار تعويضي) يوصل عنه تنبيه وينحفظ بالقائمة */
export async function notifyMakeupApp(uid: number, chapters: string[]) {
  try {
    const m = await makeupChapters(), now = stamp();
    const late = chapters.filter((c) => m[c] && now >= m[c]);
    if (!late.length) return false;
    const a: AppBuy = { uid, chapters: late, at: now };
    await kvSet(APP_KEY, JSON.stringify([...await appBuys(), a]));
    await tell(`🔁 <b>طالب سجل بفصل تعويضي</b>\nاتصل بيه حتى تسويله جدول تعويضي.\n\n${line(await appBuyer(a))}`);
    return true;
  } catch (e) { console.error(e); return false; }
}

function line(b: LateBuyer) {
  return [
    `👤 <b>${esc(b.name)}</b>${b.library ? "" : b.activated ? " · ✅ فعّل الكود" : " · ⏳ بعده ما فعّل"}`,
    `📞 ${esc(b.phone || "ماكو رقم")}${b.phone2 ? ` · ${esc(b.phone2)}` : ""}`,
    b.wa ? `💬 <a href="https://wa.me/${b.wa}">واتساب</a>` : "",
    // رقم حسابه الثابت: يوصله حتى لو بدّل معرّفه
    b.tg ? `✈️ <a href="tg://user?id=${b.tg}">حسابه بالتليگرام</a>${b.username ? ` (@${esc(b.username)})` : ""}` : b.username ? `✈️ <a href="https://t.me/${esc(b.username)}">@${esc(b.username)}</a>` : "",
    `📘 ${b.chapters.map(esc).join("، ")} · ${b.source}`,
  ].filter(Boolean).join("\n");
}
const kb = () => [[{ text: "🔁 افتح الفصول التعويضية", web_app: { url: adminPageLink("signups") } }]];
async function tell(text: string) {
  for (const to of await readers()) { try { await send(to, text, { kb: kb() }); } catch (e) { console.error(e); } }
}
async function reported(): Promise<number[]> { try { const j = JSON.parse(await kvGet(REPORTED) ?? "[]"); return Array.isArray(j) ? j : []; } catch { return []; } }

/** بيع المكتبة/المكتب: التنبيه وقت البيع */
export async function notifyMakeupSale(oid: number) {
  try {
    const o = await one("orders", { id: oid });
    if (!o) return false;
    const b = await buyerOf({ ...o, printed: 3 }, await makeupChapters());
    if (!b) return false;
    await kvSet(REPORTED, JSON.stringify([...await reported(), oid]));
    await tell(`🔁 <b>طالب سجل بفصل تعويضي</b>\nاتصل بيه حتى تسويله جدول تعويضي.\n\n${line(b)}`);
    return true;
  } catch (e) { console.error(e); return false; }
}

/** للمؤقت: كل يوم الصبح، طلبات التوصيل اللي تجهزت قبل اليوم وبيها فصل تعويضي، مرة وحدة لكل طلب */
export async function sweepMakeup(force = false) {
  const today = todayStr();
  if (!force && stamp().slice(11, 16) < REPORT_AT) return 0;
  const done = new Set(await reported());
  const list = (await lateBuyers()).filter((b) => !b.library && !done.has(b.oid) && b.at.slice(0, 10) < today);
  if (!list.length) return 0;
  await kvSet(REPORTED, JSON.stringify([...done, ...list.map((b) => b.oid)]));
  const on = list.filter((b) => b.activated), off = list.filter((b) => !b.activated);
  const part = (title: string, l: LateBuyer[]) => (l.length ? [`<b>${title} (${l.length})</b>`, ...l.map(line)].join("\n\n") : "");
  await tell([`🔁 <b>طلاب التوصيل بالفصول التعويضية</b>`, "طلباتهم تجهزت. اتصل بيهم حتى تسويلهم جدول تعويضي.", part("✅ فعّلوا الكود", on), part("⏳ بعدهم ما فعّلوا", off)].filter(Boolean).join("\n\n"));
  return list.length;
}
