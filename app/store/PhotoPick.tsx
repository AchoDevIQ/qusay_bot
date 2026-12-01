"use client";
// اختيار صورة الجواب: أول مرة يختار كاميرا أو استوديو، والبوت يتذكر اختياره ويطلعله نفس الزر بعدين.
// الكاميرا تنفتح داخل الصفحة مباشرة (بدون قائمة الموبايل)، وإذا الموبايل ما سمح، ترجع للطريقة العادية.
// ماكو ملفات: الطالب لازم يصور ورقته.
// 🔄 قبل ما ترتفع: رسالة كبيرة «شوف ورقتك عدلة؟» ويا زر «↻ دوّر» لكل صورة (طلبه 2026-12-01: الصورة المدورة ما تنقرا صح
// بالتصحيح، والتدوير هنا ببلاش، بالتلفون نفسه)
import { useEffect, useState } from "react";
import LiveCamera from "./LiveCamera";
import { donePicking, markPicking } from "./picking";

export type Way = "camera" | "gallery";
const KEY = "qmathPickWay";
const LABEL: Record<Way, string> = { camera: "📷 الكاميرا", gallery: "🖼 الاستوديو" };

function savedWay(): Way | null {
  try { const w = localStorage.getItem(KEY); return w === "camera" || w === "gallery" ? w : null; } catch { return null; }
}
/** آيفون: زر الاستوديو دائماً يطلع قائمة (مكتبة الصور / التقاط صورة / اختيار ملف)، وهذا من آبل ما ينشال */
const isIos = () => { try { return /iPhone|iPad|iPod/i.test(navigator.userAgent) || (window as unknown as { Telegram?: { WebApp?: { platform?: string } } }).Telegram?.WebApp?.platform === "ios"; } catch { return false; } };
/** تدوير الصورة بالتلفون نفسه (ببلاش): deg مع عقرب الساعة */
async function turnFile(f: File, deg: number): Promise<File> {
  if (!(deg % 360)) return f;
  try {
    const bmp = await createImageBitmap(f);
    const side = deg % 180 !== 0;
    const cv = document.createElement("canvas");
    cv.width = side ? bmp.height : bmp.width; cv.height = side ? bmp.width : bmp.height;
    const c = cv.getContext("2d")!;
    c.translate(cv.width / 2, cv.height / 2); c.rotate((deg * Math.PI) / 180); c.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, "image/jpeg", 0.9));
    return blob ? new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" }) : f;
  } catch { return f; }
}

/** «شوف ورقتك عدلة؟»: كل صورة ويا «↻ دوّر»، وما ترتفع إلا من يگول عدلة */
function TurnCheck({ files, onOk, onBack }: { files: File[]; onOk: (f: File[]) => void; onBack: () => void }) {
  const [rot, setRot] = useState<number[]>(() => files.map(() => 0));
  const [urls, setUrls] = useState<string[]>([]);
  const [work, setWork] = useState(false);
  useEffect(() => { const u = files.map((f) => URL.createObjectURL(f)); setUrls(u); return () => u.forEach((x) => URL.revokeObjectURL(x)); }, [files]);
  async function ok() {
    setWork(true);
    const out = await Promise.all(files.map((f, i) => turnFile(f, rot[i])));
    setWork(false);
    onOk(out);
  }
  return (
    <div className="gk-modal" style={{ alignItems: "flex-start", overflowY: "auto" }}>
      <div className="card expad" style={{ width: "min(640px,100%)", border: "3px solid #F6C94A" }}>
        <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.6, textAlign: "center" }}>⚠️ شوف ورقتك قبل ما ترسلها</div>
        <div style={{ fontSize: 17, lineHeight: 1.8, margin: "8px 0", textAlign: "center" }}>الكتابة لازم تكون <b>عدلة</b>، مو بالعرض ولا مقلوبة.<br />الورقة المدورة <b>ما تتصحح</b>.<br />إذا مو عدلة دوس «↻ دوّر» لحد ما تصير عدلة.</div>
        {files.map((f, i) => (
          <div key={i} className="adtop" style={{ textAlign: "center" }}>
            <div style={{ height: 300, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", background: "#fff", borderRadius: 10 }}>
              <img src={urls[i]} alt="ورقتك" style={{ maxWidth: rot[i] % 180 ? 300 : "100%", maxHeight: rot[i] % 180 ? "100%" : 300, transform: `rotate(${rot[i]}deg)`, transition: "transform .2s" }} />
            </div>
            <button type="button" className="exbtn adtop" style={{ width: "auto", fontSize: 18 }} onClick={() => setRot((r) => r.map((x, j) => (j === i ? (x + 90) % 360 : x)))}>↻ دوّر{files.length > 1 ? ` الصورة ${i + 1}` : ""}</button>
          </div>
        ))}
        <button type="button" className="btn adtop" style={{ fontSize: 18 }} disabled={work} onClick={() => void ok()}>{work ? "جاري التجهيز..." : "✅ الكتابة عدلة، أرسلها"}</button>
        <button type="button" className="exbtn adtop" onClick={onBack}>📷 أصوّرها من جديد</button>
      </div>
    </div>
  );
}

