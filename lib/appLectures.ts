// 🎬 محاضرات التطبيق من لوحة قصي العميري (طلبه 2026-12-02: «ما أريد أبقي شي عند صديقي، حوّل المناهج والمحاضرات للوحتي»).
// المرحلة الأولى: يتصفح (السنة ← المنهج ← الفصل ← الموضوع ← المحاضرات)، يعدل المحاضرة (العنوان، يوتيوب، رابط خاص،
// منشورة/مسودة)، يرتبها، يضيف محاضرة وفصل وموضوع، ويستنسخ فصل كامل لمنهج سنة ثانية (26 ← 27) حتى ما يعيد الرفع:
// المواضيع والمحاضرات بفيديواتها ومرفقاتها تنسخ، وبعدها يبدل رابط اللي يصوّرها جديدة.
// كلها بقاعدة بيانات التطبيق (Data Connect بمشروع qmath-iq) بإذن «Firebase Data Connect Admin» لحساب سيرفرنا.
// مفتاح: داتا التجربة (staging) لو الحقيقية (prod). يبدي على التجربة حتى يجرب بأمان.
import { kvGet, kvSet, type Row } from "./db.ts";
import { PROJECT, type AppEnv } from "./appLink.ts";
import { need } from "./webApi.ts";

const REGION = "europe-west4";
const SERVICE: Record<AppEnv, string> = { staging: "qmath-iq-staging-service", prod: "qmath-iq-service" };
const ENV_KEY = "lectures_env";

/** 🧪 داتا التجربة بس لحد ما ينطلق النظام (طلبه 2026-12-03) */
export async function lecturesEnv(): Promise<AppEnv> { return "staging"; }
export const setLecturesEnv = (v: unknown) => kvSet(ENV_KEY, v === "prod" ? "prod" : "staging");

type Dc = (env: AppEnv, query: string, variables: Row, write: boolean) => Promise<Row>;
const dcAdmin: Dc = async (env, query, variables, write) => {
  const { GoogleAuth } = await import("google-auth-library");
  const token = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getAccessToken().catch(() => null);
  need(token, "ما گدرنا نوصل لمحاضرات التطبيق هسه، حاول بعد شوية", 503);
  const url = `https://firebasedataconnect.googleapis.com/v1/projects/${PROJECT}/locations/${REGION}/services/${SERVICE[env]}:${write ? "executeGraphql" : "executeGraphqlRead"}`;
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-goog-user-project": PROJECT }, body: JSON.stringify({ query, variables }) });
  const j = (await r.json().catch(() => ({}))) as Row;
  if (r.status === 403) need(false, "سيرفرنا بعده ما عنده إذن على محاضرات التطبيق", 403);
  if (!r.ok || (j.errors as unknown[] | undefined)?.length) {
    console.error("app lectures dc", r.status, JSON.stringify(j).slice(0, 500));
    need(false, "ما گدرنا نوصل لمحاضرات التطبيق، حاول مرة ثانية", 502);
  }
  return (j.data ?? {}) as Row;
};
let dc: Dc = dcAdmin;

/** 📱 مبيعات التطبيق (نظام صديقه، الداتا الحقيقية، قراءة بس) لشهر لو كلها: لكل طلب مكتمل مصدره وأسطره.
 *  كل سطر: محاضرات / امتحانات / الثنين (فصل) لو إضافة (ملزمة وغيرها)، ومبلغه بعد الخصم والإرجاع */
