// 📝 الطلاب الجدد اللي سجلوا من التطبيق: بدل رسالة بالبوت لكل طالب، رسالة وحدة باليوم لكل مسؤول وتتحدث وحدها
// (طلب قصي العميري 2026-12-07: «مو كل طالب يجيني، هي قائمة وتتحدث مثل التطبيق»).
// أول طالب باليوم توصل رسالة جديدة، والباقين ينضافون عليها بلا رسالة ثانية. إذا طالت هواية تنفتح رسالة ثانية لنفس اليوم
import { ADMIN_IDS } from "./config.ts";
import { kvGet, kvSet } from "./db.ts";
import { stamp, todayStr } from "./util.ts";

type Day = { mids: Record<string, number>; lines: string[]; part: number };
const KEY = (day: string) => `newreg_digest_${day}`;
const MAX = 3600; // حد تليگرام 4096 حرف للرسالة
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

let chain: Promise<unknown> = Promise.resolve();

/** النص اللي ينكتب بالرسالة (للفحص) */
export function digestText(lines: string[], part: number) {
  return `📝 <b>طلاب سجلوا من التطبيق اليوم${part > 1 ? ` (تكملة ${part})` : ""}: ${lines.length}</b>\n\n${lines.join("\n")}`;
}

/** طالب جديد سجل: ينضاف لقائمة اليوم وتتحدث الرسالة نفسها */
export function noteNewReg(r: { name?: unknown; curr?: unknown; grade?: unknown; gov?: unknown }) {
  const job = chain.then(() => add(r)).catch((e) => console.error("new reg digest", e));
  chain = job;
  return job;
}

async function add(r: { name?: unknown; curr?: unknown; grade?: unknown; gov?: unknown }) {
  const { send, edit } = await import("./telegram.ts");
  const day = todayStr();
  let d: Day = { mids: {}, lines: [], part: 1 };
  try { const j = JSON.parse((await kvGet(KEY(day))) ?? "null"); if (j && Array.isArray(j.lines)) d = j; } catch { /* يوم جديد */ }
  const line = `${d.lines.length + 1}. ${esc(String(r.name ?? ""))} · ${esc([r.curr, r.grade, r.gov].filter(Boolean).join(" · "))} · ${stamp().slice(11)}`;
  // طالت الرسالة: تبدي رسالة ثانية لنفس اليوم
  if (digestText([...d.lines, line], d.part).length > MAX && d.lines.length) d = { mids: {}, lines: [], part: d.part + 1 };
  d.lines.push(line.replace(/^\d+\./, `${d.lines.length + 1}.`));
  const text = digestText(d.lines, d.part);
  for (const a of ADMIN_IDS) {
    const mid = d.mids[String(a)];
    const ok = mid ? await edit(a, mid, text).catch(() => null) : null;
    if (!ok) {
      const m = await send(a, text).catch(() => null) as { message_id?: number } | null;
      if (m?.message_id) d.mids[String(a)] = m.message_id;
    }
  }
  await kvSet(KEY(day), JSON.stringify(d));
}
