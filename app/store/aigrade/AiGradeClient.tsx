"use client";
// نظام التصحيح AI: صاحب البوت يشغله، يختار بكل فصل المواضيع اللي يصححها ومنو توصله الأوراق اللي
// مو متأكد منها، يحفظ خطوات حل كل سؤال، ويشوف سجله وشگد صرف
import { useEffect, useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";
import SpendCard from "../SpendCard";
import PhotoPick from "../PhotoPick";
import Thumbs from "../Thumbs";

type Step = { text: string; points: number };
type Figure = "auto" | "none" | "graph" | "geometry" | "both";
type Unit = "auto" | "none" | "complex" | "conics" | "derivatives" | "integration" | "differential_equations";
type Q = { id: number; n: number; max: number; q: string | null; a: string[]; steps: Step[] | null; alts?: Step[][]; figure?: Figure; fn?: string; chapter?: Unit };
/** فصل السؤال من المنهج: كل فصل إله قواعد تصحيح ثابتة وفحوصات جبر خاصة بيه */
const UNIT_LABEL: Record<Unit, string> = {
  auto: "🔎 تلقائي (من فصل الامتحان)",
  complex: "1️⃣ الأعداد المركبة",
  conics: "2️⃣ القطوع المخروطية",
  derivatives: "3️⃣ تطبيقات التفاضل",
  integration: "4️⃣ التكامل",
  differential_equations: "5️⃣ المعادلات التفاضلية",
  none: "➖ بدون قواعد فصل",
};
const UNIT_HINT: Partial<Record<Unit, string>> = {
  complex: "a+bi و (a,b) والصيغة القطبية نفس العدد، والسعة تصح بزيادة دورة كاملة، وكل الجذور مطلوبة.",
  conics: "المعادلة بأي ترتيب أو مضروبة بعدد نفس القطع، والبؤر والرؤوس تنقارن بالحساب.",
  derivatives: "الجذر اللي خارج المجال لازم يهمل، والنهاية العظمى والصغرى تحتاج اختبار، والمعدل يحافظ على إشارته.",
  integration: "التكامل غير المحدد بأي صيغة صح إذا الفرق ثابت، ونسيان +c ينقص نص درجة الجواب النهائي بس، والمساحة ما تكون سالبة.",
  differential_equations: "الحل العام بأي صيغة مكافئة صح (y = ce^x و ln y = x + c)، والثابت ممكن يتغير اسمه أو شكله.",
};
/** نوع السؤال: سؤال الرسم يتصحح رسمه بطريقته الخاصة (شكله ونقاطه تنقارن بالحساب)، بعيد عن خطوات الحل المكتوبة */
const FIGURE_LABEL: Record<Figure, string> = {
  auto: "🔎 تلقائي (يعرفه من الخطوات)",
  none: "✍️ مو سؤال رسم",
  graph: "📈 رسم بياني (دالة، قطع مخروطي، نقاط)",
  geometry: "📐 شكل هندسي",
  both: "📈📐 رسم بياني وشكل هندسي سوية",
};
const WAY = ["الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة"];
type Version = { id: number; model: string; kind: string; pdf: boolean; questions: Q[] };
type Strict = "lenient" | "standard" | "strict";
const STRICT_NAME: Record<Strict, string> = { lenient: "😊 متساهل (الأصل)", standard: "⚖️ عادي", strict: "📏 صارم" };
type Exam = { id: number; title: string; on: boolean; strict?: Strict; versions: Version[]; ready: boolean };
type Chapter = { slug: string; chapter: string; grader: number; exams: Exam[] };
type Sum = { sent: number; unsure: number; cost: number };
type Trial = { n: number; score: number; max: number; review: boolean; reason: string; lines: string[]; method?: number; steps: { status: string; awarded: number; possible: number; reason: string; expected: string; student: string }[];
  parts?: Record<string, { score: number; possible: number; steps: number[]; shape?: string; issues?: string[] }> };
type Log = { at: string; kind: "sent" | "unsure" | "rubric" | "try" | "failed"; note?: string; name?: string; exam?: string; total?: number; toName: string; cost: number };
type PriceRow = { model: string; in: number; out: number; missing: boolean };
type CmpRow = { id: number; name: string; exam: string; model: string; teacher: number | null; current: number | null; photo: number | null; currentIqd: number | null; photoIqd: number | null };
type Data = {
  compare: { rows: CmpRow[]; compared: number; currentGap: number | null; photoGap: number | null };
  aiStudents: { minAvg: number; minPapers: number; chosen: StuRow[]; candidates: StuRow[] };
  hold?: boolean;
  calib: { n: number; topics: { exam: number; title: string; done: number; of: number; versions: { model: string; done: number; of: number; papers: { name: string; teacher: number | null; ai: number | null }[] }[] }[] };
  on: boolean; linked: boolean; draftQueue: { left: number; failed: string[] }; pending: { id: number; name: string; exam: string; state: string; retry: boolean }[]; ready: number; total: number; graded: number; chapters: Chapter[]; graders: { id: number; name: string }[];
  fileToken: string; money: { today: Sum; month: Sum; all: Sum }; prices: PriceRow[]; log: Log[]; draft?: { id: number; steps: Step[]; alts?: Step[][] }; trial?: { id: number; result: Trial }; notice?: string;
};
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;
type StuRow = { id: number; name: string; papers: number; avg: number | null };
const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export default function AiGradeClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/aigrade", "🤖 نظام التصحيح AI");
  const [slug, setSlug] = useState("");
  const fileUrl = (ref: string) => `/api/exams/file?ref=${encodeURIComponent(ref)}&t=${encodeURIComponent(data?.fileToken ?? "")}`;
  const ch = data?.chapters.find((c) => c.slug === slug) ?? data?.chapters[0];
  return (
    <>
      <AdminHeader title="🤖 نظام التصحيح AI" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="exhint tmhint">نظام التصحيح AI مصحح مثل الباقين: يصحح الورقة ويدزها للطالب. يصحح بس المواضيع اللي تأشرها هنا، وبس إذا كل أسئلة الموضوع إلها خطوات محفوظة. الورقة اللي هو مو متأكد منها ما توصل للطالب، تروح للمصحح اللي تختاره لفصلها. والاعتراضات على أوراقه توصلك إنت.</div>
            <div className="card expad">
              <div className="exlabel">التشغيل</div>
              {!data.linked && <div className="exbad">⚠️ خدمة التصحيح بعدها مو مربوطة بالسيرفر، فما يگدر يشتغل.</div>}
              <div className="aig-stats">أسئلة إلها خطوات: <b>{data.ready}</b> من {data.total} · أوراق صححها: <b>{data.graded}</b></div>
              <button type="button" className={data.on ? "btn ghost" : "btn"} disabled={busy || (!data.linked && !data.on)} onClick={() => void call({ action: "on", on: !data.on })}>
                {data.on ? "⏸ طفي نظام التصحيح AI" : "▶️ شغل نظام التصحيح AI"}
              </button>
              {data.on && <div className="fdok">🤖 شغال: كل دقيقة ياخذ أوراق المواضيع المأشرة ويصححها.</div>}
            </div>
            <Money data={data} />
            <SpendCard />
            <div className="card expad">
              <div className="exlabel">الأوراق اللي مو متأكد منها</div>
              <select value={data.hold ? "1" : "0"} disabled={busy} onChange={(e) => void call({ action: "hold", hold: e.target.value === "1" })}>
                <option value="0">✅ يصححها ويبعثها للطالب، ويبلغك بالسؤال والسبب</option>
                <option value="1">↩️ ترجع للمصحح وما توصل للطالب لحد ما تنشاف</option>
              </select>
              <div className="exhint">أوراق التجربة اللي تختار إلها «🤖 نظام التصحيح AI» تنبعث دايماً.</div>
            </div>
            <Calib key={data.calib.n} calib={data.calib} busy={busy} call={call} />
            <Compare c={data.compare} />
            <AiStudents st={data.aiStudents} busy={busy} call={call} />
            <div className="card expad">
              <div className="exlabel">📋 أوراق مواضيعه اللي بعدها ما اتصححت</div>
              {!data.pending.length && <div className="exhint">ماكو ورقة تنتظر بالمواضيع المأشرة.</div>}
              {data.pending.map((p) => <div key={p.id} className="aig-logrow"><div><b>{p.name}</b> · {p.exam}<br /><small>{p.state}</small></div>{p.retry && <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "retry", id: p.id })}>🔁 خلي يعيد تصحيحها</button>}</div>)}
              <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "list" })}>🔄 حدّث</button>
            </div>
            <div className="card expad">
              <div className="exlabel">الفصل</div>
              <select value={ch?.slug ?? ""} onChange={(e) => setSlug(e.target.value)}>
                {data.chapters.map((c) => <option key={c.slug} value={c.slug}>{c.chapter}</option>)}
              </select>
            </div>
            {ch && <ChapterDraft key={"d" + ch.slug + JSON.stringify(ch.exams.map((e) => e.ready))} ch={ch} queue={data.draftQueue} linked={data.linked} busy={busy} call={call} />}
            {ch && <Scope key={ch.slug + JSON.stringify(ch.exams.map((e) => [e.on, e.strict])) + ch.grader} ch={ch} graders={data.graders} busy={busy} call={call} />}
            {ch?.exams.map((e) => (
              <details key={e.id} className="card cpch">
                <summary><b>{e.title}</b> {e.ready ? "· ✅ خطواته جاهزة" : "· ⏳ باقي خطوات"}</summary>
                {!e.ready && (
                  <div className="aig-ver">
                    <button type="button" className="btn" disabled={busy || !data.linked} onClick={() => void call({ action: "draftAll", id: e.id })}>{busy ? "🤖 يقرا الحلول... (لحد 3 دقايق)" : "🤖 طلّع واحفظ خطوات كل أسئلة هذا الموضوع"}</button>
                    <div className="exhint">يقرا الحل النموذجي لكل سؤال بكل النماذج، ويطلّع خطواته بالدرجات المكتوبة على الحل، ويحفظها مباشرة. بعدها تگدر تفتح أي سؤال وتصلّحه.</div>
                  </div>
                )}
                {e.versions.map((v) => (
                  <div key={v.id} className="aig-ver">
                    <div className="exlabel">النموذج {v.model}{v.kind === "optional" ? " (اختياري)" : ""}</div>
                    {!v.questions.length && <div className="exhint">ماكو أسئلة بهذا النموذج.</div>}
                    {v.questions.map((q) => <QCard key={q.id} q={q} pdf={v.pdf} busy={busy} call={call} fileUrl={fileUrl} draft={data.draft?.id === q.id ? data.draft : undefined} trial={data.trial?.id === q.id ? data.trial.result : undefined} linked={data.linked} />)}
                  </div>
                ))}
              </details>
            ))}
            <LogCard data={data} />
            <Prices rows={data.prices} busy={busy} call={call} />
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** شگد صرف: الفلوس اللي تنسحب من حساب OpenAI حسب أسعار الموديلات */
function Money({ data }: { data: Data }) {
  const row = (label: string, s: Sum) => <tr><td>{label}</td><td>{s.sent}</td><td>{s.unsure}</td><td dir="ltr"><b>{usd(s.cost)}</b></td></tr>;
  return (
    <div className="card expad">
      <div className="exlabel">💰 شگد صرف</div>
      <table className="aig-money">
        <thead><tr><th></th><th>انرسلت للطالب</th><th>حولها لمصحح</th><th>الكلفة</th></tr></thead>
        <tbody>{row("اليوم", data.money.today)}{row("هذا الشهر", data.money.month)}{row("من البداية", data.money.all)}</tbody>
      </table>
      <div className="exhint">الكلفة بالدولار، محسوبة من عدد التوكنات وأسعار الموديلات اللي جوه. الرقم الأدق تلگاه بحساب Anthropic نفسه (console.anthropic.com).</div>
    </div>
  );
}

