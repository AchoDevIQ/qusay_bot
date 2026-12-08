"use client";
// صفحة ولي الأمر على تلفون ابنه: أول مرة يحط رمز سري، وبعدين يفتحها برمزه ويشوف الدرجات ويدوس «✅ استلمت»
import { useEffect, useRef, useState } from "react";
import { appKey } from "../shared";
import { GUARD_LINK_ON } from "../../../lib/guardLinkFlag";
import { CHAT_CSS, safeHtml } from "../chat/ChatClient";
import FaceCheck from "./FaceCheck";

type Btn = { text: string; callback_data?: string };
type Msg = { id: number; mid: number; dir: string; text: string; html: boolean; kb: Btn[][] | null; media: { t: string }[]; at: string };
type Old = { chapter: string; title: string; total: number | null; at: string };
type List = { msgs: Msg[]; last: number; answer?: string; old?: Old[] };

// 📸 تسجيل الوجه مطفي (طلبه 2026-11-29): الرمز السري بس
const FACE_SET = false as boolean;

export default function GuardianClient() {
  const [state, setState] = useState<{ hasPin: boolean; hasFace?: boolean; name: string; kid?: string; own?: boolean; vapid?: string; gtoken?: string; tg?: { url: string; web: string; copy: string } | null; pinUi?: boolean } | null>(null);
  const [face, setFace] = useState<"" | "set" | "open">("");
  const [notice, setNotice] = useState("");
  const [g, setG] = useState("");
  const [pin, setPin] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [oldMarks, setOldMarks] = useState<Old[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [toast, setToast] = useState("");
  const last = useRef(0);
  // تلفون ولي الأمر نفسه: رابطه الخاص (d) ينحفظ بالتلفون، حتى لو فتحها من الشاشة الرئيسية
  const auth = (): Record<string, string> => {
    let d = "";
    try { d = new URLSearchParams(location.search).get("d") ?? ""; if (d) localStorage.setItem("qm_gd", d); else if (!new URLSearchParams(location.search).get("t")) d = localStorage.getItem("qm_gd") ?? ""; } catch { /* */ }
    if (d) return { d };
    return { token: new URLSearchParams(location.search).get("t") ?? sessionStorage.getItem("qm_t") ?? "", app: appKey() };
  };
  const [link, setLink] = useState<{ link: string; qr: string } | null>(null);
  // 📲 أيقونة الشاشة الرئيسية تفتح برابطه هو (طلبه 2026-11-29: «من دست يقول الرابط قديم»): ملف التطبيق بيه رابطه
  // 🌐 الأندرويد: داخل الواتساب لو التليگرام ← كروم وحده، مرة وحدة
  useEffect(() => {
    if (inAppBrowser() !== "android" || new URLSearchParams(location.search).get("nc")) return;
    try { if (sessionStorage.getItem("qm_gx")) return; sessionStorage.setItem("qm_gx", "1"); } catch { /* */ }
    location.href = outsideUrl("android");
  }, []);
  useEffect(() => {
    let d = "";
    try { d = new URLSearchParams(location.search).get("d") ?? localStorage.getItem("qm_gd") ?? ""; } catch { /* بلا ذاكرة */ }
    if (!d) return;
    let el = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (!el) { el = document.createElement("link"); el.rel = "manifest"; document.head.appendChild(el); }
    el.href = `/api/guardian/manifest?d=${encodeURIComponent(d)}`;
  }, []);

  async function call(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/guardian", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth(), ...body }) });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "صار خطأ"); if (res.status === 401 && body.gtoken) setG(""); return null; }
      return j;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return null; } finally { setBusy(false); }
  }
  function merge(r: List) {
    setMsgs((old) => { const m = new Map(old.map((x) => [x.id, x])); for (const x of r.msgs) m.set(x.id, x); return [...m.values()].sort((a, b) => a.id - b.id); });
    if (r.old) setOldMarks(r.old);
    if (r.last > last.current) last.current = r.last;
    if (r.answer) { setToast(r.answer); setTimeout(() => setToast(""), 3000); }
  }
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("t");
    if (t) sessionStorage.setItem("qm_t", t);
    // 📲 تلفون ولي الأمر نفسه: الرابط هو المفتاح، تنفتح مباشرة بلا رمز
    void call({ action: "state" }).then((r) => { if (r) { setState(r); if (r.gtoken) setG(r.gtoken); } });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 🔁 تلفون ولي الأمر نفسه: الجلسة تنتهي كل نص ساعة، فتتجدد وحدها بالرابط بلا ما يحس (طلع 2026-12-04: «مرة ترفع الدرجات ومرة ما ترفع»،
  //    لأن بعد نص ساعة الدرجات الجديدة ما چانت توصل، ودوسة «استلمت» چانت تطلب رمز)
  const own = !!state?.own;
  // 🔢 بعده ما عنده رمز (الخطوة ١): تشيك كل 5 ثواني ومن يرجع للصفحة، فمن ينصنع الرمز تطلع أزرار الأرقام وحدها
  //    (طلع لقصي العميري 2026-12-08: سوى الرمز وما طلعت الأزرار إلا من سد التطبيق وفتحه)
  const noPin = !!state && !state.own && !state.hasPin && state.pinUi !== false;
  useEffect(() => {
    if (!noPin) return;
    const check = () => { if (!document.hidden) void fetch("/api/guardian", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth(), action: "state" }) }).then((r) => r.ok ? r.json() : null).then((r) => { if (r?.hasPin) setState(r); }).catch(() => undefined); };
    const iv = setInterval(check, 5000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", check); };
  }, [noPin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!own || g) return;
    void call({ action: "state" }).then((r) => { if (r?.gtoken) setG(r.gtoken); });
  }, [own, g]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!g) return;
    void call({ action: "list", gtoken: g }).then((r) => r && merge(r));
    const poll = () => { if (!document.hidden) void fetch("/api/guardian", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth(), action: "list", gtoken: g, after: last.current }) }).then((r) => { if (r.status === 401 && own) setG(""); return r.ok ? r.json() : null; }).then((r) => r && merge(r)).catch(() => undefined); };
    const iv = setInterval(poll, 5000);
    // رجع للصفحة بعد ما چانت بالخلفية (قفل التلفون، تطبيق ثاني): يجيب الجديد فوراً
    const back = () => { if (!document.hidden) poll(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", back); };
  }, [g]); // eslint-disable-line react-hooks/exhaustive-deps

  const [pushed, setPushed] = useState(false);
  useEffect(() => { try { if (typeof Notification !== "undefined" && Notification.permission === "granted") setPushed(true); } catch { /* */ } }, []);
  async function enablePush() {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !state?.vapid) { setError("تلفونك ما يدعم الإشعارات هنا. بالآيفون ضيف الصفحة للشاشة الرئيسية أول"); return; }
      const reg = await navigator.serviceWorker.register("/guardian-sw.js");
      if ((await Notification.requestPermission()) !== "granted") { setError("لازم تسمح بالإشعارات"); return; }
      const key = Uint8Array.from(atob(state.vapid.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (state.vapid.length % 4)) % 4)), (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      const r = await call({ action: "pushSub", gtoken: g, sub: sub.toJSON() });
      if (r) { setNotice(r.notice); setPushed(true); }
    } catch { setError("ما گدرنا نفعّل الإشعارات، جرب مرة ثانية"); }
  }
  const fileUrl = (m: Msg, k: number) => `/api/guardian/file?g=${encodeURIComponent(g)}&m=${m.id}&k=${k}`;
  const digits = (v: string) => v.replace(/[^\d٠-٩]/g, "").slice(0, 4);

  return (
    <div className="chatpage gpage">
      <style>{CHAT_CSS + GCSS}</style>
      <header style={{ padding: "16px 14px" }}><h1 style={{ fontSize: 24 }}>👨‍👧 ولي الأمر</h1>{state?.name && <p>درجات {state.name.split(" ").slice(0, 2).join(" ")}</p>}</header>
      {!state && !error && <div className="empty qload">جاري التحميل...</div>}
      {error && <div className="chaterr">⚠️ {error}</div>}
      {/* 📋 احتياط (طلبه 2026-11-29): الأيقونة انفتحت بلا رابطه، يلصقه مرة وحدة وينحفظ */}
      {error && !state && <PasteLink />}
      {/* 🔢 الخطوات مرقمة وواضحة (طلبه 2026-12-07): الخطوة اللي هو بيها ذهبية، واللي خلصت عليها ✓. الرمز ينطيه قصي العميري لولي الأمر بس (قراره 2026-11-22) */}
      {state?.tg && !state.own && !g && !face && <TgShare tg={state.tg} pin={state.pinUi !== false} />}
      {/* 🔑 الرمز والتليگرام مطفيات سوه: ما يطلع ولا شي (طلب قصي العميري 2026-12-08: «ما تطلع رسالة أصلاً») */}
      {state && !state.own && !face && state.pinUi !== false && <Steps now={!state.hasPin ? 1 : !g ? 2 : 3} />}
      {face && (
        <div className="wrap"><FaceCheck onCancel={() => setFace("")} onDone={(r) => {
          const mode = face; setFace("");
          if (mode === "set") void call({ action: "faceSet", gtoken: g, ...r }).then((x) => { if (x) { setState({ ...state!, hasFace: true }); setNotice(x.notice); } });
          else void call({ action: "faceOpen", ...r }).then((x) => { if (x) setG(x.gtoken); });
        }} /></div>
      )}
      {notice && <div className="wrap"><div className="card"><div className="form"><div className="exhint">{notice}</div></div></div></div>}
      {state?.hasPin && state.pinUi !== false && !g && !face && (
        <div className="wrap"><div className="card"><div className="form">
          {/* 🔢 الشكل ١ (اختاره قصي العميري 2026-12-06): أربع مربعات للرمز، ولوحة أرقام مثل أزرار الكيبورد بلا كيبورد التلفون */}
          <div className="gpin" aria-label="الرمز">{[0, 1, 2, 3].map((i) => <span key={i} className={pin.length > i ? "f" : ""}>{pin.length > i ? "•" : ""}</span>)}</div>
          <div className="gpad">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) => k === "" ? <span key={i} /> : (
              <button type="button" key={i} aria-label={k === "⌫" ? "امسح" : k} onClick={() => setPin((x) => (k === "⌫" ? x.slice(0, -1) : digits(x + k)))}>{k}</button>
            ))}
          </div>
          <button type="button" className="gkey" disabled={busy || pin.length !== 4} onClick={() => void call({ action: "open", pin }).then((r) => { if (r) { setG(r.gtoken); setPin(""); } })}>🔓 افتح</button>
        </div></div></div>
      )}
      {GUARD_LINK_ON && g && !face && state && !state.own && (
        <div className="wrap"><div className="card"><div className="form">
          <div className="exhint">📱 ولي الأمر يگدر يستلم الدرجات على تلفونه هو، ببلاش وبدون تليگرام: صوّر رمز QR بكاميرة تلفونه، أو دزله الرابط.</div>
          {!link ? <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "deviceLink", gtoken: g }).then((r) => r && setLink(r))}>📱 استلم الدرجات على تلفوني</button> : (
            <div style={{ textAlign: "center" }}>
              <img src={link.qr} alt="" style={{ width: 220, background: "#fff", borderRadius: 12 }} />
              <button type="button" className="btn ghost" onClick={() => { if (navigator.share) void navigator.share({ title: "ولي الأمر", url: link.link }).catch(() => undefined); else void navigator.clipboard?.writeText(link.link); }}>📤 دز الرابط</button>
            </div>
          )}
        </div></div></div>
      )}
      {/* 📲 تلفون ولي الأمر: خطوة وحدة بسيطة حسب تلفونه (طلبه 2026-11-29: «بسّطها، بيهم ما يعرفون») */}
      {g && !face && state?.own && <OwnPhone kid={state.kid || "ابني"} busy={busy} pushed={pushed} enablePush={() => void enablePush()} />}
      {/* 📸 الوجه انشال (طلبه 2026-11-29: «الطالب يخلي صورة أبوه ويضحك علينا»): الرمز السري بس */}
      {FACE_SET && g && !face && state && !state.hasFace && !state.own && (
        <div className="wrap"><div className="card"><div className="form">
          <div className="exhint">تگدر تسجّل وجهك، حتى تفتح الصفحة بوجهك بدل الرمز. الأحسن تسجّله بحضور المساعد بالمركز. صورة كل توقيع تنحفظ مشفرة، والإدارة بس تشوفها.</div>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setFace("set")}>📸 سجّل وجهي للتوقيع</button>
        </div></div></div>
      )}
      {g && !face && (
        <div className="chatlist">
          {!msgs.length && !oldMarks.length && <div className="empty">ماكو درجات بعد. كل درجة جديدة تطلع هنا.</div>}
          {/* الجديد فوگ (طلبه 2026-11-29): الدرجة اللي بعده ما استلمها تطلع أول شي، بلا ما ينزل */}
          {[...msgs].reverse().map((m) => {
            // 📩 درجة بعده ما استلمها: الصورة والكتابة مخفية، بس زر الاستلام. يدوسه وتنفتحله (طلبه 2026-11-29)
            const locked = !!m.media.length && !!m.kb?.some((row) => row.some((b) => b.callback_data?.startsWith("gs:") && b.callback_data !== "gs:done"));
            return (
            <div key={m.id} className={"chatrow " + (m.dir === "in" ? "in" : "out")}>
              <div className="bubble">
                {locked ? <div className="txt" style={{ fontWeight: 800, fontSize: 17 }}>📩 وصلت درجة جديدة</div> : <>
                {m.media.map((x, k) => x.t === "photo" ? <img key={k} src={fileUrl(m, k)} alt="" /> : null)}
                {/* بعد الاستلام عبارة «اضغط على الزر…» تختفي (طلبه 2026-11-29) */}
                {m.text && !/^👇 (اضغط على الزر|دوسوا «✅ استلمت)/.test(m.text.replace(/<[^>]*>/g, "").trim()) && (m.html ? <div className="txt" dangerouslySetInnerHTML={{ __html: safeHtml(m.text) }} /> : <div className="txt">{m.text}</div>)}
                </>}
                <small className="gdate">{at12(m.at)}</small>
              </div>
              {m.kb && <div className="inkb">{m.kb.map((row, i) => <div key={i} className="inrow">{row.map((b, j) => <button type="button" key={j} disabled={busy || !b.callback_data} onClick={() => void call({ action: "cb", gtoken: g, mid: m.mid, data: b.callback_data, after: last.current }).then((r) => r && merge(r))}>{b.text}</button>)}</div>)}</div>}
            </div>
            );
          })}
          {/* 🔁 درجاته بالتطبيق القديم قبل ما ينتقل */}
          {/* آخر درجة أول وحدة، وكل درجة ببطاقة مفصولة بلون التطبيق (طلبه 2026-12-04: «ولي الأمر ما راح يميز درجة عن درجة») */}
          {!!oldMarks.length && (
            <div className="gold-sec">
              {[...oldMarks].sort((a, b) => b.at.localeCompare(a.at)).map((m, i) => (
                <div key={i} className="gmark">
                  <div className="gmark-t"><b>{m.title}</b>{m.chapter && <small>{m.chapter}</small>}{m.at && <small className="gdate">{dayDate(m.at)}</small>}</div>
                  <div className={"gmark-n" + (m.total === null ? " none" : "")}>{m.total !== null ? <><b>{m.total}</b><small>من 100</small></> : <small>ما اتصحح</small>}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {toast && <div className="chattoast">{toast}</div>}
    </div>
  );
}

// 🕐 الوقت بنظام 12 ساعة: «2026-12-03 · 6:20 م» بدل «18:20» (طلبه 2026-12-04)
// التاريخ معزول من اليسار لليمين حتى ما ينقلب ولا ينكسر بنص السطر (طلبه 2026-12-04: «7/2026 و13 صايرة جوه»)
// 📅 اليوم ويا التاريخ (طلبه 2026-12-04: «5/8 شو صادف»): «الأربعاء 5/8/2026»، اليوم/الشهر/السنة
const DAYS = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
function dayDate(v: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  if (!m) return <bdi dir="ltr">{v.slice(0, 10)}</bdi>;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return <>📅 {DAYS[new Date(y, mo - 1, d).getDay()]} <bdi dir="ltr">{`${d}/${mo}/${y}`}</bdi></>;
}
function at12(v: string) {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(v);
  if (!m) return <bdi dir="ltr">{v.slice(0, 16)}</bdi>;
  const h = Number(m[2]);
  return <>{dayDate(m[1])} · 🕐 {h % 12 || 12}:{m[3]} {h >= 12 ? "م" : "ص"}</>;
}

// 🧾 كل درجة ببطاقة لحالها: إطار بلون الحبر وشريط أصفر بلون التطبيق على اليمين، والدرجة كبيرة (طلبه 2026-12-04)
const GCSS = `
html:has(.gpage),html:has(.gpage) body{background:#101929}
.chatpage.gpage{background:linear-gradient(180deg,#162238 0,#101929 320px);--ink:#101929;--ink2:#162238;--ink3:#1d2c47;--line:#2a3b5c;--txt:#F4F1E8;--mut:#9fb0c9;--gold:#F9C445;--gold2:#CEA239}
.gpage header{background:#141F33;border-radius:0 0 22px 22px}.gpage header h1{color:#F9C445}.gpage header p{color:#fff}
.gpage .card{background:#162238;border:1px solid #2a3b5c;border-top:3px solid #F9C445;color:#F4F1E8}
.gpage .exhint{color:#d5dceb}
.gpin{display:flex;gap:12px;justify-content:center;margin:16px 0;direction:ltr}
.gpin span{width:56px;height:62px;border-radius:14px;background:#101929;border:2px solid #2a3b5c;display:grid;place-items:center;font-size:30px;color:#F9C445}
.gpin span.f{border-color:#F9C445}
.gpad{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:6px 0 14px}
.gpad button{border-radius:14px;background:linear-gradient(180deg,#26375c,#1d2c47);border:1px solid #33476e;box-shadow:0 4px 0 #CEA239;color:#fff;font-family:inherit;font-weight:800;font-size:22px;padding:8px;margin-bottom:4px;cursor:pointer}
.gpad button:active,.gkey:active:not(:disabled){transform:translateY(3px);box-shadow:0 1px 0 #CEA239}
.gkey{display:block;width:100%;border-radius:14px;background:linear-gradient(180deg,#26375c,#1d2c47);border:1px solid #33476e;box-shadow:0 4px 0 #CEA239,0 6px 10px rgba(0,0,0,.35);color:#fff;font-family:inherit;font-weight:800;font-size:16px;padding:12px;margin-bottom:4px;cursor:pointer}
.gkey:disabled{opacity:.5;cursor:default}
.gpage .chatrow .bubble{background:#162238!important;color:#F4F1E8!important;border:1px solid #2a3b5c!important;border-top:3px solid #F9C445!important;border-radius:14px!important;box-shadow:0 8px 18px rgba(0,0,0,.25)!important}
.gpage .chatrow .bubble b{color:#F9C445}
.gpage .inrow button{border-radius:12px;background:linear-gradient(180deg,#26375c,#1d2c47);border:1px solid #33476e;box-shadow:0 4px 0 #CEA239;color:#fff;padding:12px;font-size:15px;margin-bottom:4px}
.gpage .gmark{background:#162238;border:1px solid #2a3b5c;border-top:3px solid #F9C445;border-inline-start:1px solid #2a3b5c}
.gpage .gmark-n{background:#101929;color:#F9C445;border:1.5px solid #F9C445}
.gpage .chatrow{max-width:100%;margin:0 0 16px}
.gpage .bubble{width:100%;box-sizing:border-box;border:2px solid var(--gold);border-inline-start:7px solid var(--gold2bg,var(--gold2));border-radius:14px;padding:10px 14px;box-shadow:0 2px 6px rgba(20,31,51,.08)}
.gpage .bubble small{display:block;margin-top:6px;padding-top:6px;border-top:1px dashed var(--line);color:var(--mut)}
.gold-sec{margin:6px 0 16px}
.gsteps{padding:4px 2px 8px}
.gsteps-h{color:#d5dceb;font-size:15px;margin:0 0 10px}
.gstep{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #2a3b5c;color:#9fb0c9}
.gstep:last-child{border-bottom:0}
.gstep b{display:block;font-size:16.5px;line-height:1.6}
.gstep-n{flex:none;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:900;font-size:17px;border:2px solid #2a3b5c;color:#9fb0c9}
.gstep-d{font-size:14.5px;line-height:1.8;margin-top:2px}
.gstep.now{color:#F4F1E8}.gstep.now b{color:#F9C445}
.gstep.now .gstep-n{border-color:#F9C445;background:#F9C445;color:#101929}
.gstep.done .gstep-n{border-color:#F9C445;color:#F9C445}
.gstep.done b{color:#d5dceb}
.gmark{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;margin-bottom:12px;background:var(--ink2);border:2px solid var(--gold);border-inline-start:7px solid var(--gold2bg,var(--gold2));border-radius:14px;box-shadow:0 2px 6px rgba(20,31,51,.08)}
.gmark-t{display:flex;flex-direction:column;gap:3px;min-width:0}
.gmark-t b{font-size:16px;line-height:1.5}
.gmark-t small{color:var(--mut);font-size:13px}
.gdate{white-space:nowrap}
.gdate bdi{unicode-bidi:isolate}
.gmark-n{flex:none;display:flex;flex-direction:column;align-items:center;min-width:64px;padding:6px 10px;border-radius:12px;background:var(--gold);color:var(--ink2)}
.gmark-n b{font-size:24px;line-height:1.1}
.gmark-n small{font-size:11.5px;opacity:.85}
.gmark-n.none{background:var(--ink3);color:var(--mut)}
`;

/** ✈️ «دز الرابط لولي أمرك بالتليگرام» (طلب قصي العميري 2026-12-08، يطلع إذا مشغّل المفتاح وولي الأمر بعده مو مربوط):
 *  الزر يفتح التليگرام والرسالة جاهزة ويا الرابط، الطالب يختار ولي أمره ويدز. ولي الأمر يدوس الرابط ← «ابدأ» ← ينربط */
function TgShare({ tg, pin }: { tg: { url: string; web: string; copy: string }; pin: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(tg.copy); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* النسخ ما مسموح هنا */ } };
  return (
    <div className="wrap"><div className="card"><div className="form">
      <div className="gsteps-h" style={{ color: "#F9C445", fontWeight: 800, fontSize: 17 }}>✈️ اربط ولي أمرك بالتليگرام</div>
      <div className="gstep now"><span className="gstep-n">1</span><div><b>دوس الزر الجوه</b><div className="gstep-d">ينفتح التليگرام والرسالة مكتوبة جاهزة ويا الرابط. اختار ولي أمرك ودز.</div></div></div>
      <div className="gstep"><span className="gstep-n">2</span><div><b>ولي أمرك يدوس الرابط</b><div className="gstep-d">وبعدها الزر الأزرق «ابدأ» (START). ما يكتب أي شي.</div></div></div>
      <div className="gstep"><span className="gstep-n">3</span><div><b>يوصلك «✅ انربط ولي أمرك»</b><div className="gstep-d">ودرجاتك توصله بالتليگرام أول بأول.</div></div></div>
      <a className="gkey" style={{ textAlign: "center", textDecoration: "none", marginTop: 10 }} href={tg.url}>✈️ دز الرابط لولي أمرك بالتليگرام</a>
      <button type="button" className="gkey" style={{ marginTop: 10 }} onClick={() => void copy()}>{copied ? "✅ انسخت، الصقها لولي أمرك" : "📋 انسخ الرسالة والرابط"}</button>
      <div className="exhint" style={{ marginTop: 8 }}>ما انفتح التليگرام؟ <a href={tg.web} style={{ color: "#F9C445" }}>دوس هنا</a>.{pin && " ولو ولي أمرك ما عنده تليگرام: ياخذ الرمز السري من قصي العميري ويكتبه هنا جوه."}</div>
    </div></div></div>
  );
}

/** 🔢 خطوات ولي الأمر على تطبيق ابنه، مرقمة */
function Steps({ now }: { now: 1 | 2 | 3 }) {
  const steps = [
    { t: "ولي الأمر ياخذ الرمز السري", d: <>رمز من <b>4 أرقام</b> ينطيه <b>قصي العميري</b> لولي الأمر نفسه، مو للطالب. يطلبه منه بالتلفون لو بالمركز.</> },
    { t: "ولي الأمر يكتب الرمز هنا", d: <>يدوس الأرقام الأربعة جوه، وبعدين <b>«🔓 افتح»</b>.</> },
    { t: "ولي الأمر يشوف الدرجة ويستلمها", d: <>كل درجة جديدة تطلع هنا. يدوس <b>«✅ استلمت»</b> تحتها، وبعدها الطالب يشوف درجته.</> },
  ];
  return (
    <div className="wrap"><div className="gsteps">
      <div className="gsteps-h">هاي الصفحة لولي الأمر بس. ثلاث خطوات:</div>
      {steps.map((x, i) => {
        const n = i + 1, st = n < now ? "done" : n === now ? "now" : "";
        return (
          <div key={n} className={"gstep " + st}>
            <span className="gstep-n">{st === "done" ? "✓" : n}</span>
            <div><b>{x.t}</b>{st !== "done" && <div className="gstep-d">{x.d}</div>}</div>
          </div>
        );
      })}
    </div></div>
  );
}

/** يلصق رابط ولي الأمر (اللي بيه d=...) وتنفتح الصفحة بيه، وينحفظ بالتلفون */
function PasteLink() {
  const [v, setV] = useState("");
  const [bad, setBad] = useState(false);
  const go = () => {
    const m = /[?&]d=([^&\s]+)/.exec(v.trim());
    if (!m) { setBad(true); return; }
    const d = decodeURIComponent(m[1]);
    try { localStorage.setItem("qm_gd", d); } catch { /* بلا ذاكرة */ }
    location.href = `/store/guardian?d=${encodeURIComponent(d)}`;
  };
  return (
    <div className="wrap"><div className="card"><div className="form">
      <div className="exhint">الصق هنا رابط ولي الأمر اللي وصلك (لو صوّر الكيو آر وانسخ الرابط)، مرة وحدة بس:</div>
      <input dir="ltr" value={v} onChange={(e) => { setV(e.target.value); setBad(false); }} placeholder="https://..." />
      {bad && <div className="exhint exbad">هذا مو رابط ولي الأمر. الرابط الصحيح بيه «guardian?d=»</div>}
      <button type="button" className="btn" disabled={!v.trim()} onClick={go}>🔓 افتح بالرابط</button>
    </div></div></div>
  );
}

/** 📲 ولي الأمر على تلفونه: إذا بعده بالمتصفح، خطوة وحدة يحطها على الشاشة. ومن يفتح من الأيقونة: زر الإشعارات بس */
// 🌐 رابط ولي الأمر انفتح داخل الواتساب لو التليگرام (متصفحهم الداخلي ما يضيف للشاشة): ننقله وحده لكروم (طلبه 2026-12-04)
//   الأندرويد: رابط intent:// يفتح نفس الصفحة بكروم. إذا ماكو كروم يرجع لنفس الصفحة ويا nc=1 حتى ما يدور.
//   الآيفون: x-safari-https:// يفتح بسفاري بالزر بس (أبل ما تسمح بالتثبيت التلقائي، وهاي الحركة ما تشتغل بكل البرامج).
//   بس لرابط تلفون ولي الأمر (d=)، مو لصفحة «👨‍👧 ولي الأمر» داخل تطبيق الطالب (t=).
type Bip = Event & { prompt: () => Promise<void> };
let earlyBip: Bip | null = null;
if (typeof window !== "undefined") window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); earlyBip = e as Bip; window.dispatchEvent(new Event("qm-bip")); });
function inAppBrowser(): "android" | "ios" | "" {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent;
  const q = new URLSearchParams(location.search);
  if (!q.get("d") || q.get("t") || q.get("gx")) return "";
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone || matchMedia("(display-mode: standalone)").matches) return "";
  if (/Android/i.test(ua)) return /; wv\)|WhatsApp|Telegram|Instagram|FBAN|FBAV|FB_IAB|Snapchat|Line\//i.test(ua) ? "android" : "";
  const ios = /iPhone|iPad|iPod/.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
  if (!ios || /CriOS|FxiOS|EdgiOS/.test(ua)) return "";
  return /WhatsApp|Telegram|Instagram|FBAN|FBAV|Line\//i.test(ua) || !/Safari\//.test(ua) ? "ios" : "";
}
function outsideUrl(kind: "android" | "ios"): string {
  if (kind === "ios") return `x-safari-${location.href}`;
  const q = new URLSearchParams(location.search);
  q.set("nc", "1");
  const back = `${location.origin}${location.pathname}?${q}`;
  const go = new URLSearchParams(location.search);
  go.set("gx", "1");
  return `intent://${location.host}${location.pathname}?${go}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(back)};end`;
}

