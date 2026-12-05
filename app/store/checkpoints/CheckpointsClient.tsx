"use client";
// صفحة السيطرة: امتحانات كل فصل بالترتيب، وتحت كل امتحان تگدر تنشئ سيطرة. السيطرة تشمل الامتحانات من بعد اللي قبلها لحدها،
// وإلها أقل مجموع وعدد غيابات يوقف. ورسائل الإيقاف، والموقوفين وفك إيقافهم.
// 📜 ورقة التعهد لكل موقوف، و📷 مسحها يرجّعه، و🎓 شهادات كل سيطرة (2026-12-03). المساعد بالصلاحية يشوف هذني بس
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";
import QrScan from "../QrScan";
import { PrintCerts, PrintPapers, type Cert, type Paper } from "./Papers";

type Band = { id: string; from: number; to: number; text: string; pics: { ref: string; url: string }[] };
type Cp = { min: number; absent: number; bands: Band[] };
type Exam = { id: number; title: string; since: number; from: string; cp: Cp | null };
type Chapter = { chapter: string; exams: Exam[] };
type Stop = { id: number; name: string; at: string; reason: string; what: string; chapter: string; score: number; max: number; absent: number };
type Mode = "marks" | "percent";
type Accel = { exams: Record<string, { count: number; from: string; min: number | null }>; fast: { uid: number; name: string; cp: { title: string; min: number; max: number; sum: number; done: number; of: number } | null }[]; outs: { uid: number; name: string; at: string; why: string }[] };
type Data = { chapters: Chapter[]; student: string; guardian: string; tags: string[]; bandTags: string[]; stopUrl: string; stopBubble: string; mode: Mode; pct: { min: number; absent: number; bands: Band[] }; stopped: Stop[]; notice: string; sdisc?: { on: boolean; pct: number; min: number }; accel?: Accel | null; limited?: boolean; cps?: CpItem[]; papers?: Paper[]; certs?: Cert[] };
type CpItem = { exam: number; chapter: string; title: string; from: string; n: number; passed: number };
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;

