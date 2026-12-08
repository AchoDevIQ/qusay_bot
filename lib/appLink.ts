// باب التطبيق: طالب تطبيق قصي (مشروع qmath-iq) يفتح صفحات البوت جوه التطبيق.
// التطبيق يدز رمز دخول الطالب (Firebase ID token). نتحقق منه بمفاتيح كوكل، وبنفس الرمز نقرا من التطبيق
// معلومات الطالب والفصول اللي شاريها، فما نحتاج أي سر مشترك ويا سيرفر التطبيق.
// الطالب اللي مربوط بتلگرام بالتطبيق ياخذ نفس حسابه بالبوت (رقم تلگرامه). غيره ياخذ رقم جديد من 10^13 وفوك
import { createPublicKey, createVerify } from "node:crypto";
import { find, insertIgnore, kvGet, kvSet, one, put, tx, type Row } from "./db.ts";
import { student } from "./data.ts";
import { stamp } from "./util.ts";
import { addMinutes } from "./scheduleRules.ts";
import { appKey, homeToken } from "./webAuth.ts";
import { forgetMode } from "./appChat.ts";
import { storeLink } from "./keyboards.ts";

export const PROJECT = "qmath-iq";
const REGION = "europe-west4";
export type AppEnv = "staging" | "prod";
const SERVICE: Record<AppEnv, string> = { staging: "qmath-iq-staging-service", prod: "qmath-iq-service" };
const FIRESTORE_DB: Record<AppEnv, string> = { staging: "staging", prod: "(default)" };
const APP_UID_BASE = 10_000_000_000_000;
const ONLINE = "إلكتروني";
const ORD = ["", "الأول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس"];
export const chapterOf = (n: number) => (ORD[n] ? `الفصل ${ORD[n]}` : "");
export const isAppUid = (uid: number) => uid >= APP_UID_BASE;

// ---------- التحقق من رمز الدخول (RS256، مفاتيح securetoken من كوكل، تتجدد حسب Cache-Control)
const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certs: { keys: Record<string, string>; until: number } | null = null;
async function googleCerts(): Promise<Record<string, string>> {
  if (certs && certs.until > Date.now()) return certs.keys;
  const r = await fetch(CERTS_URL);
  if (!r.ok) throw new Error(`certs ${r.status}`);
  const age = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 3600);
  certs = { keys: (await r.json()) as Record<string, string>, until: Date.now() + age * 1000 };
  return certs.keys;
}
const b64json = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as Row;

/** يرجع رقم حساب الطالب بالتطبيق (firebase uid)، أو null إذا الرمز مو صالح */
export async function verifyAppIdToken(tok: unknown, now = Date.now() / 1000, keys?: Record<string, string>): Promise<string | null> {
  if (typeof tok !== "string") return null;
  const parts = tok.split(".");
  if (parts.length !== 3) return null;
  try {
    const head = b64json(parts[0]), body = b64json(parts[1]);
    if (head.alg !== "RS256" || typeof head.kid !== "string") return null;
    const pem = (keys ?? (await googleCerts()))[head.kid];
    if (!pem) return null;
    const ok = createVerify("RSA-SHA256").update(`${parts[0]}.${parts[1]}`).verify(createPublicKey(pem), Buffer.from(parts[2], "base64url"));
    if (!ok) return null;
    if (body.aud !== PROJECT || body.iss !== `https://securetoken.google.com/${PROJECT}`) return null;
    if (!(Number(body.exp) > now) || !(Number(body.iat) <= now + 300) || typeof body.sub !== "string" || !body.sub) return null;
    return body.sub;
  } catch {
    return null;
  }
}

