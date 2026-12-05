"use client";
// 💸 المصروفات (طلبه 2026-12-03): كل الفلوس بمكان واحد. 🧾 المصاريف، 👥 أجور المساعدين والدوام، ✍️ أجور التصحيح،
// 🤖 الذكاء، 🏢 إيجار المعاهد، 📋 كل الدفع، 📊 التقرير. اللي عنده «يسجل مصروف» بس يشوف تسجيل المصروف ومصاريفه
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, pageAuth, useAdminApi } from "../adminPage";
import SpendClient from "../spend/SpendClient";
import RentClient from "../rent/RentClient";
import StaffClient from "../staff/StaffClient";

type Exp = { id: number; amount: number; cat: string; note: string; img: boolean; cash: boolean; created: string; by?: string };
type Pay = { at: string; kind: string; icon: string; what: string; amount: number; by?: string };
type Line = { key: string; label: string; amount: number };
type Report = { channels: (Line & { note: string })[]; kinds: Line[]; booklets: { income: number; printing: number; profit: number }; outgo: Line[]; totalIn: number; totalOut: number; net: number; waiting: { n: number; amount: number }; start?: string };
type Cfg = { kind: "none" | "monthly" | "hourly"; rate: number; perOrder: number; perMakeup: number; from: string };
type Shift = { day?: string; start: string; end: string; hours: number | null; counted: number | null; note?: string };
type Wage = { id: number; name: string; perms: string[]; cfg: Cfg; due: { since: string; hours: number; missed: number; days: number; months: number; orders: number; makeups: number; base: number; total: number }; today: Shift[]; shifts: Shift[]; archive: { id: number; amount: number; created: string; report: string }[] };
type Data = { notice: string; owner: boolean; full: boolean; cats: string[]; month: string; mine: Exp[]; months?: string[]; expenses?: Exp[]; payments?: Pay[]; report?: Report; wages?: Wage[] };
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;
type Tab = "exp" | "wages" | "grade" | "ai" | "rent" | "pays" | "report";
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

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

export default function MoneyClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/money", "💸 المصروفات");
  const [tab, setTab] = useState<Tab>("exp");
  const month = data?.month ?? "";
  const tabs: [Tab, string][] = data?.full ? [
    ["exp", "🧾 المصاريف"], ...(data.owner ? [["wages", "👥 أجور المساعدين"], ["grade", "✍️ أجور التصحيح"], ["ai", "🤖 الذكاء"], ["rent", "🏢 إيجار المعاهد"]] as [Tab, string][] : []),
    ["pays", "📋 كل الدفع"], ["report", "📊 التقرير"],
  ] : [];
  return (
    <>
      <AdminHeader title="💸 المصروفات" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            {!!tabs.length && <div className="chips adtabs">{tabs.map(([k, l]) => <button type="button" key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>}
            {data.full && ["exp", "pays", "report"].includes(tab) && !!data.months?.length && (
              <select aria-label="الشهر" value={month || "all"} onChange={(e) => void call({ action: "list", month: e.target.value })}>
                {data.months.map((m) => <option key={m} value={m}>{m === "all" ? "📅 من البداية (كلشي)" : m}</option>)}
              </select>
            )}
            {tab === "exp" && <Expenses data={data} busy={busy} call={call} />}
            {tab === "wages" && <Wages list={data.wages ?? []} busy={busy} call={call} />}
            {tab === "grade" && <StaffClient mode="graders" embedded />}
            {tab === "ai" && <SpendClient embedded />}
            {tab === "rent" && <RentClient embedded />}
            {tab === "pays" && <Payments list={data.payments ?? []} />}
            {tab === "report" && data.report && <ReportCard r={data.report} month={month} owner={data.owner} busy={busy} call={call} />}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** 🧾 سجّل مصروف، والمصاريف (كلها للمدير، لو مالتي بس) */
function Expenses({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [amount, setAmount] = useState("");
  const [cat, setCat] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [cash, setCash] = useState(false);
  const [cats, setCats] = useState(data.cats.join("\n"));
  async function add() {
    const fd = new FormData();
    fd.set("action", "addExpense"); fd.set("amount", amount); fd.set("cat", cat); fd.set("note", note); fd.set("cash", cash ? "1" : "0"); fd.set("month", data.month);
    if (photo) fd.set("image", await toJpg(photo), "receipt.jpg");
    if (await call(fd)) { setAmount(""); setNote(""); setPhoto(null); setCash(false); }
  }
  const list = data.full ? data.expenses ?? [] : data.mine;
  const img = (id: number) => `/api/money?id=${id}&t=${encodeURIComponent(pageAuth())}`;
  return (
    <>
      <div className="card">
        <h2>🧾 سجّل مصروف</h2>
        <div className="form">
          <input inputMode="numeric" placeholder="المبلغ بالدينار، مثلاً 25000" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d,]/g, ""))} />
          <label>نوعه</label>
          <div className="chips adtabs">{data.cats.map((c) => <button type="button" key={c} className={cat === c ? "on" : ""} onClick={() => setCat(c)}>{c}</button>)}</div>
          <input placeholder="شنو بالضبط (اختياري)، مثلاً: 5 رزم ورق" value={note} onChange={(e) => setNote(e.target.value)} />
          <label className="exbtn">📷 {photo ? photo.name : "صورة الوصل (اختياري)"}
            <input type="file" accept="image/*" hidden onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          </label>
          {!data.owner && <label className="exline"><input type="checkbox" checked={cash} onChange={(e) => setCash(e.target.checked)} /> صرفته من فلوس البيع اللي بيدي (ينقص من اللي بذمتي)</label>}
          <button type="button" className="btn" disabled={busy || !amount || !cat} onClick={() => void add()}>💾 سجّل المصروف</button>
        </div>
      </div>
      <div className="card">
        <h2>{data.full ? `🧾 مصاريف ${data.month}: ${fmt(list.reduce((t, e) => t + e.amount, 0))}` : "🧾 مصاريفي"}</h2>
        {!list.length && <div className="expad exhint">ماكو مصاريف.</div>}
        <table className="extable"><tbody>
          {list.map((e) => (
            <tr key={e.id}>
              <td><b>{fmt(e.amount)}</b><small className="pdmode">{e.cat}</small>{e.cash ? <small className="pdmode">من فلوس البيع</small> : null}</td>
              <td>{e.note}{e.by ? <small className="pdmode">{e.by}</small> : null}{e.img ? <> · <a href={img(e.id)} target="_blank" rel="noreferrer">📷 الوصل</a></> : null}</td>
              <td className="p"><small>{e.created.slice(0, 16)}</small></td>
              <td><Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "delExpense", id: e.id, month: data.month })} /></td>
            </tr>
          ))}
        </tbody></table>
      </div>
      {data.owner && (
        <div className="card">
          <h2>🏷 أنواع المصاريف</h2>
          <div className="form">
            <textarea rows={6} value={cats} onChange={(e) => setCats(e.target.value)} />
            <div className="exhint">كل نوع بسطر.</div>
            <button type="button" className="exbtn" disabled={busy || cats === data.cats.join("\n")} onClick={() => void call({ action: "cats", cats: cats.split("\n"), month: data.month })}>💾 احفظ الأنواع</button>
          </div>
        </div>
      )}
    </>
  );
}

