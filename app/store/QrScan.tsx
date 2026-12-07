"use client";
// 📷 قارئ كود الطالب (QS:...) بالكاميرا: نفس طريقة المحطة (صورة جديدة كل ربع ثانية، قارئ أندرويد الداخلي وإذا ما موجود jsQR).
// أول كود يبدي بـ QS: يرجع مرة وحدة وتنسد الكاميرا. يستعملها البيع بالمكتبة (طلبه 2026-11-29)
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { isStudentQr } from "../../lib/studentQr.ts";

type Det = { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> };

/** accept: شنو يقبل (الأصل كود الطالب). full: الكاميرا تغطي الشاشة كلها (كود وصل الطلب بمشترياتي، طلبه 2026-12-06) */
export default function QrScan({ onCode, onClose, accept = isStudentQr, title = "📷 وجه الكاميرا على كيو آر الطالب", hint = "الطالب يطلّع الكيو آر مالته من التطبيق: «الرئيسية» ← «🪪 الكيو آر مالتي»، لو «بطاقة الطالب»، لو صورته بالاستوديو.", full = false }:
  { onCode: (raw: string) => void; onClose: () => void; accept?: (raw: string) => boolean; title?: string; hint?: string; full?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  // 🌟 لحد ما تشتغل الكاميرا: لوگو قصي العميري، مو شكل الفيديو الرمادي (طلبه 2026-12-07)
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null, timer: ReturnType<typeof setInterval> | null = null, off = false, done = false;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
        if (off) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setReady(true);
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Det }).BarcodeDetector;
        let det: Det | null = null;
        try { det = BD ? new BD({ formats: ["qr_code"] }) : null; } catch { det = null; }
        let reading = false;
        const hit = (raw: string | undefined) => {
          if (!raw || done || !accept(raw)) return;
          done = true;
          try { navigator.vibrate?.(80); } catch { /* ما يهتز */ }
          onCode(raw);
        };
        timer = setInterval(() => {
          if (done || reading || !v.videoWidth) return;
          const s = Math.min(1, 1280 / v.videoWidth);
          canvas.width = v.videoWidth * s; canvas.height = v.videoHeight * s;
          const g = canvas.getContext("2d", { willReadFrequently: true })!;
          g.drawImage(v, 0, 0, canvas.width, canvas.height);
          if (det) {
            reading = true;
            void det.detect(canvas).then((codes) => hit(codes.map((c) => c.rawValue).find((x) => accept(x)))).catch(() => { det = null; }).finally(() => { reading = false; });
            return;
          }
          const d = g.getImageData(0, 0, canvas.width, canvas.height);
          hit(jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" })?.data);
        }, 250);
      } catch (e) {
        setErr(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? "ما سمحت للكاميرا. اسمحلها من إعدادات المتصفح وجرب مرة ثانية" : "الكاميرا ما انفتحت");
      }
    })();
    return () => { off = true; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (full) return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, background: "#000", display: "flex", flexDirection: "column" }}>
      {err ? <div className="exhint exbad" style={{ margin: "auto 16px", textAlign: "center" }}>⚠️ {err}</div>
        : <video ref={video} playsInline muted poster={BLANK} style={{ flex: 1, width: "100%", objectFit: "cover", minHeight: 0, background: "#101929" }} />}
      {!err && !ready && <Wait />}
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "18px 16px", textAlign: "center", color: "#FFC947", fontWeight: 800, fontSize: 17, background: "linear-gradient(#000c,#0000)" }}>{title}</div>
      {ready && <div style={{ position: "absolute", left: "50%", top: "50%", width: "64vw", height: "64vw", maxWidth: 320, maxHeight: 320, transform: "translate(-50%,-50%)", border: "3px solid #F9C445", borderRadius: 22, boxShadow: "0 0 0 2000px rgba(0,0,0,.35)", pointerEvents: "none" }} />}
      <button type="button" onClick={onClose} style={{ position: "absolute", bottom: 24, left: "50%", transform: "translateX(-50%)", borderRadius: 14, border: "1px solid #33476e", background: "linear-gradient(180deg,#26375c,#1d2c47)", boxShadow: "0 4px 0 #CEA239", color: "#fff", fontFamily: "inherit", fontWeight: 800, fontSize: 16, padding: "12px 28px" }}>✖ سد الكاميرا</button>
    </div>
  );
  return (
    <div className="card">
      <h2>{title}</h2>
      <div className="exhint">{hint}</div>
      {err ? <div className="exhint exbad">⚠️ {err}</div> : <div style={{ position: "relative", marginTop: 8 }}><video ref={video} playsInline muted poster={BLANK} style={{ width: "100%", minHeight: 220, borderRadius: 12, background: "#101929", display: "block" }} />{!ready && <Wait />}</div>}
      <button type="button" className="exbtn adtop" onClick={onClose}>✖ سد الكاميرا</button>
    </div>
  );
}

/** صورة فاضية بدل شكل الفيديو الرمادي اللي يطلّعه الأندرويد قبل ما تشتغل الكاميرا */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
function Wait() {
  return (
    <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", alignContent: "center", gap: 14, background: "#101929", borderRadius: "inherit", pointerEvents: "none" }}>
      <img src="/app-logo.png" alt="" style={{ width: 110, height: 110, objectFit: "contain", animation: "qwait 1.2s ease-in-out infinite alternate" }} />
      <div style={{ color: "#F9C445", fontWeight: 800, fontSize: 16 }}>جاري فتح الكاميرا...</div>
      <style>{"@keyframes qwait{from{opacity:.55;transform:scale(.94)}to{opacity:1;transform:scale(1)}}@media (prefers-reduced-motion:reduce){img{animation:none!important}}"}</style>
    </div>
  );
}
