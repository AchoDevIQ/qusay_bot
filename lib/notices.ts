// 🔔 إشعارات الطلاب (طلب الأستاذ 2026-11-17): صاحب البوت (أو المساعد بصلاحية) يدز إشعار بكتابة وصورة اختيارية:
// - مؤقت: الطالب يفتحه ويقراه، وبعدها يختفي من عنده.
// - دائمي: يبقى عند الطالب لحد ما صاحب البوت يمسحه.
// المسح يشيله من عند كل الطلاب فوراً. اللي ما قراه ينحسب بعلامة العدد فوك (بالتطبيق).
// لمن: كل الطلاب، أو طلاب التجربة، أو فئة (نفس فئات صفحة «شنو يشوف الطالب») وطلاب بأسمائهم
import { randomUUID } from "node:crypto";
import { find, insert, one, put, update, type Row } from "./db.ts";
import { checkDevice } from "./deviceLock.ts";
import { student } from "./data.ts";
import { files } from "./files.ts";
import { clean, inRule, type Rule } from "./studentVis.ts";
import { stamp } from "./util.ts";
import { authed, ensure, need } from "./webApi.ts";
import { verifyHomeToken } from "./webAuth.ts";

export const NOTICE_PERM = "notices";
// makeup: طلاب التعويض (عندهم امتحانات تعويض بعدها ما خلصت). send_to: student الطالب، guardian ولي الأمر، both الثنين
export type Aud = "all" | "pilot" | "some" | "makeup";
const AUDIO_MAX = 20_000_000;
const audioExt = (t: string) => (/mp4|m4a|aac/.test(t) ? "m4a" : /ogg/.test(t) ? "ogg" : /mpeg|mp3/.test(t) ? "mp3" : "webm");
const AUDIO_TYPE: Record<string, string> = { m4a: "audio/mp4", ogg: "audio/ogg", mp3: "audio/mpeg", webm: "audio/webm" };
const forStudents = (n: Row) => String(n.send_to ?? "student") !== "guardian";
const MAX_IMG = 5_000_000;

const parse = (s: unknown) => { try { return JSON.parse(String(s ?? "")); } catch { return null; } };

async function forMe(n: Row, uid: number, s: Row | null, pilot: boolean) {
  const aud = String(n.aud ?? "all");
  if (aud === "all") return true;
  if (aud === "pilot") return pilot;
  if (aud === "makeup") return (await find("sched_items", { user_id: uid })).some((i) => i.kind === "catchup" && (i.status === "waiting" || i.status === "started"));
  return await inRule(clean(parse(n.rule) ?? {}, "off"), uid, s);
}

/** إشعارات الطالب: الدائمي كله، والمؤقت اللي بعده ما قراه. الجديد فوك */
export async function myNotices(uid: number) {
  const s = await student(uid);
  const { isPilot } = await import("./appLink.ts");
  const pilot = await isPilot(uid);
  const reads = new Set((await find("notice_reads", { user_id: uid })).map((r) => Number(r.notice_id)));
  const out: { id: number; kind: string; text: string; img: boolean; voice: boolean; link: { url: string; title: string } | null; at: string; read: boolean }[] = [];
  // الإشعار اللي لولي الأمر بس ما يطلع للطالب
  const all = (await find("notices")).filter((n) => !Number(n.del) && forStudents(n)).sort((a, b) => Number(b.id) - Number(a.id));
  for (const n of all) {
    const read = reads.has(Number(n.id));
    if (n.kind === "temp" && read) continue;
    if (!await forMe(n, uid, s, pilot)) continue;
    out.push({ id: Number(n.id), kind: String(n.kind), text: String(n.text ?? ""), img: !!n.image, voice: !!n.voice, link: n.link_url ? { url: String(n.link_url), title: String(n.link_title || "افتح الرابط") } : null, at: String(n.created ?? ""), read });
  }
  return out;
}
export const unreadNotices = async (uid: number) => (await myNotices(uid)).filter((n) => !n.read).length;

