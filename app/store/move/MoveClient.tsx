"use client";
// 🔁 نقل الطلاب (2026-12-04): تدور على طالب لوحة 1 (التطبيق القديم)، تشوف فصوله المشتراة ووين واصل بالامتحانات،
// تختار لكل فصل لحد أي امتحان تنفتح محاضراته، و«🔁 انقله». تلفونه ينتقل وحده من يفتح التطبيق
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Found = { fu: string; name: string; phone: string; province: string; serial: number | null; moved: boolean };
type Ch = { n: number; label: string; lec: boolean; exam: boolean; exams: { id: number; title: string }[]; taken: { title: string; total: number | null; at: string; matched: boolean }[]; suggest: number };
type Detail = { fu: string; name: string; phone: string; province: string; lang: string; chapters: Ch[]; moved: boolean; movedAt: string; opens: Record<string, number> | null };
type Data = { notice: string; tgForce?: boolean; newOn?: boolean; newCount?: number; moved: { fu: string; name: string; at: string; back: string; here?: boolean; tg?: boolean }[]; found?: Found[]; detail?: Detail };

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
              <h2>🆕 الطلاب الجدد على لوحتنا</h2>
              <div className="expad exhint">من يشتغل: كل طالب يسجل جديد من التطبيق ينسجل بلوحتنا (لوحة 2)، مو بلوحة 1، وتلفونه ينتقل وحده لإصدار التجريب. الطالب القديم المسجل بلوحة 1 ما ينلمس. <b>شغّله بعد ما صديقك ينشر نسخة التطبيق الرسمية الجديدة.</b>{data.newCount ? ` انسجل بيها لحد هسه: ${data.newCount} طالب.` : ""}</div>
              <label className="adcheck">
                <input type="checkbox" checked={!!data.newOn} disabled={busy} onChange={() => void call({ action: "newToStaging", on: !data.newOn })} />
                <span>{data.newOn ? "🟢 شغّال: الطالب الجديد ينسجل بلوحتنا" : "⚪ مطفي: الطالب الجديد ينسجل بلوحة 1 مثل قبل"}</span>
              </label>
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
              {!!data.moved.length && <div className="expad exhint">«🔑 رمز دخوله»: إذا التطبيق طلب منه كلمة مرور (تلفونه بعده على التطبيق القديم وطالع من حسابه)، تنطيه هذا الرمز يكتبه مرة وحدة، وبعدها تلفونه ينتقل وحده ويدخل برقمه بس. «↩️ رجّعه للوحة 1» يرجع تلفونه للتطبيق القديم، ويشيله من لوحتنا كله: معلوماته وجدوله وامتحاناته عدنا وولي أمره ورسائله. بعدها تگدر تنقله من جديد كأنه أول مرة. حسابه بالتطبيق القديم ما ينلمس.</div>}
              <table className="extable"><tbody>
                {data.moved.map((m) => (
                  <tr key={m.fu}>
                    <td><b>{m.name}</b>{m.back ? <small className="pdmode">↩️ رجع {m.back.slice(0, 10)}</small> : null}{!m.back ? <small className="pdmode">{m.tg ? "✈️ ربط التليگرام" : "✈️ ما ربط بعد"}</small> : null}</td>
                    <td className="p"><small>{m.at.slice(0, 16)}</small></td>
                    <td>
                      {!m.back && <button type="button" className="exbtn adsmall" disabled={busy} onClick={() => void open(m.fu)}>✏️ امتحان بدايته</button>}
                      {!m.back && <button type="button" className="exbtn adsmall" disabled={busy} onClick={() => void call({ action: "pw", fu: m.fu })}>🔑 رمز دخوله</button>}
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
  // الاقتراح (أول نقل): أول فصل ما خالصه يبدي من الامتحان المقترح، اللي قبله مفتوحات كلها، واللي بعده من أولها
  const [opens, setOpens] = useState<Record<string, number>>(() => {
    if (saved) return Object.fromEntries(d.chapters.map((c) => [c.label, saved[c.label] ?? 0]));
    const ord = [...d.chapters].sort((a, b) => a.n - b.n), k = ord.findIndex((c) => c.suggest !== -1);
    return Object.fromEntries(ord.map((c, i) => [c.label, k < 0 || i < k ? -1 : i === k ? c.suggest : 0]));
  });
  const changed = !!saved && d.chapters.some((c) => (opens[c.label] ?? 0) !== (saved[c.label] ?? 0));
  // 📋 قائمة وحدة بكل الامتحانات من أول المنهج لآخره بالترتيب، وتأشر من مكان واحد (طلب قصي العميري 2026-12-08:
  //    «تطلع لي كل الامتحانات من الطول للطول سوا… وانا اشر من هذا الامتحان»). الفصول اللي قبله تنفتح كلها،
  //    وفصله يبدي من هذا الامتحان، والفصول اللي بعده تبدي من أولها
  const order = [...d.chapters].sort((a, b) => a.n - b.n);
  const pick = (() => {
    const i = order.findIndex((c) => (opens[c.label] ?? 0) !== -1);
    return i < 0 ? "all" : `${order[i].label}|${opens[order[i].label] ?? 0}`;
  })();
  const choose = (v: string) => {
    if (v === "all") { setOpens(Object.fromEntries(order.map((c) => [c.label, -1]))); return; }
    const [label, id] = v.split("|"), k = order.findIndex((c) => c.label === label);
    setOpens(Object.fromEntries(order.map((c, i) => [c.label, i < k ? -1 : i === k ? Number(id) : 0])));
  };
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
        </div>
      ))}
      {!!order.length && (
        <div className="cpbox expad adtop">
          <label><b>يبدي امتحاناته من:</b> (كل اللي قبله تنفتح محاضراته)</label>
          <select aria-label="يبدي من أي امتحان" value={pick} onChange={(e) => choose(e.target.value)}>
            {order.map((c) => (
              <optgroup key={c.label} label={c.label}>
                <option value={`${c.label}|0`}>أول {c.label}</option>
                {c.exams.map((e) => <option key={e.id} value={`${c.label}|${e.id}`}>{e.title}</option>)}
              </optgroup>
            ))}
            <option value="all">خلّص كل الفصول (كل المحاضرات مفتوحة، وبلا امتحانات)</option>
          </select>
        </div>
      )}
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
