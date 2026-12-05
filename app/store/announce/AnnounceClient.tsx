"use client";
// 🔔 إشعارات الطلاب: إشعار مؤقت (يختفي بعد ما يقراه الطالب) أو دائمي (يبقى لحد ما تمسحه)، لكل الطلاب أو التجربة أو فئة أو طلاب التعويض.
// وياه صورة، و🎙 رسالة صوتية، و🔗 رابط بعنوان، وتختار يروح للطالب لو لولي الأمر لو الثنين، وتگدر تعدّله بعد ما ينرسل (2026-12-03)
import { useState } from "react";
import VoiceRec from "../VoiceRec";
import { AdminHeader, Confirm, StatusBar, pageAuth, useAdminApi } from "../adminPage";
import { Students } from "../visibility/VisibilityClient";

type Item = { id: number; kind: string; text: string; img: boolean; voice: boolean; linkUrl: string; linkTitle: string; to: string; aud: string; at: string; edited: string; reads: number };
type Slide = { id: number; title: string; link: string; aud: string; active: boolean; img: string };
type Data = { list: Item[]; slides?: Slide[]; notice: string; centers: { id: number; name: string }[]; genders: string[]; currs: string[]; chapters: string[] };
type Rule = { centers: number[]; gender: string; curr: string; chapters: string[]; students: number[] };
const AUD: Record<string, string> = { all: "كل الطلاب", pilot: "طلاب التجربة", makeup: "🛟 طلاب التعويض", some: "فئة" };
const TO: Record<string, string> = { student: "👤 الطالب", guardian: "👨‍👧 ولي الأمر", both: "👤👨‍👧 الثنين" };

/** الصورة تصير JPG وأصغر قبل ما ترتفع */
async function toJpg(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("jpg"))), "image/jpeg", 0.85));
}

