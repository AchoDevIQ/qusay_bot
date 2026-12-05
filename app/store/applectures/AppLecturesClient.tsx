"use client";
// 🎬 محاضرات التطبيق (طلبه 2026-12-02): المناهج والمحاضرات بلوحة قصي العميري بدل لوحة صديقه.
// المنهج ← الفصل ← الموضوع ← المحاضرات: تعديل، ترتيب، إضافة، و«📋 استنساخ» فصل لمنهج سنة ثانية
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Cur = { id: string; ar: string; en: string; status: string };
type Year = { id: string; name: string; active: boolean; curricula: Cur[] };
type Topic = { id: string; ar: string; en: string; order: number; lectures: number };
type Chapter = { id: string; ar: string; en: string; order: number; test: boolean; topics: Topic[] };
type Att = { id: string; type: string; url: string; title: string; order: number };
type Lecture = { id: string; title: string; track: string; order: number; state: string; youtube: string; private: string; bunny: string; attachments: Att[] };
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
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && data.topic && sid ? (
          <Lectures t={data.topic} busy={busy} go={go} back={() => { setSid(""); void go({ action: "curriculum", subjectId: "" }); }} />
        ) : data && (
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
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Tree({ tree, sid, busy, go, pick, others }: { tree: NonNullable<Data["tree"]>; sid: string; busy: boolean; go: Call; pick: (id: string) => void; others: (Cur & { year: string })[] }) {
  const [chAr, setChAr] = useState("");
  const [chTest, setChTest] = useState(false);
  return (
    <div className="card">
      <h2>📖 {tree.title}</h2>
      {tree.chapters.map((ch) => <ChapterBox key={ch.id} ch={ch} sid={sid} busy={busy} go={go} pick={pick} others={others} />)}
      <div className="expad exline">
        <input placeholder="اسم فصل جديد" value={chAr} onChange={(e) => setChAr(e.target.value)} />
        <label className="exhint" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={chTest} onChange={(e) => setChTest(e.target.checked)} /> 🎁 تجريبي (بلا أوقات)</label>
        <button type="button" className="exbtn" disabled={busy || !chAr.trim()} onClick={() => void go({ action: "addChapter", ar: chAr, test: chTest }).then((r) => { if (r) { setChAr(""); setChTest(false); } })}>➕ فصل</button>
      </div>
    </div>
  );
}

function ChapterBox({ ch, sid, busy, go, pick, others }: { ch: Chapter; sid: string; busy: boolean; go: Call; pick: (id: string) => void; others: (Cur & { year: string })[] }) {
  const [tAr, setTAr] = useState("");
  const [target, setTarget] = useState("");
  return (
    <details className="sttopics expad" open={ch.topics.some((t) => t.id === sid)}>
      <summary>الفصل {ch.order}: {ch.ar}{ch.test ? " (🎁 تجريبي)" : ""} · {ch.topics.length} موضوع</summary>
      {/* 🎁 تجريبي: الطالب يشوفه بلا ما يختار أوقات امتحانات. الفصول العادية تنقفل لحد ما يختار أوقاته */}
      <div className="exline adtop">
        <button type="button" className="exbtn" disabled={busy} onClick={() => void go({ action: "chTest", chapterId: ch.id, test: !ch.test })}>{ch.test ? "↩️ رجّعه فصل عادي" : "🎁 خليه تجريبي (بلا أوقات)"}</button>
      </div>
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

/** المحاضرات بنفس الترتيب (عربي + إنگليزي) تنحسب محاضرة وحدة */
type Group = { order: number; items: Lecture[] };
/** العربي رقم 1 ويا الإنگليزي رقم 1، وهكذا (الترتيب بداتا التطبيق ممكن يتكرر، فبعده بترتيبها بالقائمة) */
const groupsOf = (ls: Lecture[]): Group[] => {
  const sorted = ls.map((l, k) => ({ l, k })).sort((a, b) => a.l.order - b.l.order || a.k - b.k).map((x) => x.l);
  const ar = sorted.filter((l) => l.track !== "english"), en = sorted.filter((l) => l.track === "english");
  return Array.from({ length: Math.max(ar.length, en.length) }, (_, i) => ({ order: i, items: [ar[i], en[i]].filter(Boolean) as Lecture[] }));
};
const BUNNY_LIB = "646046";
/** رابط المعاينة: يوتيوب، لو الفيديو المرفوع، لو الرابط الخاص */
const videoOf = (l: Lecture) => {
  if (l.youtube) { const m = /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(l.youtube); return m ? `https://www.youtube.com/embed/${m[1]}` : l.youtube; }
  if (l.bunny) return `https://iframe.mediadelivery.net/embed/${BUNNY_LIB}/${l.bunny}`;
  return l.private || "";
};

function Lectures({ t, busy, go, back }: { t: NonNullable<Data["topic"]>; busy: boolean; go: Call; back: () => void }) {
  const [title, setTitle] = useState("");
  const [track, setTrack] = useState("both");
  const [yt, setYt] = useState("");
  const groups = groupsOf(t.lectures);
  return (
    <>
      <button type="button" className="exbtn" style={{ marginBottom: 10 }} disabled={busy} onClick={back}>⬅️ رجوع للمواضيع</button>
      <div className="card">
        <h2>🎬 {t.title}: {groups.length} محاضرة</h2>
        {groups.map((g, i) => <GroupRow key={g.items.map((l) => l.id + l.title + l.state + l.youtube + l.private + l.attachments.length).join()} g={g} first={i === 0} last={i === groups.length - 1} busy={busy} go={go} />)}
        {!groups.length && <div className="empty">ماكو محاضرات بهذا الموضوع بعد.</div>}
      </div>
      <div className="card expad">
        <div className="exlabel">➕ محاضرة جديدة</div>
        <input placeholder="عنوان المحاضرة" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="seg wrap2">
          {([["both", "عربي وإنگليزي (كلاهما)"], ["arabic", "عربي بس"], ["english", "إنگليزي بس"]] as const).map(([v, l]) => <button key={v} type="button" className={track === v ? "on" : ""} onClick={() => setTrack(v)}>{l}</button>)}
        </div>
        <input className="ltr" placeholder="رابط يوتيوب (اختياري)" value={yt} onChange={(e) => setYt(e.target.value)} />
        <button type="button" className="btn adtop" disabled={busy || !title.trim()} onClick={() => void go({ action: "add", title, track, youtube: yt }).then((r) => { if (r) { setTitle(""); setYt(""); } })}>➕ ضيف المحاضرة</button>
        <div className="exhint">تنضاف مسودة بآخر الموضوع: الطالب ما يشوفها لحد ما تخليها «منشورة».</div>
      </div>
    </>
  );
}

function GroupRow({ g, first, last, busy, go }: { g: Group; first: boolean; last: boolean; busy: boolean; go: Call }) {
  const l = g.items[0];
  const ids = g.items.map((x) => x.id);
  const [open, setOpen] = useState(false);
  const [watch, setWatch] = useState(false);
  const [title, setTitle] = useState(l.title);
  const [yt, setYt] = useState(l.youtube);
  const [pv, setPv] = useState(l.private);
  const [state, setState] = useState(l.state === "published" ? "published" : l.state === "draft" ? "draft" : "");
  const [aTitle, setATitle] = useState("");
  const [aUrl, setAUrl] = useState("");
  const [aType, setAType] = useState("pdf");
  const tracks = g.items.map((x) => (x.track === "english" ? "إنگليزي" : "عربي")).join(" + ");
  const video = l.youtube ? "▶️ يوتيوب" : l.private ? "🔒 رابط خاص" : l.bunny ? "☁️ فيديو مرفوع" : "⚠️ بلا فيديو";
  const src = videoOf(l);
  // المرفقات: نفس المرفق بالعربي والإنگليزي يطلع مرة وحدة
  const atts = new Map<string, { a: Att; ids: string[] }>();
  for (const x of g.items) for (const a of x.attachments) { const k = `${a.type}|${a.url}|${a.title}`; const v = atts.get(k); if (v) v.ids.push(a.id); else atts.set(k, { a, ids: [a.id] }); }
  return (
    <div className="expad" style={{ borderTop: "1px solid rgba(255,255,255,.08)" }}>
      <div className="exline">
        <button type="button" className="exbtn adsmall" disabled={busy || first} onClick={() => void go({ action: "move", id: l.id, dir: "up" })} aria-label="فوك">▲</button>
        <button type="button" className="exbtn adsmall" disabled={busy || last} onClick={() => void go({ action: "move", id: l.id, dir: "down" })} aria-label="جوه">▼</button>
        <b style={{ flex: 1 }}>{l.title}</b>
      </div>
      <div className="exhint">{tracks} · {ST[l.state] ?? l.state} · {video}{atts.size ? ` · 📎 ${atts.size} مرفق` : ""}</div>
      <div className="exline adtop">
        {src && <button type="button" className={`exbtn adsmall${watch ? " on" : ""}`} onClick={() => setWatch(!watch)}>{watch ? "⏹ سد الفيديو" : "▶️ شوف الفيديو"}</button>}
        <button type="button" className={`exbtn adsmall${open ? " on" : ""}`} onClick={() => setOpen(!open)}>{open ? "سد" : "✏️ عدّل والمرفقات"}</button>
      </div>
      {watch && src && (/\.m3u8(\?|$)/.test(src)
        ? <div className="exhint adtop">🔒 الرابط الخاص (m3u8) ما ينفتح بالمتصفح. <a href={src} target="_blank" rel="noreferrer">افتحه</a> بمشغل، لو جربه بالتطبيق.</div>
        : <div className="adtop" style={{ position: "relative", paddingTop: "56.25%", borderRadius: 10, overflow: "hidden", background: "#000" }}>
            <iframe src={src} title={l.title} allow="autoplay; encrypted-media; fullscreen" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} />
          </div>)}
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
          <button type="button" className="btn adtop" disabled={busy || !title.trim()} onClick={() => void go({ action: "save", ids, title, youtube: yt, private: pv, state })}>💾 حفظ{g.items.length > 1 ? " (العربي والإنگليزي)" : ""}</button>
          <div className="exlabel adtop">📎 المرفقات</div>
          {[...atts.values()].map(({ a, ids: aIds }) => (
            <div key={a.id} className="exline">
              <a className="exbtn adsmall" href={a.url} target="_blank" rel="noreferrer">{a.type === "pdf" ? "📄" : a.type === "audio" ? "🎧" : a.type === "image" ? "🖼" : "🔗"} {a.title || "افتح"}</a>
              <Confirm label="🗑" disabled={busy} onYes={() => void go({ action: "delAtt", attIds: aIds })} />
            </div>
          ))}
          {!atts.size && <div className="exhint">ماكو مرفقات بعد.</div>}
          <div className="exline adtop">
            <select aria-label="نوع المرفق" value={aType} onChange={(e) => setAType(e.target.value)}><option value="pdf">📄 ملف PDF</option><option value="link">🔗 رابط</option><option value="image">🖼 صورة</option><option value="audio">🎧 صوت</option></select>
            <input placeholder="اسم المرفق" value={aTitle} onChange={(e) => setATitle(e.target.value)} />
            <input className="ltr" placeholder="https://..." value={aUrl} onChange={(e) => setAUrl(e.target.value)} />
            <button type="button" className="exbtn" disabled={busy || !aUrl.trim()} onClick={() => void go({ action: "addAtt", ids, type: aType, title: aTitle, url: aUrl }).then((r) => { if (r) { setATitle(""); setAUrl(""); } })}>📎 ضيف</button>
          </div>
        </div>
      )}
    </div>
  );
}