export default function CheckpointsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/checkpoints", "🚦 السيطرة");
  const [papers, setPapers] = useState<Paper[] | null>(null);
  const [certs, setCerts] = useState<Cert[] | null>(null);
  const [scan, setScan] = useState(false);
  const print = async (ids?: number[]) => { const j = await call({ action: "papers", ...(ids ? { ids } : {}) }); if (j?.papers) setPapers(j.papers); };
  if (papers) return <PrintPapers items={papers} onClose={() => setPapers(null)} />;
  if (certs) return <PrintCerts items={certs} onClose={() => setCerts(null)} />;
  return (
    <>
      <AdminHeader title="🚦 السيطرة" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            {!data.limited && <div className="exhint tmhint">
              افتح الفصل، وتحت أي امتحان اضغط «➕ سيطرة الإيقاف والعبور». السيطرة تحسب الامتحانات من بعد السيطرة اللي قبلها لحد هذا الامتحان.
              إذا مجموعه أقل من المطلوب، أو غيابه وصل للعدد، تنوقف عليه الامتحانات (والمحاضرات إذا مشتريها) وتوصله رسالة هو وولي أمره.
              الامتحان اللي ما بيه أجوبة ينحسب غياب وصفر. ويرجع بس إذا إنت فكيته.
            </div>}
            {data.accel && <AccelCard a={data.accel} busy={busy} call={call} />}
            <div className="card">
              <h2>⛔ الموقوفين ({data.stopped.length})</h2>
              <div className="expad">
                {!data.stopped.length && <div className="exhint">ماكو طالب موقوف.</div>}
                {!!data.stopped.length && (
                  <>
                    <div className="exline">
                      <button type="button" className="exbtn" disabled={busy} onClick={() => setScan(true)}>📷 امسح ورقة التعهد</button>
                      <button type="button" className="exbtn" disabled={busy} onClick={() => void print()}>🖨 اطبع كل أوراق التعهد</button>
                    </div>
                    <div className="exhint">ولي الأمر يجي للمعهد ويوقّع الورقة، والمساعد يمسح الكيو آر اللي بيها بكاميرة تلفونه (لو بطاقة الطالب بالتطبيق): يرجع الطالب وحده. «✅ رجّعه بدون مسح» للاستثناء (اتصل بيكم، لو الورقة بمكان وإنت بمكان).</div>
                    {scan && <QrScan onClose={() => setScan(false)} onCode={(raw) => { setScan(false); void call({ action: "liftQr", qr: raw }); }} />}
                  </>
                )}
                {data.stopped.map((s) => (
                  <div key={s.id} className="cpstop">
                    <b>{s.name}</b>
                    <div className="exhint">توقفت عليه {s.what} من {s.at.slice(0, 16)}</div>
                    <div className="exhint">{s.reason}: {s.chapter}، {s.score} من {s.max}، غياب {s.absent}</div>
                    <div className="exline">
                      <button type="button" className="exbtn" disabled={busy} onClick={() => void print([s.id])}>🖨 ورقة التعهد</button>
                      <Confirm label="✅ رجّعه بدون مسح" disabled={busy} onYes={() => void call({ action: "lift", id: s.id })} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            {!!data.cps?.length && <CertsCard cps={data.cps} busy={busy} call={call} onCerts={setCerts} />}
            {!data.limited && <>
            <ModeCard data={data} busy={busy} call={call} />
            {!data.chapters.length && <div className="empty">ماكو فصول بيها امتحانات بعد.</div>}
            {data.chapters.map((c) => {
              const n = c.exams.filter((e) => e.cp).length;
              return (
                <details key={c.chapter} className="card cpch">
                  <summary><b>{c.chapter}</b> <span className="cpcount">{c.exams.length} امتحان · {n ? `🚦 ${n} سيطرة` : "بدون سيطرة"}</span></summary>
                  <div className="expad">
                    {c.exams.map((e, i) => <ExamRow key={`${e.id}|${e.since}|${e.cp?.min}|${e.cp?.absent}|${data.mode}|${data.accel?.exams[String(e.id)]?.count}|${data.accel?.exams[String(e.id)]?.min}`} e={e} n={i + 1} mode={data.mode} pct={data.pct.min} tags={data.bandTags} busy={busy} call={call} accel={data.accel?.exams[String(e.id)] ?? null} />)}
                  </div>
                </details>
              );
            })}
            <Texts key={data.student + data.guardian} data={data} busy={busy} call={call} />
            <StopPicture key={data.stopBubble} url={data.stopUrl} bubble={data.stopBubble} busy={busy} call={call} />
            {data.sdisc && <ScoreDisc key={JSON.stringify(data.sdisc)} s={data.sdisc} busy={busy} call={call} />}
            </>}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** 🎓 الشهادات: تختار السيطرة، واللي عبروها كلهم لو المتفوقين بس. الطباعة بكيفك */
function CertsCard({ cps, busy, call, onCerts }: { cps: CpItem[]; busy: boolean; call: Call; onCerts: (c: Cert[]) => void }) {
  const [exam, setExam] = useState(cps[cps.length - 1].exam);
  const [top, setTop] = useState(false);
  const cp = cps.find((c) => c.exam === exam);
  return (
    <div className="card">
      <h2>🎓 شهادات التقدير</h2>
      <div className="form">
        <select value={exam} onChange={(e) => setExam(Number(e.target.value))}>
          {cps.map((c) => <option key={c.exam} value={c.exam}>{c.chapter}: من {c.from} لـ{c.title} ({c.passed} عبروا)</option>)}
        </select>
        <div className="seg">
          <button type="button" className={!top ? "on" : ""} onClick={() => setTop(false)}>✅ كل اللي عبروا</button>
          <button type="button" className={top ? "on" : ""} onClick={() => setTop(true)}>🏆 المتفوقين بس</button>
        </div>
        <button type="button" className="btn" disabled={busy || !cp?.passed} onClick={() => void call({ action: "certs", exam, top }).then((j) => { if (j?.certs) onCerts(j.certs); })}>🎓 طلّع الشهادات</button>
        <div className="exhint">شهادة لكل طالب بدرجات امتحانات هاي السيطرة ومعدله. المتفوقين: معدلهم من حد المتفوقين بالسيطرة فما فوق (لو ما محطوط: 90).</div>
      </div>
    </div>
  );
}

function ExamRow({ e, n, mode, pct, tags, busy, call, accel }: { e: Exam; n: number; mode: Mode; pct: number; tags: string[]; busy: boolean; call: Call; accel: { count: number; from: string; min: number | null } | null }) {
  const [open, setOpen] = useState(false);
  const max = e.since * 100;
  const [min, setMin] = useState(String(e.cp?.min ?? max / 2));
  const [absent, setAbsent] = useState(String(e.cp?.absent ?? Math.min(3, e.since)));
  const show = !!e.cp || open;
  const changed = !e.cp || min !== String(e.cp.min) || absent !== String(e.cp.absent);
  return (
    <div className={`cpexam${e.cp ? " cpon2" : ""}`}>
      <div className="cpname"><span>{n}. {e.title}</span>
        {!show && <button type="button" className="exbtn cpadd" disabled={busy} onClick={() => setOpen(true)}>➕ سيطرة الإيقاف والعبور</button>}
      </div>
      {show && (
        <div className="cpbox">
          <b>🚦 {e.cp ? "سيطرة الإيقاف والعبور" : "سيطرة إيقاف وعبور جديدة"} بعد هذا الامتحان</b>
          <div className="exhint">تشمل {e.since} امتحان{e.since > 1 ? `، من «${e.from}» لحد هذا` : ""}. المجموع الكلي {max}.</div>
          {mode === "percent" ? (
            <div className="exhint">الشرط والنتائج من «📏 بالنسبة لكل السيطرات» فوق: لازم يجيب {Math.ceil((pct * max) / 100)} من {max} ({pct}%).</div>
          ) : (<>
          <div className="cprule">
            <label>أقل مجموع (من {max})<input className="exnum" inputMode="numeric" value={min} onChange={(x) => setMin(x.target.value.replace(/\D/g, ""))} /></label>
            <label>يوقف إذا غاب<input className="exnum" inputMode="numeric" value={absent} onChange={(x) => setAbsent(x.target.value.replace(/\D/g, ""))} /></label>
          </div>
          <div className="exhint">لازم يجيب {min || 0} من {max} أقل شي{Number(absent) ? `، وإذا غاب ${absent} مرات أو أكثر ينوقف` : "، والغياب وحده ما يوقف"}. 0 يعني الشرط طافي.</div>
          </>)}
          <div className="exline pdactions">
            {mode === "percent"
              ? !e.cp && <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "saveCp", exam: e.id })}>💾 حفظ السيطرة</button>
              : <button type="button" className="btn" disabled={busy || !changed} onClick={() => void call({ action: "saveCp", exam: e.id, min: min || 0, absent: absent || 0 })}>💾 حفظ السيطرة</button>}
            {e.cp ? <Confirm label="🗑 حذف السيطرة" disabled={busy} onYes={() => void call({ action: "delCp", exam: e.id })} />
              : <button type="button" className="exbtn" disabled={busy} onClick={() => setOpen(false)}>إلغاء</button>}
          </div>
          {e.cp && mode === "marks" && <Bands exam={e.id} max={max} bands={e.cp.bands} tags={tags} busy={busy} call={call} />}
        </div>
      )}
      {accel && <AccelBox exam={e.id} a={accel} busy={busy} call={call} />}
    </div>
  );
}

function Texts({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [student, setStudent] = useState(data.student);
  const [guardian, setGuardian] = useState(data.guardian);
  return (
    <div className="card">
      <h2>✉️ رسالة الإيقاف</h2>
      <div className="expad">
        <div className="exhint">هاي الكلمات تتبدل وحدها بمعلومات الطالب:</div>
        <div className="cptags">{data.tags.map((t) => <code key={t}>{t}</code>)}</div>
        <div className="exlabel">للطالب</div>
        <textarea className="tmtext" aria-label="رسالة الطالب" rows={9} value={student} onChange={(e) => setStudent(e.target.value)} />
        <div className="exlabel">لولي الأمر</div>
        <textarea className="tmtext" aria-label="رسالة ولي الأمر" rows={9} value={guardian} onChange={(e) => setGuardian(e.target.value)} />
        <div className="exline pdactions">
          <button type="button" className="btn" disabled={busy || !student.trim() || !guardian.trim() || (student === data.student && guardian === data.guardian)} onClick={() => void call({ action: "saveTexts", student, guardian })}>💾 حفظ الرسائل</button>
          <Confirm label="↩️ رجعها للأصلية" disabled={busy} onYes={() => void call({ action: "resetTexts" })} />
        </div>
      </div>
    </div>
  );
}

/** صورة تختار ملف وتعرضه قبل الحفظ */
function PicturePick({ url, file, setFile, drop, setDrop }: { url: string; file: File | null; setFile: (f: File | null) => void; drop: boolean; setDrop: (d: boolean) => void }) {
  const [preview, setPreview] = useState("");
  const shown = file ? preview : drop ? "" : url;
  return (
    <div className="cppic">
      {shown ? <img src={shown} alt="الشخصية" /> : <div className="exhint">ماكو شخصية</div>}
      <div className="exline">
        <label className="exbtn">🖼 {shown ? "بدل الشخصية" : "اختار شخصية"}<input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; if (f) { setFile(f); setDrop(false); setPreview(URL.createObjectURL(f)); } }} /></label>
        {shown && <button type="button" className="exbtn" onClick={() => { setFile(null); setDrop(true); }}>🗑 شيلها</button>}
      </div>
    </div>
  );
}

