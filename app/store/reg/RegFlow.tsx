"use client";
// تسجيل الطالب الجديد خطوة خطوة: «تعليمات التسجيل» (مو «الشروط»، طلبه 2026-12-05) وسؤال «إي لو لا» عن كل شرط، معلوماته، وبعدها كلمة المرور
import { useEffect, useRef, useState, type ReactNode } from "react";
import { normWord, typedCheck } from "../../../lib/termText.ts";
import { CURR_OPTS, Err, type Errs, PhoneInput, SIDE_OPTS, Seg, cleanPhone, closeApp, haptic, nameOk, phoneErr, scrollToFirst } from "../shared";

type Area = [number, string, string, [number, string, string?][]];
export type RegData = { g: string[]; m: string[]; a: Area[]; tk?: string };
type Term = { id: number; text: string; kind?: "cond" | "info"; q?: string; a?: "yes" | "no" };
type Info = { terms: Term[]; rev: string; registered: boolean };
type Done = { password: string; url?: string; close?: boolean };

const GRADE_OPTS = [{ v: "السادس العلمي", label: "السادس العلمي" }, { v: "الخامس العلمي", label: "الخامس العلمي" }];
const GENDER_OPTS = [{ v: "بنين", label: "👦 بنين" }, { v: "بنات", label: "👧 بنات" }];
const EXAM_OPTS = [{ v: "حضوري", label: "🏫 حضوري" }, { v: "إلكتروني", label: "💻 إلكتروني" }];
// تاريخ الميلاد: قوائم بسيطة، والسنين من 10 لـ 30 سنة للوراء
const DAYS_31 = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
const MONTHS_AR = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
const YEARS = Array.from({ length: 21 }, (_, i) => String(new Date().getFullYear() - 10 - i));
const validDate = (y: string, m: string, d: string) => { const t = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))); return t.getUTCMonth() === Number(m) - 1 && t.getUTCDate() === Number(d); };
const NAME_PARTS = [
  { key: "n1", label: "الاسم الأول", hint: "عبد الله" }, { key: "n2", label: "اسم الأب", hint: "مصطفى" },
  { key: "n3", label: "اسم الجد", hint: "علي" }, { key: "n4", label: "الاسم الرابع", hint: "احمد" },
];

async function homeCall<T>(token: string, body: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/home", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...body }) });
  } catch { throw new Error("ماكو اتصال، حاول مرة ثانية"); }
  const j = await res.json();
  if (!res.ok) throw new Error(j.error ?? "صار خطأ، حاول مرة ثانية");
  return j;
}

// 🪜 الشكل ٣ (اختاره 2026-12-05): شريط خطوات فوگ، الحالية ذهبي واللي خلصت ذهبي غامق
const STEPS = ["تنبيه", "التعليمات", "معلوماتك", "دراستك"];
function Top({ at, sub }: { at: number; sub?: string }) {
  return (
    <>
      <header>
        <img src="/logo.png" alt="" />
        <h1>قصي العميري</h1>
        <p>التسجيل</p>
      </header>
      <div className="rgsteps">
        {STEPS.map((s, i) => (
          <div key={s} className={"rgst" + (i === at ? " on" : i < at ? " done" : "")}><i />{s}{i === at && sub ? <> <span dir="ltr">{sub}</span></> : null}</div>
        ))}
      </div>
    </>
  );
}
/** 🎡 عجلة اختيار: تنسحب لفوگ وجوه وتوقف على سطر، والسطر اللي بنص الخطين الذهبيين هو المختار.
 *  أول سطر اسمها («اليوم»…) يعني ما اختار بعد */
