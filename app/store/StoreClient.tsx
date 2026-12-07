"use client";
import { useEffect, useRef, useState } from "react";
import {
  AR_NAME_ERR, CURR_OPTS, Err, type Errs, PhoneInput, SIDE_OPTS, Seg, cleanName, cleanPhone, closeApp, fmt, haptic, nameOk, phoneErr, scrollToFirst, sendToBot, useBotData, deviceId,
} from "./shared";
import { AgreeNotice, WordOrder } from "./agreeSteps";
import { REFUND_SENTENCE, RET_DISC_LABEL, chaptersInOrder, firstRoundOnly, lineTotal, oneOnly, termSentenceFor } from "../../lib/orderRules.ts";

// شاشات التنبيه بالترتيب: موافقتين وترتيب قبل المتجر، وبعد اختيار المنتجات حسب اللي بالسلة
type Gate = "" | "a1" | "a2" | "aw" | "many" | "t1" | "tw";
// رابع رقم 0: خلص لمنهج الطالب
type Item = [number, string, number, number?];
type Data = {
  c: [string, Item[]][]; g: string[]; f: number[]; w?: string[]; mk?: string[]; mkT?: string;
  p?: { n?: string; cu?: string; g?: string; s?: string; a?: string; p1?: string; p2?: string };
  tk?: string;
  // خصم طالب العام: [رقم المنتج، سعر أول نسخة بعد الخصم]. السيرفر يحسبه من جديد ويقارن المجموع
  rd?: [number, number][];
  // 📅 موسم كل منتج (27، 28…): يطلع جنب اسمه (طلبه 2026-12-01)
  ss?: Record<string, number>;
  // 🎁 خصم التفوق بالسيطرة: النسبة والمنتجات اللي عليها (المحاضرات والامتحانات). السيرفر يحسبه من جديد
  sd?: { p: number; ids: number[] };
  // 📍 وين أشتري؟ [الاسم، المحافظة، العنوان، التلفون]
  lb?: [string, string, string, string][];
};

export default function StoreClient() {
  const D = useBotData<Data>({ c: [], g: [], f: [] });
  return D ? <Store D={D} /> : null;
}

