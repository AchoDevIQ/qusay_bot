// الاعتراضات: الطالب يعترض على درجة سؤال أو أكثر، بكتابة أو بصوت. الاعتراض يروح لمصحح الورقة،
// وإذا غير الدرجة ينقبل وحده، وإذا ما غيرها لازم يضغط رفض. كل سؤال ينعترض عليه مرة وحدة
import { checkDevice, checkPhone } from "./deviceLock.ts";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { ADMIN_IDS } from "./config.ts";
import { SKIP } from "./answerOnly.ts";
import { find, insert, kvGet, kvSet, one, update, type Row } from "./db.ts";
import { logActivity } from "./access.ts";
import { QUSAY_GRADER, can, isAdmin, student } from "./data.ts";
import { files } from "./files.ts";
import { adminPageLink } from "./keyboards.ts";
import { send, type Kb } from "./telegram.ts";
import { stamp } from "./util.ts";
import { ensure, need } from "./webApi.ts";
import { verifyHomeToken } from "./webAuth.ts";

export const OBJ_PERM = "objections";
const TEXT_MAX = 1500;
export const AUDIO: Record<string, string> = { ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".mp3": "audio/mpeg", ".webm": "audio/webm" };
export const audioExt = (type: string) => (/mp4|m4a|aac/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : /mpeg|mp3/.test(type) ? "mp3" : "webm");
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** زر الاعتراض اللي يوصل ويا الدرجة: يفتح امتحاناتي على هذا الامتحان */
export const objectButton = (uid: number, item: number): Kb => [[{ text: "✋ اعتراض على الدرجة", web_app: { url: `${adminPageLink("myexams", uid)}&obj=${item}` } }]];

// ✋ اعتراضات أوراق كل مصحح تروح لـ (طلبه 2026-12-03، مثل «مسؤول الاعتراضات» بلوحة صديقه، بس بإيده هو):
//   «self» المصحح نفسه (إذا عنده صلاحية الاعتراضات)، «owner» قصي العميري بس، أو رقم مساعد ثاني يختاره
const routeKey = (g: number) => `obj_route_${g}`;
export async function objRoute(grader: number): Promise<"self" | "owner" | number> {
  const v = (await kvGet(routeKey(grader))) ?? "";
  if (v === "owner") return "owner";
  if (/^-?\d+$/.test(v) && Number(v)) return Number(v);
  return "self";
}
/** يختار منو يرد على اعتراضات أوراق المصحح. المساعد اللي ينختار تنضافله صلاحية الاعتراضات حتى يلگاها بصفحة التصحيح */
export async function setObjRoute(grader: number, to: unknown) {
  const v = to === "owner" ? "owner" : Number(to) && Number(to) !== grader ? String(Number(to)) : "";
  if (v && v !== "owner") {
    const st = await one("staff", { user_id: Number(v) });
    need(st, "المساعد غير موجود");
    const perms = String(st!.perms ?? "").split(",").filter(Boolean);
    if (!perms.includes(OBJ_PERM)) await update("staff", { user_id: Number(v) }, { perms: [...perms, OBJ_PERM].join(",") });
  }
  await kvSet(routeKey(grader), v);
}
/** منو (غير قصي العميري) يرد على اعتراض هذي الورقة. null: قصي العميري بس */
export async function objHandler(it: Row): Promise<number | null> {
  const g = Number(it.grader_id) || 0;
  if (!g || ADMIN_IDS.includes(g)) return null;
  const route = await objRoute(g);
  if (route === "owner") return null;
  if (route === "self") return await can(g, OBJ_PERM) && !await isAdmin(g) ? g : null;
  return route;
}

/** منو يگدر يرد على اعتراضات هذي الورقة: اللي اختاره قصي العميري لمصححها (المصحح نفسه أصلاً)، وقصي العميري دائماً */
export async function canHandle(uid: number, it: Row) {
  if (await isAdmin(uid)) return true;
  if (!await can(uid, OBJ_PERM)) return false;
  // أوراق «تصحيح قصي»: المساعد اللي اختاره الأستاذ يرد على اعتراضاتها
  if (it.grader_id === QUSAY_GRADER) return (await (await import("./qusayGrade.ts")).qgSettings()).objTo === uid;
  return (await objHandler(it)) === uid;
}
export const openObjections = (itemId: number) => find("objections", { item_id: itemId, status: "open" });