export async function appSales(month: string): Promise<{ source: string; kind: "lectures" | "exams" | "both" | "booklets"; amount: number }[]> {
  // نفس تقرير صديقه المالي: المكتمل والمرجّع جزئياً، صفحة صفحة
  const status = `status: { in: ["completed", "partially_returned"] }`;
  const where = month ? `{ ${status}, completedAt: { ge: "${month}-01T00:00:00Z", lt: "${nextMonth(month)}-01T00:00:00Z" } }` : `{ ${status} }`;
  const all: Row[] = [];
  for (let offset = 0; offset < 200_000; offset += 1000) {
    const d = await dc("prod", `query { orders(where: ${where}, limit: 1000, offset: ${offset}) { source orderItems_on_order(limit: 1000) { itemType accessType quantity unitPrice discountApplied refundAmount } } }`, {}, false);
    const page = (d.orders as Row[] | undefined) ?? [];
    all.push(...page);
    if (page.length < 1000) break;
  }
  const out: { source: string; kind: "lectures" | "exams" | "both" | "booklets"; amount: number }[] = [];
  for (const o of all) for (const it of (o.orderItems_on_order as Row[] | undefined) ?? []) {
    const amount = Number(it.unitPrice ?? 0) * Number(it.quantity ?? 1) - Number(it.discountApplied ?? 0) - Number(it.refundAmount ?? 0);
    if (amount <= 0) continue;
    const kind = it.itemType === "chapter" ? (it.accessType === "lessons" ? "lectures" : it.accessType === "exams" ? "exams" : "both") : "booklets";
    out.push({ source: String(o.source ?? ""), kind, amount });
  }
  return out;
}
const nextMonth = (m: string) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };
/** للفحوصات بس */
export const setLecturesDcForTest = (f: Dc | null) => { dc = f ?? dcAdmin; };
/** ↩️ استرجاع فصل: رقم كل فصل (من معرّفه بالتطبيق)، والتجريبي */
export async function chapterOrders(env: AppEnv, ids: string[]): Promise<Record<string, { order: number; test: boolean }>> {
  const out: Record<string, { order: number; test: boolean }> = {};
  for (const id of ids) {
    if (!UUID.test(id)) continue;
    const d = await dc(env, `query ($id: UUID!) { chapter(id: $id) { orderPosition isTestChapter } }`, { id }, false);
    const c = d.chapter as Row | undefined;
    if (c) out[id] = { order: Number(c.orderPosition), test: !!c.isTestChapter };
  }
  return out;
}

