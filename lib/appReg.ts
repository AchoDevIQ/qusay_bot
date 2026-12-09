// تسجيل الطالب الجديد بالتطبيق بطريقة البوت (قرار الأستاذ 2026-11-17): الشروط وترتيب كلماتها، والمعلومات، والرمز السري.
// زر بيد صاحب البوت: مطفي = التسجيل القديم مال التطبيق، مشغّل = تسجيل البوت.
// البوت يسوي الحساب بالمكانين سوه: بنظام التطبيق (نفس الخطوات اللي يسويها التطبيق: حساب الدخول، معلوماته، منهجه ومركزه)
// حتى يدخل ويشوف المحاضرات، وبالبوت (رقم تطبيق جديد مربوط بحسابه). الرمز السري نفسه مال التطبيق، يطلع للطالب مرة وحدة.
// إذا وقف بالنص (نت أو خطأ بنظام التطبيق)، يكمل من نفس الخطوة لما يدوس مرة ثانية
import { ADMIN_IDS, CURRS } from "./config.ts";
import { kvGet, kvSet, one, put, type Row } from "./db.ts";
import { dcQuery, nextAppUid, type AppEnv } from "./appLink.ts";
import { hashPassword } from "./password.ts";
import { seal, unseal } from "./secretBox.ts";
import { student } from "./data.ts";
import { stamp } from "./util.ts";
import { ensure, need } from "./webApi.ts";

const KV = "app_reg_bot";
export const appRegOn = async () => (await kvGet(KV)) === "1";
export const setAppReg = async (on: boolean) => kvSet(KV, on ? "1" : "0");

/** مناطق بغداد بنظام التطبيق، مقسمة رصافة وكرخ (2026-12-01: قصي العميري ضافها بإعدادات التطبيق «baghdad_areas»، والأطراف
 *  توزعت على الجانبين). لازم تبقى نفس قائمة التطبيق بالضبط، لأن سيرفره يرفض أي منطقة مو بيها */
export const RUSAFA_DISTRICTS = ["الأعظمية", "الصليخ", "راغبة خاتون", "الوزيرية", "الكسرة", "باب المعظم", "باب الشيخ", "الفضل", "الشورجة", "السنك", "البتاوين", "السعدون", "العلوية", "الكرادة", "الكرادة داخل", "الكرادة خارج", "العرصات", "الجادرية", "المسبح", "الزيونة", "الغدير", "البلديات", "شارع فلسطين", "المستنصرية", "القاهرة", "الحبيبية", "بغداد الجديدة", "الأمين", "النعيرية", "المشتل", "الطالبية", "الشعب", "حي أور", "الحسينية", "الراشدية", "الصدر", "جميلة", "الكمالية", "الفضيلية", "المعامل", "العبيدي", "الرستمية", "الزعفرانية", "التسعين", "حي الأمانة", "البنوك", "حي سومر", "حي الوحدة", "الحيدرخانة", "الرشيد", "النهروان", "المدائن", "بسمايه"];
export const KARKH_DISTRICTS = ["المنصور", "اليرموك", "الحارثية", "حي الجامعة", "العدل", "الداودي", "حي الخضراء", "المأمون", "الكرخ القديمة", "الجعيفر", "الكريمات", "الشالجية", "العلاوي", "الصالحية", "حيفا", "العطيفية", "الكاظمية", "الحرية", "الشعلة", "الغزالية", "العامرية", "حي الجهاد", "حي الإعلام", "السيدية", "البياع", "حي العامل", "حي الرسالة", "الشرطة الرابعة", "الشرطة الخامسة", "أبو دشير", "حي التراث", "الدورة", "الصحة", "عرب جبور", "المعالف", "الوشاش", "الإسكان", "حي الفرات", "الرحمانية", "أبو غريب", "التاجي", "المحموديه", "اليوسفيه", "الطارمية", "الرضوانية", "هور رجب", "حي الحسين"];
export const BAGHDAD_DISTRICTS = [...RUSAFA_DISTRICTS, ...KARKH_DISTRICTS];
/** 🗺 مناطق بغداد من نظام التطبيق نفسه (التجريبي غير الحقيقي: 2026-12-04 التجريبي بيه 30 منطقة بس، فمنطقة مو بيه چانت توقف
 *  «إنشاء الحساب»). بترتيب قوائمنا وجانبها، واللي بالتطبيق ومو بقوائمنا تطلع بالجانبين. إذا ما انقرت: قوائمنا */
