"use client";
// 📝 ملاحظات التصحيح لكل امتحان (طلبه 2026-12-01): بعد كل امتحان يكتب، لو يسجل فويس، لو يصور ورقة بخطه، ويختار منو توصله:
// ✍️ المصححين (يشوفونها فوگ ورقة كل طالب من هذا الامتحان)، 🧠 تصحيح قصي، 🤖 مؤمل
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";
import VoiceRec from "../VoiceRec";
import VoiceText from "../qusay/VoiceText";

type To = { graders: boolean; qusay: boolean; muammal: boolean };
type Note = { id: string; at: string; text: string; audio?: string; secs?: number; images?: string[]; to: To };
type Exam = { id: number; slug: string; chapter: string; title: string; n: number };
type Data = { exams: Exam[]; exam: number; notes: Note[]; fileToken: string; notice?: string };
type Call = (b: Record<string, unknown> | FormData, merge?: boolean) => Promise<Data | null>;

const ALL: To = { graders: true, qusay: true, muammal: true };
const WHO: [keyof To, string][] = [["graders", "✍️ المصححين"], ["qusay", "🧠 تصحيح قصي"], ["muammal", "🤖 مؤمل"]];
const chOf = (slug: string, chapter: string) => chapter || slug;

export default function GNotesClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/gnotes", "📝 ملاحظات التصحيح");
  const [ch, setCh] = useState("");
  return (
    <>
      <AdminHeader title="📝 ملاحظات التصحيح" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && <Body data={data} busy={busy} call={call} ch={ch} setCh={setCh} />}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Body({ data, busy, call, ch, setCh }: { data: Data; busy: boolean; call: Call; ch: string; setCh: (c: string) => void }) {
  const chapters = [...new Set(data.exams.map((e) => chOf(e.slug, e.chapter)))];
  const exam = data.exams.find((e) => e.id === data.exam);
  const file = (ref: string) => `/api/grade/file?t=${encodeURIComponent(data.fileToken)}&ref=${encodeURIComponent(ref)}`;
  return (
    <>
      <div className="card expad">
        <div className="exhint">بعد كل امتحان: اختار الامتحان، واكتب لو سجل فويس لو صور ورقة بخطك: «دير بالكم الطالب راح يغلط بفلان شي». واختار منو توصله:</div>
        <ul className="exhint" style={{ margin: "6px 0 0", paddingInlineStart: 18, lineHeight: 1.9 }}>
          <li><b>✍️ المصححين:</b> تطلعلهم فوگ ورقة كل طالب من هذا الامتحان: الكلام، والفويس يسمعوه، والصورة يشوفوها.</li>
          <li><b>🧠 تصحيح قصي</b> و<b>🤖 مؤمل:</b> الذكاء <b>ما يسمع الصوت</b>، يقرا الكلام المكتوب بس. فالفويس اكتب خلاصته، لو دوس «🎤 فويس» بمربع الكتابة واحچي وينكتب وحده (ببلاش). والصورة الذكاء يقرا كتابتها وحده (كم فلس).</li>
        </ul>
      </div>
      <div className="card expad adtop">
        <div className="exlabel">١) اختار الفصل والامتحان</div>
        <div className="exline adtop">{chapters.map((c) => <button key={c} type="button" className={ch === c ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setCh(c)}>{c}</button>)}</div>
        {ch && <div className="exline adtop" style={{ flexWrap: "wrap" }}>
          {data.exams.filter((e) => chOf(e.slug, e.chapter) === ch).map((e) => (
            <button key={e.id} type="button" className={data.exam === e.id ? "btn" : "exbtn"} style={{ width: "auto" }} disabled={busy} onClick={() => void call({ action: "list", exam: e.id })}>{e.title}{e.n ? ` (${e.n} 📝)` : ""}</button>
          ))}
        </div>}
      </div>
      {exam && <>
        <AddNote key={exam.id} exam={exam} busy={busy} call={call} />
        <div className="card expad adtop">
          <div className="exlabel">📋 ملاحظات «{exam.title}» ({data.notes.length})</div>
          {!data.notes.length && <div className="empty">ماكو ملاحظات بعد.</div>}
          {data.notes.map((n) => <NoteRow key={n.id} n={n} exam={exam.id} busy={busy} call={call} file={file} />)}
        </div>
      </>}
    </>
  );
}

