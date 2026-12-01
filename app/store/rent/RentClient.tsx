"use client";
// المراكز (المعاهد): كل معهد إله مستلمين للتقارير، تليگرام واحد أو أكثر وواتساب واحد أو أكثر (طلبه 2026-12-01).
// 📋 اليومي يوصل وحده من يخلص آخر جروب، بي الحاضرين بس. 📊 الشهري يوصل وحده يوم 1 بالشهر.
// وبالشهر: كل طالب امتحن ولو مرة × سعر المعهد، ومن تدفع ينسجل الاستلام باليوم والساعة
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";

type Manager = { id: number; name: string };
type Center = { id: number; name: string; managers: Manager[]; wa: string[]; price: number; students: number; boys: number; girls: number; amount: number; paid: { id: number; students: number; amount: number; created: string }[] };
type Wa = { ready: boolean; phoneId: string; template: string; lang: string; hasToken: boolean };
type Data = { month: string; months: string[]; centers: Center[]; wa: Wa; notice: string; link?: string; linkFor?: number };
type Call = (b: Record<string, unknown>) => Promise<Data | null>;
const fmt = (n: number) => n.toLocaleString("en-US");

export default function RentClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/rent", "🏢 المراكز: الحضور والإيجار");
  return (
    <>
      <AdminHeader title="🏢 المراكز: الحضور والإيجار" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {data && (
          <>
            <div className="exhint tmhint">
              📋 <b>التقرير اليومي</b> يوصل وحده لمستلمين كل معهد من يخلص آخر جروب باليوم (وقته + مدة الامتحان)، وبي الحاضرين بس.
              📊 <b>التقرير الشهري</b> يوصل وحده يوم 1 بكل شهر الساعة 9 الصبح: كل طالب امتحن بالمعهد ولو مرة وحدة.
              كل ما يوصل تقرير، يوصلك إشعار «✅ وصل» ويا الملف.
            </div>
            <WaCard wa={data.wa} busy={busy} call={call} month={data.month} />
            <div className="seg wrap2">
              {data.months.map((m) => <button type="button" key={m} className={m === data.month ? "on" : ""} disabled={busy} onClick={() => void call({ action: "list", month: m })}>{m}</button>)}
            </div>
            {!data.centers.length && <div className="empty">ماكو مراكز.</div>}
            {data.centers.map((c) => <CenterCard key={`${c.id}|${c.managers.map((x) => x.id).join()}|${c.wa.join()}|${c.price}|${data.month}`} c={c} month={data.month} busy={busy} call={call} waReady={data.wa.ready} link={data.linkFor === c.id ? data.link : undefined} />)}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function CenterCard({ c, month, busy, call, waReady, link }: { c: Center; month: string; busy: boolean; call: Call; waReady: boolean; link?: string }) {
  const [managers, setManagers] = useState(c.managers.map((x) => x.id).join(" "));
  const [wa, setWa] = useState(c.wa.join(" "));
  const [price, setPrice] = useState(String(c.price));
  const [copied, setCopied] = useState(false);
  const changed = managers.trim() !== c.managers.map((x) => x.id).join(" ") || wa.trim() !== c.wa.join(" ") || price !== String(c.price);
  const who = [c.managers.length ? `${c.managers.length} تليگرام` : "", c.wa.length ? `${c.wa.length} واتساب` : ""].filter(Boolean).join(" · ") || "ماكو مستلمين";
  return (
    <div className="card">
      <h2>🏫 {c.name}</h2>
      <div className="expad">
        <div className="adstats adstats2">
          <div><b>{c.students}</b>طالب امتحن بالشهر</div>
          <div><b>{c.boys} · {c.girls}</b>بنين · بنات</div>
          <div><b>{fmt(c.price)}</b>سعر الطالب</div>
          <div><b>{fmt(c.amount)}</b>المبلغ (دينار)</div>
        </div>
        <div className="atrow">
          <button type="button" className="exbtn" disabled={busy || !c.students} onClick={() => void call({ action: "report", center: c.id, month })}>📄 دز التقرير الشهري هسه</button>
          {c.students > 0 && c.price > 0 && <Confirm label={`💵 دفع ${fmt(c.amount)} وتسجيل الاستلام`} disabled={busy} onYes={() => void call({ action: "pay", center: c.id, month })} />}
        </div>
        {!!c.paid.length && <div className="exhint adtop">{c.paid.map((p) => `✅ اندفع ${fmt(p.amount)} عن ${p.students} طالب، ${p.created.slice(0, 10)} الساعة ${p.created.slice(11, 16)}`).join(" · ")}</div>}
        <details className="sttopics adtop" open={!!link}>
          <summary>📨 مستلمين التقارير والسعر ({who})</summary>
          <div className="exlabel">✈️ تليگرام</div>
          {c.managers.length > 0 && <div className="exhint">{c.managers.map((m) => m.name ? `${m.name} (${m.id})` : String(m.id)).join(" · ")}</div>}
          <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "link", center: c.id, month })}>🔗 رابط ربط موظف بالتليگرام</button>
          {link && (
            <div className="exhint">
              دز هذا الرابط لموظف المعهد. يفتحه بالتليگرام ويدوس Start، فينضاف وحده (الرابط لمرة وحدة، 3 أيام):
              <div className="ltr adtop"><code>{link}</code></div>
              <button type="button" className={`exbtn${copied ? " on" : ""}`} onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }); }}>{copied ? "✅ انتسخ" : "📋 انسخ الرابط"}</button>
            </div>
          )}
          <label className="stfield">أو اكتب أرقام حساباتهم (إذا أكثر من واحد افصل بمسافة)
            <input className="ltr" inputMode="numeric" value={managers} onChange={(e) => setManagers(e.target.value.replace(/[^\d\s,]/g, ""))} />
          </label>
          <div className="exlabel">🟢 واتساب</div>
          <label className="stfield">أرقام الواتساب (07xxxxxxxxx، إذا أكثر من واحد افصل بمسافة)
            <input className="ltr" inputMode="tel" value={wa} onChange={(e) => setWa(e.target.value.replace(/[^\d\s,+]/g, ""))} />
          </label>
          {!waReady && !!wa.trim() && <div className="exhint">⚠️ الواتساب بعده مو مربوط (فوك الصفحة «🟢 ربط الواتساب»)، فلحد ما تربطه التقارير توصل للتليگرام بس.</div>}
          <label className="stfield">سعر الطالب بالشهر (دينار)
            <input className="ltr" type="number" inputMode="numeric" min={0} value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <button type="button" className="btn adsmallbtn" disabled={busy || !changed} onClick={() => void call({ action: "save", center: c.id, managers, wa, price: Number(price) || 0, month })}>💾 حفظ</button>
        </details>
      </div>
    </div>
  );
}

