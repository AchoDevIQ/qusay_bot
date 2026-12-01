// 🎁 فصل تجربة ببلاش (طلبه 2026-12-01: «يفتح له فصل ببلاش تجريبي» حتى يجرب السؤال العلمي بالتطبيق كطالب).
// بس لحسابات التجربة («🧪 حساب تجربة» بملف الطالب، أو طلاب التجربة السالبين). الطالب الحقيقي ما يتأثر أبداً،
// حتى لو بقى المفتاح محفوظ: إذا رجع حساب حقيقي ما ينحسبله شي.
// يفتح: ❓ السؤال العلمي (الفصل يطلع بالاختيارات) و📚 ملازمي. ما يسوي طلب ولا يدخل بالمبيعات ولا الحسابات.
import { kvGet, kvSet } from "./db.ts";

export const CH_LABELS = ["الفصل الأول", "الفصل الثاني", "الفصل الثالث", "الفصل الرابع", "الفصل الخامس"];
const key = (uid: number) => `test_ch_${uid}`;

async function isTest(uid: number) {
  if (uid < 0) return true;
  try { const l = JSON.parse((await kvGet("test_accounts")) || "[]"); return Array.isArray(l) && l.map(Number).includes(uid); } catch { return false; }
}
/** أرقام الفصول (1..5) المفتوحة ببلاش لحساب التجربة. الحساب الحقيقي دايماً [] */
export async function testChapters(uid: number): Promise<number[]> {
  if (!await isTest(uid)) return [];
  try {
    const l = JSON.parse((await kvGet(key(uid))) || "[]");
    return Array.isArray(l) ? [...new Set(l.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= CH_LABELS.length))].sort() : [];
  } catch { return []; }
}
export const testChapterLabels = async (uid: number) => (await testChapters(uid)).map((n) => CH_LABELS[n - 1]);
/** يفتح أو يسد فصل لحساب التجربة */
export async function toggleTestChapter(uid: number, ch: number, on: boolean) {
  const cur = (await testChapters(uid)).filter((x) => x !== ch);
  await kvSet(key(uid), JSON.stringify(on ? [...cur, ch].sort() : cur));
}