function WhoPick({ to, set }: { to: To; set: (t: To) => void }) {
  return (
    <div className="exline adtop" style={{ flexWrap: "wrap" }}>
      {WHO.map(([k, t]) => <label key={k} className="exbtn" style={{ width: "auto", display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={to[k]} onChange={(e) => set({ ...to, [k]: e.target.checked })} /> {t}</label>)}
    </div>
  );
}

function AddNote({ exam, busy, call }: { exam: Exam; busy: boolean; call: Call }) {
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<Blob | null>(null);
  const [secs, setSecs] = useState(0);
  const [rec, setRec] = useState(false);
  const [imgs, setImgs] = useState<File[]>([]);
  const [to, setTo] = useState<To>(ALL);
  const [sending, setSending] = useState(false);
  async function send() {
    const fd = new FormData();
    fd.set("action", "add"); fd.set("exam", String(exam.id)); fd.set("text", text); fd.set("to", JSON.stringify(to));
    if (voice) { fd.set("voice", voice, "voice"); fd.set("secs", String(secs)); }
    for (const f of imgs) fd.append("image", f, f.name);
    setSending(true);
    const r = await call(fd, true);
    setSending(false);
    if (r) { setText(""); setVoice(null); setImgs([]); setSecs(0); }
  }
  return (
    <div className="card expad adtop">
      <div className="exlabel">٢) ملاحظة جديدة لـ «{exam.title}»</div>
      <div className="exhint adtop">✍️ <b>اكتب</b>، لو دوس «🎤 فويس» واحچي وينكتب وحده:</div>
      <VoiceText value={text} onChange={setText} rows={5} maxLength={6000} />
      <div className="exhint adtop">🎙 <b>فويس طويل</b> (لحد 15 دقيقة): المصححين يسمعوه بصوتك. ولا تنسى تكتب خلاصته فوگ حتى الذكاء يعرفها:</div>
      <VoiceRec value={voice} onChange={setVoice} onRecording={setRec} onSecs={setSecs} maxSec={900} btn="exbtn" label="🎙 سجّل فويس" />
      <div className="exhint adtop">📷 <b>صورة</b> لورقة كاتب بيها بخطك (لحد 6 صور): المصححين يشوفوها، والذكاء يقرا كتابتها:</div>
      <label className="exbtn" style={{ display: "block", textAlign: "center" }}>📷 صوّر لو اختار صورة
        <input type="file" accept="image/*" multiple hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; setImgs((x) => [...x, ...l].slice(0, 6)); }} />
      </label>
      {!!imgs.length && <div className="exline adtop" style={{ flexWrap: "wrap" }}>{imgs.map((f, i) => <button key={i} type="button" className="exbtn" style={{ width: "auto" }} onClick={() => setImgs(imgs.filter((_, j) => j !== i))}>🖼 {f.name.slice(0, 18)} ✕</button>)}</div>}
      <div className="exlabel adtop">٣) منو توصله؟</div>
      <WhoPick to={to} set={setTo} />
      <button type="button" className="btn adtop" disabled={busy || sending || rec || (!text.trim() && !voice && !imgs.length) || (!to.graders && !to.qusay && !to.muammal)} onClick={() => void send()}>{sending ? "جاري الحفظ..." : "💾 احفظ الملاحظة"}</button>
    </div>
  );
}

function NoteRow({ n, exam, busy, call, file }: { n: Note; exam: number; busy: boolean; call: Call; file: (r: string) => string }) {
  const [edit, setEdit] = useState(false);
  const [text, setText] = useState(n.text);
  const [to, setTo] = useState<To>(n.to);
  return (
    <div className="card expad adtop" style={{ background: "var(--ink3, transparent)" }}>
      <div className="exhint">{n.at.slice(0, 16)} · توصل: {WHO.filter(([k]) => n.to[k]).map(([, t]) => t).join("، ") || "ولا أحد"}</div>
      {edit ? <>
        <VoiceText value={text} onChange={setText} rows={5} maxLength={6000} />
        <WhoPick to={to} set={setTo} />
        <div className="exline adtop">
          <button type="button" className="btn" style={{ width: "auto" }} disabled={busy} onClick={() => void call({ action: "edit", exam, id: n.id, text, to }).then(() => setEdit(false))}>💾 حفظ</button>
          <button type="button" className="exbtn" style={{ width: "auto" }} onClick={() => { setEdit(false); setText(n.text); setTo(n.to); }}>إلغاء</button>
        </div>
      </> : <>
        {n.text ? <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.9, margin: "6px 0" }}>{n.text}</div> : <div className="exhint exbad">⚠️ بلا كلام مكتوب: الذكاء ما يعرف شنو بيها. دوس «✏️ عدّل» واكتب خلاصتها.</div>}
        {n.audio && <audio controls preload="none" src={file(n.audio)} style={{ width: "100%" }} />}
        {!!n.images?.length && <div className="exline adtop" style={{ flexWrap: "wrap" }}>{n.images.map((r) => <a key={r} href={file(r)} target="_blank" rel="noreferrer"><img src={file(r)} alt="" style={{ height: 110, borderRadius: 10 }} /></a>)}</div>}
        <div className="exline adtop">
          <button type="button" className="exbtn" style={{ width: "auto" }} onClick={() => setEdit(true)}>✏️ عدّل</button>
          <button type="button" className="exbtn" style={{ width: "auto" }} disabled={busy} onClick={() => { if (confirm("تحذف هاي الملاحظة؟")) void call({ action: "del", exam, id: n.id }); }}>🗑 احذف</button>
        </div>
      </>}
    </div>
  );
}
