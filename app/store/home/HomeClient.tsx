"use client";
// 🏠 الصفحة الرئيسية للطالب بالبوت: نفس رئيسية التطبيق بالضبط (طلبه 2026-12-08: «البوت يكون جاهز حالة التطبيق ضبط»).
// شعاره بالنص وحواليه دائرة أيقونات مرفوعة مثل أزرار الكيبورد، مقفولة بقفل ذهبي لحد ما يشتري،
// وتحتها عداد «باقي على امتحانك» وشريط «يهمك هسه». نفس الترتيب ونفس الصفحات اللي يفتحها التطبيق
import { useEffect, useState, type ReactNode } from "react";
import { closeApp, haptic, openOutside, deviceId, ownerView } from "../shared";
import BasicsCard, { type Basics } from "../BasicsCard";

type NowCard = { kind: string; title: string; text: string; go: "exams" | "inbox" | "orders"; hot?: boolean; atMs?: number; exam?: string; day?: string };
type List = {
  name: string; exams: boolean; ask: boolean; myq: boolean; notes?: boolean; board?: boolean; vote?: number; fresh?: boolean;
  link?: string | null; linkText?: string | null; linkCopy?: string | null; children?: string[]; viewAs?: boolean; show?: string[];
  needSched?: boolean; appGuard?: boolean; code?: string; lock?: string; basics?: Basics | null;
  owns?: boolean; codeWait?: boolean; chat?: number; now?: NowCard[]; full?: string; serial?: number | null; grade?: string;
};
type Reply = List & { url?: string; close?: boolean; error?: string; linked?: boolean; text?: string; copy?: string };

