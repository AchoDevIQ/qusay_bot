"use client";
// المساعدين: الصلاحيات، والحساب والدفعات
import Link from "next/link";
import { createContext, useContext, useState } from "react";
import { AdminHeader, Confirm, DoorShare, StatusBar, useAdminApi } from "../adminPage";

type Account = { sold: number; paid: number; spent?: number; owed: number; limit: number; left: number };
type Rate = { mandatory: number; optional: number; deduct: number; fine: number; weight: number };
type Topic = { id: number; title: string; chapter: string };
type Places = { all: boolean; keys: string[]; private: boolean };
type Area = { id: number; name: string; centers: { id: number; name: string; slots: { d: number; t: string }[] }[] };
const DAYS = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"];
type Grade = { chapters: string[]; off: number[]; places: Places; rate: Rate; mand: number; opt: number; obj: number; fines?: { day: string; target: number; done: number }[]; contract?: { v: number; at: string; current: boolean } | null; amount: number; archive: { id: number; mand: number; opt: number; obj: number; forgiven?: boolean; amount: number; created: string; report?: string }[] };
type Staff = { id: number; name: string; perms: string[]; objRoute?: "self" | "owner" | number; door?: boolean; labelCenters?: number[] | null; work: { today: number; last: string } | null; account: Account; grade: Grade | null; pays: { id: number; amount: number; created: string; note?: string }[] };
/** أسماء المساعدين (لاختيار منو يرد على اعتراضات أوراق المصحح) */
const StaffNames = createContext<{ id: number; name: string }[]>([]);
type Data = { chapters: string[]; topics: Topic[]; tree: Area[]; perms: { key: string; label: string }[]; staff: Staff[]; notice: string; door?: { id: number; name: string; link: string; qr: string }; report?: { from: string; to: string; days: number; total: number; rows: { id: number; name: string; papers: number; objections: number; accepted: number; acceptedPct: number; perDay: number; last: string }[] } };
type Call = (b: Record<string, unknown>) => Promise<Data | null>;
const fmt = (n: number) => n.toLocaleString("en-US");

/** mode="graders": «✍️ المصححين» لحالهم (طلبه 2026-12-02: «نقسمهم قسمين، مصححين ومساعدين»)، ويا تقرير المصححين.
 *  غيرها: المساعدين (اللي ما يصححون) */
/** embedded: تبويب «✍️ أجور التصحيح» جوه 💸 المصروفات */
export default function StaffClient({ mode = "staff", embedded = false }: { mode?: "staff" | "graders"; embedded?: boolean }) {
  const gr = mode === "graders";
  const { data, error, busy, call } = useAdminApi<Data>("/api/staff", gr ? "✍️ المصححين" : "👥 المساعدين");
  const [open, setOpen] = useState<number | null>(null);
  const list = (data?.staff ?? []).filter((s) => (gr ? !!s.grade : !s.grade));
  return (
    <>
      {!embedded && <AdminHeader title={gr ? "✍️ المصححين" : "👥 المساعدين والصلاحيات"} />}
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            {gr && <Report report={data.report} busy={busy} call={call} />}
            <div className="card">
              <h2>{gr ? "المصححين" : "المساعدين"}: {list.length}</h2>
              {!gr && <div className="exhint expad">المصححين صاروا بمربع لحالهم: «✍️ المصححين».</div>}
              {list.length ? (
                <table className="extable"><tbody>
                  {list.map((s) => (
                    <StaffNames.Provider key={s.id} value={data.staff.map((x) => ({ id: x.id, name: x.name }))}><Rows key={s.id} s={s} perms={data.perms} chapters={data.chapters} topics={data.topics} tree={data.tree} open={open === s.id} toggle={() => setOpen(open === s.id ? null : s.id)} busy={busy} call={call} /></StaffNames.Provider>
                  ))}
                </tbody></table>
              ) : <div className="empty">{gr ? "ماكو مصححين بعد." : "لا يوجد مساعدين بعد."}</div>}
            </div>
            {data.door && <DoorCard door={data.door} />}
            <Add busy={busy} call={call} grader={gr} />
            <NoTg busy={busy} call={call} grader={gr} />
          </>
        )}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function Rows({ s, perms, chapters, topics, tree, open, toggle, busy, call }: { s: Staff; perms: Data["perms"]; chapters: string[]; topics: Topic[]; tree: Area[]; open: boolean; toggle: () => void; busy: boolean; call: Call }) {
  const g = s.grade;
  return (
    <>
      <tr className={"exrow" + (open ? " sel" : "")} onClick={toggle}>
        <td><b>👤 {s.name}</b><small className="pdmode">{s.perms.length} صلاحية</small>
          {s.work && <small className="pdmode">✍️ اليوم {s.work.today} ورقة · {s.work.last ? `آخر ورقة ${s.work.last}` : "ما صحح بعد"}</small>}
          {s.account.owed ? <small className="pdmode">بذمته {fmt(s.account.owed)}</small> : null}
        </td>
        <td className="p">
          {/* اللي إله على التصحيح: يطلع برا، والدفع يصفره */}
          {g && (
            <div className="stwallet" onClick={(e) => e.stopPropagation()}>
              <b>💰 {fmt(g.amount)} د</b>
              <small>{g.mand + g.opt} ورقة{g.obj ? ` · ${g.obj} اعتراض` : ""}</small>
              <PayGrader g={g} short busy={busy} pay={(forgive) => void call({ action: "gradePay", id: s.id, forgive })} />
            </div>
          )}
        </td>
      </tr>
      {open && <tr><td colSpan={2} className="expanel"><Panel key={s.perms.join() + s.name + JSON.stringify(g?.rate) + g?.chapters.join() + g?.off.join() + JSON.stringify(g?.places)} s={s} perms={perms} chapters={chapters} topics={topics} tree={tree} busy={busy} call={call} /></td></tr>}
    </>
  );
}

