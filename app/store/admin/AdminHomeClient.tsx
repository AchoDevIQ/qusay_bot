"use client";
// الصفحة الرئيسية للوحة التحكم (شكل جديد 2026-12-01، طلبه وعلى فكرة لوحة صديقه):
// قائمة جانبية بأقسام مرتبة (كل قسم سطر وعدده)، وبالنص «يحتاجك هسه» (اللي بيه شي ينتظره بس) و«اليوم».
// بالموبايل: البحث، وبعدين «يحتاجك هسه» و«اليوم»، وبعدين الأقسام تحت بعض. كل الأقسام والصلاحيات نفسها
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AdminHeader, StatusBar, useAdminApi } from "../adminPage";

type Tile = { page: string; icon: string; title: string; note?: string; hot?: boolean };
type Data = { groups: { title: string; tiles: Tile[] }[]; closed?: boolean; owner?: boolean; asGrader?: boolean; asStaff?: string; asStudent?: boolean; shift?: { on: boolean; since: string; todayHours: number } | null; notice?: string };

/** أول رقم بالملاحظة («12 ورقة تنتظر»، «عندك 4 طلب جديد»، «اليوم: 3 بيعة») */
const numOf = (t?: string) => { const m = /\d[\d,]*/.exec(t ?? ""); return m ? Number(m[0].replace(/,/g, "")) : null; };
// مربعات «حارة» بس مو شي ينتظره (شنو يشوف الطالب: عدد المفتوح)
const NOT_WAITING = new Set(["visibility"]);
const norm = (s: string) => s.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ًٌٍَُِّْـ]/g, "").toLowerCase();

