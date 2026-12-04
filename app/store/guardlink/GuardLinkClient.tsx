"use client";
// 👨‍👧 ربط ولي الأمر: كلام الشريط اللي يطلع بتطبيق الطالب (إذا ولي أمره مو مربوط)، ورقمك، والطريقة. يتغير بلا تحديث للتطبيق
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type Way = "wa" | "tg" | "call";
type Data = { notice: string; text: string; phone: string; way: Way; def: string; preview: { text: string; label: string; url: string } };

export default function GuardLinkClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/guardlink", "👨‍👧 ربط ولي الأمر");
  return (
    <>
      <AdminHeader title="👨‍👧 ربط ولي الأمر" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {data && <Body key={data.text + data.phone + data.way} data={data} busy={busy} call={call} />}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Body({ data, busy, call }: { data: Data; busy: boolean; call: (b: Record<string, unknown>) => Promise<Data | null> }) {
  const [text, setText] = useState(data.text);
  const [phone, setPhone] = useState(data.phone);
  const [way, setWay] = useState<Way>(data.way);
  return (
    <>
      <div className="exhint tmhint">
        الطالب اللي ولي أمره بعده ما مربوط يطلعله شريط بالصفحة الرئيسية بالتطبيق، بيه هذا الكلام وزر يفتح الطريقة اللي تختارها على رقمك.
        ولي الأمر يتواصل وياك، وإنت تدزله رابطه من ملف الطالب ← «📲 رابط ولي الأمر لتلفونه». أي تغيير هنا يطلع للطلاب بلا تحديث للتطبيق.
      </div>
      <div className="card">
        <div className="form">
          <label>الكلام (اكتب <b>{"{الرقم}"}</b> بالمكان اللي تريد يطلع بيه رقمك):</label>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="exbtn" onClick={() => setText(data.def)}>↩️ رجّع الكلام الأصلي</button>
          <label>رقمك:</label>
          <input dir="ltr" inputMode="numeric" placeholder="07XXXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <label>الطريقة اللي يتواصل بيها (وحدة بس):</label>
          <div className="seg">
            {([["wa", "💬 واتساب"], ["tg", "✈️ تليگرام"], ["call", "📞 اتصال عادي"]] as [Way, string][]).map(([k, l]) => (
              <button type="button" key={k} className={way === k ? "on" : ""} onClick={() => setWay(k)}>{l}</button>
            ))}
          </div>
          <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "save", text, phone, way })}>💾 احفظ</button>
        </div>
      </div>
      <div className="card">
        <h2>👀 هيچ يطلع للطالب هسه</h2>
        <div className="cpbox expad">
          <div>👨‍👧 {data.preview.text}</div>
          <div className="adtop"><span className="exbtn">{data.preview.label}</span></div>
        </div>
      </div>
    </>
  );
}
