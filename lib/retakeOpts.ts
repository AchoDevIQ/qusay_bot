// 🔁 محاولة امتحان (طلبه 2026-12-02، من لوحة صديقه): الإعادة بموعد يختارلها صاحب البوت النسخة والمصحح،
// أو يخلي مصحح ثابت للإعادات. النسخة تنحفظ لهذا الموعد (item_ver_<رقمه>) وتنفتح للطالب وقت يدخل،
// والمصحح ينحط بالموعد نفسه فالورقة تروح إله بس.
import { find, kvGet, kvSet, one } from "./db.ts";
import { staffIds, staffName } from "./data.ts";
import { need } from "./webApi.ts";

const DEF = "retake_grader";
export const verKey = (itemId: number) => `item_ver_${itemId}`;

export const defaultRetakeGrader = async () => Number(await kvGet(DEF)) || 0;
export const setDefaultRetakeGrader = async (uid: number) => await kvSet(DEF, String(uid || 0));

/** اختيارات الإعادة لامتحانات الطالب: نسخ كل امتحان، والمصححين، والمصحح الثابت */
export async function retakeOptions(examIds: number[]) {
  const versions: Record<string, { id: number; model: string; optional: boolean }[]> = {};
  for (const id of [...new Set(examIds)]) {
    versions[String(id)] = (await find("bank_versions", { exam_id: id }, { order: ["id"] }))
      .filter((v) => v.ok !== 0)
      .map((v) => ({ id: Number(v.id), model: String(v.model ?? v.id), optional: v.kind === "optional" }));
  }
  const graders = await Promise.all((await staffIds("grade")).map(async (id) => ({ id, name: await staffName(id) })));
  return { versions, graders, def: await defaultRetakeGrader() };
}

/** يتأكد من النسخة والمصحح قبل ما تنحط الإعادة */
export async function checkRetakePicks(examId: number, version: unknown, grader: unknown) {
  const v = Number(version) || 0, g = Number(grader) || 0;
  if (v) need(await one("bank_versions", { id: v, exam_id: examId }), "هاي النسخة مو من هذا الامتحان");
  if (g) need((await staffIds("grade")).includes(g), "هذا مو مصحح");
  return { v, g };
}
