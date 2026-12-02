"use client";
// 🎬 محاضرات التطبيق (طلبه 2026-12-02): المناهج والمحاضرات بلوحة قصي العميري بدل لوحة صديقه.
// المنهج ← الفصل ← الموضوع ← المحاضرات: تعديل، ترتيب، إضافة، و«📋 استنساخ» فصل لمنهج سنة ثانية
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Cur = { id: string; ar: string; en: string; status: string };
type Year = { id: string; name: string; active: boolean; curricula: Cur[] };
type Topic = { id: string; ar: string; en: string; order: number; lectures: number };
type Chapter = { id: string; ar: string; en: string; order: number; test: boolean; topics: Topic[] };
type Lecture = { id: string; title: string; track: string; order: number; state: string; youtube: string; private: string; bunny: boolean; attachments: number };
type Data = { env: "staging" | "prod"; years: Year[]; notice: string; tree: { id: string; title: string; status: string; chapters: Chapter[] } | null; topic: { id: string; title: string; lectures: Lecture[] } | null };
type Call = (b: Record<string, unknown>) => Promise<Data | null>;
const ST: Record<string, string> = { draft: "📝 مسودة", published: "✅ منشور", archived: "🗄 مؤرشف", scheduled: "⏰ مجدولة", linked_to_exam: "🔗 مرتبطة بامتحان" };