function saveWay(w: Way) { try { localStorage.setItem(KEY, w); } catch { /* المتصفح مانع الحفظ */ } }

/** gallery=false: الكاميرا بس، بدون استوديو (صاحب البوت يقرر من إعدادات الامتحانات) */
export default function PhotoPick({ onFiles, multiple = false, busy = false, label, gallery = true }: { onFiles: (files: File[]) => void; multiple?: boolean; busy?: boolean; label?: string; gallery?: boolean }) {
  const [way, setWay] = useState<Way | null>(null);
  const [choose, setChoose] = useState(false);
  const [cam, setCam] = useState(false);
  // الموبايل ما سمح بالكاميرا داخل الصفحة: زر الكاميرا يصير زر الموبايل العادي
  const [nativeCam, setNativeCam] = useState(false);
  const [err, setErr] = useState("");
  const [ios, setIos] = useState(false);
  // 🔄 الصور تنتظر «عدلة؟» قبل ما ترتفع
  const [check, setCheck] = useState<File[] | null>(null);
  const ask = (f: File[]) => setCheck(f);
  useEffect(() => { setWay(gallery ? savedWay() : "camera"); setIos(isIos()); }, [gallery]);
  function use(w: Way) { saveWay(w); setWay(w); setChoose(false); }
  function got(list: FileList | null, w: Way) {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/i.test(f.name));
    if (!list?.length) return;
    use(w);
    if (!files.length) { setErr("لازم صورة"); return; }
    setErr("");
    ask(multiple ? files : files.slice(0, 1));
  }
  const fileButton = (w: Way, cls: string, text: string) => (
    <label key={w} className={cls}>{text}
      <input type="file" hidden multiple={multiple && w === "gallery"} accept="image/*"
        {...(w === "camera" ? { capture: "environment" as const } : {})}
        onClick={markPicking} onChange={(e) => { donePicking(); const l = e.target.files; got(l, w); e.target.value = ""; }} />
    </label>
  );
  const button = (w: Way, cls: string, text: string) =>
    w === "camera" && !nativeCam
      ? <button key={w} type="button" className={cls} disabled={busy} onClick={() => { markPicking(); use("camera"); setCam(true); }}>{text}</button>
      : fileButton(w, cls, text);
  return (
    <div className="pkwrap">
      {cam && <LiveCamera onClose={() => { donePicking(); setCam(false); }} onFail={() => { setCam(false); setNativeCam(true); setErr("الموبايل ما سمح بفتح الكاميرا هنا. دوس 📷 الكاميرا مرة ثانية"); }}
        onShot={(f) => { donePicking(); setCam(false); setErr(""); ask([f]); }} />}
      {check && <TurnCheck files={check} onOk={(f) => { setCheck(null); onFiles(f); }} onBack={() => setCheck(null)} />}
      {!way || choose ? (
        <>
          {!way && <div className="exhint">منين تريد تجيب الصورة؟ البوت يتذكر اختيارك للمرات الجاية.</div>}
          <div className="exline">{(["camera", "gallery"] as Way[]).map((w) => button(w, "exbtn", LABEL[w]))}</div>
        </>
      ) : (
        <div className="exline">
          {button(way, "btn", label ? `${LABEL[way]} · ${label}` : LABEL[way])}
          {gallery && <button type="button" className="exbtn" onClick={() => setChoose(true)}>🔄 غيّر الطريقة</button>}
        </div>
      )}
      {ios && gallery && (way === "gallery" || !way || choose) && <div className="exhint">🖼 بالآيفون، من تدوس الاستوديو تطلع قائمة صغيرة: اختار «مكتبة الصور».</div>}
      {err && <div className="err">⚠️ {err}</div>}
    </div>
  );
}