function Panel({ s, perms, chapters, topics, tree, busy, call }: { s: Staff; perms: Data["perms"]; chapters: string[]; topics: Topic[]; tree: Area[]; busy: boolean; call: Call }) {
  const [name, setName] = useState(s.name);
  const [picked, setPicked] = useState(s.perms);
  // ✋ اعتراضات أوراقه تروح لـ: «self» هو، «owner» قصي العميري بس، لو رقم مساعد ثاني
  const names = useContext(StaffNames).filter((x) => x.id !== s.id);
  const [route, setRoute] = useState<string>(String(s.objRoute ?? "self"));
  // 🏷 مراكز الليبل: null كل المراكز
  const [lc, setLc] = useState<number[] | null>(s.labelCenters ?? null);
  const allCenters = tree.flatMap((a) => a.centers.map((c) => ({ id: c.id, name: `${c.name} (${a.name})` })));
  const [pay, setPay] = useState("");
  const [limit, setLimit] = useState(String(s.account.limit));
  const a = s.account;
  const same = [...picked].sort().join() === [...s.perms].sort().join() && JSON.stringify(lc) === JSON.stringify(s.labelCenters ?? null) && route === String(s.objRoute ?? "self");
  return (
    <div>
      <div className="exlabel">الصلاحيات</div>
      {perms.filter((p) => p.key !== "objections").map((p) => (
        <div key={p.key}>
          <label className="adcheck adflat">
            {/* التصحيح ينشال: اعتراضاته تنشال وياه */}
            <input type="checkbox" checked={picked.includes(p.key)} onChange={() => setPicked(picked.includes(p.key) ? picked.filter((x) => x !== p.key && !(p.key === "grade" && x === "objections")) : [...picked, p.key])} />
            <span>{p.label}</span>
          </label>
          {p.key === "station" && picked.includes("station") && (
            <div className="stask">
              <span>🏷 يطبع ليبلات لطلاب أي مراكز؟</span>
              <div className="seg">
                <button type="button" className={lc === null ? "on" : ""} onClick={() => setLc(null)}>كل المراكز</button>
                <button type="button" className={lc !== null ? "on" : ""} onClick={() => setLc(lc ?? [])}>مراكز أختارها</button>
              </div>
              {lc !== null && allCenters.map((c) => (
                <label key={c.id} className="adcheck adflat"><input type="checkbox" checked={lc.includes(c.id)} onChange={() => setLc(lc.includes(c.id) ? lc.filter((x) => x !== c.id) : [...lc, c.id])} /><span>{c.name}</span></label>
              ))}
              {/* 🔓 الاستثناء (طلبه 2026-11-28): ويا صلاحية الليبل يسأل يعطيه استثناء لو لا */}
              <span>🔓 تعطيه يسوي استثناء؟ (للمشتري بس: جاي بغير وقته، لو من مركز ثاني)</span>
              <div className="seg">
                <button type="button" className={picked.includes("exception") ? "on" : ""} onClick={() => setPicked([...new Set([...picked, "exception"])])}>✅ إي، أعطيه</button>
                <button type="button" className={!picked.includes("exception") ? "on" : ""} onClick={() => setPicked(picked.filter((x) => x !== "exception"))}>❌ لا</button>
              </div>
            </div>
          )}
          {p.key === "grade" && picked.includes("grade") && (
            <div className="stask">
              <span>✋ اعتراضات أوراقه تروح لـ: (إنت توصلك كل الاعتراضات بكل الأحوال، وتگدر تغيّرها)</span>
              <div className="seg">
                <button type="button" className={route === "self" ? "on" : ""} onClick={() => { setRoute("self"); setPicked([...new Set([...picked, "objections"])]); }}>هو نفسه</button>
                <button type="button" className={route !== "self" && route !== "owner" ? "on" : ""} onClick={() => setRoute(names[0] ? String(names[0].id) : "owner")}>مساعد ثاني</button>
                <button type="button" className={route === "owner" ? "on" : ""} onClick={() => { setRoute("owner"); setPicked(picked.filter((x) => x !== "objections")); }}>قصي العميري بس</button>
              </div>
              {route !== "self" && route !== "owner" && (
                <select aria-label="المساعد اللي يرد على اعتراضاته" value={route} onChange={(e) => setRoute(e.target.value)}>
                  {names.map((x) => <option key={x.id} value={String(x.id)}>يرد عليها: {x.name}</option>)}
                </select>
              )}
            </div>
          )}
        </div>
      ))}
      <button type="button" className="btn adsmallbtn" disabled={busy || same} onClick={() => void call({ action: "perms", id: s.id, perms: picked, labelCenters: lc, objRoute: picked.includes("grade") ? route : undefined })}>حفظ الصلاحيات</button>
      {s.grade && <GradeWallet s={s} g={s.grade} chapters={chapters} topics={topics} tree={tree} busy={busy} call={call} />}

      <div className="exfoot">
        <div className="exlabel">💵 حساب بيعه المباشر (بلا مكتبة)</div>
        <div className="exhint">بس اللي باعه من صفحة البيع بعد ما انضاف مساعد. مبيعات اليوم وشغله بالتفصيل: <Link href="/store/sales" className="adlinkin">💵 البيع المباشر ← المبيعات</Link></div>
        <div className="adstats adstats2">
          <div><b>{fmt(a.sold)}</b>كل مبيعاته</div><div><b>{fmt(a.paid)}</b>سلمك</div>
          {!!a.spent && <div><b>{fmt(a.spent)}</b>صرف منها (🧾 المصروفات)</div>}
          <div><b>{fmt(a.owed)}</b>بذمته</div><div><b>{a.limit ? fmt(a.limit) : "بدون حد"}</b>الرصيد المسموح</div>
        </div>
        <div className="exadd">
          <input placeholder="مبلغ استلمته منه، مثل 10 مليون" value={pay} onChange={(e) => setPay(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !pay.trim()} onClick={async () => { if (await call({ action: "pay", id: s.id, amount: pay })) setPay(""); }}>✅ تسجيل دفعة</button>
        </div>
        <div className="exadd">
          <input aria-label="الرصيد المسموح" value={limit} onChange={(e) => setLimit(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !limit.trim() || limit === String(a.limit)} onClick={() => void call({ action: "limit", id: s.id, amount: limit })}>🎯 حفظ الرصيد (0 بدون حد)</button>
        </div>
        <div className="exhint">💵 أجره (راتب شهري، على الساعة، على كل طلب يجهزه) ودوامه وحسابه: <Link href="/store/money" className="adlinkin">💸 المصروفات ← 👥 أجور المساعدين</Link></div>
        {!!s.pays.length && <div className="exhint">آخر الدفعات: {s.pays.map((p) => `${p.created.slice(0, 10)}: ${fmt(p.amount)}${p.note ? ` (${p.note})` : ""}`).join(" · ")}</div>}
      </div>

      <div className="exfoot">
        <div className="exhint">رقم الحساب: {s.id}</div>
        <div className="exadd">
          <input aria-label="الاسم" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className="exbtn" disabled={busy || !name.trim() || name.trim() === s.name} onClick={() => void call({ action: "rename", id: s.id, name })}>حفظ الاسم</button>
        </div>
        <button type="button" className="exbtn adtop" disabled={busy} onClick={async () => { if (await call({ action: "viewAs", id: s.id })) location.href = `/store/admin${location.search}`; }}>👁 شوف كمساعد</button>
        <div className="exhint">تشوف لوحة التحكم والبوت مثله بالضبط، بصلاحياته. ترجع من «↩️ ارجع لحسابي».</div>
        <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void call({ action: "doorMake", id: s.id })}>🔗 رابط دخول بدون تليگرام</button>
        {s.door && <Confirm label="🔄 رابط جديد (القديم يبطل ويطلب رمز جديد)" disabled={busy} onYes={() => void call({ action: "doorMake", id: s.id, fresh: true })} />}
        {s.door && <Confirm label="⛔ أبطل رابط دخوله" disabled={busy} onYes={() => void call({ action: "doorRevoke", id: s.id })} />}
        <Confirm label="🗑 حذف المساعد" disabled={busy} onYes={() => void call({ action: "del", id: s.id })} />
      </div>
    </div>
  );
}

/** محفظة التصحيح: تفاصيل اللي إله، وفصوله، وأجره، والدفعات السابقة */
/** الدفع: إذا عليه اعتراضات انقبلت، صاحب البوت يختار يخصمها لو يسامحه بيها */
function PayGrader({ g, short, busy, pay }: { g: Grade; short?: boolean; busy: boolean; pay: (forgive: boolean) => void }) {
  if (!g.mand && !g.opt && !g.obj) return null;
  if (!g.obj) return <Confirm label={short ? "💵 دفع" : `💵 دفع ${fmt(g.amount)} دينار وتصفير`} disabled={busy} onYes={() => pay(false)} />;
  const full = g.amount + g.obj * g.rate.deduct;
  return (
    <>
      {/* الحساب واضح (طلبه 2026-12-03): الكلي − (عدد الاعتراضات الناجحة × خصم كل اعتراض) = الباقي */}
      <small className="exhint">عليه {g.obj} اعتراض انقبل. المبلغ الكلي {fmt(full)} − خصم {g.obj} × {fmt(g.rate.deduct)} = {fmt(g.obj * g.rate.deduct)} ← يبقى {fmt(g.amount)}. تخصمها؟</small>
      <Confirm label={`✂️ دفع ${fmt(g.amount)} ويا الخصم`} disabled={busy} onYes={() => pay(false)} />
      <Confirm label={`🤝 دفع ${fmt(full)} بدون خصم`} disabled={busy} onYes={() => pay(true)} />
    </>
  );
}

function GradeWallet({ s, g, chapters, topics, tree, busy, call }: { s: Staff; g: Grade; chapters: string[]; topics: Topic[]; tree: Area[]; busy: boolean; call: Call }) {
  const [pl, setPl] = useState<Places>(g.places);
  const [rate, setRate] = useState(g.rate);
  const [chs, setChs] = useState<string[]>(g.chapters.length ? g.chapters : chapters);
  const [off, setOff] = useState<number[]>(g.off);
  // مواضيع الفصول المختارة: كلها مأشرة، وصاحب البوت يشيل منها
  const shown = chs.length ? chs : chapters;
  const num = (k: keyof Rate, label: string) => (
    <label className="stfield">{label}
      <input type="number" inputMode="numeric" className="ltr" min={0} value={rate[k]} onChange={(e) => setRate({ ...rate, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
    </label>
  );
  return (
    <div className="exfoot">
      <div className="exlabel">✍️ محفظة التصحيح</div>
      <div className="adstats adstats2">
        <div><b>{g.mand}</b>ورقة إجبارية × {fmt(g.rate.mandatory)}</div>
        <div><b>{g.opt}</b>ورقة اختيارية × {fmt(g.rate.optional)}</div>
        <div><b>{g.obj}</b>اعتراض انقبل − {fmt(g.rate.deduct)}</div>
        {!!g.fines?.length && <div><b>{g.fines.length}</b>يوم ما وصل حصته − {fmt(g.rate.fine)}</div>}
        <div><b>{fmt(g.amount)}</b>إله هسه (دينار)</div>
      </div>
      {!!g.fines?.length && <div className="exhint">🎯 {g.fines.map((f) => `${f.day}: ${f.done} من ${f.target}`).join(" · ")}</div>}
      <div className="exhint">📜 العقد: {g.contract ? (g.contract.current ? `✅ وقع ${g.contract.at.slice(0, 10)}` : "⚠️ وقع نسخة قديمة") : "⏳ ما وقع"}</div>
      <PayGrader g={g} busy={busy} pay={(forgive) => void call({ action: "gradePay", id: s.id, forgive })} />
      {!!g.fines?.length && <Confirm label={`🤝 دفع بدون الغرامات: ${fmt(g.amount + g.fines.length * g.rate.fine)}`} disabled={busy} onYes={() => void call({ action: "gradePay", id: s.id, forgiveFine: true })} />}
      <PlacesPicker tree={tree} pl={pl} setPl={setPl} />
      <div className="exlabel adtop">الفصول اللي يصححها</div>
      <div className="seg wrap2">
        {chapters.map((c) => <button type="button" key={c} className={chs.includes(c) ? "on" : ""} onClick={() => setChs(chs.includes(c) ? chs.filter((x) => x !== c) : [...chs, c])}>{c}</button>)}
      </div>
      {!chs.length && <div className="exhint">إذا ما تختار ولا فصل، يصحح كل الفصول.</div>}
      <div className="exlabel adtop">المواضيع داخل فصوله</div>
      <div className="exhint">كلها مأشرة. شيل الصح من الموضوع اللي ما تريده يصححه.</div>
      {shown.map((c) => {
        const list = topics.filter((t) => t.chapter === c);
        const offHere = list.filter((t) => off.includes(t.id)).length;
        return (
          <details key={c} className="sttopics">
            <summary>{c} <small>({list.length - offHere} من {list.length})</small></summary>
            {list.map((t) => (
              <label key={t.id} className="adcheck adflat">
                <input type="checkbox" checked={!off.includes(t.id)} onChange={() => setOff(off.includes(t.id) ? off.filter((x) => x !== t.id) : [...off, t.id])} />
                <span>{t.title}</span>
              </label>
            ))}
          </details>
        );
      })}
      {num("mandatory", "أجر الورقة الإجبارية (دينار)")}
      {num("optional", "أجر الورقة الاختيارية (دينار)")}
      {num("deduct", "خصم كل اعتراض ينقبل على ورقته (دينار)")}
      {num("fine", "غرامة اليوم اللي ما يوصل بيه حصته والأوراق ما تخلص (دينار، 0 = بدون)")}
      <label className="stfield">قدرته: كم مرة من حصة المصحح العادي (1 عادي، 1.5 مرة ونص)
        <input type="number" inputMode="decimal" className="ltr" min={0.2} max={5} step={0.1} value={rate.weight} onChange={(e) => setRate({ ...rate, weight: Number(e.target.value) || 1 })} />
      </label>
      <div className="exhint">الأجر الجديد ينحسب على الأوراق اللي بعدها ما اندفعت.</div>
      <button type="button" className="btn adsmallbtn" disabled={busy} onClick={() => void call({ action: "gradeRate", id: s.id, ...rate, chapters: chs, off: off.filter((x) => topics.some((t) => t.id === x && shown.includes(t.chapter))), places: pl })}>💾 حفظ الأماكن والفصول والأجور</button>
      {/* 🗄 أرشيف حساباته: كل دفعة ويا تقرير الجرد الكامل (طلبه 2026-12-03) */}
      {!!g.archive.length && <div className="exhint">🗄 الحسابات السابقة:
        {g.archive.map((a) => <details key={a.id}><summary>{a.created.slice(0, 10)}: {fmt(a.amount)} ({a.mand + a.opt} ورقة{a.obj ? `، ${a.obj} اعتراض ${a.forgiven ? "بدون خصم" : "انخصم"}` : ""})</summary>{a.report && <div style={{ whiteSpace: "pre-line" }}>{a.report}</div>}</details>)}
      </div>}
    </div>
  );
}

/** أماكن المصحح بالجدول العام: المنطقة ← المركز ← الأوقات. والجدول الخاص بالفصول والمواضيع */
function PlacesPicker({ tree, pl, setPl }: { tree: Area[]; pl: Places; setPl: (p: Places) => void }) {
  const keys = new Set(pl.keys);
  const set = (k: string[]) => setPl({ ...pl, keys: [...new Set(k)] });
  const slotKey = (c: number, x: { d: number; t: string }) => `c${c}|${x.d}|${x.t}`;
  const centerOn = (c: number) => keys.has(`c${c}`);
  const count = (c: Area["centers"][number]) => (centerOn(c.id) ? c.slots.length || 1 : c.slots.filter((x) => keys.has(slotKey(c.id, x))).length);
  return (
    <>
      <div className="exlabel adtop">📅 الجدول العام: وين يصحح</div>
      <label className="adcheck adflat"><input type="checkbox" checked={pl.all} onChange={(e) => setPl({ ...pl, all: e.target.checked })} /><span>كل المناطق وكل الأوقات</span></label>
      {!pl.all && tree.map((a) => {
        const n = a.centers.reduce((m, c) => m + count(c), 0);
        return (
          <details key={a.id} className="sttopics" open={n > 0}>
            <summary>{a.name} <small>({n ? `${n} وقت` : "مو مأشرة"})</small></summary>
            {a.centers.map((c) => (
              <div key={c.id} className="cpexam">
                <label className="adcheck adflat"><input type="checkbox" checked={centerOn(c.id)} onChange={(e) => set(e.target.checked ? [...pl.keys.filter((k) => !k.startsWith(`c${c.id}|`)), `c${c.id}`] : pl.keys.filter((k) => k !== `c${c.id}`))} /><span><b>{c.name}</b>: كل أوقاته</span></label>
                {!centerOn(c.id) && !!c.slots.length && (
                  <div className="seg wrap2">
                    {c.slots.map((x) => {
                      const k = slotKey(c.id, x);
                      return <button type="button" key={k} className={keys.has(k) ? "on" : ""} onClick={() => set(keys.has(k) ? pl.keys.filter((y) => y !== k) : [...pl.keys, k])}>{DAYS[x.d]} {x.t}</button>;
                    })}
                  </div>
                )}
              </div>
            ))}
          </details>
        );
      })}
      <div className="exlabel adtop">🗂 الجدول الخاص</div>
      <label className="adcheck adflat"><input type="checkbox" checked={pl.private} onChange={(e) => setPl({ ...pl, private: e.target.checked })} /><span>يصحح أوراق الجدول الخاص (حسب الفصول والمواضيع اللي جوه)</span></label>
    </>
  );
}

/** 📊 تقرير المصححين: كل المصححين بجدول واحد بفترة تختارها */
function Report({ report, busy, call }: { report?: Data["report"]; busy: boolean; call: Call }) {
  const today = new Date().toISOString().slice(0, 10);
  const month = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(report?.from ?? month);
  const [to, setTo] = useState(report?.to ?? today);
  return (
    <div className="card">
      <h2>📊 تقرير المصححين</h2>
      <div className="expad exline">
        <label className="exhint">من <input type="date" className="ltr" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="exhint">إلى <input type="date" className="ltr" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button type="button" className="exbtn" disabled={busy || !from || !to} onClick={() => void call({ action: "report", from, to })}>📊 اعرض</button>
      </div>
      {report && (report.rows.length ? (
        <>
          <div className="exhint expad">من {report.from} إلى {report.to} ({report.days} يوم): {report.total} ورقة</div>
          <table className="extable"><tbody>
            <tr><td><b>المصحح</b></td><td className="p"><b>أوراق</b></td><td className="p"><b>باليوم</b></td><td className="p"><b>اعتراض</b></td><td className="p"><b>انقبل</b></td></tr>
            {report.rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}<small className="pdmode">آخر تصحيح {r.last}</small></td>
                <td className="p">{r.papers}</td>
                <td className="p">{r.perDay}</td>
                <td className="p">{r.objections}</td>
                <td className="p">{r.accepted}{r.papers ? <small className="pdmode">{r.acceptedPct}%</small> : null}</td>
              </tr>
            ))}
          </tbody></table>
          <div className="exhint expad">«انقبل» = الاعتراضات اللي انقبلت على أوراقه، والنسبة من كل أوراقه. كل ما قلت، تصحيحه أدق.</div>
        </>
      ) : <div className="empty">ماكو أوراق اتصححت بهاي الفترة.</div>)}
    </div>
  );
}

function Add({ busy, call, grader = false }: { busy: boolean; call: Call; grader?: boolean }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  return (
    <div className="card expad adform">
      <div className="exlabel">{grader ? "➕ إضافة مصحح (بتليگرام)" : "➕ إضافة مساعد"}</div>
      <div className="exhint">خلي المساعد يفتح البوت ويكتب <code>/myid</code>، وينطيك الرقم.</div>
      <div className="exhint">🏬 صاحب المكتبة مو مساعد: تضيفه من مربع <Link href="/store/libs" className="adlinkin">المكتبات</Link>، وهو يبيع ويطبع من صفحته.</div>
      <input inputMode="numeric" className="ltr" placeholder="رقم حسابه" value={id} onChange={(e) => setId(e.target.value)} />
      <input placeholder="اسمه" value={name} onChange={(e) => setName(e.target.value)} />
      <button type="button" className="btn" disabled={busy || !id.trim() || !name.trim()} onClick={async () => { if (await call({ action: "add", id, name, grader })) { setId(""); setName(""); } }}>إضافة</button>
    </div>
  );
}

/** رابط الدخول بدون تليگرام ورمز QR: يصوّره المساعد، أو تدزله الرابط */
function DoorCard({ door }: { door: { id: number; name: string; link: string; qr: string } }) {
  return (
    <div className="card"><div className="form" style={{ textAlign: "center" }}>
      <h2>🔗 رابط دخول {door.name}</h2>
      <img src={door.qr} alt="" style={{ width: 220, background: "#fff", borderRadius: 12, margin: "0 auto" }} />
      <div className="exhint">يصوّر الرمز بكاميرة تلفونه أو الآيباد، أو دزله الرابط. يفتحه ويطلعله رمزه السري (4 أرقام)، وبعدها يدخل صفحاته بيه بدون تليگرام.</div>
      <DoorShare link={door.link} />
    </div></div>
  );
}
/** مساعد جديد ما عنده تليگرام، ورابطي أنا */
function NoTg({ busy, call, grader = false }: { busy: boolean; call: Call; grader?: boolean }) {
  const [name, setName] = useState("");
  return (
    <div className="card"><div className="form">
      <h2>📱 الدخول بدون تليگرام</h2>
      <label>{grader ? "مصحح جديد ما عنده تليگرام (ينضاف بصلاحية التصحيح والاعتراضات)" : "مساعد جديد ما عنده تليگرام"}</label>
      <input value={name} placeholder="اسمه" onChange={(e) => setName(e.target.value)} />
      <button type="button" className="btn" disabled={busy || !name.trim()} onClick={() => void call({ action: "addNoTg", name, grader }).then((r) => { if (r) setName(""); })}>➕ ضيفه وسويله رابط</button>
      <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void call({ action: "doorMine" })}>🔗 رابطي أنا: لوحة التحكم بدون تليگرام</button>
      <div className="exhint">رابطك ثابت: كل دوسة تطلع نفس الرابط، وتگدر تستعمله بكل أجهزتك.</div>
      <Confirm label="🔄 رابطي الجديد (القديم يبطل بكل الأجهزة)" disabled={busy} onYes={() => void call({ action: "doorMine", fresh: true })} />
    </div></div>
  );
}