const distCache = new Map<AppEnv, { at: number; rusafa: string[]; karkh: string[] }>();
async function districtsFor(env: AppEnv) {
  const c = distCache.get(env);
  if (c && Date.now() - c.at < 600_000) return c;
  const set = new Set<string>();
  try {
    const { fsBase, call } = await import("./appDevice.ts");
    const r = await call("GET", `${fsBase(env)}/baghdad_areas?pageSize=100`);
    if (r.ok) {
      const j = await r.json() as Row;
      for (const d of (j.documents ?? []) as Row[]) for (const v of (d.fields?.districts?.arrayValue?.values ?? []) as Row[]) { const t = String(v.stringValue ?? "").trim(); if (t) set.add(t); }
    }
  } catch (e) { console.error("baghdad_areas", e); }
  const has = set.size ? (d: string) => set.has(d) : () => true;
  const extra = [...set].filter((d) => !BAGHDAD_DISTRICTS.includes(d));
  const out = { at: Date.now(), rusafa: [...RUSAFA_DISTRICTS.filter(has), ...extra], karkh: [...KARKH_DISTRICTS.filter(has), ...extra] };
  distCache.set(env, out);
  return out;
}
const GRADE: Record<string, string> = { "السادس العلمي": "sixth_preparatory", "الخامس العلمي": "fifth_preparatory" };
const GENDER: Record<string, string> = { "بنين": "ذكر", "بنات": "أنثى" };
const FN: Record<AppEnv, string> = { prod: "https://europe-west4-qmath-iq.cloudfunctions.net", staging: "https://api-staging.qusay-system.com" };

