"use client";
import { useState } from "react";
import { openOutside } from "./shared";

/** 📄 أسئلة الطالب اللي ما تنطبع ورقته بالمركز (مسرّع، مبطئ، مقدِّم، آيباد) ونسى تلفونه أو آيباده (طلبه 2026-12-05:
 *  «لازم تنفتح الأسئلة ويصير إرسال»): تنفتح عند المساعد، أو تنرسل لتلفون ثاني، أو تنقرا بكيو آر من أي تلفون */
export function PaperSend({ token, name, exam }: { token: string; name: string; exam: string }) {
  const [qr, setQr] = useState("");
  const [note, setNote] = useState("");
  const url = () => `${location.origin}/print/paper?k=${encodeURIComponent(token)}&view=1`;
  const send = async () => {
    const u = url();
    try {
      if (navigator.share) { await navigator.share({ title: `أسئلة ${name}: ${exam}`, url: u }); return; }
    } catch { return; /* سد نافذة الإرسال */ }
    try { await navigator.clipboard.writeText(u); setNote("✅ انتسخ رابط الأسئلة. الصقه بأي محادثة وارسله."); }
    catch { setNote("⚠️ هذا الجهاز ما يرسل. دوس «🔳 كيو آر الأسئلة» واقراه من التلفون الثاني."); }
  };
  const showQr = async () => {
    if (qr) { setQr(""); return; }
    const Q = await import("qrcode");
    setQr(await Q.toDataURL(url(), { margin: 2, width: 560, errorCorrectionLevel: "L" }));
  };
  return (
    <div className="adtop">
      <div className="exhint">📄 أسئلته ما مطبوعة بالمركز. إذا جهازه مو وياه، افتحها أو ارسلها لتلفون ثاني:</div>
      <div className="atrow">
        <button type="button" className="exbtn" onClick={() => openOutside(url())}>📄 افتح أسئلته هنا</button>
        <button type="button" className="exbtn" onClick={() => void send()}>📤 ارسل أسئلته</button>
        <button type="button" className="exbtn" onClick={() => void showQr()}>{qr ? "✖ سد الكيو آر" : "🔳 كيو آر الأسئلة"}</button>
      </div>
      {note && <div className="exhint">{note}</div>}
      {qr && <div style={{ textAlign: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt="كيو آر الأسئلة" style={{ width: "min(280px,100%)", borderRadius: 12, background: "#fff", marginTop: 8 }} />
        <div className="exhint">وجه كاميرا أي تلفون على الكيو آر، تنفتح أسئلة {name} بيه.</div>
      </div>}
    </div>
  );
}