/** 👥 أجور المساعدين: أجر كل واحد (راتب شهري، على الساعة، وعلى كل طلب يجهزه وكل جدول تعويض)، ودوامه، والتسوية وأرشيفها */
function Wages({ list, busy, call }: { list: Wage[]; busy: boolean; call: Call }) {
  if (!list.length) return <div className="card expad exhint">ماكو مساعدين بعد. تضيفهم من 👥 المساعدين.</div>;
  return (
    <>
      <div className="exhint tmhint">اللي أجره شهري لو على الساعة يطلعله بلوحة تحكمه «🟢 بدأت الدوام» و«🔴 خلصت الدوام»، وإنت يوصلك خبر بكل وحدة. اليوم اللي ناقص بدايته لو نهايته ما ينحسب.</div>
      {list.map((w) => <WageCard key={w.id + JSON.stringify(w.cfg) + w.due.total} w={w} busy={busy} call={call} />)}
    </>
  );
}

function WageCard({ w, busy, call }: { w: Wage; busy: boolean; call: Call }) {
  const [kind, setKind] = useState(w.cfg.kind);
  const [rate, setRate] = useState(w.cfg.rate ? String(w.cfg.rate) : "");
  const [perOrder, setPerOrder] = useState(w.cfg.perOrder ? String(w.cfg.perOrder) : "");
  const [perMakeup, setPerMakeup] = useState(w.cfg.perMakeup ? String(w.cfg.perMakeup) : "");
  const [amount, setAmount] = useState(String(w.due.total || ""));
  const [more, setMore] = useState<"" | "shifts" | "archive">("");
  const d = w.due;
  const changed = kind !== w.cfg.kind || rate !== (w.cfg.rate ? String(w.cfg.rate) : "") || perOrder !== (w.cfg.perOrder ? String(w.cfg.perOrder) : "") || perMakeup !== (w.cfg.perMakeup ? String(w.cfg.perMakeup) : "");
  const now = w.today.find((s) => s.counted === null);
  return (
    <div className="card">
      <h2>{w.name} {now ? <small className="pdmode">🟢 بالدوام من {now.start}</small> : w.today.length ? <small className="pdmode">اليوم {w.today.filter((s) => s.counted === 1).reduce((t, s) => t + (s.hours ?? 0), 0)} ساعة</small> : null}</h2>
      <div className="form">
        <div className="seg">
          <button type="button" className={kind === "none" ? "on" : ""} onClick={() => setKind("none")}>بلا راتب</button>
          <button type="button" className={kind === "monthly" ? "on" : ""} onClick={() => setKind("monthly")}>📅 راتب شهري</button>
          <button type="button" className={kind === "hourly" ? "on" : ""} onClick={() => setKind("hourly")}>⏱ على الساعة</button>
        </div>
        {kind !== "none" && <input inputMode="numeric" placeholder={kind === "monthly" ? "الراتب بالشهر، مثلاً 500000" : "أجر الساعة، مثلاً 5000"} value={rate} onChange={(e) => setRate(e.target.value.replace(/\D/g, ""))} />}
        <label>📦 على كل طلب توصيل يجهزه {w.perms.includes("orders") ? "" : "(يحتاج صلاحية طلبات التوصيل)"}</label>
        <input inputMode="numeric" placeholder="فارغ = ما ياخذ عليها" value={perOrder} onChange={(e) => setPerOrder(e.target.value.replace(/\D/g, ""))} />
        <label>🛟 على كل جدول تعويض يسويه لطالب</label>
        <input inputMode="numeric" placeholder="فارغ = ما ياخذ عليها" value={perMakeup} onChange={(e) => setPerMakeup(e.target.value.replace(/\D/g, ""))} />
        <button type="button" className="exbtn" disabled={busy || !changed} onClick={() => void call({ action: "wageCfg", id: w.id, kind, rate, perOrder, perMakeup })}>💾 احفظ أجره</button>
      </div>
      <div className="adstats adstats2 adtop">
        {w.cfg.kind === "hourly" && <div><b>{d.hours}</b>ساعة بـ{d.days} يوم</div>}
        {w.cfg.kind === "monthly" && <div><b>{d.months}</b>شهر كامل</div>}
        {!!w.cfg.perOrder && <div><b>{d.orders}</b>طلب جهزه</div>}
        {!!w.cfg.perMakeup && <div><b>{d.makeups}</b>جدول تعويض</div>}
        <div><b>{fmt(d.total)}</b>إله هسه</div>
        {!!d.missed && <div><b>{d.missed}</b>يوم ما انحسب</div>}
      </div>
      <div className="exhint">من {d.since ? d.since.slice(0, 10) : "البداية"} (آخر تسوية).</div>
      <div className="exadd">
        <input inputMode="numeric" aria-label="مبلغ التسوية" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        <Confirm label="✅ حاسبته (يروح التقرير إله وللأرشيف)" disabled={busy || !Number(amount)} onYes={() => void call({ action: "settleWage", id: w.id, amount })} />
      </div>
      <div className="exline">
        <button type="button" className="exbtn" onClick={() => setMore(more === "shifts" ? "" : "shifts")}>🕘 دوامه</button>
        <button type="button" className="exbtn" onClick={() => setMore(more === "archive" ? "" : "archive")}>🗂 أرشيف التسويات ({w.archive.length})</button>
      </div>
      {more === "shifts" && (
        <table className="extable"><tbody>
          {!w.shifts.length && <tr><td className="exhint">ما سجّل دوام بعد.</td></tr>}
          {w.shifts.map((s, i) => <tr key={i}><td>{s.day}</td><td className="p">{s.start} ← {s.end || "…"}</td><td className="p">{s.counted === 1 ? `${s.hours} ساعة` : s.counted === 0 ? `❌ ${s.note || "ما انحسب"}` : "🟢 هسه"}</td></tr>)}
        </tbody></table>
      )}
      {more === "archive" && (
        <div className="form">
          {!w.archive.length && <div className="exhint">ماكو تسويات بعد.</div>}
          {w.archive.map((a) => <details key={a.id}><summary>{a.created.slice(0, 10)}: {fmt(a.amount)}</summary><div style={{ whiteSpace: "pre-wrap" }} className="exhint">{a.report}</div></details>)}
        </div>
      )}
    </div>
  );
}