/** خطأ من نظام التطبيق: رسالته العربية تطلع للطالب كما هي */
class AppSysError extends Error {}
async function callFn(env: AppEnv, name: string, data: Row, idToken?: string): Promise<Row> {
  const r = await fetch(`${FN[env]}/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}) },
    body: JSON.stringify({ data }),
  });
  const j = (await r.json().catch(() => ({}))) as Row;
  if (!r.ok || j.error) throw new AppSysError(String(j.error?.message || `ما گدرنا نكمل التسجيل (${name})`));
  return (j.result ?? {}) as Row;
}
async function canSignIn(phone: string, password: string) {
  const key = process.env.APP_WEB_API_KEY;
  if (!key || !password) return false;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${phone}@qusay-system.com`, password, returnSecureToken: true }),
  }).catch(() => null);
  return !!r?.ok;
}
async function sealedPw(fu: string) {
  const v = await kvGet(`app_pw_${fu}`);
  return v ? unseal(String(v))?.toString("utf8") ?? "" : "";
}
/** تسجيل بدا من «إنشاء الحساب» وما كمل (لهذا الرقم بهالنسخة) */
async function pendingReg(env: AppEnv, phone: string) {
  const v = await kvGet(`appreg_${env}_${phone}`);
  if (!v) return null;
  try { const plain = unseal(String(v)); return plain ? JSON.parse(plain.toString("utf8")) as { fu: string; stage: number; r?: Row; district?: string } : null; } catch { return null; }
}
async function signIn(phone: string, password: string) {
  const key = process.env.APP_WEB_API_KEY;
  need(key, "التسجيل مو جاهز هسه، تواصل ويا الإدارة", 503);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${phone}@qusay-system.com`, password, returnSecureToken: true }),
  });
  const j = (await r.json().catch(() => ({}))) as Row;
  need(r.ok && j.idToken, "ما گدرنا نكمل التسجيل، حاول مرة ثانية", 502);
  return String(j.idToken);
}

/** منهج التطبيق المناسب لصفه: المنشور، واللي عنوانه بيه «السادس» أو «الخامس» */
async function pickCurriculum(env: AppEnv, tok: string, grade: string) {
  const list = ((await dcQuery(env, tok, "GetCurriculums", {})).curricula as Row[] ?? []).filter((c) => c.status === "published");
  need(list.length, "ماكو منهج منشور بالتطبيق، تواصل ويا الإدارة", 503);
  const word = grade.includes("الخامس") ? "الخامس" : "السادس";
  return String((list.find((c) => String(c.arabicTitle ?? "").includes(word)) ?? list[0]).id);
}
const STAFF_MSG = "هذا الرقم مسجل بالتطبيق كـ كادر (مصحح أو مراقب أو إدارة)، فما يصير يسجل بيه طالب. سجّل الطالب برقم ثاني";
/** صفة الحساب داخل مفتاح الدخول (طالب، مدرس، …). بلاها نظام التطبيق يرفض المناهج وإكمال المعلومات */
export function roleOf(idToken: string): string {
  try { return String((JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8")) as Row).role ?? ""); } catch { return ""; }
}
/** مركز التطبيق: نفس اسم مركزه بالبوت، أو الإلكتروني، أو أول مركز بمحافظته */
async function pickCenter(env: AppEnv, tok: string, r: Row) {
  const list = (await dcQuery(env, tok, "GetExamCenters", { signupVisible: true })).examCenters as Row[] ?? [];
  need(list.length, "ماكو مراكز امتحانية بالتطبيق، تواصل ويا الإدارة", 503);
  const mine = r.exam === "حضوري" && r.center_id ? String((await one("centers", { id: r.center_id }))?.name ?? "") : "";
  const online = /إلكتروني|الكتروني|اونلاين|أونلاين/;
  const hit = (mine && list.find((c) => String(c.name) === mine))
    || (r.exam !== "حضوري" && list.find((c) => online.test(String(c.name))))
    || list.find((c) => (c.provinces as string[] | undefined)?.includes(String(r.gov)))
    || list[0];
  return String(hit.id);
}

// طلبين ورا بعض لنفس الرقم ما يمشون سوه
const busy = new Set<string>();

export async function appRegAction(body: Row) {
  await ensure();
  // «نسيت الرمز» يشتغل حتى لو التسجيل الجديد مطفي
  if (body?.action === "forgot") return await forgotPassword(body.phone);
  // الدخول برقم التلفون بس (قرار قصي العميري 2026-12-04)
  if (body?.action === "phoneLogin") return await phoneLogin(body);
  need(await appRegOn(), "التسجيل الجديد من هنا مسدود هسه. ارجع وسجل من التطبيق", 403);
  // 🆕 «الطلاب الجدد على لوحتنا» شغّال: ينسجل ببيانات التجربة حتى لو تلفونه على الإصدار الرسمي، والتطبيق ينقله بعدين
  const env: AppEnv = body.env === "staging" || await (await import("./moveStudents.ts")).newToStagingOn() ? "staging" : "prod";
  const phone = String(body.phone ?? "").replace(/[\s-]/g, "");
  need(/^07\d{9}$/.test(phone), "رقم الهاتف غير صالح، ارجع واكتبه من جديد");
  const { loadTerms, termsRev } = await import("./terms.ts");
  const a = String(body.action ?? "info");
  if (a === "info") {
    const terms = await loadTerms();
    const { regFormData } = await import("./keyboards.ts");
    const dz = await districtsFor(env);
    return { terms, rev: termsRev(terms), registered: false, ...await regFormData(), districts: [...new Set([...dz.rusafa, ...dz.karkh])], bySide: { "الرصافة": dz.rusafa, "الكرخ": dz.karkh } };
  }
  need(a === "register", "أمر غير معروف");
  need(body.rev === termsRev(await loadTerms()), "تعليمات التسجيل تغيرت. ارجع وافتح التسجيل من جديد.", 409);
  const { checkAnswers } = await import("./terms.ts");
  checkAnswers(await loadTerms(), body.answers);
  const { studentFromForm } = await import("./student.ts");
  const form = (body.form ?? {}) as Row;
  const { errs, r } = await studentFromForm(form, false);
  if (errs.length) console.error("appreg form refused:", errs.join("، "));
  need(!errs.length, errs.join("، "));
  need(r.gender, "اختار بنين لو بنات");
  need(r.birth, "اختار تاريخ ميلادك: اليوم والشهر والسنة");
  need(r.phone1 === phone, "رقم هاتفك لازم نفس الرقم اللي دخلت بيه");
  need(CURRS.includes(String(r.curr)) && GRADE[String(r.grade)], "اختار المنهج وصفك");
  const district = String(form.dz ?? "").trim();
  if (r.gov === "بغداد") { const dz = await districtsFor(env); need((r.side === "الكرخ" ? dz.karkh : r.side === "الرصافة" ? dz.rusafa : [...dz.rusafa, ...dz.karkh]).includes(district), "اختار منطقتك من جانبك ببغداد"); }
  need(!busy.has(phone), "طلبك قيد التنفيذ، انتظر شوية");
  busy.add(phone);
  try { return await register(env, phone, r, district, env === "staging" && body.env !== "staging"); } finally { busy.delete(phone); }
}

async function register(env: AppEnv, phone: string, r: Row, district: string, fromProd = false) {
  // التقدم ينحفظ مشفر، حتى إذا وقف بالنص يكمل من نفس الخطوة
  const key = `appreg_${env}_${phone}`;
  const saved = await kvGet(key);
  let st: { fu: string; password: string; stage: number; r?: Row; district?: string } | null = null;
  try { const plain = saved ? unseal(saved) : null; st = plain ? JSON.parse(plain.toString("utf8")) : null; } catch { st = null; }
  const keep = async () => kvSet(key, seal(JSON.stringify(st)));
  try {
    if (st) {
      // 🔑 دخول الرقم بدّل الرمز من وقف التسجيل: ناخذ الجديد
      const pw = await sealedPw(st.fu);
      if (pw) st.password = pw;
      // 🗑 الحساب انمسح من لوحة التطبيق بعد ما وقف التسجيل: نبدي من جديد
      if (!await canSignIn(phone, st.password)) {
        const found = await idToolkit("accounts:lookup", { email: [`${phone}@qusay-system.com`] }).catch(() => null);
        if (!((found?.users as Row[] | undefined) ?? []).length) { st = null; await kvSet(key, ""); }
      }
    }
    if (!st) {
      // 🛑 رقم كادر بالتطبيق: نوقف قبل ما نلمس حسابه (نظام التطبيق كان يبدّل رمزه ويربط بيه سجل طالب). 2026-12-06 رقم مصحح ومراقب
      const had = await idToolkit("accounts:lookup", { email: [`${phone}@qusay-system.com`] }).catch(() => null);
      const attrs = String(((had?.users as Row[] | undefined) ?? [])[0]?.customAttributes ?? "");
      let was = ""; try { was = String((JSON.parse(attrs || "{}") as Row).role ?? ""); } catch { /* */ }
      need(!was || was === "student", STAFF_MSG, 409);
      // ١. حساب الدخول بالتطبيق (يرجع الرمز السري)
      const made = await callFn(env, "createStudentAuthAccount", { phone });
      st = { fu: String(made.uid), password: String(made.password), stage: 1 };
    }
    st.r = r; st.district = district;
    await keep();
    const tok = await signIn(phone, st.password);
    if (st.stage < 2) {
      // ٢. معلوماته بالتطبيق. إذا انضافت من دوسة قبل (والجواب ما وصل)، نظام التطبيق يگول «يوجد سجل طالب…»: نعتبرها خلصت ونكمل
      await callFn(env, "signupCreateAccount", {
        fullName: r.name, parentPhone: r.phone2, province: r.gov, gender: GENDER[String(r.gender)] ?? r.gender, birthDate: r.birth,
        profilePhotoUrl: "", acceptedTermIds: [], gradeLevel: GRADE[String(r.grade)],
        ...(r.gov === "بغداد" ? { district } : {}), ...(String(r.area ?? "").trim() ? { addressDetails: String(r.area).trim() } : {}),
      }, tok).catch((e) => { if (e instanceof AppSysError && /يوجد سجل طالب مرتبط/.test(e.message)) return {}; throw e; });
      st.stage = 2;
      await keep();
    }
    if (st.stage < 3) {
      // ٣. منهجه ومركزه بالتطبيق (يصير حسابه فعال)
      const tok2 = await signIn(phone, st.password);
      // 🪪 نظام التطبيق لازم يعطي الحساب صفة «طالب» من ينخلق. إذا ما انعطت يرفض كل شي بعدها، فنكتب السبب ونگول للطالب بوضوح (2026-12-06: «صار خطأ» على رقم قصي العميري بنظام التطبيق الحقيقي)
      const role = roleOf(tok2);
      if (role !== "student") {
        console.error(`appreg no student role (${env}): role=${role || "ماكو"}`);
        need(false, role ? STAFF_MSG : "حسابك انفتح بالتطبيق بس بعده ما تفعّل كطالب. هذا مو من رقمك، الإدارة راح تصلحه، وبعدها دوس «إنشاء الحساب» مرة ثانية", 409);
      }
      await callFn(env, "completeStudentProfile", { curriculumId: await pickCurriculum(env, tok2, String(r.grade)), track: r.curr === "إنجليزي" ? "english" : "arabic", examCenterId: await pickCenter(env, tok2, r) }, tok2);
      st.stage = 3;
      await keep();
    }
    // 🚪 سجل من الإصدار الرسمي (لوحة 1) وزر «🆕 الطلاب الجدد على لوحتنا» مطفي: حسابه بالتطبيق بس، ما ينضاف لطلابنا.
    // قصي العميري 2026-12-09: «الطلاب الجدد بعدني ما سامح لهم يسجلون بالتجريبي 2». الرمز ينحفظ حتى الدخول برقمه يرجعه نفسه
    if (env === "prod") {
      await keepPw(st.fu, st.password);
      await kvSet(key, "");
      return { password: st.password, phone };
    }
    // ٤. بالبوت: رقم تطبيق جديد مربوط بحسابه، ومعلوماته، ورمزه (مشفر)
    const link = await one("app_links", { fu: st.fu });
    const uid = link ? Number(link.uid) : await nextAppUid();
    if (!await student(uid)) {
      const { saveStudent } = await import("./student.ts");
      await saveStudent(uid, "", r, null);
    }
    await put("app_links", { fu: st.fu, uid, env, chapters: "[]", created: link?.created ?? stamp(), updated: stamp() });
    // 🆕 سجل بطريقة البوت: ياخذ الواجهة الجديدة وحده
    await (await import("./appLink.ts")).setPilot(uid, true);
    await put("student_pass", { user_id: uid, hash: hashPassword(st.password), created: stamp() });
    // دخول الرقم يرجع نفس الرمز (ما يبدله)
    await keepPw(st.fu, st.password);
    const { logActivity } = await import("./access.ts");
    await logActivity(uid, fromProd ? "📝 سجل من التطبيق بطريقة البوت، وانسجل بلوحتنا (🆕 الطلاب الجدد على لوحتنا)" : "📝 سجل من التطبيق بطريقة البوت");
    // تلفونه على الإصدار الرسمي: التطبيق ينقله لإصدار التجريب من يفتح
    if (fromProd) await (await import("./moveStudents.ts")).markNewStaging(st.fu);
    await kvSet(key, "");
    // 📝 بالبوت: قائمة وحدة باليوم تتحدث، مو رسالة لكل طالب (طلبه 2026-12-07)
    await (await import("./regDigest.ts")).noteNewReg(r);
    return { password: st.password, phone };
  } catch (e) {
    // 🧾 السبب ينكتب بسجل السيرفر (بلا رقم الطالب)، حتى نعرف وين وقف (طلبه 2026-12-04: «أدوس إنشاء حساب وما يوديني للخطوة الثالثة»)
    console.error(`appreg register failed at stage ${st?.stage ?? 0} (${env}):`, e instanceof Error ? e.message : e);
    if (e instanceof AppSysError) {
      const msg = e.message;
      // نظام التطبيق يطلب ربط تليگرام (محظور): الإدارة لازم تطفي هذا الشرط
      if (/تيليغرام|تليگرام|تلغرام/.test(msg)) need(false, "التسجيل وقف لأن نظام التطبيق يطلب ربط تليگرام. تواصل ويا الإدارة، وبعدها دوس «إنشاء الحساب» مرة ثانية", 409);
      need(false, msg, 400);
    }
    throw e;
  }
}

// ---------- «نسيت الرمز السري» (قرار الأستاذ 2026-11-17: الطالب يطلب، وصاحب البوت يرسله)
/** الطالب بشاشة الدخول: طلبه يوصل لصفحة «🔑 طلبات كلمة المرور». الجواب نفسه دايماً حتى ما ينعرف الرقم مسجل لو لا */
export async function forgotPassword(phoneRaw: unknown) {
  const phone = String(phoneRaw ?? "").replace(/[\s-]/g, "");
  need(/^07\d{9}$/.test(phone), "رقم الهاتف غير صالح");
  const { find } = await import("./db.ts");
  const linked = new Set((await find("app_links")).map((l) => Number(l.uid)));
  const s = (await find("students")).find((x) => linked.has(Number(x.user_id)) && String(x.phone1 ?? "") === phone);
  const notice = "✅ وصل طلبك للإدارة. راح يتواصلون وياك ويدزولك رمز جديد.";
  if (!s) {
    // رقم ما موجود بالبوت (طالب ما فتح التطبيق الجديد): الإدارة تنبلغ مرة باليوم، وتغيره من لوحة التطبيق
    const k = `forgot_${phone}`, today = stamp().slice(0, 10);
    if ((await kvGet(k)) !== today) {
      await kvSet(k, today);
      try {
        const { send } = await import("./telegram.ts");
        for (const a of ADMIN_IDS) await send(a, `🔑 الرقم ${phone} نسى رمزه السري بالتطبيق، وما موجود بالبوت. غيّره من لوحة التطبيق.`);
      } catch (e) { console.error(e); }
    }
    return { notice };
  }
  const uid = Number(s.user_id);
  if (await one("pass_requests", { user_id: uid })) return { notice };
  await put("pass_requests", { user_id: uid, created: stamp() });
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, "🔑 طلب رمز سري جديد من شاشة الدخول بالتطبيق");
  try {
    const { send } = await import("./telegram.ts");
    const { staffIds } = await import("./data.ts");
    for (const a of new Set([...ADMIN_IDS, ...await staffIds("students")])) await send(a, `🔑 <b>${s.name}</b> نسى رمزه السري بالتطبيق.\nلوحة التحكم ← 🔑 طلبات كلمة المرور`);
  } catch (e) { console.error(e); }
  return { notice };
}

// ---------- 📱 الدخول برقم التلفون بس (قرار قصي العميري 2026-12-04: «بس رقم تليفون»)
// الطالب يكتب رقمه ويدخل، بلا رمز سري. الحماية الوحيدة قفل الجهاز: حسابه مقفول على أول تلفون دخل منه،
// ونفس قواعد سيرفر التطبيق (registerDeviceLock): بلا قفل، نفس الجهاز، أكثر من جهاز، إذن تبديل → يدخل. غيرها → يرفض.
// الخطر اللي قبله: رقم ما دخل منه أحد قبل، أي واحد يعرفه يگدر يدخل أول. الطالب يتصل، والإدارة تعيد تعيين جهازه.
// الرمز السري يبقى موجود بحساب التطبيق، بس الطالب ما يشوفه: البوت يسوي رمز مرة وحدة وينحفظ عدنا مقفول (seal)،
// وكل دخول بعدها يرجع نفس الرمز، حتى ما ينطرد من أجهزته الثانية (تغيير الرمز يطلع الحساب من كل الأجهزة).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pwKey = (fu: string) => `app_pw_${fu}`;
// ⏱ وكت حفظنا الرمز: إذا رمز حسابه انبدل من مكان ثاني بعده (مثل دخوله من نظام صديقه)، نسختنا قديمة وما نرجعها
const pwAtKey = (fu: string) => `app_pw_at_${fu}`;
/** نحفظ نسخة الرمز اللي يرجعها الدخول بالرقم، ويا وكت حفظها */
const keepPw = async (fu: string, password: string) => { await kvSet(pwKey(fu), seal(password)); await kvSet(pwAtKey(fu), String(Date.now())); };
/** نسختنا بعدها هي رمز حسابه؟ (لا، إذا انبدل بعد ما حفظناها بأكثر من دقيقة) */
export const pwStillOurs = (savedAt: unknown, passwordUpdatedAt: unknown) => {
  const at = Number(savedAt), upd = Number(passwordUpdatedAt);
  if (!at) return false;
  return !upd || upd <= at + 60_000;
};
const tries = new Map<string, number[]>();
/** حد للمحاولات: 6 لكل رقم و20 لكل جهاز بالساعة، حتى ما أحد يجرب أرقام وراء بعض */
function tooMany(key: string, max: number) {
  const now = Date.now(), list = (tries.get(key) ?? []).filter((t) => now - t < 3600_000);
  list.push(now); tries.set(key, list);
  if (tries.size > 5000) for (const [k, v] of tries) if (!v.some((t) => now - t < 3600_000)) tries.delete(k);
  return list.length > max;
}
async function idToolkit(path: string, body: Row) {
  const { GoogleAuth } = await import("google-auth-library");
  const token = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getAccessToken().catch(() => null);
  need(token, "ما گدرنا ندخلك هسه، حاول بعد شوية", 503);
  const url = `https://identitytoolkit.googleapis.com/v1/projects/qmath-iq/${path}`, data = JSON.stringify(body);
  let r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: data });
  if (r.status === 403) r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-goog-user-project": "qmath-iq" }, body: data });
  if (!r.ok) console.error("identitytoolkit", path, r.status, await r.text().catch(() => ""));
  need(r.ok, "ما گدرنا ندخلك هسه، حاول بعد شوية", 502);
  return await r.json() as Row;
}
/** يقرر مثل سيرفر التطبيق: هذا الجهاز يگدر يدخل لهذا الحساب؟ */
export function deviceAllowed(lock: Row | null, multi: boolean, globalBypass: boolean, device: string) {
  if (globalBypass || multi || !lock) return true;
  const id = String(lock.deviceId ?? "");
  return id === device || lock.exempt === true || (!!id && !UUID.test(id)) || lock.allowSwitch === true;
}
const fsFields = (j: Row | null) => {
  const f = (j?.fields ?? {}) as Record<string, Row>, out: Row = {};
  for (const [k, v] of Object.entries(f)) out[k] = v.stringValue ?? v.booleanValue ?? v.timestampValue ?? null;
  return out;
};
export async function phoneLogin(body: Row) {
  const phone = String(body?.phone ?? "").replace(/[\s-]/g, "");
  need(/^07\d{9}$/.test(phone), "رقم الهاتف غير صالح، ارجع واكتبه من جديد");
  const device = String(body?.device ?? "").trim();
  need(UUID.test(device), "حدّث التطبيق وجرب مرة ثانية");
  const env: AppEnv = body.env === "staging" ? "staging" : "prod";
  need(!tooMany(`p${phone}`, 6) && !tooMany(`d${device}`, 20), "حاولت هواية مرات. انتظر ساعة وجرب مرة ثانية", 429);
  const found = await idToolkit("accounts:lookup", { email: [`${phone}@qusay-system.com`] });
  const user = (found.users as Row[] | undefined)?.[0];
  need(user?.localId, "هذا الرقم ما مسجل. ارجع وسوي حساب جديد", 404);
  need(!user!.disabled, "حسابك موقوف. تواصل ويا الإدارة", 403);
  const fu = String(user!.localId);
  const { fsBase, call } = await import("./appDevice.ts");
  const base = fsBase(env);
  const [lockR, setR, polR] = await Promise.all([
    call("GET", `${base}/device_locks/${encodeURIComponent(fu)}`),
    call("GET", `${base}/student_settings/${encodeURIComponent(fu)}`),
    call("GET", `${base}/global_settings/device_policy`),
  ]);
  for (const r of [lockR, setR, polR]) need(r.ok || r.status === 404, "ما گدرنا ندخلك هسه، حاول بعد شوية", 502);
  const lock = lockR.ok ? fsFields(await lockR.json() as Row) : null;
  const multi = setR.ok && fsFields(await setR.json() as Row).allowMultipleDevices === true;
  const bypass = polR.ok && fsFields(await polR.json() as Row).emergencyAllowMultipleDevices === true;
  need(deviceAllowed(lock, multi, bypass, device), "حسابك مقفول على تلفون ثاني. إذا بدلت تلفونك، تواصل ويا الإدارة حتى يفتحوه على تلفونك الجديد", 403);
  // 📝 «إنشاء الحساب» وقف بالنص: يكمل هنا، حتى ما يروح لتكملة التسجيل القديمة مال التطبيق (طلبه 2026-12-04)
  const half = await pendingReg(env, phone);
  if (half && half.fu === fu) {
    need(half.r, "تسجيلك ما كمل. تواصل ويا الإدارة حتى يكملوه", 409);
    need(!busy.has(phone), "طلبك قيد التنفيذ، انتظر شوية");
    busy.add(phone);
    try { return { password: (await register(env, phone, half.r!, String(half.district ?? ""))).password }; } finally { busy.delete(phone); }
  }
  return { password: await samePassword(fu, user!) };
}