function OwnPhone({ kid, busy, pushed, enablePush }: { kid: string; busy: boolean; pushed: boolean; enablePush: () => void }) {
  // 👦👧 «ابني» لو «بنتي» حسب الطالب (طلبه 2026-12-04)
  const your = kid === "بنتي" ? "بنتك" : "ابنك";
  const [env, setEnv] = useState<{ standalone: boolean; ios: boolean; installed: boolean } | null>(null);
  const [install, setInstall] = useState<(Event & { prompt: () => Promise<void> }) | null>(null);
  const [inApp, setInApp] = useState<"android" | "ios" | "">("");
  const [again, setAgain] = useState(false);
  // 🌐 الواتساب والتليگرام بالأندرويد يفتحون «نافذة كروم» جوه البرنامج: شكلها كروم بالضبط، فالصفحة ما تعرفها،
  //    والأندرويد ما يخلي الصفحة تطلع منها بلا دوسة. فإذا ما طلع عرض التثبيت مال كروم خلال ثانيتين ونص، يطلع زر كبير فوگ
  //    «🌐 افتح بكروم» (طلبه 2026-12-04: «ما نقلت لي الكروم وحدها»)
  useEffect(() => {
    const ua = navigator.userAgent;
    const q = new URLSearchParams(location.search);
    if (!/Android/i.test(ua) || /SamsungBrowser/i.test(ua) || !q.get("d") || q.get("t") || q.get("gx")) return;
    if (earlyBip) return;
    const t = setTimeout(() => { if (!earlyBip) setInApp((v) => v || "android"); }, 2500);
    const got = () => clearTimeout(t);
    window.addEventListener("qm-bip", got);
    return () => { clearTimeout(t); window.removeEventListener("qm-bip", got); };
  }, []);
  useEffect(() => {
    setInApp(inAppBrowser());
    const nav = navigator as Navigator & { standalone?: boolean };
    const standalone = !!nav.standalone || matchMedia("(display-mode: standalone)").matches;
    // 📲 ضافها للشاشة مرة وحدة: ينحفظ، فمربع «خلي الدرجات على شاشة تلفونك» ما يرجع يطلع حتى لو فتح الرابط بالمتصفح (طلبه 2026-12-04)
    let installed = standalone;
    try { if (standalone) localStorage.setItem("qm_ginst", "1"); installed ||= localStorage.getItem("qm_ginst") === "1"; } catch { /* بلا ذاكرة */ }
    setEnv({ standalone, installed: installed && !earlyBip, ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1) });
    const forget = () => { try { localStorage.removeItem("qm_ginst"); } catch { /* */ } };
    if (earlyBip) { setInstall(earlyBip); forget(); }
    const on = () => { if (earlyBip) { setInstall(earlyBip); forget(); setEnv((v) => v && !v.standalone ? { ...v, installed: false } : v); } };
    const done = () => { try { localStorage.setItem("qm_ginst", "1"); } catch { /* */ } setEnv((v) => v && { ...v, installed: true }); };
    window.addEventListener("qm-bip", on);
    window.addEventListener("appinstalled", done);
    return () => { window.removeEventListener("qm-bip", on); window.removeEventListener("appinstalled", done); };
  }, []);
  if (!env) return null;
  // 🔔 الإشعارات: الآيفون يحتاج الأيقونة على الشاشة أول، بس الأندرويد يشتغل من كروم عادي. فبالأندرويد المربع يطلع على طول،
  //    حتى لو الإضافة للشاشة ما مشت (طلبه 2026-12-04: «الأندرويد ما طلب مني إشعارات»). داخل الواتساب ما يشتغل، فهناك بعد الكروم
  const pushBox = pushed ? null : (
    <div className="wrap"><div className="card"><div className="form">
      <div className="exlabel" style={{ fontSize: 19 }}>🔔 {env.standalone ? "خطوة أخيرة: " : ""}حتى يوصلك إشعار بكل درجة</div>
      <button type="button" className="btn" disabled={busy} onClick={enablePush}>🔔 فعّل الإشعارات</button>
      <div className="exhint">إذا سألك التلفون، اضغط «سماح».</div>
    </div></div></div>
  );
  const pushHere = !env.standalone && !env.ios && !inApp ? pushBox : null;
  // ضافها: بس الدرجات، ويا سطر صغير إذا مسح الأيقونة (طلبه 2026-12-04: «بالأبل مجرد رابط ينفتح، ماكو شي يخليني أثبت»)
  if (!env.standalone && env.installed && !again) return (
    <>
      {pushHere}
      <div className="wrap"><button type="button" className="exbtn" style={{ width: "100%" }} onClick={() => setAgain(true)}>📲 ما لگيت أيقونة «درجات {kid}» بشاشة تلفونك؟ اضغط هنا</button></div>
    </>
  );
  const big = { fontSize: 18, lineHeight: 1.9 } as const;
  if (!env.standalone) return (
    <>
    {pushHere}
    <div className="wrap"><div className="card"><div className="form">
      <div className="exlabel" style={{ fontSize: 19 }}>📲 خلي درجات {your} على شاشة تلفونك</div>
      {inApp && !(inApp === "android" && install) && (
        <>
          <div className="exhint" style={{ fontSize: 17 }}>{inApp === "ios" ? "الصفحة مفتوحة داخل برنامج المحادثة، ومنه ما تنضاف للشاشة. اضغط هنا حتى تنفتح بسفاري:" : "أول شي اضغط هذا الزر حتى تنفتح الصفحة بكروم (من الواتساب لو التليگرام ما تنضاف للشاشة):"}</div>
          <a className="btn" href={outsideUrl(inApp)} style={{ display: "block", textAlign: "center", textDecoration: "none" }}>{inApp === "ios" ? "🧭 افتح بسفاري" : "🌐 افتح بكروم"}</a>
          {inApp === "ios" && <div className="exhint">إذا ما انفتح: اضغط <b>⋯</b> لو <b>⬆️</b> ← <b>«فتح في Safari»</b>.</div>}
        </>
      )}
      {!env.ios && install ? (
        <button type="button" className="btn" onClick={() => void install.prompt()}>📲 ضيفها لشاشة تلفوني</button>
      ) : env.ios ? (
        <ol style={big}>
          <li>إذا انفتحت داخل الواتساب لو التليگرام (فوگ اكو <b>«تم»</b> لو <b>✕</b>): اضغط البوصلة <b>🧭</b> تحت لو <b>«فتح في Safari»</b>، لأن من داخلهن ما تنضاف للشاشة.</li>
          <li>بسفاري اضغط <b>☰</b> تحت (لو زر المشاركة <b>⬆️</b>).</li>
          <li>اضغط <b>«مشاركة»</b>.</li>
          <li>انزل شوية واضغط <b>«إضافة إلى الشاشة الرئيسية»</b> ← <b>«إضافة»</b>.</li>
          <li>اطلع لشاشة تلفونك، وافتح أيقونة <b>«درجات {kid}»</b>.</li>
        </ol>
      ) : (
        <ol style={big}>
          <li>{inApp ? "إذا ما انفتحت بكروم وحدها" : "إذا الصفحة مفتوحة داخل الواتساب لو التليگرام (فوگ اكو ✕)"}: اضغط <b>⋮</b> فوگ ← <b>«فتح في Chrome»</b>.</li>
          <li>بكروم اضغط <b>⋮</b> فوگ ← <b>«إضافة إلى الشاشة الرئيسية»</b> لو <b>«تثبيت التطبيق»</b> ← <b>«إضافة»</b>.</li>
          <li>افتح أيقونة <b>«درجات {kid}»</b> من شاشة تلفونك.</li>
        </ol>
      )}
    </div></div></div>
    </>
  );
  return pushBox;
}