/** خطوات الفصل كله: يأشر المواضيع (الجاهزة ما مأشرة)، وزر واحد يحطها بالدور، والمؤقت يكملها */
function ChapterDraft({ ch, queue, linked, busy, call }: { ch: Chapter; queue: Data["draftQueue"]; linked: boolean; busy: boolean; call: Call }) {
  const [on, setOn] = useState<number[]>(ch.exams.filter((e) => !e.ready).map((e) => e.id));
  const all = on.length === ch.exams.length;
  return (
    <div className="card expad">
      <div className="exlabel">🤖 خطوات الفصل كله</div>
      <div className="exhint">يقرا الحل النموذجي لكل سؤال بكل نماذج المواضيع المأشرة، ويطلّع الخطوات بالدرجات المكتوبة على الحل ويحفظها. شيل الصح من الموضوع اللي ما تريده. الأسئلة اللي إلها خطوات من قبل ما تنمس.</div>
      <button type="button" className="btn ghost" onClick={() => setOn(all ? [] : ch.exams.map((e) => e.id))}>{all ? "شيل الكل" : "أشّر الكل"}</button>
      <div className="aig-topics">
        {ch.exams.map((e) => (
          <label key={e.id} className="aig-topic">
            <input type="checkbox" checked={on.includes(e.id)} onChange={(x) => setOn(x.target.checked ? [...on, e.id] : on.filter((i) => i !== e.id))} />
            <span>{e.title}</span>
            {e.ready && <small className="fdok">✅ جاهز</small>}
          </label>
        ))}
      </div>
      <button type="button" className="btn" disabled={busy || !linked || !on.length} onClick={() => void call({ action: "draftChapter", exams: on })}>🤖 طلّع واحفظ خطوات المواضيع المأشرة</button>
      {queue.left > 0 && (
        <div className="exhint">⏳ باقي <b>{queue.left}</b> سؤال بالدور، كل دقيقة 8 أسئلة. <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "list" })}>🔄 حدّث</button></div>
      )}
      {!!queue.failed.length && <div className="exbad">⚠️ ما طلعت خطوات: {queue.failed.join("، ")}. افتحها واكتب خطواتها، أو دوس الزر مرة ثانية.</div>}
    </div>
  );
}

