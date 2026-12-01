// ⚡ «سوّي إلهم» (طلبه 2026-12-01: «أريد حرية، مو قوالب جاهزة»): يكتب أي تصويت، ومن تطلع النتيجة يختار لكل اختيار
// (أو لقائمة حفظها) قطعة شغل تتسوى للي اختاروه: يفتحلهم امتحان بموعد، يبدون الفصل الجاي مبكر، ينتقلون لمركز ثاني،
// يمتحنون بالآيباد، توصلهم رسالة (كتابة لو فويس)، يتحطون بقائمة باسم يرجعلها بعدين، لو تتصدر أسماءهم.
// وقبل ما يطبق يگدر يشيل أي طالب. كل اللي تسوى ينحفظ تحت الاختيار (شنو، شوكت، على كم، ومنو ما انطبق عليه وليش)
import { find, kvGet, kvSet, one, update, type Row } from "./db.ts";
import { authed, need } from "./webApi.ts";
import { esc, stamp } from "./util.ts";
import { POLL_PERM, getPoll } from "./polls.ts";

export type DoWhat = "exam" | "early" | "center" | "ipad" | "msg" | "list";
export const DO_WHAT: Record<DoWhat, string> = {
  exam: "📝 افتحلهم امتحان بموعد",
  early: "🚀 يبدون الفصل الجاي هسه",
  center: "🏫 انقلهم لمركز ثاني",
  ipad: "📱 يمتحنون بالآيباد بمركزهم",
  msg: "📩 دزلهم رسالة",
  list: "🏷 حطهم بقائمة",
};
export type DoLog = { at: string; what: DoWhat; label: string; ok: number; fail: { id: number; name: string; why: string }[] };
export type PList = { id: string; name: string; ids: number[]; at: string; from: string };
const LISTS = "poll_lists";
const logKey = (poll: number, opt: number) => `poll_do_${poll}_${opt}`;
const listLogKey = (id: string) => `poll_list_do_${id}`;
const readJson = async <T>(k: string, d: T): Promise<T> => { try { return JSON.parse((await kvGet(k)) ?? "") as T; } catch { return d; } };
export const listsAll = () => readJson<PList[]>(LISTS, []);
export const doLogOf = (poll: number, opt: number) => readJson<DoLog[]>(logKey(poll, opt), []);
export const listLogOf = (id: string) => readJson<DoLog[]>(listLogKey(id), []);
const nameOf = async (uid: number) => String((await one("students", { user_id: uid }))?.name ?? `طالب ${uid}`);

/** «2026-12-05 16:00»: يوم وساعة صحيحة وبالمستقبل */
function atOf(raw: unknown) {
  const s = String(raw ?? "").replace("T", " ").slice(0, 16);
  need(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s), "اختار اليوم والساعة");
  need(s > stamp().slice(0, 16), "الموعد لازم بعد هسه");
  return s;
}