// ---------- صفحة الطالب
function studentId(t: unknown) {
  const uid = verifyHomeToken(t);
  need(uid !== null, "هذا الرابط قديم. سد الصفحة وافتحها من جديد", 401);
  return uid!;
}
export async function inboxAction(body: Row) {
  await ensure();
  const uid = studentId(body?.token);
  await checkDevice(uid, body.device);
  const a = String(body.action ?? "list");
  if (a === "read") {
    const id = Number(body.id);
    const n = await one("notices", { id });
    need(n && !Number(n.del), "هذا الإشعار انمسح");
    if (!await one("notice_reads", { notice_id: id, user_id: uid })) await put("notice_reads", { notice_id: id, user_id: uid, read_at: stamp() });
    return { ok: true };
  }
  need(a === "list", "أمر غير معروف");
  // التصويت اللي ينتظر صوته يطلع فوك الإشعارات (بطاقة «🗳» بالرئيسية تفتح هنا)
  const { openFor } = await import("./polls.ts");
  return { list: await myNotices(uid), votes: (await openFor(uid)).map((p) => ({ id: p.id, question: p.question })) };
}
// ---------- 🖼 الشريط الإعلاني (2026-12-04، بدل «الشريط الإعلاني» بلوحة صديقه): صور تتقلب فوك برئيسية التطبيق لطلابنا،
// كل صورة إلها عنوان ورابط اختياري، للكل لو للي شاري بس، وتوقف وتشتغل بدوسة، وترتيبها بالأسهم
const liveSlides = async () => (await find("home_slides")).filter((s) => !Number(s.del)).sort((a, b) => Number(a.ord ?? 0) - Number(b.ord ?? 0) || Number(a.id) - Number(b.id));
/** شرائح الطالب (التطبيق يعرضها بدل شريطه القديم) */
export async function slidesFor(uid: number) {
  const list = (await liveSlides()).filter((s) => Number(s.active) === 1);
  if (!list.length) return [];
  const bought = list.some((s) => s.aud === "bought") ? (await (await import("./notes.ts")).ownedChapters(uid).catch(() => [])).length > 0 : false;
  return list.filter((s) => s.aud !== "bought" || bought).map((s) => ({ id: String(s.id), image: `/api/inbox?slide=${s.id}&v=${encodeURIComponent(String(s.created ?? ""))}`, title: String(s.title ?? ""), link: String(s.link_url ?? "") }));
}
const slidesAdmin = async () => (await liveSlides()).map((s) => ({ id: Number(s.id), title: String(s.title ?? ""), link: String(s.link_url ?? ""), aud: String(s.aud ?? "all"), active: Number(s.active) === 1, img: `/api/inbox?slide=${s.id}&v=${encodeURIComponent(String(s.created ?? ""))}` }));

/** صورة الإشعار: للطالب اللي يوصله، أو للإدارة. وصورة الشريحة للكل (إعلان) */
export async function noticeImage(url: URL): Promise<Response> {
  await ensure();
  const slide = Number(url.searchParams.get("slide"));
  if (slide) {
    const s = await one("home_slides", { id: slide });
    if (!s?.image || Number(s.del)) return new Response("gone", { status: 404 });
    const b = await files().read(String(s.image));
    return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" } }) : new Response("gone", { status: 404 });
  }
  const id = Number(url.searchParams.get("id"));
  const n = await one("notices", { id });
  if (!n || (!n.image && !n.voice) || Number(n.del)) return new Response("gone", { status: 404 });
  const t = url.searchParams.get("t") ?? "";
  if (url.searchParams.get("a")) { try { await authed(t, NOTICE_PERM); } catch { return new Response("no", { status: 403 }); } }
  else {
    const uid = verifyHomeToken(t);
    if (uid === null || !(await myNotices(uid)).some((x) => x.id === id)) return new Response("no", { status: 403 });
  }
  // 🎙 ?voice=1: صوت الإشعار
  if (url.searchParams.get("voice")) {
    if (!n.voice) return new Response("gone", { status: 404 });
    const v = await files().read(String(n.voice));
    const ext = String(n.voice).split(".").pop() ?? "webm";
    return v ? new Response(new Uint8Array(v), { headers: { "Content-Type": AUDIO_TYPE[ext] ?? "audio/webm", "Cache-Control": "private, max-age=86400" } }) : new Response("gone", { status: 404 });
  }
  const b = await files().read(String(n.image));
  return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" } }) : new Response("gone", { status: 404 });
}

/** 🔗 الرابط: https بس، وعنوانه (بلاه «افتح الرابط») */
function linkOf(u: unknown, t: unknown) {
  const url = String(u ?? "").trim();
  if (!url) return null;
  need(/^https:\/\/\S+$/.test(url) && url.length <= 500, "الرابط لازم يبدي بـ https://");
  return { url, title: String(t ?? "").trim().slice(0, 60) || "افتح الرابط" };
}
/** 👨‍👧 الإشعار لأولياء أمور الطلاب اللي ينطبق عليهم (كل ولي أمر مرة وحدة) */
async function toGuardians(n: Row, text: string, voice: Blob | null, link: { url: string; title: string } | null) {
  const { isPilot } = await import("./appLink.ts");
  const { deliverMsg } = await import("./directMsg.ts");
  const links = await find("guardians");
  const done = new Set<number>();
  for (const s of await find("students")) {
    const sid = Number(s.user_id);
    if (sid <= 0) continue;
    const gs = links.filter((x) => Number(x.student_id) === sid).map((x) => Number(x.guardian_id)).filter((g) => !done.has(g));
    if (!gs.length || !await forMe(n, sid, s, await isPilot(sid))) continue;
    for (const g of gs) {
      done.add(g);
      const kb = link ? { inline_keyboard: [[{ text: `🔗 ${link.title}`, url: link.url }]] } : undefined;
      await deliverMsg(g, `🔔 <b>إشعار من قصي العميري</b>\n\n${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}`, voice, kb).catch((e) => console.error("notice guardian", g, e));
    }
  }
  return done.size;
}