/** شخصية الإيقاف: مثل شرطي مرور يكول «أوگف» */
function StopPicture({ url, bubble, busy, call }: { url: string; bubble: string; busy: boolean; call: Call }) {
  const [words, setWords] = useState(bubble);
  const [file, setFile] = useState<File | null>(null);
  const [drop, setDrop] = useState(false);
  function save() {
    const f = new FormData();
    f.set("action", "stopImage");
    if (file) f.set("file", file); else f.set("dropImage", "1");
    void call(f).then((r) => { if (r) { setFile(null); setDrop(false); } });
  }
  return (
    <div className="card">
      <h2>⛔ شخصية الإيقاف</h2>
      <div className="expad">
        <div className="exhint">توصل للطالب ويا رسالة الإيقاف بالبوت، وتومض بصفحة امتحاناته. ولي أمره توصله الرسالة بدون صورة. مثلاً إنت لابس مرور وتكول «أوگف أوگف».</div>
        <PicturePick url={url} file={file} setFile={setFile} drop={drop} setDrop={setDrop} />
        <button type="button" className="btn adsmallbtn" disabled={busy || (!file && !drop)} onClick={save}>💾 حفظ الصورة</button>
        <div className="exlabel">✍️ الكتابة اللي تطلع بالفقاعة على الصورة</div>
        <div className="exhint">حط الصورة بدون كتابة، وخلي فوك يمينها مكان فاضي، لأن الفقاعة تطلع هناك. أكثر شي 220 حرف. تگدر تكتب {"{الاسم}"} ويتبدل باسم الطالب.</div>
        <textarea className="tmtext" aria-label="كتابة الفقاعة" rows={3} maxLength={220} value={words} onChange={(e) => setWords(e.target.value)} />
        <button type="button" className="btn adsmallbtn" disabled={busy || words === bubble} onClick={() => void call({ action: "stopBubble", text: words })}>💾 حفظ الكتابة</button>
        {url && words.trim() && <><div className="exlabel">شكلها عند الطالب</div><div className="cpbubw"><img src={url} alt="شخصية الإيقاف" style={{ maxHeight: 340 }} /><div className="cpbub">{words}</div></div></>}
      </div>
    </div>
  );
}