/** إشعار مرسل: يبين كلشي، و✏️ تعدّل الكتابة والرابط ونوعه بعد الإرسال (الطالب يشوف الجديد) */
function Sent({ n, busy, call }: { n: Item; busy: boolean; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [ed, setEd] = useState(false);
  const [text, setText] = useState(n.text);
  const [kind, setKind] = useState(n.kind);
  const [url, setUrl] = useState(n.linkUrl);
  const [title, setTitle] = useState(n.linkTitle);
  const media = (extra: string) => `/api/announce?a=1&id=${n.id}${extra}&t=${encodeURIComponent(pageAuth())}`;
  return (
    <div className="card" style={{ margin: 0 }}>
      <div className="form">
        <div className="exhint">{n.kind === "temp" ? "⏳ مؤقت" : "📌 دائمي"} · {AUD[n.aud] ?? n.aud} · {TO[n.to] ?? TO.student} · {n.at}{n.edited ? ` · ✏️ تعدّل ${n.edited}` : ""}{n.to !== "guardian" ? ` · 👁 قراه ${n.reads}` : ""}</div>
        {n.img && <img src={media("")} alt="" style={{ maxWidth: "100%", borderRadius: 8 }} />}
        {n.voice && <audio controls preload="none" src={media("&voice=1")} style={{ width: "100%" }} />}
        {!ed && <div style={{ whiteSpace: "pre-wrap" }}>{n.text}</div>}
        {!ed && n.linkUrl && <a className="exbtn" href={n.linkUrl} target="_blank" rel="noreferrer">🔗 {n.linkTitle || "افتح الرابط"}</a>}
        {ed && (
          <>
            <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="seg">
              <button type="button" className={kind === "temp" ? "on" : ""} onClick={() => setKind("temp")}>⏳ مؤقت</button>
              <button type="button" className={kind === "keep" ? "on" : ""} onClick={() => setKind("keep")}>📌 دائمي</button>
            </div>
            <input className="ltr" placeholder="🔗 رابط (اختياري) https://..." value={url} onChange={(e) => setUrl(e.target.value)} />
            {!!url.trim() && <input placeholder="عنوان الزر" value={title} onChange={(e) => setTitle(e.target.value)} />}
            {n.to !== "student" && <div className="exhint">ولي الأمر وصلته الرسالة القديمة، التعديل يطلع للطالب بس.</div>}
            <div className="exline">
              <button type="button" className="exbtn" disabled={busy || text.trim().length < 2} onClick={() => void call({ action: "edit", id: n.id, text, kind, linkUrl: url.trim(), linkTitle: title.trim() }).then((ok) => { if (ok) setEd(false); })}>💾 احفظ التعديل</button>
              <button type="button" className="exbtn" onClick={() => { setEd(false); setText(n.text); setKind(n.kind); setUrl(n.linkUrl); setTitle(n.linkTitle); }}>✖ لا</button>
            </div>
          </>
        )}
        {!ed && <button type="button" className="exbtn" disabled={busy} onClick={() => setEd(true)}>✏️ عدّله</button>}
        <Confirm label="🗑 امسحه من عند كل الطلاب" disabled={busy} onYes={() => void call({ action: "del", id: n.id })} />
      </div>
    </div>
  );
}

/** 🖼 الشريط الإعلاني: صور تتقلب فوك برئيسية التطبيق لطلابنا (بدل شريط التطبيق القديم، بعد نشر نسخة التطبيق الجديدة) */
function SlidesCard({ slides, busy, call }: { slides: Slide[]; busy: boolean; call: (b: Record<string, unknown> | FormData) => Promise<unknown> }) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [aud, setAud] = useState<"all" | "bought">("all");
  async function add() {
    const fd = new FormData();
    fd.set("action", "slideAdd"); fd.set("title", title); fd.set("linkUrl", link.trim()); fd.set("aud", aud);
    fd.set("image", await toJpg(photo!), "slide.jpg");
    if (await call(fd)) { setPhoto(null); setTitle(""); setLink(""); }
  }
  return (
    <div className="card">
      <h2>🖼 الشريط الإعلاني</h2>
      <div className="exhint">صور تتقلب وحدها فوك برئيسية التطبيق. الأحسن تكون عرضية (16 على 9).</div>
      <div className="form">
        <label className="exbtn">🖼 {photo ? photo.name : "اختار صورة الشريحة"}
          <input type="file" accept="image/*" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
        </label>
        <input placeholder="عنوان يطلع على الصورة (اختياري)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="ltr" placeholder="🔗 رابط لمن يدوس عليها (اختياري) https://..." value={link} onChange={(e) => setLink(e.target.value)} />
        <div className="seg">
          <button type="button" className={aud === "all" ? "on" : ""} onClick={() => setAud("all")}>👥 للكل</button>
          <button type="button" className={aud === "bought" ? "on" : ""} onClick={() => setAud("bought")}>🛒 للي شاري بس</button>
        </div>
        <button type="button" className="btn" disabled={busy || !photo} onClick={() => void add()}>➕ ضيف الشريحة</button>
      </div>
      {!slides.length && <div className="expad exhint">ماكو شرائح بعد.</div>}
      {slides.map((s, i) => (
        <div key={s.id} className="card" style={{ margin: "8px 0", opacity: s.active ? 1 : 0.55 }}>
          <img src={s.img} alt="" style={{ width: "100%", aspectRatio: "16 / 9", objectFit: "cover", borderRadius: 8 }} />
          <div className="exhint">{s.title || "بلا عنوان"}{s.link ? ` · 🔗 ${s.link}` : ""} · {s.aud === "bought" ? "🛒 للي شاري بس" : "👥 للكل"}{s.active ? "" : " · ⏸ متوقفة"}</div>
          <div className="exline">
            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "slideToggle", id: s.id })}>{s.active ? "⏸ وقّفها" : "▶️ شغّلها"}</button>
            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "slideAud", id: s.id })}>{s.aud === "bought" ? "👥 خليها للكل" : "🛒 خليها للي شاري بس"}</button>
            <button type="button" className="exbtn" disabled={busy || i === 0} onClick={() => void call({ action: "slideMove", id: s.id, dir: "up" })}>⬆️</button>
            <button type="button" className="exbtn" disabled={busy || i === slides.length - 1} onClick={() => void call({ action: "slideMove", id: s.id, dir: "down" })}>⬇️</button>
            <Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "slideDel", id: s.id })} />
          </div>
        </div>
      ))}
    </div>
  );
}

