// 📎 شرح السبورة ينزل بملحقات المحاضرة بتطبيق قصي (طلبه 2026-11-25): «جوا كل محاضرة أكو الملحقات».
// سيرفرنا يقرا محاضرات التطبيق (الفصل ← الموضوع ← عربي/انگليزي ← المحاضرة) ويضيف ملحق نوعه «board»
// رابطه صفحة السبورة بالشرح. التطبيق (بعد التحديث) يفتحه جوه التطبيق على سبورة الطالب.
// يحتاج إذن «Firebase Data Connect Admin» لحساب سيرفرنا على مشروع التطبيق qmath-iq (يعطيه الأستاذ بنفسه).
// مفتاح بيد الأستاذ: مطفي (الشرح يوصل برسالة بس) / تجربة (داتا التجربة) / الحقيقي
import { kvGet, kvSet, type Row } from "./db.ts";
import { PROJECT, type AppEnv } from "./appLink.ts";
import { need } from "./webApi.ts";

const REGION = "europe-west4";
const SERVICE: Record<AppEnv, string> = { staging: "qmath-iq-staging-service", prod: "qmath-iq-service" };
export const BOARD_TYPE = "board";
const KV = "board_app";

export async function boardAppEnv(): Promise<AppEnv | null> {
  const v = await kvGet(KV);
  return v === "staging" || v === "prod" ? v : null;
}
export const setBoardAppEnv = (v: unknown) => kvSet(KV, v === "staging" || v === "prod" ? v : "");

