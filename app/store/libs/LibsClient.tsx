"use client";
// المكتبات: المبيعات، المحاسبة، الأرشيف، والحسابات
import { useState } from "react";
import { partsLine, type MoneyParts, type PriceLine } from "../../../lib/orderRules.ts";
import { AdminHeader, Confirm, DoorShare, MoneyBreakdown, PriceReport, StatusBar, useAdminApi } from "../adminPage";

type Tot = { n: number; total: number };
type Office = {
  id: number; name: string; lim: number; gov?: string; address?: string; phone?: string; shown?: boolean; today: Tot; yesterday: Tot; open: Tot & { parts: MoneyParts }; settled: number;
  users: { id: number; name: string }[]; archive: { id: number; amount: number; n: number; created: string; parts: MoneyParts | null }[];
};
type Sale = { id: number; time: string; name: string; total: number; items: string };
type Data = {
  today: string; offices: Office[]; notice: string; govs?: string[]; distributors?: Dist[]; products?: { id: number; name: string; wholesale?: number | null }[]; openId?: number; apk?: { link: string; qr: string };
  sales?: { officeId: number; title: string; rows: Sale[]; parts: MoneyParts; prices: PriceLine[] }; invite?: { officeId: number; code: string; link: string }; door?: { officeId: number; name: string; link: string; qr: string };
};
type Call = (b: Record<string, unknown>) => Promise<Data | null>;
type Dist = { id: number; name: string; phone: string; gov: string; note: string; total: number; paid: number; owes: number; sales: { id: number; product: string; lang: string; qty: number; price: number; total: number; at: string }[]; pays: { amount: number; at: string }[] };
const fmt = (n: number) => n.toLocaleString("en-US");