const view = (o: Row) => ({ q: o.q, text: o.text ?? "", voice: !!o.voice, status: o.status, old: o.old_mark, mark: o.new_mark, reason: o.reason ?? "", at: o.created });

async function gradedItem(uid: number, raw: unknown) {
  const it = await one("sched_items", { id: Number(raw), user_id: uid });
  need(it, "الامتحان غير موجود");
  need(it!.graded_at, "هذا الامتحان لسه ما انصحح");
  return it!;
}

/** درجات أسئلة الامتحان المصحح، والاعتراضات اللي عليه */
export async function objectionInfo(uid: number, raw: unknown) {
  const it = await gradedItem(uid, raw);
  const e = await one("bank_exams", { id: it.exam_id });
  const qs = await find("bank_questions", { version_id: it.version_id }, { order: ["n"] });
  const marks = new Map((await find("question_marks", { item_id: it.id })).map((m) => [m.q, m.mark]));
  const objs = new Map((await find("objections", { item_id: it.id })).map((o) => [o.q, o]));
  return {
    id: it.id, title: e?.title ?? "امتحان", total: it.total,
    questions: qs.map((q) => ({ n: q.n, max: q.max_mark, mark: marks.get(q.n) ?? 0, skip: marks.get(q.n) === SKIP, obj: objs.has(q.n) ? view(objs.get(q.n)!) : null })),
  };
}

/** الطالب يدز اعتراضه: لكل سؤال يختاره كتابة أو صوت أو الثنين */
export async function submitObjection(form: FormData) {
  await ensure();
  const uid = verifyHomeToken(form.get("token"));
  need(uid !== null, "هذا الرابط قديم. اكتب /start بالبوت وافتح القائمة من جديد", 401);
  await checkDevice(uid!, form.get("device"));
  await checkPhone(uid!, form.get("pf"));
  const it = await gradedItem(uid!, form.get("item"));
  await (await import("./guardianLock.ts")).needSeenPaper(uid!, it.id);
  const qs = new Map((await find("bank_questions", { version_id: it.version_id })).map((q) => [q.n as number, q]));
  const marks = new Map((await find("question_marks", { item_id: it.id })).map((m) => [m.q, m.mark]));
  const done = new Set((await find("objections", { item_id: it.id })).map((o) => o.q));
  const picked = [...new Set(String(form.get("qs") ?? "").split(",").map(Number).filter(Boolean))];
  need(picked.length, "اختار السؤال اللي تعترض عليه");
  const rows: Row[] = [];
  for (const n of picked) {
    need(qs.has(n), "السؤال غير موجود");
    need(!done.has(n), `اعترضت على السؤال ${n} من قبل`);
    need(marks.get(n) !== SKIP, `السؤال ${n} تركته، ما جاوبت عليه`);
    const text = String(form.get(`text_${n}`) ?? "").trim().slice(0, TEXT_MAX);
    // الاعتراض كتابة بس (لا صوت ولا صورة)
    need(text, `اكتب سبب اعتراضك على السؤال ${n}`);
    rows.push({ n, text, voice: null });
  }
  for (const r of rows) {
    let voice: string | null = null;
    if (r.voice) {
      const ext = audioExt((r.voice as Blob).type || "");
      voice = path.posix.join("objections", String(uid), String(it.id), `q${r.n}_${randomUUID()}.${ext}`);
      await files().write(voice, Buffer.from(await (r.voice as Blob).arrayBuffer()), AUDIO[`.${ext}`]);
    }
    await insert("objections", { item_id: it.id, user_id: uid, q: r.n, text: r.text, voice, status: "open", old_mark: marks.get(r.n) ?? 0, new_mark: null, reason: null, created: stamp(), decided_at: null, decided_by: null });
  }
  const e = await one("bank_exams", { id: it.exam_id });
  const list = rows.map((r) => r.n).join("، ");
  await logActivity(uid!, `✋ اعترض على درجة امتحان ${e?.title ?? ""}: السؤال ${list}`);
  // اعتراض على سؤال صححه نظام التصحيح AI يراجعه هو، والمصحح يوصله بس اعتراض أسئلته
  const { aiQuestions } = await import("./aiGrade.ts");
  const ai = await aiQuestions(it);
  const human = rows.map((r) => r.n).filter((n) => !ai.has(n));
  const aiList = rows.map((r) => r.n).filter((n) => ai.has(n));
  const head = `✋ <b>اعتراض جديد</b>\nالطالب: ${esc((await student(uid!))?.name ?? "")}\nالامتحان: ${esc(e?.title ?? "")}`;
  if (it.grader_id === QUSAY_GRADER) {
    const s = await (await import("./qusayGrade.ts")).qgSettings();
    if (s.obj === "qusay") {
      for (const id of new Set(ADMIN_IDS)) await send(id, `👤 <b>لصاحب البوت بس</b>\n${head}\nعلى السؤال: ${rows.map((r) => r.n).join("، ")}\n🧠 «تصحيح قصي» يراجعه خلال دقيقة، والرد يطلع بسجله.`);
      return { obj: await objectionInfo(uid!, it.id), notice: "✅ وصل اعتراضك، والرد يوصلك خلال دقايق" };
    }
    await tellGraders({ ...it, grader_id: s.objTo || null }, `${head}\nعلى السؤال: ${rows.map((r) => r.n).join("، ")}`);
  } else if (human.length) await tellGraders(it, `${head}\nعلى السؤال: ${human.join("، ")}`);
  else for (const id of new Set(ADMIN_IDS)) await send(id, `👤 <b>لصاحب البوت بس</b>\n${head}\n🤖 على السؤال ${aiList.join("، ")}، ويراجعه نظام التصحيح AI لأنه هو صححه.`);
  return { obj: await objectionInfo(uid!, it.id), notice: "✅ وصل اعتراضك للمصحح، والرد يوصلك بالبوت" };
}

