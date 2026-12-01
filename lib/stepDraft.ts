// 🧠 تحليل الخطوات مالتنا (طلبه 2026-12-01: «تسوي لي تحليل على فاينل الفصل الثاني على مود نمشي عليه»).
// يقرا ملف الحل النموذجي للنموذج كله مرة وحدة (البلوكات ودرجاتها مثل «(6 درجات)»)، ويطلّع الخطوات بالعربي بكلام الأستاذ،
// والبلوك الكبير يقترح تقسيمه لأجزاء أصغر (حتى الطالب اللي كتب نص البلوك ياخذ درجته بالضبط). مستقل عن محرك مؤمل.
// ينحفظ لحاله (qg_draft_v_<id>) جنب الخطوات المحفوظة، وما يغير شي إلا من يدوس «✅ امشي على هاي الخطوات»
// (وقتها الخطوات القديمة تنحفظ نسخة: ai_rubric_bak_q_<id>)
import { find, kvGet, kvSet, one } from "./db.ts";
import { readRef, rubricFull, type RubricStep } from "./aiGrade.ts";
import { MODEL } from "./booklets.ts";
import { addSpend } from "./aiSpend.ts";
import { qgCreate, usdOf } from "./qusayGrade.ts";
import { stamp } from "./util.ts";

export type DraftStep = { text: string; points: number; parts?: { text: string; points: number }[] };
export type DraftQ = { n: number; max: number; steps: DraftStep[]; ok: boolean };
export type Draft = { at: string; usd: number; qs: DraftQ[] };
const draftKey = (vid: number) => `qg_draft_v_${vid}`;
export const draftOf = async (vid: number): Promise<Draft | null> => { try { return JSON.parse((await kvGet(draftKey(vid))) ?? "null"); } catch { return null; } };

const SYS = `You read an Iraqi math teacher's MODEL ANSWER (a PDF he wrote, in Arabic, with math) for one exam version, and write the MARKING STEPS for each question, exactly the way he marks.
- The teacher splits each question's solution into BLOCKS and writes each block's marks beside it, e.g. "( درجات 6 )" or "(4 درجات)". Each block is ONE step with exactly those points. Never invent steps or marks that are not in the model answer, and never change his marks.
- ONE MARK LABEL = ONE BLOCK: a block is ALL the lines inside one shaded band / box that has ONE mark label, even when it holds several results (e.g. "C=2, the foci" and "PF1 = ..." under one "(3 درجات)" label are ONE 3-point step). Never split a block in two and give each part the full mark: the number of steps equals the number of mark labels of that question.
- The steps of a question must add up to the question's maximum mark (given). If his blocks do not add up, still copy his blocks and marks as they are.
- "text": the block's content in the teacher's own words and math, in order: Arabic words kept, every math expression as LaTeX between $ signs, one line per equation joined with " ; ". Keep it complete but short (the key equations and results of the block).
- "parts": for a block worth 4 points or more that contains several separate results, suggest how to split it into smaller parts for partial credit: WHOLE-number points, the parts adding up EXACTLY to the block's points. The parts must COVER EVERY LINE of the block, in order, with no line left out: the first part starts at the block's first line (e.g. "$C=\sqrt{6}$") and the last part ends at its last line; each part is a run of consecutive lines ending with one result. Give more points to the harder/main results. For a small block or one single result, "parts" is [].
- A drawing block (الرسم) is its own step, text "الرسم" plus what must be drawn.
- Copy the teacher's abbreviations and short words EXACTLY as written, never expand or explain them: "و هـ م" stays "و هـ م", "LHS" stays "LHS", "ق.ن" stays "ق.ن", "سيني" stays "سيني".
Answer only the JSON.`;
const SCHEMA = { type: "object", properties: { questions: { type: "array", items: { type: "object", properties: {
  n: { type: "integer" },
  steps: { type: "array", items: { type: "object", properties: { text: { type: "string" }, points: { type: "integer" }, parts: { type: "array", items: { type: "object", properties: { text: { type: "string" }, points: { type: "integer" } }, required: ["text", "points"], additionalProperties: false } } }, required: ["text", "points", "parts"], additionalProperties: false } },
}, required: ["n", "steps"], additionalProperties: false } } }, required: ["questions"], additionalProperties: false } as const;

