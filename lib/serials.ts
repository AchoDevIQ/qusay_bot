// 🔢 تسلسل الطالب (طلبه 2026-12-02): رقم ثابت لكل طالب ما يتكرر، النظام يعطيه وهو ما يختاره.
// طالب التطبيق: نفس تسلسله بنظام التطبيق (5 أرقام، 10000–99999)، ينقرا ويا معلوماته كل ما يفتح التطبيق.
// طالب البوت اللي ما عنده حساب تطبيق: تسلسل منا من 6 أرقام (100000 وفوك)، حتى ما يتصادم ويا أرقام التطبيق.
import { find, kvGet, kvSet, tx } from "./db.ts";

const MAP = "stu_serials", NEXT = "stu_serial_next", FIRST = 100000;

export async function serialsMap(): Promise<Record<string, number>> {
  try { const m = JSON.parse((await kvGet(MAP)) || "{}"); return m && typeof m === "object" ? m : {}; } catch { return {}; }
}
/** تسلسل التطبيق: ينحفظ ويا الطالب (ويتحدث إذا تغير بالتطبيق) */
export async function setAppSerial(uid: number, serial: unknown) {
  const n = Number(serial);
  if (!uid || !Number.isInteger(n) || n < 10000 || n > 99999) return;
  // بعملية وحدة: ما يصير اثنين يكتبون سوه ويضيع واحد
  await tx(async () => {
  const m = await serialsMap();
  if (m[String(uid)] === n) return;
  // نفس الرقم كان عند غيره (ما يصير بالتطبيق): ينشال من القديم
  for (const k of Object.keys(m)) if (m[k] === n) delete m[k];
  m[String(uid)] = n;
  await kvSet(MAP, JSON.stringify(m));
  });
}
/** طلاب البوت بلا حساب تطبيق وبلا تسلسل: ياخذون تسلسل منا بالترتيب (القديم أول) */
export async function ensureBotSerials(): Promise<Record<string, number>> {
  // بعملية وحدة: لو اثنين فتحوا صفحة الطلاب بنفس اللحظة، ما ياخذ طالبين نفس الرقم
  return await tx(async () => {
  const m = await serialsMap();
  const linked = new Set((await find("app_links")).map((r) => Number(r.uid)));
  const need = (await find("students", {}, { where: (r) => Number(r.user_id) > 0 && !(String(r.user_id) in m) && !linked.has(Number(r.user_id)), order: ["created"] }));
  if (!need.length) return m;
  let next = Math.max(FIRST, Number(await kvGet(NEXT)) || FIRST);
  const used = new Set(Object.values(m));
  for (const r of need) {
    while (used.has(next)) next++;
    m[String(r.user_id)] = next; used.add(next); next++;
  }
  await kvSet(MAP, JSON.stringify(m));
  await kvSet(NEXT, String(next));
  return m;
  });
}