const svg = (body: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{body}</svg>;
const ICONS: Record<string, ReactNode> = {
  path: svg(<><circle cx="6" cy="18" r="2" /><circle cx="18" cy="6" r="2" /><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7" /></>),
  exams: svg(<><path d="M8.5 4.5h7M9 3h6v3H9z" /><path d="M15 4.5h2.5A1.5 1.5 0 0 1 19 6v13.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5V6a1.5 1.5 0 0 1 1.5-1.5H9" /><path d="M8.5 13.5l2.5 2.5 4.5-5" /></>),
  shop: svg(<><path d="M3 4h2.2l2.3 11.2h10.4L20 7.5H6" /><circle cx="9.5" cy="19.5" r="1.3" /><circle cx="16.5" cy="19.5" r="1.3" /></>),
  notes: svg(<><path d="M12 6.5C10 5 7 4.5 4 5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" /><path d="M12 6.5v14" /></>),
  chat: svg(<><rect x="3.5" y="5.5" width="17" height="13" rx="2" /><path d="M4 7l8 6 8-6" /></>),
  orders: svg(<><path d="M6 3.5h12v17l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3-2 1.3z" /><path d="M9 8h6M9 11.5h6M9 15h4" /></>),
  guardian: svg(<><circle cx="9" cy="8" r="3.2" /><circle cx="16.5" cy="10" r="2.4" /><path d="M3.5 19c.8-3.2 3-4.8 5.5-4.8s4.7 1.6 5.5 4.8" /><path d="M14.5 15.2c.6-.3 1.3-.4 2-.4 2 0 3.5 1.3 4 4.2" /></>),
  card: svg(<><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 14h2M14 18h2M18 18h2v2M16 16h2v2" /></>),
  me: svg(<><circle cx="12" cy="8.5" r="3.7" /><path d="M4.5 20c1-3.7 4-5.2 7.5-5.2s6.5 1.5 7.5 5.2" /></>),
  ask: svg(<><circle cx="12" cy="12" r="9" /><path d="M9.4 9.3a2.7 2.7 0 1 1 3.9 2.4c-.9.5-1.3 1.1-1.3 2" /><path d="M12 17h.01" /></>),
  board: svg(<><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 6l3 3" /></>),
};
const LOCK = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 10V8a5 5 0 0 1 10 0v2h.5A1.5 1.5 0 0 1 19 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5v-8A1.5 1.5 0 0 1 6.5 10zm2 0h6V8a3 3 0 0 0-6 0z" /></svg>;
// نفس ترتيب أيقونات التطبيق (home_screen.dart _PilotHome)
const ORBIT: { key: string; title: string }[] = [
  { key: "path", title: "مساري" }, { key: "exams", title: "الامتحانات" }, { key: "shop", title: "المتجر" }, { key: "notes", title: "الراصد" },
  { key: "chat", title: "رسائلي" }, { key: "orders", title: "مشترياتي" }, { key: "guardian", title: "ولي الأمر" }, { key: "card", title: "بطاقة الطالب" },
  { key: "me", title: "معلوماتي" }, { key: "ask", title: "سؤال علمي" }, { key: "board", title: "السبورة" },
];
// هذني يتبعن اختيار صاحب البوت (البوت احتياط): بالتليگرام يطلعن بس إذا فتحهن
const VIS = new Set(["path", "exams", "shop", "notes", "chat", "orders", "me", "ask", "board"]);

/** ورا أول امتحان: يحول الرابط لولي أمره، وولي الأمر يدوسه ويدوس START بس */
function GuardianGate({ link, text, copyText, recheck, busy }: { link: string; text: string; copyText: string; recheck: () => void; busy: boolean }) {
  const [copied, setCopied] = useState(false);
  const tgShare = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  async function copy() {
    try { await navigator.clipboard.writeText(copyText); setCopied(true); } catch { setCopied(false); }
  }
  return (
    <div className="card">
      <h2>🔒 اربط ولي أمرك حتى ينفتح حسابك</h2>
      <div className="hmlink">
        <div>خلصت أول امتحان 👏 هسه لازم ولي أمرك يربط حتى توصله درجاتك. سهلة:</div>
        <ol className="hmsteps">
          <li>دوس <b>📤 حوّل لولي أمرك</b>، واختار ولي أمرك من قائمة التليجرام، ودوس إرسال.</li>
          <li>ولي أمرك يدوس الرابط الأزرق، وبعدها الزر الأزرق <b>START</b> (أو <b>ابدأ</b>) اللي يطلع جوة الشاشة. بس هذا، ما يكتب شي.</li>
          <li>ارجع هنا ودوس «تأكدت».</li>
        </ol>
        <button type="button" className="btn" onClick={() => openOutside(tgShare)}>📤 حوّل لولي أمرك</button>
        <button type="button" className="btn ghost" onClick={() => void copy()}>{copied ? "✅ انتسخت، الصقها عند ولي أمرك" : "📋 انسخ الرسالة والرابط"}</button>
        <div className="hint">ولي أمرك ما عنده تليجرام؟ لازم ينزله أول، لأن الدرجات توصله عليه.</div>
        <button type="button" className="btn ghost" disabled={busy} onClick={recheck}>{busy ? "جاري التأكد..." : "🔄 ولي أمري ضغط Start، تأكدت"}</button>
      </div>
    </div>
  );
}

export default function HomeClient() {
  const [token, setToken] = useState("");
  const [data, setData] = useState<List | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [sheet, setSheet] = useState<"" | "card" | "guardian">("");
  const [guard, setGuard] = useState<Reply | null>(null);
  async function call(action: string, extra: Record<string, unknown> = {}): Promise<Reply | null> {
    setError("");
    try {
      const t = token || new URLSearchParams(location.search).get("t") || "";
      const res = await fetch("/api/home", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t, action, ...extra, device: await deviceId() }) });
      const j: Reply = await res.json();
      if (!res.ok) { setError(j.error ?? "صار خطأ، حاول مرة ثانية"); return null; }
      return j;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return null; }
  }
  useEffect(() => {
    setToken(new URLSearchParams(location.search).get("t") ?? "");
    void call("list").then((r) => { if (r) setData(r); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2600); return () => clearTimeout(t); }, [toast]);
  // صفحة ولي الأمر (من التطبيق بس): برابط الطالب نفسه
  const guardHref = () => `/store/guardian?t=${encodeURIComponent(new URLSearchParams(location.search).get("t") ?? "")}`;
  async function open(action: string) {
    if (busy) return;
    haptic();
    if (action === "card") { setSheet("card"); return; }
    if (action === "guardian") {
      if (data?.appGuard) { location.href = guardHref(); return; }
      setBusy(action);
      const r = await call("guardInfo");
      setBusy("");
      if (r) { setGuard(r); setSheet("guardian"); }
      return;
    }
    setBusy(action);
    const r = await call(action);
    if (r?.url) { location.href = r.url; return; }
    if (r?.close) closeApp();
    setBusy("");
  }
  async function recheck() {
    setBusy("check");
    const r = await call("list");
    if (r) {
      setData(r);
      if (r.link) setError("لسه ولي أمرك ما ضغط Start. دز له الرابط مرة ثانية.");
    }
    setBusy("");
  }
  const registered = !!data && !data.fresh && !data.children;
  const first = (data?.name ?? "").trim();
  // الأيقونات الظاهرة: من التطبيق كلها، وبالتليگرام اللي فتحها صاحب البوت (و«ولي الأمر» و«بطاقة الطالب» دايماً)
  const shownSet = new Set(data?.show ?? []);
  const items = ORBIT.filter((t) => (VIS.has(t.key) ? shownSet.has(t.key) || (t.key === "exams" && !!data?.needSched) : t.key === "card" ? !!data?.code : registered));
  const anyOpen = items.some((t) => VIS.has(t.key));
  // 🔒 نفس قفل التطبيق: قبل ما يشتري بس المتجر ومعلوماتي مفتوحات («مشترياتي» إذا طلبه ينتظر كوده).
  //    لازم يختار أوقاته: الامتحانات بس. ولي الأمر ما استلم 3 درجات: الامتحانات وولي الأمر بس
  function lockOf(key: string): string {
    if (!registered) return "";
    if (data?.lock) return key === "exams" || key === "guardian" ? "" : "🔒 ولي أمرك لازم يستلم درجاتك أول";
    if (data?.needSched) return key === "exams" ? "" : "🗓 اختار أوقات امتحاناتك أول من «الامتحانات»";
    if (data?.owns || key === "shop" || key === "me") return "";
    if (key === "orders" && data?.codeWait) return "";
    return data?.codeWait ? "🔒 تنفتح من تفعّل كود طلبك من «مشترياتي»" : "🔒 تنفتح من تشتري من المتجر";
  }
  const nowMs = Date.now();
  const cards = data?.now ?? [];
  const countdown = cards.find((c) => c.atMs && c.atMs > nowMs) ?? null;
  const strip = cards.filter((c) => c !== countdown);
  const goCard = (c: NowCard) => void open(c.go === "inbox" ? "inbox" : c.go === "orders" ? "orders" : "exams");
  const n = items.length, r = n > 8 ? 39 : 37;
  return (
    <div className="orbpage">
      <div className="orbhi">
        <small>أهلاً</small>
        <b>{first ? `${first} 🌷` : "🌷"}</b>
      </div>
      <div className="wrap">
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {/* 🔗 صاحب البوت فاتح حساب طالب برابط «افتح حسابه بتلفوني» */}
        {data && ownerView() && <div className="card warn exerr">👁 هذا حساب الطالب مفتوح عندك للفحص. ⚠️ أي شي تسويه هنا ينحسب على الطالب.</div>}
        {/* 👁 صاحب البوت يجرب كطالب: شريط يرجعه مدرس بدوسة */}
        {data?.viewAs && (
          <div className="card warn exerr">
            👁 إنت هسه تشوف التطبيق مثل الطالب. اسأل سؤال علمي من هنا، وبعدها ارجع مدرس وجاوبه من ⚙️ لوحة التحكم ← ❓ الأسئلة.
            <button type="button" className="btn adtop" disabled={!!busy} onClick={() => void call("endStudent").then((x) => { if (x) void call("list").then((y) => { if (y) setData(y); }); })}>↩️ ارجع مدرس</button>
          </div>
        )}
        {data?.children && (
          <div className="card">
            <h2>👨‍👧 متابعة الدرجات</h2>
            <div className="who">أنت ولي أمر: <b>{data.children.join("، ")}</b><br />الدرجات راح توصلك هنا بالمحادثة.</div>
          </div>
        )}
        {data?.link && data.appGuard && (
          <div className="card"><div className="form">
            <div className="who">🔒 <b>ولي أمرك لازم يربط حتى ينفتح حسابك.</b><br />خلي ولي أمرك يفتح صفحة «👨‍👧 ولي الأمر» على هذا التلفون ويحط رمزه السري. بعدها درجاتك توصله هناك.</div>
            <a className="btn" href={guardHref()}>👨‍👧 افتح صفحة ولي الأمر</a>
          </div></div>
        )}
        {data?.link && !data.appGuard && <GuardianGate link={data.link} text={data.linkText ?? ""} copyText={data.linkCopy ?? data.link} recheck={() => void recheck()} busy={busy === "check"} />}
        {/* 🔒 ولي الأمر ما استلم 3 درجات */}
        {data?.lock && (
          <div className="card warn"><div className="form" style={{ textAlign: "center" }}>
            <div style={{ fontSize: 48 }}>🔒</div>
            <div className="who" style={{ fontSize: 18, lineHeight: 1.8 }}>{data.lock}</div>
            {data.appGuard && <a className="btn" href={guardHref()}>👨‍👧 افتح صفحة ولي الأمر</a>}
            <button type="button" className="exbtn" disabled={!!busy} onClick={() => void recheck()}>🔄 تأكد: استلم؟</button>
          </div></div>
        )}
        {data?.basics && <BasicsCard need={data.basics} busy={!!busy} save={(b) => { setBusy("basics"); void call("setBasics", b).then(async (x) => { if (x) { const l = await call("list"); if (l) setData(l); } setBusy(""); }); }} />}
        {data?.needSched && !data.link && (
          <div className="card warn"><div className="who">🗓 قبل كل شي اختار أوقات امتحاناتك من «الامتحانات»، وبعدها ينفتحلك كلشي.</div></div>
        )}
        {data && !data.children && !anyOpen && (
          <div className="card"><div className="who">📱 كل خدماتنا صارت بتطبيق قصي العميري. درجاتك توصلك هنا بالمحادثة.</div></div>
        )}
      </div>
      {data && !data.children && anyOpen && (
        <div className="orbring">
          <div className="orbline" style={{ inset: `${50 - r}%` }} />
          <div className="orblogo"><img src="/logo.png" alt="قصي العميري" /></div>
          {items.map((t, i) => {
            const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
            const why = lockOf(t.key);
            const badge = t.key === "chat" ? data.chat ?? 0 : 0;
            return (
              <button type="button" key={t.key} className={"orbitem" + (why ? " locked" : "") + (n > 8 ? " many" : "")}
                style={{ left: `${50 + r * Math.cos(a)}%`, top: `${50 + r * Math.sin(a)}%` }}
                disabled={busy === t.key} onClick={() => (why ? (haptic(), setToast(why)) : void open(t.key))}>
                <span className="orbkey">
                  {ICONS[t.key]}
                  {why && <span className="orblock">{LOCK}</span>}
                  {badge > 0 && <span className="orbbadge">{badge > 99 ? "99+" : badge}</span>}
                </span>
                <span className="orbname">{busy === t.key ? "..." : t.title}</span>
              </button>
            );
          })}
        </div>
      )}
      {data && registered && anyOpen && (
        <div className="wrap">
          {countdown && <Countdown card={countdown} onOpen={() => void open("exams")} />}
          {!!strip.length && (
            <>
              <div className="orbnowt">يهمك هسه</div>
              <div className="orbnow">
                {strip.map((c, i) => (
                  <button type="button" key={i} className={"orbnc" + (c.hot ? " hot" : "")} onClick={() => goCard(c)}>
                    <b>{c.title}</b>
                    <span>{c.text}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {sheet === "card" && data?.code && <BadgeCard code={data.code} name={data.full || data.name} serial={data.serial ?? null} grade={data.grade ?? ""} onClose={() => setSheet("")} />}
      {sheet === "guardian" && guard && (
        <div className="hm-codebox" onClick={() => setSheet("")}>
          <div className="orbsheet" onClick={(e) => e.stopPropagation()}>
            {guard.linked
              ? <div className="card"><h2>👨‍👧 ولي الأمر</h2><div className="who">✅ ولي أمرك مربوط. درجاتك توصله بالتليگرام أول بأول.</div></div>
              : <GuardianGate link={guard.link ?? ""} text={guard.text ?? ""} copyText={guard.copy ?? guard.link ?? ""} busy={busy === "guardian"}
                  recheck={() => { setBusy("guardian"); void call("guardInfo").then((x) => { if (x) setGuard(x); if (x && !x.linked) setError("لسه ولي أمرك ما ضغط Start. دز له الرابط مرة ثانية."); setBusy(""); }); }} />}
            <button type="button" className="exbtn adtop" onClick={() => setSheet("")}>✖ سد</button>
          </div>
        </div>
      )}
      {toast && <div className="orbtoast" onClick={() => setToast("")}>{toast}</div>}
    </div>
  );
}

/** ⏳ «باقي على امتحانك»: شعاره يدور، وتحته الأيام والساعات والدقايق والثواني بمربعات مثل أزرار الكيبورد */
function Countdown({ card, onOpen }: { card: NowCard; onOpen: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const left = (card.atMs ?? 0) - now;
  if (left <= 0) return null;
  const sec = Math.floor(left / 1000), d = Math.floor(sec / 86400), h = Math.floor(sec / 3600) % 24, m = Math.floor(sec / 60) % 60, s = sec % 60;
  const two = (x: number) => String(x).padStart(2, "0");
  return (
    <button type="button" className="orbcd" onClick={onOpen}>
      <img className="orbspin" src="/logo.png" alt="" />
      <b className="orbcdt">⏳ باقي على امتحانك</b>
      <b className="orbcdn">{card.exam || card.title}</b>
      <span className="orbkeys">
        {d > 0 && <span><b>{d}</b><small>يوم</small></span>}
        <span><b>{two(h)}</b><small>ساعة</small></span>
        <span><b>{two(m)}</b><small>دقيقة</small></span>
        <span><b>{two(s)}</b><small>ثانية</small></span>
      </span>
      <small className="orbcdd">{card.day || card.text}</small>
    </button>
  );
}

/** 🪪 بطاقة الطالب: نفس شكل التطبيق (شارة معلقة بشريط ذهبي). الكيو آر نفسه اللي تقراه المكتبة وجهاز الحضور */
function BadgeCard({ code, name, serial, grade, onClose }: { code: string; name: string; serial: number | null; grade: string; onClose: () => void }) {
  const [src, setSrc] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => { void import("qrcode").then((Q) => Q.toDataURL(code, { margin: 1, width: 720, errorCorrectionLevel: "M" })).then(setSrc); }, [code]);
  async function save() {
    try {
      const blob = await (await fetch(src)).blob();
      const file = new File([blob], "بطاقة-الطالب.png", { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      // الآيفون: نافذة المشاركة ← «حفظ الصورة». غيره: ينزل الملف
      if (nav.canShare?.({ files: [file] })) { await nav.share({ files: [file], title: "بطاقة الطالب" }); return; }
      const a = document.createElement("a"); a.href = src; a.download = "بطاقة-الطالب.png"; a.click();
      setMsg("✅ نزل الكيو آر. إذا ما لگيته بالاستوديو، سوّيله سكرين شوت");
    } catch { setMsg("سوّيله سكرين شوت، حتى يكون عندك بلا نت"); }
  }
  return (
    <div className="orbbadgepage">
      <button type="button" className="orbx" onClick={onClose} aria-label="سد">✕</button>
      <div className="orbstrap" />
      <div className="orbclip" />
      <div className="orbidcard">
        <div className="orbhole" />
        <img className="orbidlogo" src="/logo.png" alt="" />
        <div className="orbavatar">{ICONS.me}</div>
        <b className="orbidname">{name}</b>
        {serial ? <b className="orbidserial">{serial}</b> : null}
        {grade && <span className="orbidgrade">{grade}</span>}
        <div className="orbqr">{src ? <img src={src} alt="الكيو آر مالتي" /> : <span>جاري التجهيز...</span>}</div>
      </div>
      <small className="orbidfoot">بطاقة الطالب · طلّعها للمكتبة ولجهاز الحضور</small>
      <button type="button" className="btn orbsave" disabled={!src} onClick={() => void save()}>⬇️ احفظها بالاستوديو</button>
      {msg && <div className="orbidmsg">{msg}</div>}
    </div>
  );
}