function Store({ D }: { D: Data }) {
  const P = D.p;
  const locked = !!P;   // المسجل: معلوماته مقفولة
  const prod = new Map(D.c.flatMap(([, items]) => items.map(([id, n, p]) => [id, { n, p }] as const)));
  const disc = new Map(D.rd ?? []);
  const [cart, setCart] = useState<Record<number, number>>({});
  const [page, setPage] = useState(1);
  const [gate, setGate] = useState<Gate>("a1");
  const [termOk, setTermOk] = useState(false);
  const [manyFor, setManyFor] = useState("");
  const [sending, setSending] = useState(false);
  // ⬇️ «تأكيد وإرسال الطلب» ما يطلع إلا يوصل لآخر الصفحة ويشوف معلوماته وملخص طلبه (طلبه 2026-12-06: «خاف يدوس بدون ما يمر على المعلومات»)
  const endRef = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(false);
  const [sendErr, setSendErr] = useState("");
  const [sent, setSent] = useState(false);
  // ✅ رقم الطلب بعد ما انحفظ، وإلغاؤه من صفحة «تم استلام طلبك» نفسها
  const [oid, setOid] = useState(0);
  const [canceled, setCanceled] = useState("");
  const [cancelErr, setCancelErr] = useState("");
  const [name, setName] = useState(P?.n ?? "");
  const [curr, setCurr] = useState(P?.cu ?? "");
  const [gov, setGov] = useState(P?.g ?? "");
  const [side, setSide] = useState(P?.s ?? "");
  const [area, setArea] = useState(P?.a ?? "");
  const [ph1, setPh1] = useState(P?.p1 ?? "");
  const [ph2, setPh2] = useState(P?.p2 ?? "");
  const [errs, setErrs] = useState<Errs>({});

  const entries = Object.entries(cart).map(([id, q]) => [Number(id), q] as const);
  // 🎁 خصم التفوق: كل نسخة تنقص p% (نفس حساب السيرفر بالضبط)
  const sdIds = new Set(D.sd?.ids ?? []);
  const sdF = (x: number, id: number) => (D.sd && sdIds.has(id) ? x - Math.round((x * D.sd.p) / 100) : x);
  const line = (id: number, q: number) => { const p = prod.get(id)!.p, d = disc.get(id); return q <= 0 ? 0 : d == null ? q * sdF(p, id) : sdF(d, id) + (q - 1) * sdF(p, id); };
  const sdOff = entries.reduce((s, [id, q]) => s + lineTotal(prod.get(id)!.p, q, disc.get(id)) - line(id, q), 0);
  const sub = entries.reduce((s, [id, q]) => s + line(id, q), 0);
  const govIdx = D.g.indexOf(gov);
  const fee = govIdx < 0 ? 0 : D.f[govIdx];

  function chg(id: number, d: number) {
    setCart((c) => {
      const q = Math.max(0, (c[id] ?? 0) + d);
      const next = { ...c };
      if (q) next[id] = q; else delete next[id];
      return next;
    });
    haptic();
  }
  function go(p: number) { setPage(p); setAtEnd(false); window.scrollTo(0, 0); }
  useEffect(() => {
    const el = endRef.current;
    if (!el || page !== 2 || gate) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setAtEnd(true); });
    io.observe(el);
    return () => io.disconnect();
  }, [page, gate]);
  function show(g: Gate) { setGate(g); window.scrollTo(0, 0); }
  const names = entries.map(([id]) => prod.get(id)!.n);
  const chapters = chaptersInOrder(names);
  const chaptersKey = chapters.join("|");
  /** بعد اختيار المنتجات: يطلع التنبيه اللي يخص السلة، وبعدها صفحة المعلومات */
  function afterShop(many = manyFor) {
    if (chapters.length > 1 && many !== chaptersKey) return show("many");
    if (names.some(firstRoundOnly) && !termOk) return show("t1");
    setGate("");
    go(2);
  }
  function onGov(g: string) {
    setGov(g);
    if (g !== "بغداد") setSide("");
  }
  function submit() {
    if (page === 1) return afterShop();
    const e: Errs = {};
    const n = cleanName(name);
    // المسجل: اسمه ومنهجه وعنوانه مقفولة ومحفوظة، فما تنفحص (طلبه 2026-12-01: غلط بحقل مقفول ما يگدر يصلحه)
    if (!locked) {
      if (!nameOk(n)) e.name = AR_NAME_ERR;
      if (!curr) e.curr = "اختر المنهج";
      if (!gov) e.gov = "اختر المحافظة";
      if (gov === "بغداد" && !side) e.side = "اختر الرصافة أو الكرخ";
      if (area.trim().length < 2) e.area = "اكتب اسم المنطقة";
    }
    const p1 = cleanPhone(ph1), p2 = cleanPhone(ph2);
    const a = phoneErr(p1), b = phoneErr(p2);
    if (a) e.ph1 = a;
    if (b) e.ph2 = b; else if (p1 === p2) e.ph2 = "الرقم الثاني لازم يختلف عن الأول";
    setErrs(e);
    if (scrollToFirst(e)) return;
    const order = { n, cu: curr, g: gov, s: side, a: area.trim(), p1, p2, i: entries.map(([id, q]) => [id, q]), t: sub + fee, ag: 1, tm: termOk ? 1 : 0, mn: manyFor === chaptersKey ? 1 : 0 };
    if (D.tk) void sendOrder(order); else sendToBot(order);
  }
  // «🔔 بلّغني لما يتوفر»: ينحفظ اسمه ويوصله خبر أول ما يرجع
  async function notifyMe(pid: number) {
    try {
      const res = await fetch("/api/home", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: D.tk, action: "stockWait", pid, device: await deviceId() }) });
      const j = await res.json();
      alert(res.ok ? j.notice : (j.error ?? "صار خطأ"));
    } catch { alert("ماكو اتصال، حاول مرة ثانية"); }
  }
  // الطلب يروح للسيرفر مباشرة، لأن الصفحة ممكن تنفتح من القائمة وهناك sendData ما مضمون
  async function sendOrder(order: unknown) {
    if (sending) return;
    setSending(true);
    setSendErr("");
    try {
      const res = await fetch("/api/home", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: D.tk, action: "order", order, device: await deviceId() }) });
      const j = await res.json();
      if (res.ok && j.oid) { setOid(Number(j.oid)); setSent(true); setSending(false); window.scrollTo(0, 0); return; }
      if (res.ok) { if (!closeApp()) { setSent(true); setSending(false); window.scrollTo(0, 0); } return; }
      setSendErr(j.error ?? "ما انرسل الطلب، حاول مرة ثانية");
    } catch { setSendErr("ماكو اتصال، ما انرسل الطلب. حاول مرة ثانية"); }
    setSending(false);
  }

  // 🔄 من يتطبع الطلب (انرسل للتوصيل) زر الإلغاء يختفي وحده (طلبه 2026-12-06)
  const [canCancel, setCanCancel] = useState(true);
  useEffect(() => {
    if (!sent || !(oid > 0) || canceled || !D.tk) return;
    const check = async () => {
      try {
        const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: D.tk, action: "orders", device: await deviceId() }) });
        if (!res.ok) return;
        const o = ((await res.json()).list as { id: number; cancel: boolean }[]).find((x) => x.id === oid);
        if (o && !o.cancel) setCanCancel(false);
      } catch { /* ماكو اتصال: يبقى مثل ما هو */ }
    };
    const t = setInterval(() => { if (!document.hidden) void check(); }, 15000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", check); };
  }, [sent, oid, canceled]); // eslint-disable-line react-hooks/exhaustive-deps
  async function cancelOrder() {
    if (!confirm(`إلغاء الطلب #${oid}؟`)) return;
    setCancelErr("");
    try {
      const res = await fetch("/api/my", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: D.tk, action: "cancel", id: oid, device: await deviceId() }) });
      const j = await res.json();
      if (res.ok) setCanceled(j.notice || `❌ انلغى طلبك #${oid}`); else setCancelErr(j.error ?? "صار خطأ");
    } catch { setCancelErr("ماكو اتصال، حاول مرة ثانية"); }
  }
  // باللابتوب (متصفح عادي) ماكو شي يتسد: الصفحة تگول وصل، بدل ما تبقى «جاري الإرسال»
  // ✅ «تم استلام طلبك» بالشكل ١ اللي اختاره قصي العميري (2026-12-06): علامة صح بدائرة ذهبية، رقم الطلب، التفاصيل ببطاقة،
  // وزرين: رجوع للرئيسية، وإلغاء الطلب (يختفي من ينلغي)
  if (sent) return (
    <div className="shop">
      <header><img src="/logo.png" alt="" /><h1>قصي العميري</h1></header>
      <div className="wrap okpage">
        <div className="okmark">✓</div>
        <h2 className="okh">{canceled ? "انلغى طلبك" : oid ? "تم استلام طلبك بنجاح" : "وصل طلبك"}</h2>
        {oid > 0 && <div className="oknum"><span>رقم الطلب #{oid}</span></div>}
        {oid > 0 && !canceled ? (
          <>
            <div className="okcard">🚚 سيصلك الطلب خلال مدة من <b>12 ساعة إلى 48 ساعة</b>.<br />⚠️ وللتذكير: جميع المشتريات <b>غير قابلة للإرجاع إطلاقاً ولأي سبب كان</b>.</div>
            {canCancel ? <p className="oksmall">↩️ يمكنك إلغاء الطلب ما دام زر الإلغاء ظاهر، وعندما يختفي لا يمكن بعدها إلغاء الطلب، لأنه انرسل لشركة التوصيل.</p> : <p className="oksmall">🚚 طلبك انرسل لشركة التوصيل.</p>}
          </>
        ) : canceled ? <div className="okcard">{canceled}</div> : <p className="oksmall">رقم طلبك وتفاصيله وصلت بمحادثة البوت.</p>}
        {cancelErr && <div className="card warn exerr">⚠️ {cancelErr}</div>}
        <div className="okbtns">
          {/* 🏠 بالتطبيق يرجع للدائرة (رئيسية التطبيق) مو لشبكة المتجر (طلبه 2026-12-06) */}
          {D.tk && <a className="okkey" href={typeof window !== "undefined" && new URLSearchParams(location.search).get("app") ? "qmath://home" : `/store/home?t=${encodeURIComponent(D.tk)}`}>🏠 رجوع للرئيسية</a>}
          {oid > 0 && !canceled && canCancel && D.tk && <button type="button" className="okcancel" onClick={() => void cancelOrder()}>❌ إلغاء الطلب #{oid}</button>}
        </div>
      </div>
    </div>
  );
  return (
    <div className="shop">
      <header>
        <img src="/logo.png" alt="" />
        <h1>قصي العميري</h1>
        {!gate && (
          <div className="steps">
            <span className={page === 1 ? "on" : ""}>1  اختر المنتجات</span>
            <span className={page === 2 ? "on" : ""}>2  معلوماتك</span>
          </div>
        )}
      </header>

      <div className="wrap">
        {gate === "a1" && <AgreeNotice key="a1" step="1 من 3" onOk={() => show("a2")}>{REFUND_SENTENCE}.</AgreeNotice>}
        {gate === "a2" && <AgreeNotice key="a2" step="2 من 3" title="⚠️ تأكيد ثاني" onOk={() => show("aw")}><b>✅ الخطوة الأولى تمت.</b> اقرا الشرط مرة ثانية وأكد:<br />{REFUND_SENTENCE}.</AgreeNotice>}
        {gate === "aw" && <WordOrder step="3 من 3" sentence={REFUND_SENTENCE} onDone={() => show("")} />}
        {gate === "many" && (
          <AgreeNotice title="⚠️ تذكر" okLabel="✅ أكمل الطلب" onOk={() => { setManyFor(chaptersKey); afterShop(chaptersKey); }}
            other={<button type="button" className="agghost" onClick={() => show("")}>✏️ أعدل طلبي</button>}>
            جميع المشتريات غير قابلة للإرجاع إطلاقاً، <span className="agflash">لذلك من الأفضل لك أن تسجل الآن في فصل واحد.</span>
          </AgreeNotice>
        )}
        {gate === "t1" && <AgreeNotice onOk={() => show("tw")}>{termSentenceFor(names)}.</AgreeNotice>}
        {gate === "tw" && <WordOrder sentence={termSentenceFor(names)} onDone={() => { setTermOk(true); setGate(""); go(2); }} />}

        <section className={!gate && page === 1 ? "" : "hide"}>
          {!D.c.length && <div className="empty">لا توجد منتجات حاليا.</div>}
          {!!D.w?.length && <div className="card warn">⚠️ <b>تنبيه:</b> امتحانات <b>{D.w.join("، ")}</b> <b>إلكترونية فقط</b>، لأن فاتك هواية من المادة وما تلحق حضوري.</div>}
          {D.sd && <div className="card warn">🎉 <b>عندك خصم التفوق بالسيطرة {D.sd.p}%</b> على هذا الطلب، ينحسب وحده على المحاضرات والامتحانات (الملازم والتوصيل بدون خصم).</div>}
          {disc.size > 0 && (
            <div className="card warn">
              <b>{RET_DISC_LABEL}</b> 🌷<br />
              {[...disc].filter(([id]) => prod.has(id)).map(([id, d]) => <div key={id}>• {prod.get(id)!.n}: بدل <s>{fmt(prod.get(id)!.p)}</s> صار <b>{fmt(d)}</b></div>)}
            </div>
          )}
          {/* ⚠️ نص التنبيه يكتبه قصي العميري من «💻 فصول إلكترونية فقط»، و«{الفصل}» يصير اسم الفصل */}
          {!!D.mk?.length && <div className="card warn" style={{ whiteSpace: "pre-line" }}>{String(D.mkT || "⚠️ تنبيه: {الفصل} بدا من فترة. إذا تشتريه، نسويلك جدول تعويضي مكثف إلكتروني للمادة اللي فاتتك، وبعدها ترجع تمتحن ويا جماعتك.").split("{الفصل}").map((part, i) => <span key={i}>{i > 0 && <b>{D.mk!.join("، ")}</b>}{part}</span>)}</div>}
          {!!D.lb?.length && <WhereToBuy list={D.lb} gov={P?.g ?? ""} />}
          {D.c.map(([cname, items]) => (
            // 🛒 الشكل ١ (اختاره 2026-12-06): كل منتج سطر مرفوع مثل زر الكيبورد، ويمه زرين صغار للزيادة والنقصان
            <div className="pcat" key={cname}>
              <h2 className="pcath">📂 {cname}</h2>
              {items.map(([id, n, p, ok]) => ok === 0 ? (
                <div key={id} className="prow off">
                  <div className="pt"><div className="pn">{n}</div><small>⏳ خلص لمنهجك هسه</small></div>
                  <button type="button" className="pkey" onClick={() => void notifyMe(id)}>🔔 بلّغني</button>
                </div>
              ) : (
                <div key={id} className={"prow" + (cart[id] ? " sel" : "")}>
                  <div className="pt">
                    <div className="pn">{n}{D.ss?.[id] && <small className="pdseason"> · موسم {D.ss[id]}</small>}</div>
                    {disc.has(id)
                      ? <div className="pp"><s>{fmt(p)}</s> {fmt(disc.get(id)!)} <small>{RET_DISC_LABEL}</small></div>
                      : <div className="pp">{fmt(p)}</div>}
                  </div>
                  <div className="pq">
                    {!!cart[id] && <><button type="button" className="pqb" aria-label="نقّص" onClick={() => chg(id, -1)}>−</button>{oneOnly(n) ? <b>✓</b> : <b>{cart[id]}</b>}</>}
                    {/* 🔑 المحاضرات والامتحانات كود ينشرى مرة وحدة: بلا عداد، بس تختاره لو تشيله */}
                    {!(oneOnly(n) && cart[id]) && <button type="button" className="pqb add" aria-label="زيد" onClick={() => chg(id, 1)}>+</button>}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </section>

        {/* 📝 الشكل ١ (اختاره قصي العميري 2026-12-06): مثل فورمة التسجيل، بطاقات بخط ذهبي فوگ؛ المسجل معلوماته مقفولة بقفل صغير،
            والتلفونات ببطاقة لحالها تحتها خط ذهبي، والملخص ببطاقة ثالثة */}
        <section className={!gate && page === 2 ? "oform" : "hide"}>
          <div className="ocard">
            <h2 className="oh">📝 معلومات الطلب</h2>
            {locked ? (
              <div className="olock">
                <div className="ow"><small>الاسم الرباعي 🔒</small><b>{name || "—"}</b></div>
                <div><small>المنهج 🔒</small><b>{curr || "—"}</b></div>
                <div><small>المنطقة 🔒</small><b>{area || "—"}</b></div>
                <div className="ow"><small>المحافظة 🔒</small><b>{gov ? gov + (side ? " - " + side : "") : "—"}</b></div>
              </div>
            ) : (
              <div className="form">
                <label>الاسم الرباعي</label>
                <input placeholder="بالعربي، مثال: عبد الله مصطفى علي احمد" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
                <Err id="name" errs={errs} />
                <label>المنهج</label>
                <Seg options={CURR_OPTS} value={curr} onPick={setCurr} />
                <Err id="curr" errs={errs} />
                <label>المحافظة</label>
                <select value={gov} onChange={(e) => onGov(e.target.value)}>
                  <option value="">اختر المحافظة</option>
                  {D.g.map((g, i) => <option key={g} value={g}>{g + "  —  توصيل " + fmt(D.f[i])}</option>)}
                </select>
                <Err id="gov" errs={errs} />
                <div className={gov === "بغداد" ? "" : "hide"}>
                  <label>الجانب</label>
                  <Seg options={SIDE_OPTS} value={side} onPick={setSide} />
                  <Err id="side" errs={errs} />
                </div>
                <label>المنطقة</label>
                <input placeholder="اسم المنطقة" autoComplete="off" value={area} onChange={(e) => setArea(e.target.value)} />
                <Err id="area" errs={errs} />
              </div>
            )}
          </div>

          <div className="ocard">
            {locked && <p className="onote">📞 <b>أرقام الهاتف</b> تگدر تغيرها لهذا الطلب، بس إذا تريد الطلب يوصل على أرقام أخرى.</p>}
            <div className="form">
              <label>رقم الهاتف الأول (بالأرقام الإنجليزية)</label>
              <PhoneInput id="ph1" value={ph1} onChange={setPh1} errs={errs} setErrs={setErrs} />
              <label>رقم الهاتف الثاني (بالأرقام الإنجليزية)</label>
              <PhoneInput id="ph2" value={ph2} onChange={setPh2} errs={errs} setErrs={setErrs} />
            </div>
          </div>

          <div className="ocard osum">
            <h2 className="oh">🧾 ملخص الطلب</h2>
            {entries.map(([id, q]) => (
              <div className="or" key={id}>
                <span>{prod.get(id)!.n} ×{q}{disc.has(id) && <small>{RET_DISC_LABEL}: بدل {fmt(prod.get(id)!.p)} صار {fmt(disc.get(id)!)}{q > 1 ? " (لنسخة وحدة)" : ""}</small>}</span>
                <b>{fmt(line(id, q))}</b>
              </div>
            ))}
            {sdOff > 0 && <div className="or"><span>🎁 خصم التفوق بالسيطرة {D.sd!.p}% (المحاضرات والامتحانات)</span><b>−{fmt(sdOff)}</b></div>}
            <div className="or"><span>مجموع المنتجات</span><b>{fmt(sub)}</b></div>
            <div className="or"><span>التوصيل{gov ? ` (${gov})` : ""}</span><b>{gov ? fmt(fee) : "اختر المحافظة"}</b></div>
            <div className="or otot"><span>💰 المبلغ الكلي</span><b>{fmt(sub + fee)}</b></div>
            <div className="owarn">⚠️ <b>للتذكير:</b> جميع المشتريات <b>غير قابلة للإرجاع إطلاقاً ولأي سبب كان</b>.</div>
          </div>
          <div ref={endRef} style={{ height: 1 }} />
        </section>
      </div>

      {!gate && <div className="bar"><div className="in">
        <div className="sum">
          {sendErr && <small className="exbad" id="e_send" ref={(el) => el?.scrollIntoView({ behavior: "smooth", block: "center" })}>⚠️ {sendErr}</small>}
          <small>{page === 1 ? "مجموع المنتجات" : "المبلغ الكلي" + (fee ? " مع التوصيل" : "")}</small>
          <strong>{fmt(page === 1 ? sub : sub + fee)}</strong>
        </div>
        {page === 2 && <button type="button" className="btn ghost" onClick={() => go(1)}>رجوع</button>}
        {page === 2 && !atEnd ? <small className="barhint">⬇️ انزل لجوه وراجع طلبك</small> : (
          <button type="button" className="btn" disabled={sending || (page === 1 && sub === 0)} onClick={submit}>{page === 1 ? "التالي" : sending ? "جاري الإرسال..." : "تأكيد وإرسال الطلب"}</button>
        )}
      </div></div>}
    </div>
  );
}

/** 📍 وين أشتري؟ المكتبات اللي تبيع، اللي بمحافظته أول، ويا عنوانها وتلفونها (تتصل بيها بدوسة) */
function WhereToBuy({ list, gov }: { list: [string, string, string, string][]; gov: string }) {
  const [open, setOpen] = useState(false);
  const sorted = [...list].sort((a, b) => Number(b[1] === gov) - Number(a[1] === gov) || a[1].localeCompare(b[1], "ar"));
  return (
    <div className="card">
      <button type="button" className="exbtn" onClick={() => setOpen(!open)} style={{ width: "100%" }}>📍 وين أشتري؟ تگدر تشتري من هالمكتبات بإيدك {open ? "▲" : "▼"}</button>
      {open && sorted.map(([n, g, a, ph], i) => (
        <div key={i} className="exline adtop" style={{ borderTop: "1px solid rgba(127,127,127,.2)", paddingTop: 6 }}>
          <div><b>🏬 {n}</b>{g ? <small> · {g}{g === gov ? " (محافظتك)" : ""}</small> : null}{a ? <div><small>📍 {a}</small></div> : null}</div>
          {ph && <a className="exbtn" href={`tel:${ph.replace(/[^\d+]/g, "")}`}>📞 {ph}</a>}
        </div>
      ))}
    </div>
  );
}
