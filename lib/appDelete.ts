// 🗑 حذف حساب الطالب بالتطبيق من زر الحذف عدنا (طلبه 2026-12-05: «من حذفته هنا غير ينحذف يم التطبيق همين،
// يروح حسابه من تلفون الطالب»، ووافق صريح على المسح من داتا التطبيق). نفس اللي تسويه لوحة التطبيق بزر «حذف الطالب»
// بالضبط، بنفس الترتيب:
//   ١. صفه بقاعدة التطبيق (بالداتا اللي حسابه مربوط بيها: التجربة لو الحقيقية)
//   ٢. حساب دخوله (رقمه ما يبقى مسجل، فيگدر يسجل من جديد)
//   ٣. أوراقه الجانبية (قفل الجهاز، إعداداته، مشترياته المفتوحة، رموز الإشعارات)
// وبعدها التطبيق بتلفونه يطلعه وحده: فوراً بالنسخة اللي تعرف علامة «deleted» (appState)، وخلال ساعة بالأكثر بالقديمة.
import { kvGet, kvSet, type Row } from "./db.ts";
import { PROJECT, type AppEnv } from "./appLink.ts";

const goneKey = (fu: string) => `app_deleted_${fu}`;
/** حسابه انمسح من عدنا؟ التطبيق يسأل بهذا حتى يطلعه من التلفون فوراً */
export const appDeleted = async (fu: string) => (await kvGet(goneKey(fu))) === "1";

/** أوراق الطالب الجانبية بقاعدة التطبيق (نفس قائمة لوحة التطبيق) */
const ARTIFACTS = (fu: string, id: string) => [
  `device_locks/${fu}`, `student_settings/${fu}`, `student_access/${fu}`, `photo_change_permissions/${fu}`, `qr_save_permissions/${fu}`,
  `fcm_tokens/${fu}`, `telegram_otps/${fu}`, `telegram_link_codes/${fu}_student`,
  ...(id ? [`active_exam_sessions/${id}`, `compensation_active/${id}`] : []),
];

async function authDelete(fu: string) {
  const { GoogleAuth } = await import("google-auth-library");
  const token = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getAccessToken().catch(() => null);
  if (!token) throw new Error("no token");
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:delete`, body = JSON.stringify({ localId: fu });
  let r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body });
  if (r.status === 403) r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-goog-user-project": PROJECT }, body });
  if (r.ok) return;
  const t = await r.text().catch(() => "");
  // الحساب أصلاً مو موجود: مثل ما انمسح
  if (/USER_NOT_FOUND/.test(t)) return;
  throw new Error(`accounts:delete ${r.status} ${t.slice(0, 200)}`);
}

type Result = { row: boolean; login: boolean };
async function real(link: Row): Promise<Result> {
  const env: AppEnv = link.env === "staging" ? "staging" : "prod", fu = String(link.fu);
  const { appDc } = await import("./appLectures.ts");
  const found = await appDc(env, "query ($fu: String!) { students(where: { firebaseUid: { eq: $fu } }, limit: 1) { id } }", { fu });
  const id = String((found.students as Row[] | undefined)?.[0]?.id ?? "");
  if (id) await appDc(env, "mutation ($id: UUID!) { student_delete(key: { id: $id }) }", { id }, true);
  await authDelete(fu);
  // الأوراق الجانبية: اللي ما موجودة ما تضر
  const { fsBase, call } = await import("./appDevice.ts");
  await Promise.all(ARTIFACTS(fu, id).map((p) => call("DELETE", `${fsBase(env)}/${p}`).catch((e) => console.error("app delete artifact", p, e))));
  return { row: !!id, login: true };
}
let impl: (link: Row) => Promise<Result> = real;
/** للفحوصات بس */
export const setAppDeleteForTest = (f: ((link: Row) => Promise<Result>) | null) => { impl = f ?? real; };

/** يمسح حسابه من التطبيق. ok = انمسح كله. إذا فشل، حذف البوت يبقى ماشي والسبب ينكتب بسجل السيرفر */
export async function deleteAppAccount(link: Row): Promise<boolean> {
  const fu = String(link?.fu ?? "");
  if (!fu) return false;
  try {
    await impl(link);
    await kvSet(goneKey(fu), "1");
    return true;
  } catch (e) {
    console.error("app account delete", fu, e);
    return false;
  }
}
