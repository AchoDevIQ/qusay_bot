"use client";
// صفحة المنتجات والأقسام: كل شي يتعدل داخل نفس الصفحة بدون رسائل بالبوت
import { createContext, useContext, useState } from "react";
import { AdminHeader, Confirm, useAdminApi } from "../adminPage";

type Stock = { out: boolean; count: number | null; low: number | null; waiting: number };
type Held = { key: string; name: string; given: number; back: number; sold: number; left: number };
type Inv = { batches: { unit: number | null; list: { qty: number; cost: number; supplier: string; day: string }[] }; held: Held[]; home: number | null };
type Product = { id: number; name: string; price: number; mode: string; season?: number; hidden: boolean; ask: boolean; wholesale?: number | null; stock?: Record<string, Stock>; inv?: Record<string, Inv> };
/** المكتبات والمساعدين اللي يبيعون مباشر (حتى تسلّمهم نسخ) */
const Holders = createContext<{ key: string; name: string }[]>([]);
type Cat = { id: number; name: string; products: Product[] };
type Ret = { on: boolean; pct: number; start: string };
type Data = { cats: Cat[]; catId?: number; added?: string[]; bad?: string[]; ret?: Ret; holders?: { key: string; name: string }[]; notice?: string };
type Call = (b: Record<string, unknown>) => Promise<Data | null>;

const MODES: [string, string][] = [["both", "🔄 كليهما"], ["in", "🏫 حضوري"], ["online", "💻 إلكتروني"]];
const modeLabel = (m: string) => MODES.find(([k]) => k === m)?.[1] ?? MODES[0][1];
const fmt = (n: number) => n.toLocaleString("en-US");

export default function ProductsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/products", "🛒 المنتجات والأقسام");
  const [catId, setCatId] = useState<number | null>(null);
  const [newCat, setNewCat] = useState("");
  const cats = data?.cats ?? [];
  const cat = cats.find((c) => c.id === catId) ?? cats[0];

  async function addCat() {
    const r = await call({ action: "addCat", name: newCat });
    if (r) { setNewCat(""); setCatId(r.catId ?? null); }
  }
  return (
    <Holders.Provider value={data?.holders ?? []}>
      <AdminHeader title="🛒 المنتجات والأقسام" />
      <div className="wrap">
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        {data?.notice && <div className="card expad">{data.notice}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && (
          <>
            <div className="chips">
              {cats.map((c) => <button type="button" key={c.id} className={c.id === cat?.id ? "on" : ""} onClick={() => setCatId(c.id)}>{c.name} ({c.products.length})</button>)}
            </div>
            <div className="exadd pdnew">
              <input placeholder="اسم قسم جديد" value={newCat} onChange={(e) => setNewCat(e.target.value)} />
              <button type="button" className="exbtn" disabled={busy || !newCat.trim()} onClick={() => void addCat()}>➕ إضافة قسم</button>
            </div>
            {cat
              ? <CatCard key={cat.id} cat={cat} cats={cats} busy={busy} call={call} />
              : <div className="empty">لسه ماكو أقسام. ضيف قسم حتى تبدي.</div>}
            <Bulk result={data} busy={busy} call={call} />
            {data.ret && <RetDisc key={JSON.stringify(data.ret)} ret={data.ret} busy={busy} call={call} />}
          </>
        )}
      </div>
      {busy && <div className="bar"><div className="in"><div className="sum"><small>جاري الحفظ...</small></div></div></div>}
    </Holders.Provider>
  );
}

