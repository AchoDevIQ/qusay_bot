"use client";
// 🚦 أوراق السيطرة للطباعة (2026-12-03): 📜 ورقة التعهد للموقوف (بيها كيو آره حتى المساعد يمسحها بعد توقيع ولي أمره)،
// و🎓 شهادة التقدير للي عبر السيطرة. كل ورقة بصفحة A4، و«🖨 اطبع» يطبعهن كلهن
import { useEffect, useState } from "react";
import QRCode from "qrcode";

export type Cell = { exam: number; title: string; date: string; total: number | null; absent: boolean };
export type Paper = { id: number; name: string; serial: number | null; inst: string; chapter: string; reason: string; score: number; max: number; need: number; absent: number; lectures: boolean; created: string; cells: Cell[]; qr: string };
export type Cert = { name: string; serial: number | null; center: string; chapter: string; cells: Cell[]; avg: number };

const mark = (c: Cell) => (c.absent ? "غائب" : c.total === null ? "—" : String(c.total));
const PAGE: React.CSSProperties = { background: "#fff", color: "#111", width: "100%", maxWidth: 794, minHeight: 1090, margin: "0 auto 16px", padding: "36px 44px", boxSizing: "border-box", direction: "rtl", pageBreakAfter: "always", breakAfter: "page", position: "relative" };
const TH: React.CSSProperties = { border: "1px solid #444", padding: "6px 8px", background: "#eef1f6" };
const TD: React.CSSProperties = { border: "1px solid #444", padding: "6px 8px", textAlign: "center" };

function Bar({ n, what, onClose }: { n: number; what: string; onClose: () => void }) {
  return (
    <div className="noprint" style={{ position: "sticky", top: 0, zIndex: 5, background: "var(--bg, #fff)", padding: 10, display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
      <button type="button" className="btn" onClick={() => window.print()}>🖨 اطبع {n} {what}</button>
      <button type="button" className="exbtn" onClick={onClose}>✖ رجوع</button>
    </div>
  );
}

function Exams({ cells }: { cells: Cell[] }) {
  if (!cells.length) return null;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15, margin: "10px 0" }}><tbody>
      <tr><th style={TH}>الامتحان</th><th style={TH}>التاريخ</th><th style={TH}>الدرجة (من 100)</th></tr>
      {cells.map((c) => <tr key={c.exam}><td style={{ ...TD, textAlign: "right" }}>{c.title}</td><td style={TD}>{c.date || "—"}</td><td style={TD}>{mark(c)}</td></tr>)}
    </tbody></table>
  );
}

