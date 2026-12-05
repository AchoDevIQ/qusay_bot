"use client";
// المشترك بين صفحات المتجر: قراءة البيانات من الرابط، والإرسال للبوت عن طريق Telegram WebApp
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { frameZoom } from "./multi/panes";

type TgWebApp = {
  ready(): void; expand(): void; setHeaderColor(c: string): void; setBackgroundColor(c: string): void;
  sendData(s: string): void; HapticFeedback?: { selectionChanged(): void };
  isVersionAtLeast?(v: string): boolean;
  showScanQrPopup?(p: { text?: string }, cb: (text: string) => boolean | void): void;
};
const tg = () => (window as unknown as { Telegram?: { WebApp?: TgWebApp } }).Telegram?.WebApp;

/** يفتح كاميرا تليجرام لقراءة QR. يرجع false إذا الجهاز ما يدعمها */
export function scanQr(text: string, onText: (t: string) => boolean | void) {
  const w = tg();
  if (!w?.showScanQrPopup || !w.isVersionAtLeast?.("6.4")) return false;
  try { w.showScanQrPopup({ text }, onText); return true; } catch { return false; }
}

export function TelegramInit() {
  return (
    // ملف تيليگرام من سيرفرنا (public/telegram-web-app.js): telegram.org محجوب بالعراق، وبالآيباد ويا البروكسي الصفحة ما توصله،
    // فچان ما يشتغل التكبير ولا المربع ⛶ (طلب الأستاذ 2026-11-24). النسخة الأصلية من telegram.org بدون تغيير
    <Script src="/telegram-web-app.js" strategy="afterInteractive" onReady={() => {
      const w = tg();
      try { w?.ready(); w?.expand(); w?.setHeaderColor("#101929"); w?.setBackgroundColor("#101929"); } catch { /* نسخة تليجرام قديمة */ }
    }} />
  );
}

// الصفحة تكبر وتصغر كلها وياها الأيقونات، والحجم يبقى محفوظ على نفس الجهاز
const ZOOMS = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
// الحجم الافتراضي أكبر من الأصل، والمفتاح جديد حتى الكل يبدي بيه
const DEFAULT_ZOOM = 1.15;
const ZOOM_KEY = "pageZoom2";
// الصفحات داخل «فتح أكثر من صفحة»: كل وحدة إلها حجمها، وتتصغر حتى تدخل بمكانها
const FRAME_ZOOM_KEY = "pageZoomFrame";
const inFrame = () => { try { return window.self !== window.top; } catch { return true; } };
type FullApp = { isFullscreen?: boolean; isExpanded?: boolean; isVersionAtLeast?(v: string): boolean; requestFullscreen?(): void; exitFullscreen?(): void; expand?(): void; onEvent?(n: string, f: () => void): void; offEvent?(n: string, f: () => void): void };
export function PageTools() {
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [canFull, setCanFull] = useState(false);
  const [full, setFull] = useState(false);
  // السبورة (والمتعددة) ما تتكبر: التكبير يخربط مكان الكتابة تحت الإصبع
  const path = usePathname() ?? "";
  const multi = /^\/store\/(multi|board)/.test(path);
  // 📱 جوه تطبيق الطالب (طلبه 2026-12-04: «الطالب شو يسوي بهاي؟»): لا تكبير ولا ملء شاشة، الأزرار تختفي والحجم الأصلي
  const [inApp, setInApp] = useState(false);
  // وصفحة تسجيل التطبيق (/store/appreg) تنفتح بس من التطبيق، حتى قبل ما يصير عنده حساب (طلبه 2026-12-06: «شيل هذن المربعات»)
  useEffect(() => { setInApp(!!appKey() || path.startsWith("/store/appreg")); }, [path]);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(inFrame() ? FRAME_ZOOM_KEY : ZOOM_KEY));
      if (ZOOMS.includes(saved)) setZoom(saved);
    } catch { /* المتصفح مانع الحفظ */ }
    let off = () => {};
    let tries = 0;
    const t = setInterval(() => {
      const w = tg() as unknown as FullApp | undefined;
      if (w?.isVersionAtLeast) {
        clearInterval(t);
        // المربع ⛶ يطلع بكل تيليگرام (طلب الأستاذ 2026-11-24: بالحاسبة موجود وبالآيباد لا): إذا ملء الشاشة مو مدعوم
        // بنسخته (لو انرفض)، يكبّر الصفحة لأعلى طول يگدر عليه
        const changed = () => setFull(!!w.isFullscreen);
        const failed = () => { try { w.expand?.(); } catch { /* نسخة قديمة */ } };
        w.onEvent?.("fullscreenChanged", changed);
        w.onEvent?.("fullscreenFailed", failed);
        off = () => { w.offEvent?.("fullscreenChanged", changed); w.offEvent?.("fullscreenFailed", failed); };
        setFull(!!w.isFullscreen);
        setCanFull(true);
      } else if (++tries > 25) clearInterval(t);
    }, 200);
    return () => { clearInterval(t); off(); };
  }, []);
  // صفحة التبويبات نفسها ما تتكبر أبداً: كل صفحة جواها تتكبر لحالها، حتى ما ينحسب التكبير مرتين
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => { (root.style as unknown as { zoom: string }).zoom = String(multi || inApp ? 1 : inFrame() ? frameZoom(zoom, window.innerWidth) : zoom); };
    apply();
    if (!inFrame()) return;
    root.style.overflowX = "hidden";
    document.body.style.overflowX = "clip";
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [zoom, multi, inApp]);
  function step(d: number) {
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + d))];
    setZoom(next);
    try { localStorage.setItem(inFrame() ? FRAME_ZOOM_KEY : ZOOM_KEY, String(next)); } catch { /* المتصفح مانع الحفظ */ }
  }
  const w = () => tg() as unknown as FullApp | undefined;
  if (inApp) return null;
  return (
    <div className="ptools" role="group" aria-label="حجم الصفحة">
      {!multi && <button type="button" aria-label="تكبير" disabled={zoom === ZOOMS.at(-1)} onClick={() => step(1)}>A+</button>}
      {!multi && <button type="button" aria-label="تصغير" disabled={zoom === ZOOMS[0]} onClick={() => step(-1)}>A−</button>}
      {canFull && <button type="button" aria-label={full ? "تصغير الشاشة" : "ملء الشاشة"} onClick={() => {
        const a = w();
        if (full) return a?.exitFullscreen?.();
        try { if (a?.isVersionAtLeast?.("8.0") && a.requestFullscreen) a.requestFullscreen(); else a?.expand?.(); } catch { a?.expand?.(); }
      }}>{full ? "↙️" : "⛶"}</button>}
    </div>
  );
}