/** مواضيع الفصل: يأشر اللي يصححها نظام التصحيح، ويختار منو توصله الأوراق اللي مو متأكد منها */
function Scope({ ch, graders, busy, call }: { ch: Chapter; graders: Data["graders"]; busy: boolean; call: Call }) {
  const [on, setOn] = useState<number[]>(ch.exams.filter((e) => e.on).map((e) => e.id));
  const [grader, setGrader] = useState(ch.grader);
  const [strict, setStrict] = useState<Record<string, Strict>>(Object.fromEntries(ch.exams.map((e) => [String(e.id), e.strict ?? "lenient"])));
  const all = on.length === ch.exams.length;
  return (
    <div className="card expad">
      <div className="exlabel">المواضيع اللي يصححها نظام التصحيح AI</div>
      <div className="exhint">جنب كل موضوع مأشر تختار شدة التصحيح. الفرق بالخطوة الغلط اللي جاية من غلط قبلها (الخطأ المنقول): 😊 متساهل ياخذ 75% من درجتها، ⚖️ عادي 50%، 📏 صارم صفر.</div>
      <button type="button" className="btn ghost" onClick={() => setOn(all ? [] : ch.exams.map((e) => e.id))}>{all ? "شيل الكل" : "أشّر الكل"}</button>
      <div className="aig-topics">
        {ch.exams.map((e) => (
          <label key={e.id} className="aig-topic">
            <input type="checkbox" checked={on.includes(e.id)} onChange={(x) => setOn(x.target.checked ? [...on, e.id] : on.filter((i) => i !== e.id))} />
            <span>{e.title}</span>
            {on.includes(e.id) && !e.ready && <small className="exbad">باقي خطوات</small>}
            {on.includes(e.id) && (
              <select value={strict[String(e.id)] ?? "lenient"} onChange={(x) => setStrict({ ...strict, [String(e.id)]: x.target.value as Strict })} onClick={(x) => x.stopPropagation()}>
                {(Object.keys(STRICT_NAME) as Strict[]).map((k) => <option key={k} value={k}>{STRICT_NAME[k]}</option>)}
              </select>
            )}
          </label>
        ))}
      </div>
      <div className="exlabel">الأوراق اللي مو متأكد منها تروح لـ</div>
      <select value={grader} onChange={(e) => setGrader(Number(e.target.value))}>
        <option value={0}>كل المصححين (اللي ياخذها أول)</option>
        {graders.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
      <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "scope", slug: ch.slug, exams: on, grader, strict })}>💾 حفظ مواضيع الفصل</button>
    </div>
  );
}