/** نتائج اللي عبر هاي السيطرة: من درجة لدرجة، رسالة وشخصية */
function Bands({ exam, max, bands, tags, busy, call }: { exam: number | "pct"; max: number; bands: Band[]; tags: string[]; busy: boolean; call: Call }) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="cpbands">
      <b>🏅 نتيجة اللي يعبر {exam === "pct" ? "(بالنسبة)" : `(من ${max})`}</b>
      <div className="exhint">{exam === "pct" ? "حط نسب «من» و«إلى»، تنطبق على كل السيطرات." : "حط درجات «من» و«إلى»."} اللي يعبر توصله رسالة الدرجة اللي جابها وشخصيتها، وتومض بصفحة امتحاناته. ولي أمره توصله الرسالة بدون صورة.</div>
      <div className="cptags">{tags.map((t) => <code key={t}>{t}</code>)}</div>
      {bands.map((b) => <BandRow key={`${b.id}|${b.from}|${b.to}|${b.text}|${b.pics.map((p) => p.ref).join()}`} exam={exam} max={max} b={b} busy={busy} call={call} />)}
      {adding ? <BandRow exam={exam} max={max} b={null} busy={busy} call={call} done={() => setAdding(false)} />
        : <button type="button" className="exbtn adtop" disabled={busy} onClick={() => setAdding(true)}>➕ إضافة نتيجة</button>}
    </div>
  );
}

