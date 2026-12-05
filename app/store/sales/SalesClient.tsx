"use client";
// بيع بالمكتب أو المكتبة، وسجل المبيعات. صاحب المكتبة يشوف بيعها بس، وهاي صفحته الرئيسية
import { useState } from "react";
import { RET_DISC_LABEL, lineTotal, partsLine, type MoneyParts, type PriceLine } from "../../../lib/orderRules.ts";
import { AdminHeader, MoneyBreakdown, PriceReport, StatusBar, pageAuth, useAdminApi } from "../adminPage";
import { deviceApp } from "../../../lib/deviceApp.ts";
import QrScan from "../QrScan";

type Sale = { id: number; time: string; name: string; total: number; seller: string; items: string };
type St = { id: number; name: string; phone: string; gov: string; rd?: [number, number][] };
type Shop = { name: string; open: number; openN: number; openParts: MoneyParts; left: number | null; archive: { id: number; amount: number; n: number; created: string; parts: MoneyParts | null }[] };
type Team = { id: number; name: string; sold: number; total: number; printed: number; pdfs: number };
type Data = {
  today: string; day: string; prev: string; next: string | null; total: number; parts: MoneyParts; prices: PriceLine[]; sales: Sale[]; sellers: { name: string; total: number }[]; shop: Shop | null; team: Team[];
  days: { day: string; n: number; total: number }[]; results: St[]; catalog: { name: string; items: { id: number; name: string; price: number }[] }[]; notice: string; soldId?: number;
};
type Call = (b: Record<string, unknown>) => Promise<Data | null>;
const fmt = (n: number) => n.toLocaleString("en-US");

/** بالرابط والرمز (بلا تليگرام): الملف ينفتح بالصفحة نفسها بدل محادثة البوت. يرجع false إذا مو هيج */
function openFile(q: Record<string, string | number>) {
  const a = typeof window === "undefined" ? "" : pageAuth();
  if (!a.startsWith("tk:")) return false;
  location.href = `/api/sales/file?t=${encodeURIComponent(a.slice(3))}&` + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  return true;
}

function Receipts({ id, busy, call, big }: { id: number; busy: boolean; call: Call; big?: boolean }) {
  const btn = big ? "btn agbtn" : "exbtn";
  const [msg, setMsg] = useState("");
  // بدون تليجرام (رابط ورمز): الوصل ينفتح بالصفحة نفسها وينطبع مباشرة بطابعة الجهاز
  const auth = typeof window === "undefined" ? "" : pageAuth();
  if (auth.startsWith("tk:")) {
    const url = (kind: string, png = false) => `/api/receipt?t=${encodeURIComponent(auth.slice(3))}&id=${id}&kind=${kind}${png ? "&fmt=png" : ""}`;
    const open = (kind: string) => { location.href = url(kind); };
    // تطبيق جهاز البيع: الوصل صورة تنطبع فوراً بطابعة الجهاز، بلا نافذة الطباعة. إذا ما نجح يفتح الوصل بالطريقة القديمة
    const app = deviceApp();
    async function direct() {
      setMsg("⏳ دا يطبع...");
      try {
        const res = await fetch(url("paper", true));
        if (!res.ok) throw new Error(await res.text());
        const b = new Uint8Array(await res.arrayBuffer());
        let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        const err = app!.printImage(btoa(s));
        if (err) throw new Error(err);
        setMsg("✅ انطبع الوصل");
      } catch (e) { setMsg(`⚠️ ما انطبع مباشرة (${(e as Error).message || "خطأ"})، دا أفتح الطباعة العادية`); setTimeout(() => open("paper"), 1500); }
    }
    return (
      <div className={big ? "adform rc-big" : "adreceipts"}>
        <button type="button" aria-label="اطبع الوصل" className={btn} onClick={() => (app ? void direct() : open("paper"))}>🖨{big ? " اطبع الوصل بطابعة الجهاز" : ""}</button>
        {msg && big && <div className="exhint">{msg}</div>}
        <button type="button" aria-label="وصل بإطار" className={btn} onClick={() => open("framed")}>📄{big ? " وصل بإطار للطابعة الكبيرة" : ""}</button>
        <button type="button" aria-label="وصل ملون" className={btn} onClick={() => openFile({ kind: "color", id })}>🖼{big ? " الوصل الملون" : ""}</button>
      </div>
    );
  }
  return (
    <div className={big ? "adform" : "adreceipts"}>
      <button type="button" aria-label="وصل طابعة POS عرض 58" className={btn} disabled={busy} onClick={() => void call({ action: "receipt", id, kind: "paper" })}>🧾{big ? " وصل طابعة POS (عرض 58)" : ""}</button>
      <button type="button" aria-label="وصل PDF بإطار" className={btn} disabled={busy} onClick={() => void call({ action: "receipt", id, kind: "framed" })}>📄{big ? " PDF بإطار للطابعة الكبيرة" : ""}</button>
      {!big && <button type="button" aria-label="وصل ملون" className={btn} disabled={busy} onClick={() => void call({ action: "receipt", id, kind: "color" })}>🖼</button>}
    </div>
  );
}