function CatCard({ cat, cats, busy, call }: { cat: Cat; cats: Cat[]; busy: boolean; call: Call }) {
  const [open, setOpen] = useState<number | null>(null);
  const [name, setName] = useState(cat.name);
  return (
    <div className="card">
      <h2>📂 {cat.name}</h2>
      {cat.products.length ? (
        <table className="extable"><tbody>
          <tr><th>المنتج</th><th className="p">السعر</th><th className="p">بالمتجر</th></tr>
          {cat.products.map((p) => (
            <ProductRows key={p.id} p={p} cats={cats} catId={cat.id} open={open === p.id} toggle={() => setOpen(open === p.id ? null : p.id)} close={() => setOpen(null)} busy={busy} call={call} />
          ))}
        </tbody></table>
      ) : <div className="empty">هذا القسم فارغ، والطالب ما يشوفه لحد ما تضيف بي منتج.</div>}
      <div className="expad">
        {!!cat.products.length && (
          <div className="exline pdhideall">
            <button type="button" className="exbtn" disabled={busy || cat.products.every((p) => !p.hidden)} onClick={() => void call({ action: "hideCat", id: cat.id, hidden: false })}>👁 إظهار الكل</button>
            <button type="button" className="exbtn" disabled={busy || cat.products.every((p) => p.hidden)} onClick={() => void call({ action: "hideCat", id: cat.id, hidden: true })}>🙈 إخفاء الكل</button>
          </div>
        )}
        <div className="exhint">❓ يسأل: اللي يشتري هذا المنتج ينفتح عنده السؤال العلمي. 🚫 ما يسأل: هذا المنتج ما يفتحه.</div>
        <div className="exhint">المنتج المخفي ما يطلع بالمتجر. مو حذف، واللي اشتراه قبل تبقى مشترياته عنده.</div>
        <AddProduct catId={cat.id} busy={busy} call={call} />
        <div className="exfoot">
          <div className="exadd">
            <input aria-label="اسم القسم" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="exbtn" disabled={busy || !name.trim() || name.trim() === cat.name} onClick={() => void call({ action: "renameCat", id: cat.id, name })}>حفظ اسم القسم</button>
          </div>
          <Confirm label={`🗑 حذف القسم ومنتجاته (${cat.products.length})`} disabled={busy} onYes={() => void call({ action: "delCat", id: cat.id })} />
        </div>
      </div>
    </div>
  );
}

function ProductRows({ p, cats, catId, open, toggle, close, busy, call }: { p: Product; cats: Cat[]; catId: number; open: boolean; toggle: () => void; close: () => void; busy: boolean; call: Call }) {
  return (
    <>
      <tr className={"exrow" + (open ? " sel" : "") + (p.hidden ? " pdhidden" : "")} onClick={toggle}>
        <td><b>{p.name}</b> <small className="adentag">📅 {p.season ?? 27}</small><small className="pdmode">{modeLabel(p.mode)}</small>{p.stock && Object.entries(p.stock).filter(([, s]) => s.out || s.count !== null).map(([l, s]) => <small key={l} className="pdmode">{s.out ? `⛔ خلص ${l}` : `📦 ${l}: ${s.count}`}{s.waiting ? ` · 🔔 ${s.waiting} ينتظرون` : ""}</small>)}</td>
        <td className="p">{fmt(p.price)}</td>
        <td className="p"><button type="button" className="exbtn pdeye" disabled={busy} onClick={(e) => { e.stopPropagation(); void call({ action: "hide", id: p.id, hidden: !p.hidden }); }}>{p.hidden ? "🙈 مخفي" : "👁 ظاهر"}</button>
          <button type="button" className="exbtn pdeye pdask" disabled={busy} onClick={(e) => { e.stopPropagation(); void call({ action: "ask", id: p.id, ask: !p.ask }); }}>{p.ask ? "❓ يسأل" : "🚫 ما يسأل"}</button></td>
      </tr>
      {open && <tr><td colSpan={3} className="expanel"><EditProduct key={`${p.name}|${p.price}|${p.mode}|${catId}`} p={p} cats={cats} catId={catId} close={close} busy={busy} call={call} />{p.stock && <StockEdit key={JSON.stringify(p.stock)} p={p} busy={busy} call={call} />}</td></tr>}
    </>
  );
}

/** 📅 الموسم: «27» = السنة الدراسية 2026–2027 (طلبه 2026-12-01) */
function SeasonPicker({ season, setSeason }: { season: number; setSeason: (s: number) => void }) {
  return <div className="seg">{[27, 28, 29].map((y) => <button type="button" key={y} className={season === y ? "on" : ""} onClick={() => setSeason(y)}>موسم {y}</button>)}</div>;
}
function ModePicker({ mode, setMode }: { mode: string; setMode: (m: string) => void }) {
  return <div className="seg">{MODES.map(([k, l]) => <button type="button" key={k} className={mode === k ? "on" : ""} onClick={() => setMode(k)}>{l}</button>)}</div>;
}