function BandRow({ exam, max, b, busy, call, done }: { exam: number | "pct"; max: number; b: Band | null; busy: boolean; call: Call; done?: () => void }) {
  const [from, setFrom] = useState(String(b?.from ?? Math.round(max * 0.9)));
  const [to, setTo] = useState(String(b?.to ?? max));
  const [text, setText] = useState(b?.text ?? (exam === "pct" ? "🌹 عاشت إيدك يا {الاسم}! عبرت سيطرة {الفصل} بنسبة {النسبة}" : "🌹 عاشت إيدك يا {الاسم}! عبرت سيطرة {الفصل} بدرجة {الدرجة} من {الكلي}"));
  const unit = exam === "pct" ? "%" : "درجة";
  const [added, setAdded] = useState<{ file: File; url: string }[]>([]);
  const [drop, setDrop] = useState<string[]>([]);
  const kept = (b?.pics ?? []).filter((p) => !drop.includes(p.ref));
  function save() {
    const f = new FormData();
    f.set("action", "saveBand"); f.set("exam", String(exam)); f.set("id", b?.id ?? ""); f.set("from", from); f.set("to", to); f.set("text", text); f.set("drop", drop.join(","));
    for (const a of added) f.append("file", a.file);
    void call(f).then((r) => { if (r) { setAdded([]); setDrop([]); done?.(); } });
  }
  return (
    <div className="cpbox adtop">
      <div className="cprule">
        <label>من {unit}<input className="exnum" inputMode="numeric" value={from} onChange={(x) => setFrom(x.target.value.replace(/\D/g, ""))} /></label>
        <label>إلى {unit}<input className="exnum" inputMode="numeric" value={to} onChange={(x) => setTo(x.target.value.replace(/\D/g, ""))} /></label>
      </div>
      <textarea className="tmtext" aria-label="رسالة هاي النتيجة" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="exhint">الكتابة فوك تطلع بفقاعة على الصورة (لحد 220 حرف، خلي فوك يمين الصورة فاضي). كل مرة يوصل للطالب صورة ما شافها قبل. ولي الأمر توصله الكتابة بس.</div>
      <div className="cppics">
        {kept.map((p) => <div key={p.ref}><img src={p.url} alt="شخصية" /><button type="button" className="exbtn" onClick={() => setDrop([...drop, p.ref])}>🗑</button></div>)}
        {added.map((a, i) => <div key={a.url}><img src={a.url} alt="شخصية جديدة" /><button type="button" className="exbtn" onClick={() => setAdded(added.filter((_, j) => j !== i))}>🗑</button></div>)}
      </div>
      <label className="exbtn">🖼 أضف صور<input type="file" multiple accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const l = [...(e.target.files ?? [])]; e.target.value = ""; setAdded([...added, ...l.map((file) => ({ file, url: URL.createObjectURL(file) }))]); }} /></label>
      <div className="exline pdactions">
        <button type="button" className="btn" disabled={busy || !from || !to || !text.trim()} onClick={save}>💾 حفظ</button>
        {b ? <Confirm label="🗑 حذف" disabled={busy} onYes={() => void call({ action: "delBand", exam, id: b.id })} />
          : <button type="button" className="exbtn" disabled={busy} onClick={() => done?.()}>إلغاء</button>}
      </div>
    </div>
  );
}