export function haptic() {
  try { tg()?.HapticFeedback?.selectionChanged(); } catch { /* مو مدعوم */ }
}
/** يفتح رابط واتساب أو تليجرام خارج الصفحة */
export function openOutside(url: string, phoneBrowser = false) {
  const w = tg() as unknown as { openLink?(u: string, o?: { try_browser?: string }): void; openTelegramLink?(u: string): void; platform?: string } | undefined;
  try {
    if (url.startsWith("https://t.me/") && w?.openTelegramLink) return w.openTelegramLink(url);
    // phoneBrowser: بالأندرويد نطلب كروم نفسه، مو متصفح تليگرام الداخلي (الصوت ما يشتغل بيه)
    if (w?.openLink) return phoneBrowser && /android/.test(w.platform ?? "") ? w.openLink(url, { try_browser: "chrome" }) : w.openLink(url);
  } catch { /* نسخة قديمة */ }
  window.open(url, "_blank");
}
/** يسد الصفحة: بالتطبيق يرجع للمحادثة، وبتليگرام يسدها. false: متصفح عادي (اللابتوب) ماكو شي يتسد، فالصفحة تگول هي (طلبه 2026-12-01) */
export function closeApp(): boolean {
  // جوه التطبيق ماكو «سد»: نرجع لمحادثة البوت، وهناك تطلع رسائله (تأكيد الطلب وغيره)
  const k = appKey();
  if (k) {
    let t = "";
    try { t = new URLSearchParams(location.search).get("t") ?? sessionStorage.getItem("qm_t") ?? ""; } catch { /* */ }
    location.href = `/store/chat?t=${encodeURIComponent(t)}&app=${k}`;
    return true;
  }
  const w = tg() as unknown as { close?: () => void; initData?: string } | undefined;
  if (!w?.initData) return false;
  try { w.close?.(); } catch { /* مو مدعوم */ }
  return true;
}
export function sendToBot(o: unknown) {
  const s = JSON.stringify(o);
  const w = tg();
  if (w?.sendData) w.sendData(s); else alert(s);
}

