"use client";
// 🔁 نقل الطلاب (2026-12-04): تدور على طالب لوحة 1 (التطبيق القديم)، تشوف فصوله المشتراة ووين واصل بالامتحانات،
// تختار لكل فصل لحد أي امتحان تنفتح محاضراته، و«🔁 انقله». تلفونه ينتقل وحده من يفتح التطبيق
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Found = { fu: string; name: string; phone: string; province: string; serial: number | null; moved: boolean };
type Ch = { n: number; label: string; lec: boolean; exam: boolean; exams: { id: number; title: string }[]; taken: { title: string; total: number | null; at: string; matched: boolean }[]; suggest: number };
type Detail = { fu: string; name: string; phone: string; province: string; lang: string; chapters: Ch[]; moved: boolean; movedAt: string; opens: Record<string, number> | null };
type Data = { notice: string; tgForce?: boolean; moved: { fu: string; name: string; at: string; back: string; here?: boolean; tg?: boolean }[]; found?: Found[]; detail?: Detail };

export default function MoveClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/move", "🔁 نقل الطلاب");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  async function search() { const r = await call({ action: "search", q }); if (r?.found) { setFound(r.found); setDetail(null); } }
  async function open(fu: string) { const r = await call({ action: "detail", fu }); if (r?.detail) setDetail(r.detail); }
  return (
    <>
      <AdminHeader title="🔁 نقل الطلاب" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="exhint tmhint">
              تدور على طالب من لوحة 1 (التطبيق القديم مال صديقك). النقل: ينسخ معلوماته للوحتنا، فصوله المشتراة ببلاش (ما تنحسب بالفلوس)، حسابه بالبوت يبقى نفسه،
              والمحاضرات اللي قبل الامتحان اللي تختاره تنفتحله. من يفتح التطبيق ينتقل تلفونه وحده ويسجل دخول مرة وحدة بنفس رقمه وكلمته.
              <b> يشتغل بعد نشر نسخة التطبيق الجديدة.</b>
            </div>
            <div className="card">
              <h2>✈️ ربط التليگرام الإجباري</h2>
              <div className="expad exhint">
                لما يشتغل: الطالب الجديد اللي يسجل بالتطبيق، والطالب المنقول من لوحة 1، يطلعله «آخر خطوة: اربط التليگرام» وما يدخل التطبيق إلا يربط.
                يدوس «✈️ افتح التليگرام»، بالبوت يدوس «ابدأ»، ويرجع ينفتح التطبيق وحده. بعدها رسائله توصله بالتليگرام وبـ«📬 رسائلي» سوه.
                <b> التليگرام محجوب بالعراق، فاللي ما يشتغل عنده يبقى ما يدخل لحد ما يشغله.</b>
              </div>
              <div className="exadd">
                <b>{data.tgForce ? "✅ شغّال" : "⏸ مطفي"}</b>
                {data.tgForce
                  ? <Confirm label="⏸ طفّيه" disabled={busy} onYes={() => void call({ action: "tgforce", on: false })} />
                  : <Confirm label="✈️ شغّله" disabled={busy} onYes={() => void call({ action: "tgforce", on: true })} />}
              </div>
            </div>
            <div className="card">
              <h2>🔎 ابحث عن طالب</h2>
              <div className="exadd">
                <input placeholder="الاسم، لو رقم التلفون، لو التسلسل" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} />
                <button type="button" className="exbtn" disabled={busy || q.trim().length < 2} onClick={() => void search()}>🔎 ابحث</button>
              </div>
              {found && !found.length && <div className="expad exhint">ما لگيت أحد.</div>}
              {found && !!found.length && (
                <table className="extable"><tbody>
                  {found.map((f) => (
                    <tr key={f.fu} className={"exrow" + (detail?.fu === f.fu ? " sel" : "")} onClick={() => void open(f.fu)} style={{ cursor: "pointer" }}>
                      <td><b>{f.name}</b>{f.serial ? <small className="pdmode">#{f.serial}</small> : null}{f.moved ? <small className="pdmode">🔁 منقول</small> : null}</td>
                      <td className="p"><small>{f.phone}</small></td>
                      <td className="p"><small>{f.province}</small></td>
                    </tr>
                  ))}
                </tbody></table>
              )}
            </div>
            {detail && <DetailCard key={detail.fu + detail.moved + JSON.stringify(detail.opens)} d={detail} busy={busy} call={call} onDetail={setDetail}
              onMoved={(fu) => { setDetail(null); setFound((f) => (f ? f.filter((x) => x.fu !== fu) : f)); }} />}
            <div className="card">
              <h2>📋 المنقولين ({data.moved.filter((m) => !m.back).length})</h2>
              {!data.moved.length && <div className="expad exhint">بعد ما نقلت أحد.</div>}
              {!!data.moved.length && <div className="expad exhint">«↩️ رجّعه للوحة 1» يرجع تلفونه للتطبيق القديم، ويشيله من لوحتنا كله: معلوماته وجدوله وامتحاناته عدنا وولي أمره ورسائله. بعدها تگدر تنقله من جديد كأنه أول مرة. حسابه بالتطبيق القديم ما ينلمس.</div>}
              <table className="extable"><tbody>
                {data.moved.map((m) => (
                  <tr key={m.fu}>
                    <td><b>{m.name}</b>{m.back ? <small className="pdmode">↩️ رجع {m.back.slice(0, 10)}</small> : null}{!m.back ? <small className="pdmode">{m.tg ? "✈️ ربط التليگرام" : "✈️ ما ربط بعد"}</small> : null}</td>
                    <td className="p"><small>{m.at.slice(0, 16)}</small></td>
                    <td>
                      {!m.back && <button type="button" className="exbtn adsmall" disabled={busy} onClick={() => void open(m.fu)}>✏️ امتحان بدايته</button>}
                      {!m.back && <Confirm label="↩️ رجّعه للوحة 1" disabled={busy} onYes={() => void call({ action: "back", fu: m.fu }).then(() => { if (detail?.fu === m.fu) setDetail(null); })} />}
                      {m.here && <Confirm label="🧹 شيله من لوحتنا" disabled={busy} onYes={() => void call({ action: "clean", fu: m.fu })} />}
                    </td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function DetailCard({ d, busy, call, onDetail, onMoved }: { d: Detail; busy: boolean; call: (b: Record<string, unknown>) => Promise<Data | null>; onDetail: (d: Detail) => void; onMoved: (fu: string) => void }) {
  // المنقول: القائمة تبين امتحان بدايته المحفوظ، وتگدر تغيره وتحفظ
  const saved = d.opens;
  const [opens, setOpens] = useState<Record<string, number>>(Object.fromEntries(d.chapters.map((c) => [c.label, saved ? saved[c.label] ?? 0 : c.suggest])));
  const changed = !!saved && d.chapters.some((c) => c.lec && (opens[c.label] ?? 0) !== (saved[c.label] ?? 0));
  return (
    <div className="card">
      <h2>👤 {d.name}</h2>
      <div className="exhint">{d.phone} · {d.province} · منهج {d.lang}{d.moved ? ` · 🔁 منقول من ${d.movedAt.slice(0, 10)}` : ""}</div>
      {!d.chapters.length && <div className="expad exhint">ما شاري ولا فصل بالتطبيق القديم.</div>}
      {d.chapters.map((c) => (
        <div key={c.label} className="cpbox expad adtop">
          <b>{c.label}</b> <small className="pdmode">{c.lec && c.exam ? "محاضرات وامتحانات" : c.lec ? "محاضرات بس" : "امتحانات بس"}</small>
          <div className="exhint">
            {c.taken.length ? <>امتحن: {c.taken.map((t, i) => <span key={i}>{i ? "، " : ""}{t.title}{t.total !== null ? ` (${t.total})` : ""}{t.matched ? "" : " ⚠️ ما لگيته عدنا"}</span>)}</> : "ما امتحن ولا امتحان بهالفصل"}
          </div>
          {c.lec && (
            <>
              <label>يبدي امتحاناته من (والمحاضرات اللي قبله تنفتحله):</label>
              <select aria-label="لحد أي امتحان" value={opens[c.label] ?? 0} onChange={(e) => setOpens({ ...opens, [c.label]: Number(e.target.value) })}>
                <option value={0}>أول الفصل (يبدي من أول محاضرة وأول امتحان)</option>
                {c.exams.map((e) => <option key={e.id} value={e.id}>من «{e.title}»</option>)}
                <option value={-1}>خلّص الفصل (كل محاضراته مفتوحة، وبلا امتحانات)</option>
              </select>
            </>
          )}
        </div>
      ))}
      {!d.moved && (
        <div className="adtop">
          <Confirm label={`🔁 انقل ${d.name} للوحتنا`} disabled={busy || !d.chapters.length} onYes={() => void call({ action: "move", fu: d.fu, opens }).then((r) => { if (r?.detail) onMoved(d.fu); })} />
        </div>
      )}
      {d.moved && d.chapters.some((c) => c.lec) && (
        <div className="adtop">
          <div className="exhint">هذا الطالب منقول. تغير امتحان بدايته؟ اختار من القائمة فوگ واحفظ. مواعيد الامتحانات اللي تصير قبل بدايته الجديدة تنشال من جدوله، واللي امتحنه يبقى.</div>
          <Confirm label="💾 احفظ امتحان البداية" disabled={busy || !changed} onYes={() => void call({ action: "opens", fu: d.fu, opens }).then((r) => { if (r?.detail) onDetail(r.detail); })} />
        </div>
      )}
    </div>
  );
}
