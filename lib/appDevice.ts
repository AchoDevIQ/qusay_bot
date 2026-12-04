// 📱 جهاز التطبيق من ملف الطالب (طلبه 2026-12-02: «اريد افوت جهة واحدة»): نفس اللي تسويه لوحة صديقه بالضبط،
// بس من لوحتنا. كلها بقاعدة بيانات التطبيق (Firestore بمشروع qmath-iq، بنفس رقم حساب الطالب بالتطبيق):
//   🔄 إعادة تعيين الجهاز = يمسح device_locks/<رقمه>، فأول جهاز يدخل منه بعدها ينقفل عليه.
//   📲 أكثر من جهاز = student_settings/<رقمه>.allowMultipleDevices
//   🛡 حماية الشاشة = student_settings/<رقمه>.disableScreenRecording (الأصل شغالة)
// يحتاج إذن «Cloud Datastore User» للبوت على مشروع التطبيق.
import { one } from "./db.ts";
import { need } from "./webApi.ts";
import { PROJECT } from "./appLink.ts";

const DB: Record<string, string> = { staging: "staging", prod: "(default)" };
type Tok = () => Promise<string | null>;
let tokenFn: Tok = async () => {
  const { GoogleAuth } = await import("google-auth-library");
  return await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/datastore"] }).getAccessToken().catch(() => null) ?? null;
};
/** للاختبارات */
export const setAppDeviceToken = (f: Tok) => { tokenFn = f; };

export async function target(uid: number) {
  const link = await one("app_links", { uid });
  need(link?.fu, "هذا الطالب ما عنده حساب بالتطبيق", 404);
  const db = DB[String(link!.env)] ?? DB.prod;
  return `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(db)}/documents`;
}
export async function call(method: string, url: string, body?: unknown) {
  const token = await tokenFn();
  need(token, "ما گدرنا نوصل للتطبيق هسه، حاول بعد شوية", 503);
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (r.status === 403) need(false, "البوت بعده ما عنده إذن على قاعدة بيانات التطبيق", 503);
  return r;
}
/** قاعدة Firestore مال التطبيق حسب البيانات (الحقيقية لو التجربة) */
export const fsBase = (env: "prod" | "staging") => `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(DB[env])}/documents`;
export const fuOf = async (uid: number) => encodeURIComponent(String((await one("app_links", { uid }))!.fu));

/** حالة جهازه بالتطبيق: مقفول على جهاز؟ ومنين؟ وأكثر من جهاز، وحماية الشاشة */
export async function appDeviceState(uid: number) {
  const base = await target(uid), fu = await fuOf(uid);
  const [lock, set] = await Promise.all([call("GET", `${base}/device_locks/${fu}`), call("GET", `${base}/student_settings/${fu}`)]);
  const lj = lock.ok ? await lock.json() as { fields?: Record<string, Record<string, unknown>> } : null;
  const sj = set.ok ? await set.json() as { fields?: Record<string, Record<string, unknown>> } : null;
  const lf = lj?.fields ?? {}, sf = sj?.fields ?? {};
  return {
    locked: !!lj,
    platform: String(lf.platform?.stringValue ?? ""),
    lockedAt: String(lf.lockedAt?.timestampValue ?? "").slice(0, 16).replace("T", " "),
    multi: sf.allowMultipleDevices?.booleanValue === true,
    protect: sf.disableScreenRecording?.booleanValue !== false,
  };
}
/** 🔄 إعادة تعيين الجهاز */
export async function resetAppDevice(uid: number) {
  const base = await target(uid), fu = await fuOf(uid);
  const r = await call("DELETE", `${base}/device_locks/${fu}`);
  need(r.ok || r.status === 404, "ما انعادت، حاول مرة ثانية");
}
/** 📲 أكثر من جهاز / 🛡 حماية الشاشة */
export async function setAppDeviceSetting(uid: number, field: "allowMultipleDevices" | "disableScreenRecording", on: boolean) {
  const base = await target(uid), fu = await fuOf(uid);
  const r = await call("PATCH", `${base}/student_settings/${fu}?updateMask.fieldPaths=${field}&updateMask.fieldPaths=updatedAt`,
    { fields: { [field]: { booleanValue: on }, updatedAt: { timestampValue: new Date().toISOString() } } });
  need(r.ok, "ما انحفظ، حاول مرة ثانية");
}