/** شغل واحد لطالب واحد. يرجع "" إذا تسوى، لو السبب إذا ما ينفع */
async function doOne(uid: number, what: DoWhat, p: Row, voice: Blob | null): Promise<void> {
  const { logActivity } = await import("./access.ts");
  if (what === "exam") {
    const e = await one("bank_exams", { id: Number(p.exam) });
    need(e, "اختار الامتحان");
    const at = String(p.at);
    const st = await one("students", { user_id: uid });
    need(st, "مو مسجل");
    const inPerson = st!.exam === "حضوري";
    const place = p.place === "online" || !inPerson ? "online" : p.place === "ipad" ? "ipad" : "center";
    const same = (await find("sched_items", { user_id: uid, exam_id: Number(p.exam) })).some((x) => x.status === "waiting" && String(x.at).slice(0, 16) === at);
    need(!same, "عنده نفس الامتحان بنفس الموعد");
    const { insert } = await import("./db.ts");
    await insert("sched_items", { user_id: uid, exam_id: Number(p.exam), at, status: "waiting", fixed: "poll", ...(place === "online" && inPerson ? { catch_place: "online" } : place === "ipad" ? { catch_place: "ipad" } : {}) });
    const { prettyAt } = await import("./scheduleRules.ts");
    const where = place === "online" ? (inPerson ? "💻 إلكتروني من بيتك" : "") : place === "ipad" ? "📱 بمركزك بالآيباد" : "🏫 بمركزك";
    await logActivity(uid, `📝 من التصويت: انحطله امتحان ${e!.title} ${at}${where ? ` (${where})` : ""}`);
    const { send } = await import("./telegram.ts");
    await send(uid, `📝 <b>انحطلك امتحان ${esc(String(e!.title))}</b>\n🗓 ${prettyAt(at)}${where ? `\n${where}` : ""}\nتلگاه بـ«📝 امتحاناتي».`).catch(() => undefined);
    return;
  }
  if (what === "early") {
    const { earlyStartFor } = await import("./schedApi.ts");
    await earlyStartFor(uid, p.reviews !== false && p.reviews !== "no");
    return;
  }
  if (what === "center") {
    const c = await one("centers", { id: Number(p.center) });
    need(c, "اختار المركز");
    const st = await one("students", { user_id: uid });
    need(st, "مو مسجل");
    need(st!.exam === "حضوري", "طالب إلكتروني، ما إله مركز");
    if (Number(st!.center_id) === Number(c!.id)) return;
    await update("students", { user_id: uid }, { center_id: Number(c!.id) });
    await logActivity(uid, `🏫 من التصويت: انتقل لمركز ${c!.name}`);
    const { send } = await import("./telegram.ts");
    await send(uid, `ℹ️ تم تغيير مركزك الامتحاني إلى: <b>${esc(String(c!.name))}</b>`).catch(() => undefined);
    return;
  }
  if (what === "ipad") {
    const { photosAllowed, setIpadExam } = await import("./inPerson.ts");
    const st = await one("students", { user_id: uid });
    need(st?.exam === "حضوري", "طالب إلكتروني: يمتحن من بيته، ما بيه آيباد بالمركز");
    need(!await photosAllowed(uid), "مركزه يصورون الأجوبة بالتلفون، فما بيه آيباد");
    await setIpadExam(uid, true);
    return;
  }
  if (what === "msg") {
    const text = String(p.text ?? "").trim();
    need(text || voice, "اكتب الرسالة لو سجل فويس");
    const { deliverMsg } = await import("./directMsg.ts");
    await deliverMsg(uid, text ? `📩 <b>رسالة من قصي العميري</b>\n${esc(text)}` : "📩 <b>رسالة من قصي العميري</b>", voice);
    return;
  }
  need(false, "اختار شنو تسوي");
}

/** يطبق الشغل على مجموعة طلاب (اختيار بتصويت، لو قائمة)، وينحفظ بسجلها */
async function run(ids: number[], what: DoWhat, p: Row, voice: Blob | null, label: string): Promise<DoLog> {
  const log: DoLog = { at: stamp(), what, label, ok: 0, fail: [] };
  if (what === "list") {
    const name = String(p.name ?? "").trim().slice(0, 60);
    need(name, "اكتب اسم القائمة");
    const l = await listsAll();
    const old = l.find((x) => x.name === name);
    if (old) old.ids = [...new Set([...old.ids, ...ids])];
    else l.push({ id: Math.random().toString(36).slice(2, 10), name, ids: [...new Set(ids)], at: stamp(), from: String(p.from ?? "") });
    await kvSet(LISTS, JSON.stringify(l));
    log.ok = ids.length;
    return log;
  }
  if (what === "exam") { p.at = atOf(p.at); need(await one("bank_exams", { id: Number(p.exam) }), "اختار الامتحان"); }
  for (const uid of ids) {
    try { await doOne(uid, what, p, voice); log.ok++; }
    catch (e) { log.fail.push({ id: uid, name: await nameOf(uid), why: e instanceof Error ? e.message : String(e) }); }
  }
  return log;
}

/** اللي اختاروا هذا الاختيار */
async function voters(poll: number, opt: number) {
  return (await find("poll_votes", { poll_id: poll }, { order: ["at"] })).filter((v) => Number(v.choice) === opt).map((v) => Number(v.user_id));
}