export default function AdminHomeClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/admin", "⚙️ لوحة التحكم");
  const [q, setQ] = useState("");
  // 🗂 جوه لوحة صديقه: قائمتنا تاخذ مكان قائمته الجانبية (طلبه 2026-12-04 بالصورة)، فنضيفلها صفحاته اللي باقية عنده
  //  (المقالات والأسئلة الشائعة، تطلع بتطبيقه قبل التسجيل)، وتنفتح بلوحته نفسها
  const [dash, setDash] = useState("");
  useEffect(() => {
    let inFrame = false;
    try { inFrame = window.self !== window.top; } catch { inFrame = true; }
    if (!inFrame) return;
    let o = "";
    try { o = document.referrer ? new URL(document.referrer).origin : ""; } catch { /* */ }
    setDash(o || "https://dashboard-staging-953018747540.europe-west4.run.app");
  }, []);
  const search = typeof location === "undefined" ? "" : location.search;
  async function asStudent() {
    if (await call({ action: "asStudent" })) (window as unknown as { Telegram?: { WebApp?: { close?: () => void } } }).Telegram?.WebApp?.close?.();
  }
  const all = useMemo(() => (data?.groups ?? []).flatMap((g) => g.tiles), [data]);
  const needs = all.filter((t) => t.hot && !NOT_WAITING.has(t.page) && numOf(t.note));
  const today = all.filter((t) => /^اليوم:/.test(t.note ?? "")).map((t) => ({ t, n: numOf(t.note) ?? 0 }));
  const found = q.trim() ? all.filter((t) => norm(`${t.title} ${t.note ?? ""}`).includes(norm(q.trim()))) : null;

  return (
    <>
      {/* جوه لوحة صديقه (طلبه 2026-12-04 بالصورة): بلا الرأس الكبير، واللوگو ينزل صغير بسطر «قسّم الشاشة» */}
      {!dash && <AdminHeader title="⚙️ لوحة التحكم" home />}
      {/* جوه لوحة صديقه (طلبه 2026-12-04 بالصورة والفيديو): بعرض الشاشة كله، قائمتنا على حافة اليمين وبطول الشاشة لآخرها،
          و«اليوم» جنب «يحتاجك هسه». كل عمود يتمرر لحاله، والصفحة نفسها ما تتمرر حتى ما يبقى فراغ */}
      <div className={"wrap" + (dash ? " dshwide" : "")}>
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty">جاري التحميل...</div>}
        {/* باللابتوب ماكو بوت يتسد (طلبه 2026-12-01: «شلون أسكرها؟»): يگوله وين يشوف، وزر يرجعه */}
        {data?.closed && <div className="card expad">
          <div className="exlabel">👁 صرت تشوف البوت مثل الطالب</div>
          <div className="exhint adtop">بتليگرام: سد هاي الصفحة وافتح قائمة البوت، تلگاها مثل الطالب. باللابتوب ماكو بوت، فدوس هنا حتى ترجع لحسابك:</div>
          <button type="button" className="btn adtop" disabled={busy} onClick={() => void call({ action: "endStudent" })}>↩️ ارجع لحسابي</button>
        </div>}
        {data?.asGrader && (
          <div className="card warn exerr">{data.asStaff ? <>👁 هسه تشوف لوحة التحكم مثل <b>{data.asStaff}</b>، بصلاحياته بالضبط. افتح أي قسم وشوف شنو يطلعله.</> : "✍️ هسه تشوف لوحة التحكم مثل مساعد عنده التصحيح بس."}
            <button type="button" className="exbtn adstudent" disabled={busy} onClick={() => void call({ action: "endGrader" })}>↩️ ارجع لحسابي</button>
          </div>
        )}
        {data && !data.closed && (
          <div className={"dsh" + (q.trim() ? " searching" : "") + (dash ? " inframe" : "")}>
            <Search q={q} setQ={setQ} cls="dsh-search top" />
            <aside className="dsh-side">
              <Search q={q} setQ={setQ} cls="dsh-search inside" />
              {found ? (
                <div className="dsh-sec">
                  <div className="dsh-sect">{found.length ? `${found.length} نتيجة` : "ما لگيت قسم بهالاسم"}</div>
                  {found.map((t) => <Row key={t.page + t.title} t={t} />)}
                </div>
              ) : data.groups.map((g) => (
                <div key={g.title} className="dsh-sec">
                  <div className="dsh-sect">{g.title}</div>
                  {g.tiles.map((t) => <Row key={t.page + t.title} t={t} />)}
                </div>
              ))}
              <div className="dsh-more">
                {data.owner && <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "asGrader" })}>✍️ شوف كمساعد مصحح</button>}
                {data.asStudent && <button type="button" className="exbtn" disabled={busy} onClick={() => void asStudent()}>👁 شوف البوت كطالب</button>}
              </div>
            </aside>
            <main className="dsh-main">
              {/* 🗂 تقسيم الشاشة: صفحتين لو ثلاث جنب بعض (چان مدفون بآخر القائمة، طلبه 2026-12-01 يبين فوگ) */}
              {/* 🕘 الدوام (2026-12-03): بداية ونهاية، وإذا وحدة منهن ناقصة هاليوم ما ينحسب */}
              {data.shift && (
                <div className={"card expad" + (data.shift.on ? "" : " warn")}>
                  <div className="exlabel">🕘 دوامك {data.shift.on ? `: بديت ${data.shift.since}` : ""}</div>
                  {data.shift.on
                    ? <button type="button" className="btn adtop" disabled={busy} onClick={() => void call({ action: "shiftOut" })}>🔴 خلصت الدوام</button>
                    : <button type="button" className="btn adtop" disabled={busy} onClick={() => void call({ action: "shiftIn" })}>🟢 بدأت الدوام</button>}
                  <div className="exhint adtop">{data.shift.todayHours ? `اليوم انحسبلك ${data.shift.todayHours} ساعة. ` : ""}سجّل البداية من توصل، والنهاية قبل ما تطلع. إذا وحدة منهن ناقصة، هاليوم ما ينحسب.</div>
                </div>
              )}
              <div className="dsh-top">
                {dash && <img className="dsh-logo" src="/logo.png" alt="" />}
                <Link className="dsh-split" href={`/store/multi${search}`}><span>🗂</span><span><b>قسّم الشاشة</b><small>افتح صفحتين لو ثلاث جنب بعض</small></span></Link>
              </div>
              <div className="dsh-board"><div>
              <h2 className="dsh-h">⚡ يحتاجك هسه</h2>
              {needs.length ? (
                <div className="dsh-cards">
                  {needs.map((t) => (
                    <Link key={t.page + t.title} href={`/store/${t.page}`} className={"dsh-card" + (/اعتراض|ورقة تنتظر|ينتظرون|موقوف/.test(`${t.title} ${t.note ?? ""}`) ? " red" : "")}>
                      <span className="dsh-ct">{t.icon} {t.title}</span>
                      <b className="dsh-cn">{numOf(t.note)}</b>
                      <small>{t.note}</small>
                    </Link>
                  ))}
                </div>
              ) : <div className="dsh-calm">✅ ماكو شي ينتظرك هسه</div>}
              </div><div>
              {!!today.length && <>
                <h2 className="dsh-h">📅 اليوم</h2>
                <div className="dsh-today">
                  {today.map(({ t, n }) => (
                    <Link key={t.page + t.title} href={`/store/${t.page}`} className="dsh-tc"><small>{t.icon} {t.title}</small><b>{n}</b></Link>
                  ))}
                </div>
              </>}
              </div></div>
            </main>
          </div>
        )}
      </div>
      <style>{CSS}</style>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

/** 🔎 دور قسم: بالموبايل فوگ كلشي، وبالحاسبة جوه القائمة الجانبية */
function Search({ q, setQ, cls }: { q: string; setQ: (v: string) => void; cls: string }) {
  return <label className={cls}>🔎<input value={q} placeholder="دور قسم" onChange={(e) => setQ(e.target.value)} />{q && <button type="button" aria-label="امسح البحث" onClick={() => setQ("")}>✖</button>}</label>;
}
/** سطر قسم: أيقونة واسم، وعدده إذا بيه شي ينتظر، وملاحظته صغيرة */
function Row({ t }: { t: Tile }) {
  const n = t.hot && !NOT_WAITING.has(t.page) ? numOf(t.note) : null;
  return (
    <Link href={`/store/${t.page}`} className={"dsh-row" + (n ? " hot" : "")}>
      <span className="dsh-ri">{t.icon}</span>
      <span className="dsh-rt"><b>{t.title}</b>{t.note && <small>{t.note}</small>}</span>
      {!!n && <span className="dsh-badge">{n}</span>}
    </Link>
  );
}