export default function LibsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/libs", "🏬 المكتبات");
  const [open, setOpen] = useState<number | null>(null);
  const [name, setName] = useState("");
  return (
    <>
      <AdminHeader title="🏬 المكتبات" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            {/* مكتبة مفتوحة: تطلع وحدها، والباقي يختفي (طلبه 2026-11-26) */}
            {open !== null && data.offices.some((o) => o.id === open) && <button type="button" className="btn ghost" onClick={() => setOpen(null)}>↩️ كل المكتبات</button>}
            {data.offices.filter((o) => open === null || o.id === open || !data.offices.some((x) => x.id === open)).map((o) => (
              <div className="card" key={o.id}>
                <button type="button" className="adchapter" onClick={() => setOpen(open === o.id ? null : o.id)}>
                  <span>🏪 {o.name}</span><small>اليوم: {fmt(o.today.total)} {open === o.id ? "▲" : "▼"}</small>
                </button>
                {open === o.id && <Panel key={o.name + o.lim} o={o} data={data} busy={busy} call={call} />}
              </div>
            ))}
            {open === null && <>
            {!data.offices.length && <div className="empty">ما أكو مكتبات بعد.</div>}
            {data.apk && (
              <div className="card expad" style={{ textAlign: "center" }}>
                <div className="exlabel">📲 تطبيق «قصي العميري» لجهاز المكتبة</div>
                <div className="exhint">بجهاز المكتبة صوّر هذا الرمز بالكاميرا، أو افتح المتصفح واكتب الرابط القصير. تطلع صفحة بيها زر «⬇️ نزّل التطبيق».</div>
                <img src={data.apk.qr} alt="" style={{ width: 180, background: "#fff", borderRadius: 12, margin: "8px auto" }} />
                <div dir="ltr" style={{ userSelect: "all", wordBreak: "break-all", fontSize: 13 }}>{data.apk.link}</div>
              </div>
            )}
            <div className="card expad adform">
              <div className="exlabel">➕ مكتبة جديدة</div>
              <input placeholder="اسم المكتبة" value={name} onChange={(e) => setName(e.target.value)} />
              <button type="button" className="btn" disabled={busy || !name.trim()} onClick={async () => {
                const r = await call({ action: "add", name });
                if (r) { setName(""); setOpen(r.openId ?? null); }
              }}>إضافة</button>
            </div>
            <Distributors list={data.distributors ?? []} products={data.products ?? []} busy={busy} call={call} />
            </>}
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Panel({ o, data, busy, call }: { o: Office; data: Data; busy: boolean; call: Call }) {
  const [name, setName] = useState(o.name);
  const [gov, setGov] = useState(o.gov ?? "");
  const [address, setAddress] = useState(o.address ?? "");
  const [phone, setPhone] = useState(o.phone ?? "");
  const [shown, setShown] = useState(o.shown !== false);
  const placeSame = gov === (o.gov ?? "") && address === (o.address ?? "") && phone === (o.phone ?? "") && shown === (o.shown !== false);
  const [lim, setLim] = useState(String(o.lim));
  const [uid, setUid] = useState("");
  const [uname, setUname] = useState("");
  const [kind, setKind] = useState("today");
  const sales = data.sales?.officeId === o.id ? data.sales : null;
  const invite = data.invite?.officeId === o.id ? data.invite : null;
  const show = (k: string) => { setKind(k); void call({ action: "sales", id: o.id, kind: k }); };
  return (
    <div className="form">
      <div className="adstats adstats2 adnopad">
        <div><b>{fmt(o.today.total)}</b>اليوم ({o.today.n})</div><div><b>{fmt(o.yesterday.total)}</b>البارحة ({o.yesterday.n})</div>
        <div><b>{fmt(o.open.total)}</b>غير محاسب ({o.open.n})</div><div><b>{fmt(o.settled)}</b>تحاسبتوا عليه</div>
      </div>
      <MoneyBreakdown parts={o.open.parts} title="غير المحاسب مقسم" />
      <div className="exfoot">
        <div className="exlabel">📍 مكانها للطلاب («وين أشتري؟» بالمتجر)</div>
        <select aria-label="المحافظة" value={gov} onChange={(e) => setGov(e.target.value)}>
          <option value="">المحافظة</option>
          {(data.govs ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <input placeholder="العنوان، مثلاً: بغداد الجديدة، قرب مدرسة..." value={address} onChange={(e) => setAddress(e.target.value)} />
        <input placeholder="رقم تلفونها" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <div className="seg">
          <button type="button" className={shown ? "on" : ""} onClick={() => setShown(true)}>👁 تطلع للطلاب</button>
          <button type="button" className={!shown ? "on" : ""} onClick={() => setShown(false)}>🙈 مخفية</button>
        </div>
        <button type="button" className="exbtn" disabled={busy || placeSame} onClick={() => void call({ action: "place", id: o.id, gov, address, phone, shown })}>💾 احفظ مكانها</button>
        <div className="exhint">تطلع للطالب بالمتجر بس إذا إلها عنوان لو تلفون، واللي بمحافظته أول.</div>
      </div>
      {!!o.open.n && <div className="exline"><Confirm label={`✅ استلمت ${fmt(o.open.total)}: تمت المحاسبة`} disabled={busy} onYes={() => void call({ action: "settle", id: o.id, amount: o.open.total })} /></div>}

      <div className="exfoot">
        <div className="exlabel">📊 المبيعات</div>
        <div className="exline">
          <button type="button" className="exbtn" disabled={busy} onClick={() => show("today")}>اليوم</button>
          <button type="button" className="exbtn" disabled={busy} onClick={() => show("yesterday")}>البارحة</button>
          <button type="button" className="exbtn" disabled={busy} onClick={() => show("open")}>غير المحاسب عليها</button>
          <button type="button" className="exbtn" disabled={busy} onClick={() => show("all")}>كل المبيعات</button>
        </div>
        {sales && (
          <>
            <div className="exhint">{sales.title} · {sales.rows.length} بيعة</div>
            <MoneyBreakdown parts={sales.parts} />
            <PriceReport key={kind} lines={sales.prices} title="حسب السعر" open={kind === "all"} />
            {sales.rows.map((r) => <div key={r.id} className="adsale"><b>#{r.id} · {fmt(r.total)}</b> {r.name}<small>{r.time} · {r.items}</small></div>)}
            {!!sales.rows.length && <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "pdf", id: o.id, kind })}>📄 PDF</button>}
          </>
        )}
      </div>

      {!!o.archive.length && (
        <div className="exfoot">
          <div className="exlabel">🗂 الأرشيف</div>
          {o.archive.map((s) => (
            <div key={s.id} className="adsale adsplit">
              <span>{s.created.slice(0, 10)} · <b>{fmt(s.amount)}</b> ({s.n}){s.parts && <small>{partsLine(s.parts)}</small>}</span>
              <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "settlePdf", id: s.id })}>📄</button>
            </div>
          ))}
        </div>
      )}

      <div className="exfoot">
        <div className="exlabel">👥 الحسابات</div>
        {o.users.map((u) => (
          <div key={u.id} className="adsale adsplit">
            <span>{u.name}</span>
            <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "doorUser", user: u.id })}>🔗 بدون تليگرام</button>
            <Confirm label="🔄" disabled={busy} onYes={() => void call({ action: "doorUser", user: u.id, fresh: true })} />
            <Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "delUser", user: u.id })} />
          </div>
        ))}
        {!o.users.length && <div className="exhint">ما أكو حساب. ضيف حساب حتى يبيع.</div>}
        {data.door?.officeId === o.id && (
          <div style={{ textAlign: "center" }}>
            <img src={data.door.qr} alt="" style={{ width: 200, background: "#fff", borderRadius: 12 }} />
            <div className="exhint">رابط دخول {data.door.name} بدون تليگرام: يصوّر الرمز أو تنسخله الرابط، ويطلعله رمزه السري.</div>
            <DoorShare link={data.door.link} />
          </div>
        )}
        <NoTgUser officeId={o.id} busy={busy} call={call} />
        <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "invite", id: o.id })}>🔗 رابط ورمز انضمام جديد</button>
        {invite && (
          <div className="adinvite">
            <div className="exhint">دز الرابط لصاحب المكتبة، أو خليه يكتب الرمز بالبوت. يشتغلون مرة وحدة وخلال 3 أيام.</div>
            <a href={invite.link} className="adlink">{invite.link}</a>
            <div>الرمز: <b className="adcode">{invite.code}</b></div>
            <a className="exbtn" href={"https://t.me/share/url?url=" + encodeURIComponent(invite.link)} target="_blank" rel="noreferrer">📤 مشاركة الرابط</a>
          </div>
        )}
        <div className="exhint adtop">أو ضيفه برقم حسابه:</div>
        <div className="exadd">
          <input inputMode="numeric" className="ltr" placeholder="رقم الحساب" value={uid} onChange={(e) => setUid(e.target.value)} />
          <input placeholder="اسمه" value={uname} onChange={(e) => setUname(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !uid.trim() || !uname.trim()} onClick={async () => { if (await call({ action: "addUser", id: o.id, user: uid, name: uname })) { setUid(""); setUname(""); } }}>إضافة</button>
        </div>
      </div>

      <div className="exfoot">
        <div className="exlabel">⚙️ الإعدادات</div>
        <div className="exadd">
          <input aria-label="اسم المكتبة" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !name.trim() || name.trim() === o.name} onClick={() => void call({ action: "rename", id: o.id, name })}>حفظ الاسم</button>
        </div>
        <div className="exadd">
          <input aria-label="الرصيد المسموح" value={lim} onChange={(e) => setLim(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !lim.trim() || lim === String(o.lim)} onClick={() => void call({ action: "limit", id: o.id, amount: lim })}>🎯 حفظ الرصيد (0 بدون حد)</button>
        </div>
        <Confirm label="🗑 حذف المكتبة" disabled={busy} onYes={() => void call({ action: "del", id: o.id })} />
      </div>
    </div>
  );
}