/** شرح قصير للي تسوى (يطلع بالسجل) */
async function labelOf(what: DoWhat, p: Row) {
  if (what === "exam") {
    const e = await one("bank_exams", { id: Number(p.exam) });
    const where = p.place === "online" ? "إلكتروني" : p.place === "ipad" ? "بالآيباد بمركزه" : "بمركزه";
    return `${DO_WHAT.exam}: ${e?.title ?? ""} · ${String(p.at ?? "").replace("T", " ").slice(0, 16)} · ${where}`;
  }
  if (what === "early") return `${DO_WHAT.early} (${p.reviews === "no" ? "بدون المراجعات" : "ويا المراجعات"})`;
  if (what === "center") return `${DO_WHAT.center}: ${(await one("centers", { id: Number(p.center) }))?.name ?? ""}`;
  if (what === "msg") return `${DO_WHAT.msg}: ${String(p.text ?? "").slice(0, 60)}${p.hasVoice ? " 🎙" : ""}`;
  if (what === "list") return `${DO_WHAT.list}: «${String(p.name ?? "").slice(0, 60)}»`;
  return DO_WHAT[what];
}

/** «⚡ سوّي إلهم»: body.poll + body.opt (اختيار بتصويت) لو body.list (قائمة)، body.what، body.skip، وتفاصيل الشغل */
export async function pollDo(body: Row, voice: Blob | null = null): Promise<{ notice: string }> {
  const what = String(body.what ?? "") as DoWhat;
  need(DO_WHAT[what], "اختار شنو تسوي");
  const skip = new Set((Array.isArray(body.skip) ? body.skip : String(body.skip ?? "").split(",")).map(Number).filter(Boolean));
  let ids: number[], key: string, from = "";
  if (body.list) {
    const l = (await listsAll()).find((x) => x.id === String(body.list));
    need(l, "القائمة غير موجودة");
    ids = l!.ids; key = listLogKey(l!.id); from = `قائمة «${l!.name}»`;
  } else {
    const poll = await getPoll(Number(body.poll));
    need(poll, "التصويت غير موجود");
    const opt = Number(body.opt);
    need(Number.isInteger(opt) && opt >= 0 && opt < poll!.options.length, "اختار الاختيار");
    ids = await voters(poll!.id, opt); key = logKey(poll!.id, opt); from = `${poll!.question} ← ${poll!.options[opt]}`;
  }
  ids = ids.filter((id) => !skip.has(id));
  need(ids.length, "ماكو أحد تطبق عليه");
  const p: Row = { ...body, from, hasVoice: !!voice };
  const log = await run(ids, what, p, voice, await labelOf(what, p));
  const all = await readJson<DoLog[]>(key, []);
  await kvSet(key, JSON.stringify([...all, log].slice(-30)));
  return { notice: `⚡ ${log.label}: انطبق على ${log.ok}${log.fail.length ? `، وما انطبق على ${log.fail.length} (الأسماء والسبب تحت)` : ""}` };
}

export async function listDel(id: string) {
  await kvSet(LISTS, JSON.stringify((await listsAll()).filter((x) => x.id !== id)));
}
/** قائمة بأسمائها وأرقامها ومراكزها، للصفحة والتصدير */
export async function listsView() {
  const { centerNames } = await import("./polls.ts");
  const names = await centerNames();
  const out = [];
  for (const l of await listsAll()) {
    const people = [];
    for (const id of l.ids) { const s = await one("students", { user_id: id }); people.push({ id, name: String(s?.name ?? `طالب ${id}`), phone: String(s?.phone1 ?? ""), where: s ? names.get(Number(s.center_id ?? -1)) ?? "" : "" }); }
    out.push({ ...l, people, log: await listLogOf(l.id) });
  }
  return out;
}

export async function pollDoForm(form: FormData) {
  await authed(form.get("initData"), POLL_PERM);
  const body: Row = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string"));
  const v = form.get("voice");
  return await pollDo(body, v instanceof Blob && v.size > 0 ? v : null);
}
