"use client";
// 📜 التعهد و🎓 الشهادات (2026-12-03): تختار الامتحانات والمكان، تطلع الطلاب ودرجاتهم، تسوي ورق تعهد للي ما عبر
// (يوصل للطالب وولي أمره، وتختار توقف المنصة لحد ما يوقّع)، وتطبع شهادات تقدير. والتعهدات المنتظرة: تمسح كيو آر الورقة لو تدوس «✅ وقّع»
import { Fragment, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";
import QrScan from "../QrScan";

type Exam = { id: number; title: string; chapter: string };
type Cell = { exam: number; title: string; date: string; total: number | null; absent: boolean; none?: boolean };
type Cand = { id: number; name: string; serial: number | null; center: string; cells: Cell[]; sum: number; avg: number; absent: number; need: boolean; pending: boolean };
type PRow = { id: number; student: number; name: string; center: string; exams: string; avg: number | null; absent: number; stop: boolean; created: string; signed: string };
type PPage = { id: number; name: string; serial: number | null; center: string; inst: string; cells: Cell[]; avg: number | null; absent: number; min: number | null; stop: boolean; created: string; qr: string };
type Cert = { name: string; serial: number | null; center: string; cells: Cell[]; avg: number; absent: number; chapter: string };
type Data = { exams: Exam[]; centers: { id: number; name: string }[]; list: PRow[]; notice?: string; cands?: Cand[]; print?: PPage[]; certs?: Cert[] };

const mark = (c: Cell) => (c.none ? "—" : c.absent ? "غائب" : c.total === null ? "ما تصحح" : String(c.total));

export default function PledgesClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/pledges", "📜 التعهد والشهادات");
  const [tab, setTab] = useState<"pledge" | "certs" | "list">("pledge");
  const [exs, setExs] = useState<number[]>([]);
  const [place, setPlace] = useState(-1);
  const [min, setMin] = useState("50");
  const [absentMin, setAbsentMin] = useState("1");
  const [cands, setCands] = useState<Cand[] | null>(null);
  const [pick, setPick] = useState<number[]>([]);
  const [onlyNeed, setOnlyNeed] = useState(true);
  const [stop, setStop] = useState(false);
  const [print, setPrint] = useState<PPage[] | null>(null);
  const [certs, setCerts] = useState<Cert[] | null>(null);
  const [scan, setScan] = useState(false);
  const [showSigned, setShowSigned] = useState(false);

  const chapters = useMemo(() => [...new Set((data?.exams ?? []).map((e) => e.chapter))], [data?.exams]);
  const toggle = (l: number[], v: number) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
  const reset = () => { setCands(null); setPick([]); };

  async function findStudents() {
    const j = await call({ action: "find", exams: exs, place, min: tab === "pledge" ? min : "", absentMin: tab === "pledge" ? absentMin : "" });
    if (!j?.cands) return;
    setCands(j.cands);
    setPick(tab === "pledge" ? j.cands.filter((c) => c.need && !c.pending).map((c) => c.id) : j.cands.map((c) => c.id));
  }
  async function create() {
    const j = await call({ action: "create", exams: exs, students: pick, stop, min, absentMin });
    if (j?.print) { setPrint(j.print); reset(); }
  }
  async function makeCerts() {
    const j = await call({ action: "certs", exams: exs, place, students: pick });
    if (j?.certs) setCerts(j.certs);
  }
  async function reprint(ids: number[]) {
    const j = await call({ action: "print", ids }, true);
    if (j?.print) setPrint(j.print);
  }

  if (print) return <PrintPledges items={print} onClose={() => setPrint(null)} />;
  if (certs) return <PrintCerts items={certs} onClose={() => setCerts(null)} />;
  const shown = (cands ?? []).filter((c) => tab !== "pledge" || !onlyNeed || c.need);
  const waiting = (data?.list ?? []).filter((p) => !p.signed);
  return (
    <>
      <AdminHeader title="📜 التعهد والشهادات" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {data && (
          <>
            <div className="seg">
              <button type="button" className={tab === "pledge" ? "on" : ""} onClick={() => { setTab("pledge"); reset(); }}>📜 ورقة تعهد</button>
              <button type="button" className={tab === "certs" ? "on" : ""} onClick={() => { setTab("certs"); reset(); }}>🎓 الشهادات</button>
              <button type="button" className={tab === "list" ? "on" : ""} onClick={() => setTab("list")}>📋 التعهدات{waiting.length ? ` (${waiting.length} تنتظر)` : ""}</button>
            </div>

            {tab !== "list" && (
              <div className="card">
                <h2>{tab === "pledge" ? "📜 منو عليه تعهد" : "🎓 شهادات التقدير"}</h2>
                <div className="form">
                  <label>الامتحانات (وحد لو أكثر)</label>
                  {chapters.map((ch) => (
                    <div key={ch}>
                      <small className="exhint">{ch}</small>
                      <div className="chips adtabs">{data.exams.filter((e) => e.chapter === ch).map((e) => <button type="button" key={e.id} className={exs.includes(e.id) ? "on" : ""} onClick={() => { setExs(toggle(exs, e.id)); reset(); }}>{e.title}</button>)}</div>
                    </div>
                  ))}
                  <label>المكان</label>
                  <select value={place} onChange={(e) => { setPlace(Number(e.target.value)); reset(); }}>
                    <option value={-1}>كل الأماكن</option>
                    <option value={0}>💻 الإلكتروني</option>
                    {data.centers.map((c) => <option key={c.id} value={c.id}>🏫 {c.name}</option>)}
                  </select>
                  {tab === "pledge" && (
                    <>
                      <label>يطلعله تعهد إذا معدله أقل من</label>
                      <input inputMode="numeric" value={min} placeholder="مثلاً 50 (فارغ = ما تنحسب الدرجة)" onChange={(e) => { setMin(e.target.value.replace(/[^\d.]/g, "")); reset(); }} />
                      <label>أو غاب بلا عذر هالعدد أو أكثر</label>
                      <input inputMode="numeric" value={absentMin} placeholder="مثلاً 1 (فارغ = ما ينحسب الغياب)" onChange={(e) => { setAbsentMin(e.target.value.replace(/\D/g, "")); reset(); }} />
                      <div className="exhint">اللي عنده امتحان تعويض بعده ما خلص لهالامتحانات ما يطلع، لأن غيابه مقصود. والمستقيل وحساب التجربة ما يطلعون.</div>
                    </>
                  )}
                  <button type="button" className="btn" disabled={busy || !exs.length} onClick={() => void findStudents()}>🔎 طلّع الطلاب</button>
                </div>
              </div>
            )}

            {tab !== "list" && cands && (
              <div className="card">
                <h2>{tab === "pledge" ? `${cands.filter((c) => c.need).length} ما عبروا من ${cands.length}` : `${cands.length} طالب`}</h2>
                <div className="exline">
                  <button type="button" className="exbtn" onClick={() => setPick(shown.map((c) => c.id))}>✔ أشّر الكل</button>
                  <button type="button" className="exbtn" onClick={() => setPick([])}>✖ شيل التأشير</button>
                  {tab === "pledge" && <button type="button" className="exbtn" onClick={() => setOnlyNeed(!onlyNeed)}>{onlyNeed ? "👀 طلّع الكل" : "📜 اللي ما عبروا بس"}</button>}
                </div>
                {!shown.length && <div className="expad exhint">ماكو طلاب.</div>}
                {!!shown.length && (
                  <div style={{ overflowX: "auto" }}>
                    <table className="extable"><tbody>
                      <tr><th></th><th>الطالب</th>{exs.map((id) => <th key={id}>{data.exams.find((e) => e.id === id)?.title}</th>)}<th>المعدل</th><th>غياب</th></tr>
                      {shown.map((c) => (
                        <tr key={c.id} className={pick.includes(c.id) ? "sel" : ""} onClick={() => setPick(toggle(pick, c.id))} style={{ cursor: "pointer" }}>
                          <td><input type="checkbox" readOnly checked={pick.includes(c.id)} /></td>
                          <td><b>{c.name}</b>{c.serial ? <small className="pdmode">#{c.serial}</small> : null}<small className="pdmode">{c.center}</small>{c.pending ? <small className="pdmode">📜 عليه تعهد</small> : null}</td>
                          {c.cells.map((x) => <td key={x.exam} className="p">{x.absent ? "❌" : mark(x)}</td>)}
                          <td className="p"><b>{c.avg}</b></td>
                          <td className="p">{c.absent || ""}</td>
                        </tr>
                      ))}
                    </tbody></table>
                  </div>
                )}
                {tab === "pledge" ? (
                  <div className="form adtop">
                    <label className="exline"><input type="checkbox" checked={stop} onChange={(e) => setStop(e.target.checked)} /> ⛔ وقّف المنصة عليهم (المحاضرات والامتحانات) لحد ما يوقّع ولي الأمر</label>
                    <button type="button" className="btn" disabled={busy || !pick.length} onClick={() => void create()}>📜 سوّي التعهد لـ{pick.length} طالب واطبعه</button>
                    <div className="exhint">يوصل للطالب ولولي أمره رسالة: يراجع المعهد بأيام امتحانه ويوقّع. وتنفتح الأوراق للطباعة.</div>
                  </div>
                ) : (
                  <button type="button" className="btn adtop" disabled={busy || !pick.length} onClick={() => void makeCerts()}>🎓 اطبع {pick.length} شهادة</button>
                )}
              </div>
            )}

            {tab === "list" && (
              <div className="card">
                <h2>📋 التعهدات</h2>
                <div className="exline">
                  <button type="button" className="exbtn" disabled={busy} onClick={() => setScan(true)}>📷 امسح ورقة التعهد</button>
                  {!!waiting.length && <button type="button" className="exbtn" disabled={busy} onClick={() => void reprint(waiting.map((p) => p.id))}>🖨 اطبع كل اللي تنتظر</button>}
                  <button type="button" className="exbtn" onClick={() => setShowSigned(!showSigned)}>{showSigned ? "⏳ اللي تنتظر بس" : "✅ طلّع الموقّعة هم"}</button>
                </div>
                <div className="exhint">ولي الأمر يوقّع بالمعهد، والمساعد يمسح كيو آر الورقة (لو بطاقة الطالب بالتطبيق). إذا الطالب موقوف بالتعهد، يرجعله كلشي.</div>
                {scan && <QrScan onClose={() => setScan(false)} onCode={(raw) => { setScan(false); void call({ action: "sign", qr: raw }); }} />}
                <table className="extable"><tbody>
                  {data.list.filter((p) => showSigned || !p.signed).map((p) => (
                    <Fragment key={p.id}>
                      <tr>
                        <td><b>{p.name}</b><small className="pdmode">{p.center}</small><small className="pdmode">{p.exams}</small></td>
                        <td className="p">{p.avg !== null ? `معدل ${p.avg}` : ""}{p.absent ? ` · غياب ${p.absent}` : ""}{p.stop ? <small className="pdmode">⛔ موقوف</small> : null}</td>
                        <td className="p"><small>{p.created.slice(0, 10)}</small></td>
                        <td>{p.signed ? <small>✅ وقّع {p.signed.slice(0, 10)}</small> : (
                          <div className="exline">
                            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "sign", student: p.student, id: p.id })}>✅ وقّع</button>
                            <button type="button" className="exbtn" disabled={busy} onClick={() => void reprint([p.id])}>🖨</button>
                          </div>
                        )}</td>
                      </tr>
                    </Fragment>
                  ))}
                </tbody></table>
                {!data.list.filter((p) => showSigned || !p.signed).length && <div className="expad exhint">ماكو تعهدات تنتظر.</div>}
              </div>
            )}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

const PAGE: React.CSSProperties = { background: "#fff", color: "#111", width: "100%", maxWidth: 794, minHeight: 1090, margin: "0 auto 16px", padding: "36px 44px", boxSizing: "border-box", direction: "rtl", fontFamily: "inherit", pageBreakAfter: "always", breakAfter: "page", position: "relative" };
const TH: React.CSSProperties = { border: "1px solid #444", padding: "6px 8px", background: "#eef1f6" };
const TD: React.CSSProperties = { border: "1px solid #444", padding: "6px 8px", textAlign: "center" };

function PrintBar({ n, what, onClose }: { n: number; what: string; onClose: () => void }) {
  return (
    <div className="noprint" style={{ position: "sticky", top: 0, zIndex: 5, background: "var(--bg, #fff)", padding: 10, display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
      <button type="button" className="btn" onClick={() => window.print()}>🖨 اطبع {n} {what}</button>
      <button type="button" className="exbtn" onClick={onClose}>✖ رجوع</button>
    </div>
  );
}

function Head({ title }: { title: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, borderBottom: "3px solid #1f2f57", paddingBottom: 12, marginBottom: 18 }}>
      <img src="/logo.png" alt="" style={{ width: 64, height: 64, objectFit: "contain" }} />
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 24, fontWeight: 800 }}>قصي العميري</div>
        <div style={{ fontSize: 15, color: "#555" }}>الرياضيات · السادس الإعدادي</div>
      </div>
      <div style={{ fontSize: 26, fontWeight: 800, color: "#1f2f57" }}>{title}</div>
    </div>
  );
}

