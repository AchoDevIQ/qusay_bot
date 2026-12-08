"use client";
// 👨‍👧 ربط ولي الأمر: كلام الشريط اللي يطلع بتطبيق الطالب (إذا ولي أمره مو مربوط)، ورقمك، والطريقة. يتغير بلا تحديث للتطبيق
import { GUARD_LINK_ON } from "../../../lib/guardLinkFlag";
import { useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type Way = "wa" | "tg" | "call" | "link";
type Data = { notice: string; text: string; phone: string; way: Way; tg: string; defs: Record<Way, string>; preview: { text: string; label: string; url: string }; tgOn?: boolean; pinOn?: boolean };

export default function GuardLinkClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/guardlink", "👨‍👧 ربط ولي الأمر");
  return (
    <>
      <AdminHeader title="👨‍👧 ربط ولي الأمر" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && <Body key={data.text + data.phone + data.way + data.tg} data={data} busy={busy} call={call} />}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

// حقول كبيرة وواضحة (طلبه 2026-12-04: «خلي الكلام اللي اكتبه داخل حقول كبيرة»)
const BIG: React.CSSProperties = { width: "100%", boxSizing: "border-box", fontSize: 18, padding: "12px 14px", borderRadius: 12, border: "2px solid var(--line, #ccc)" };
const LBL: React.CSSProperties = { fontSize: 16, fontWeight: 700, marginTop: 14, display: "block" };

function Body({ data, busy, call }: { data: Data; busy: boolean; call: (b: Record<string, unknown>) => Promise<Data | null> }) {
  const [text, setText] = useState(data.text);
  const [phone, setPhone] = useState(data.phone);
  const [way, setWay] = useState<Way>(data.way);
  const [tg, setTg] = useState(data.tg);
  // تبديل الطريقة يبدل الكلام الأصلي وياها، بس إذا الكلام مو مكتوب بإيدك
  const pick = (k: Way) => { if (Object.values(data.defs).includes(text)) setText(data.defs[k]); setWay(k); };
  return (
    <>
      {/* ✈️ مفتاح «الطالب يربط ولي أمره بالتليگرام» (طلب قصي العميري 2026-12-08) */}
      <div className="card">
        <h2>✈️ الطالب يربط ولي أمره بالتليگرام</h2>
        <div className="exhint" style={{ fontSize: 15, lineHeight: 1.8 }}>
          {data.tgOn ? "🟢 شغّال" : "⚪️ مطفي"}. إذا شغّال: بصفحة «ولي الأمر» بتطبيق الطالب يطلع زر «✈️ دز الرابط لولي أمرك بالتليگرام».
          الطالب يدوسه ← ينفتح التليگرام والرسالة جاهزة ← يختار ولي أمره ويدز ← ولي الأمر يدوس الرابط و«ابدأ» ← ينربط، ودرجاته توصله بالتليگرام ويا «✅ استلمت».
          الزر يختفي من ينربط ولي الأمر (بالتليگرام لو بالرمز). الرمز السري يبقى طريقة ثانية مثل ما هو.
          ⚠️ الطالب يگدر يدز الرابط لتلفونه الثاني بدل أبوه، فتوصل الدرجات إله هو.
        </div>
        <button type="button" className="btn" style={{ fontSize: 17, padding: "12px 0", marginTop: 10 }} disabled={busy} onClick={() => void call({ action: data.tgOn ? "tgOff" : "tgOn" })}>{data.tgOn ? "⏹ طفّيه" : "▶️ شغّله"}</button>
      </div>
      {/* 🔑 مفتاح «ولي الأمر يكتب الرمز بتطبيق ابنه» (طلب قصي العميري 2026-12-08) */}
      <div className="card">
        <h2>🔑 ولي الأمر يكتب الرمز بتطبيق ابنه</h2>
        <div className="exhint" style={{ fontSize: 15, lineHeight: 1.8 }}>
          {data.pinOn ? "🟢 شغّال" : "⚪️ مطفي"}. إذا شغّال: بصفحة «ولي الأمر» بتطبيق الطالب تطلع الخطوات الثلاث وأزرار الأرقام، وولي الأمر يكتب الرمز اللي تنطيه من ملف الطالب.
          إذا طفيته: الصفحة تبين بس طريقة التليگرام. ولي الأمر اللي فتح بالرمز قبل يبقى مربوط ويگدر يفتح ودرجاته توصله.
          وإذا الثنين مطفيات: صفحة «ولي الأمر» ما يطلع بيها ولا شي للطالب.
        </div>
        <button type="button" className="btn" style={{ fontSize: 17, padding: "12px 0", marginTop: 10 }} disabled={busy} onClick={() => void call({ action: data.pinOn ? "pinOff" : "pinOn" })}>{data.pinOn ? "⏹ طفّيه" : "▶️ شغّله"}</button>
      </div>
      <div className="exhint tmhint">
        الطالب اللي ولي أمره بعده ما مربوط يطلعله شريط بالصفحة الرئيسية بالتطبيق، بيه هذا الكلام وزر يفتح الطريقة اللي تختارها على رقمك.
        ولي الأمر يتواصل وياك، وإنت تدزله رابطه من ملف الطالب ← «📲 رابط ولي الأمر لتلفونه». أي تغيير هنا يطلع للطلاب بلا تحديث للتطبيق.
        وبـ«📋 الطالب ينسخ الرابط»: الزر ينسخ رسالة بيها رابط ولي أمره وخطوات التنزيل، والطالب يلصقها ويدزها لولي أمره بالبرنامج اللي يريده (تليگرام، واتساب، انستا...). وهو نفس الرابط اللي بملف الطالب، فإذا ما وصل لولي الأمر تنطيه نفسه.
      </div>
      <div className="card">
        <div className="form">
          <label style={LBL}>1️⃣ الطريقة اللي يتواصل بيها ولي الأمر (وحدة بس):</label>
          <div className="seg">
            {([["wa", "💬 واتساب"], ["tg", "✈️ تليگرام"], ["call", "📞 اتصال عادي"], ...(GUARD_LINK_ON ? [["link", "📋 الطالب ينسخ الرابط"]] : [])] as [Way, string][]).map(([k, l]) => (
              <button type="button" key={k} className={way === k ? "on" : ""} onClick={() => pick(k)}>{l}</button>
            ))}
          </div>
          {way === "link" ? <div className="exhint">⚠️ الطالب يگدر يفتح الرابط بنفسه بدل ما يدزه، وساعتها الدرجات توصله هو والشريط يختفي. فخابر ولي الأمر وتأكد إنه وصله.</div> : <>
            <label style={LBL}>2️⃣ رقمك:</label>
            <input style={BIG} dir="ltr" inputMode="numeric" placeholder="07XXXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </>}
          {way === "tg" && <>
            <label style={LBL}>✈️ معرفك بتليگرام (إذا رقمك مخفي بتليگرام، ولي الأمر يوصلك بالمعرف):</label>
            <input style={BIG} dir="ltr" placeholder="@qusay_math" value={tg} onChange={(e) => setTg(e.target.value)} />
            <div className="exhint">إذا كتبت المعرف، الزر يفتح المعرف، ومكان {"{الرقم}"} بالكلام يطلع المعرف. إذا تركته فارغ، يفتح رقمك.</div>
          </>}
          <label style={LBL}>3️⃣ الكلام اللي يطلع للطالب{way !== "link" && <> (اكتب <b>{"{الرقم}"}</b> بالمكان اللي تريد يطلع بيه رقمك)</>}:</label>
          <textarea style={{ ...BIG, minHeight: 150, lineHeight: 1.7 }} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="exbtn" onClick={() => setText(data.defs[way])}>↩️ رجّع الكلام الأصلي</button>
          <button type="button" className="btn" style={{ fontSize: 18, padding: "14px 0", marginTop: 12 }} disabled={busy} onClick={() => void call({ action: "save", text, phone, way, tg })}>💾 احفظ</button>
        </div>
      </div>
      <div className="card">
        <h2>👀 هيچ يطلع للطالب هسه</h2>
        <div className="cpbox expad" style={{ fontSize: 17, lineHeight: 1.8 }}>
          <div>👨‍👧 {data.preview.text}</div>
          <div className="adtop"><span className="exbtn">{data.preview.label}</span></div>
        </div>
      </div>
    </>
  );
}