/** يحلل نموذج واحد من ملف حله النموذجي */
type Got = { questions?: { n: number; steps: DraftStep[] }[] };
type Msg = { content: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }; model?: string };
const usdIn = (msg: Msg) => { const u = msg.usage ?? {}; return usdOf({ in: u.input_tokens ?? 0, cw: u.cache_creation_input_tokens ?? 0, cr: u.cache_read_input_tokens ?? 0, out: u.output_tokens ?? 0, m: msg.model }, false); };
/** الذكاء يكتب «\rightarrow» بالـ JSON بشرطة وحدة أحياناً، فتصير «\r» حرف تحكم وتطلع «ightarrow» (فاينل ف2، 2026-12-01):
 *  حروف التحكم بنص الرياضيات ترجع أوامرها (\r \t \f \b) */
export const fixTex = (t: string) => t.replace(/\r(?=[a-z])/g, "\\r").replace(/\t(?=[a-z])/g, "\\t").replace(/\f(?=[a-z])/g, "\\f").replace(/\x08(?=[a-z])/g, "\\b");
const readGot = (msg: Msg): Got => { try { return JSON.parse(msg.content.find((c) => c.type === "text")?.text ?? "{}"); } catch { return {}; } };
export async function draftVersion(vid: number): Promise<Draft> {
  const v = await one("bank_versions", { id: vid });
  if (!v?.answer_pdf) throw new Error("هذا النموذج ما إله ملف حل نموذجي");
  const pdf = await readRef(String(v.answer_pdf));
  if (!pdf) throw new Error("ملف الحل النموذجي ما ينقرا");
  const qs = await find("bank_questions", { version_id: vid }, { order: ["n"] });
  const list = qs.map((q) => `- Question ${q.n}: maximum ${Number(q.max_mark) || 0} marks${q.q_text ? `. Text: ${String(q.q_text).slice(0, 400)}` : ""}`).join("\n");
  const msg = await qgCreate({
    model: MODEL, max_tokens: 16000, system: SYS,
    output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
    messages: [{ role: "user", content: [
      // الملف بالكاش: إذا رجع يقرا سؤال مرة ثانية، الملف يكلف عُشر سعره
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") }, cache_control: { type: "ephemeral" } },
      { type: "text", text: `The questions of this version and their maximum marks:\n${list}\n\nWrite the marking steps of every question.` },
    ] }],
  } as never);
  let usd = usdIn(msg);
  const got = readGot(msg);
  if (!got.questions) throw new Error("جواب التحليل ما انقرا، جرب مرة ثانية");
  // سؤال مجموع بلوكاته مو درجته (مثل س7 بالفاينل: بلوك وحد بيه نتيجتين انقسم لاثنين): يرجع يقراه مرة ثانية بس هو
  const sumOf = (st: DraftStep[]) => st.reduce((t, x) => t + (Math.round(Number(x.points)) || 0), 0);
  const findQ = (n: unknown) => got.questions!.find((x) => Number(x.n) === Number(n));
  const bad = qs.filter((q) => { const g = findQ(q.n); return !g || sumOf(g.steps) !== (Number(q.max_mark) || 0); });
  if (bad.length) {
    const why = bad.map((q) => `Question ${q.n}: your steps add up to ${sumOf(findQ(q.n)?.steps ?? [])} but its maximum is ${Number(q.max_mark) || 0}.`).join("\n");
    const again = await qgCreate({
      model: MODEL, max_tokens: 8000, system: SYS,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: [
        { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") }, cache_control: { type: "ephemeral" } },
        { type: "text", text: `The questions of this version and their maximum marks:\n${list}\n\n${why}\nLook again at the mark labels of ${bad.length > 1 ? "these questions" : "this question"} only: count its mark labels, and put ALL the lines under one label into ONE step (one block can hold several results). Write the steps of ${bad.map((q) => `question ${q.n}`).join(", ")} only.` },
      ] }],
    } as never);
    usd += usdIn(again);
    for (const g of readGot(again).questions ?? []) {
      const q = bad.find((x) => Number(x.n) === Number(g.n));
      if (q && sumOf(g.steps) === (Number(q.max_mark) || 0)) got.questions = [...got.questions!.filter((x) => Number(x.n) !== Number(g.n)), g];
    }
  }
  await addSpend("qusay", usd);
  const out: DraftQ[] = qs.map((q) => {
    const g = got.questions?.find((x) => Number(x.n) === Number(q.n));
    const steps = (g?.steps ?? []).map((s) => {
      const points = Math.max(0, Math.round(Number(s.points) || 0));
      const parts = (s.parts ?? []).map((p) => ({ text: fixTex(String(p.text ?? "").trim()), points: Math.max(0, Math.round(Number(p.points) || 0)) })).filter((p) => p.text);
      const partsOk = parts.length > 1 && parts.reduce((t, p) => t + p.points, 0) === points;
      return { text: fixTex(String(s.text ?? "").trim()), points, ...(partsOk ? { parts } : {}) };
    }).filter((s) => s.text);
    const max = Number(q.max_mark) || 0;
    return { n: Number(q.n), max, steps, ok: steps.length > 0 && steps.reduce((t, s) => t + s.points, 0) === max };
  });
  const d: Draft = { at: stamp(), usd, qs: out };
  await kvSet(draftKey(vid), JSON.stringify(d));
  return d;
}