function ExamTable({ cells }: { cells: Cell[] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15, margin: "10px 0" }}><tbody>
      <tr><th style={TH}>الامتحان</th><th style={TH}>التاريخ</th><th style={TH}>الدرجة (من 100)</th></tr>
      {cells.map((c) => <tr key={c.exam}><td style={{ ...TD, textAlign: "right" }}>{c.title}</td><td style={TD}>{c.date || "—"}</td><td style={TD}>{mark(c)}</td></tr>)}
    </tbody></table>
  );
}

/** ورقة التعهد: ورقة لكل طالب، بيها كيو آره حتى المساعد يمسحه بعد التوقيع */
function PrintPledges({ items, onClose }: { items: PPage[]; onClose: () => void }) {
  const [qrs, setQrs] = useState<Record<number, string>>({});
  useEffect(() => {
    void Promise.all(items.map(async (p) => [p.id, p.qr ? await QRCode.toDataURL(p.qr, { margin: 1, width: 220 }) : ""] as const)).then((l) => setQrs(Object.fromEntries(l)));
  }, [items]);
  return (
    <div className="prtpages">
      <PrintBar n={items.length} what="ورقة" onClose={onClose} />
      {items.map((p) => (
        <div key={p.id} className="prtpage" style={PAGE}>
          <Head title="📜 ورقة تعهد" />
          <table style={{ width: "100%", fontSize: 16, marginBottom: 8 }}><tbody>
            <tr><td><b>اسم الطالب:</b> {p.name}</td><td><b>التسلسل:</b> {p.serial ?? "—"}</td></tr>
            <tr><td><b>المكان:</b> {p.center}</td><td><b>التاريخ:</b> {p.created}</td></tr>
          </tbody></table>
          <ExamTable cells={p.cells} />
          <div style={{ fontSize: 16, margin: "8px 0 18px" }}>
            {p.avg !== null && <span><b>المعدل:</b> {p.avg} من 100{p.min !== null ? ` (المطلوب ${p.min})` : ""}</span>}
            {p.absent ? <span> · <b>غيابات بلا عذر:</b> {p.absent}</span> : null}
          </div>
          <div style={{ fontSize: 17, lineHeight: 2, border: "1px dashed #888", borderRadius: 8, padding: "12px 16px" }}>
            أتعهد أنا ولي أمر الطالب <b>{p.name}</b> بمتابعة ابني بالدراسة، والتزامه بحضور الامتحانات بمواعيدها، والتحضير إلها زين.
            وأتحمل المسؤولية إذا تكرر التقصير{p.stop ? "، وأعرف إن المنصة موقوفة عليه لحد ما أوقّع هذا التعهد" : ""}.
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
          <div style={{ position: "absolute", bottom: 40, right: 44, fontSize: 13, color: "#555" }}>{p.inst}</div>
        </div>
      ))}
    </div>
  );
}