export default function AppLecturesClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/applectures", "🎬 محاضرات التطبيق");
  const [cid, setCid] = useState("");
  const [sid, setSid] = useState("");
  const go: Call = (b) => call({ curriculumId: cid, subjectId: sid, ...b });
  const allCur = (data?.years ?? []).flatMap((y) => y.curricula.map((c) => ({ ...c, year: y.name })));
  return (
    <>
      <AdminHeader title="🎬 محاضرات التطبيق" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {data && (
          <>
            <div className="card expad">
              <div className="seg wrap2">
                <button type="button" className={data.env === "staging" ? "on" : ""} disabled={busy} onClick={() => { setCid(""); setSid(""); void call({ action: "env", env: "staging" }); }}>🧪 داتا التجربة</button>
                <button type="button" className={data.env === "prod" ? "on" : ""} disabled={busy} onClick={() => { setCid(""); setSid(""); void call({ action: "env", env: "prod" }); }}>✅ المحاضرات الحقيقية</button>
              </div>
              <div className="exhint">{data.env === "prod" ? "⚠️ هسه تعدل محاضرات التطبيق الحقيقية: الطلاب يشوفون التغيير." : "🧪 هسه على داتا التجربة: جرب براحتك، الطلاب ما يشوفون شي."}</div>
            </div>
            <div className="card">
              <h2>📚 المنهج</h2>
              {data.years.map((y) => (
                <div key={y.id} className="expad">
                  <div className="exlabel">{y.name}{y.active ? " (السنة الحالية)" : ""}</div>
                  <div className="exline">
                    {y.curricula.map((c) => <button key={c.id} type="button" className={`exbtn${cid === c.id ? " on" : ""}`} disabled={busy} onClick={() => { setCid(c.id); setSid(""); void call({ action: "curriculum", curriculumId: c.id }); }}>{c.ar} · {ST[c.status] ?? c.status}</button>)}
                    {!y.curricula.length && <span className="exhint">ماكو منهج بهاي السنة</span>}
                  </div>
                </div>
              ))}
            </div>
            {data.tree && <Tree tree={data.tree} sid={sid} busy={busy} go={go} pick={(id) => { setSid(id); void go({ action: "topic", subjectId: id }); }} others={allCur.filter((c) => c.id !== data.tree!.id)} />}
            {data.topic && sid && <Lectures t={data.topic} busy={busy} go={go} />}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Tree({ tree, sid, busy, go, pick, others }: { tree: NonNullable<Data["tree"]>; sid: string; busy: boolean; go: Call; pick: (id: string) => void; others: (Cur & { year: string })[] }) {
  const [chAr, setChAr] = useState("");
  return (
    <div className="card">
      <h2>📖 {tree.title}</h2>
      {tree.chapters.map((ch) => <ChapterBox key={ch.id} ch={ch} sid={sid} busy={busy} go={go} pick={pick} others={others} />)}
      <div className="expad exline">
        <input placeholder="اسم فصل جديد" value={chAr} onChange={(e) => setChAr(e.target.value)} />
        <button type="button" className="exbtn" disabled={busy || !chAr.trim()} onClick={() => void go({ action: "addChapter", ar: chAr }).then((r) => { if (r) setChAr(""); })}>➕ فصل</button>
      </div>
    </div>
  );
}

function ChapterBox({ ch, sid, busy, go, pick, others }: { ch: Chapter; sid: string; busy: boolean; go: Call; pick: (id: string) => void; others: (Cur & { year: string })[] }) {
  const [tAr, setTAr] = useState("");
  const [target, setTarget] = useState("");
  return (
    <details className="sttopics expad" open={ch.topics.some((t) => t.id === sid)}>
      <summary>الفصل {ch.order}: {ch.ar}{ch.test ? " (تجريبي)" : ""} · {ch.topics.length} موضوع</summary>
      <div className="exline adtop">
        {ch.topics.map((t) => <button key={t.id} type="button" className={`exbtn${sid === t.id ? " on" : ""}`} disabled={busy} onClick={() => pick(t.id)}>{t.ar} ({t.lectures})</button>)}
      </div>
      <div className="exline adtop">
        <input placeholder="اسم موضوع جديد" value={tAr} onChange={(e) => setTAr(e.target.value)} />
        <button type="button" className="exbtn" disabled={busy || !tAr.trim()} onClick={() => void go({ action: "addTopic", chapterId: ch.id, ar: tAr }).then((r) => { if (r) setTAr(""); })}>➕ موضوع</button>
      </div>
      {/* 📋 استنساخ الفصل كامل لمنهج سنة ثانية */}
      <div className="exline adtop">
        <select aria-label="المنهج الهدف" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">📋 استنسخ هذا الفصل لـ...</option>
          {others.map((c) => <option key={c.id} value={c.id}>{c.year}: {c.ar}</option>)}
        </select>
        {target && <Confirm label="📋 استنسخ" disabled={busy} onYes={() => void go({ action: "clone", chapterId: ch.id, targetCurriculumId: target }).then((r) => { if (r) setTarget(""); })} />}
      </div>
    </details>
  );
}

function Lectures({ t, busy, go }: { t: NonNullable<Data["topic"]>; busy: boolean; go: Call }) {
  const [title, setTitle] = useState("");
  const [track, setTrack] = useState("arabic");
  const [yt, setYt] = useState("");
  return (
    <div className="card">
      <h2>🎬 {t.title}: {t.lectures.length} محاضرة</h2>
      {t.lectures.map((l, i) => <LectureRow key={l.id + l.title + l.state + l.youtube + l.private} l={l} first={i === 0} last={i === t.lectures.length - 1} busy={busy} go={go} />)}
      <div className="expad">
        <div className="exlabel">➕ محاضرة جديدة</div>
        <input placeholder="عنوان المحاضرة" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select aria-label="المسار" value={track} onChange={(e) => setTrack(e.target.value)}><option value="arabic">عربي</option><option value="english">إنگليزي</option></select>
        <input className="ltr" placeholder="رابط يوتيوب (اختياري)" value={yt} onChange={(e) => setYt(e.target.value)} />
        <button type="button" className="btn adtop" disabled={busy || !title.trim()} onClick={() => void go({ action: "add", title, track, youtube: yt }).then((r) => { if (r) { setTitle(""); setYt(""); } })}>➕ ضيف المحاضرة</button>
      </div>
    </div>
  );
}

function LectureRow({ l, first, last, busy, go }: { l: Lecture; first: boolean; last: boolean; busy: boolean; go: Call }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(l.title);
  const [yt, setYt] = useState(l.youtube);
  const [pv, setPv] = useState(l.private);
  const [state, setState] = useState(l.state === "published" ? "published" : l.state === "draft" ? "draft" : "");
  const video = l.youtube ? "▶️ يوتيوب" : l.private ? "🔒 رابط خاص" : l.bunny ? "☁️ فيديو مرفوع" : "⚠️ بلا فيديو";
  return (
    <div className="expad" style={{ borderTop: "1px solid rgba(255,255,255,.08)" }}>
      <div className="exline">
        <button type="button" className="exbtn adsmall" disabled={busy || first} onClick={() => void go({ action: "move", id: l.id, dir: "up" })} aria-label="فوك">▲</button>
        <button type="button" className="exbtn adsmall" disabled={busy || last} onClick={() => void go({ action: "move", id: l.id, dir: "down" })} aria-label="جوه">▼</button>
        <b style={{ flex: 1 }}>{l.title}</b>
        <button type="button" className="exbtn adsmall" onClick={() => setOpen(!open)}>{open ? "سد" : "✏️ عدّل"}</button>
      </div>
      <div className="exhint">{l.track === "english" ? "🇬🇧 إنگليزي" : "عربي"} · {ST[l.state] ?? l.state} · {video}{l.attachments ? ` · 📎 ${l.attachments}` : ""}</div>
      {open && (
        <div className="adtop">
          <label className="stfield">العنوان<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="stfield">رابط يوتيوب<input className="ltr" value={yt} onChange={(e) => setYt(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." /></label>
          <label className="stfield">رابط خاص (m3u8)<input className="ltr" value={pv} onChange={(e) => setPv(e.target.value)} placeholder="https://.../playlist.m3u8" /></label>
          {l.bunny && <div className="exhint">☁️ بيها فيديو مرفوع لسيرفر الفيديو. إذا كتبت رابط يوتيوب أو خاص، يشتغل هو بداله.</div>}
          {state && <div className="seg wrap2">
            <button type="button" className={state === "draft" ? "on" : ""} onClick={() => setState("draft")}>📝 مسودة (مخفية)</button>
            <button type="button" className={state === "published" ? "on" : ""} onClick={() => setState("published")}>✅ منشورة</button>
          </div>}
          <button type="button" className="btn adtop" disabled={busy || !title.trim()} onClick={() => void go({ action: "save", id: l.id, title, youtube: yt, private: pv, state }).then((r) => { if (r) setOpen(false); })}>💾 حفظ</button>
        </div>
      )}
    </div>
  );
}