function EditProduct({ p, cats, catId, close, busy, call }: { p: Product; cats: Cat[]; catId: number; close: () => void; busy: boolean; call: Call }) {
  const [name, setName] = useState(p.name);
  const [price, setPrice] = useState(String(p.price));
  const [mode, setMode] = useState(p.mode);
  const [target, setTarget] = useState(catId);
  const [season, setSeason] = useState(p.season ?? 27);
  const [whole, setWhole] = useState(p.wholesale ? String(p.wholesale) : "");
  const same = name.trim() === p.name && price === String(p.price) && mode === p.mode && target === catId && season === (p.season ?? 27) && whole === (p.wholesale ? String(p.wholesale) : "");
  // 🏭 الكلفة من دفعات المطبعة (لكل منهج)، والربح بالمفرد وبالجملة
  const costs = Object.entries(p.inv ?? {}).filter(([, v]) => v.batches.unit).map(([l, v]) => [l, v.batches.unit!] as const);
  const n = (v: string) => Number(v.replace(/\D/g, "")) || 0;
  return (
    <div>
      <label>اسم المنتج</label>
      <input value={name} onChange={(e) => setName(e.target.value)} />
      {name.trim() !== p.name && <div className="hint pdhint">⚠️ البوت يعرف الفصل اللي يفتحه المنتج من اسمه. خلي كلمة «امتحانات» واسم الفصل مثل ما هن.</div>}
      <label>السعر بالدينار</label>
      <input className="ltr" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
      <label>🏬 سعر الجملة (للمكتبات والموزعين، فارغ = ماكو)</label>
      <input className="ltr" inputMode="numeric" value={whole} placeholder="مثلاً 12000" onChange={(e) => setWhole(e.target.value.replace(/\D/g, ""))} />
      <div className="hint pdhint">المكتبة تبيع للطالب بسعر المفرد، وتسلّمك سعر الجملة بس، والفرق ربحها.</div>
      {costs.map(([l, c]) => <div key={l} className="hint pdhint">🏭 {l}: النسخة تكلفك {c.toLocaleString("en")} · ربحك بالمفرد {(n(price) - c).toLocaleString("en")}{whole ? ` · بالجملة ${(n(whole) - c).toLocaleString("en")}` : ""}</div>)}
      <label>نوع الطالب اللي يشوفه</label>
      <ModePicker mode={mode} setMode={setMode} />
      <label>📅 الموسم</label>
      <SeasonPicker season={season} setSeason={setSeason} />
      <label>القسم</label>
      <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
        {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
      <div className="exline pdactions">
        <button type="button" className="btn" disabled={busy || same} onClick={async () => { if (await call({ action: "save", id: p.id, name, price, mode, catId: target, season, wholesale: whole })) close(); }}>حفظ</button>
        <Confirm label="🗑 حذف المنتج" disabled={busy} onYes={() => void call({ action: "del", id: p.id })} />
      </div>
    </div>
  );
}

function AddProduct({ catId, busy, call }: { catId: number; busy: boolean; call: Call }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [mode, setMode] = useState("");
  const [season, setSeason] = useState(27);
  return (
    <div>
      <div className="exlabel">➕ منتج جديد بهذا القسم</div>
      <div className="exadd">
        <input placeholder="اسم المنتج" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="exnum pdprice" inputMode="numeric" placeholder="السعر" value={price} onChange={(e) => setPrice(e.target.value)} />
      </div>
      <ModePicker mode={mode} setMode={(m) => setMode(mode === m ? "" : m)} />
      <div className="exhint">إذا ما تختار، النوع ينعرف من الاسم: «حضوري» أو «إلكتروني»، وغيرها كليهما.</div>
      <SeasonPicker season={season} setSeason={setSeason} />
      <button type="button" className="exbtn" disabled={busy || !name.trim() || !price.trim()} onClick={async () => {
        if (await call({ action: "add", catId, name, price, mode, season })) { setName(""); setPrice(""); setMode(""); }
      }}>➕ إضافة المنتج</button>
    </div>
  );
}

function Bulk({ result, busy, call }: { result: Data; busy: boolean; call: Call }) {
  const [text, setText] = useState("");
  const [show, setShow] = useState(false);
  return (
    <div className="card expad pdbulk">
      <button type="button" className="exqhead" onClick={() => setShow(!show)}><span>📥 إضافة منتجات دفعة وحدة</span><span>{show ? "▲" : "▼"}</span></button>
      {show && (
        <div>
          <div className="exhint">السطر اللي يبدي بعلامة # هو اسم القسم، وتحته كل منتج بسطر: الاسم = السعر</div>
          <textarea className="pdtext" rows={7} placeholder={"# المحاضرات\nالمحاضرة الأولى = 5000\nالمحاضرة الثانية = 5000"} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="button" className="btn" disabled={busy || !text.trim()} onClick={async () => {
            // السطور اللي ما انفهمت تبقى بالمربع حتى تتصلح
            const r = await call({ action: "bulk", text });
            if (r) setText((r.bad ?? []).join("\n"));
          }}>إضافة</button>
          {result.added && <div className="exhint pdresult">✅ تمت إضافة {result.added.length} منتج.</div>}
          {!!result.bad?.length && <div className="exbad pdresult">⚠️ هاي السطور ما انفهمت وما انضافت ({result.bad.length}). صلحها بالمربع وضيفها مرة ثانية.</div>}
        </div>
      )}
    </div>
  );
}

/** المخزن لكل منهج: الطالب اللي منهجه خلص يشوف «⏳ خلص لمنهجك» ويگدر يدوس «🔔 بلّغني». العدد اختياري: كل بيعة تنقص،
 *  ومن يوصل صفر يصير «خلص» وحده، والإلغاء يرجعه. حد التنبيه: يوصلك خبر من يوصل له */
function StockEdit({ p, busy, call }: { p: Product; busy: boolean; call: Call }) {
  return (
    <div className="form adtop">
      <label>📦 المخزن لكل منهج</label>
      {Object.entries(p.stock ?? {}).map(([lang, s]) => <StockLang key={lang} id={p.id} lang={lang} s={s} inv={p.inv?.[lang]} busy={busy} call={call} />)}
    </div>
  );
}
function StockLang({ id, lang, s, inv, busy, call }: { id: number; lang: string; s: Stock; inv?: Inv; busy: boolean; call: Call }) {
  const [count, setCount] = useState(s.count === null ? "" : String(s.count));
  const [low, setLow] = useState(s.low === null ? "" : String(s.low));
  return (
    <div className="cpbox expad adtop">
      <div className="exline"><b>{lang}</b>
        <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "stock", id, lang, out: !s.out })}>{s.out ? "⛔ خلص (دوس حتى يصير متوفر)" : "✅ متوفر (دوس حتى يصير خلص)"}</button>
      </div>
      {s.waiting > 0 && <div className="exhint">🔔 {s.waiting} طالب ينتظرون يتوفر. أول ما يصير متوفر يوصلهم خبر.</div>}
      <div className="adtwo">
        <div><label>العدد بالمخزن (فارغ = ما أعدّ)</label><input inputMode="numeric" value={count} placeholder="مثلاً 1000" onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} /></div>
        <div><label>نبّهني من يبقى</label><input inputMode="numeric" value={low} placeholder="مثلاً 50" onChange={(e) => setLow(e.target.value.replace(/\D/g, ""))} /></div>
      </div>
      <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "stock", id, lang, count, low })}>💾 احفظ العدد</button>
      {inv && <Batches id={id} lang={lang} inv={inv} busy={busy} call={call} />}
      {inv && <HeldBox id={id} lang={lang} inv={inv} busy={busy} call={call} />}
    </div>
  );
}

