// 🧹 يشيل الطالب من عدنا كله: معلوماته، كلمته، فصوله المفتوحة، ولي أمره، جدوله وامتحاناته، ورسائله.
// نفس اللي يسويه زر «🗑 حذف» بصفحة الطلاب، وبيه «↩️ رجّعه للوحة 1» يشيل المنقول من لوحتنا (طلبه 2026-12-05:
// «أنا رجعته للوحة، شلون يبقى بلوحتنا؟ المفروض يختفي»). حسابه بالتطبيق ما ينلمس هنا أبداً، والبيعات تبقى بسجلها
import { remove, setSession } from "./db.ts";

export async function wipeOurs(id: number) {
  await remove("students", { user_id: id });
  await remove("student_pass", { user_id: id });
  await remove("pass_requests", { user_id: id });
  await remove("exam_access", { user_id: id });   // إذا رجع يسجل، يبدي مثل طالب جديد
  await remove("guardians", { student_id: id });
  await remove("schedules", { user_id: id });
  await remove("sched_items", { user_id: id });
  await remove("app_msgs", { uid: id });
  await setSession(id, "", {});
}