/** 📋 كل فلس طلع بالشهر */
function Payments({ list }: { list: Pay[] }) {
  const [kind, setKind] = useState("");
  const kinds = [...new Map(list.map((p) => [p.kind, p.icon])).entries()];
  const shown = list.filter((p) => !kind || p.kind === kind);
  return (
    <div className="card">
      <h2>📋 كل الدفع: {fmt(shown.reduce((t, p) => t + p.amount, 0))}</h2>
      <div className="chips adtabs">
        <button type="button" className={!kind ? "on" : ""} onClick={() => setKind("")}>الكل</button>
        {kinds.map(([k, ic]) => <button type="button" key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{ic}</button>)}
      </div>
      {!shown.length && <div className="expad exhint">ماكو دفع بهالشهر.</div>}
      <table className="extable"><tbody>
        {shown.map((p, i) => <tr key={i}><td>{p.icon} {p.what}{p.by ? <small className="pdmode">{p.by}</small> : null}</td><td className="p"><b>{fmt(p.amount)}</b></td><td className="p"><small>{p.at.slice(0, 16)}</small></td></tr>)}
      </tbody></table>
      <div className="exhint">الذكاء ما يطلع هنا لأنه ينحسب كل يوم وحده، تلگاه بـ«🤖 الذكاء» وبالتقرير.</div>
    </div>
  );
}