function LogCard({ data }: { data: Data }) {
  return (
    <details className="card cpch">
      <summary><b>📜 سجل نظام التصحيح AI</b></summary>
      {!data.log.length && <div className="exhint">بعده ما صحح شي.</div>}
      <div className="aig-log">
        {data.log.map((r, i) => (
          <div key={i} className="aig-logrow">
            <small dir="ltr">{r.at}</small>
            <div>
              {r.kind === "sent" && <>✅ <b>{r.name}</b> · {r.exam} · <b>{r.total}</b> من 100</>}
              {r.kind === "unsure" && <>↪️ <b>{r.name}</b> · {r.exam} · ما متأكد، حولها لـ {r.toName || "كل المصححين"}</>}
              {r.kind === "rubric" && <>🧩 طلّع خطوات حل سؤال</>}
              {r.kind === "try" && <>🧪 تجربة على جواب حقيقي</>}
              {r.kind === "failed" && <>❌ <b>{r.name}</b> · {r.exam} · ما گدر يصححها{r.note ? `: ${r.note}` : ""}</>}
            </div>
            <small dir="ltr">{usd(r.cost)}</small>
          </div>
        ))}
      </div>
    </details>
  );
}

function Prices({ rows, busy, call }: { rows: PriceRow[]; busy: boolean; call: Call }) {
  const [edit, setEdit] = useState<Record<string, { in: number; out: number }>>({});
  return (
    <details className="card cpch">
      <summary><b>⚙️ أسعار الموديلات</b> {rows.some((r) => r.missing) ? "· ⚠️ موديل بدون سعر" : ""}</summary>
      <div className="exhint">بالدولار لكل مليون توكن، داخل وطالع. غيرها إذا تغيرت الأسعار. التصحيح يستعمل claude-haiku-5-5.</div>
      {rows.map((r) => {
        const v = edit[r.model] ?? { in: r.in, out: r.out };
        return (
          <div key={r.model} className="aig-price">
            <b dir="ltr">{r.model}</b>
            <input type="number" inputMode="decimal" min={0} step="0.01" value={v.in} onChange={(e) => setEdit({ ...edit, [r.model]: { ...v, in: Number(e.target.value) } })} />
            <input type="number" inputMode="decimal" min={0} step="0.01" value={v.out} onChange={(e) => setEdit({ ...edit, [r.model]: { ...v, out: Number(e.target.value) } })} />
            <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "price", model: r.model, ...v })}>💾</button>
          </div>
        );
      })}
    </details>
  );
}

