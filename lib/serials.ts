// 🔢 تسلسل الطالب (طلبه 2026-12-02): رقم ثابت لكل طالب ما يتكرر، النظام يعطيه وهو ما يختاره.
// التسلسل منا إحنا بس، لكل الطلاب (طلاب التطبيق والبوت سوه)، ونظام صديقه ما ينحسب («كأنما نسجلهم من جديد»).
// يبدي من 100000 ويمشي لقدام بترتيب التسجيل (الأقدم أول)، وما يرجع ولا يتكرر ولا يتغير.
import { find, kvGet, kvSet, tx } from "./db.ts";

const MAP = "stu_serials", NEXT = "stu_serial_next", FIRST = 100000;
// أول نسخة كانت تاخذ رقم التطبيق (5 أرقام) لطلاب التطبيق: ينشالن مرة وحدة وياخذون رقم منا
const OURS_ONLY = "stu_serial_ours";

export async function serialsMap(): Promise<Record<string, number>> {
  try { const m = JSON.parse((await kvGet(MAP)) || "{}"); return m && typeof m === "object" ? m : {}; } catch { return {}; }
}
/** كل طالب بلا تسلسل ياخذ رقم منا بالترتيب. بعملية وحدة: لو انفتحت الصفحة من مكانين بنفس اللحظة ما ياخذ طالبين نفس الرقم */
export async function ensureSerials(): Promise<Record<string, number>> {
  return await tx(async () => {
    const m = await serialsMap();
    let changed = false;
    if (!(await kvGet(OURS_ONLY))) {
      for (const k of Object.keys(m)) if (m[k] < FIRST) { delete m[k]; changed = true; }
      await kvSet(OURS_ONLY, "1");
    }
    const need = await find("students", {}, { where: (r) => Number(r.user_id) > 0 && !(String(r.user_id) in m), order: ["created", "user_id"] });
    if (!need.length) { if (changed) await kvSet(MAP, JSON.stringify(m)); return m; }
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