type Dc = (env: AppEnv, query: string, variables: Row, write: boolean) => Promise<Row>;
/** الطلب لداتا التطبيق كمسؤول (بإذن حساب سيرفرنا) */
const dcAdmin: Dc = async (env, query, variables, write) => {
  const { GoogleAuth } = await import("google-auth-library");
  const token = await new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] }).getAccessToken().catch(() => null);
  need(token, "ما گدرنا نوصل لداتا التطبيق هسه، حاول بعد شوية", 503);
  const url = `https://firebasedataconnect.googleapis.com/v1/projects/${PROJECT}/locations/${REGION}/services/${SERVICE[env]}:${write ? "executeGraphql" : "executeGraphqlRead"}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-goog-user-project": PROJECT },
    body: JSON.stringify({ query, variables }),
  });
  const j = (await r.json().catch(() => ({}))) as Row;
  if (r.status === 403) {
    console.error("board app dc 403", JSON.stringify(j).slice(0, 300));
    need(false, "سيرفرنا بعده ما عنده إذن يكتب بملحقات محاضرات التطبيق. لازم تعطيه إذن «Firebase Data Connect Admin» على مشروع التطبيق", 403);
  }
  if (!r.ok || (j.errors as unknown[] | undefined)?.length) {
    console.error("board app dc", r.status, JSON.stringify(j).slice(0, 400));
    need(false, "ما گدرنا نوصل لمحاضرات التطبيق، حاول مرة ثانية", 502);
  }
  return (j.data ?? {}) as Row;
};
let dc: Dc = dcAdmin;
/** للفحوصات بس */
export const setDcForTest = (f: Dc | null) => { dc = f ?? dcAdmin; };

export type AppLecture = { id: string; title: string; track: "arabic" | "english"; draft: boolean };
export type AppTopic = { id: string; name: string; lectures: AppLecture[] };
export type AppChapter = { ch: number; name: string; topics: AppTopic[] };

/** فصول التطبيق 1-5 (المنهج المنشور، بلا الفصول التجريبية) ومواضيعها ومحاضراتها بالترتيب */
export async function appLectures(env: AppEnv): Promise<AppChapter[]> {
  const d = await dc(env, `query {
    curricula(where: { status: { eq: "published" } }, limit: 20) {
      chapters_on_curriculum(orderBy: [{ orderPosition: ASC }], limit: 50) {
        orderPosition arabicTitle isTestChapter
        subjects_on_chapter(orderBy: [{ orderPosition: ASC }], limit: 200) {
          id arabicTitle
          lectures_on_subject(orderBy: [{ orderPosition: ASC }], limit: 500) { id title track state }
        }
      }
    }
  }`, {}, false);
  const out = new Map<number, AppChapter>();
  for (const cu of (d.curricula ?? []) as Row[]) {
    for (const c of (cu.chapters_on_curriculum ?? []) as Row[]) {
      const ch = Number(c.orderPosition);
      if (!(ch >= 1 && ch <= 5) || c.isTestChapter) continue;
      const row = out.get(ch) ?? { ch, name: String(c.arabicTitle ?? ""), topics: [] };
      for (const s of (c.subjects_on_chapter ?? []) as Row[]) {
        const lectures = ((s.lectures_on_subject ?? []) as Row[])
          .filter((l) => l.track === "arabic" || l.track === "english")
          .map((l) => ({ id: String(l.id), title: String(l.title ?? ""), track: l.track as AppLecture["track"], draft: l.state !== "published" }));
        if (lectures.length) row.topics.push({ id: String(s.id), name: String(s.arabicTitle ?? ""), lectures });
      }
      out.set(ch, row);
    }
  }
  return [...out.values()].sort((a, b) => a.ch - b.ch);
}

const UUID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;

/** المحاضرة نفسها: عنوانها وموضوعها وفصلها (للرسالة ولفحص الفصل) */
export async function appLecture(env: AppEnv, id: string) {
  need(UUID.test(id), "اختار المحاضرة");
  const d = await dc(env, `query ($id: UUID!) {
    lecture(id: $id) { id title track subject { arabicTitle chapter { orderPosition } } lectureAttachments_on_lecture(limit: 10000) { id } }
  }`, { id }, false);
  const l = d.lecture as Row | null;
  need(l, "المحاضرة مو موجودة بالتطبيق", 404);
  return {
    id: String(l!.id), title: String(l!.title ?? ""), track: String(l!.track ?? ""),
    topic: String(l!.subject?.arabicTitle ?? ""), ch: Number(l!.subject?.chapter?.orderPosition ?? 0),
    count: ((l!.lectureAttachments_on_lecture ?? []) as Row[]).length,
  };
}

/** يضيف الشرح آخر ملحق بالمحاضرة */
export async function addBoardAttachment(env: AppEnv, lectureId: string, url: string, title: string, after: number, type = BOARD_TYPE): Promise<string> {
  const d = await dc(env, `mutation ($l: UUID!, $u: String!, $t: String, $o: Int!, $y: String!) {
    lectureAttachment_insert(data: { lecture: { id: $l }, type: $y, url: $u, title: $t, orderPosition: $o })
  }`, { l: lectureId, u: url, t: title.slice(0, 200), o: after + 1, y: type }, true);
  const id = String((d.lectureAttachment_insert as Row | undefined)?.id ?? "");
  need(id, "ما انضاف الملحق بالتطبيق، حاول مرة ثانية", 502);
  return id;
}

/** يشيل ملحق الشرح من المحاضرة (لما يسحب الشرح) */
export async function removeBoardAttachment(env: AppEnv, id: string) {
  if (!UUID.test(id)) return;
  await dc(env, `mutation ($id: UUID!) { lectureAttachment_delete(key: { id: $id }) }`, { id }, true);
}

// ---------- 📗📙 «الوزاريات» و«الإثرائيات» بملحقات كل محاضرة بالتطبيق (lib/lectureQs.ts)، طلبه 2026-12-02،
// بدل الزرين القدام «📘 الملزمة» و«✍️ حلّي» (ينشالن وحدهن). النوع «qbook» حتى نسخة التطبيق الحالية تفتحهن
export const QBOOK_TYPE = "qbook", QSOLVE_TYPE = "qsolve";
type LqAtt = { lec: string; qbook?: string; solve?: string; wz?: string; ith?: string; book?: string };
const lqKey = (env: AppEnv) => `lq_atts_${env}`;
async function lqList(env: AppEnv): Promise<LqAtt[]> { try { const j = JSON.parse((await kvGet(lqKey(env))) ?? "[]"); return Array.isArray(j) ? j : []; } catch { return []; } }
export const QPARTS = [{ sec: "book", title: "📘 دفتر المحاضرات: اكتب حلك عليه مثل الدفتر (بلا حل نموذجي)" }, { sec: "wz", title: "📗 الوزاريات: كل سؤال وتحته فراغ تحل بيه، والحل النموذجي ويا الفيديو" }, { sec: "ith", title: "📙 الإثرائيات: كل سؤال وتحته فراغ تحل بيه، والحل النموذجي ويا الفيديو" }] as const;

/** يمر على محاضرات التطبيق (أو اللي بـ only بس): يحفظ معلوماتها، واللي إلها أسئلة وزارية / إثرائية بالملازم
 *  تنضاف إلها «📗 الوزاريات» / «📙 الإثرائيات» آخر ملحقاتها، والزرين القدام ينشالن */
export async function syncLectureAtts(env: AppEnv, base: string, only?: string[]) {
  const { find } = await import("./db.ts");
  const { lecNumber, lectureQs, saveLecInfo } = await import("./lectureQs.ts");
  const books = await find("note_books");
  const done = await lqList(env);
  const byLec = new Map(done.map((x) => [x.lec, x]));
  const want = only ? new Set(only.map((x) => x.replace(/-/g, "").toLowerCase())) : null;
  let added = 0, already = 0, none = 0;
  const save = () => kvSet(lqKey(env), JSON.stringify([...byLec.values()]));
  for (const c of await appLectures(env)) {
    const topics = c.topics.map((t) => t.name);
    for (const [ti, t] of c.topics.entries()) {
      for (const track of ["arabic", "english"] as const) {
        const lecs = t.lectures.filter((l) => l.track === track);
        for (const [k, l] of lecs.entries()) {
          if (want && !want.has(l.id.replace(/-/g, "").toLowerCase())) continue;
          const info = { id: l.id, env, ch: c.ch, lang: track === "english" ? "en" as const : "ar" as const, topics, ti, lec: lecNumber(l.title) || k + 1, title: l.title, topic: t.name };
          await saveLecInfo(info);
          const secs = new Set((await lectureQs(books, info, true)).map((q) => q.sec));
          const x: LqAtt = byLec.get(l.id) ?? { lec: l.id };
          const missing = QPARTS.filter((p) => secs.has(p.sec) && !x[p.sec]);
          if (!missing.length && !x.qbook && !x.solve) { if (secs.size) already++; else none++; continue; }
          // الزرين القدام ينشالن
          if (x.qbook) await removeBoardAttachment(env, x.qbook);
          if (x.solve) await removeBoardAttachment(env, x.solve);
          delete x.qbook; delete x.solve;
          let n = (await appLecture(env, l.id)).count;
          for (const p of missing) x[p.sec] = await addBoardAttachment(env, l.id, `${base}/store/qbook?lec=${l.id}.${p.sec}`, p.title, n++, QBOOK_TYPE);
          byLec.set(l.id, x);
          await save();
          if (missing.length) added++; else none++;
        }
      }
    }
  }
  return { added, already, none };
}
/** ⛔ مرة وحدة (طلبه 2026-12-03): مرفقاتنا تنشال من المحاضرات الحقيقية، لأن طلاب صديقه القدامى يشوفوها.
 *  يمر على كل المحاضرات ويشيل أي مرفق من نوعنا (الملزمة، حلّي، الدفتر، الوزاريات، الإثرائيات)، حتى لو رقمه ما محفوظ.
 *  مرفقات صديقه والأستاذ (يوتيوب، PDF، صوت، صورة، شرح السبورة) ما تنلمس */
export async function clearProdOnce() {
  if (await kvGet("lq_prod_swept") === "1") return 0;
  await clearLectureAtts("prod");
  const d = await dc("prod", `query { curricula(limit: 50) { chapters_on_curriculum(limit: 50) { subjects_on_chapter(limit: 300) {
    lectures_on_subject(limit: 500) { lectureAttachments_on_lecture(limit: 200) { id type url } } } } } }`, {}, false);
  let n = 0;
  for (const cu of (d.curricula ?? []) as Row[]) for (const ch of (cu.chapters_on_curriculum ?? []) as Row[]) for (const s of (ch.subjects_on_chapter ?? []) as Row[])
    for (const l of (s.lectures_on_subject ?? []) as Row[]) for (const a of (l.lectureAttachments_on_lecture ?? []) as Row[]) {
      const ours = a.type === QBOOK_TYPE || a.type === QSOLVE_TYPE || /\/store\/qbook\?lec=|\/store\/board\?solve=/.test(String(a.url ?? ""));
      if (ours) { await removeBoardAttachment("prod", String(a.id)); n++; }
    }
  await kvSet("lq_prod_swept", "1");
  console.log("lq prod sweep removed", n);
  return n;
}
/** يشيل الأزرار من كل المحاضرات */
export async function clearLectureAtts(env: AppEnv) {
  const done = await lqList(env);
  for (const x of done) for (const id of [x.qbook, x.solve, x.wz, x.ith, x.book]) if (id) await removeBoardAttachment(env, id);
  await kvSet(lqKey(env), "[]");
  return done.length;
}
export const lectureAttCount = async (env: AppEnv) => (await lqList(env)).length;