const ROW = 36;
function Wheel({ label, items, value, onPick }: { label: string; items: { v: string; t: string }[]; value: string; onPick: (v: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const all = [{ v: "", t: label }, ...items];
  const at = Math.max(0, all.findIndex((x) => x.v === value));
  const [shown, setShown] = useState(at);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => { const el = ref.current; if (el && Math.round(el.scrollTop / ROW) !== at) el.scrollTop = at * ROW; }, [at]);
  function onScroll() {
    const el = ref.current;
    if (!el) return;
    const i = Math.min(all.length - 1, Math.max(0, Math.round(el.scrollTop / ROW)));
    setShown(i);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { if (all[i].v !== value) { haptic(); onPick(all[i].v); } }, 140);
  }
  return (
    <div className="rgwcol" ref={ref} onScroll={onScroll} role="listbox" aria-label={label}>
      <div className="rgwpad" />
      {all.map((x, i) => (
        <div key={x.v || "_"} role="option" aria-selected={i === shown} className={"rgwrow" + (i === shown ? " on" : "") + (x.v ? "" : " lab")}
          onClick={() => ref.current?.scrollTo({ top: i * ROW, behavior: "smooth" })}>{x.t}</div>
      ))}
      <div className="rgwpad" />
    </div>
  );
}
/** 🟨 الشكل ١ (اختاره قصي العميري 2026-12-06): المحافظات والمناطق مربعات مثل أزرار الكيبورد، يدوس على وحدة بدل القائمة */
function Picks({ items, value, hint, onPick }: { items: string[]; value: string; hint: string; onPick: (v: string) => void }) {
  return (
    <>
      <p className="rgsub rgpkhint">{hint}</p>
      {!!items.length && (
        <div className="rgpkgrid" role="radiogroup">
          {items.map((x) => (
            <button key={x} type="button" role="radio" aria-checked={x === value} className={"rgpk" + (x === value ? " on" : "")}
              onClick={() => { if (x !== value) { haptic(); onPick(x); } }}>{x}</button>
          ))}
        </div>
      )}
    </>
  );
}
function Foot({ children }: { children: ReactNode }) {
  return <div className="rgfoot"><div className="rgfootin">{children}</div></div>;
}

/** بالتطبيق (طالب جديد بدون حساب): api يحچي ويا تسجيل التطبيق، phone رقمه اللي دخل بيه (ثابت)، districts مناطق بغداد،
 * وonFinish يدخله للتطبيق بعد ما يشوف رمزه */
