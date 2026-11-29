"use client";
// 📷 قارئ كود الطالب (QS:...) بالكاميرا: نفس طريقة المحطة (صورة جديدة كل ربع ثانية، قارئ أندرويد الداخلي وإذا ما موجود jsQR).
// أول كود يبدي بـ QS: يرجع مرة وحدة وتنسد الكاميرا. يستعملها البيع بالمكتبة (طلبه 2026-11-29)
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { isStudentQr } from "../../lib/studentQr.ts";

type Det = { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> };

export default function QrScan({ onCode, onClose }: { onCode: (raw: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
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
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Det }).BarcodeDetector;
        let det: Det | null = null;
        try { det = BD ? new BD({ formats: ["qr_code"] }) : null; } catch { det = null; }
        let reading = false;
        const hit = (raw: string | undefined) => {
          if (!raw || done || !isStudentQr(raw)) return;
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
            void det.detect(canvas).then((codes) => hit(codes.map((c) => c.rawValue).find((x) => isStudentQr(x)))).catch(() => { det = null; }).finally(() => { reading = false; });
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
  return (
    <div className="card">
      <h2>📷 وجه الكاميرا على كيو آر الطالب</h2>
      <div className="exhint">الطالب يطلّع الكيو آر مالته من التطبيق: «الرئيسية» ← «🪪 الكيو آر مالتي»، لو «بطاقة الطالب»، لو صورته بالاستوديو.</div>
      {err ? <div className="exhint exbad">⚠️ {err}</div> : <video ref={video} playsInline muted style={{ width: "100%", borderRadius: 12, background: "#000", marginTop: 8 }} />}
      <button type="button" className="exbtn adtop" onClick={onClose}>✖ سد الكاميرا</button>
    </div>
  );
}