function QCard({ q, pdf, busy, call, fileUrl, draft, trial, linked }: { q: Q; pdf: boolean; busy: boolean; call: Call; fileUrl: (r: string) => string; draft?: { steps: Step[]; alts?: Step[][] }; trial?: Trial; linked: boolean }) {
  const [steps, setSteps] = useState<Step[]>(q.steps ?? []);
  // طرق الحل الثانية (إذا الأستاذ حل السؤال بأكثر من طريقة): كل وحدة لحالها بدرجة السؤال كاملة
  const [alts, setAlts] = useState<Step[][]>(q.alts ?? []);
  // نوع السؤال والدالة أو المعادلة اللي ترسم (اختياري): ينحفظون ويا الخطوات
  const [figure, setFigure] = useState<Figure>(q.figure ?? "auto");
  const [fn, setFn] = useState(q.fn ?? "");
  const [unit, setUnit] = useState<Unit>(q.chapter ?? "auto");
  useEffect(() => { setFigure(q.figure ?? "auto"); setFn(q.fn ?? ""); setUnit(q.chapter ?? "auto"); }, [q.figure, q.fn, q.chapter]);
  const [open, setOpen] = useState(false);
  // الخطوات اللي طلعها الذكاء تنحط بالمربعات، وما تنحفظ لحد ما يدوس حفظ
  useEffect(() => { if (draft) { setSteps(draft.steps); setAlts(draft.alts ?? []); setOpen(true); } }, [draft]);
  useEffect(() => { if (!draft) { setSteps(q.steps ?? []); setAlts(q.alts ?? []); } }, [q.steps, q.alts]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = (list: Step[]) => list.reduce((t, s) => t + (Number(s.points) || 0), 0);
  const whole = (list: Step[]) => list.length > 0 && Math.abs(total(list) - q.max) < 0.01 && list.every((s) => s.text.trim());
  const sum = total(steps);
  const ok = whole(steps) && alts.every(whole);
  const set = (i: number, p: Partial<Step>) => setSteps(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const setAlt = (k: number, list: Step[]) => setAlts(alts.map((a, j) => (j === k ? list : a)));
  return (
    <div className="aig-q">
      <button type="button" className="aig-qhead" onClick={() => setOpen(!open)}>
        س{q.n} <small>من {q.max}</small> {q.steps ? `· ✅ ${q.steps.length} خطوات${q.alts?.length ? ` · 🔀 ${q.alts.length + 1} طرق حل` : ""}` : "· ⏳ بدون خطوات"} {open ? "▲" : "▼"}
      </button>
      {open && (
        <div className="aig-body">
          {q.q && <img className="eximg" src={fileUrl(q.q)} alt={`س ${q.n}`} loading="lazy" />}
          {q.a.length ? <div className="aig-sol">{q.a.map((r) => <img key={r} className="eximg" src={fileUrl(r)} alt="الحل" loading="lazy" />)}</div>
            : pdf ? <div className="exhint">📄 الحل النموذجي مرفوع PDF للنموذج كله، والذكاء يلگى هذا السؤال بداخله.</div>
            : <div className="exbad">ماكو حل نموذجي لهذا السؤال، فلازم تكتب الخطوات بإيدك.</div>}
          {(q.a.length > 0 || pdf) && <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "draft", id: q.id })}>🤖 طلّع الخطوات من صورة الحل</button>}
          <div className="exlabel">📚 فصل السؤال</div>
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {(Object.keys(UNIT_LABEL) as Unit[]).map((k) => <option key={k} value={k}>{UNIT_LABEL[k]}</option>)}
          </select>
          {UNIT_HINT[unit] && <div className="exhint">{UNIT_HINT[unit]}</div>}
          <div className="exlabel">🧭 نوع السؤال</div>
          <select value={figure} onChange={(e) => setFigure(e.target.value as Figure)}>
            {(Object.keys(FIGURE_LABEL) as Figure[]).map((k) => <option key={k} value={k}>{FIGURE_LABEL[k]}</option>)}
          </select>
          {(figure === "graph" || figure === "both" || figure === "auto") && (
            <input dir="ltr" value={fn} maxLength={300} placeholder="الدالة أو المعادلة اللي ترسم (اختياري): y = x^2 - 4 , x^2/25 + y^2/9 = 1"
              onChange={(e) => setFn(e.target.value)} />
          )}
          {figure !== "auto" && figure !== "none" && <div className="exhint">الرسم يتصحح لحاله: شكله، ونقاطه (التقاطع، البؤرة، الرؤوس...) تنقارن بالحساب. خطوات الحل المكتوبة تتصحح مثل أي سؤال. اكتب خطوة للرسم لحالها (مثل «الرسم») حتى تاخذ درجتها لحالها.</div>}
          {alts.length > 0 && <div className="exlabel">🔀 الطريقة الأولى</div>}
          {steps.map((s, i) => (
            <div key={i} className="aig-step">
              <span className="aig-n">{i + 1}</span>
              <textarea dir="ltr" rows={2} value={s.text} placeholder="x^2 - y^2 = 3" onChange={(e) => set(i, { text: e.target.value })} />
              <input type="number" inputMode="decimal" min={0} value={Number.isFinite(s.points) ? s.points : 0} onChange={(e) => set(i, { points: Number(e.target.value) })} />
              <button type="button" className="aig-x" aria-label="امسح الخطوة" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="btn ghost" onClick={() => setSteps([...steps, { text: "", points: 0 }])}>➕ خطوة</button>
          <div className={whole(steps) ? "fdok" : "exbad"}>المجموع {sum} من {q.max}{!whole(steps) && steps.length ? " · لازم يساوي درجة السؤال" : ""}</div>
          {alts.map((list, k) => (
            <div key={k} className="aig-alt">
              <div className="exlabel">🔀 الطريقة {WAY[k + 1] ?? k + 2}</div>
              <div className="exhint">طريقة حل ثانية من حلك النموذجي. الطالب اللي يحل بيها ياخذ درجته عليها كاملة، مثل الطريقة الأولى.</div>
              {list.map((s, i) => (
                <div key={i} className="aig-step">
                  <span className="aig-n">{i + 1}</span>
                  <textarea dir="ltr" rows={2} value={s.text} onChange={(e) => setAlt(k, list.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                  <input type="number" inputMode="decimal" min={0} value={Number.isFinite(s.points) ? s.points : 0} onChange={(e) => setAlt(k, list.map((x, j) => (j === i ? { ...x, points: Number(e.target.value) } : x)))} />
                  <button type="button" className="aig-x" aria-label="امسح الخطوة" onClick={() => setAlt(k, list.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <div className="aig-btns">
                <button type="button" className="btn ghost" onClick={() => setAlt(k, [...list, { text: "", points: 0 }])}>➕ خطوة</button>
                <button type="button" className="btn ghost" onClick={() => setAlts(alts.filter((_, j) => j !== k))}>🗑 احذف هاي الطريقة</button>
              </div>
              <div className={whole(list) ? "fdok" : "exbad"}>المجموع {total(list)} من {q.max}{!whole(list) ? " · لازم يساوي درجة السؤال" : ""}</div>
            </div>
          ))}
          <div className="aig-btns">
            <button type="button" className="btn" disabled={busy || !ok} onClick={() => void call({ action: "save", id: q.id, steps, alts, figure, fn, chapter: unit })}>💾 حفظ الخطوات</button>
            {q.steps && <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "clear", id: q.id })}>🗑 امسح الخطوات</button>}
          </div>
          {q.steps && <TryBox q={q} busy={busy} call={call} trial={trial} linked={linked} />}
        </div>
      )}
    </div>
  );
}

/** الصورة الكبيرة من الكاميرا تصغر قبل الرفع (أطول ضلع 2000) حتى توصل بسرعة */
async function shrink(f: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(f);
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise<Blob>((ok) => c.toBlob((b) => ok(b ?? f), "image/jpeg", 0.88));
  } catch { return f; }
}
const STEP_ICON: Record<string, string> = { correct: "✅", incorrect: "❌", not_attempted: "⬜", uncertain: "❓" };

/** «🧪 جرّب على جواب حقيقي»: صور جواب طالب لهذا السؤال، ونظام التصحيح يصححها قدامك بدون ما يوصل شي لأحد */
function TryBox({ q, busy, call, trial, linked }: { q: Q; busy: boolean; call: Call; trial?: Trial; linked: boolean }) {
  const [pics, setPics] = useState<File[]>([]);
  async function go() {
    const f = new FormData();
    f.set("action", "try"); f.set("id", String(q.id));
    for (const p of pics) f.append("photo", await shrink(p), "answer.jpg");
    if (await call(f)) setPics([]);
  }
  return (
    <div className="aig-try">
      <div className="exlabel">🧪 جرّب على جواب حقيقي</div>
      <div className="exhint">صوّر جواب طالب لهذا السؤال (صورة أو أكثر) وشوف شگد ينطيه وليش. ما تنحفظ درجة لأحد وما توصل رسالة لأحد، بس كلفتها تنحسب.</div>
      <PhotoPick multiple onFiles={(fs) => setPics([...pics, ...fs].slice(0, 6))} />
      <Thumbs files={pics} onRemove={(i) => setPics(pics.filter((_, j) => j !== i))} />
      {!!pics.length && <div className="exhint">{pics.length} صورة جاهزة</div>}
      <button type="button" className="btn" disabled={busy || !pics.length || !linked} onClick={() => void go()}>{busy ? "🤖 يصحح... (لحد دقيقة)" : "🤖 صحّح هذا الجواب"}</button>
      {trial && (
        <div className="aig-result">
          <div className="aig-score">انطى <b>{trial.score}</b> من {trial.max}</div>
          {!!trial.method && trial.method > 1 && <div className="exhint">🔀 انحسبت على الطريقة {WAY[trial.method - 1] ?? trial.method} من حلك النموذجي (الطالب حل بيها).</div>}
          {trial.parts?.drawing && (
            <div className="exhint">
              📈 الرسم: <b>{trial.parts.drawing.score}</b> من {trial.parts.drawing.possible}
              {trial.parts.working && <> · ✍️ الحل المكتوب: <b>{trial.parts.working.score}</b> من {trial.parts.working.possible}</>}
            </div>
          )}
          <div className={trial.review ? "exbad" : "fdok"}>{trial.review ? `⚠️ مو متأكد، فچان يحولها للمصحح${trial.reason ? `: ${trial.reason}` : ""}` : "✅ متأكد، فچان يدزها للطالب مباشرة"}</div>
          {trial.steps.map((s, i) => (
            <div key={i} className="aig-tstep">
              <div><b>{STEP_ICON[s.status] ?? "•"} الخطوة {i + 1}</b> · <b>{s.awarded}</b> من {s.possible}</div>
              {s.expected && <div dir="ltr" className="aig-math">المطلوب: {s.expected}</div>}
              {s.student && <div dir="ltr" className="aig-math">كتب الطالب: {s.student}</div>}
              {s.reason && <small>{s.reason}</small>}
            </div>
          ))}
          {!!trial.lines.length && (
            <details><summary>👁 شنو قرا من ورقة الطالب</summary><div dir="ltr" className="aig-math">{trial.lines.map((l, i) => <div key={i}>{l}</div>)}</div></details>
          )}
        </div>
      )}
    </div>
  );
}

/** 🔬 المصحح الثاني (مصحح Math-Grading وهو يشوف الصور) يصحح بالسر، حتى نقارنه بالأستاذ وبالمصحح الحالي */
function Compare({ c }: { c: Data["compare"] }) {
  const n = (v: number | null) => (v === null ? "—" : v);
  return (
    <details className="card cpch">
      <summary><b>🔬 مقارنة المصححين</b> <small className="pdmode">{c.compared} ورقة جاهزة للمقارنة</small></summary>
      <div className="expad">
        <div className="exhint">المصحح الثاني يصحح أول أوراق كل نموذج وأوراق طلاب التجربة بالسر: ما تنحفظ درجته وما يوصل شي للطالب، بس كلفته تنحسب. يشتغل لمن ماكو أوراق حقيقية تنتظر. الرقم الأقل هو الأقرب لدرجات الأستاذ.</div>
        <div className="adstats adstats2 adtop">
          <div><b>{n(c.currentGap)}</b>بُعد الحالي عن الأستاذ</div>
          <div><b>{n(c.photoGap)}</b>بُعد الثاني عن الأستاذ</div>
        </div>
        {!c.rows.length && <div className="exhint">بعد ماكو أوراق.</div>}
        {c.rows.map((r) => (
          <div key={r.id} className="aig-logrow">
            <div><b>{r.name}</b> · {r.exam} ({r.model})<br /><small>الأستاذ: {n(r.teacher)} · الحالي: {n(r.current)}{r.currentIqd !== null ? ` (${r.currentIqd} د)` : ""} · الثاني: {n(r.photo)}{r.photoIqd !== null ? ` (${r.photoIqd} د)` : ""}</small></div>
          </div>
        ))}
      </div>
    </details>
  );
}

/** أول أوراق كل موضوع: الأستاذ يصححها بإيده، ونظام التصحيح يصححها بالسر ويتعلم من الفرق */
function Calib({ calib, busy, call }: { calib: Data["calib"]; busy: boolean; call: Call }) {
  const [n, setN] = useState(String(calib.n));
  return (
    <div className="card expad">
      <div className="exlabel">🎓 أول أوراق كل نموذج تصححها إنت</div>
      <div className="exhint">العدد لكل نموذج (A، B، C...) لحاله، لأن أسئلة كل نموذج غير: إذا تكتب 5 والموضوع بيه 4 نماذج، تصحح 20 ورقة. أول الأوراق ما ياخذها نظام التصحيح: تصححها إنت، أو مساعد تنطيه صلاحية «🎓 يصحح أول أوراق المواضيع» من صفحة الموظفين. وبنفس الوقت هو يصححها بالسر (ما توصل للطالب)، فتشوف هنا درجتك جنب درجته. بعدها يصحح الباقي وحده، ويتعلم من درجاتك. أوراق التجربة ما تنحسب.</div>
      <div className="exline">
        <input type="number" min={0} max={50} value={n} onChange={(e) => setN(e.target.value)} style={{ maxWidth: 90 }} />
        <button type="button" className="exbtn" disabled={busy || n === String(calib.n)} onClick={() => void call({ action: "calib", n: Number(n) })}>💾 احفظ العدد</button>
      </div>
      <div className="exhint">0 يعني يبدي يصحح من أول ورقة.</div>
      {calib.n > 0 && !calib.topics.length && <div className="exhint">ماكو موضوع مأشر بعد.</div>}
      {calib.n > 0 && calib.topics.map((t) => (
        <details key={t.exam} className="cpch">
          <summary><b>{t.title}</b> <small className="pdmode">{t.done >= t.of ? "✅ خلصت، هسه يصحح وحده" : `صححت ${t.done} من ${t.of}`}</small></summary>
          <div className="expad">
            {t.versions.map((v) => (
              <div key={v.model}>
                <div className="exlabel">النموذج {v.model} · {v.done >= v.of ? "✅ خلص" : `صححت ${v.done} من ${v.of}`}</div>
                {!v.papers.length && <div className="exhint">بعد ما وصلت ورقة.</div>}
                {v.papers.map((p, i) => (
                  <div key={i} className="aig-logrow">
                    <div><b>{p.name}</b><br /><small>درجتك: {p.teacher ?? "بعدك ما صححتها"} · درجته: {p.ai ?? "بعده"}{p.teacher !== null && p.ai !== null ? (p.teacher === p.ai ? " ✅ نفس الشي" : ` · الفرق ${Math.abs(p.teacher - p.ai)}`) : ""}</small></div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

/** طلاب يصححهم نظام التصحيح: صاحب البوت يختارهم بإيده، والبوت يرشحله اللي درجاتهم زينة */
function AiStudents({ st, busy, call }: { st: Data["aiStudents"]; busy: boolean; call: Call }) {
  const line = (r: StuRow) => `${r.papers} ورقة${r.avg !== null ? ` · المعدل ${r.avg}` : ""}`;
  return (
    <div className="card expad">
      <div className="exlabel">👤 طلاب يصححهم نظام التصحيح AI</div>
      <div className="exhint">غير المواضيع، تگدر تختار طلاب بعينهم: كل أوراقهم الجاية يصححها نظام التصحيح، بأي موضوع خطواته محفوظة، حتى لو الموضوع مو مأشر. ما ينحول أي طالب إلا لمن إنت تدوس الزر.</div>
      {st.chosen.length > 0 && <div className="exlabel">المختارين ({st.chosen.length})</div>}
      {st.chosen.map((r) => (
        <div key={r.id} className="aig-logrow"><div><b>{r.name}</b><br /><small>{line(r)}</small></div>
          <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "aiStudent", sid: r.id, on: false })}>↩️ شيله</button></div>
      ))}
      <div className="exlabel">⭐ مرشحين: معدلهم {st.minAvg} أو أكثر بـ {st.minPapers} أوراق أو أكثر</div>
      {!st.candidates.length && <div className="exhint">بعد ماكو طالب يطابق.</div>}
      {st.candidates.map((r) => (
        <div key={r.id} className="aig-logrow"><div><b>{r.name}</b><br /><small>{line(r)}</small></div>
          <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "aiStudent", sid: r.id, on: true })}>🤖 حوّله للذكاء</button></div>
      ))}
    </div>
  );
}