export type AppMode = { api: <T>(body: Record<string, unknown>) => Promise<T>; phone: string; districts: string[]; bySide?: Record<string, string[]>; onFinish: (d: { password: string }) => void };
export default function RegFlow({ D, app }: { D: RegData; app?: AppMode }) {
  const token = D.tk ?? "";
  const call = <T,>(body: Record<string, unknown>) => (app ? app.api<T>(body) : homeCall<T>(token, body));
  const [info, setInfo] = useState<Info | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [step, setStep] = useState(-1);   // التعريف، بعدها الشروط، وبعدها المعلومات والدراسة
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [making, setMaking] = useState(false);
  const [sendErr, setSendErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [f, setF] = useState<Record<string, string>>(app ? { p1: app.phone } : {});
  const [carea, setCarea] = useState(0);
  const [center, setCenter] = useState(0);
  const [errs, setErrs] = useState<Errs>({});
  const set = (k: string, v: string) => { setF((x) => ({ ...x, [k]: v })); setErrs((e) => ({ ...e, [k]: "" })); };

  useEffect(() => {
    call<Info>({ action: "regInfo" }).then(setInfo).catch((e: Error) => setLoadErr(e.message));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  // ⌨️ يكتب رقم (مثل رقم ولي الأمر): الصفحة تصعد وحدها للخانة فوگ الكيبورد، حتى ما يضطر يسحب الشاشة.
  //    وطول ما الكيبورد طالع عجلة التاريخ ما تتحرك، فلو سحب الشاشة ما يتبدل شهر ميلاده بالغلط (طلبه 2026-12-06)
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const field = () => { const el = document.activeElement as HTMLElement | null; return el?.matches?.("input:not([readonly]),textarea") && el.closest(".rg") ? el : null; };
    const toField = () => field()?.scrollIntoView({ block: "center", behavior: "smooth" });
    const timers: number[] = [];
    const onIn = () => { if (!field()) return; setTyping(true); timers.push(window.setTimeout(toField, 120), window.setTimeout(toField, 450)); };
    const onOut = () => timers.push(window.setTimeout(() => setTyping(!!field()), 60));
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    window.visualViewport?.addEventListener("resize", toField);
    return () => { document.removeEventListener("focusin", onIn); document.removeEventListener("focusout", onOut); window.visualViewport?.removeEventListener("resize", toField); timers.forEach((t) => window.clearTimeout(t)); };
  }, []);

  const page = (n: number) => { setStep(n); window.scrollTo(0, 0); };
  const gov = f.gov ?? "";
  const mode = D.m[D.g.indexOf(gov)] || "online";
  const exam = mode === "online" ? "إلكتروني" : mode === "in" ? "حضوري" : f.exam ?? "";
  // المعاهد اللي بس بنين أو بس بنات ما تطلع للثاني
  const fits = (c: [number, string, string?]) => !c[2] || c[2] === f.sx;
  const allAreas = D.a.filter((x) => x[3].some(fits));
  const inGov = allAreas.filter((x) => x[1] === gov);
  const areas = inGov.length ? inGov : allAreas;
  const centers = (D.a.find((x) => x[0] === carea)?.[3] ?? []).filter(fits);

  if (loadErr) return <div className="rg"><Top at={0} /><div className="rgbody"><div className="rgcard rgbad">⚠️ {loadErr}</div></div></div>;
  if (!info) return <div className="rg"><Top at={0} /><div className="rgbody rgcenter"><div className="rgspin" /></div></div>;
  if (info.registered && !done) return <div className="rg"><Top at={4} /><div className="rgbody"><div className="rgcard">🔒 معلوماتك محفوظة. لتغيير أي معلومة تواصل ويا قصي العميري.</div></div></div>;

  const T = info.terms.length;
  if (done) return <Success done={done} onFinish={app?.onFinish} />;
  if (making) {
    return (
      <div className="rg">
        <Top at={3} />
        <div className="rgbody rgcenter"><div className="rgspin" /><p>جارٍ تجهيز حسابك...</p></div>
      </div>
    );
  }
  if (step < 0) {
    return (
      <div className="rg">
        <Top at={0} />
        <div className="rgbody rgmid">
          <div className="rgcard rghi"><div className="rgicon">⚠</div><div className="rgintro">بعد تثبيت معلوماتك لا يمكن تغييرها إلا عن طريق الإدارة، لذلك انتبه جيداً.</div></div>
        </div>
        <Foot><button type="button" className="rgbtn" onClick={() => page(0)}>ابدأ التسجيل</button></Foot>
      </div>
    );
  }
  if (step < T) {
    const term = info.terms[step];
    return (
      <TermStep key={term.id} term={term} n={step + 1} total={T} last={step === T - 1} answered={answers[String(term.id)]} typedBefore={answers[`w${term.id}`]}
        onBack={() => page(step - 1)}
        onOk={(a, w) => { setAnswers((x) => ({ ...x, [String(term.id)]: a, ...(w !== undefined ? { [`w${term.id}`]: w } : {}) })); page(step + 1); }} />
    );
  }

  function checkPersonal() {
    const e: Errs = {};
    for (const p of NAME_PARTS) if (!nameOk([f[p.key] ?? "x", "ا", "ا", "ا"].join(" ").trim())) e[p.key] = "اكتب هذا الاسم بالحروف العربية فقط";
    for (const p of NAME_PARTS) if (!(f[p.key] ?? "").trim()) e[p.key] = `اكتب ${p.label}`;
    if (!f.sx) e.sx = "اختار بنين لو بنات";
    if (!f.bd || !f.bm || !f.by) e.birth = "اختار تاريخ ميلادك: اليوم والشهر والسنة";
    else if (!validDate(f.by, f.bm, f.bd)) e.birth = "هذا التاريخ ما موجود، تأكد من اليوم";
    const p1 = cleanPhone(f.p1 ?? ""), p2 = cleanPhone(f.p2 ?? "");
    const a = phoneErr(p1), b = phoneErr(p2);
    if (a) e.p1 = a;
    if (b) e.p2 = b; else if (p1 === p2) e.p2 = "رقم ولي الأمر لازم يختلف عن رقمك";
    if (!gov) e.gov = "اختر المحافظة";
    if (gov === "بغداد" && !f.side) e.side = "اختر الرصافة أو الكرخ";
    if (gov === "بغداد" && app && !f.dz) e.dz = "اختر منطقتك";
    if ((f.area ?? "").trim().length < 3) e.area = "اكتب العنوان بالتفصيل";
    setErrs(e);
    if (!scrollToFirst(e)) page(T + 1);
  }
  async function submit() {
    const e: Errs = {};
    if (!f.curr) e.curr = "اختر المنهج";
    if (!f.grade) e.grade = "اختر صفك بالمدرسة";
    if (!exam) e.exam = "اختر نوع الامتحان";
    else if (exam === "حضوري" && allAreas.length) {
      if (!carea) e.carea = "اختر منطقة المركز";
      else if (!center) e.center = "اختر المركز الامتحاني";
    }
    setErrs(e);
    if (scrollToFirst(e)) return;
    setSendErr("");
    setMaking(true);
    window.scrollTo(0, 0);
    const n = NAME_PARTS.map((p) => (f[p.key] ?? "").trim().replace(/\s+/g, " ")).join(" ");
    const form = { n, cu: f.curr, gr: f.grade, g: gov, s: gov === "بغداد" ? f.side : "", a: (f.area ?? "").trim(), p1: cleanPhone(f.p1 ?? ""), p2: cleanPhone(f.p2 ?? ""), e: exam, c: exam === "حضوري" ? center : 0, sx: f.sx, b: `${f.by}-${f.bm}-${f.bd}`, dz: gov === "بغداد" ? f.dz ?? "" : "" };
    try { setDone(await call<Done>({ action: "register", rev: info!.rev, form, answers })); }
    catch (err) { setSendErr((err as Error).message); }
    setMaking(false);
  }

  if (step === T) {
    return (
      <div className={"rg" + (typing ? " rgtyping" : "")}>
        <Top at={2} />
        <div className="rgbody rgform">
          <h2 className="rgh">معلوماتك الشخصية</h2>
          <p className="rgsub">مثال: عبد الله مصطفى علي احمد — ضع كل جزء في خانته دون تكرار</p>
          {/* 🪪 الشكل ٢ (اختاره 2026-12-06): كل قسم ببطاقة بخط ذهبي فوگ، الاسم بمربعين بمربعين، والخانة خط ذهبي جوه */}
          <div className="rgcard rgnames">
            {NAME_PARTS.map((p) => (
              <div key={p.key}>
                <label>{p.label} <i>*</i></label>
                <input placeholder={p.hint} autoComplete="off" value={f[p.key] ?? ""} onChange={(e) => set(p.key, e.target.value)} />
                <Err id={p.key} errs={errs} />
              </div>
            ))}
          </div>
          <div className="rgcard">
            <label>بنين لو بنات؟ <i>*</i></label>
            <Seg options={GENDER_OPTS} value={f.sx ?? ""} onPick={(v) => { set("sx", v); setCarea(0); setCenter(0); }} />
            <Err id="sx" errs={errs} />
          </div>
          <div className="rgcard" id="birth">
            <label>تاريخ ميلادك <i>*</i></label>
            {/* 🎡 عجلة تدورها بإصبعك بدل القوائم (اللي ما عجبته)، وأول سطر بكل عجلة اسمها يعني بعد ما اختار */}
            <div className="rgwheel">
              <Wheel label="اليوم" value={f.bd ?? ""} onPick={(v) => set("bd", v)} items={DAYS_31.map((d) => ({ v: d, t: String(Number(d)) }))} />
              <Wheel label="الشهر" value={f.bm ?? ""} onPick={(v) => set("bm", v)} items={MONTHS_AR.map((m, i) => ({ v: String(i + 1).padStart(2, "0"), t: m }))} />
              <Wheel label="السنة" value={f.by ?? ""} onPick={(v) => set("by", v)} items={YEARS.map((y) => ({ v: y, t: y }))} />
            </div>
            <Err id="birth" errs={errs} />
          </div>
          <div className="rgcard">
            <label>رقم هاتفك <i>*</i></label>
            {app ? <input value={app.phone} readOnly dir="ltr" /> : <PhoneInput id="p1" value={f.p1 ?? ""} onChange={(v) => set("p1", v)} errs={errs} setErrs={setErrs} />}
            <label>رقم هاتف ولي الأمر <i>*</i></label>
            <PhoneInput id="p2" value={f.p2 ?? ""} onChange={(v) => set("p2", v)} errs={errs} setErrs={setErrs} />
          </div>
          <div className="rgcard">
            <label>المحافظة <i>*</i></label>
            <Picks items={D.g} value={gov} hint="اختر محافظتك" onPick={(v) => { setF((x) => ({ ...x, gov: v, side: "", exam: "" })); setCarea(0); setCenter(0); setErrs((r) => ({ ...r, gov: "" })); }} />
            <Err id="gov" errs={errs} />
            {gov === "بغداد" && (
              <>
                <label>الجانب <i>*</i></label>
                <Seg options={SIDE_OPTS} value={f.side ?? ""} onPick={(v) => { if (v !== f.side) set("dz", ""); set("side", v); }} />
                <Err id="side" errs={errs} />
                {app && (
                  <>
                    <label>المنطقة <i>*</i></label>
                    {/* مناطق الجانب اللي اختاره بس (طلبه 2026-12-01) */}
                    <Picks items={app.bySide ? app.bySide[f.side ?? ""] ?? [] : app.districts} value={f.dz ?? ""}
                      hint={app.bySide && !f.side ? "اختار الجانب أول" : "اختر منطقتك"} onPick={(v) => set("dz", v)} />
                    <Err id="dz" errs={errs} />
                  </>
                )}
              </>
            )}
            {/* الشكل ٢ اللي اختاره قصي العميري (2026-12-06): خانة كبيرة ٣ سطور مرفوعة مثل أزرار الكيبورد، حتى تبين للطالب */}
            <label>📍 العنوان التفصيلي <i>*</i></label>
            <textarea className="rgaddr" rows={3} placeholder="المنطقة، المحلة، أقرب نقطة دالة" autoComplete="off" value={f.area ?? ""} onChange={(e) => set("area", e.target.value.replace(/\n/g, " "))} />
            <Err id="area" errs={errs} />
          </div>
        </div>
        <Foot>
          <button type="button" className="rgbtn" onClick={checkPersonal}>متابعة</button>
          {T > 0 && <button type="button" className="rgback" onClick={() => page(T - 1)}>رجوع</button>}
        </Foot>
      </div>
    );
  }

  return (
    <div className="rg">
      <Top at={3} />
      <div className="rgbody rgform">
        <h2 className="rgh">دراستك</h2>
        {sendErr && <div className="rgcard rgbad">⚠️ {sendErr}</div>}
        <div className="rgcard">
          <label>المنهج <i>*</i></label>
          <Seg options={CURR_OPTS} value={f.curr ?? ""} onPick={(v) => set("curr", v)} />
          <Err id="curr" errs={errs} />
          <label>إنت هسه بالسادس، لو ناجح للخامس؟ <i>*</i></label>
          <p className="rgsub">صفك الحقيقي بالمدرسة هذه السنة، حتى لو تدرس ويانا مادة السادس.</p>
          <Seg options={GRADE_OPTS} value={f.grade ?? ""} onPick={(v) => set("grade", v)} />
          <Err id="grade" errs={errs} />
        </div>
        <div className="rgcard">
          {mode === "both" ? (
            <>
              <label>نوع الامتحان <i>*</i></label>
              <Seg options={EXAM_OPTS} value={exam} onPick={(v) => { set("exam", v); setCarea(0); setCenter(0); }} />
              <Err id="exam" errs={errs} />
            </>
          ) : <div className="rgnote">{mode === "online" ? "💻 امتحاناتك: إلكترونية" : "🏫 امتحاناتك: حضورية"}</div>}
          {exam === "حضوري" && allAreas.length > 0 && (
            <>
              <label>منطقة المركز الامتحاني <i>*</i></label>
              <Seg wrap value={String(carea)} options={areas.map((a) => ({ v: String(a[0]), label: `📍 ${a[2]}${a[1] !== gov ? ` (${a[1]})` : ""}` }))}
                onPick={(v) => { setCarea(Number(v)); setCenter(0); setErrs((r) => ({ ...r, carea: "" })); }} />
              <Err id="carea" errs={errs} />
              {!!carea && (
                <>
                  <label>المركز الامتحاني <i>*</i></label>
                  <Seg wrap value={String(center)} options={centers.map((c) => ({ v: String(c[0]), label: `🏫 ${c[1]}` }))}
                    onPick={(v) => { setCenter(Number(v)); setErrs((r) => ({ ...r, center: "" })); }} />
                  <Err id="center" errs={errs} />
                </>
              )}
            </>
          )}
        </div>
        <div className="rgnote">⚠️ بعد تثبيت معلوماتك لا يمكن تغييرها إلا عن طريق الإدارة، لذلك انتبه جيداً.</div>
      </div>
      <Foot>
        {/* ⚠️ الخطأ يطلع هم جنب الزر نفسه، حتى ما يضيع فوگ الصفحة (طلبه 2026-12-04) */}
        {sendErr && <div className="rgcard rgbad" role="alert" style={{ marginBottom: 8 }}>⚠️ ما انشأ الحساب: {sendErr}</div>}
        <button type="button" className="rgbtn" onClick={() => void submit()}>إنشاء الحساب</button>
        <button type="button" className="rgback" onClick={() => page(T)}>رجوع</button>
      </Foot>
    </div>
  );
}

/** كلمات الشرط مخلوطة بترتيب ثابت لكل شرط (نفس الشرط يطلع بنفس الخلطة كل مرة) */
function shuffled(n: number, seed: number) {
  const a = Array.from({ length: n }, (_, i) => i);
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = n - 1; i > 0; i--) { x = (x * 1103515245 + 12345) >>> 0; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** بند التسجيل: «✍️ شرط» كلماته تطلع بمربعات مخلوطة ويدوسها بالترتيب حتى يكوّن الشرط (طلبه 2026-12-01: «أريد مربعات
 *  يختار الطالب»، بدل ما يكتبه بإيده)، و«📖 تعليمة» يقراها ويدوس «فهمت». (وإذا إله سؤال «إي لو لا» القديم، يجاوبه هم) */
function TermStep({ term, n, total, last, answered, typedBefore, onBack, onOk }: { term: Term; n: number; total: number; last: boolean; answered?: string; typedBefore?: string; onBack?: () => void; onOk: (a: string, typed?: string) => void }) {
  const cond = term.kind === "cond";
  const words = String(term.text ?? "").split(/\s+/).filter((w) => normWord(w));
  const order = shuffled(words.length, Number(term.id) || 7);
  // رجع لهذا الشرط وچان مخلصه: يبقى مخلص
  const [picked, setPicked] = useState<number[]>(() => (typedBefore && typedCheck(term.text, typedBefore).done ? words.map((_, i) => i) : []));
  const [miss, setMiss] = useState<number | null>(null);
  const typed = picked.map((i) => words[i]).join(" ");
  const chk = typedCheck(term.text, typed);
  /** يدوس مربع: إذا هو الكلمة الجاية بالشرط ينضاف، وإلا يحمر لحظة وما ينضاف */
  const tap = (i: number) => {
    const next = picked.length;
    if (next < words.length && normWord(words[i]) === normWord(words[next])) { haptic(); setPicked([...picked, i]); setMiss(null); }
    else { setMiss(i); window.setTimeout(() => setMiss((m) => (m === i ? null : m)), 700); }
  };
  const asks = !!(term.q && term.a);
  const [pick, setPick] = useState<string>(answered ?? "");
  const right = (!asks || pick === term.a) && (!cond || chk.done);
  const wrong = asks && !!pick && pick !== term.a;
  const choose = (v: "yes" | "no") => { haptic(); setPick(v); };
  return (
    <div className="rg">
      <Top at={1} sub={`${n}/${total}`} />
      <div className="rgbody">
        <div className={"rgcard rghi rgterm" + (wrong ? " rgreread" : "")}>{term.text}</div>
        {cond && (
          // ✍️ بلا بطاقة حوالين: الجملة، وبعدها مربع الكلمات بنفس بطاقة التعليمة فوگ (فاضي لحد ما يدوس)، وتحته الكلمات (طلبه 2026-12-06)
          <div className="rgorder">
            {/* الجملة جوه المربع نفسه، ومن يدوس أول كلمة تختفي وتصير الكلمات بمكانها (طلبه 2026-12-06) */}
            <div className="rgcard rghi rgbuilt">{picked.length ? typed : <span className="rgph">✍️ حتى بعدين لا تگول آني ما انتبهت على التعليمات، عيد ترتيبها بنفسك.</span>}</div>
            <div className="rgtiles">
              {order.filter((i) => !picked.includes(i)).map((i) => (
                <button type="button" key={i} className={"rgtile" + (miss === i ? " bad" : "")} onClick={() => tap(i)}>{words[i]}</button>
              ))}
            </div>
            <div className="rgprog"><i style={{ width: `${chk.total ? (100 * chk.ok) / chk.total : 0}%` }} /></div>
            <small className="rgcount">رتّبت {chk.ok} من {chk.total} كلمة{picked.length > 0 && !chk.done && <> · <button type="button" className="rglink" onClick={() => setPicked(picked.slice(0, -1))}>↩️ رجّع كلمة</button></>}</small>
            {miss !== null && <div className="rgwrong">⚠️ مو هاي الكلمة الجاية. اقرا التعليمة فوك وشوف شنو بعدها.</div>}
            {chk.done && <div className="rgright">✅ رتّبتها صح</div>}
          </div>
        )}
        {asks && (
          <div className="rgcard">
            <div className="rgask">حتى بعدين لا تگول آني ما انتبهت على التعليمات، جاوب:</div>
            <div className="rgq">{term.q}</div>
            <div className="rgyn">
              {(["yes", "no"] as const).map((v) => (
                <button type="button" key={v} className={"rgynb" + (pick === v ? (v === term.a ? " ok" : " bad") : "")} onClick={() => choose(v)}>{v === "yes" ? "إي" : "لا"}</button>
              ))}
            </div>
            {wrong && <div className="rgwrong">⚠️ مو صح. اقرا التعليمة فوك زين، وجاوب مرة ثانية.</div>}
            {asks && pick === term.a && <div className="rgright">✅ صح</div>}
          </div>
        )}
      </div>
      <Foot>
        <button type="button" className="rgbtn" disabled={!right || (asks && !pick)} onClick={() => { haptic(); onOk(pick || "ok", cond ? typed : undefined); }}>{cond && !chk.done ? `باقي ${chk.total - chk.ok} كلمة ترتبها` : asks && !right ? "جاوب السؤال أول" : last ? "فهمت وأنهي" : "فهمت ومتابعة"}</button>
        {onBack && <button type="button" className="rgback" onClick={onBack}>رجوع</button>}
      </Foot>
    </div>
  );
}

function Success({ done, onFinish }: { done: Done; onFinish?: (d: Done) => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(done.password); }
    catch {
      // بعض نسخ تليجرام تمنع الحافظة الحديثة
      const t = document.createElement("textarea");
      t.value = done.password;
      document.body.appendChild(t);
      t.select();
      document.execCommand("copy");
      t.remove();
    }
    haptic();
    setCopied(true);
  }
  return (
    <div className="rg">
      <Top at={4} />
      <div className="rgbody rgcenter">
        <div className="rgcheck"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg></div>
        <h2 className="rgdone">تم إنشاء حسابك بنجاح!</h2>
        {/* 📱 بالتطبيق يدخل برقمه بس، فالرمز ما يطلعله (طلبه 2026-12-04: «مو اتفقنا بعد ما نحتاجها؟») */}
        {/* بالتطبيق: بلا شرح، بس زر «ادخل للتطبيق» (طلبه 2026-12-06: «ما يحتاج، الغيها») */}
        {onFinish ? null : <>
        <div className="rgcard rgpass">
          <small>كلمة المرور:</small>
          <b dir="ltr">{done.password}</b>
          <button type="button" className="rgcopy" onClick={() => void copy()}>{copied ? "✅ انتسخ، هسه الصقه بالملاحظات" : "📋 نسخ"}</button>
        </div>
        {/* وين يحفظه (طلبه 2026-11-26: «نسخته اوكي، بس وين اخليه؟») */}
        <div className="rgalert">📌 <b>وين تحفظه؟</b> الصقه بـ«الملاحظات» بموبايلك، أو صوّر الشاشة، أو اكتبه بورقة. ما راح يطلع مرة ثانية.<br />تحتاجه بس إذا طلعت من حسابك أو بدلت موبايلك. هسه «ادخل للتطبيق» يدخلك وحده.<br />وإذا نسيته: بشاشة الدخول دوس «نسيت الرمز السري؟».</div>
        </>}
      </div>
      <Foot>
        <button type="button" className="rgbtn" onClick={() => { if (onFinish) onFinish(done); else if (done.url) location.href = done.url; else closeApp(); }}>{onFinish ? "ادخل للتطبيق" : "متابعة"}</button>
      </Foot>
    </div>
  );
}