/** 📥 دفعة من المطبعة: العدد ينضاف، والمبلغ يروح للمصروفات، وكلفة النسخة تطلع */
function Batches({ id, lang, inv, busy, call }: { id: number; lang: string; inv: Inv; busy: boolean; call: Call }) {
  const [qty, setQty] = useState("");
  const [cost, setCost] = useState("");
  const [supplier, setSupplier] = useState("");
  const [open, setOpen] = useState(false);
  return (
    <div className="adtop">
      <button type="button" className="exbtn" onClick={() => setOpen(!open)}>📥 استلمت دفعة من المطبعة{inv.batches.unit ? ` · النسخة تكلفك ${inv.batches.unit.toLocaleString("en")}` : ""}</button>
      {open && <div className="form adtop">
        <div className="adtwo">
          <div><label>كم نسخة</label><input inputMode="numeric" value={qty} placeholder="مثلاً 500" onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} /></div>
          <div><label>شكد دفعت كلها</label><input inputMode="numeric" value={cost} placeholder="مثلاً 1500000" onChange={(e) => setCost(e.target.value.replace(/\D/g, ""))} /></div>
        </div>
        <input placeholder="المطبعة (اختياري)" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
        <button type="button" className="exbtn" disabled={busy || !qty} onClick={() => void call({ action: "batch", id, lang, qty, cost, supplier }).then((r) => { if (r) { setQty(""); setCost(""); setSupplier(""); } })}>✅ ضيفها للمخزن</button>
        <div className="exhint">العدد ينضاف للمخزن، والمبلغ يروح وحده لـ💸 المصروفات «📚 طباعة الملازم».</div>
        {!!inv.batches.list.length && <div className="exhint">آخر الدفعات: {inv.batches.list.map((b) => `${b.day}: ${b.qty} نسخة${b.cost ? ` بـ${b.cost.toLocaleString("en")}` : ""}${b.supplier ? ` (${b.supplier})` : ""}`).join(" · ")}</div>}
      </div>}
    </div>
  );
}

