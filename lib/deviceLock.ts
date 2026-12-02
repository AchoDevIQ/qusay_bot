// قفل الجهاز: صفحات الطالب تشتغل على أول جهاز يفتحها بس. جهاز ثاني ينرفض لحد ما الإدارة تفك القفل من صفحة الطالب.
// الجهاز يتعرف برقم عشوائي تحفظه الصفحة بذاكرة تلگرام على الجهاز (DeviceStorage). الكادر وأولياء الأمور بدون قفل
import { one, put, remove } from "./db.ts";
import { logActivity } from "./access.ts";
import { isStaff, student } from "./data.ts";
import { ADMIN_IDS } from "./config.ts";
import { stamp } from "./util.ts";
import { isAppKey, verifyOwnerView } from "./webAuth.ts";
import { need } from "./webApi.ts";

export const LOCKED_TEXT = "🔒 حسابك مفتوح على جهاز ثاني. الحساب يشتغل على جهاز واحد بس. إذا بدلت جهازك تواصل ويا قصي العميري حتى يفك القفل.";
const DEVICE_RE = /^[A-Za-z0-9-]{16,64}$/;

// ضد التسريب: صفحة امتحاناتي (الامتحان وملفاته والاعتراضات وملفات المحاضرات) تشتغل بس من تلگرام الموبايل،
// لأن الموبايل يمنع تصوير الشاشة وتلگرام الكمبيوتر ما يمنع. الصفحة تدز نوع الجهاز اللي يعطيه تلگرام.
// الطلاب التجريبيين (أرقام سالبة) والكادر مستثنين حتى صاحب البوت يگدر يجرب من الكمبيوتر
export const PHONE_TEXT = "📱 هاي الصفحة تنفتح بس من تلگرام الموبايل. ما تشتغل بتلگرام الكمبيوتر ولا بالمتصفح.";
const PHONES = new Set(["android", "android_x", "ios"]);
export async function checkPhone(uid: number, pf: unknown) {
  // صاحب البوت دائماً، حتى وهو «👁 يشوف كطالب» (طلبه 2026-12-01: «يقول لي حسابك مفتوح بجهاز ثاني»)
  if (uid < 0 || ADMIN_IDS.includes(uid) || await isStaff(uid)) return;
  // من التطبيق: التطبيق يمنع تصوير الشاشة ويقفل الحساب على جهاز واحد
  if (typeof pf === "string" && pf.startsWith("app.") && isAppKey(uid, pf.slice(4))) return;
  // 👁 صاحب البوت فاتح حساب الطالب برابط «افتح حسابه بتلفوني»
  if (typeof pf === "string" && pf.startsWith("own.") && verifyOwnerView(uid, pf.slice(4))) return;
  need(PHONES.has(String(pf ?? "")), PHONE_TEXT, 403);
}

export async function checkDevice(uid: number, raw: unknown) {
  // طلاب التجربة (أرقام سالبة) يفتحهم صاحب البوت من أي جهاز، مثل checkPhone
  // صاحب البوت دائماً، حتى وهو «👁 يشوف كطالب»: يجرب من اللابتوب والتلفون سوه
  if (uid < 0 || ADMIN_IDS.includes(uid) || await isStaff(uid) || !await student(uid)) return;
  const dev = String(raw ?? "").trim();
  if (dev.startsWith("app-") && isAppKey(uid, dev.slice(4))) return;
  // 👁 صاحب البوت فاتح حساب الطالب: ما يتقفل حساب الطالب على تلفونه
  if (dev.startsWith("own-") && verifyOwnerView(uid, dev.slice(4))) return;
  need(DEVICE_RE.test(dev), "حدّث تلگرام وافتح الصفحة من جديد", 400);
  const row = await one("student_devices", { user_id: uid });
  if (!row) { await put("student_devices", { user_id: uid, device: dev, at: stamp(), tried: null }); return; }
  if (row.device === dev) return;
  // نسجل المحاولة مرة وحدة باليوم حتى الإدارة تشوفها بسجل الطالب
  const today = stamp().slice(0, 10);
  if (!String(row.tried ?? "").startsWith(today)) {
    await put("student_devices", { ...row, tried: stamp() });
    await logActivity(uid, "🔒 حاول يفتح صفحاته من جهاز ثاني وانرفض");
  }
  need(false, LOCKED_TEXT, 423);
}

export async function deviceOf(uid: number) {
  const row = await one("student_devices", { user_id: uid });
  return row ? { at: row.at as string, tried: (row.tried ?? "") as string } : null;
}
export async function unlockDevice(uid: number) {
  await remove("student_devices", { user_id: uid });
  await logActivity(uid, "🔓 الإدارة فكت قفل الجهاز، وأول جهاز يفتح الصفحات ينقفل عليه");
}