// داتا التطبيق ترجع الرقم بلا شخوط (32 حرف)، وتقبله بالشكلين
const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const uuid = (v: unknown, what: string) => { const s = String(v ?? "").trim(); need(UUID.test(s), `${what} غير معروف`); return s; };
const text = (v: unknown, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const url = (v: unknown) => { const s = String(v ?? "").trim(); need(!s || /^https:\/\/\S+$/.test(s), "الرابط لازم يبدي بـ https://"); return s || null; };

/** السنوات ومناهجها */
export async function curriculaList(env: AppEnv) {
  const d = await dc(env, `query {
    academicYears(orderBy: [{ startDate: DESC }], limit: 20) { id name isActive
      curricula_on_academicYear(limit: 20) { id arabicTitle englishTitle status } }
  }`, {}, false);
  return ((d.academicYears ?? []) as Row[]).map((y) => ({
    id: String(y.id), name: String(y.name), active: !!y.isActive,
    curricula: ((y.curricula_on_academicYear ?? []) as Row[]).map((c) => ({ id: String(c.id), ar: String(c.arabicTitle), en: String(c.englishTitle), status: String(c.status) })),
  }));
}

/** فصول المنهج ومواضيعها (ويا عدد المحاضرات) */
export async function curriculumTree(env: AppEnv, curriculumId: unknown) {
  const id = uuid(curriculumId, "المنهج");
  const d = await dc(env, `query ($id: UUID!) {
    curriculum(id: $id) { id arabicTitle status
      chapters_on_curriculum(orderBy: [{ orderPosition: ASC }], limit: 50) { id arabicTitle englishTitle orderPosition isTestChapter
        subjects_on_chapter(orderBy: [{ orderPosition: ASC }], limit: 200) { id arabicTitle englishTitle orderPosition
          lectures_on_subject(limit: 500) { id } } } }
  }`, { id }, false);
  const c = d.curriculum as Row | null;
  need(c, "المنهج غير موجود");
  return {
    id, title: String(c!.arabicTitle), status: String(c!.status),
    chapters: ((c!.chapters_on_curriculum ?? []) as Row[]).map((ch) => ({
      id: String(ch.id), ar: String(ch.arabicTitle), en: String(ch.englishTitle), order: Number(ch.orderPosition), test: !!ch.isTestChapter,
      topics: ((ch.subjects_on_chapter ?? []) as Row[]).map((s) => ({ id: String(s.id), ar: String(s.arabicTitle), en: String(s.englishTitle), order: Number(s.orderPosition), lectures: ((s.lectures_on_subject ?? []) as Row[]).length })),
    })),
  };
}

/** محاضرات موضوع بالترتيب */
export async function topicLectures(env: AppEnv, subjectId: unknown) {
  const id = uuid(subjectId, "الموضوع");
  const d = await dc(env, `query ($id: UUID!) {
    subject(id: $id) { id arabicTitle
      lectures_on_subject(orderBy: [{ orderPosition: ASC }], limit: 500) { id title track orderPosition state youtubeUrl privateVideoUrl bunnyVideoId
        lectureAttachments_on_lecture(orderBy: [{ orderPosition: ASC }], limit: 50) { id type url title orderPosition } } }
  }`, { id }, false);
  const s = d.subject as Row | null;
  need(s, "الموضوع غير موجود");
  return {
    id, title: String(s!.arabicTitle),
    lectures: ((s!.lectures_on_subject ?? []) as Row[]).map((l) => ({
      id: String(l.id), title: String(l.title), track: String(l.track), order: Number(l.orderPosition), state: String(l.state),
      youtube: String(l.youtubeUrl ?? ""), private: String(l.privateVideoUrl ?? ""), bunny: String(l.bunnyVideoId ?? ""),
      attachments: ((l.lectureAttachments_on_lecture ?? []) as Row[]).map((a) => ({ id: String(a.id), type: String(a.type), url: String(a.url), title: String(a.title ?? ""), order: Number(a.orderPosition) })),
    })),
  };
}

const STATES = new Set(["draft", "published"]);
/** تعديل محاضرة: العنوان، يوتيوب، الرابط الخاص، الحالة */
export async function saveLecture(env: AppEnv, b: Row) {
  // «كلاهما»: نفس المحاضرة بالعربي والإنگليزي تنحفظ سوه (طلبه 2026-12-02: «ما أريد هوسة»)
  const ids = Array.isArray(b.ids) && b.ids.length ? (b.ids as unknown[]).map((x) => uuid(x, "المحاضرة")) : [uuid(b.id, "المحاضرة")];
  for (const id of ids) await saveOne(env, { ...b, id });
}
async function saveOne(env: AppEnv, b: Row) {
  const id = uuid(b.id, "المحاضرة");
  const title = text(b.title);
  need(title, "اكتب عنوان المحاضرة");
  const state = String(b.state ?? "");
  need(!state || STATES.has(state), "الحالة غير معروفة");
  await dc(env, `mutation ($id: UUID!, $t: String!, $y: String, $p: String${state ? ", $s: String!" : ""}) {
    lecture_update(key: { id: $id }, data: { title: $t, youtubeUrl: $y, privateVideoUrl: $p${state ? ", state: $s" : ""} })
  }`, { id, t: title, y: url(b.youtube), p: url(b.private), ...(state ? { s: state } : {}) }, true);
}

/** محاضرة جديدة بآخر الموضوع (مسودة) */
export async function addLecture(env: AppEnv, b: Row) {
  const sid = uuid(b.subjectId, "الموضوع");
  const title = text(b.title);
  need(title, "اكتب عنوان المحاضرة");
  // عربي، لو إنگليزي، لو «كلاهما» (تنكتب مرة وحدة وتطلع للمسارين بنفس الترتيب)
  const tracks = b.track === "both" ? ["arabic", "english"] : [b.track === "english" ? "english" : "arabic"];
  const t = byTrack((await topicLectures(env, sid)).lectures);
  const order = Math.max(t.arabic.length, t.english.length, ...[...t.arabic, ...t.english].map((l) => l.order + 1));
  for (const track of tracks) {
    await dc(env, `mutation ($s: UUID!, $t: String!, $k: String!, $o: Int!, $y: String) {
      lecture_insert(data: { subject: { id: $s }, title: $t, track: $k, orderPosition: $o, youtubeUrl: $y, state: "draft" })
    }`, { s: sid, t: title, k: track, o: order, y: url(b.youtube) }, true);
  }
}

/** محاضرات الموضوع لكل مسار (عربي / إنگليزي) بالترتيب. الترتيب بداتا التطبيق ممكن يتكرر (كله صفر)، فبعده بترتيبها بالقائمة */
export const byTrack = <T extends { track: string; order: number }>(ls: T[]) => {
  const sorted = ls.map((l, k) => ({ l, k })).sort((a, b) => a.l.order - b.l.order || a.k - b.k).map((x) => x.l);
  return { arabic: sorted.filter((l) => l.track !== "english"), english: sorted.filter((l) => l.track === "english") };
};
/** المحاضرة وتوأمها (نفس مكانها بالمسار الثاني، عربي ↔ إنگليزي) */
export const twinsOf = <T extends { id: string; track: string; order: number }>(ls: T[], id: string): T[] => {
  const t = byTrack(ls);
  const mine = t.arabic.some((l) => l.id === id) ? t.arabic : t.english;
  const other = mine === t.arabic ? t.english : t.arabic;
  const i = mine.findIndex((l) => l.id === id);
  return i < 0 ? [] : [mine[i], ...(other[i] ? [other[i]] : [])];
};
/** يرفع المحاضرة فوك لو ينزلها جوه، ويا توأمها بالمسار الثاني. بعدها كل محاضرة رقمها مكانها (0، 1، 2...) */
export async function moveLecture(env: AppEnv, b: Row) {
  const sid = uuid(b.subjectId, "الموضوع"), id = uuid(b.id, "المحاضرة");
  const t = byTrack((await topicLectures(env, sid)).lectures);
  const mine = t.arabic.some((l) => l.id === id) ? t.arabic : t.english;
  const i = mine.findIndex((l) => l.id === id);
  need(i >= 0, "المحاضرة مو بهذا الموضوع");
  const j = b.dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= mine.length) return;
  const parts: string[] = [], vars: Row = {};
  for (const list of [t.arabic, t.english]) {
    if (list.length > Math.max(i, j)) [list[i], list[j]] = [list[j], list[i]];
    list.forEach((l, idx) => {
      if (l.order === idx) return;
      const k = parts.length;
      parts.push(`m${k}: lecture_update(key: { id: $i${k} }, data: { orderPosition: $o${k} })`);
      vars[`i${k}`] = l.id; vars[`o${k}`] = idx;
    });
  }
  if (!parts.length) return;
  const sig = Object.keys(vars).map((k) => `$${k}: ${k.startsWith("i") ? "UUID!" : "Int!"}`).join(", ");
  await dc(env, `mutation (${sig}) { ${parts.join("\n")} }`, vars, true);
}