// ---------- القراءة من التطبيق بصلاحية الطالب نفسه
export async function dcQuery(env: AppEnv, idToken: string, operationName: string, variables: Row): Promise<Row> {
  const name = `projects/${PROJECT}/locations/${REGION}/services/${SERVICE[env]}/connectors/main`;
  const r = await fetch(`https://firebasedataconnect.googleapis.com/v1/${name}:executeQuery`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Firebase-Auth-Token": idToken },
    body: JSON.stringify({ name, operationName, variables }),
  });
  const j = (await r.json().catch(() => ({}))) as Row;
  if (!r.ok || j.errors?.length) throw new Error(`${operationName} ${r.status}`);
  return j.data ?? {};
}
async function accessDoc(env: AppEnv, idToken: string, fu: string): Promise<Row> {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(FIRESTORE_DB[env])}/documents/student_access/${encodeURIComponent(fu)}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${idToken}` } });
  if (r.status === 404) return {};
  if (!r.ok) throw new Error(`student_access ${r.status}`);
  return ((await r.json()) as Row).fields ?? {};
}
const strings = (f: Row | undefined): string[] => ((f?.arrayValue?.values ?? []) as Row[]).map((v) => String(v.stringValue ?? "")).filter(Boolean);

export type AppStudent = { appId?: string; fu: string; telegramId: string; name: string; phone: string; parentPhone: string; province: string; grade: string; lang: "ar" | "en"; gender: string; birth: string; chapters: string[]; examChapters: string[]; lessonChapters?: string[]; serial?: number };

/** معلومات الطالب من التطبيق وفصوله المشتراة: chapters محاضرات أو امتحانات (للملازم)، examChapters امتحانات بس. الفصول التجريبية ما تنحسب */
export async function readAppStudent(env: AppEnv, idToken: string, fu: string): Promise<AppStudent | null> {
  const st = ((await dcQuery(env, idToken, "GetStudent", { firebaseUid: fu })).students as Row[] | undefined)?.[0];
  if (!st) return null;
  const doc = await accessDoc(env, idToken, fu);
  const lower = (a: string[]) => new Set(a.map((x) => x.toLowerCase()));
  const exams = lower(strings(doc.examChapterIds)), lessons = lower(strings(doc.lessonChapterIds)), owned = new Set([...lessons, ...exams]);
  const chapters: string[] = [], examChapters: string[] = [], lessonChapters: string[] = [];
  if (owned.size && st.curriculum?.id) {
    const list = ((await dcQuery(env, idToken, "GetChaptersByCurriculum", { curriculumId: st.curriculum.id })).chapters ?? []) as Row[];
    for (const c of list) {
      const label = chapterOf(Number(c.orderPosition)), id = String(c.id).toLowerCase();
      if (!label || c.isTestChapter) continue;
      if (owned.has(id) && !chapters.includes(label)) chapters.push(label);
      if (exams.has(id) && !examChapters.includes(label)) examChapters.push(label);
      if (lessons.has(id) && !lessonChapters.includes(label)) lessonChapters.push(label);
    }
  }
  return {
    appId: String(st.id ?? "").trim().toLowerCase(), fu, telegramId: String(st.telegramId ?? "").trim(), name: String(st.fullName ?? ""), phone: String(st.phone ?? ""), parentPhone: String(st.parentPhone ?? ""),
    province: String(st.province ?? ""), grade: String(st.gradeLevel ?? ""), lang: st.curriculumLanguage === "en" ? "en" : "ar",
    gender: String(st.gender ?? ""), birth: String(st.birthDate ?? ""), chapters, examChapters, lessonChapters, serial: Number(st.serial) || 0,
  };
}

// ---------- ربط حساب التطبيق بحساب البوت
/** رقم الطالب بالبوت: نفس رقم تلگرامه إذا مربوط، وإلا رقم جديد ينحفظ بأول دخول.
 *  طلاب التطبيق امتحانهم إلكتروني (قرار الأستاذ)، إلا اللي عنده نوع امتحان بالبوت من قبل.
 *  امتحانات الفصول اللي شاريها بالتطبيق تنفتحله هنا، ولا تنسحب منه */
/** صف التطبيق («sixth_preparatory») بكلمة البوت */
const gradeWord = (g: string) => (/fifth|الخامس/i.test(g) ? "الخامس العلمي" : /sixth|السادس/i.test(g) ? "السادس العلمي" : "");
export async function linkAppStudent(env: AppEnv, s: AppStudent): Promise<number> {
  const { genderWord } = await import("./basics.ts");
  // 🔁 فصول انفتحت هسه لأول مرة من شراء بالتطبيق: إذا تعويضية يوصل تنبيه (طلبه 2026-12-05).
  // أول ربط لطالب كان عدنا من قبل ما ينحسب: فصوله قديمة، مو شراء جديد
  let fresh: string[] = [];
  const uid = await tx(async () => {
    fresh = [];
    const old = await one("app_links", { fu: s.fu });
    const tg = /^\d{5,15}$/.test(s.telegramId) ? Number(s.telegramId) : 0;
    let uid = Number(old?.uid ?? 0);
    if (!uid) uid = tg || await nextAppUid();
    await put("app_links", { fu: s.fu, uid, env, chapters: JSON.stringify(s.chapters), created: old?.created ?? stamp(), updated: stamp(), app_id: s.appId || old?.app_id || null });
    const st = await student(uid);
    if (!st) {
      await put("students", {
        user_id: uid, username: "", name: s.name, curr: s.lang === "en" ? "إنجليزي" : "عربي", grade: gradeWord(s.grade) || s.grade, gov: s.province, side: "", area: "",
        phone1: s.phone, phone2: s.parentPhone, exam: ONLINE, center_id: null, gender: genderWord(s.gender), birth: s.birth || null, created: stamp(), updated: stamp(),
      });
      } else {
      // الناقص بالبوت ياخذه من التطبيق (بنين لو بنات، الصف، المواليد). اللي محفوظ بالبوت ما يتغير
      const add: Row = {};
      if (!st.exam) Object.assign(add, { exam: ONLINE, center_id: null });
      if (!genderWord(st.gender) && genderWord(s.gender)) add.gender = genderWord(s.gender);
      if (!gradeWord(String(st.grade ?? "")) && gradeWord(s.grade)) add.grade = gradeWord(s.grade);
      if (!st.birth && s.birth) add.birth = s.birth;
      if (Object.keys(add).length) await put("students", { ...st, ...add, updated: stamp() });
    }
    // ↩️ الفصل اللي انسترجعت امتحاناته ما يرجع ينفتح من التطبيق
    const rev = (await (await import("./refunds.ts")).revokedOf(uid)).exam;
    for (const ch of s.examChapters) {
      if (rev.has(ch) || await one("exam_access", { user_id: uid, chapter: ch })) continue;
      await insertIgnore("exam_access", { user_id: uid, chapter: ch }, { order_id: null, created: stamp() });
      if (old || !st) fresh.push(ch);
    }
    return uid;
  });
  if (fresh.length) await (await import("./makeup.ts")).notifyMakeupApp(uid, fresh);
  // مشتريات التطبيق لهالسنة الدراسية: السنة الجاية ياخذ عليها خصم طالب العام
  await (await import("./returnDisc.ts")).recordAppBuys(uid, s.examChapters, s.lessonChapters ?? []);
  // 🔗 منقول من لوحة 1 وانحذف تسجيله ورجع انربط برقم جديد: درجاته القديمة تلحگه (طلبه 2026-12-04)
  await (await import("./moveStudents.ts")).followUid(s.fu, uid).catch((e) => console.error("follow uid", e));
  return uid;
}
export async function nextAppUid() {
  const n = Number((await kvGet("app_uid_seq")) ?? 0) + 1;
  await kvSet("app_uid_seq", String(n));
  return APP_UID_BASE + n;
}

/** الفصول اللي الطالب شاريها بالتطبيق، حسب آخر دخول إله منه */
export async function appChapters(uid: number): Promise<string[]> {
  const rows = await find("app_links", { uid });
  const out = new Set<string>();
  for (const r of rows) for (const c of JSON.parse(String(r.chapters || "[]")) as string[]) out.add(c);
  // ↩️ استرجاع فصل (محاضراته وامتحاناته): ما ينحسب
  const rev = (await (await import("./refunds.ts")).revokedOf(uid));
  return [...out].filter((c) => !rev.full.has(c));
}

// ---------- الدخول: التطبيق يفتح /api/app/enter بطلب POST فيه رمز الطالب، ويرجع له تحويل لصفحة البوت
const PAGES = new Set(["notes", "myexams", "home", "ask", "chat", "store", "guardian", "inbox", "myorders", "myinfo", "vote", "board", "qbook", "path", "alarm", "lec", "answer"]);
export const APP_ERR = "ما گدرنا نفتح الصفحة. سد التطبيق وافتحه من جديد. إذا تكررت، تواصل ويا الإدارة.";

/** يرجع رابط الصفحة (نسبي) لطالب التطبيق، أو null إذا الرمز أو الحساب مو صالح */
export async function enterFromApp(form: { id?: unknown; env?: unknown; page?: unknown; poll?: unknown; att?: unknown; lec?: unknown; solve?: unknown; view?: unknown; a?: unknown }): Promise<string | null> {
  const env: AppEnv = form.env === "staging" ? "staging" : "prod";
  const page = PAGES.has(String(form.page)) ? String(form.page) : "notes";
  const fu = await verifyAppIdToken(form.id);
  if (!fu) return null;
  // 🔁 تلفونه لازم ينتقل لمسار ثاني (انتقل لو رجع)، لو راجع للوحة 1 وانشال من عدنا: صفحاتنا ما تنفتحله، وما ينربط من جديد
  const M = await import("./moveStudents.ts");
  if (await M.trackFor(fu, env).catch(() => null)) return null;
  if (await M.returned(fu) && !await one("app_links", { fu })) return null;
  const s = await readAppStudent(env, String(form.id), fu);
  if (!s) return null;
  const uid = await linkAppStudent(env, s);
  forgetMode(uid);
  // 🎬 محاضرات اشتراها من متجرنا وبعدها مو مكتوبة بحسابه بالتطبيق: تنكتب هسه (طلبه 2026-12-07). إذا كلها مكتوبة ما يصير شي
  await (await import("./lectureGrant.ts")).grantAppLecturesSafe(uid, s.lessonChapters ?? []);
  const auth = `t=${encodeURIComponent(homeToken(uid))}&app=${appKey(uid)}`;
  // المتجر رابطه بيه المنتجات والأسعار، فيطلع من storeLink
  if (page === "store") { const u = new URL(await storeLink(uid)); return `${u.pathname}${u.search}&${auth}`; }
  // التصويت من رابط القناة: يفتح على التصويت نفسه
  const poll = page === "vote" && Number.isSafeInteger(Number(form.poll)) && Number(form.poll) > 0 ? `&p=${Number(form.poll)}` : "";
  // شرح السبورة من ملحقات المحاضرة: يفتح على الشرح نفسه
  const att = page === "board" && /^[\w-]{8,64}$/.test(String(form.att ?? "")) ? `&att=${String(form.att)}` : "";
  // أسئلة المحاضرة: «📘 الملزمة» (qbook?lec=) و«✍️ حلّي» (board?solve=)
  const id = (v: unknown) => /^[0-9a-f-]{32,36}$/i.test(String(v ?? "")) ? String(v) : "";
  // 📗📙 الوزاريات والإثرائيات: رقم المحاضرة وراه «.wz» لو «.ith»
  const part = page === "qbook" ? /^([0-9a-f-]{32,36})\.(wz|ith|book)$/i.exec(String(form.lec ?? "")) : null;
  const lec = part ? `&lec=${part[1]}.${part[2]}` : (page === "qbook" || page === "lec") && id(form.lec) ? `&lec=${id(form.lec)}` : "";
  // تبويبات المحاضرة بالتطبيق (lec): الأسئلة، الحل النموذجي، سبورة الحل، سبورة الشرح، أسئلتي
  const view = page === "lec" && /^(q|sol|solve|board|myq)$/.test(String(form.view ?? "")) ? `&view=${String(form.view)}` : "";
  const solve = page === "board" && id(form.solve) ? `&solve=${id(form.solve)}` : "";
  // ❓ «أسئلتي»: صفحة حل سؤال سأله
  const ans = page === "answer" && /^[a-f0-9]{16}$/.test(String(form.a ?? "")) ? `&a=${String(form.a)}` : "";
  return `/store/${page}?v=${Math.floor(Date.now() / 1000)}${poll}${att}${lec}${solve}${view}${ans}&${auth}`;
}

// ---------- تجربة التطبيق الجديد على طلاب يختارهم صاحب البوت (من صفحة الطلاب). الباقين يبقى عدهم التطبيق القديم
const PILOT = "app_pilot";
export async function pilotIds(): Promise<number[]> { try { const j = JSON.parse((await kvGet(PILOT)) ?? "[]"); return Array.isArray(j) ? j.map(Number) : []; } catch { return []; } }
export const isPilot = async (uid: number) => (await pilotIds()).includes(uid);
export async function setPilot(uid: number, on: boolean) {
  const set = new Set(await pilotIds());
  if (on) set.add(uid); else set.delete(uid);
  await kvSet(PILOT, JSON.stringify([...set]));
  return set.size;
}

/** 🔑 عنده طلب توصيل كوده بعده ما تفعّل؟ (التطبيق ورئيسية البوت: «مشترياتي» تبقى مفتوحة إله حتى يفعّله) */
export async function codeWaiting(uid: number) {
  for (const o of await find("orders", { user_id: uid })) if (Number(o.printed) <= 1 && await one("order_codes", { order_id: o.id, used_at: null })) return true;
  return false;
}

/** حالة الطالب للتطبيق نفسه (أول ما ينفتح): يجرب الجديد؟ ولازم يختار أوقاته أول؟
 *  أول مرة ينربط حسابه هنا، حتى يطلع بصفحة الطلاب وصاحب البوت يگدر يختاره */
const SYNC_MIN = 10;
export async function appState(form: { id?: unknown; env?: unknown; push?: unknown }) {
  const fu = await verifyAppIdToken(form.id);
  if (!fu) return null;
  let link = await one("app_links", { fu });
  const env: AppEnv = form.env === "staging" ? "staging" : "prod";
  // 🗑 انحذف من صفحة الطلاب عدنا (حسابه بالتطبيق انمسح وياه): التطبيق يطلعه من التلفون فوراً ويرجعه لشاشة الدخول
  if (!link && await (await import("./appDelete.ts")).appDeleted(fu)) return { needSchedule: false, pilot: false, deleted: true };
  // 🔁 نقلته من لوحة 1 للوحتنا (لو رجّعته): التطبيق ينقل تلفونه وحده للمسار الثاني ويعيد تشغيل نفسه
  const track = await (await import("./moveStudents.ts")).trackFor(fu, env).catch(() => null);
  if (track) return { pilot: false, needSchedule: false, track };
  // ↩️ رجع للوحة 1 وانشال من عدنا: يبقى برا لوحتنا لحد ما تنقله من جديد
  if (!link && await (await import("./moveStudents.ts")).returned(fu)) return { needSchedule: false, pilot: false };
  // 🚫 طالب التطبيق الرسمي (لوحة 1) ما ينضاف لطلابنا وحده من يفتح التطبيق (طلبه 2026-12-08: صاروا 362 بليلة وحدة).
  //    لوحتنا بيها بس اللي ينقلهم بإيده («🔁 نقل الطلاب» تدور بتطبيق صديقه مباشرة) والجدد من يفتح تسجيلهم
  if (!link && env !== "staging") return { needSchedule: false, pilot: false };
  if (!link) {
    const s = await readAppStudent(env, String(form.id), fu).catch(() => null);
    if (!s) return { needSchedule: false, pilot: false };
    await linkAppStudent(env, s);
    link = await one("app_links", { fu });
  } else if (String(link.updated ?? "") < addMinutes(stamp(), -SYNC_MIN)) {
    // كل ما يفتح التطبيق (أكثر شي مرة كل 10 دقايق): الفصول اللي اشتراها بالتطبيق والمعلومات الناقصة توصل للبوت،
    // حتى اللي ما يجرب التطبيق الجديد. إذا التطبيق ما رد، يبقى مثل ما هو ويتحدث بالمرة الجاية
    const s = await readAppStudent(env, String(form.id), fu).catch(() => null);
    if (s) await linkAppStudent(env, s).catch((e) => console.error("app sync", e));
  }
  const uid = Number(link?.uid);
  // 🆕 المنصة الجديدة (النسخة التجريبية = لوحتنا): كل طلابها ياخذون الواجهة الجديدة وحدهم، حتى لو انحذف تسجيله ورجع
  //    انسجل (طلبه 2026-12-04: «من أكتب رقمي يدخلني على اللوحة القديمة»)
  if (env === "staging" && uid && !await isPilot(uid)) await setPilot(uid, true);
  const pilot = await isPilot(uid);
  const { needsSchedule } = await import("./schedApi.ts");
  if (!pilot) return { pilot, needSchedule: false };
  // رمز تلفونه حتى يوصله إشعار على الشاشة (رسالة بالمحادثة أو إشعار جديد)
  if (form.push) await import("./appPush.ts").then((m) => m.savePushToken(uid, form.push)).catch((e) => console.error("push token", e));
  // علامات العدد فوك: إشعارات ما قراها، ورسائل بالمحادثة ما شافها
  const { unreadNotices } = await import("./notices.ts");
  const { unreadChat } = await import("./appChat.ts");
  // «يهمك هسه»: بطاقات الرئيسية
  const { nowCards } = await import("./appNow.ts");
  const now = await nowCards(uid).catch((e) => { console.error("now cards", e); return []; });
  // ⏰ منبه الامتحانات: التطبيق يحطه بالموبايل نفسه، ويعيده كل ما يفتح (فإذا تبدل موعد امتحان يتبدل المنبه)
  const { alarmsFor, toneFor } = await import("./examAlarm.ts");
  const alarms = await alarmsFor(uid).catch((e) => { console.error("alarms", e); return []; });
  // اشترى من المكتبة أو المكتب (بالبوت): التطبيق يفتحله الرئيسية حتى لو الشراء ما مسجل بالتطبيق نفسه
  const { ownedChapters } = await import("./notes.ts");
  // 🛒 المنصة الجديدة (التجريبية): حتى لو ما اشترى بعد، يروح لواجهتنا ومتجرنا، مو لشاشة الترحيب مال التطبيق القديم
  //    (متجرها ما يشتغل بالتجريبية: «حدث خطأ أثناء تحميل المتجر»، طلبه 2026-12-04: «ماكو يطلع لي مشتريات أقدر أشتريها»)
  const owns = (await ownedChapters(uid).catch(() => [])).length > 0;
  // 🏠 طالب الواجهة الجديدة يروح لرئيسيتنا دايماً، حتى قبل ما يشتري: ما يشوف شاشة الترحيب مال التطبيق القديم
  //    (طلبه 2026-12-06: «هاي من التطبيق القديم… يطلع لي الشاشة الرئيسية اللي اتفقنا عليها»). اللي ما اشتراه صفحاتنا تبينه مقفول
  const bought = env === "staging" || owns || pilot;
  // 🔑 بعده ما اشترى بس عنده طلب توصيل ينتظر كوده: «مشترياتي» تبقى مفتوحة إله بس، حتى يفعّل الكود (طلبه 2026-12-07)
  const codeWait = !owns && await codeWaiting(uid).catch(() => false);
  // 🔒 ولي الأمر ما استلم 3 درجات: التطبيق يقفل المحاضرات ويطلّع هاي الرسالة (طلبه 2026-11-29)
  const gl = await import("./guardianLock.ts");
  const guardLock = await gl.studyLocked(uid) ? gl.STUDY_LOCK : "";
  // 🖼 الشريط الإعلاني من صفحة الإشعارات (بعد نشر نسخة التطبيق الجديدة يبدل شريط التطبيق القديم)
  const slides = await (await import("./notices.ts")).slidesFor(uid).catch((e) => { console.error("slides", e); return []; });
  // 👨‍👧 ولي أمره مربوط بنظامنا؟ (تليگرام، لو فتح صفحته برمزه مرة وحدة على الأقل). لا: التطبيق يطلّعله «اربط ولي أمرك» بدل ربط تليگرام صديقه (طلبه 2026-12-04)
  const guardian = await (await import("./guardianPin.ts")).guardianReady(uid);
  // كلام الشريط وزر التواصل من «👨‍👧 ربط ولي الأمر» بلوحة التحكم (يتغيرن بلا تحديث للتطبيق).
  // الزر يفتح الواتساب لو التليگرام والرسالة مكتوبة بيها اسم الطالب الكامل (طلبه 2026-12-04)
  // 📝 شريط «ولي أمرك لازم يتواصل ويانا…» بس للي عنده امتحانات (اشترى امتحانات، لو محاضرات وامتحانات). محاضرات بس: ما يطلع (طلبه 2026-12-06)
  const hasExams = !!(await one("exam_access", { user_id: uid }).catch(() => null));
  // 🙈 شريط «ولي أمرك لازم يتواصل ويانا على الواتساب…» انشال من الرئيسية (طلب قصي العميري 2026-12-08: «شيلها هاي»).
  //    ولي الأمر هسه: الرمز من ملف الطالب ويكتبه بصفحة «ولي الأمر» بالتطبيق. حتى يرجع: GUARD_NOTE_ON = true
  const { GUARD_NOTE_ON } = await import("./guardLinkFlag.ts");
  const guardianNote = !GUARD_NOTE_ON || guardian || !hasExams ? null : await (await import("./guardianContact.ts")).guardianNote(String((await student(uid))?.name ?? ""), uid, (await student(uid))?.gender).catch((e) => { console.error("guardian note", e); return null; });
  // ✈️ الربط الإجباري: الطالب الجديد والمنقول ما يكمل بالتطبيق إلا يربط تليگرامه (الشكل ١، طلبه 2026-12-06).
  //    يطلع من يشتري أول فصل (محاضرات، امتحانات، لو الثنين)، مو وقت التسجيل (طلبه 2026-12-06: «من يشتري الفصول يصير ربط»)
  const tl = await import("./tgLink.ts");
  const tgLink = owns && await tl.needsTgLink(uid).catch(() => false) ? await tl.tgLinkUrl(uid) : "";
  // 🔒 owns: اشترى فصل فعلاً (توصيل لازم يتفعّل كوده). لا: الرئيسية تبين مساري والامتحانات والراصد وولي الأمر مقفولة (الشكل ١، طلبه 2026-12-06)
  return { pilot, bought, owns, codeWait, guardian, guardianNote, needSchedule: await needsSchedule(uid), notices: await unreadNotices(uid), chat: await unreadChat(uid), now, alarms, guardLock, slides, tgLink, ...(await toneFor(uid)) };
}

// ---------- مشاهدات المحاضرات (طلب الأستاذ 2026-11-17): التطبيق يبلغ البوت لما الطالب يفتح محاضرة ولوين وصل منها.
// open: فتحها مرة جديدة (العدد يزيد). prog: وصل لهذي النسبة (تبقى أعلى نسبة)
export async function lectureView(form: { id?: unknown; lecture?: unknown; title?: unknown; subject?: unknown; ev?: unknown; percent?: unknown }) {
  const fu = await verifyAppIdToken(form.id);
  if (!fu) return false;
  const link = await one("app_links", { fu });
  const lecture = String(form.lecture ?? "").trim().slice(0, 100);
  if (!link || !lecture) return false;
  const uid = Number(link.uid);
  const old = await one("lecture_views", { user_id: uid, lecture });
  const pct = Math.max(0, Math.min(100, Math.round(Number(form.percent) || 0)));
  const title = String(form.title ?? "").trim().slice(0, 200) || String(old?.title ?? "");
  await put("lecture_views", {
    user_id: uid, lecture, title, subject: String(form.subject ?? old?.subject ?? "").slice(0, 100),
    times: Number(old?.times ?? 0) + (form.ev === "open" ? 1 : 0), percent: Math.max(pct, Number(old?.percent ?? 0)),
    first_at: old?.first_at ?? stamp(), last_at: stamp(),
  });
  return true;
}