/** الطريقة: نسبة وحدة لكل السيطرات، لو كل سيطرة بدرجاتها */
function ModeCard({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [min, setMin] = useState(String(data.pct.min));
  const [absent, setAbsent] = useState(String(data.pct.absent));
  const changed = min !== String(data.pct.min) || absent !== String(data.pct.absent);
  return (
    <div className="card">
      <h2>⚙️ طريقة السيطرة</h2>
      <div className="expad">
        <div className="seg">
          <button type="button" className={data.mode === "percent" ? "on" : ""} disabled={busy} onClick={() => void call({ action: "saveMode", mode: "percent" })}>📏 بالنسبة لكل السيطرات</button>
          <button type="button" className={data.mode === "marks" ? "on" : ""} disabled={busy} onClick={() => void call({ action: "saveMode", mode: "marks" })}>🔢 بالدرجات لكل سيطرة</button>
        </div>
        {data.mode === "marks" ? (
          <div className="exhint adtop">كل سيطرة إلها أقل مجموع وغياب ونتائج بالدرجات، تحطهن تحت السيطرة بالفصل.</div>
        ) : (
          <>
            <div className="exhint adtop">نسبة وحدة لكل السيطرات. إنت بس تحط مكان السيطرة بالفصل، والشرط والنتائج من هنا.</div>
            <div className="cprule">
              <label>أقل نسبة يعبر بيها %<input className="exnum" inputMode="numeric" value={min} onChange={(x) => setMin(x.target.value.replace(/\D/g, ""))} /></label>
              <label>يوقف إذا غاب<input className="exnum" inputMode="numeric" value={absent} onChange={(x) => setAbsent(x.target.value.replace(/\D/g, ""))} /></label>
            </div>
            <div className="exhint">مثلاً 50%: سيطرة من 300 لازم يجيب 150، ومن 700 لازم 350. الغياب: 0 يعني طافي.</div>
            <button type="button" className="btn adsmallbtn" disabled={busy || !changed} onClick={() => void call({ action: "savePct", min: min || 0, absent: absent || 0 })}>💾 حفظ</button>
            <Bands exam="pct" max={100} bands={data.pct.bands} tags={data.bandTags} busy={busy} call={call} />
          </>
        )}
      </div>
    </div>
  );
}

/** 🎁 خصم التفوق: اللي يجيب النسبة المطلوبة بسيطرة ياخذ خصم على طلبه الجاي (طلبه 2026-12-01) */
function ScoreDisc({ s, busy, call }: { s: { on: boolean; pct: number; min: number }; busy: boolean; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [on, setOn] = useState(s.on);
  const [min, setMin] = useState(String(s.min));
  const [pct, setPct] = useState(String(s.pct));
  const same = on === s.on && min === String(s.min) && pct === String(s.pct);
  return (
    <div className="card expad adtop">
      <div className="exlabel">🎁 خصم التفوق</div>
      <div className="exhint">اللي يجيب بسيطرة النسبة المطلوبة أو أكثر، ياخذ خصم على طلبه الجاي من المتجر، وحده بدون كود، مرة وحدة. على المحاضرات والامتحانات بس: الملازم والتوصيل بدون خصم. توصله رسالة، ولولي أمره.</div>
      <label className="adtop" style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> شغال</label>
      <div className="exline adtop">
        <label>النسبة المطلوبة بالسيطرة %<input className="exnum ltr" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} /></label>
        <label>الخصم %<input className="exnum ltr" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value)} /></label>
      </div>
      <button type="button" className="btn adtop" disabled={busy || same} onClick={() => void call({ action: "scoreDisc", on, min: Number(min), pct: Number(pct) })}>💾 حفظ</button>
    </div>
  );
}