/** 📎 مرفق للمحاضرة (لو للعربي والإنگليزي سوه): رابط ملف أو صفحة */
/** أنواع المرفقات بأسماء التطبيق: «audio» القديمة = voice (تسجيل صوتي)، «video» = youtube */
const ATT_TYPE: Record<string, string> = { pdf: "pdf", image: "image", link: "link", voice: "voice", audio: "voice", youtube: "youtube", video: "youtube", text: "text", linked_lecture: "linked_lecture" };
export async function addAttachment(env: AppEnv, b: Row) {
  const ids = (Array.isArray(b.ids) ? b.ids as unknown[] : [b.id]).map((x) => uuid(x, "المحاضرة"));
  const type = ATT_TYPE[String(b.type)] ?? "link";
  // 📝 نص: الكلام نفسه مكان الرابط. 🔗 محاضرة مرتبطة: رقم المحاضرة الثانية (مثل لوحة صديقه)
  const link = type === "text" ? String(b.text ?? b.url ?? "").trim().slice(0, 4000) : type === "linked_lecture" ? uuid(b.target ?? b.url, "المحاضرة المرتبطة") : url(b.url);
  need(link, type === "text" ? "اكتب النص" : "حط رابط المرفق");
  for (const id of ids) {
    const d = await dc(env, `query ($id: UUID!) { lecture(id: $id) { lectureAttachments_on_lecture(limit: 50) { orderPosition } } }`, { id }, false);
    const order = (((d.lecture as Row | null)?.lectureAttachments_on_lecture ?? []) as Row[]).reduce((m, a) => Math.max(m, Number(a.orderPosition)), -1) + 1;
    await dc(env, `mutation ($l: UUID!, $y: String!, $u: String!, $t: String, $o: Int!) {
      lectureAttachment_insert(data: { lecture: { id: $l }, type: $y, url: $u, title: $t, orderPosition: $o })
    }`, { l: id, y: type, u: link, t: text(b.title) || null, o: order }, true);
  }
}
export async function deleteAttachment(env: AppEnv, b: Row) {
  const ids = (Array.isArray(b.attIds) ? b.attIds as unknown[] : [b.attId]).map((x) => uuid(x, "المرفق"));
  for (const id of ids) await dc(env, `mutation ($id: UUID!) { lectureAttachment_delete(key: { id: $id }) }`, { id }, true);
}

