"use client";
// 📖 نسخ الامتحانات الجاية وأجوبتها النموذجية (طلبه 2026-12-01): لكل يوم، الامتحان والمركز، وكل وقت شنو نسخته،
// والمصحح يفتح أسئلة النسخة وجوابها النموذجي حتى يتحضر. بس للي عنده صلاحية «📖 نسخ الامتحانات الجاية»
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type Slot = { time: string; version: number; model: string };
type Group = { day: string; exam: number; title: string; chapter: string; center: string; slots: Slot[] };
type Ver = { id: number; model: string; title: string; pages: string[]; answer: string | null };
type Data = { groups: Group[]; versions: Ver[]; fileToken: string; notice?: string };

const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const dayName = (d: string) => { const t = new Date(`${d}T12:00:00Z`); return isNaN(t.getTime()) ? d : `${DAYS[t.getUTCDay()]} ${d}`; };
const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

export default function GPrepClient() {
  const { data, error, busy } = useAdminApi<Data>("/api/gprep", "📖 نسخ الامتحانات الجاية");
  const [open, setOpen] = useState<number | null>(null);
  const file = (ref: string) => `/api/grade/file?t=${encodeURIComponent(data?.fileToken ?? "")}&ref=${encodeURIComponent(ref)}`;
  const ver = data?.versions.find((v) => v.id === open);
  const days = [...new Set(data?.groups.map((g) => g.day) ?? [])];
  return (
    <>
      <AdminHeader title="📖 نسخ الامتحانات الجاية" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {data && <div className="card expad"><div className="exhint">بكل مركز: الامتحان الحالي والجاي بعده (ضمن أسبوع)، ولكل وقت شنو النسخة اللي راح يمتحنون بيها. دوس النسخة حتى تشوف أسئلتها وجوابها النموذجي وتتحضر. هاي الصفحة سرية: لا تطلع منها شي للطلاب.</div></div>}
        {data && !data.groups.length && <div className="empty">ماكو امتحانات هالأسبوع.</div>}
        {days.map((d) => (
          <div key={d} className="card expad adtop">
            <div className="exlabel">🗓 {dayName(d)}</div>
            {data!.groups.filter((g) => g.day === d).map((g, i) => (
              <div key={i} className="adtop" style={{ borderTop: i ? "1px solid rgba(255,255,255,.1)" : undefined, paddingTop: i ? 6 : 0 }}>
                <div><b>{g.title}</b> <small>· {g.chapter}</small></div>
                <div className="exhint">{g.center}</div>
                <div className="exline adtop" style={{ flexWrap: "wrap" }}>
                  {g.slots.map((s) => (
                    <button key={s.time} type="button" className={open === s.version ? "btn" : "exbtn"} style={{ width: "auto" }} disabled={busy} onClick={() => setOpen(open === s.version ? null : s.version)}>
                      {clock(s.time)} · النسخة {s.model}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ))}
        {ver && (
          <div className="card expad adtop" style={{ border: "2px solid #F6C94A" }}>
            <div className="exlabel">📄 {ver.title} · النسخة {ver.model}</div>
            {ver.answer ? <a className="btn adtop" style={{ display: "block", textAlign: "center" }} href={file(ver.answer)} target="_blank" rel="noreferrer">📘 الجواب النموذجي</a> : <div className="exhint">ما إلها جواب نموذجي مرفوع.</div>}
            <div className="exhint adtop">الأسئلة:</div>
            {ver.pages.length ? ver.pages.map((p) => <img key={p} src={file(p)} alt="صفحة الأسئلة" style={{ width: "100%", borderRadius: 8, marginTop: 6, background: "#fff" }} />) : <div className="exhint">ماكو صفحات أسئلة.</div>}
          </div>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}
