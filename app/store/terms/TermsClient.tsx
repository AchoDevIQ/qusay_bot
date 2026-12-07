"use client";
// صفحة شروط التسجيل: إضافة وتعديل وحذف، ولكل شرط سؤال «إي لو لا» يجاوبه الطالب حتى يعبر
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Term = { id: number; text: string; kind?: "cond" | "info"; q?: string; a?: "yes" | "no" };
type Data = { terms: Term[]; notice: string; tgForce?: boolean; selfFields?: { k: string; t: string; note?: string }[]; selfOpen?: string[] };
type Call = (b: Record<string, unknown>) => Promise<Data | null>;

export default function TermsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/terms", "📜 شروط التسجيل");
  return (
    <>
      <AdminHeader title="📜 شروط التسجيل" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="card">
              <h2>✈️ ربط التليگرام الإجباري</h2>
              <div className="expad exhint">
                لما يشتغل: الطالب الجديد اللي يسجل بالتطبيق، من يشتري أول فصل (محاضرات، امتحانات، لو الثنين)، والطالب المنقول من لوحة 1، يطلعله «آخر خطوة: اربط التليگرام» وما يكمل بالتطبيق إلا يربط.
                يدوس «✈️ افتح التليگرام»، بالبوت يدوس «ابدأ»، ويرجع ينفتح التطبيق وحده. بعدها رسائله توصله بالتليگرام وبـ«📬 رسائلي» سوه.
                <b> التليگرام محجوب بالعراق، فاللي ما يشتغل عنده يبقى واقف لحد ما يشغله.</b>
              </div>
              <div className="exadd">
                <b>{data.tgForce ? "✅ شغّال" : "⏸ مطفي"}</b>
                {data.tgForce
                  ? <Confirm label="⏸ طفّيه" disabled={busy} onYes={() => void call({ action: "tgforce", on: false })} />
                  : <Confirm label="✈️ شغّله" disabled={busy} onYes={() => void call({ action: "tgforce", on: true })} />}
              </div>
            </div>
            {data.selfFields && <SelfEdit fields={data.selfFields} open={data.selfOpen ?? []} busy={busy} call={call} />}
            <div className="exhint tmhint">الطالب الجديد يقرأ هاي بالترتيب. كل وحدة تختار نوعها: «✍️ شرط» يعيد كتابته كله كلمة كلمة (ما يگدر يلصق، والهمزات والفواصل ما تفرق)، لو «📖 تعليمة» يقراها ويدوس «فهمت». التعديل يطبق على اللي يسجلون بعده.</div>
            {data.terms.map((t, i) => <TermCard key={t.id + t.text} term={t} n={i + 1} busy={busy} call={call} />)}
            {!data.terms.length && <div className="empty">ماكو شروط، والطالب يبدي من معلوماته مباشرة.</div>}
            <AddTerm busy={busy} call={call} />
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** النوع: شرط ينكتب، لو تعليمة تنقرا */
function Kind({ kind, set }: { kind: string; set: (k: "cond" | "info") => void }) {
  return (
    <div className="exline adtop">
      {([["cond", "✍️ شرط: يعيد كتابته"], ["info", "📖 تعليمة: يقراها بس"]] as const).map(([k, t]) => (
        <button type="button" key={k} className={kind === k ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => set(k)}>{t}</button>
      ))}
    </div>
  );
}

/** السؤال وجوابه الصح (القديم، ما يطلع بالصفحة) */
export function QA({ q, a, setQ, setA }: { q: string; a: string; setQ: (v: string) => void; setA: (v: "yes" | "no") => void }) {
  return (
    <>
      <div className="exlabel adtop">❓ السؤال اللي يجاوبه الطالب (إي لو لا)</div>
      <input className="tmtext" style={{ minHeight: 44 }} placeholder="مثلاً: بعد ما يخلص الدور الأول، يبقى الكود مفتوح؟" value={q} onChange={(e) => setQ(e.target.value)} />
      {q.trim() && <div className="exline adtop"><span>الجواب الصح:</span>
        {(["yes", "no"] as const).map((v) => <button type="button" key={v} className={a === v ? "btn" : "exbtn"} style={{ width: "auto", minWidth: 70 }} onClick={() => setA(v)}>{v === "yes" ? "إي" : "لا"}</button>)}
      </div>}
    </>
  );
}

function TermCard({ term, n, busy, call }: { term: Term; n: number; busy: boolean; call: Call }) {
  const [text, setText] = useState(term.text);
  const [kind, setKind] = useState<"cond" | "info">(term.kind ?? "info");
  const same = text.trim() === term.text && kind === (term.kind ?? "info");
  return (
    <div className="card">
      <h2>{kind === "cond" ? "✍️ الشرط" : "📖 التعليمة"} {n}</h2>
      <div className="expad">
        <textarea className="tmtext" aria-label={`نص الشرط ${n}`} rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        <Kind kind={kind} set={setKind} />
        <div className="exline pdactions">
          <button type="button" className="btn" disabled={busy || !text.trim() || same} onClick={() => void call({ action: "save", id: term.id, text, kind, q: term.q ?? "", a: term.a ?? "" })}>حفظ</button>
          <Confirm label="🗑 حذف الشرط" disabled={busy} onYes={() => void call({ action: "del", id: term.id })} />
        </div>
      </div>
    </div>
  );
}

function AddTerm({ busy, call }: { busy: boolean; call: Call }) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"cond" | "info">("cond");
  return (
    <div className="card expad adform">
      <div className="exlabel">➕ شرط أو تعليمة جديدة</div>
      <textarea className="tmtext" placeholder="اكتب نص الشرط، وينضاف آخر الشروط" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <Kind kind={kind} set={setKind} />
      <button type="button" className="btn adtop" disabled={busy || !text.trim()} onClick={async () => { if (await call({ action: "add", text, kind })) { setText(""); setKind("cond"); } }}>إضافة</button>
    </div>
  );
}

/** ✏️ معلومات الطالب: كل وحدة مقفولة لو مفتوحة لكل الطلاب (طلبه 2026-12-07: «بيدي أقفل وبيدي أفتح») */
function SelfEdit({ fields, open, busy, call }: { fields: { k: string; t: string; note?: string }[]; open: string[]; busy: boolean; call: Call }) {
  const toggle = (k: string) => void call({ action: "selfedit", fields: open.includes(k) ? open.filter((x) => x !== k) : [...open, k] });
  return (
    <div className="card">
      <h2>✏️ معلومات الطالب: مقفولة لو مفتوحة</h2>
      <div className="expad exhint">المفتوحة كل طالب يگدر يعدلها بنفسه من «👤 معلوماتي». المقفولة تبقى منك بس (من ملف الطالب). المنهج ونوع الامتحان والمركز يبقن منك دائماً، لأن يغيرن امتحاناته وجدوله.</div>
      {fields.map((f) => {
        const on = open.includes(f.k);
        return (
          <div key={f.k} className="exadd" style={{ justifyContent: "space-between" }}>
            <span><b>{f.t}</b>{f.note && <small style={{ display: "block", opacity: 0.75 }}>{f.note}</small>}</span>
            <button type="button" className="exbtn" disabled={busy} onClick={() => toggle(f.k)}>{on ? "🔓 مفتوحة" : "🔒 مقفولة"}</button>
          </div>
        );
      })}
    </div>
  );
}