/** 🎥 بعد ما ينرفع الفيديو للمشغّل الخاص: رقمه ينحفظ بالمحاضرة (وتوأمها) */
export async function setLectureBunny(env: AppEnv, b: Row) {
  const ids = (Array.isArray(b.ids) ? b.ids as unknown[] : [b.id]).map((x) => uuid(x, "المحاضرة"));
  const guid = String(b.guid ?? "");
  need(/^[0-9a-f-]{36}$/i.test(guid), "رقم الفيديو غلط");
  for (const id of ids) await dc(env, `mutation ($id: UUID!, $g: String!) { lecture_update(key: { id: $id }, data: { bunnyVideoId: $g }) }`, { id, g: guid }, true);
}
/** 🗑 يحذف المحاضرة (ويا مرفقاتها)، نفس لوحة صديقه. ids: المحاضرة وتوأمها لو بس وحدة */
export async function deleteLectures(env: AppEnv, b: Row) {
  const ids = (Array.isArray(b.ids) ? b.ids as unknown[] : [b.id]).map((x) => uuid(x, "المحاضرة"));
  for (const id of ids) {
    await dc(env, `mutation ($id: UUID!) { lectureAttachment_deleteMany(where: { lectureId: { eq: $id } }) }`, { id }, true);
    await dc(env, `mutation ($id: UUID!) { lectureCenterPublishDate_deleteMany(where: { lectureId: { eq: $id } }) }`, { id }, true);
    await dc(env, `mutation ($id: UUID!) { lecture_delete(key: { id: $id }) }`, { id }, true);
  }
  return ids.length;
}
/** 📋 ينسخ المحاضرة (ويا توأمها) لآخر موضوع ثاني: العنوان والفيديوهات والمرفقات. «📗📙📘» تنضاف وحدها بمكانها الجديد */
export async function copyLectures(env: AppEnv, b: Row) {
  const ids = (Array.isArray(b.ids) ? b.ids as unknown[] : [b.id]).map((x) => uuid(x, "المحاضرة"));
  const target = uuid(b.targetSubjectId, "الموضوع");
  const t = byTrack((await topicLectures(env, target)).lectures);
  const order = Math.max(t.arabic.length, t.english.length, ...[...t.arabic, ...t.english].map((l) => l.order + 1));
  const made: string[] = [];
  for (const id of ids) {
    const d = await dc(env, `query ($id: UUID!) { lecture(id: $id) { title track youtubeUrl privateVideoUrl bunnyVideoId questionThresholdPercent
      lectureAttachments_on_lecture(orderBy: [{ orderPosition: ASC }], limit: 50) { type url title orderPosition } } }`, { id }, false);
    const l = d.lecture as Row | null;
    need(l, "المحاضرة مو موجودة");
    const ins = await dc(env, `mutation ($s: UUID!, $k: String!, $t: String!, $o: Int!, $q: Int!) {
      lecture_insert(data: { subject: { id: $s }, track: $k, title: $t, orderPosition: $o, questionThresholdPercent: $q, state: "draft" })
    }`, { s: target, k: String(l!.track), t: String(l!.title), o: order, q: Number(l!.questionThresholdPercent ?? 0) }, true);
    const nid = String((ins.lecture_insert as Row | undefined)?.id ?? "");
    need(nid, "ما انضافت النسخة، حاول مرة ثانية");
    const set: Row = {};
    if (l!.youtubeUrl) set.youtubeUrl = l!.youtubeUrl;
    if (l!.privateVideoUrl) set.privateVideoUrl = l!.privateVideoUrl;
    if (l!.bunnyVideoId) set.bunnyVideoId = l!.bunnyVideoId;
    for (const [k, v] of Object.entries(set)) await dc(env, `mutation ($id: UUID!, $v: String) { lecture_update(key: { id: $id }, data: { ${k}: $v }) }`, { id: nid, v }, true);
    for (const a of ((l!.lectureAttachments_on_lecture ?? []) as Row[]).filter((a) => a.type !== "qbook" && a.type !== "qsolve")) {
      await dc(env, `mutation ($l: UUID!, $y: String!, $u: String!, $t: String, $o: Int!) {
        lectureAttachment_insert(data: { lecture: { id: $l }, type: $y, url: $u, title: $t, orderPosition: $o })
      }`, { l: nid, y: String(a.type), u: String(a.url), t: a.title ?? null, o: Number(a.orderPosition) }, true);
    }
    made.push(nid);
  }
  return made;
}