export default function AnnounceClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/announce", "🔔 إشعارات الطلاب");
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"temp" | "keep">("temp");
  const [aud, setAud] = useState<"all" | "pilot" | "some" | "makeup">("pilot");
  const [to, setTo] = useState<"student" | "guardian" | "both">("student");
  const [voice, setVoice] = useState<Blob | null>(null);
  const [rec, setRec] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkTitle, setLinkTitle] = useState("");
  const [rule, setRule] = useState<Rule>({ centers: [], gender: "", curr: "", chapters: [], students: [] });
  const [names, setNames] = useState(new Map<number, string>());
  const [photo, setPhoto] = useState<File | null>(null);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  async function send() {
    const fd = new FormData();
    fd.set("action", "send"); fd.set("text", text); fd.set("kind", kind); fd.set("aud", aud); fd.set("rule", JSON.stringify(rule));
    fd.set("to", to); fd.set("linkUrl", linkUrl.trim()); fd.set("linkTitle", linkTitle.trim());
    if (photo) fd.set("image", await toJpg(photo), "notice.jpg");
    if (voice) fd.set("voice", voice, "notice.webm");
    if (await call(fd)) { setText(""); setPhoto(null); setVoice(null); setLinkUrl(""); setLinkTitle(""); }
  }
  return (
    <>
      <AdminHeader title="🔔 إشعارات الطلاب" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="card">
              <h2>✍️ إشعار جديد</h2>
              <div className="form">
                <textarea rows={4} value={text} placeholder="اكتب الإشعار" onChange={(e) => setText(e.target.value)} />
                <label className="exbtn">🖼 {photo ? photo.name : "صورة (اختياري)"}
                  <input type="file" accept="image/*" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
                </label>
                {photo && <button type="button" className="exbtn" onClick={() => setPhoto(null)}>✖ شيل الصورة</button>}
                <VoiceRec value={voice} onChange={setVoice} onRecording={setRec} btn="exbtn" label="🎙 رسالة صوتية (اختياري)" maxSec={600} />
                <label>🔗 رابط (اختياري)</label>
                <input className="ltr" placeholder="https://..." value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
                {!!linkUrl.trim() && <input placeholder="عنوان الزر، مثلا: فيديو المراجعة" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} />}
                <label>نوعه</label>
                <div className="seg">
                  <button type="button" className={kind === "temp" ? "on" : ""} onClick={() => setKind("temp")}>⏳ مؤقت</button>
                  <button type="button" className={kind === "keep" ? "on" : ""} onClick={() => setKind("keep")}>📌 دائمي</button>
                </div>
                <div className="exhint">{kind === "temp" ? "المؤقت: الطالب يفتحه ويقراه، وبعدها يختفي من عنده." : "الدائمي: يبقى عند الطالب لحد ما تمسحه من هنا."}</div>
                <label>لمن</label>
                <div className="seg">
                  {(["pilot", "all", "makeup", "some"] as const).map((k) => <button type="button" key={k} className={aud === k ? "on" : ""} onClick={() => setAud(k)}>{AUD[k]}</button>)}
                </div>
                {aud === "makeup" && <div className="exhint">طلاب التعويض: اللي عندهم امتحانات تعويض بعدها ما خلصت.</div>}
                <label>يروح لـ</label>
                <div className="seg">
                  {(["student", "guardian", "both"] as const).map((k) => <button type="button" key={k} className={to === k ? "on" : ""} onClick={() => setTo(k)}>{TO[k]}</button>)}
                </div>
                <div className="exhint">{to === "student" ? "يطلع بإشعارات الطالب بالتطبيق." : to === "guardian" ? "يوصل رسالة لولي أمر كل طالب ينطبق عليه، والطالب ما يشوفه." : "يطلع للطالب، ويوصل رسالة لولي أمره هم."}</div>
                {aud === "some" && (
                  <>
                    <div className="exhint">يوصل للطالب اللي ينطبق عليه كل شي تختاره، وللطلاب اللي تضيفهم بأسمائهم.</div>
                    <label>المراكز (ما تختار شي = كل المراكز)</label>
                    <div className="chips adtabs">{data.centers.map((c) => <button type="button" key={c.id} className={rule.centers.includes(c.id) ? "on" : ""} onClick={() => setRule({ ...rule, centers: toggle(rule.centers, c.id) })}>{c.name}</button>)}</div>
                    <label>بنين أو بنات</label>
                    <div className="chips adtabs">{["", ...data.genders].map((g) => <button type="button" key={g || "all"} className={rule.gender === g ? "on" : ""} onClick={() => setRule({ ...rule, gender: g })}>{g || "الكل"}</button>)}</div>
                    <label>المنهج</label>
                    <div className="chips adtabs">{["", ...data.currs].map((c) => <button type="button" key={c || "all"} className={rule.curr === c ? "on" : ""} onClick={() => setRule({ ...rule, curr: c })}>{c || "الكل"}</button>)}</div>
                    <label>اللي شاري (ما تختار شي = الكل)</label>
                    <div className="chips adtabs">{data.chapters.map((c) => <button type="button" key={c} className={rule.chapters.includes(c) ? "on" : ""} onClick={() => setRule({ ...rule, chapters: toggle(rule.chapters, c) })}>{c}</button>)}</div>
                    <Students api="/api/announce" ids={rule.students} names={names} onChange={(students, more) => { if (more) setNames(new Map([...names, ...more])); setRule({ ...rule, students }); }} />
                  </>
                )}
                <button type="button" className="btn" disabled={busy || rec || text.trim().length < 2} onClick={() => void send()}>{busy ? "جاري الإرسال..." : "📤 دز الإشعار"}</button>
              </div>
            </div>
            <SlidesCard slides={data.slides ?? []} busy={busy} call={call} />
            <div className="card">
              <h2>📋 الإشعارات المرسلة</h2>
              <div className="form">
                {!data.list.length && <div className="exhint">ماكو إشعارات بعد.</div>}
                {data.list.map((n) => (
                  <Sent key={n.id} n={n} busy={busy} call={call} />
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}
