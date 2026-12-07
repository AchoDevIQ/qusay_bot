// 🎬 محاضرات متجرنا تنفتح بمشغل محاضرات التطبيق: سيرفرنا يكتب فصلها بـ student_access.lessonChapterIds مال حساب الطالب بالتطبيق،
// بلا ما نحتاج صديقه (طلب قصي العميري 2026-12-07: «ما نعتمد على صديقي أبدا، احنا بسيرفرنا أحسن»).
// مشغل التطبيق ما يفتح المحاضرة إلا إذا فصلها بهالقائمة. نضيف بس (مثل نظامه: يضيف الناقص)، وما نمسح شي كتبه نظامه.
// يصير بثلاث أماكن: من يفعّل كود الوصل، بيع المكتبة، وكل ما يفتح صفحة من صفحاتنا بالتطبيق (إذا شي ناقص يتصلح وحده)
import { find, one, type Row } from "./db.ts";
import { student } from "./data.ts";
import { chapterLabel } from "./orderRules.ts";
import { labelChapters } from "./scheduleRules.ts";

/** منتج محاضرات (مو دفتر ورق) */
export const isLectureItem = (name: unknown) => { const n = String(name ?? ""); return /محاضر/.test(n) && !n.includes("دفتر"); };

/** فصول المحاضرات اللي اكتمل شراءها من عدنا: بيع المكتبة فوراً، والتوصيل بعد ما يقرا كود الوصل. المسترجعة ما تنحسب */
export async function storeLectureChapters(uid: number): Promise<string[]> {
  const st = await student(uid);
  if (!st) return [];
  const out = new Set<string>();
  const orders = await find("orders", { user_id: uid }, { where: (o) => (o.printed === 1 || o.printed === 3) && String(o.created) >= String(st.created) });
  for (const o of orders) {
    if (o.printed === 1 && !(await one("order_codes", { order_id: o.id }))?.used_at) continue;
    for (const it of JSON.parse(o.items || "[]") as Row[]) {
      if (!isLectureItem(it.name)) continue;
      const label = chapterLabel(it.name)?.replace("الاول", "الأول");
      if (label) for (const c of labelChapters(label)) out.add(c);
    }
  }
  const rev = await (await import("./refunds.ts")).revokedOf(uid);
  return [...out].filter((c) => !rev.full.has(c) && !rev.lec.has(c));
}

/** يكتب فصول المحاضرات بحسابه بالتطبيق. have: الفصول اللي مكتوبة هناك من قبل (إذا معروفة)، حتى ما نكتب إلا الناقص.
 *  يرجع الفصول اللي انكتبت هسه. طالب تليگرام بس (بلا حساب تطبيق): ماكو شي */
export async function grantAppLectures(uid: number, have?: string[]): Promise<string[]> {
  const link = await one("app_links", { uid });
  if (!link?.fu) return [];
  const want = (await storeLectureChapters(uid)).filter((c) => !have?.includes(c));
  if (!want.length) return [];
  const env = link.env === "staging" ? "staging" : "prod";
  const fu = String(link.fu);
  const { appDc } = await import("./appLectures.ts");
  const st = ((await appDc(env, `query ($fu: String!) { students(where: { firebaseUid: { eq: $fu } }, limit: 1) { curriculum { id } } }`, { fu })).students as Row[] | undefined)?.[0];
  const cur = st?.curriculum?.id;
  if (!cur) return [];
  const chs = ((await appDc(env, `query ($c: UUID!) { chapters(where: { curriculum: { id: { eq: $c } } }, limit: 100) { id orderPosition isTestChapter } }`, { c: cur })).chapters ?? []) as Row[];
  const { chapterOf } = await import("./appLink.ts");
  const pick = chs.filter((c) => !c.isTestChapter && want.includes(chapterOf(Number(c.orderPosition))));
  if (!pick.length) return [];
  const D = await import("./appDevice.ts");
  const base = D.fsBase(env);
  // الموجود هناك هسه: نكتب بس الناقص
  const r = await D.call("GET", `${base}/student_access/${encodeURIComponent(fu)}`);
  if (!r.ok && r.status !== 404) throw new Error(`student_access ${r.status}`);
  const fields = r.ok ? (((await r.json()) as Row).fields ?? {}) : {};
  const now = new Set(((fields.lessonChapterIds?.arrayValue?.values ?? []) as Row[]).map((v) => String(v.stringValue ?? "").toLowerCase().replace(/-/g, "")));
  const add = pick.filter((c) => !now.has(String(c.id).toLowerCase().replace(/-/g, "")));
  if (!add.length) return [];
  // «أضف الناقص» على القائمة نفسها بس، بدون ما نلمس باقي الحقول. والمستند ينصنع إذا ما موجود
  const name = decodeURIComponent(base.replace(/^https:\/\/firestore\.googleapis\.com\/v1\//, "")) + `/student_access/${fu}`;
  const w = await D.call("POST", `${base}:commit`, { writes: [{
    update: { name, fields: {} }, updateMask: { fieldPaths: [] },
    updateTransforms: [{ fieldPath: "lessonChapterIds", appendMissingElements: { values: add.map((c) => ({ stringValue: String(c.id) })) } }],
  }] });
  if (!w.ok) throw new Error(`student_access write ${w.status} ${(await w.text()).slice(0, 200)}`);
  const done = add.map((c) => chapterOf(Number(c.orderPosition)));
  const { logActivity } = await import("./access.ts");
  await logActivity(uid, `🎬 انفتحت محاضرات ${done.join("، ")} بالتطبيق (شراء من متجرنا)`);
  return done;
}

/** نفسها بس ما توقف شي إذا فشلت: تنكتب بالسجل وتتصلح بأول صفحة يفتحها */
export async function grantAppLecturesSafe(uid: number, have?: string[]) {
  try { return await grantAppLectures(uid, have); } catch (e) { console.error("grant app lectures", uid, e); return []; }
}