/** 🚀 التسريع: المسرّعين هسه واللي طلعوا. الشرط نفسه ينحط جوه الامتحان اللي تختاره، مثل السيطرة العادية */
function AccelCard({ a, busy, call }: { a: Accel; busy: boolean; call: Call }) {
  const n = Object.values(a.exams).filter((x) => x.min !== null).length;
  return (
    <div className="card">
      <h2>🚀 التسريع ({n} سيطرة)</h2>
      <div className="expad">
        <div className="exhint">
          المسرّع: طالب جدول خاص يمتحن قبل تاريخ مكانه (قبل الطلاب). سيطرة التسريع مثل السيطرة العادية: من «🛤 مساري والسيطرة» على بطاقة أي امتحان، لو من هنا: افتح الفصل جوه، وتحت أي امتحان اضغط «🚀 سيطرة تسريع» واكتب أقل مجموع.
          تحسب الامتحانات من بعد سيطرة التسريع اللي قبلها لحد هذا الامتحان. باقي له امتحان واحد ومجموعه ما وصل: توصله هو بس «انتبه» بالدرجة اللي لازم يجيبها.
          خلصن وما وصل: يطلع من التسريع ويصير ويا الطلاب إجباري. الغياب ينحسب صفر.
        </div>
        <b>🚀 المسرّعين هسه ({a.fast.length})</b>
        {!a.fast.length && <div className="exhint">ماكو طالب عليه سيطرة تسريع هسه.</div>}
        {a.fast.map((f) => <div key={f.uid} className="adsale">{f.name}<small>{f.cp ? `بعد «${f.cp.title}»: مجموعه ${f.cp.sum} بـ${f.cp.done} من ${f.cp.of} امتحانات، والمطلوب ${f.cp.min} من ${f.cp.max}` : "عبر كل سيطراته"}</small></div>)}
        <b>⛔ طلعوا من التسريع ({a.outs.length})</b>
        {!a.outs.length && <div className="exhint">ماكو أحد.</div>}
        {a.outs.map((o) => (
          <div key={o.uid} className="cpstop">
            <b>{o.name}</b>
            <div className="exhint">من {o.at.slice(0, 16)}: {o.why}</div>
            <div className="exhint">الاستثناء يحسب هاي السيطرة معبورة، ويرجع جدوله الخاص ويكمل من مكانه.</div>
            <div className="exline"><Confirm label="↩️ رجعه للتسريع (استثناء)" disabled={busy} onYes={() => void call({ action: "accelBack", id: o.uid })} /></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 🚀 سيطرة تسريع جوه الامتحان: أقل مجموع من (عدد امتحاناتها × 100) */
function AccelBox({ exam, a, busy, call }: { exam: number; a: { count: number; from: string; min: number | null }; busy: boolean; call: Call }) {
  const [open, setOpen] = useState(false);
  const max = a.count * 100;
  const [min, setMin] = useState(a.min ? String(a.min) : "");
  if (a.min === null && !open) return <div className="exline"><button type="button" className="exbtn cpadd" disabled={busy} onClick={() => setOpen(true)}>🚀 سيطرة تسريع</button></div>;
  return (
    <div className="cpbox">
      <b>🚀 {a.min !== null ? "سيطرة تسريع" : "سيطرة تسريع جديدة"} بعد هذا الامتحان</b>
      <div className="exhint">تشمل {a.count} امتحان{a.count > 1 ? `، من «${a.from}» لحد هذا` : ""}. المجموع الكلي {max}. شگد لازم يجيب المسرّع حتى يعبر؟</div>
      <div className="cprule">
        <label>أقل مجموع (من {max})<input className="exnum" inputMode="numeric" value={min} onChange={(x) => setMin(x.target.value.replace(/\D/g, ""))} /></label>
      </div>
      {!!Number(min) && <div className="exhint">لازم يجيب {min} من {max}. إذا ما وصل يطلع من التسريع ويصير ويا الطلاب.</div>}
      <div className="exline pdactions">
        <button type="button" className="btn" disabled={busy || !Number(min) || Number(min) > max || min === String(a.min ?? "")} onClick={() => void call({ action: "accelSave", exam, min })}>💾 حفظ سيطرة التسريع</button>
        {a.min !== null ? <Confirm label="🗑 حذف سيطرة التسريع" disabled={busy} onYes={() => void call({ action: "accelDel", exam })} />
          : <button type="button" className="exbtn" disabled={busy} onClick={() => setOpen(false)}>إلغاء</button>}
      </div>
    </div>
  );
}