/** نفس الرمز المحفوظ، وإذا ما عنده (أول مرة)، رمز جديد بحساب التطبيق */
async function samePassword(fu: string, user: Row) {
  let password = "";
  const sealed = await kvGet(pwKey(fu));
  // 🔑 إذا رمزه انبدل من نظام صديقه بعد ما حفظنا نسختنا، القديمة ترجع «الرمز غلط»: نسويله رمز جديد (طلع لقصي العميري 2026-12-08)
  if (sealed && pwStillOurs(await kvGet(pwAtKey(fu)), user.passwordUpdatedAt)) password = unseal(String(sealed))?.toString("utf8") ?? "";
  if (!password) {
    const { newPassword } = await import("./password.ts");
    password = newPassword() + newPassword();
    await idToolkit("accounts:update", { localId: fu, password });
    await keepPw(fu, password);
  }
  return password;
}

/** 🔑 «رمز دخوله» للإدارة (قصي العميري 2026-12-09): الطالب المنقول تلفونه على الإصدار الرسمي، وهذا يطلب الرمز مرة وحدة قبل ما ينقل التلفون.
 *  نفس الرمز اللي يرجعه الدخول بالرقم، فما ينطرد من أجهزته. إذا ما عنده رمز محفوظ، ينسوى واحد جديد */
