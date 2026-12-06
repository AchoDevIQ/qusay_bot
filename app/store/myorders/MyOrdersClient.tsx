"use client";
// 🧾 مشترياتي (طلبه 2026-11-26): كل اللي اشتراه محفوظ هنا: من المكتبة ومن متجر البوت، كل وحدة ببطاقة بإطار ذهبي،
// ويا «🖼 الوصل الملون» نفس اللي وصله وقت الشراء. وفوگ: شنو عنده هسه (الفصول المفتوحة). وإلغاء الطلب اللي بعده ما تجهز
import { useEffect, useState } from "react";
import { deviceId } from "../shared";
import QrScan from "../QrScan";

type O = { id: number; at: string; items: { name: string; qty: number }[]; total: number; status: string; cancel: boolean; receipt?: boolean; where?: string; code?: boolean };

export default function MyOrdersClient() {
  const [list, setList] = useState<O[] | null>(null);
  const [owned, setOwned] = useState<string[]>([]);
  const [ask, setAsk] = useState(0);
  const [busy, setBusy] = useState(false);
  const [img, setImg] = useState<string | null>(null);
  const [scan, setScan] = useState(false), [typed, setTyped] = useState("");
  const [error, setError] = useState(""), [notice, setNotice] = useState("");
  async function post(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: new URLSearchParams(location.search).get("t") ?? "", device: await deviceId(), ...body }) });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "صار خطأ"); return null; }
      return j;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return null; } finally { setBusy(false); setAsk(0); }
  }
  async function call(body: Record<string, unknown>) {
    const j = await post(body);
    if (j) { setList(j.list); setOwned(j.owned ?? []); setNotice(j.notice ?? ""); }
  }
  useEffect(() => { void call({ action: "orders" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 🔄 الطلب تطبع بهالوقت؟ القائمة تتحدث وحدها (كل 15 ثانية ولما يرجع للصفحة) حتى زر الإلغاء يختفي (طلبه 2026-12-06)
  async function refresh() {
    try {
      const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: new URLSearchParams(location.search).get("t") ?? "", device: await deviceId(), action: "orders" }) });
      if (!res.ok) return null;
      const j = await res.json();
      setList(j.list); setOwned(j.owned ?? []);
      return j.list as O[];
    } catch { return null; }
  }
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void refresh(); }, 15000);
    const v = () => { if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", v);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", v); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (list ?? []).filter((o) => !o.status.startsWith("❌")).reduce((s, o) => s + o.total, 0);
  return (
    <>
      <header><img src="/logo.png" alt="" /><h1>🧾 مشترياتي</h1></header>
      <div className="wrap">
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        {notice && <div className="card"><div className="form"><div className="exhint">{notice}</div></div></div>}
        {!list && !error && <div className="empty qload">جاري التحميل...</div>}
        {owned.length > 0 && (
          <div className="card mo-card"><div className="form">
            <b>📚 اللي عندك هسه</b>
            <div className="mo-owned">{owned.map((c) => <span key={c}>✅ {c}</span>)}</div>
          </div></div>
        )}
        {list && !list.length && <div className="empty">ماكو مشتريات بعد. تگدر تشتري من 🛒 المتجر أو من المكتبة.</div>}
        {list && list.length > 0 && <div className="exhint mo-sum">كل مشترياتك: {list.length} · المجموع {sum.toLocaleString("en-US")} د.ع</div>}
        {list?.map((o) => (
          <div key={o.id} className="card mo-card"><div className="form">
            <div className="exline"><b>#{o.id}</b><span>{o.status}{o.where ? ` · ${o.where}` : ""}</span></div>
            <div className="exhint">📅 {o.at}</div>
            {o.items.map((i, k) => <div key={k}>• {i.name}{i.qty > 1 ? ` × ${i.qty}` : ""}</div>)}
            <div className="mo-total">💰 المجموع: {o.total.toLocaleString("en-US")} د.ع</div>
            {o.code && (
              <div className="mo-code">
                <b>🔑 وصلك الطلب؟ افتح اللي بيه بكود الوصل</b>
                <button type="button" className="mo-key" disabled={busy} onClick={() => setScan(true)}>📷 افتح الكاميرا</button>
                <div className="mo-type">
                  <input inputMode="text" autoComplete="off" placeholder="لو اكتب الكود المطبوع تحت الكود" value={typed} onChange={(e) => setTyped(e.target.value)} />
                  <button type="button" className="mo-key" disabled={busy || typed.trim().length < 4} onClick={() => { void call({ action: "code", code: typed }); setTyped(""); }}>✅ فعّل</button>
                </div>
              </div>
            )}
            {o.receipt && <button type="button" className="btn ghost" disabled={busy} onClick={async () => { const j = await post({ action: "receipt", id: o.id }); if (j?.img) setImg(j.img); }}>🖼 الوصل الملون</button>}
            {o.cancel && (ask === o.id
              ? <div className="seg"><button type="button" className="on" disabled={busy} onClick={() => void call({ action: "cancel", id: o.id })}>✅ إي، ألغيه</button><button type="button" onClick={() => setAsk(0)}>↩️ لا، خليه</button></div>
              : <button type="button" className="btn ghost" disabled={busy} onClick={async () => { const l = await refresh(); if (!l || l.find((x) => x.id === o.id)?.cancel) setAsk(o.id); else setNotice(`🚚 طلبك #${o.id} انرسل لشركة التوصيل، فما يمكن إلغاؤه`); }}>❌ ألغي الطلب</button>)}
          </div></div>
        ))}
      </div>
      {scan && <QrScan full title="📷 وجه الكاميرا على الكود اللي بوصل طلبك" accept={(raw) => raw.trim().length >= 4 && raw.trim().length <= 40} onClose={() => setScan(false)} onCode={(raw) => { setScan(false); void call({ action: "code", code: raw }); }} />}
      {img && (
        <div className="mo-view" onClick={() => setImg(null)}>
          <img src={img} alt="الوصل" />
          <button type="button" className="btn">✖ سد</button>
        </div>
      )}
      <style>{`
.mo-card{border:2px solid #F6C94A;box-shadow:0 0 0 3px rgba(246,201,74,.15)}
.mo-owned{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.mo-owned span{background:rgba(246,201,74,.14);color:#F6C94A;border-radius:10px;padding:4px 10px;font-weight:700}
.mo-total{font-weight:800;color:#F6C94A;margin-top:4px}
.mo-sum{text-align:center;margin:6px 0}
.mo-code{margin:8px 0 4px;padding:10px;border-radius:12px;background:rgba(246,201,74,.08);display:flex;flex-direction:column;gap:9px}
.mo-key{border-radius:12px;background:linear-gradient(180deg,#26375c,#1d2c47);border:1px solid #33476e;box-shadow:0 4px 0 #CEA239;color:#F6C94A;font:800 15px inherit;font-family:inherit;padding:10px;cursor:pointer}
.mo-key:active:not(:disabled){transform:translateY(3px);box-shadow:0 1px 0 #CEA239}.mo-key:disabled{opacity:.5}
.mo-type{display:flex;gap:8px}.mo-type input{flex:1;min-width:0}
.mo-view{position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:50;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px}
.mo-view img{max-width:100%;max-height:80vh;border-radius:12px}
`}</style>
    </>
  );
}