const CSS = `
.dsh{display:flex;flex-direction:column;gap:14px;margin-top:12px}
.dsh-side{order:2;display:flex;flex-direction:column;gap:10px}
.dsh-main{order:1;min-width:0}
.dsh-search.inside{display:none}
.dsh.searching .dsh-main{display:none}
.dsh-search{display:flex;align-items:center;gap:8px;padding:0 12px;border:1px solid var(--line);border-radius:12px;background:var(--ink2);color:var(--mut)}
.dsh-search input{flex:1;min-width:0;padding:11px 0;border:0;background:transparent;color:var(--txt);font:inherit;font-size:15px;outline:none}
.dsh-search button{border:0;background:transparent;color:var(--mut);font-size:15px;cursor:pointer}
.dsh-sec{border:1px solid var(--line);border-radius:14px;background:var(--ink2);padding:6px}
.dsh-sect{color:var(--gold);font-size:13px;font-weight:800;padding:6px 8px 4px}
.dsh-row{display:flex;align-items:center;gap:10px;padding:8px;border-radius:10px;color:var(--txt);text-decoration:none}
.dsh-row:hover,.dsh-row:active{background:var(--ink3)}
.dsh-ri{font-size:19px;width:26px;text-align:center;flex:none}
.dsh-rt{display:flex;flex-direction:column;min-width:0;flex:1}
.dsh-rt b{font-size:14.5px;line-height:1.35}
.dsh-rt small{color:var(--mut);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dsh-row.hot small{color:var(--gold);font-weight:700}
.dsh-badge{flex:none;min-width:24px;padding:1px 8px;border-radius:99px;background:var(--gold);color:var(--ink);font-size:13px;font-weight:800;text-align:center}
.dsh-more{display:flex;flex-direction:column;gap:8px}
.dsh-more .exbtn{display:block;text-align:center;text-decoration:none;width:100%}
.dsh-h{font-size:16px;margin:4px 2px 10px}
.dsh-top{display:flex;align-items:center;gap:12px;margin-bottom:16px}
.dsh-logo{width:54px;height:54px;object-fit:contain;flex:none}
.dsh-split{flex:1;display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:14px;border:1.5px dashed var(--gold);background:var(--ink2);color:var(--txt);text-decoration:none}
.dsh-split>span:first-child{font-size:26px}
.dsh-split b{display:block;font-size:15px;color:var(--gold)}
.dsh-split small{color:var(--mut);font-size:12.5px}
.dsh-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:18px}
.dsh-card{display:flex;flex-direction:column;gap:2px;padding:12px;border-radius:14px;border:1.5px solid var(--gold);background:var(--ink2);color:var(--txt);text-decoration:none}
.dsh-card.red{border-color:#e5484d}
.dsh-ct{font-size:13.5px;font-weight:700}
.dsh-cn{font-size:30px;line-height:1.2;color:var(--gold)}
.dsh-card.red .dsh-cn{color:#ff6b6e}
.dsh-card small{color:var(--mut);font-size:12px}
.dsh-calm{padding:16px;border:1px dashed var(--line);border-radius:14px;color:var(--mut);text-align:center;margin-bottom:18px}
.dsh-today{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.dsh-tc{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;background:var(--ink2);border:1px solid var(--line);color:var(--txt);text-decoration:none}
.dsh-tc small{color:var(--mut);font-size:12.5px}
.dsh-tc b{font-size:22px}
.wrap.dshwide{max-width:none;padding:0 6px 0 12px}
@media(min-width:900px){
  .dsh{display:grid;grid-template-columns:280px minmax(0,1fr);align-items:start;gap:20px}
  body:has(.dsh.inframe){overflow:hidden}
  .dsh.inframe{grid-template-columns:300px minmax(0,1fr);height:calc(100vh - 12px);margin-top:6px;align-items:stretch}
  .dsh.inframe .dsh-side{position:static;height:100%;max-height:none;overflow:auto;padding-bottom:6px}
  .dsh.inframe .dsh-main{height:100%;overflow:auto;padding-inline-end:4px}
  .dsh.inframe .dsh-board{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start}
  .dsh-search.top{display:none}
  .dsh-search.inside{display:flex}
  .dsh.searching .dsh-main{display:block}
  .dsh-side{order:0;position:sticky;top:12px;max-height:calc(100vh - 24px);overflow:auto;padding-bottom:12px}
  .dsh-main{order:0}
  .dsh-cards{grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}
  .dsh-today{grid-template-columns:repeat(auto-fill,minmax(130px,1fr))}
}
`;