/** فصل جديد بآخر المنهج، وموضوع جديد بآخر الفصل */
export async function addChapter(env: AppEnv, b: Row) {
  const cid = uuid(b.curriculumId, "المنهج");
  const ar = text(b.ar), en = text(b.en) || ar;
  need(ar, "اكتب اسم الفصل");
  const tree = await curriculumTree(env, cid);
  const order = tree.chapters.reduce((m, c) => Math.max(m, c.order), 0) + 1;
  // 🎁 تجريبي (طلبه 2026-12-03): الطالب يشوفه بلا ما يختار أوقات، لأن ما ينحسب شراء. كل فصل غيره قابل للشراء
  await dc(env, `mutation ($c: UUID!, $a: String!, $e: String!, $o: Int!, $t: Boolean!) {
    chapter_insert(data: { curriculum: { id: $c }, arabicTitle: $a, englishTitle: $e, orderPosition: $o, isTestChapter: $t, isPurchasable: true })
  }`, { c: cid, a: ar, e: en, o: order, t: !!b.test }, true);
}
/** 🎁 الفصل تجريبي (بلا أوقات) لو فصل عادي */
export async function setChapterTest(env: AppEnv, b: Row) {
  const id = uuid(b.chapterId, "الفصل");
  await dc(env, `mutation ($id: UUID!, $t: Boolean!) { chapter_update(key: { id: $id }, data: { isTestChapter: $t }) }`, { id, t: !!b.test }, true);
}
export async function addTopic(env: AppEnv, b: Row) {
  const chid = uuid(b.chapterId, "الفصل");
  const ar = text(b.ar), en = text(b.en) || ar;
  need(ar, "اكتب اسم الموضوع");
  const d = await dc(env, `query ($id: UUID!) { chapter(id: $id) { subjects_on_chapter(limit: 200) { orderPosition } } }`, { id: chid }, false);
  const ch = d.chapter as Row | null;
  need(ch, "الفصل غير موجود");
  const order = ((ch!.subjects_on_chapter ?? []) as Row[]).reduce((m, s) => Math.max(m, Number(s.orderPosition)), -1) + 1;
  await dc(env, `mutation ($c: UUID!, $a: String!, $e: String!, $o: Int!) {
    subject_insert(data: { chapter: { id: $c }, arabicTitle: $a, englishTitle: $e, orderPosition: $o })
  }`, { c: chid, a: ar, e: en, o: order }, true);
}

