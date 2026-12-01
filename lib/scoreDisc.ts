// 🎁 خصم التفوق بالسيطرة (طلبه 2026-12-01): الطالب اللي سيطرته تطلع نسبتها عالية (90% بالأصل) ياخذ خصم (2% بالأصل)
// على طلبه الجاي من البوت، وحده بدون كود. على المحاضرات والامتحانات بس: الملازم والدفاتر والتوصيل بلا خصم.
// مرة وحدة: ينحسب بأول طلب يكمله، وبعدها يخلص. إذا ربح خصم ثاني قبل ما يستعمله، يبقى واحد (الأعلى)
import { kvGet, kvSet, type Row } from "./db.ts";
import { kindsOf } from "./returnDisc.ts";
import { stamp } from "./util.ts";

export type ScoreDiscCfg = { on: boolean; pct: number; min: number };
const KEY = "score_disc";
const DEF: ScoreDiscCfg = { on: true, pct: 2, min: 90 };
const credKey = (uid: number) => `sdisc_${uid}`;
const gotKey = (uid: number, ch: string, block: number) => `sdisc_got_${uid}_${ch}_${block}`;
export type Credit = { pct: number; ch: string; at: string };

export async function scoreDiscCfg(): Promise<ScoreDiscCfg> {
  try {
    const o = JSON.parse((await kvGet(KEY)) || "{}") as Row;
    return {
      on: typeof o.on === "boolean" ? o.on : DEF.on,
      pct: Number(o.pct) >= 1 && Number(o.pct) <= 50 ? Number(o.pct) : DEF.pct,
      min: Number(o.min) >= 1 && Number(o.min) <= 100 ? Number(o.min) : DEF.min,
    };
  } catch { return { ...DEF }; }
}
/** يحفظ الإعدادات. يرجع سبب الرفض إذا القيمة غلط */
export async function saveScoreDiscCfg(p: Row): Promise<string | null> {
  const c = await scoreDiscCfg();
  if (p.on !== undefined) c.on = !!p.on;
  if (p.pct !== undefined) { const n = Number(p.pct); if (!Number.isInteger(n) || n < 1 || n > 50) return "نسبة الخصم من 1 لـ 50"; c.pct = n; }
  if (p.min !== undefined) { const n = Number(p.min); if (!Number.isInteger(n) || n < 1 || n > 100) return "النسبة المطلوبة بالسيطرة من 1 لـ 100"; c.min = n; }
  await kvSet(KEY, JSON.stringify(c));
  return null;
}

export async function creditOf(uid: number | null | undefined): Promise<Credit | null> {
  if (!uid) return null;
  try { const c = JSON.parse((await kvGet(credKey(uid))) || "null"); return c && Number(c.pct) > 0 ? c : null; } catch { return null; }
}

/** عبر سيطرة بنسبة pctScore: إذا تستاهل خصم، ينحفظله (مرة لكل سيطرة) وتوصله رسالة ولولي أمره. يرجع النسبة لو 0 */
export async function grantScoreDisc(uid: number, name: string, ch: string, block: number, pctScore: number, tell: (to: number, text: string) => Promise<unknown>, guardian?: number | null): Promise<number> {
  const c = await scoreDiscCfg();
  if (!c.on || pctScore < c.min) return 0;
  if (await kvGet(gotKey(uid, ch, block))) return 0;
  await kvSet(gotKey(uid, ch, block), stamp());
  const old = await creditOf(uid);
  if (!old || old.pct < c.pct) await kvSet(credKey(uid), JSON.stringify({ pct: c.pct, ch, at: stamp() } satisfies Credit));
  const first = name.split(" ")[0] || "";
  await tell(uid, `🎉 <b>مبروك ${first}!</b>\nجبت ${pctScore}% بسيطرة ${ch}، فحصلت <b>خصم ${c.pct}%</b> على طلبك الجاي من المتجر.\nالخصم ينحسب وحده (بدون كود) على المحاضرات والامتحانات، والملازم والتوصيل بدون خصم.`).catch(() => undefined);
  if (guardian) await tell(guardian, `🎉 ابنكم ${name} جاب ${pctScore}% بسيطرة ${ch}، وحصل خصم ${c.pct}% على طلبه الجاي من المتجر. عاشت إيده 🌹`).catch(() => undefined);
  return c.pct;
}

/** الخصم على المنتج؟ المحاضرات والامتحانات بس (مو الملازم والدفاتر) */
export const eligible = (name: unknown) => !!kindsOf(String(name ?? ""))?.kinds.length;
export const offOf = (price: number, pct: number) => Math.round((price * pct) / 100);

/** أسطر الطلب بعد خصم التفوق: كل سطر محاضرات أو امتحانات ينقص سعره pct%، ويتعلم sd */
export function withScoreDisc(items: Row[], credit: Credit | null): { items: Row[]; off: number } {
  if (!credit) return { items, off: 0 };
  let off = 0;
  const out = items.map((it) => {
    const price = Number(it.price);
    if (!eligible(it.name) || !(price > 0)) return it;
    const o = offOf(price, credit.pct);
    if (o <= 0) return it;
    off += o * Number(it.qty || 1);
    return { ...it, price: price - o, sd: credit.pct, ...(it.was ? {} : { sdWas: price }) };
  });
  return { items: out, off };
}
/** الطلب كمل بخصم التفوق: الخصم يخلص */
export async function useCredit(uid: number) { await kvSet(credKey(uid), "null"); }