function readData<T>(): T | null {
  try {
    const d = new URLSearchParams(location.search).get("d")!;
    const b = atob(d.replace(/-/g, "+").replace(/_/g, "/"));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0))));
  } catch { return null; }
}
/** البيانات تجي من البوت داخل الرابط، وتتقرأ بالمتصفح بعد التحميل */
export function useBotData<T>(fallback: T): T | null {
  const [d, setD] = useState<T | null>(null);
  useEffect(() => { setD(readData<T>() ?? fallback); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return d;
}

export const fmt = (n: number) => n.toLocaleString("en-US") + " د.ع";
const AR_DIGIT = /[٠-٩۰-۹]/;
export const AR_NAME_ERR = "اكتب اسمك الرباعي (أربع كلمات على الأقل) بالحروف العربية فقط";
export function nameOk(name: string) {
  const words = name ? name.split(" ") : [];
  return words.length >= 4 && words.every((w) => /^[ء-ْٰ-ۓ]+$/.test(w));
}
export const cleanName = (s: string) => s.trim().replace(/\s+/g, " ");
export const cleanPhone = (s: string) => s.replace(/[\s-]/g, "");
export function phoneErr(v: string) {
  if (!v) return "اكتب رقم الهاتف";
  if (AR_DIGIT.test(v)) return "اكتب الرقم بالأرقام الإنجليزية مو العربية (مثل 07701234567)";
  if (!/^07\d{9}$/.test(v)) return "الرقم لازم يكون 11 رقم ويبدأ بـ 07";
  return "";
}
export const liveDigitErr = (v: string) => (AR_DIGIT.test(v) ? "اكتب الرقم بالأرقام الإنجليزية مو العربية" : "");
export type Errs = Record<string, string>;
/** ينزل لأول خطأ بالفورمة. يرجع true إذا أكو أخطاء */
/** أول غلط: الصفحة تنزل للحقل نفسه، تأشره بإطار أحمر يرمش، وتحط المؤشر بيه (طلبه 2026-12-01: «يوديني على الغلط») */
export function scrollToFirst(e: Errs) {
  const first = Object.keys(e).find((k) => e[k]);
  if (!first) return false;
  requestAnimationFrame(() => {
    const msg = document.getElementById("e_" + first);
    const field = msg?.previousElementSibling as HTMLElement | null;
    (field ?? msg)?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (field) {
      field.classList.remove("errflash");
      void field.offsetWidth;
      field.classList.add("errflash");
      const input = field.matches("input,select,textarea") ? field : field.querySelector("input,select,textarea");
      setTimeout(() => (input as HTMLElement | null)?.focus({ preventScroll: true }), 400);
    }
  });
  return true;
}

export function Err({ id, errs }: { id: string; errs: Errs }) {
  return <div className="err" id={"e_" + id}>{errs[id] ?? ""}</div>;
}
export function Seg({ options, value, onPick, disabled, wrap }: {
  options: { v: string; label: string }[]; value: string; onPick: (v: string) => void; disabled?: boolean; wrap?: boolean;
}) {
  return (
    <div className={"seg" + (wrap ? " wrap2" : "")}>
      {options.map((o) => (
        <button key={o.v} type="button" disabled={disabled} className={value === o.v ? "on" : ""} onClick={() => { haptic(); onPick(o.v); }}>{o.label}</button>
      ))}
    </div>
  );
}
export const CURR_OPTS = [{ v: "عربي", label: "عربي" }, { v: "إنجليزي", label: "إنجليزي" }];
export const SIDE_OPTS = [{ v: "الرصافة", label: "الرصافة" }, { v: "الكرخ", label: "الكرخ" }];

export function PhoneInput({ id, value, onChange, errs, setErrs }: {
  id: string; value: string; onChange: (v: string) => void; errs: Errs; setErrs: (f: (e: Errs) => Errs) => void;
}) {
  return (
    <>
      <input className="ltr" inputMode="tel" maxLength={13} placeholder="07XXXXXXXXX" autoComplete="off" value={value}
        onChange={(ev) => { onChange(ev.target.value); const msg = liveDigitErr(ev.target.value); setErrs((e) => ({ ...e, [id]: msg })); }} />
      <Err id={id} errs={errs} />
    </>
  );
}

/** مفتاح باب التطبيق: الصفحة اللي انفتحت من تطبيق قصي يجيها ?app=، وينحفظ للصفحات اللي بعدها بنفس الجلسة */
export function appKey(): string {
  try {
    const q = new URLSearchParams(location.search).get("app") ?? "";
    if (/^[0-9a-f]{32}$/.test(q)) { sessionStorage.setItem("qm_app", q); return q; }
    return sessionStorage.getItem("qm_app") ?? "";
  } catch { return ""; }
}
/** 👁 صاحب البوت فاتح حساب الطالب برابط «افتح حسابه بتلفوني» (?ov=): ينحفظ بالتبويب حتى يبقى بكل صفحاته */
export function ownerView(): string {
  try {
    const q = new URLSearchParams(location.search).get("ov") ?? "";
    if (/^\d{9,11}\.[0-9a-f]{64}$/.test(q)) { sessionStorage.setItem("qm_ov", q); return q; }
    return sessionStorage.getItem("qm_ov") ?? "";
  } catch { return ""; }
}
/** نوع الجهاز هسه، للروابط: من تلگرام، أو app.<مفتاح> إذا الصفحة جوه التطبيق */
export function platformNow(): string {
  const k = appKey();
  if (k) return `app.${k}`;
  const ov = ownerView();
  if (ov) return `own.${ov}`;
  return (window as unknown as { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp?.platform ?? "";
}

/** نوع الجهاز مثل ما يگوله تلگرام (android / ios / tdesktop / web ...). السكربت يتحمل بعد الصفحة فننتظره شوية.
 *  جوه التطبيق: app.<مفتاح> */
let platformPromise: Promise<string> | null = null;
export function platform(): Promise<string> {
  const k = appKey();
  if (k) return Promise.resolve(`app.${k}`);
  const ov = ownerView();
  if (ov) return Promise.resolve(`own.${ov}`);
  platformPromise ??= new Promise((ok) => {
    let tries = 0;
    const read = () => (window as unknown as { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp?.platform ?? "";
    const t = setInterval(() => { const p = read(); if (p || ++tries > 25) { clearInterval(t); ok(p); } }, 120);
  });
  return platformPromise;
}

/** رقم هذا الجهاز: ينحفظ بذاكرة تلگرام على الجهاز نفسه (DeviceStorage)، وإذا ما موجودة بذاكرة الصفحة.
 *  صفحات الطالب تدزه ويا كل طلب، والسيرفر يقفل الحساب على أول جهاز */
type Store = { getItem(k: string, cb: (err: unknown, v?: string | null) => void): void; setItem(k: string, v: string, cb?: (err: unknown) => void): void };
let devicePromise: Promise<string> | null = null;
let deviceKnown = "";
/** رقم الجهاز لروابط الصور. جاهز بعد أول طلب للسيرفر، والصور تطلع بعده */
export const deviceNow = () => deviceKnown;
export function deviceId(): Promise<string> {
  if (devicePromise) return devicePromise;
  // جوه التطبيق: التطبيق نفسه يقفل الحساب على جهاز واحد، فنرسل مفتاحه بدل رقم الجهاز
  const ak = appKey();
  if (ak) { deviceKnown = `app-${ak}`; return (devicePromise = Promise.resolve(deviceKnown)); }
  const ov = ownerView();
  if (ov) { deviceKnown = `own-${ov}`; return (devicePromise = Promise.resolve(deviceKnown)); }
  devicePromise = (async () => {
    const KEY = "qm_device";
    const ds = (window as unknown as { Telegram?: { WebApp?: { DeviceStorage?: Store } } }).Telegram?.WebApp?.DeviceStorage;
    const fromDs = await new Promise<string>((ok) => {
      if (!ds) return ok("");
      const t = setTimeout(() => ok(""), 1500);
      try { ds.getItem(KEY, (err, v) => { clearTimeout(t); ok(!err && v ? String(v) : ""); }); } catch { clearTimeout(t); ok(""); }
    });
    let local = "";
    try { local = localStorage.getItem(KEY) ?? ""; } catch { /* بدون ذاكرة */ }
    const id = fromDs || local || (crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join(""));
    try { if (!fromDs) ds?.setItem(KEY, id, () => undefined); } catch { /* نسخة قديمة */ }
    try { if (local !== id) localStorage.setItem(KEY, id); } catch { /* بدون ذاكرة */ }
    deviceKnown = id;
    return id;
  })();
  return devicePromise;
}

/** خانة تاريخ تكتب التاريخ دايماً يوم/شهر/سنة ويا اسم اليوم (الأحد 3/1/2027)، مهما كانت لغة الجهاز.
 *  خانة التاريخ الأصلية شفافة فوكها، فالدوسة تفتح نفس منتقي التاريخ مال الجهاز */
export function DateInput({ value, onChange, min, label, placeholder = "اختار التاريخ" }: { value: string; onChange: (v: string) => void; min?: string; label?: string; placeholder?: string }) {
  const days = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const text = ok ? `${days[(new Date(`${value}T12:00:00`).getDay() + 6) % 7]} ${Number(value.slice(8, 10))}/${Number(value.slice(5, 7))}/${value.slice(0, 4)}` : placeholder;
  return (
    <span className="dateinput">
      <span className={ok ? "" : "dateph"}>📅 {text}</span>
      {/* الخانة الفارغة بالموبايل تصغر وما تنداس، فالدوسة تفتح المنتقي بنفسها */}
      <input type="date" aria-label={label ?? "التاريخ"} min={min} value={value} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.(); } catch { /* المنتقي مفتوح أصلاً */ } }} />
    </span>
  );
}