export default function SalesClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/sales", "🏪 البيع");
  const [tab, setTab] = useState<"sell" | "log" | "prices" | "archive">("sell");
  const day = data?.day;
  const act: Call = (b) => call({ day, ...b });
  const shop = data?.shop;
  return (
    <>
      <AdminHeader title={shop ? `🏪 ${shop.name}` : "💵 البيع المباشر"} home={!!shop} />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            {shop && (
              <div className="adstats adstats2 adshop">
                <div><b>{fmt(data.total)}</b>مبيعات اليوم ({data.sales.length})</div>
                <div><b>{fmt(shop.open)}</b>غير محاسب ({shop.openN})</div>
                {shop.left !== null && <div><b>{fmt(shop.left)}</b>الباقي من الرصيد</div>}
              </div>
            )}
            {shop && <MoneyBreakdown parts={shop.openParts} title="غير المحاسب مقسم" />}
            <div className="chips adtabs">
              <button type="button" className={tab === "sell" ? "on" : ""} onClick={() => setTab("sell")}>🏪 بيع جديد</button>
              <button type="button" className={tab === "log" ? "on" : ""} onClick={() => setTab("log")}>📊 المبيعات</button>
              <button type="button" className={tab === "prices" ? "on" : ""} onClick={() => setTab("prices")}>💵 الأسعار</button>
              {shop && <button type="button" className={tab === "archive" ? "on" : ""} onClick={() => setTab("archive")}>🗂 المحاسبات</button>}
            </div>
            {tab === "sell" && <Sell data={data} busy={busy} call={act} />}
            {tab === "log" && <Log data={data} busy={busy} call={act} />}
            {tab === "prices" && (data.prices.length
              ? <div className="card expad"><PriceReport lines={data.prices} title={shop ? "كل مبيعات المكتبة حسب السعر" : "كل بيع المكتب والمكتبات حسب السعر"} open /></div>
              : <div className="empty">ما أكو مبيعات بعد.</div>)}
            {tab === "archive" && shop && (
              <div className="card">
                <h2>🗂 المحاسبات السابقة</h2>
                {shop.archive.length ? shop.archive.map((s) => (
                  <button type="button" key={s.id} className="adfield" disabled={busy} onClick={() => { if (!openFile({ kind: "settle", id: s.id })) void act({ action: "settlePdf", id: s.id }); }}><small>{s.n} بيعة{s.parts ? ` · ${partsLine(s.parts)}` : ""}</small><span>{s.created}</span><i>{fmt(s.amount)} 📄</i></button>
                )) : <div className="empty">ما أكو محاسبات بعد.</div>}
              </div>
            )}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Sell({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState<St | null>(null);
  const [cart, setCart] = useState<Record<number, number>>({});
  const [sold, setSold] = useState<{ id: number; name: string } | null>(null);
  // 📷 كود الطالب (طلبه 2026-11-29): بدل ما يكتب اسمه أو رقمه، يقرا كوده من التطبيق ويختاره مباشرة
  const [scan, setScan] = useState(false);
  const [codeMsg, setCodeMsg] = useState("");
  const byCode = async (raw: string) => {
    setScan(false); setCodeMsg("");
    const r = await call({ action: "list", q: raw });
    const one = r?.results?.[0];
    if (one) { setSt(one); setCart({}); } else if (r) setCodeMsg("⚠️ هذا الكيو آر مو لطالب مسجل عدنا. خلي الطالب يفتح «🪪 الكيو آر مالتي» من رئيسية تطبيقه، لو ابحث باسمه");
  };
  // أزرار الأقسام فوگ (طلبه 2026-11-26): يدوس القسم ويطلع بس منتجاته، بلا ما ينزل ويصعد
  const [tab, setTab] = useState(data.catalog[0]?.name ?? "");
  const shownCats = data.catalog.filter((c) => c.name === tab);
  const all = data.catalog.flatMap((c) => c.items);
  const lines = Object.entries(cart).map(([id, n]) => ({ id: Number(id), n, p: all.find((x) => x.id === Number(id)) })).filter((x) => x.p);
  const disc = new Map(st?.rd ?? []);
  const total = lines.reduce((s, x) => s + lineTotal(x.p!.price, x.n, disc.get(x.id)), 0);
  const chg = (id: number, d: number) => setCart((c) => {
    const n = Math.max(0, (c[id] ?? 0) + d);
    const next = { ...c };
    if (n) next[id] = n; else delete next[id];
    return next;
  });
  if (sold) {
    return (
      <div className="card">
        <h2>✅ تم البيع #{sold.id}</h2>
        <div className="who">👤 {sold.name}<br />اختار شلون تطبع الوصل. الملف يوصلك بمحادثة البوت، تفتحه وتطبعه.</div>
        <div className="expad"><Receipts id={sold.id} busy={busy} call={call} big /></div>
        <div className="expad"><button type="button" className="btn ghost agbtn" onClick={() => setSold(null)}>🏪 بيع جديد</button></div>
      </div>
    );
  }
  if (!st) {
    return (
      <>
        {scan ? <QrScan onCode={(raw) => void byCode(raw)} onClose={() => setScan(false)} />
          : <button type="button" className="btn agbtn" disabled={busy} onClick={() => { setCodeMsg(""); setScan(true); }}>📷 اقرا كيو آر الطالب</button>}
        {codeMsg && <div className="exhint exbad">{codeMsg}</div>}
        <div className="exhint">لو ابحث باسمه أو رقم هاتفه:</div>
        <form className="exadd adsearch" onSubmit={(e) => { e.preventDefault(); void call({ action: "list", q }); }}>
          <input placeholder="🔍 اسم الطالب أو رقم هاتفه" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit" className="exbtn" disabled={busy || !q.trim()}>بحث</button>
        </form>
        {data.results.map((s) => (
          <button type="button" key={s.id} className="adfield" onClick={() => { setSt(s); setCart({}); }}><small>👤</small><span>{s.name}</span><i>{s.phone}</i></button>
        ))}
        <div className="exhint">الطالب لازم يكون مسجل بالبوت حتى يوصله الوصل.</div>
      </>
    );
  }
  return (
    <>
      <div className="card">
        <h2>👤 {st.name}</h2>
        <div className="who">📞 {st.phone}{st.gov ? ` · ${st.gov}` : ""} <button type="button" className="exbtn" onClick={() => setSt(null)}>تغيير الطالب</button></div>
        {disc.size > 0 && <div className="who">🎁 <b>طالب العام</b>: عليه خصم، والسعر الجديد مكتوب جوه المنتج</div>}
      </div>
      <div className="sl-tabs">
        {data.catalog.map((c) => {
          const n = c.items.reduce((k, p) => k + (cart[p.id] ?? 0), 0);
          return <button type="button" key={c.name} className={c.name === tab ? "on" : ""} onClick={() => setTab(c.name)}>{c.name}{n ? ` (${n})` : ""}</button>;
        })}
      </div>
      {shownCats.map((c) => (
        <div className="card" key={c.name}>
          <h2>📂 {c.name}</h2>
          <table><tbody>
            {c.items.map((p) => (
              <tr key={p.id} className={cart[p.id] ? "sel" : ""}>
                {disc.has(p.id)
                  ? <><td>{p.name}<br /><small>{RET_DISC_LABEL}</small></td><td className="p"><s>{fmt(p.price)}</s><br /><b>{fmt(disc.get(p.id)!)}</b></td></>
                  : <><td>{p.name}</td><td className="p">{fmt(p.price)}</td></>}
                <td className="q"><span className="qty">
                  <button type="button" onClick={() => chg(p.id, -1)}>−</button>
                  <b>{cart[p.id] ?? 0}</b>
                  <button type="button" className="add" onClick={() => chg(p.id, 1)}>+</button>
                </span></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ))}
      {lines.length > 0 && <div className="card expad">
        <div className="exlabel">🛒 اللي اختاره</div>
        {lines.map((x) => <div key={x.id} className="exhint">• {x.p!.name}{x.n > 1 ? ` × ${x.n}` : ""}</div>)}
      </div>}
      <div className="card expad adform">
        <div>💰 المجموع بدون توصيل: <b className="adcode">{fmt(total)}</b></div>
        <button type="button" className="btn" disabled={busy || !lines.length} onClick={async () => {
          const r = await call({ action: "sale", sid: st.id, items: lines.map((x) => [x.id, x.n]) });
          if (r?.soldId) { setSold({ id: r.soldId, name: st.name }); setSt(null); setCart({}); setQ(""); }
        }}>✅ تم البيع</button>
      </div>
    </>
  );
}

function Log({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [showDays, setShowDays] = useState(false);
  const [seller, setSeller] = useState("");
  const shown = seller ? data.sales.filter((s) => s.seller === seller) : data.sales;
  return (
    <>
      <div className="card">
        <h2>📊 {data.day}{data.day === data.today ? " (اليوم)" : ""}</h2>
        <div className="exline expad adtop">
          <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "list", day: data.prev })}>◀️ السابق</button>
          {data.next && <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "list", day: data.next })}>التالي ▶️</button>}
          <button type="button" className="exbtn" onClick={() => setShowDays(!showDays)}>📅 كل الأيام</button>
          <button type="button" className="exbtn" disabled={busy || !data.sales.length} onClick={() => { if (!openFile({ kind: "day", day: data.day })) void call({ action: "pdf", day: data.day }); }}>📄 PDF</button>
        </div>
        {showDays && (
          <div className="expad">
            {data.days.map((d) => (
              <button type="button" key={d.day} className="adfield" onClick={() => { setShowDays(false); void call({ action: "list", day: d.day }); }}><small>{d.n} بيعة</small><span>{d.day}</span><i>{fmt(d.total)}</i></button>
            ))}
            {!data.days.length && <div className="exhint">ما أكو مبيعات بعد.</div>}
          </div>
        )}
        <div className="adstats adstats2 adnopadtop">
          <div><b>{data.sales.length}</b>عدد المبيعات</div><div><b>{fmt(data.total)}</b>المجموع</div>
        </div>
        <MoneyBreakdown parts={data.parts} inset />
        {data.sellers.length > 1 && (
          <div className="chips">
            <button type="button" className={!seller ? "on" : ""} onClick={() => setSeller("")}>الكل</button>
            {data.sellers.map((s) => <button type="button" key={s.name} className={seller === s.name ? "on" : ""} onClick={() => setSeller(s.name)}>{s.name}: {fmt(s.total)}</button>)}
          </div>
        )}
        {shown.length ? (
          <table className="extable"><tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td><b>#{s.id} {s.name}</b><small className="pdmode">{s.time} · {s.seller}<br />{s.items}</small></td>
                <td className="p">{fmt(s.total)}<Receipts id={s.id} busy={busy} call={call} /></td>
              </tr>
            ))}
          </tbody></table>
        ) : <div className="empty">ما أكو مبيعات بهذا اليوم.</div>}
      </div>
      {!!data.team.length && (
        <div className="card">
          <h2>👥 شغل المساعدين بهذا اليوم</h2>
          <table className="extable"><tbody>
            <tr><th>المساعد</th><th className="p">باع</th><th className="p">طلبات طبعها</th><th className="p">ملفات PDF</th></tr>
            {data.team.map((t) => <tr key={t.id}><td><b>{t.name}</b></td><td className="p">{t.sold} ({fmt(t.total)})</td><td className="p">{t.printed}</td><td className="p">{t.pdfs}</td></tr>)}
          </tbody></table>
        </div>
      )}
    </>
  );
}
