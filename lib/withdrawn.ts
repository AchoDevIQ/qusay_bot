// 🚪 الطالب المستقيل (طلبه 2026-12-02): سجل فصل وبنص الفصل گال بطلت، بس يريد كوده يبقى عنده.
// يبقى كلشي مفتوح عنده (كوده ومحاضراته وملازمه)، بس ما ينحسب على الامتحانات: لا غياب ولا رسالة غياب، ولا سيطرة توقفه،
// وما ينجبر يسوي جدول. صاحب البوت يأشره من ملف الطالب، ويرجّعه بنفس الزر.
import { kvGet, kvSet } from "./db.ts";

const KEY = "withdrawn_students";

export async function withdrawnIds(): Promise<number[]> {
  try { const l = JSON.parse((await kvGet(KEY)) || "[]"); return Array.isArray(l) ? l.map(Number) : []; } catch { return []; }
}
export const isWithdrawn = async (uid: number) => (await withdrawnIds()).includes(uid);
export async function setWithdrawn(uid: number, on: boolean) {
  const l = (await withdrawnIds()).filter((x) => x !== uid);
  await kvSet(KEY, JSON.stringify(on ? [...l, uid] : l));
}