/** شهادة التقدير: لكل طالب درجاته ومعدله، باسم قصي العميري */
function PrintCerts({ items, onClose }: { items: Cert[]; onClose: () => void }) {
  return (
    <div className="prtpages">
      <PrintBar n={items.length} what="شهادة" onClose={onClose} />
      {items.map((c, i) => (
        <div key={i} className="prtpage" style={{ ...PAGE, border: "10px double #b8902f", padding: "40px 48px" }}>
          <div style={{ textAlign: "center" }}>
            <img src="/logo.png" alt="" style={{ width: 90, height: 90, objectFit: "contain" }} />
            <div style={{ fontSize: 40, fontWeight: 800, color: "#1f2f57", margin: "8px 0" }}>🎓 شهادة تقدير</div>
            <div style={{ fontSize: 18, color: "#555" }}>تُمنح هذه الشهادة للطالب</div>
            <div style={{ fontSize: 32, fontWeight: 800, margin: "10px 0", color: "#b8902f" }}>{c.name}</div>
            <div style={{ fontSize: 16, color: "#555" }}>{c.serial ? `التسلسل ${c.serial} · ` : ""}{c.center}{c.chapter ? ` · ${c.chapter}` : ""}</div>
          </div>
          <div style={{ margin: "26px 0 10px" }}><ExamTable cells={c.cells} /></div>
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