/** صاحب مكتبة جديد ما عنده تليگرام: ياخذ رابط دخول ورمز */
function NoTgUser({ officeId, busy, call }: { officeId: number; busy: boolean; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [name, setName] = useState("");
  return (
    <div className="exline adtop">
      <input value={name} placeholder="اسم صاحب حساب بدون تليگرام" onChange={(e) => setName(e.target.value)} />
      <button type="button" className="exbtn" disabled={busy || !name.trim()} onClick={() => void call({ action: "addUserNoTg", id: officeId, name }).then(() => setName(""))}>➕ ضيفه</button>
    </div>
  );
}

/** 🚚 موزعين الجملة (2026-12-04): ياخذون ملازم بسعر خاص ويبيعونها هم. كم أخذ، كم دفع، كم باقي عليه.
 *  اللي ياخذه ينقص من المخزن، واللي تستلمه منه يطلع بتقرير 💸 المصروفات بالداخل */
function Distributors({ list, products, busy, call }: { list: Dist[]; products: { id: number; name: string; wholesale?: number | null }[]; busy: boolean; call: Call }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const owes = list.reduce((t, d) => t + d.owes, 0);
  return (
    <div className="card expad">
      <div className="exlabel">🚚 موزعين الجملة{owes ? ` · باقي عليهم ${fmt(owes)}` : ""}</div>
      <div className="exhint">ياخذون ملازم بالجملة بسعر خاص ويبيعونها هم (مو باسمنا مثل المكتبة). اللي ياخذونه ينقص من المخزن.</div>
      {list.map((d) => (
        <div key={d.id} className="cpbox expad adtop">
          <button type="button" className="adchapter" onClick={() => setOpen(open === d.id ? null : d.id)}>
            <span>🚚 {d.name}{d.phone ? ` · ${d.phone}` : ""}</span><small>{d.owes ? `باقي عليه ${fmt(d.owes)}` : "✅ ما عليه شي"} {open === d.id ? "▲" : "▼"}</small>
          </button>
          {open === d.id && <DistPanel d={d} products={products} busy={busy} call={call} />}
        </div>
      ))}
      <div className="form adtop">
        <input placeholder="اسم موزع جديد" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="رقم تلفونه (اختياري)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button type="button" className="exbtn" disabled={busy || name.trim().length < 2} onClick={() => void call({ action: "distAdd", name, phone }).then((r) => { if (r) { setName(""); setPhone(""); } })}>➕ ضيف الموزع</button>
      </div>
    </div>
  );
}
function DistPanel({ d, products, busy, call }: { d: Dist; products: { id: number; name: string; wholesale?: number | null }[]; busy: boolean; call: Call }) {
  const [pid, setPid] = useState("");
  const [lang, setLang] = useState("عربي");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [pay, setPay] = useState("");
  const digits = (v: string) => v.replace(/\D/g, "");
  return (
    <div className="form adtop">
      <div className="adstats adstats2">
        <div><b>{fmt(d.total)}</b>كل اللي أخذه</div><div><b>{fmt(d.paid)}</b>دفع</div><div><b>{fmt(d.owes)}</b>باقي عليه</div>
      </div>
      <div className="exlabel">📦 أخذ ملازم</div>
      <select aria-label="الملزمة" value={pid} onChange={(e) => { setPid(e.target.value); const w = products.find((p) => String(p.id) === e.target.value)?.wholesale; if (w) setPrice(String(w)); }}>
        <option value="">اختار الملزمة</option>
        {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <div className="seg">{["عربي", "إنجليزي"].map((l) => <button type="button" key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>{l}</button>)}</div>
      <div className="adtwo">
        <div><label>كم نسخة</label><input inputMode="numeric" value={qty} onChange={(e) => setQty(digits(e.target.value))} /></div>
        <div><label>سعر النسخة عليه</label><input inputMode="numeric" value={price} onChange={(e) => setPrice(digits(e.target.value))} /></div>
      </div>
      {!!qty && !!price && <div className="exhint">المجموع: {fmt(Number(qty) * Number(price))}</div>}
      <button type="button" className="exbtn" disabled={busy || !pid || !qty || !price} onClick={() => void call({ action: "distSale", dist: d.id, id: Number(pid), lang, qty, price }).then((r) => { if (r) { setQty(""); setPrice(""); } })}>✅ سجّل اللي أخذه</button>
      <div className="exlabel adtop">💵 دفع</div>
      <div className="exadd">
        <input inputMode="numeric" placeholder="المبلغ اللي استلمته منه" value={pay} onChange={(e) => setPay(digits(e.target.value))} />
        <button type="button" className="exbtn" disabled={busy || !pay} onClick={() => void call({ action: "distPay", dist: d.id, amount: pay }).then((r) => { if (r) setPay(""); })}>✅ استلمت</button>
      </div>
      {!!d.sales.length && <table className="extable adtop"><tbody>
        {d.sales.map((x) => <tr key={x.id}><td>{x.product} <small className="pdmode">{x.lang}</small></td><td className="p">{x.qty} × {fmt(x.price)}</td><td className="p"><b>{fmt(x.total)}</b></td><td className="p"><small>{x.at.slice(0, 10)}</small></td><td><Confirm label="🗑" disabled={busy} onYes={() => void call({ action: "distSaleDel", dist: d.id, sale: x.id })} /></td></tr>)}
      </tbody></table>}
      {!!d.pays.length && <div className="exhint">الدفعات: {d.pays.map((x) => `${x.at.slice(0, 10)}: ${fmt(x.amount)}`).join(" · ")}</div>}
      <Confirm label="🗑 شيل الموزع" disabled={busy} onYes={() => void call({ action: "distOff", dist: d.id })} />
    </div>
  );
}
