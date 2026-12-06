"use client";
// 👤 معلوماتي: معلومات الطالب المسجلة بالبوت (بدل الملف الشخصي القديم بالتطبيق)
// 🎨 الشكل ٣ (اختاره قصي العميري 2026-12-06): بطاقات كحلية بخط ذهبي فوگ، بكل بطاقة رمز، وأسطرها تحت بعض
import { useEffect, useState } from "react";
import { deviceId } from "../shared";
import { safeHtml } from "../chat/ChatClient";

type Group = { icon: string; rows: [string, string][] };
export default function MyInfoClient() {
  const [d, setD] = useState<{ name: string; html: string; groups?: Group[]; note: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: new URLSearchParams(location.search).get("t") ?? "", device: await deviceId(), action: "me" }) });
        const j = await res.json();
        if (!res.ok) setError(j.error ?? "صار خطأ"); else setD(j);
      } catch { setError("ماكو اتصال، حاول مرة ثانية"); }
    })();
  }, []);
  return (
    <div className="mi">
      <header><img src="/logo.png" alt="" /><h1>👤 معلوماتي</h1>{d?.name && <p>{d.name}</p>}</header>
      <div className="wrap">
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        {!d && !error && <div className="empty qload">جاري التحميل...</div>}
        {d?.groups ? (
          <>
            {d.groups.map((g) => (
              <div key={g.icon} className="micard">
                <span className="miic">{g.icon}</span>
                {g.rows.map(([k, v]) => <div key={k} className="miline"><small>{k}</small><b>{v || "—"}</b></div>)}
              </div>
            ))}
            <div className="minote">{d.note}</div>
          </>
        ) : d && <div className="card"><div className="form"><div style={{ whiteSpace: "pre-line", lineHeight: 2 }} dangerouslySetInnerHTML={{ __html: safeHtml(d.html) }} /><div className="exhint">{d.note}</div></div></div>}
      </div>
    </div>
  );
}