/** 📦 النسخ اللي عند كل مكتبة لو مساعد: سلّمته، باع، باقي عده */
function HeldBox({ id, lang, inv, busy, call }: { id: number; lang: string; inv: Inv; busy: boolean; call: Call }) {
  const holders = useContext(Holders);
  const [holder, setHolder] = useState("");
  const [qty, setQty] = useState("");
  const [open, setOpen] = useState(false);
  const away = inv.held.reduce((t, h) => t + h.left, 0);
  return (
    <div className="adtop">
      <button type="button" className="exbtn" onClick={() => setOpen(!open)}>📦 عند المكتبات والمساعدين{away ? `: ${away} نسخة` : ""}{inv.home !== null ? ` · عندك بالمخزن ${inv.home}` : ""}</button>
      {open && <div className="form adtop">
        {!!inv.held.length && <table className="extable"><tbody>
          <tr><th></th><th>سلّمته</th><th>باع</th><th>رجّع</th><th>باقي عده</th></tr>
          {inv.held.map((h) => <tr key={h.key}><td>{h.name}</td><td className="p">{h.given}</td><td className="p">{h.sold}</td><td className="p">{h.back || ""}</td><td className="p"><b>{h.left}</b></td></tr>)}
        </tbody></table>}
        <select aria-label="المكتبة لو المساعد" value={holder} onChange={(e) => setHolder(e.target.value)}>
          <option value="">اختار المكتبة لو المساعد</option>
          {holders.map((h) => <option key={h.key} value={h.key}>{h.name}</option>)}
        </select>
        <input inputMode="numeric" value={qty} placeholder="كم نسخة" onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} />
        <div className="exline">
          <button type="button" className="exbtn" disabled={busy || !holder || !qty} onClick={() => void call({ action: "hand", id, lang, holder, qty }).then((r) => { if (r) setQty(""); })}>📦 سلّمته</button>
          <button type="button" className="exbtn" disabled={busy || !holder || !qty} onClick={() => void call({ action: "hand", id, lang, holder, qty, back: true }).then((r) => { if (r) setQty(""); })}>↩️ رجّعها</button>
        </div>
        <div className="exhint">كل بيعة من المكتبة لو المساعد تنقص من «باقي عده» وحدها. «عندك بالمخزن» = العدد بالمخزن ناقص اللي عدهم.</div>
      </div>}
    </div>
  );
}

/** خصم طالب العام: اللي اشترى امتحانات أو محاضرات فصل بالسنة الدراسية اللي فاتت، ياخذ نفس الشي هالسنة بخصم */
function RetDisc({ ret, busy, call }: { ret: Ret; busy: boolean; call: Call }) {
  const [pct, setPct] = useState(String(ret.pct));
  const [start, setStart] = useState(ret.start);
  return (
    <div className="card expad">
      <h2>🎁 خصم طالب العام</h2>
      <div className="exhint">
        الطالب اللي اشترى <b>امتحانات</b> أو <b>محاضرات</b> فصل بالسنة الدراسية اللي فاتت، يشتري نفس الشي من نفس الفصل هالسنة بخصم.
        الخصم لكل فصل ولكل نوع: اللي أخذ امتحانات الفصل بس، ياخذ خصم على امتحاناته بس. يطلع بالمتجر وبالبيع بالمكتبة والمكتب وبالوصل.
      </div>
      <div className="exline">
        <button type="button" className="exbtn" disabled={busy} onClick={() => void call({ action: "retDisc", on: !ret.on })}>{ret.on ? "✅ شغّال (دوس حتى يطفى)" : "⛔ مطفي (دوس حتى يشتغل)"}</button>
      </div>
      <label className="exlabel adtop">نسبة الخصم (من 1 إلى 100)</label>
      <div className="exadd">
        <input inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^0-9٠-٩]/g, ""))} />
        <span>%</span>
      </div>
      <label className="exlabel adtop">بداية السنة الدراسية (الشهر-اليوم)</label>
      <div className="exadd">
        <input dir="ltr" placeholder="06-01" value={start} onChange={(e) => setStart(e.target.value.trim())} />
      </div>
      <div className="exhint">مثلاً 06-01 يعني السنة الدراسية تبدي بأول يوم من الشهر السادس. اللي اشترى قبلها ينحسب على السنة اللي فاتت.</div>
      <button type="button" className="btn" disabled={busy || (pct === String(ret.pct) && start === ret.start)}
        onClick={() => void call({ action: "retDisc", pct, start })}>💾 احفظ</button>
    </div>
  );
}