export async function appLoginPassword(uid: number) {
  const link = await one("app_links", { uid });
  need(link?.fu, "هذا الطالب ما مربوط بالتطبيق", 404);
  const fu = String(link!.fu);
  const found = await idToolkit("accounts:lookup", { localId: [fu] });
  const user = (found.users as Row[] | undefined)?.[0];
  need(user?.localId, "حسابه بالتطبيق ما موجود", 404);
  need(!user!.disabled, "حسابه بالتطبيق موقوف", 403);
  const password = await samePassword(fu, user!);
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, "🔑 الإدارة شافت رمز دخوله للتطبيق");
  return { password, phone: String(user!.email ?? "").split("@")[0] };
}

/** رمز جديد لطالب التطبيق: يتغير بحساب التطبيق نفسه (يحتاج صلاحية على مشروع التطبيق)، وينحفظ بالبوت، ويوصله بمحادثته */
export async function resetAppPassword(uid: number) {
  const link = await one("app_links", { uid });
  need(link?.fu, "هذا الطالب ما مربوط بالتطبيق", 404);
  const { newPassword } = await import("./password.ts");
  const password = newPassword();
  const { GoogleAuth } = await import("google-auth-library");
  const token = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getAccessToken().catch(() => null);
  need(token, "ما گدرنا نغير الرمز هسه، حاول بعد شوية", 503);
  const url = "https://identitytoolkit.googleapis.com/v1/projects/qmath-iq/accounts:update";
  const body = JSON.stringify({ localId: String(link!.fu), password });
  let r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body });
  if (r.status === 403) r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-goog-user-project": "qmath-iq" }, body });
  if (!r.ok) {
    console.error("app password reset", r.status, await r.text().catch(() => ""));
    need(false, r.status === 403 ? "ما گدرنا نغير الرمز: البوت بعده ما عنده صلاحية تغيير الرموز على مشروع التطبيق" : "ما گدرنا نغير الرمز، حاول مرة ثانية", r.status === 403 ? 403 : 502);
  }
  await keepPw(String(link!.fu), password);
  const { remove } = await import("./db.ts");
  await put("student_pass", { user_id: uid, hash: hashPassword(password), created: stamp() });
  await remove("pass_requests", { user_id: uid });
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, "🔑 انعمله رمز سري جديد");
  try {
    const { send } = await import("./telegram.ts");
    await send(uid, `🔑 <b>رمزك السري الجديد</b>\n\n<code>${password}</code>\n\nادخل بيه للتطبيق ويا رقمك. الرمز القديم ما يشتغل بعد.`);
  } catch (e) { console.error(e); }
  const s = await student(uid);
  return { id: uid, name: String(s?.name ?? ""), phone: String(s?.phone1 ?? ""), password };
}