// ---------- صفحة الإدارة
/** خيارات الفئة: نفس صفحة «شنو يشوف الطالب» */
async function groupsData() {
  const { GENDERS, ORD_AR } = await import("./config.ts");
  const { centerNames } = await import("./polls.ts");
  const chapters = (await find("chapters")).filter((c) => c.active !== 0).sort((a, b) => Number(a.ord) - Number(b.ord)).map((_, i) => `الفصل ${ORD_AR[i]}`);
  return { centers: [...(await centerNames()).entries()].map(([id, name]) => ({ id, name })), genders: GENDERS, currs: ["عربي", "إنجليزي"], chapters };
}
async function adminList() {
  const rows = (await find("notices")).filter((n) => !Number(n.del)).sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 100);
  const reads = await find("notice_reads");
  const count = new Map<number, number>();
  for (const r of reads) count.set(Number(r.notice_id), (count.get(Number(r.notice_id)) ?? 0) + 1);
  return rows.map((n) => ({ id: Number(n.id), kind: String(n.kind), text: String(n.text ?? ""), img: !!n.image, voice: !!n.voice, linkUrl: String(n.link_url ?? ""), linkTitle: String(n.link_title ?? ""), to: String(n.send_to ?? "student"), aud: String(n.aud), at: String(n.created ?? ""), edited: String(n.edited ?? ""), reads: count.get(Number(n.id)) ?? 0 }));
}
export async function announceAction(input: Row | FormData) {
  const get = (k: string) => (input instanceof FormData ? input.get(k) : (input as Row)[k]);
  const uid = await authed(get("initData"), NOTICE_PERM);
  const a = String(get("action") ?? "list");
  let notice = "";
  if (a === "send") {
    const text = String(get("text") ?? "").trim();
    need(text.length >= 2 && text.length <= 3000, "اكتب الإشعار");
    const kind = get("kind") === "keep" ? "keep" : "temp";
    const aud: Aud = get("aud") === "pilot" ? "pilot" : get("aud") === "some" ? "some" : get("aud") === "makeup" ? "makeup" : "all";
    const to = ["student", "guardian", "both"].includes(String(get("to"))) ? String(get("to")) : "student";
    const link = linkOf(get("linkUrl"), get("linkTitle"));
    let rule: Rule | null = null;
    if (aud === "some") {
      rule = clean({ ...(parse(get("rule")) ?? {}), mode: "some" }, "off");
      need(rule.centers.length || rule.gender || rule.curr || rule.chapters.length || rule.students.length, "اختار الفئة أو ضيف طلاب بأسمائهم");
    }
    let image: string | null = null;
    const f = get("image");
    if (f instanceof Blob && f.size) {
      need(f.size <= MAX_IMG, "الصورة كبيرة، أكثر شي 5 ميگا");
      const b = Buffer.from(await f.arrayBuffer());
      need(b[0] === 0xff && b[1] === 0xd8, "لازم صورة JPG");
      image = `notices/${randomUUID()}.jpg`;
      await files().write(image, b, "image/jpeg");
    }
    // 🎙 رسالة صوتية ويا الإشعار (اختياري)
    let voice: string | null = null, voiceBlob: Blob | null = null;
    const vf = get("voice");
    if (vf instanceof Blob && vf.size) {
      need(vf.size <= AUDIO_MAX, "التسجيل طويل هواية");
      voiceBlob = vf;
      voice = `notices/${randomUUID()}.${audioExt(vf.type || "")}`;
      await files().write(voice, Buffer.from(await vf.arrayBuffer()), vf.type || "audio/webm");
    }
    const n = { kind, text, image, aud, rule: rule ? JSON.stringify(rule) : null, by_id: uid, created: stamp(), del: 0, voice, link_url: link?.url ?? null, link_title: link?.title ?? null, send_to: to };
    await insert("notices", n);
    notice = to === "guardian" ? "✅ انرسل لأولياء الأمور بس" : kind === "temp" ? "✅ انرسل إشعار مؤقت: يختفي من عند الطالب بعد ما يقراه" : "✅ انرسل إشعار دائمي: يبقى لحد ما تمسحه";
    // إشعار على شاشة تلفون الطلاب اللي يوصلهم
    if (to !== "guardian") {
      const { noticePush } = await import("./appPush.ts");
      const sent = await noticePush(text, async (sid) => forMe(n, sid, await student(sid), true)).catch((e) => { console.error("notice push", e); return 0; });
      if (sent) notice += `
📱 طلع على شاشة تلفون ${sent} طالب`;
    }
    // 👨‍👧 أولياء أمور الطلاب اللي ينطبق عليهم: رسالة بصفحتهم (وإشعار على تلفونهم) بالكتابة والصوت والرابط
    if (to !== "student") {
      const g = await toGuardians(n, text, voiceBlob, link).catch((e) => { console.error("notice guardians", e); return 0; });
      notice += `
👨‍👧 وصل لـ${g} ولي أمر`;
    }
  } else if (a === "edit") {
    // ✏️ تعديل الإشعار بعد ما ينرسل (طلبه 2026-12-03): الكتابة والرابط ونوعه. الطالب يشوف الجديد
    const id = Number(get("id"));
    const old = await one("notices", { id });
    need(old && !Number(old.del), "الإشعار غير موجود", 404);
    const text = String(get("text") ?? "").trim();
    need(text.length >= 2 && text.length <= 3000, "اكتب الإشعار");
    const link = linkOf(get("linkUrl"), get("linkTitle"));
    await update("notices", { id }, { text, kind: get("kind") === "keep" ? "keep" : "temp", link_url: link?.url ?? null, link_title: link?.title ?? null, edited: stamp() });
    notice = "✏️ انحفظ التعديل، والطالب يشوف الجديد";
  } else if (a === "del") {
    const id = Number(get("id"));
    need(await one("notices", { id }), "الإشعار غير موجود", 404);
    await update("notices", { id }, { del: 1 });
    notice = "🗑 انمسح من عند كل الطلاب";
  } else if (a === "slideAdd") {
    const f = get("image");
    need(f instanceof Blob && f.size, "اختار صورة الشريحة");
    need((f as Blob).size <= 8_000_000, "الصورة كبيرة");
    const title = String(get("title") ?? "").trim().slice(0, 80);
    const link = linkOf(get("linkUrl"), "x");
    const image = `slides/${randomUUID()}.jpg`;
    await files().write(image, Buffer.from(await (f as Blob).arrayBuffer()), "image/jpeg");
    const ord = (await liveSlides()).reduce((m, s) => Math.max(m, Number(s.ord ?? 0)), 0) + 1;
    await insert("home_slides", { image, title, link_url: link?.url ?? null, aud: get("aud") === "bought" ? "bought" : "all", active: 1, ord, created: stamp(), del: 0 });
    notice = "✅ انضافت الشريحة، وتطلع برئيسية التطبيق";
  } else if (a === "slideToggle" || a === "slideDel" || a === "slideMove" || a === "slideAud") {
    const id = Number(get("id"));
    const s = await one("home_slides", { id });
    need(s && !Number(s.del), "الشريحة غير موجودة", 404);
    if (a === "slideToggle") { await update("home_slides", { id }, { active: Number(s!.active) === 1 ? 0 : 1 }); notice = Number(s!.active) === 1 ? "⏸ توقفت الشريحة" : "▶️ اشتغلت الشريحة"; }
    else if (a === "slideAud") { await update("home_slides", { id }, { aud: s!.aud === "bought" ? "all" : "bought" }); notice = "✅ تبدل منو يشوفها"; }
    else if (a === "slideDel") { await update("home_slides", { id }, { del: 1 }); notice = "🗑 انمسحت الشريحة"; }
    else {
      const list = await liveSlides();
      const i = list.findIndex((x) => Number(x.id) === id), j = i + (get("dir") === "up" ? -1 : 1);
      need(j >= 0 && j < list.length, "ما تتحرك أكثر");
      [list[i], list[j]] = [list[j], list[i]];
      for (const [k, x] of list.entries()) await update("home_slides", { id: x.id }, { ord: k + 1 });
      notice = "↕️ تبدل الترتيب";
    }
  } else if (a === "find") {
    const q = String(get("q") ?? "").trim();
    need(q.length >= 2, "اكتب حرفين أو أكثر");
    const hits = (await find("students")).filter((s) => Number(s.user_id) > 0 && (String(s.name ?? "").includes(q) || String(s.phone1 ?? "").includes(q) || String(s.user_id) === q)).slice(0, 20);
    return { found: hits.map((s) => ({ id: Number(s.user_id), name: String(s.name ?? "") })) };
  } else need(a === "list", "أمر غير معروف");
  return { list: await adminList(), slides: await slidesAdmin(), notice, ...await groupsData() };
}