/** 📋 استنساخ فصل كامل لمنهج ثاني (سنة ثانية): الفصل ومواضيعه ومحاضراته بفيديواتها ومرفقاتها. يرجع كم محاضرة انسخت */
export async function cloneChapter(env: AppEnv, b: Row) {
  const chid = uuid(b.chapterId, "الفصل"), target = uuid(b.targetCurriculumId, "المنهج الهدف");
  const d = await dc(env, `query ($id: UUID!) {
    chapter(id: $id) { id arabicTitle englishTitle orderPosition isPurchasable isReturnable isTestChapter priceLessons priceExams priceBoth curriculum { id }
      subjects_on_chapter(orderBy: [{ orderPosition: ASC }], limit: 200) { arabicTitle englishTitle orderPosition
        lectures_on_subject(orderBy: [{ orderPosition: ASC }], limit: 500) { title track orderPosition bunnyVideoId privateVideoUrl youtubeUrl questionThresholdPercent state
          lectureAttachments_on_lecture(orderBy: [{ orderPosition: ASC }], limit: 50) { type url title orderPosition } } } }
  }`, { id: chid }, false);
  const ch = d.chapter as Row | null;
  need(ch, "الفصل غير موجود");
  need(String((ch!.curriculum as Row)?.id) !== target, "اختار منهج غير منهج هذا الفصل");
  const tree = await curriculumTree(env, target);
  need(!tree.chapters.some((c) => c.order === Number(ch!.orderPosition)), `المنهج الهدف بيه فصل رقم ${ch!.orderPosition} من قبل. امسحه لو اختار منهج ثاني`);
  const nc = await dc(env, `mutation ($c: UUID!, $a: String!, $e: String!, $o: Int!, $p: Boolean!, $r: Boolean!, $t: Boolean, $pl: Int, $pe: Int, $pb: Int) {
    chapter_insert(data: { curriculum: { id: $c }, arabicTitle: $a, englishTitle: $e, orderPosition: $o, isPurchasable: $p, isReturnable: $r, isTestChapter: $t, priceLessons: $pl, priceExams: $pe, priceBoth: $pb })
  }`, { c: target, a: ch!.arabicTitle, e: ch!.englishTitle, o: ch!.orderPosition, p: !!ch!.isPurchasable, r: !!ch!.isReturnable, t: ch!.isTestChapter ?? false, pl: ch!.priceLessons ?? null, pe: ch!.priceExams ?? null, pb: ch!.priceBoth ?? null }, true);
  const newCh = String((nc.chapter_insert as Row | undefined)?.id ?? "");
  need(newCh, "ما انسوى الفصل الجديد");
  let lectures = 0;
  for (const s of (ch!.subjects_on_chapter ?? []) as Row[]) {
    const ns = await dc(env, `mutation ($c: UUID!, $a: String!, $e: String!, $o: Int!) {
      subject_insert(data: { chapter: { id: $c }, arabicTitle: $a, englishTitle: $e, orderPosition: $o })
    }`, { c: newCh, a: s.arabicTitle, e: s.englishTitle, o: s.orderPosition }, true);
    const sid = String((ns.subject_insert as Row | undefined)?.id ?? "");
    for (const l of (s.lectures_on_subject ?? []) as Row[]) {
      const nl = await dc(env, `mutation ($s: UUID!, $t: String!, $k: String!, $o: Int!, $b: String, $p: String, $y: String, $q: Int!, $st: String!) {
        lecture_insert(data: { subject: { id: $s }, title: $t, track: $k, orderPosition: $o, bunnyVideoId: $b, privateVideoUrl: $p, youtubeUrl: $y, questionThresholdPercent: $q, state: $st })
      }`, { s: sid, t: l.title, k: l.track, o: l.orderPosition, b: l.bunnyVideoId ?? null, p: l.privateVideoUrl ?? null, y: l.youtubeUrl ?? null, q: Number(l.questionThresholdPercent ?? 0), st: String(l.state) === "published" ? "published" : "draft" }, true);
      const lid = String((nl.lecture_insert as Row | undefined)?.id ?? "");
      lectures++;
      for (const a of (l.lectureAttachments_on_lecture ?? []) as Row[]) {
        await dc(env, `mutation ($l: UUID!, $y: String!, $u: String!, $t: String, $o: Int!) {
          lectureAttachment_insert(data: { lecture: { id: $l }, type: $y, url: $u, title: $t, orderPosition: $o })
        }`, { l: lid, y: a.type, u: a.url, t: a.title ?? null, o: a.orderPosition }, true);
      }
    }
  }
  return { chapter: newCh, lectures };
}