/** 📊 شكد دخل (من كل باب ومن كل نوع)، وربح الملازم، وشكد طلع، وشكد بقى */
function ReportCard({ r, month, owner, busy, call }: { r: Report; month: string; owner: boolean; busy: boolean; call: Call }) {
  const [start, setStart] = useState(r.start ?? "");
  const rows = (l: Line[]) => l.map((x) => <tr key={x.key}><td>{x.label}</td><td className="p"><b>{fmt(x.amount)}</b></td></tr>);
  return (
    <>
      <div className="card">
        <h2>📊 {month ? `تقرير ${month}` : "التقرير من البداية"}</h2>
        <div className="adstats adstats2">
          <div><b>{fmt(r.totalIn)}</b>⬇️ دخل</div><div><b>{fmt(r.totalOut)}</b>⬆️ طلع</div>
          <div><b>{fmt(r.net)}</b>{r.net >= 0 ? "✅ بقالك (ربح)" : "⚠️ خسارة"}</div>
        </div>
      </div>
      <div className="card">
        <h2>⬇️ الداخل من كل باب</h2>
        <table className="extable"><tbody>
          {r.channels.map((x) => <tr key={x.key}><td>{x.label}{x.note ? <small className="pdmode">⚠️ {x.note}</small> : null}</td><td className="p"><b>{fmt(x.amount)}</b></td></tr>)}
          <tr><th>المجموع</th><th className="p">{fmt(r.totalIn)}</th></tr>
        </tbody></table>
      </div>
      <div className="card">
        <h2>⬇️ الداخل من كل نوع</h2>
        <table className="extable"><tbody>
          {rows(r.kinds)}
          <tr><th>المجموع</th><th className="p">{fmt(r.totalIn)}</th></tr>
        </tbody></table>
      </div>
      <div className="card">
        <h2>📚 الملازم لحالها</h2>
        <table className="extable"><tbody>
          <tr><td>دخل منها</td><td className="p"><b>{fmt(r.booklets.income)}</b></td></tr>
          <tr><td>انطيت للمطبعة</td><td className="p"><b>{fmt(r.booklets.printing)}</b></td></tr>
          <tr><th>{r.booklets.profit >= 0 ? "✅ ربح الملازم" : "⚠️ خسارة الملازم"}</th><th className="p">{fmt(r.booklets.profit)}</th></tr>
        </tbody></table>
      </div>
      <div className="card">
        <h2>⬆️ الطالع</h2>
        <table className="extable"><tbody>
          {rows(r.outgo)}
          <tr><th>المجموع</th><th className="p">{fmt(r.totalOut)}</th></tr>
        </tbody></table>
      </div>
      <div className="card">
        <table className="extable"><tbody>
          <tr><td>⬇️ دخل</td><td className="p"><b>{fmt(r.totalIn)}</b></td></tr>
          <tr><td>⬆️ طلع</td><td className="p"><b>{fmt(r.totalOut)}</b></td></tr>
          <tr><th>{r.net >= 0 ? "✅ بقالك (الربح)" : "⚠️ الخسارة"}</th><th className="p">{fmt(r.net)}</th></tr>
        </tbody></table>
        {!!r.waiting.n && <div className="exhint adtop">🚚 بعد {r.waiting.n} طلب توصيل ({fmt(r.waiting.amount)}) ما تحاسبنا عليهم ويا الشركة، فينحسبون بالداخل من تتحاسب وياها.</div>}
        <div className="exhint">الحساب من لوحتنا بس، وما ناخذ شي من نظام صديقك. الذكاء بالدينار تقريبي (الدولار بـ1600).</div>
      </div>
      {owner && (
        <div className="card">
          <h2>🚀 نبدي الحساب من</h2>
          <div className="exadd">
            <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            <button type="button" className="exbtn" disabled={busy || start === (r.start ?? "")} onClick={() => void call({ action: "start", start, month: month || "all" })}>💾 احفظ</button>
          </div>
          <div className="exhint">كل شي قبل هذا التاريخ ما ينحسب بالتقرير ولا بكل الدفع (مثل التجارب قبل ما نبدي). فارغ = من أول شي.</div>
        </div>
      )}
    </>
  );
}
