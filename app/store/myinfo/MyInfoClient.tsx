"use client";
// 👤 معلوماتي: معلومات الطالب المسجلة بالبوت (بدل الملف الشخصي القديم بالتطبيق)
// 🎨 الشكل ٣ (اختاره قصي العميري 2026-12-06): بطاقات كحلية بخط ذهبي فوگ، بكل بطاقة رمز، وأسطرها تحت بعض
// ✏️ المعلومات اللي قصي العميري فاتحها بالإعدادات (طلبه 2026-12-07): يمها «✏️ عدّل»، والطالب يغيرها بنفسه
import { useEffect, useState } from "react";
import { deviceId } from "../shared";
import { safeHtml } from "../chat/ChatClient";

type Group = { icon: string; rows: [string, string][] };
type Edit = { open: string[]; values: Record<string, string>; grades: string[]; govs: string[]; sides: string[] };
type Me = { name: string; html: string; groups?: Group[]; note: string; edit?: Edit | null; notice?: string };

/** اسم السطر بالبطاقة ← المعلومة */
const KEY_OF: Record<string, string> = { "الاسم": "name", "صفك بالمدرسة هذه السنة": "grade", "المحافظة": "gov", "العنوان": "area", "الهاتف 1": "phone1", "الهاتف 2": "phone2" };

export default function MyInfoClient() {
  const [d, setD] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function call(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: new URLSearchParams(location.search).get("t") ?? "", device: await deviceId(), ...body }) });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "صار خطأ"); return null; }
      setD(j);
      return j as Me;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return null; } finally { setBusy(false); }
  }
  useEffect(() => { void call({ action: "me" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const open = d?.edit?.open ?? [];
  const isOpen = (label: string) => open.includes(KEY_OF[label] ?? "") || (label === "المحافظة" && open.includes("gov"));
  const set = (k: string, v: string) => setForm((f) => ({ ...(f ?? {}), [k]: v }));
  const save = () => void call({ action: "selfSave", form }).then((r) => { if (r) { setForm(null); setNotice(r.notice ?? ""); setTimeout(() => setNotice(""), 3500); } });
  const e = d?.edit;
  return (
    <div className="mi">
      <header><img src="/logo.png" alt="" /><h1>👤 معلوماتي</h1>{d?.name && <p>{d.name}</p>}</header>
      <div className="wrap">
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        {!d && !error && <div className="empty qload">جاري التحميل...</div>}
        {notice && <div className="minote" style={{ color: "#F9C445", fontWeight: 800 }}>{notice}</div>}
        {d?.groups && !form ? (
          <>
            {d.groups.map((g) => (
              <div key={g.icon} className="micard">
                <span className="miic">{g.icon}</span>
                {g.rows.map(([k, v]) => <div key={k} className="miline"><small>{k}{isOpen(k) && <span style={{ color: "#F9C445" }}> · ✏️ تتعدل</span>}</small><b>{v || "—"}</b></div>)}
              </div>
            ))}
            {e && <button type="button" className="gkey mikey" disabled={busy} onClick={() => setForm({ ...e.values })}>✏️ عدّل معلوماتي</button>}
            <div className="minote">{d.note}</div>
          </>
        ) : d && !form && <div className="card"><div className="form"><div style={{ whiteSpace: "pre-line", lineHeight: 2 }} dangerouslySetInnerHTML={{ __html: safeHtml(d.html) }} /><div className="exhint">{d.note}</div></div></div>}
        {e && form && (
          <div className="micard miform">
            <span className="miic">✏️</span>
            {e.open.includes("name") && <label>الاسم الثلاثي<input value={form.name ?? ""} onChange={(x) => set("name", x.target.value)} maxLength={60} /></label>}
            {e.open.includes("grade") && <label>صفك بالمدرسة هذه السنة<select value={form.grade ?? ""} onChange={(x) => set("grade", x.target.value)}><option value="">اختار</option>{e.grades.map((g) => <option key={g}>{g}</option>)}</select></label>}
            {e.open.includes("gov") && <label>المحافظة<select value={form.gov ?? ""} onChange={(x) => set("gov", x.target.value)}><option value="">اختار</option>{e.govs.map((g) => <option key={g}>{g}</option>)}</select></label>}
            {e.open.includes("gov") && form.gov === "بغداد" && <label>جانب بغداد<select value={form.side ?? ""} onChange={(x) => set("side", x.target.value)}><option value="">اختار</option>{e.sides.map((g) => <option key={g}>{g}</option>)}</select></label>}
            {e.open.includes("area") && <label>العنوان<input value={form.area ?? ""} onChange={(x) => set("area", x.target.value)} maxLength={120} /></label>}
            {e.open.includes("phone1") && <label>الهاتف 1<input dir="ltr" inputMode="tel" value={form.phone1 ?? ""} onChange={(x) => set("phone1", x.target.value)} placeholder="07701234567" /><small>رقم دخولك للتطبيق ما يتغير وياه</small></label>}
            {e.open.includes("phone2") && <label>الهاتف 2<input dir="ltr" inputMode="tel" value={form.phone2 ?? ""} onChange={(x) => set("phone2", x.target.value)} placeholder="07701234567" /></label>}
            <button type="button" className="gkey mikey" disabled={busy} onClick={save}>{busy ? "⏳ جاري الحفظ..." : "✅ احفظ"}</button>
            <button type="button" className="gkey mikey ghost" disabled={busy} onClick={() => { setForm(null); setError(""); }}>↩️ رجوع</button>
          </div>
        )}
      </div>
      <style>{`
.mikey{display:block;width:100%;margin:14px 0 4px;border-radius:14px;background:linear-gradient(180deg,#2a3f7a,#22356a);border:1px solid #3a4f8a;box-shadow:0 5px 0 #F9C445,0 8px 14px rgba(0,0,0,.35);color:#fff;font:inherit;font-weight:800;font-size:16px;padding:13px;cursor:pointer}
.mikey:active:not(:disabled){transform:translateY(3px);box-shadow:0 2px 0 #F9C445}
.mikey.ghost{background:transparent;box-shadow:none;border-color:#33476e;color:#d5dceb}
.miform label{display:flex;flex-direction:column;gap:6px;margin:0 0 14px;font-size:14px;color:#9fb0c9;font-weight:700}
.miform input,.miform select{font:inherit;font-size:16px;color:#F4F1E8;background:#101929;border:1.5px solid #33476e;border-radius:12px;padding:11px 12px;width:100%;box-sizing:border-box}
.miform input:focus,.miform select:focus{outline:none;border-color:#F9C445}
.miform small{font-weight:400;font-size:12.5px}
`}</style>
    </div>
  );
}
