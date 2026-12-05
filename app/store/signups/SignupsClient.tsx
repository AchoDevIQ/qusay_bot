"use client";
// تسجيلات الفصول: كم طالب سجل بكل فصل بكل يوم، ومنو هم، ورسالة جماعية أو لأفراد بالكتابة أو بالصوت
import { useEffect, useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";
import VoiceRec from "../VoiceRec";

type Student = { id: number; name: string; at: string; source: string; makeup?: boolean };
type Chapter = { chapter: string; total: number; students: Student[] };
type Buyer = { key: string; oid: number; uid: number; name: string; phone: string; phone2: string; username: string; tg: number; wa: string; wa2: string; source: string; library: boolean; at: string; activated: boolean; chapters: string[]; done: string };
type Waiting = { uid: number; name: string; phone: string; phone2: string; wa: string; tg: string; username: string; chapters: string[]; since: string; why: "none" | "late"; late: number };
type Data = { date: string; days: string[]; chapters: Chapter[]; makeup: { chapters: { chapter: string; since: string }[]; buyers: Buyer[] }; waiting?: Waiting[]; notice: string };

/** اشتروا امتحانات وما سووا جدول: كلشي مقفول عليهم لحد ما يسوونه. أرقامهم حتى نراسلهم */
function WaitingCard({ list }: { list: Waiting[] }) {
  return (
    <div className="card">
      <h2>⏳ ما سووا جدول ({list.length})</h2>
      <div className="exhint expad">اشتروا امتحانات وبعدهم ما رتبوا جدولهم، أو جدول تعويض الامتحانات اللي فاتتهم قبل ما يسجلون. كلشي مقفول عليهم، حتى المحاضرات، لحد ما يسوونه. كل يوم الساعة 10 الصبح يوصلهم تذكير، ويوصلك تنبيه بأسمائهم.</div>
      {!list.length && <div className="empty">✅ كلهم سووا جداولهم.</div>}
      {!!list.length && (
        <table className="extable"><tbody>
          {list.map((w) => (
            <tr key={w.uid}>
              <td>
                <b>{w.name}</b>
                <span className="adentag" style={{ background: w.why === "late" ? "#7a5a00" : "#8a1f1f" }}>{w.why === "late" ? `تعويض ${w.late} امتحان` : "ما رتب جدوله"}</span>
                <small className="pdmode">📘 {w.chapters.join("، ") || "—"} · من {w.since.slice(0, 10)}</small>
                <div className="exline">
                  {w.phone && <a className="exbtn" href={`tel:${w.phone}`}>📞 {w.phone}</a>}
                  {w.phone2 && <a className="exbtn" href={`tel:${w.phone2}`}>📞 ولي الأمر {w.phone2}</a>}
                  {w.wa && <a className="exbtn" href={w.wa} target="_blank" rel="noreferrer">💬 واتساب ولي الأمر</a>}
                  <a className="exbtn" href={w.tg}>✈️ {w.username ? `@${w.username}` : "تليگرامه"}</a>
                </div>
              </td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;

export default function SignupsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/signups", "📊 تسجيلات الفصول");
  // 🔁 جاي من «ينتظرون جدول تعويض» بالرئيسية: ينزل للقائمة مباشرة
  const loaded = !!data;
  useEffect(() => { if (loaded && location.hash === "#makeup") document.getElementById("makeup")?.scrollIntoView({ block: "start" }); }, [loaded]);
  const n = data?.chapters.reduce((s, c) => s + c.students.length, 0) ?? 0;
  return (
    <>
      <AdminHeader title="📊 تسجيلات الفصول" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="exhint tmhint">كل طالب ينفتحله فصل من المكتب أو بكود التوصيل ينحسب بيومه. آخر كل يوم يوصلك تقرير بالبوت.</div>
            <div className="seg wrap2">
              {data.days.map((d, i) => <button type="button" key={d} className={d === data.date ? "on" : ""} disabled={busy} onClick={() => void call({ action: "list", date: d })}>{i === 0 ? "اليوم" : i === 1 ? "البارحة" : d.slice(5)}</button>)}
            </div>
            <div className="card expad"><div className="adstats adstats2">
              <div><b>{n}</b>سجلوا بهذا اليوم</div>
              <div><b>{data.chapters.filter((c) => c.students.length).length}</b>فصل</div>
            </div></div>
            {data.waiting && <WaitingCard list={data.waiting} />}
            <Makeup d={data} busy={busy} call={call} />
            {!data.chapters.length && <div className="empty">بعد ماكو تسجيلات.</div>}
            {data.chapters.map((c) => <ChapterCard key={`${c.chapter}|${data.date}`} c={c} date={data.date} busy={busy} call={call} />)}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** الفصول التعويضية: مربع لكل فصل، وقائمة اللي اشتروا امتحاناته بعد ما صار تعويضي، حتى نتصل بيهم */
function Makeup({ d, busy, call }: { d: Data; busy: boolean; call: Call }) {
  const on = d.makeup.chapters.filter((c) => c.since);
  const waiting = d.makeup.buyers.filter((b) => !b.done), done = d.makeup.buyers.filter((b) => b.done);
  return (
    <div id="makeup" className="card">
      <h2>🔁 الفصول التعويضية</h2>
      <div className="expad">
        <div className="exhint">أشّر الفصل اللي بدينا بيه وصار للمتأخرين. من هسه كل طالب يشتري امتحاناته (امتحانات، لو محاضرات وامتحانات) يطلع هنا ويوصلك تنبيه: من المكتبة وقت البيع، ومن التوصيل ثاني يوم من تجهيز طلبه. اللي يشتري محاضرات بس ما يطلع.</div>
        {d.makeup.chapters.map((c) => (
          <label key={c.chapter} className="adcheck">
            <input type="checkbox" checked={!!c.since} disabled={busy} onChange={(e) => void call({ action: "makeup", chapter: c.chapter, on: e.target.checked, date: d.date })} />
            {" "}{c.chapter} تعويضي{c.since && <small className="pdmode"> · من {c.since.slice(0, 10)}</small>}
          </label>
        ))}
        {!!on.length && (
          <>
            <div className="exlabel adtop">📋 ينتظرون جدول تعويض ({waiting.length})</div>
            {!waiting.length && <div className="exhint">{d.makeup.buyers.length ? "✅ كلهم انسوالهم جدول." : "بعد محد سجل."}</div>}
            {!!waiting.length && <BuyerTable list={waiting} date={d.date} busy={busy} call={call} />}
            {!!done.length && (
              <details className="adtop">
                <summary className="exlabel">✅ تم: انسوالهم جدول ({done.length})</summary>
                <BuyerTable list={done} date={d.date} busy={busy} call={call} />
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** كل طالب: رقمه، واتساب، تليگرامه برقم حسابه الثابت، و«✅ تم» لمن نسوي جدوله */
function BuyerTable({ list, date, busy, call }: { list: Buyer[]; date: string; busy: boolean; call: Call }) {
  return (
    <table className="extable"><tbody>
      {list.map((b) => (
        <tr key={b.key}>
          <td>
            <b>{b.name}</b>
            {!b.library && <span className="adentag" style={{ background: b.activated ? "#0b5d3b" : "#7a5a00" }}>{b.activated ? "✅ فعّل" : "⏳ بعده ما فعّل"}</span>}
            <small className="pdmode">📘 {b.chapters.join("، ")} · {b.source} · {b.at.slice(0, 10)}{b.done ? ` · ✅ تم ${b.done.slice(0, 10)}` : ""}</small>
            <div className="exline">
              {b.phone && <a className="exbtn" href={`tel:${b.phone}`}>📞 {b.phone}</a>}
              {b.wa && <a className="exbtn" href={`https://wa.me/${b.wa}`} target="_blank" rel="noreferrer">💬 واتساب</a>}
              {b.phone2 && <a className="exbtn" href={`tel:${b.phone2}`}>📞 {b.phone2}</a>}
              {b.wa2 && <a className="exbtn" href={`https://wa.me/${b.wa2}`} target="_blank" rel="noreferrer">💬 واتساب ولي الأمر</a>}
              {/* رقم حسابه الثابت: يوصله حتى لو بدّل معرّفه */}
              {b.tg > 0 ? <a className="exbtn" href={`tg://user?id=${b.tg}`}>✈️ تليگرام{b.username ? ` @${b.username}` : ""}</a>
                : b.username ? <a className="exbtn" href={`https://t.me/${b.username}`}>✈️ @{b.username}</a> : null}
            </div>
            <div className="exline">
              {b.done
                ? <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "makeupDone", key: b.key, on: false, date })}>↩️ رجعه للي ينتظرون</button>
                : <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "makeupDone", key: b.key, on: true, date })}>✅ تم: سوينا جدوله</button>}
            </div>
          </td>
        </tr>
      ))}
    </tbody></table>
  );
}

function ChapterCard({ c, date, busy, call }: { c: Chapter; date: string; busy: boolean; call: Call }) {
  const [scope, setScope] = useState<"day" | "all" | "picked">(c.students.length ? "day" : "all");
  const [picked, setPicked] = useState<number[]>([]);
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<Blob | null>(null);
  const [recording, setRecording] = useState(false);
  const count = scope === "day" ? c.students.length : scope === "all" ? c.total : picked.length;
  async function send() {
    const f = new FormData();
    f.set("action", "send"); f.set("chapter", c.chapter); f.set("scope", scope); f.set("date", date); f.set("ids", picked.join(",")); f.set("text", text);
    if (voice) f.set("voice", voice, "voice");
    const r = await call(f);
    if (r) { setText(""); setVoice(null); setPicked([]); }
  }
  return (
    <div className="card">
      <h2>📘 {c.chapter}</h2>
      <div className="expad">
        <div className="adstats adstats2">
          <div><b>{c.students.length}</b>سجلوا بهذا اليوم</div>
          <div><b>{c.total}</b>كل طلاب الفصل</div>
        </div>
        {!!c.students.length && (
          <table className="extable adtop"><tbody>
            {c.students.map((s) => (
              <tr key={s.id}>
                <td>
                  {scope === "picked" && <input type="checkbox" aria-label={`حدد ${s.name}`} checked={picked.includes(s.id)} onChange={() => setPicked(picked.includes(s.id) ? picked.filter((x) => x !== s.id) : [...picked, s.id])} />}
                  <b> {s.name}</b>{s.makeup && <span className="adentag">🔁 تعويضي</span>}<small className="pdmode">#{s.id} · {s.source}</small>
                </td>
                <td className="adphone">{s.at}</td>
              </tr>
            ))}
          </tbody></table>
        )}
        <div className="exlabel adtop">📢 رسالة</div>
        <div className="seg wrap2">
          {c.students.length > 0 && <button type="button" className={scope === "day" ? "on" : ""} onClick={() => setScope("day")}>اللي سجلوا هذا اليوم ({c.students.length})</button>}
          <button type="button" className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>كل طلاب الفصل ({c.total})</button>
          {c.students.length > 0 && <button type="button" className={scope === "picked" ? "on" : ""} onClick={() => setScope("picked")}>أحددهم بنفسي</button>}
        </div>
        <textarea className="stfield adtop" rows={3} maxLength={1000} placeholder="اكتب الرسالة (أو سجل صوت، أو الاثنين)" value={text} onChange={(e) => setText(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        <VoiceRec value={voice} onChange={setVoice} onRecording={setRecording} btn="exbtn" label="🎙 رسالة صوتية (اختياري)" />
        <Confirm label={`📨 دز لـ ${count} طالب`} disabled={busy || recording || !count || (!text.trim() && !voice)} onYes={() => void send()} />
      </div>
    </div>
  );
}