/** 🟢 ربط الواتساب الرسمي (مرة وحدة): رقم الهاتف من ميتا، والرمز، واسم القالب */
function WaCard({ wa, busy, call, month }: { wa: Wa; busy: boolean; call: Call; month: string }) {
  const [phoneId, setPhoneId] = useState(wa.phoneId);
  const [token, setToken] = useState("");
  const [template, setTemplate] = useState(wa.template);
  const [test, setTest] = useState("");
  return (
    <div className="card">
      <details className="sttopics" open={!wa.ready}>
        <summary>🟢 ربط الواتساب {wa.ready ? "(✅ مربوط)" : "(مو مربوط بعد)"}</summary>
        <div className="exhint">
          الواتساب يدز التقارير وحده بس من رقم واتساب رسمي (WhatsApp Business من ميتا). كل تقرير ينرسل بقالب واحد اسمه
          {" "}<code>{template || "center_report"}</code>، لازم ميتا توافق عليه أول.
        </div>
        <label className="stfield">Phone number ID (رقم الهاتف بصفحة ميتا)
          <input className="ltr" inputMode="numeric" value={phoneId} onChange={(e) => setPhoneId(e.target.value.replace(/\D/g, ""))} />
        </label>
        <label className="stfield">Access token (الرمز){wa.hasToken ? " ✅ محفوظ. اكتب واحد جديد بس إذا تريد تبدله" : ""}
          <input className="ltr" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value.trim())} />
        </label>
        <label className="stfield">اسم القالب
          <input className="ltr" value={template} onChange={(e) => setTemplate(e.target.value.trim())} />
        </label>
        <button type="button" className="btn adsmallbtn" disabled={busy} onClick={() => void call({ action: "waSave", phoneId, template, month, ...(token ? { token } : {}) }).then((d) => { if (d) setToken(""); })}>💾 حفظ الربط</button>
        {wa.ready && (
          <div className="atrow adtop">
            <input className="ltr" inputMode="tel" placeholder="07xxxxxxxxx" value={test} onChange={(e) => setTest(e.target.value)} />
            <button type="button" className="exbtn" disabled={busy || !test} onClick={() => void call({ action: "waTest", phone: test, month })}>🧪 دز تقرير تجربة</button>
          </div>
        )}
      </details>
    </div>
  );
}