/** 📜 ورقة التعهد: لكل موقوف ورقة */
export function PrintPapers({ items, onClose }: { items: Paper[]; onClose: () => void }) {
  const [qrs, setQrs] = useState<Record<number, string>>({});
  useEffect(() => {
    void Promise.all(items.map(async (p) => [p.id, p.qr ? await QRCode.toDataURL(p.qr, { margin: 1, width: 240 }) : ""] as const)).then((l) => setQrs(Object.fromEntries(l)));
  }, [items]);
  return (
    <div className="prtpages">
      <Bar n={items.length} what="ورقة تعهد" onClose={onClose} />
      {items.map((p) => (
        <div key={p.id} className="prtpage" style={PAGE}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, borderBottom: "3px solid #1f2f57", paddingBottom: 12, marginBottom: 18 }}>
            <img src="/logo.png" alt="" style={{ width: 64, height: 64, objectFit: "contain" }} />
            <div style={{ flex: 1, fontSize: 24, fontWeight: 800 }}>قصي العميري</div>
            <div style={{ fontSize: 26, fontWeight: 800, color: "#1f2f57" }}>📜 ورقة تعهد</div>
          </div>
          <table style={{ width: "100%", fontSize: 16, marginBottom: 8 }}><tbody>
            <tr><td><b>اسم الطالب:</b> {p.name}</td><td><b>التسلسل:</b> {p.serial ?? "—"}</td></tr>
            <tr><td><b>المعهد:</b> {p.inst}</td><td><b>تاريخ الإيقاف:</b> {p.created}</td></tr>
          </tbody></table>
          <div style={{ fontSize: 16, margin: "6px 0" }}><b>سيطرة {p.chapter}:</b> {p.reason}</div>
          <Exams cells={p.cells} />
          <div style={{ fontSize: 16, margin: "8px 0 18px" }}><b>المجموع:</b> {p.score} من {p.max}{p.need ? ` (المطلوب ${p.need})` : ""} · <b>الغيابات:</b> {p.absent}</div>
          <div style={{ fontSize: 17, lineHeight: 2, border: "1px dashed #888", borderRadius: 8, padding: "12px 16px" }}>
            أتعهد أنا ولي أمر الطالب <b>{p.name}</b> بمتابعة ابني بالدراسة، والتزامه بحضور الامتحانات بمواعيدها والتحضير إلها زين،
            وأتحمل المسؤولية إذا تكرر التقصير. وأعرف إن {p.lectures ? "الامتحانات والمحاضرات موقوفة" : "الامتحانات موقوفة"} عليه لحد ما أوقّع هذا التعهد.
          </div>
          <table style={{ width: "100%", fontSize: 16, marginTop: 34 }}><tbody>
            <tr><td style={{ paddingBottom: 30 }}><b>اسم ولي الأمر:</b> ..............................</td><td><b>صلته بالطالب:</b> ....................</td></tr>
            <tr><td style={{ paddingBottom: 30 }}><b>رقم الهاتف:</b> ..............................</td><td><b>التوقيع:</b> ....................</td></tr>
            <tr><td><b>تاريخ التوقيع:</b> ......../......../........</td><td><b>المساعد المستلم:</b> ....................</td></tr>
          </tbody></table>
          <div style={{ position: "absolute", bottom: 36, left: 44, textAlign: "center", fontSize: 12, color: "#555" }}>
            {qrs[p.id] ? <img src={qrs[p.id]} alt="" style={{ width: 120, height: 120 }} /> : null}
            <div>يمسحه المساعد بعد التوقيع</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** 🎓 شهادة التقدير: لكل طالب عبر السيطرة */
export function PrintCerts({ items, onClose }: { items: Cert[]; onClose: () => void }) {
  return (
    <div className="prtpages">
      <Bar n={items.length} what="شهادة" onClose={onClose} />
      {items.map((c, i) => (
        <div key={i} className="prtpage" style={{ ...PAGE, border: "10px double #b8902f", padding: "40px 48px" }}>
          <div style={{ textAlign: "center" }}>
            <img src="/logo.png" alt="" style={{ width: 90, height: 90, objectFit: "contain" }} />
            <div style={{ fontSize: 40, fontWeight: 800, color: "#1f2f57", margin: "8px 0" }}>🎓 شهادة تقدير</div>
            <div style={{ fontSize: 18, color: "#555" }}>تُمنح هذه الشهادة للطالب</div>
            <div style={{ fontSize: 32, fontWeight: 800, margin: "10px 0", color: "#b8902f" }}>{c.name}</div>
            <div style={{ fontSize: 16, color: "#555" }}>{c.serial ? `التسلسل ${c.serial} · ` : ""}{c.center} · {c.chapter}</div>
          </div>
          <div style={{ margin: "26px 0 10px" }}><Exams cells={c.cells} /></div>
          <div style={{ textAlign: "center", fontSize: 22, margin: "14px 0" }}><b>المعدل: {c.avg} من 100</b></div>
          <div style={{ textAlign: "center", fontSize: 17, lineHeight: 2, margin: "18px 0" }}>تقديراً لجهوده والتزامه، ونتمنى له دوام التفوق والنجاح 🌹</div>
          <div style={{ position: "absolute", bottom: 50, left: 60, textAlign: "center", fontSize: 18 }}>
            <div style={{ borderTop: "1px solid #444", paddingTop: 6, minWidth: 180 }}><b>قصي العميري</b></div>
          </div>
          <div style={{ position: "absolute", bottom: 56, right: 60, fontSize: 15, color: "#555" }}>{new Date().toISOString().slice(0, 10)}</div>
        </div>
      ))}
    </div>
  );
}