/** خبر الاعتراض: لصاحب البوت دائماً (صفحة الاعتراضات)، وللي يرد على اعتراضات مصحح الورقة (هو، لو المساعد اللي اختاره) */
async function tellGraders(it: Row, text: string) {
  for (const id of new Set(ADMIN_IDS)) await send(id, text, { kb: [[{ text: "✋ افتح الاعتراضات", web_app: { url: adminPageLink("objections") } }]] });
  const to = await objHandler(it);
  if (to && !ADMIN_IDS.includes(to)) {
    const other = to !== Number(it.grader_id);
    await send(to, other ? `${text}
👤 الورقة صححها مصحح ثاني، وإنت اللي ترد على اعتراضاته` : text, { kb: [[{ text: "✍️ افتح الاعتراضات", web_app: { url: adminPageLink("grade") } }]] });
  }
}

/** للتجربة: صاحب البوت يسوي اعتراض على ورقة تجربة مصححة، كأن طالب اعترض */
export async function testObjection(it: Row) {
  const qs = await find("bank_questions", { version_id: it.version_id }, { order: ["n"] });
  const marks = new Map((await find("question_marks", { item_id: it.id })).map((m) => [m.q, m.mark]));
  const taken = new Set((await find("objections", { item_id: it.id })).map((o) => o.q));
  const free = qs.filter((q) => !taken.has(q.n) && marks.get(q.n) !== SKIP).sort(() => Math.random() - 0.5).slice(0, 2);
  need(free.length, "كل أسئلة هذي الورقة انعترض عليها");
  const texts = ["🧪 اعتراض تجربة: حليت السؤال بطريقة ثانية وجوابي النهائي صحيح.", "🧪 اعتراض تجربة: نسيت أصحح الخطوة الثانية، هي موجودة بالصفحة الثانية."];
  for (const [i, q] of free.entries()) await insert("objections", { item_id: it.id, user_id: it.user_id, q: q.n, text: texts[i], voice: null, status: "open", old_mark: marks.get(q.n) ?? 0, new_mark: null, reason: null, created: stamp(), decided_at: null, decided_by: null });
  return free.length;
}
