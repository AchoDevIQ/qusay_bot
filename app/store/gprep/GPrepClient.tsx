"use client";
// 🗺 خريطة الامتحان للمصحح (طلبه 2026-12-01): لكل امتحان جدول مثل «ملخص الفترات والنسخ»: المركز، الفترة، النسخة،
// بدون أعداد. يدوس النسخة فتطلع أسئلتها وجوابها النموذجي. الفئة «الحالي» تشوف الامتحان اللي بدا، و«الحالي والجاي» تشوف الجاي هم
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type Row = { center: string; day: string; dayName: string; from: string; to: string; version: number; model: string };
type Map = { exam: number; which: "now" | "next"; title: string; chapter: string; rows: Row[] };
type Ver = { id: number; model: string; title: string; pages: string[]; answer: string | null };
type Data = { level: number; maps: Map[]; versions: Ver[]; fileToken: string; notice?: string };

const clock = (t: string) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "ص" : "م"}`; };

export default function GPrepClient() {
  const { data, error, busy } = useAdminApi<Data>("/api/gprep", "🗺 خريطة الامتحان");
  const [open, setOpen] = useState<number | null>(null);
  const file = (ref: string) => `/api/grade/file?t=${encodeURIComponent(data?.fileToken ?? "")}&ref=${encodeURIComponent(ref)}`;
  const ver = data?.versions.find((v) => v.id === open);
  return (
    <>
      <AdminHeader title="🗺 خريطة الامتحان" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && <div className="card expad"><div className="exhint">لكل مركز وفترة شنو النسخة اللي يمتحنون بيها. دوس النسخة حتى تشوف أسئلتها وجوابها النموذجي. {data.level >= 2 ? "تشوف الامتحان الحالي والجاي بعده." : "تشوف الامتحان الحالي بس."} هاي الصفحة سرية: لا تطلع منها شي للطلاب.</div></div>}
        {data && !data.maps.length && <div className="empty">ماكو امتحان شغال هسه.</div>}
        {data?.maps.map((m) => (
          <div key={m.exam} className="card expad adtop">
            <div className="exlabel">{m.which === "now" ? "🟢 الامتحان الحالي" : "⏭ الامتحان الجاي"}: {m.title} <small>· {m.chapter}</small></div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
                <thead><tr style={{ opacity: 0.7, fontSize: 14 }}><th style={TH}>المركز</th><th style={TH}>الفترة</th><th style={TH}>النسخة</th></tr></thead>
                <tbody>
                  {m.rows.map((r, i) => (
                    <tr key={i} style={{ borderTop: "1px solid rgba(255,255,255,.1)" }}>
                      <td style={TD}>{r.center}</td>
                      <td style={TD}>{r.dayName} — {clock(r.from)} – {clock(r.to)}</td>
                      <td style={TD}><button type="button" className={open === r.version ? "btn" : "exbtn"} style={{ width: "auto", minWidth: 48 }} disabled={busy} onClick={() => setOpen(open === r.version ? null : r.version)}>{r.model}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
const TH = { textAlign: "start" as const, padding: "6px 8px", fontWeight: 600 };
const TD = { padding: "8px", verticalAlign: "middle" as const };
