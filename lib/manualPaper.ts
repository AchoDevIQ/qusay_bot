// ✍️📷 من ملف الطالب ← جدوله، لأي امتحان (طلبه 2026-12-04):
//   ✍️ «حط درجة بإيدك»: ورقة صححها قصي العميري برّا السيستم (مثلاً طالب بالمحل). الدرجة توصل للطالب وولي أمره
//      بالضبط مثل أي درجة: بطاقة الدرجة، «📩 اضغط هنا لاستلام الدرجة»، قفل الـ3 درجات، والسيطرة.
//   📷 «ارفع أوراقه»: تلفون الطالب خربان، فقصي العميري يصور أوراقه ويرفعها كأنما الطالب رفعها.
//      الورقة تروح للتصحيح العادي (المصحح أو الذكاء) ودرجتها توصل وحدها.
import path from "node:path";
import { randomUUID } from "node:crypto";
import { find, insert, one, update, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { can, isAdmin, staffName, student } from "./data.ts";
import { files } from "./files.ts";
import { stamp } from "./util.ts";
import { intOf, need } from "./webApi.ts";

export const MANUAL_PERM = "editgrade";
/** 📷 صلاحية «أوراق تنتظر الرفع» لحالها (طلبه 2026-12-05: «تعطيها صلاحية للمساعد») */
export const WAIT_PERM = "paperwait";
const MAX_PAGES = 20;
const MAX_BYTES = 15 * 1024 * 1024;

async function allowed(uid: number) {
  need(await isAdmin(uid) || await can(uid, MANUAL_PERM), "هذا يحتاج صلاحية «✏️ تعديل التصحيح والدرجات بعد الحفظ»", 403);
}

/** 📷 «أوراق تنتظر الرفع» (طلبه 2026-12-05: «نرفع له الأوراق مباشر، تسهل الوضعية»):
 *  طالب الآيباد أو التلفون بالمركز نسى جهازه، فانطبعتله ورقة أو انفتحت أسئلته على تلفون ثاني، وخلص وقت امتحانه،
 *  وبعد ما وصلت أوراقه (لا من السكانر ولا من الكاميرا). صفحة /store/papers ويم كل واحد «📷 ارفع أوراقه».
 *  القائمة وحدة للكل: قصي العميري يشوف الكل، ومن أي مساعد يرفع ورقة تختفي من عند الكل */
export type PaperWait = { sid: number; item: number; name: string; title: string; at: string };
export async function papersWaiting(): Promise<PaperWait[]> {
  const { atCenterDevice } = await import("./examRoom.ts");
  const { paperMarkKey } = await import("./inPerson.ts");
  const { schedSettings } = await import("./schedApi.ts");
  const { answersClose } = await import("./scheduleRules.ts");
  const { kvGet } = await import("./db.ts");
  const s = await schedSettings();
  const now = stamp();
  const out: PaperWait[] = [];
  for (const it of await find("sched_items", { status: "attended" })) {
    if (it.graded_at || !it.attended_at || !await kvGet(paperMarkKey(it.id))) continue;
    if (!await atCenterDevice(it)) continue;
    const e = await one("bank_exams", { id: it.exam_id });
    if (now < answersClose(it.attended_at, e?.minutes ?? 75, s.extra)) continue;
    if ((await find("exam_answers", { item_id: it.id })).length) continue;
    out.push({ sid: Number(it.user_id), item: Number(it.id), name: String((await student(Number(it.user_id)))?.name ?? ""), title: String(e?.title ?? "الامتحان"), at: String(it.at ?? "") });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
async function itemOf(sid: number, itemId: number): Promise<Row> {
  const it = await one("sched_items", { id: itemId });
  need(it && Number(it.user_id) === sid, "هذا الامتحان مو لهذا الطالب");
  need(!it!.graded_at, "هذا الامتحان اتصحح قبل. تعدل درجته من «📄 أوراقه» ← «✏️ عدل التصحيح والدرجة»");
  return it!;
}
async function examTitle(it: Row) {
  return String((await one("bank_exams", { id: it.exam_id }))?.title ?? "الامتحان");
}

/** ✍️ درجة بإيده: تنحفظ وتوصل للطالب وولي أمره */
export async function manualMark(uid: number, sid: number, itemId: number, raw: unknown) {
  await allowed(uid);
  const it = await itemOf(sid, itemId);
  const total = intOf(raw, 0, 100, "اكتب الدرجة من 0 إلى 100");
  const title = await examTitle(it);
  await update("sched_items", { id: it.id }, { total, graded_at: stamp(), grader_id: uid, status: "done", submitted_at: it.submitted_at ?? stamp() });
  await logActivity(sid, `✍️ ${await staffName(uid)} حط درجة بإيده لامتحان ${title}: ${total} من 100 (ورقة صححها برّا السيستم)`);
  const { deliverGrade } = await import("./gradeApi.ts");
  await deliverGrade(it, total, title, String((await student(sid))?.name ?? ""));
  return `✅ انحفظت درجة ${title}: ${total} من 100، ووصلت للطالب وولي أمره`;
}

/** 📷 صور أوراقه: صفحات ورقة كاملة، وبعدها تروح للتصحيح مثل ما هو سلّمها */
export async function uploadFor(uid: number, sid: number, itemId: number, pics: Buffer[]) {
  await allowed(uid);
  return await savePages(uid, sid, await itemOf(sid, itemId), pics);
}
/** 📷 من صفحة «أوراق تنتظر الرفع»: بس للطالب اللي طالع بالقائمة */
export async function uploadWaiting(uid: number, itemId: number, pics: Buffer[]) {
  const w = (await papersWaiting()).find((x) => x.item === itemId);
  need(w, "هذا الطالب انرفعت أوراقه قبل، أو مو بالقائمة");
  return await savePages(uid, w!.sid, await itemOf(w!.sid, itemId), pics);
}
async function savePages(uid: number, sid: number, it: Row, pics: Buffer[]) {
  need(pics.length > 0, "صوّر صفحة وحدة على الأقل");
  need(pics.length <= MAX_PAGES, `أكثر شي ${MAX_PAGES} صفحة`);
  const kinds = pics.map((b) => {
    need(b.length <= MAX_BYTES, "صورة كبيرة هواية");
    if (b[0] === 0xff && b[1] === 0xd8) return { ext: "jpg", mime: "image/jpeg" };
    if (b[0] === 0x89 && b[1] === 0x50) return { ext: "png", mime: "image/png" };
    need(false, "لازم صور (JPG لو PNG)");
    return { ext: "", mime: "" };
  });
  const title = await examTitle(it);
  // النسخة: إذا ما فتح الامتحان أبداً، ناخذ نفس النسخة اللي چانت تطلعله
  let version = it.version_id;
  if (!version) {
    const e = await one("bank_exams", { id: it.exam_id });
    const { versionOf } = await import("./examRoom.ts");
    version = e ? await versionOf(it, e) : null;
    need(version, "هذا الامتحان ما بيه نسخة جاهزة");
  }
  // «⏳ ديترفع»: المصحح والذكاء ما ياخذوها لحد ما تخلص كل الصفحات
  await update("sched_items", { id: it.id }, { status: "uploading", version_id: version });
  try {
    for (let i = 0; i < pics.length; i++) {
      const ref = path.posix.join("student_answers", String(sid), String(it.id), `q0_by${uid}_${randomUUID()}.${kinds[i].ext}`);
      await files().write(ref, pics[i], kinds[i].mime);
      await insert("exam_answers", { item_id: it.id, q: 0, file: ref, created: stamp() });
    }
  } catch (e) {
    await update("sched_items", { id: it.id }, { status: it.status });
    throw e;
  }
  const { recordUploader } = await import("./rescan.ts");
  await recordUploader(it.id, uid);
  await update("sched_items", { id: it.id }, { status: "done", submitted_at: it.submitted_at ?? stamp() });
  const pages = (await find("exam_answers", { item_id: it.id })).length;
  await logActivity(sid, `📷 ${await staffName(uid)} رفع ${pics.length} صفحة من ورقته لامتحان ${title} (بداله)`);
  try { const { notifyGraders } = await import("./graderPay.ts"); await notifyGraders(); } catch (e) { console.error(e); }
  return `📷 انرفعت ${pics.length} صفحة لامتحان ${title} (كل صفحات الورقة هسه ${pages})، وراحت للتصحيح. الدرجة توصل للطالب وولي أمره وحدها`;
}

/** صفحة «📷 أوراق تنتظر الرفع» */
async function waitView(notice = "") {
  const { prettyAt } = await import("./scheduleRules.ts");
  return { list: (await papersWaiting()).map((w) => ({ ...w, when: prettyAt(w.at) })), notice };
}
export async function papersAction(body: Row) {
  const { authed } = await import("./webApi.ts");
  await authed(body?.initData, WAIT_PERM);
  need(String(body.action ?? "list") === "list", "أمر غير معروف");
  return await waitView();
}
export async function papersUpload(form: FormData) {
  const { authed } = await import("./webApi.ts");
  const uid = await authed(form.get("initData"), WAIT_PERM);
  need(form.get("action") === "upload", "أمر غير معروف");
  const pics: Buffer[] = [];
  for (const v of form.getAll("page")) if (v instanceof File && v.size) pics.push(Buffer.from(await v.arrayBuffer()));
  return await waitView(await uploadWaiting(uid, Number(form.get("item")), pics));
}