/** للمقارنة بالصفحة: لكل نموذج، كل سؤال، خطواتنا جنب الخطوات المحفوظة (اللي يمشي عليها التصحيح هسه) */
export async function draftView(examId: number) {
  const out = [];
  for (const v of await find("bank_versions", { exam_id: examId }, { order: ["id"] })) {
    const d = await draftOf(Number(v.id));
    const qs = [];
    for (const q of await find("bank_questions", { version_id: v.id }, { order: ["n"] })) {
      const saved = (await rubricFull(Number(q.id)))?.steps ?? [];
      qs.push({ n: Number(q.n), max: Number(q.max_mark) || 0, saved, mine: d?.qs.find((x) => x.n === Number(q.n)) ?? null });
    }
    out.push({ id: Number(v.id), model: String(v.model ?? ""), hasPdf: !!v.answer_pdf, at: d?.at ?? "", iqd: d ? Math.round(d.usd * 1600) : null, qs });
  }
  return out;
}

/** «✅ امشي على هاي الخطوات»: الأجزاء (إذا البلوك مقسم) تصير خطوات، والقديمة تنحفظ نسخة. طرق الحل الثانية ونوع السؤال وفصله يبقون */
export async function useDraft(vid: number): Promise<number> {
  const d = await draftOf(vid);
  if (!d) throw new Error("حلل هذا النموذج أول");
  let n = 0;
  for (const q of await find("bank_questions", { version_id: vid }, { order: ["n"] })) {
    const dq = d.qs.find((x) => x.n === Number(q.n));
    if (!dq?.ok) continue;
    const steps: RubricStep[] = dq.steps.flatMap((s) => (s.parts?.length ? s.parts : [{ text: s.text, points: s.points }]));
    const key = `ai_rubric_q_${q.id}`;
    const old = await kvGet(key);
    if (old && !(await kvGet(`ai_rubric_bak_q_${q.id}`))) await kvSet(`ai_rubric_bak_q_${q.id}`, old);
    let prev: Record<string, unknown> = {};
    try { prev = JSON.parse(old ?? "{}") ?? {}; } catch { prev = {}; }
    await kvSet(key, JSON.stringify({ ...prev, steps, by: "qusay-draft", at: stamp() }));
    n++;
  }
  return n;
}
