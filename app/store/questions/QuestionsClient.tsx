"use client";
// ❓ الأسئلة العلمية: المدرس يجاوب من التطبيق (طلبه 2026-12-01). القائمة ← يفتح السؤال ← يشوف كتابة الطالب وصورته
// وكل المحادثة ← يجاوب كتابة و/أو صورة و/أو فويس. الجواب يوصل للطالب بالتطبيق، وينكتب هم بمجموعة التليگرام
import { useEffect, useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";
import PhotoPick from "../PhotoPick";
import VoiceRec from "../VoiceRec";
import { Inline } from "../myexams/AiCompare";

type Entry = { who: "s" | "t"; text?: string; photo?: string; voice?: boolean; follow?: boolean; by?: string; app?: boolean; at: string };
type Item = { id: number; name: string; where: string; created: string; follow: boolean; photo: boolean; preview: string; lastBy: string };
type Open = { id: number; status: string; name: string; phone: string; curr: string; grade: string; where: string; created: string; link: string | null; thread: Entry[] };
type Data = { group: boolean; show: "open" | "answered"; counts: { open: number; answered: number }; questions: Item[]; open: Open | null; fileToken: string; notice?: string };

export default function QuestionsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/questions", "❓ الأسئلة");
  const o = data?.open;
  const show = data?.show ?? "open";
  return (
    <>
      <AdminHeader title={o ? `❓ السؤال #${o.id}` : "❓ الأسئلة العلمية"} />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && !o && (
          <>
            <div className="exhint tmhint">
              هنا الأسئلة اللي ما جاوبها الذكاء ولا لگاها بملازمك. دوس على السؤال تشوف كتابة الطالب وصورته، وجاوبه كتابة لو صورة لو فويس.
              الجواب يوصل للطالب بالتطبيق ويا «✅ فهمت» و«🔁 عندي استفسار».
            </div>
            <div className="seg wrap2">
              <button type="button" className={show === "open" ? "on" : ""} disabled={busy} onClick={() => void call({ action: "list", show: "open" })}>🔴 تنتظر جواب ({data.counts.open})</button>
              <button type="button" className={show === "answered" ? "on" : ""} disabled={busy} onClick={() => void call({ action: "list", show: "answered" })}>🟢 جاوبتها ({data.counts.answered})</button>
            </div>
            <div className="card">
              {data.questions.length ? (
                <table className="extable"><tbody>
                  {data.questions.map((q) => (
                    <tr key={q.id} className="exrow" onClick={() => void call({ action: "open", id: q.id, show })}>
                      <td>
                        <b>{q.follow ? "🔁 " : ""}#{q.id} {q.name}</b>
                        <small className="pdmode">{q.where}{q.created ? ` · ${q.created.slice(5, 16)}` : ""}</small>
                        {(q.preview || q.photo) && <small className="pdmode">{q.photo ? "📷 " : ""}{q.preview}</small>}
                      </td>
                      <td className="p">افتح</td>
                    </tr>
                  ))}
                </tbody></table>
              ) : <div className="empty">{show === "open" ? "✅ ماكو أسئلة تنتظر جواب." : "ماكو أسئلة جاوبتها وبعدها مفتوحة."}</div>}
              {!data.group && <div className="expad exbad adtop">⚠️ مجموعة الأسئلة مو مربوطة بعد، فالطلاب ما يگدرون يسألون.</div>}
            </div>
          </>
        )}
        {data && o && <QView o={o} show={show} busy={busy} call={call} fileToken={data.fileToken} />}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function QView({ o, show, busy, call, fileToken }: { o: Open; show: string; busy: boolean; call: (b: Record<string, unknown> | FormData) => Promise<Data | null>; fileToken: string }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [voice, setVoice] = useState<Blob | null>(null);
  const [rec, setRec] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => { if (!photo) { setUrl(""); return; } const u = URL.createObjectURL(photo); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  const img = (ref: string) => `/api/questions/file?ref=${encodeURIComponent(`tg:${ref}`)}&t=${encodeURIComponent(fileToken)}`;
  const sendIt = async () => {
    const f = new FormData();
    f.set("id", String(o.id)); f.set("show", show); f.set("text", text);
    if (photo) f.set("photo", photo, photo.name || "answer.jpg");
    if (voice) f.set("voice", voice, "voice");
    if (await call(f)) { setText(""); setPhoto(null); setVoice(null); }
  };
  return (
    <>
      <button type="button" className="exbtn" style={{ marginBottom: 10 }} disabled={busy} onClick={() => void call({ action: "list", show })}>⬅️ رجوع للأسئلة</button>
      <div className="card expad">
        <b>{o.name}</b>
        <div className="exhint">{[o.curr, o.grade].filter(Boolean).join(" — ")}{o.phone && <> · 📞 <a className="ltr" href={`tel:${o.phone}`}>{o.phone}</a></>}</div>
        <div className="exhint">📍 {o.where} · {o.created.slice(0, 16)}</div>
        {o.status !== "open" && <div className="exhint">🟢 جاوبته. إذا الطالب استفسر يرجع هنا بـ«🔴 تنتظر جواب».</div>}
      </div>
      <div className="card expad">
        {!o.thread.length && <div className="exhint">هذا السؤال انسأل قبل التحديث، فكتابته وصورته بس بمجموعة التليگرام{o.link ? <> (<a href={o.link} target="_blank" rel="noreferrer">افتحه هناك</a>)</> : ""}.</div>}
        {o.thread.map((e, i) => (
          <div key={i} style={{ margin: "8px 0", padding: 10, borderRadius: 12, background: e.who === "s" ? "rgba(255,255,255,.06)" : "rgba(212,175,55,.12)", marginInlineStart: e.who === "t" ? 28 : 0, marginInlineEnd: e.who === "s" ? 28 : 0 }}>
            <div className="exhint" style={{ marginBottom: 4 }}>{e.who === "s" ? (e.follow ? "🔁 استفسار الطالب" : "🎓 الطالب") : `💬 جوابك${e.by ? ` (${e.by})` : ""}${e.app ? " · 📱" : ""}`} · {e.at.slice(5, 16)}</div>
            {e.photo && <a href={img(e.photo)} target="_blank" rel="noreferrer"><img src={img(e.photo)} alt="📷 الصورة" style={{ maxWidth: "100%", borderRadius: 8, display: "block" }} /></a>}
            {e.text && <div style={{ marginTop: e.photo ? 6 : 0 }}>{e.text.split("\n").map((l, j) => <div key={j}>{l.trim() ? <Inline text={l} /> : "\u00a0"}</div>)}</div>}
            {e.voice && <div className="exhint">🎤 فويس</div>}
          </div>
        ))}
      </div>
      <div className="card expad">
        <b>✍️ جوابك</b>
        <label className="stfield">اكتب الجواب (اختياري إذا تدز صورة لو فويس)
          <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {url && <div className="adtop"><img src={url} alt="" style={{ maxWidth: "100%", borderRadius: 8 }} /><button type="button" className="exbtn" onClick={() => setPhoto(null)}>🗑 شيل الصورة</button></div>}
        <PhotoPick label={photo ? "📷 بدّل الصورة" : "📷 صوّر الحل"} busy={busy} onFiles={(fs) => setPhoto(fs[0] ?? null)} />
        <VoiceRec value={voice} onChange={setVoice} onRecording={setRec} btn="exbtn" label="🎙 جاوب بالفويس (أكثر شي 5 دقايق)" />
        <button type="button" className="btn adtop" disabled={busy || rec || (!text.trim() && !photo && !voice)} onClick={() => void sendIt()}>📤 دز الجواب للطالب</button>
      </div>
      <div className="atrow">
        <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "done", id: o.id, show })}>✅ خلصت هذا السؤال</button>
        {o.link && <a className="exbtn" href={o.link} target="_blank" rel="noreferrer">✈️ افتحه بالتليگرام</a>}
      </div>
    </>
  );
}
