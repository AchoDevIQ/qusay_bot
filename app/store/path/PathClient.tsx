"use client";
// 🛤 مساري: «مسارك ويا قصي العميري». كل موضوع بطاقة لحاله، جواها المحاضرات بالترتيب والامتحانات بمكانها والسيطرة 🚦.
// المحاضرة المفتوحة تنفتح بالتطبيق نفسه (ويا ملحقاتها). الجاية مقفولة لحد ما يكمل اللي قبلها للآخر
import { Fragment, useEffect, useState } from "react";
import { pageAuth, pageToken, useStayOnReload } from "../adminPage";
import VoiceRec from "../VoiceRec";

type Step =
  | { kind: "lec"; id: string; title: string; n: number; state: "done" | "open" | "locked" | "buy"; pct: number }
  | { kind: "exam"; id: number; title: string; state: string; at?: string; total?: number | null; quote?: string; again?: string; tries?: { label: string; total: number }[]; old?: boolean; item?: number; self?: SelfTest; accel?: { count: number; from: string; min: number | null } | null; since?: number; from?: string; cp?: Cp | null }
  | { kind: "cp"; exam: number; min: number; absent: number; count: number; title?: string }
  | { kind: "acp"; exam: number; min: number; count: number; title?: string; sum?: number; open?: number };
/** 🧪 الاختبار الذاتي تحت الامتحان (مرة وحدة، قبل أو بعد الرسمي) */
type SelfTest = { state: "open" | "locked" | "used"; total?: number | null; going?: boolean; item?: number };
type Section = { name: string; general?: boolean; steps: Step[] };
type Honor = { min: number; bday?: boolean; addr?: boolean };
type Cp = { min: number; absent: number; honor: Honor | null; stopImg?: string; topImg?: string };
/** 🛤 السكة للأستاذ: مواضيع التطبيق بأرقامها، المسودات، وامتحانات الفصل وأماكنها */
type Edit = { topics: { id: string; name: string; lectures: number }[]; drafts: string[]; exams: { id: number; title: string }[]; places: Record<string, { topic: string; after: number }> };
type Path = { env?: string; ch: number; chapters: { ch: number; name: string }[]; lecturesBought: boolean; sections: Section[]; stopped: boolean; accelOut?: boolean; pickTimes?: boolean; teacher?: boolean; edit?: Edit; notice?: string };

// الرمز من الرابط، أو المحفوظ بالصفحة (لوحة التحكم تفتح صفحاتها بدون الرمز بالرابط)
const token = () => pageToken();
/** «امتحاناتي» من جوه مساري (نفس الدخول): المواعيد، ودخول الامتحان، والدرجة والورقة */
const examsLink = () => { const q = new URLSearchParams(location.search); const app = q.get("app"); return `/store/myexams?t=${encodeURIComponent(token())}${app ? `&app=${encodeURIComponent(app)}` : ""}`; };
async function api(body: Record<string, unknown>) {
  const r = await fetch("/api/path", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: token(), ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "صار خطأ");
  return j;
}
// المواعيد بتوقيت بغداد، بأرقام عادية
const atMs = (at: string) => new Date(`${at.replace(" ", "T").slice(0, 16)}:00+03:00`).getTime();
const when = (at?: string) => {
  if (!at) return "";
  return new Date(atMs(at)).toLocaleString("ar-IQ-u-nu-latn", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Baghdad" });
};
/** «⏳ باقي…» لحد وقت الامتحان: أيام وساعات، وبآخر ساعة دقايق وثواني */
const left = (at: string, now: number) => {
  const ms = atMs(at) - now;
  if (ms <= 0) return "";
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const day = (n: number) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوم`), hr = (n: number) => (n === 1 ? "ساعة" : n === 2 ? "ساعتين" : n <= 10 ? `${n} ساعات` : `${n} ساعة`);
  if (d) return `باقي ${day(d)}${h ? ` و${hr(h)}` : ""}`;
  if (h) return `باقي ${hr(h)}${mm ? ` و${mm} دقيقة` : ""}`;
  const sec = Math.floor((ms % 60000) / 1000);
  return `باقي ${mm}:${String(sec).padStart(2, "0")} دقيقة`;
};
const EXAM: Record<string, string> = { buy: "🔒 اشتري امتحانات الفصل", nodate: "🗓 بعده ما انحط موعده", locked: "🗓 موعده", open: "🟢 مفتوح هسه، دوس هنا وادخله", missed: "❌ فاتك", done: "✅ قدمته، ينتظر التصحيح", graded: "✅ اتصحح · دوس تشوف ورقتك", gwait: "🔒 تنفتح بعد ما يستلمها ولي أمرك" };
/** 🎟 عداد الدرجة المقسم (الشكل «ب» اللي اختاره 2026-12-05): عشر خانات من جوه لفوگ، وكل خانة عشر درجات. نص الخانة يطلع باهت */
function GradeMeter({ total }: { total: number }) {
  const t = Math.max(0, Math.min(100, Math.round(total)));
  return <span className="qp-seg" aria-hidden="true">{Array.from({ length: 10 }, (_, k) => 10 - k).map((n) => <i key={n} className={t >= n * 10 ? "on" : t >= n * 10 - 5 ? "half" : ""} />)}</span>;
}

/** 🧪 سطر «تگدر تختبر نفسك» تحت الامتحان: يفتح «امتحاناتي» على الاختبار مباشرة */
function SelfLine({ exam, self }: { exam: number; self: SelfTest }) {
  const go = () => `${examsLink()}&self=${exam}`;
  if (self.state === "open") return <a className="qp-self" href={go()}><span className="qp-sic">🧪</span><span className="qp-t"><b>إذا تريد تختبر نفسك، اضغط هنا</b><small>امتحان اختياري قبل أو بعد الرسمي، ويتصحح مثل الامتحان</small></span></a>;
  if (self.state === "locked") return <div className="qp-self off"><span className="qp-sic">🧪</span><span className="qp-t"><b>اختبر نفسك (امتحان اختياري)</b><small>🔒 ينفتح بعد ما تكمل المحاضرات اللي قبله</small></span></div>;
  if (self.going) return <a className="qp-self" href={examsLink()}><span className="qp-sic">🧪</span><span className="qp-t"><b>بديت اختبارك الذاتي</b><small>دوس هنا وكمّله</small></span></a>;
  // اتصحح: دوسة تفتح ورقته المصححة، وبيها «✋ اعتراض على الدرجة» مثل الرسمي
  if (self.total !== null && self.total !== undefined && self.item) return <a className="qp-self used" href={`${examsLink()}&paper=${self.item}`}><span className="qp-sic">🧪</span><span className="qp-t"><b>اختبرت نفسك: درجتك {self.total} من 100</b><small>دوس هنا تشوف ورقتك المصححة، وإذا عندك اعتراض اعترض</small></span></a>;
  return <div className="qp-self used"><span className="qp-sic">🧪</span><span className="qp-t"><b>اختبرت نفسك</b><small>ينتظر التصحيح</small></span></div>;
}

export default function PathClient() {
  useStayOnReload();   // 🔄 «🛤 مساري والسيطرة» من اللوحة: التحديث يبقيه بيها
  const [p, setP] = useState<Path | null>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [msg, setMsg] = useState("");
  const [cpFor, setCpFor] = useState<Extract<Step, { kind: "exam" }> | null>(null);
  const [acFor, setAcFor] = useState<Extract<Step, { kind: "exam" }> | null>(null);
  // 🧪 داتا التجربة (الأستاذ): من آخر الصفحة، مو فوك (طلبه 2026-11-26: «التجريبي وحده»)
  const [tryOpen, setTryOpen] = useState(false);
  // 🧪 الأستاذ على داتا التجربة (السيرفر يقرر). الطالب على الحقيقية
  const testEnv = p?.teacher === true && p?.env === "staging";
  const setEnv = (e: "prod" | "staging") => { const q = new URLSearchParams(location.search); q.set("env", e); location.search = q.toString(); };
  // العداد يمشي كل ثانية
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  // keep: نافذة السيطرة تبقى مفتوحة على نفس الامتحان (بعد ما تحط صورة، حتى تحط الثانية)، والأقسام المفتوحة تبقى
  const load = (ch?: number, keep?: number) => {
    const q = new URLSearchParams(location.search);
    void api({ action: "state", ch, env: q.get("env") ?? undefined }).then((j: Path) => {
      setP(j); setErr("");
      if (j.teacher) void api({ action: "syncAllQs", env: q.get("env") === "staging" ? "staging" : "prod" }).catch(() => undefined);
      if (keep) {
        const e = j.sections.flatMap((s) => s.steps).find((x) => x.kind === "exam" && x.id === keep);
        if (e && e.kind === "exam") setCpFor(e);
        return;
      }
      // القسم اللي بيه الخطوة الجاية ينفتح وحده
      const k = j.sections.findIndex((s) => s.steps.some((x) => (x.kind === "lec" && x.state === "open") || (x.kind === "exam" && x.state === "open")));
      setOpen(k >= 0 ? { [k]: true } : { 0: true });
    }).catch((e) => setErr((e as Error).message));
  };
  useEffect(() => { load(); const f = () => { if (document.visibilityState === "visible") load(p?.ch); }; document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (t: string) => { setMsg(t); window.setTimeout(() => setMsg((x) => (x === t ? "" : x)), 3500); };
  // 🛤 السكة: أوامر الأستاذ، وترجع المسار من جديد
  const [editLec, setEditLec] = useState<{ id: string; topicId: string } | null>(null);
  const envNow = () => (p?.env === "staging" ? "staging" : new URLSearchParams(location.search).get("env") === "staging" ? "staging" : "prod");
  const teach = async (body: Record<string, unknown>) => {
    try {
      const j: Path = await api({ ch: p?.ch, env: envNow(), ...body });
      setP(j);
      if (j.notice) say(j.notice);
      return true;
    } catch (e) { say((e as Error).message); return false; }
  };
  const topicOf = (name: string) => p?.edit?.topics.find((t) => t.name === name);
  // ⬅️ رجوع: النافذة المفتوحة تنحفظ بالتاريخ، فزر الرجوع (التلفون لو المتصفح) يسدها ويبقيك بنفس الموضوع
  useEffect(() => {
    if (!editLec) return;
    history.pushState({ qpDlg: 1 }, "");
    const back = () => setEditLec(null);
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, [editLec?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeEdit = () => { if (history.state?.qpDlg) history.back(); else setEditLec(null); };
  const openLec = (s: Extract<Step, { kind: "lec" }>, secName?: string) => {
    if (p?.teacher && secName) { const t = topicOf(secName); if (t) setEditLec({ id: s.id, topicId: t.id }); return; }
    if (s.state === "locked") { say("🔒 كمّل المحاضرة اللي قبلها للآخر، وبعدها تنفتح هاي"); return; }
    if (s.state === "buy") { say("🔒 اشتري محاضرات هذا الفصل من المتجر"); return; }
    void api({ action: "open", lec: s.id }).then(() => {
      // التطبيق يلگف هذا الرابط ويفتح المحاضرة نفسها جوه التطبيق
      location.href = `qmath://lecture/${s.id}`;
    }).catch((e) => say((e as Error).message));
  };
  // 🛣 الشكل ٣ (اختاره قصي العميري 2026-12-06): طريق متعرج مثل مراحل اللعبة. كل محاضرة دائرة والامتحان مربع، يمين ويسار بالتناوب،
  // والطريق اللي مشاه الطالب ذهبي واللي بعده منقط. السيطرات بوابات بعرض الصفحة على نفس الطريق
  const stOf = (s: Step) => s.kind === "lec" ? s.state : s.kind === "exam" ? (s.state === "graded" || s.state === "done" ? "done" : s.state === "open" ? "open" : "locked") : "locked";
  const nodeView = (s: Step, sec: Section) => {
    if (s.kind === "lec") {
      const tch = p?.teacher && !sec.general && topicOf(sec.name);
      return (
        <div className={`qr-node ${s.state === "buy" ? "locked" : s.state}`}>
          <button type="button" className="qr-o" onClick={() => openLec(s, sec.name)} aria-label={s.title}>{s.state === "done" ? "✓" : s.state === "open" ? "▶" : "🔒"}</button>
          <b onClick={() => openLec(s, sec.name)}>🎬 {s.title}</b>
          {(s.state !== "open" || s.pct > 0) && <small>{s.state === "done" ? "كملتها" : s.state === "open" ? `وصلت ${s.pct}٪، كمّلها للآخر` : s.state === "buy" ? "اشتري المحاضرات" : "تنفتح بعد اللي قبلها"}</small>}
          {tch && (
            <span className="qr-tch">
              {p!.edit?.drafts.includes(s.id) && <span style={{ fontSize: 11, color: "#f5c04a" }}>📝 مسودة</span>}
              <button type="button" className="qp-mini" aria-label="فوك" onClick={() => void teach({ action: "moveLec", subjectId: topicOf(sec.name)!.id, id: s.id, dir: "up" })}>▲</button>
              <button type="button" className="qp-mini" aria-label="جوه" onClick={() => void teach({ action: "moveLec", subjectId: topicOf(sec.name)!.id, id: s.id, dir: "down" })}>▼</button>
              <button type="button" className="qp-mini" onClick={() => openLec(s, sec.name)}>✏️ عدّل</button>
            </span>
          )}
        </div>
      );
    }
    if (s.kind !== "exam") return null;
    const graded = s.state === "graded" && s.total !== null && s.total !== undefined;
    const href = s.state === "buy" || s.old ? undefined : s.state === "gwait" ? examsLink() : s.item ? `${examsLink()}&paper=${s.item}` : examsLink();
    const st = graded ? "done graded" : stOf(s);
    return (
      <div className={`qr-node exam ${st}`}>
        <a className="qr-o" href={href}>{graded ? `${Math.round(Number(s.total))}%` : s.state === "gwait" || s.state === "buy" ? "🔒" : "📝"}</a>
        <a className="qr-lb" href={href}><b>{s.title}{graded && <GradeMeter total={Number(s.total)} />}</b></a>
        <small>{graded ? EXAM.graded : s.state === "locked" ? "" : EXAM[s.state] ?? s.state}{s.old ? " (بالتطبيق القديم)" : ""}</small>
        {graded && <small>{Number(s.total)} من 100</small>}
        {s.at && <small>🗓 {when(s.at)}</small>}
        {s.at && s.state === "locked" && left(s.at, now) && <span className="qr-left">⏳ {left(s.at, now)}</span>}
        {s.again && <small className="qr-again">🔁 تمتحنه مرة ثانية ويا الطلاب: {when(s.again)}</small>}
        {s.quote && <span className="qr-quote"><em>كلمة قصي العميري</em>{s.quote}</span>}
        {s.tries && (
          <details className="qp-tries qr-tries">
            <summary>🏆 أعلى درجاتك · كل درجاتك ({s.tries.length})</summary>
            {s.tries.map((t, n) => <div key={n} className="qp-try"><span>{t.label}</span><b>{t.total} من 100</b></div>)}
          </details>
        )}
        {s.self && <div className="qr-self"><SelfLine exam={s.id} self={s.self} /></div>}
        {p?.teacher && (
          <span className="qp-cpbtns">
            <button type="button" className="qp-addcp" onClick={(e) => { e.preventDefault(); setCpFor(s); }}>{s.cp ? "✏️ سيطرة الإيقاف والعبور" : "＋ سيطرة الإيقاف والعبور"}</button>
            {s.accel && <button type="button" className="qp-addcp" onClick={(e) => { e.preventDefault(); setAcFor(s); }}>{s.accel.min !== null ? "✏️ سيطرة التسريع" : "🚀 سيطرة تسريع"}</button>}
          </span>
        )}
      </div>
    );
  };
  const renderRoad = (sec: Section, i: number) => {
    const lecs = sec.steps.filter((x) => x.kind === "lec") as Extract<Step, { kind: "lec" }>[];
    const steps = sec.steps.filter((x) => x.kind === "lec" || x.kind === "exam");
    const future = steps.length > 0 && steps.every((x) => stOf(x) === "locked");
    return (
      <section key={i} className={`qr-sec${future ? " dim" : ""}`}>
        <div className="qr-tp"><span>{sec.general ? "📝" : "📘"} {sec.name}{lecs.length > 0 && <small>{lecs.filter((x) => x.state === "done").length}/{lecs.length}</small>}</span></div>
        {steps.map((s, k) => (
          <Fragment key={k}>
            {k > 0 && (
              <svg className={`qr-curve${stOf(s) !== "locked" ? " on" : ""}`} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
                <path d={k % 2 ? "M73 0 C73 24, 27 16, 27 40" : "M27 0 C27 24, 73 16, 73 40"} vectorEffect="non-scaling-stroke" />
              </svg>
            )}
            <div className={`qr-row ${k % 2 ? "l" : "r"}`}>{nodeView(s, sec)}</div>
            {s.kind === "exam" && p?.teacher && p.edit && <ExamPlaceBox exam={s} edit={p.edit} teach={teach} />}
          </Fragment>
        ))}
        {p?.teacher && p.edit && !sec.general && topicOf(sec.name) && <TeachAdd topic={topicOf(sec.name)!} edit={p.edit} lecCount={lecs.length} teach={teach} />}
      </section>
    );
  };
  const progress = p ? (() => { const l = p.sections.flatMap((s) => s.steps.filter((x) => x.kind === "lec")) as Extract<Step, { kind: "lec" }>[]; return { done: l.filter((x) => x.state === "done").length, all: l.length }; })() : null;
  return (
    <div className="qp qr" dir="rtl">
      <style>{CSS}</style>
      <header>
        <img src="/app-logo.png" alt="" />
        <div style={{ flex: 1 }}><b>مسارك ويا قصي العميري</b>{progress && progress.all > 0 && <small>خلصت {progress.done} من {progress.all} محاضرة</small>}</div>
        <a className="qp-alarm" href="/store/alarm" onClick={(e) => { e.preventDefault(); const app = new URLSearchParams(location.search).get("app"); location.href = `/store/alarm?t=${encodeURIComponent(token())}${app ? `&app=${encodeURIComponent(app)}` : ""}`; }} aria-label="منبه امتحاناتي">⏰</a>
      </header>
      {progress && progress.all > 0 && <div className="qp-bar"><i style={{ width: `${(100 * progress.done) / progress.all}%` }} /></div>}
      {/* معاينة الأستاذ: الحقيقية بالأصل. داتا التجربة من «🧪 التجريب» آخر الصفحة، وفوك شريط ذهبي يذكره وين هو */}
      {p?.teacher && testEnv && <div className="qp-test">🧪 إنت على داتا التجربة: كل تعديل هنا ما يوصل لطلاب صديقك، لحد ما نطلق نظامنا</div>}
      {p && p.chapters.length > 1 && <nav className="qp-ch">{p.chapters.map((c) => <button key={c.ch} type="button" className={c.ch === p.ch ? "on" : ""} onClick={() => load(c.ch)}>{c.name}</button>)}</nav>}
      {p?.pickTimes && <a className="qp-go" href={examsLink()}>🗓 أول شي: اختار أوقات امتحاناتك<small>دوس هنا، وبعدها ينفتحلك مسارك كله</small></a>}
      {p?.accelOut && <div className="qp-stop">⛔ طلعت من نظام التسريع. جدولك تحدث وحده: امتحاناتك صارت ويا الطلاب بمواعيد مكانك، والامتحانات اللي سبقتهم بيها تعيدها وياهم. درجاتك القديمة باقية. شوف مواعيدك الجديدة بجدول امتحاناتك.</div>}
      {p?.stopped && <div className="qp-stop">⛔ المنصة موقوفة عليك بسبب السيطرة. حتى ترجع، لازم يحضر ولي أمرك إلى المعهد بأيامه وأوقاته، ومكتوبة برسالة السيطرة برسائلك.</div>}
      {err && <div className="qp-msg">{err}</div>}
      {!err && !p && <div className="qp-msg qload">جاري التحميل...</div>}
      {p && !p.sections.length && <div className="qp-msg">بعده ما أكو محاضرات بهذا الفصل</div>}
      {/* سطر «بهذا الفصل كم سيطرة» فوك انشال (طلبه 2026-12-05: «لا تحدد عدد السيطرات فوق… الطالب يمشي بالسكة راح يشوف السيطرة») */}
      {p && splitAtCp(p.sections).map((part, i) => part.aband ? (
        // 🚀 سيطرة التسريع ظاهرة بعد امتحانها (طلبه 2026-12-05: «لازم يطلع لي هنا سيطرة ورا ما أنشأت»)
        <div key={`a${i}`} className="qp-gate qp-agate qr-gate" id={`qp-acp-${part.aband.exam}`}>
          {/* 🚀 الرسمة من تصميم كانفا اللي اختاره (2026-12-05: «سيطرة التسريع هاي أم الصاروخ»)، والكلام يكتبه التطبيق */}
          <div className="qp-gin qp-ain">
            <span className="qp-t"><b>سيطرة التسريع{part.aband.title ? ` بعد «${part.aband.title}»` : ""}</b>
              <small>{acpRule(part.aband, !!p.teacher)}</small>
              {!p.teacher && part.aband.sum !== undefined && <small>مجموعك لحد هسه {part.aband.sum}{part.aband.open ? `، وباقي لك ${part.aband.open === 1 ? "امتحان واحد" : `${part.aband.open} امتحانات`}` : ""}.</small>}
            </span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qp-aimg" src="/accel-rocket.webp" alt="" aria-hidden="true" />
          </div>
        </div>
      ) : part.band ? (
        <div key={`b${i}`} className="qp-gate qr-gate" id={`qp-cp-${part.band.exam}`}>
          {/* 🚧 الرسمة من تصميم كانفا اللي اختاره (2026-12-05): بوابة سيطرة بيد «قف» وذراع حاجز، والكلام يكتبه التطبيق */}
          <div className="qp-gin qp-ain">
            <span className="qp-t"><b>سيطرة الإيقاف والعبور{part.band.title ? ` بعد «${part.band.title}»` : ""}</b><small>{cpRule(part.band)}</small></span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="qp-aimg qp-simg" src="/stop-gate.webp" alt="" aria-hidden="true" />
          </div>
        </div>
      ) : renderRoad(part.sec!, part.i!))}
      {p?.teacher && <a className="qp-link" href={`/store/checkpoints?t=${encodeURIComponent(token())}`}>⛔ الموقوفين، ورسالة الإيقاف وصورته</a>}

      {editLec && <LecEdit key={editLec.id} at={editLec} env={envNow()} onClose={closeEdit} teach={async (b) => { const ok = await teach(b); if (ok) closeEdit(); }} />}
      {acFor && <AccelDialog key={`a${acFor.id}`} step={acFor} onClose={() => setAcFor(null)} onSaved={(t) => { setAcFor(null); say(t); load(p?.ch); }} />}
      {cpFor && <CpDialog key={cpFor.id} step={cpFor} onClose={() => setCpFor(null)} onSaved={(t) => { setCpFor(null); say(t); load(p?.ch); }} onPic={(t) => { say(t); load(p?.ch, cpFor.id); }} />}
      {msg && <div className="qp-toast">{msg}</div>}
    </div>
  );
}

/** ➕ تحت كل موضوع بالسكة: محاضرة جديدة (عربي، إنگليزي، لو كلاهما) لو امتحان بعد محاضرة معينة */
function TeachAdd({ topic, edit, lecCount, teach }: { topic: { id: string; name: string }; edit: Edit; lecCount: number; teach: (b: Record<string, unknown>) => Promise<boolean> }) {
  const [mode, setMode] = useState<"" | "lec" | "exam">("");
  const [title, setTitle] = useState("");
  const [track, setTrack] = useState("both");
  const [yt, setYt] = useState("");
  const [exam, setExam] = useState(0);
  const [after, setAfter] = useState(Math.max(1, lecCount));
  return (
    <div className="qp-teach">
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className={`qp-mini${mode === "lec" ? " on" : ""}`} onClick={() => setMode(mode === "lec" ? "" : "lec")}>➕ محاضرة</button>
        <button type="button" className={`qp-mini${mode === "exam" ? " on" : ""}`} onClick={() => setMode(mode === "exam" ? "" : "exam")}>➕ امتحان</button>
      </div>
      {mode === "lec" && <div className="qp-form">
        <input placeholder="عنوان المحاضرة (مثلاً المحاضرة 3)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {([["both", "عربي وإنگليزي"], ["arabic", "عربي بس"], ["english", "إنگليزي بس"]] as const).map(([v, l]) => <button key={v} type="button" className={`qp-mini${track === v ? " on" : ""}`} onClick={() => setTrack(v)}>{l}</button>)}
        </div>
        <input dir="ltr" placeholder="رابط يوتيوب (اختياري)" value={yt} onChange={(e) => setYt(e.target.value)} />
        <button type="button" className="qp-mini on" disabled={!title.trim()} onClick={() => void teach({ action: "addLec", subjectId: topic.id, title, track, youtube: yt }).then((ok) => { if (ok) { setTitle(""); setYt(""); setMode(""); } })}>➕ ضيفها بآخر «{topic.name}»</button>
      </div>}
      {mode === "exam" && <div className="qp-form">
        <select value={exam} onChange={(e) => setExam(Number(e.target.value))}>
          <option value={0}>اختار الامتحان من امتحانات الفصل</option>
          {edit.exams.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
        <label style={{ fontSize: 13 }}>بعد المحاضرة رقم <input type="number" min={1} value={after} onChange={(e) => setAfter(Number(e.target.value) || 1)} style={{ width: 70 }} /></label>
        <button type="button" className="qp-mini on" disabled={!exam} onClick={() => void teach({ action: "placeExam", examId: exam, topic: topic.name, after }).then((ok) => { if (ok) setMode(""); })}>📝 حطه بـ«{topic.name}»</button>
      </div>}
    </div>
  );
}

/** ↕️ مكان الامتحان بالسكة (الأستاذ): ينقله لموضوع ثاني أو بعد محاضرة ثانية */
function ExamPlaceBox({ exam, edit, teach }: { exam: { id: number }; edit: Edit; teach: (b: Record<string, unknown>) => Promise<boolean> }) {
  const own = edit.places[String(exam.id)];
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState(own?.topic ?? edit.topics[0]?.name ?? "");
  const [after, setAfter] = useState(own?.after ?? 1);
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end", margin: "4px 0 8px" }}>
      <button type="button" className="qp-mini" onClick={() => setOpen(!open)}>↕️ مكانه{own ? " (حطيته إنت)" : ""}</button>
      {open && <>
        <select value={topic} onChange={(e) => setTopic(e.target.value)}>{edit.topics.map((t) => <option key={t.id} value={t.name}>{t.name}</option>)}</select>
        <label style={{ fontSize: 13 }}>بعد المحاضرة <input type="number" min={1} value={after} onChange={(e) => setAfter(Number(e.target.value) || 1)} style={{ width: 60 }} /></label>
        <button type="button" className="qp-mini on" onClick={() => void teach({ action: "placeExam", examId: exam.id, topic, after })}>💾</button>
        {own && <button type="button" className="qp-mini" onClick={() => void teach({ action: "unplaceExam", examId: exam.id })}>↩️ حسب اسمه</button>}
      </>}
    </div>
  );
}

type Att = { id: string; type: string; url: string; title: string };
/** 🎥 يرفع ملف الفيديو للمشغّل الخاص مباشرة من المتصفح (TUS، قطع 20 ميگا)، بالتوقيع اللي سواه السيرفر */
async function tusUpload(file: File, s: { guid: string; library: string; signature: string; expire: number }, onPct: (p: number) => void) {
  const b64 = (t: string) => btoa(unescape(encodeURIComponent(t)));
  const h = { "Tus-Resumable": "1.0.0", AuthorizationSignature: s.signature, AuthorizationExpire: String(s.expire), VideoId: s.guid, LibraryId: s.library };
  const c = await fetch("https://video.bunnycdn.com/tusupload", { method: "POST", headers: { ...h, "Upload-Length": String(file.size), "Upload-Metadata": `filetype ${b64(file.type || "video/mp4")},title ${b64(file.name)}` } });
  const loc = c.headers.get("Location");
  if (!c.ok || !loc) throw new Error("المشغّل الخاص ما قبل الرفع، حاول مرة ثانية");
  const at = new URL(loc, "https://video.bunnycdn.com").toString();
  const CH = 20 * 1024 * 1024;
  let off = 0;
  while (off < file.size) {
    let ok = false;
    for (let tries = 0; tries < 3 && !ok; tries++) {
      const r = await fetch(at, { method: "PATCH", headers: { ...h, "Upload-Offset": String(off), "Content-Type": "application/offset+octet-stream" }, body: file.slice(off, off + CH) }).catch(() => null);
      if (r?.ok) { off = Number(r.headers.get("Upload-Offset")) || Math.min(file.size, off + CH); ok = true; }
    }
    if (!ok) throw new Error("انقطع الرفع. تأكد من النت وارفعه مرة ثانية");
    onPct(Math.round((off / file.size) * 100));
  }
}
/** روابط صفحاتنا (الملزمة، حلّي، السبورة) تنفتح للأستاذ بمفتاحه، وإلا تگله «انتهى الرابط» */
const ownUrl = (u: string) => {
  try { const x = new URL(u); if (x.origin === location.origin && !x.searchParams.get("t")) { x.searchParams.set("t", pageToken()); return x.toString(); } } catch { /* رابط برا */ }
  return u;
};
type Lec = { id: string; title: string; track: string; order: number; state: string; youtube: string; private: string; bunny: string; attachments: Att[] };
/** ✏️ تعديل محاضرة من السكة: العنوان، الفيديو، منشورة لو مسودة (العربي والإنگليزي سوه) */
function LecEdit({ at, env, onClose, teach }: { at: { id: string; topicId: string }; env: string; onClose: () => void; teach: (b: Record<string, unknown>) => Promise<void> }) {
  const [group, setGroup] = useState<Lec[] | null>(null);
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("");
  const [yt, setYt] = useState("");
  const [pv, setPv] = useState("");
  const [state, setState] = useState("");
  // 📎 المرفقات و📝 شرح السبورة
  const [aTitle, setATitle] = useState("");
  const [aUrl, setAUrl] = useState("");
  const [aType, setAType] = useState("pdf");
  const [aTrack, setATrack] = useState("both");
  const [lessons, setLessons] = useState<{ id: string; title: string }[] | null>(null);
  const [lesson, setLesson] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"video" | "atts" | "board">("video");
  // 📋 النسخ لموضوع ثاني، و🔗 المحاضرة المرتبطة: مواضيع كل الفصول ومحاضراتها (تنقرا أول مرة تنحتاج)
  type AllCh = { ch: number; topics: { id: string; name: string; lectures: { id: string; title: string; track: string }[] }[] }[];
  const [allCh, setAllCh] = useState<AllCh | null>(null);
  const loadAll = () => { if (!allCh) void api({ action: "allTopics", env }).then((j: { chapters: AllCh }) => setAllCh(j.chapters)).catch((e) => setNote(`⚠️ ${(e as Error).message}`)); };
  const [copyTo, setCopyTo] = useState("");
  const [voice, setVoice] = useState<Blob | null>(null);
  const [upMsg, setUpMsg] = useState("");
  const [vidPct, setVidPct] = useState(-1);
  /** 🎥 فيديو من جهازه للمشغّل الخاص (العربي والإنگليزي سوه) */
  const uploadVideo = async (f: File) => {
    if (!group) return;
    setVidPct(0); setNote("");
    try {
      const sgn = await api({ action: "videoPrep", env, title: title || f.name });
      await tusUpload(f, sgn, setVidPct);
      await attAct({ action: "videoDone", guid: sgn.guid, ids: group.map((l) => l.id) });
    } catch (e) { setNote(`⚠️ ${(e as Error).message}`); } finally { setVidPct(-1); }
  };
  /** 📤 يرفع ملف (PDF، صورة، صوت) ويرجع رابطه */
  const upload = async (f: Blob, name = "file") => {
    setUpMsg("⏳ دا يرفع...");
    const fd = new FormData(); fd.append("t", token()); fd.append("file", f, name);
    const res = await fetch("/api/latt", { method: "POST", body: fd });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setUpMsg(`⚠️ ${j.error ?? "ما انرفع"}`); return ""; }
    setUpMsg("✅ انرفع"); return String(j.url);
  };
  const fill = (lectures: Lec[], first = false) => {
    const me = lectures.find((l) => l.id === at.id);
    if (!me) { setErr("المحاضرة مو موجودة"); return; }
    // المحاضرة وتوأمها بس (نفس مكانها بالمسار الثاني): الترتيب بداتا التطبيق ممكن يتكرر
    const sorted = lectures.map((l, k) => ({ l, k })).sort((a, b) => a.l.order - b.l.order || a.k - b.k).map((x) => x.l);
    const ar = sorted.filter((l) => l.track !== "english"), en = sorted.filter((l) => l.track === "english");
    const mine = ar.some((l) => l.id === me.id) ? ar : en, other = mine === ar ? en : ar, idx = mine.findIndex((l) => l.id === me.id);
    const g = [mine[idx], ...(other[idx] ? [other[idx]] : [])];
    setGroup(g);
    // 📗📙 بعدها بيها «الملزمة» و«حلّي» القدام لو ما بيها الوزاريات: تتبدل وحدها
    if (first && env === "staging" && g.some((l) => (l.attachments ?? []).some((a) => a.type === "qsolve" || (a.type === "qbook" && !/\.(wz|ith|book)$/.test(a.url))) || !(l.attachments ?? []).some((a) => a.type === "qbook" && /\.book$/.test(a.url))))
      void attAct({ action: "syncQs", ids: g.map((l) => l.id), auto: true });
    if (first) { setTitle(me.title); setYt(me.youtube); setPv(me.private); setState(me.state === "published" || me.state === "draft" ? me.state : ""); }
  };
  useEffect(() => {
    void api({ action: "topicLecs", subjectId: at.topicId, env }).then((j: { topic: { lectures: Lec[] } }) => fill(j.topic.lectures, true)).catch((e) => setErr((e as Error).message));
    void api({ action: "boardLessons", env }).then((j: { lessons: { id: string; title: string }[] }) => setLessons(j.lessons)).catch(() => setLessons([]));
  }, [at.id, at.topicId, env]); // eslint-disable-line react-hooks/exhaustive-deps
  const attAct = async (body: Record<string, unknown>) => {
    setBusy(true); setNote("");
    try {
      const j: { topic: { lectures: Lec[] }; notice?: string } = await api({ env, subjectId: at.topicId, ids: group?.map((l) => l.id), ...body });
      fill(j.topic.lectures); setNote(j.notice ?? "✅");
      return true;
    } catch (e) { setNote(`⚠️ ${(e as Error).message}`); return false; } finally { setBusy(false); }
  };
  // نفس المرفق بالعربي والإنگليزي يطلع مرة وحدة
  // كل مرفق ويا مساره: عربي، إنگليزي، لو الثنين (نفس المرفق بالمحاضرتين يطلع مرة وحدة)
  const atts = new Map<string, { a: Att; ids: string[]; tracks: Set<string> }>();
  for (const x of group ?? []) for (const a of x.attachments ?? []) {
    // «الملزمة» و«حلّي» رابطها بيه رقم المحاضرة، فتطلع سطر للعربي وسطر للإنگليزي، وجنب كل وحدة مسارها
    const k = `${a.type}|${a.url}|${a.title}`;
    const v = atts.get(k);
    if (v) { v.ids.push(a.id); v.tracks.add(x.track); } else atts.set(k, { a, ids: [a.id], tracks: new Set([x.track]) });
  }
  const trackLabel = (t: Set<string>) => (t.size > 1 ? "عربي + إنگليزي" : t.has("english") ? "إنگليزي" : "عربي");
  const me = group?.find((l) => l.id === at.id);
  const yid = /(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/.exec(yt)?.[1];
  const src = yid ? `https://www.youtube.com/embed/${yid}` : me?.bunny ? `https://iframe.mediadelivery.net/embed/646046/${me.bunny}` : "";
  return (
    <div className="qp-dlg" onClick={onClose}>
      <div className="qp-dlgin" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button type="button" className="qp-mini" onClick={onClose}>⬅️ رجوع</button>
          <b style={{ color: "#f5c04a" }}>✏️ المحاضرة</b>
        </div>
        {err && <div className="qp-msg">{err}</div>}
        {!group && !err && <div className="qp-msg qload">جاري التحميل...</div>}
        {group && <>
          {/* تبويبات فوك النافذة (طلبه 2026-12-02: «دلني بالضبط وين القاهن»): الفيديو، المرفقات، السبورة */}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className={`qp-mini${tab === "video" ? " on" : ""}`} onClick={() => setTab("video")}>🎬 الفيديو والعنوان</button>
            <button type="button" className={`qp-mini${tab === "atts" ? " on" : ""}`} onClick={() => setTab("atts")}>📎 المرفقات ({atts.size})</button>
            <button type="button" className={`qp-mini${tab === "board" ? " on" : ""}`} onClick={() => setTab("board")}>📝 السبورة</button>
          </div>
          {tab === "video" && <>
          <small>{group.map((l) => (l.track === "english" ? "إنگليزي" : "عربي")).join(" + ")}</small>
          <label>العنوان<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>رابط يوتيوب<input dir="ltr" value={yt} onChange={(e) => setYt(e.target.value)} /></label>
          <label>رابط خاص (m3u8)<input dir="ltr" value={pv} onChange={(e) => setPv(e.target.value)} /></label>
          {/* 🎥 ارفع ملف الفيديو من جهازك للمشغّل الخاص (طلبه 2026-12-03) */}
          {vidPct >= 0 ? <div className="qp-mini on" style={{ textAlign: "center" }}>⏳ دا يرفع الفيديو: {vidPct}% (لا تسد الصفحة)</div>
            : <label className="qp-mini" style={{ textAlign: "center" }}>🎥 ارفع فيديو من جهازك (المشغّل الخاص){me?.bunny ? " · يتبدل مكان الحالي" : ""}
              <input type="file" hidden accept="video/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadVideo(f); }} />
            </label>}
          {src && <div style={{ position: "relative", paddingTop: "56.25%", borderRadius: 10, overflow: "hidden", background: "#000" }}><iframe src={src} title={title} allow="autoplay; encrypted-media; fullscreen" allowFullScreen style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} /></div>}
          {state && <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className={`qp-mini${state === "draft" ? " on" : ""}`} onClick={() => setState("draft")}>📝 مسودة (مخفية)</button>
            <button type="button" className={`qp-mini${state === "published" ? " on" : ""}`} onClick={() => setState("published")}>✅ منشورة</button>
          </div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="qp-mini on" disabled={!title.trim()} onClick={() => void teach({ action: "saveLec", ids: group.map((l) => l.id), title, youtube: yt, private: pv, state })}>💾 حفظ</button>
            <button type="button" className="qp-mini" onClick={onClose}>سد</button>
          </div>
          {/* 📋 نسخ المحاضرة لموضوع ثاني (طلبه 2026-12-03، مثل لوحة صديقه) */}
          <div className="qp-form">
            <b>📋 انسخها لموضوع ثاني</b>
            {!allCh ? <button type="button" className="qp-mini" onClick={loadAll}>📋 اختار الموضوع</button> : <>
              <select value={copyTo} onChange={(e) => setCopyTo(e.target.value)}>
                <option value="">اختار الموضوع</option>
                {allCh.map((c) => <optgroup key={c.ch} label={`الفصل ${c.ch}`}>{c.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>)}
              </select>
              <button type="button" className="qp-mini on" disabled={!copyTo} onClick={() => void teach({ action: "copyLec", ids: group.map((l) => l.id), targetSubjectId: copyTo }).then(() => setCopyTo(""))}>📋 انسخ ({group.map((l) => (l.track === "english" ? "إنگليزي" : "عربي")).join(" + ")})</button>
            </>}
          </div>
          {/* 🗑 حذف المحاضرة ويا مرفقاتها */}
          <button type="button" className="qp-mini" style={{ color: "#ff8f80" }} onClick={() => { if (window.confirm(`تحذف «${title}» (${group.map((l) => (l.track === "english" ? "إنگليزي" : "عربي")).join(" + ")}) ويا مرفقاتها؟ ما ترجع`)) void teach({ action: "delLec", ids: group.map((l) => l.id) }).then(onClose); }}>🗑 احذف المحاضرة</button>
          </>}
          {tab === "atts" && <>
          {[...atts.values()].map(({ a, ids, tracks }) => (
            <div key={a.id} style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {a.type === "text" || a.type === "linked_lecture"
                ? <span className="qp-mini" style={{ flex: 1 }}>{a.type === "text" ? "📝" : "🔗"} {a.title || (a.type === "text" ? a.url.slice(0, 60) : "محاضرة مرتبطة")} <small style={{ color: "#f5c04a" }}>({trackLabel(tracks)})</small></span>
                : <a className="qp-mini" style={{ flex: 1, textDecoration: "none" }} href={ownUrl(a.url)} target="_blank" rel="noreferrer">{a.type === "qbook" || a.type === "qsolve" ? "" : a.type === "board" ? "📝" : a.type === "pdf" ? "📄" : a.type === "audio" || a.type === "voice" ? "🎧" : a.type === "image" ? "🖼" : a.type === "video" || a.type === "youtube" ? "🎬" : "🔗"} {a.title || "افتح"} <small style={{ color: "#f5c04a" }}>({trackLabel(tracks)})</small></a>}
              <button type="button" className="qp-mini" disabled={busy} onClick={() => { if (window.confirm("تشيل هذا المرفق؟")) void attAct({ action: "delAtt", attIds: ids }); }}>🗑</button>
            </div>
          ))}
          {!atts.size && <small>ماكو مرفقات بعد.</small>}
          {/* 📗📙 الوزاريات والإثرائيات من ملازمك: كل سؤال وتحته فراغ، والحل النموذجي ويا الفيديو */}
          {env === "staging" && <button type="button" className="qp-mini" disabled={busy} onClick={() => void attAct({ action: "syncQs" })}>🔄 حدّث «دفتر المحاضرات» و«الوزاريات» و«الإثرائيات» من ملازمي</button>}
          {env !== "staging" && <small>📘📗📙 دفتر المحاضرات والوزاريات والإثرائيات ما تنضاف هنا (طلاب صديقك يشوفون المحاضرات الحقيقية). طلابنا يلگوها بتبويب «الأسئلة» تحت الفيديو.</small>}
          <div className="qp-form">
            <select value={aType} onChange={(e) => { setAType(e.target.value); setAUrl(""); setVoice(null); setUpMsg(""); if (e.target.value === "linked_lecture") loadAll(); }}>
              <option value="pdf">📄 ملف PDF</option><option value="image">🖼 صورة</option><option value="voice">🎧 تسجيل صوتي</option><option value="text">📝 نص</option>
              <option value="youtube">🎬 فيديو يوتيوب</option><option value="linked_lecture">🔗 محاضرة ثانية</option><option value="link">🔗 رابط</option>
            </select>
            <input placeholder="اسم المرفق" value={aTitle} onChange={(e) => setATitle(e.target.value)} />
            {(group?.length ?? 0) > 1 && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {([["both", "عربي وإنگليزي (كلاهما)"], ["arabic", "عربي بس"], ["english", "إنگليزي بس"]] as const).map(([v, l]) => <button key={v} type="button" className={`qp-mini${aTrack === v ? " on" : ""}`} onClick={() => setATrack(v)}>{l}</button>)}
            </div>}
            {aType === "text" ? <textarea rows={4} placeholder="اكتب النص" value={aUrl} onChange={(e) => setAUrl(e.target.value)} />
              : aType === "linked_lecture" ? (!allCh ? <small>جاري التحميل...</small> : <select value={aUrl} onChange={(e) => setAUrl(e.target.value)}>
                <option value="">اختار المحاضرة</option>
                {allCh.map((c) => c.topics.map((t) => <optgroup key={t.id} label={`الفصل ${c.ch} · ${t.name}`}>{t.lectures.map((l) => <option key={l.id} value={l.id}>{l.title} ({l.track === "english" ? "إنگليزي" : "عربي"})</option>)}</optgroup>))}
              </select>)
              : <input dir="ltr" placeholder="https://..." value={aUrl} onChange={(e) => setAUrl(e.target.value)} />}
            {/* 📤 ملف من جهازك (PDF، صورة، صوت)، أو 🎙 سجّل هنا */}
            {(aType === "pdf" || aType === "image" || aType === "voice") && <label className="qp-mini" style={{ textAlign: "center" }}>📤 ارفع ملف من جهازك
              <input type="file" hidden accept={aType === "pdf" ? "application/pdf" : aType === "image" ? "image/*" : "audio/*"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f, f.name).then((u) => { if (u) { setAUrl(u); if (!aTitle) setATitle(f.name.replace(/\.[^.]+$/, "")); } }); }} />
            </label>}
            {aType === "voice" && <VoiceRec value={voice} onChange={(v) => { setVoice(v); if (v) void upload(v, "voice").then((u) => { if (u) setAUrl(u); }); }} btn="qp-mini" label="🎙 سجّل هنا" />}
            {upMsg && <small>{upMsg}</small>}
            <button type="button" className="qp-mini on" disabled={busy || !aUrl.trim()} onClick={() => void attAct({ action: "addAtt", ids: (group ?? []).filter((l) => aTrack === "both" || (aTrack === "english") === (l.track === "english")).map((l) => l.id), type: aType, title: aTitle, url: aUrl }).then((ok) => { if (ok) { setATitle(""); setAUrl(""); } })}>📎 ضيف المرفق</button>
          </div>
          </>}
          {tab === "board" && <>
          {lessons === null ? <small>جاري التحميل...</small> : lessons.length ? (
            <div className="qp-form">
              <select value={lesson} onChange={(e) => setLesson(e.target.value)}>
                <option value="">اختار شرح من شروحاتك المحفوظة</option>
                {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
              </select>
              <button type="button" className="qp-mini on" disabled={busy || !lesson} onClick={() => void attAct({ action: "attachBoard", lesson }).then((ok) => { if (ok) setLesson(""); })}>📝 اربطه بالمحاضرة</button>
            </div>
          ) : <small>ماكو شروحات محفوظة. اكتب شرح بالسبورة واحفظه، وبعدين اربطه من هنا.</small>}
          </>}
          {note && <small>{note}</small>}
        </>}
      </div>
    </div>
  );
}

/** 🚦 السيطرة ورا هذا الامتحان: تشمل الامتحانات من بعد السيطرة اللي قبلها. المجموع، الغياب، وقائمة المتفوقين */
/** 🚀 سيطرة التسريع بعد امتحان: مثل السيطرة العادية، بس لطالب الجدول الخاص اللي يمتحن قبل الطلاب */
function AccelDialog({ step, onClose, onSaved }: { step: Extract<Step, { kind: "exam" }>; onClose: () => void; onSaved: (notice: string) => void }) {
  const a = step.accel!, max = a.count * 100;
  const [min, setMin] = useState(a.min !== null ? String(a.min) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const call = async (body: Record<string, unknown>) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/checkpoints", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: pageAuth(), ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "صار خطأ");
      onSaved(j.notice || "✅ انحفظت");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const ok = Number(min) >= 1 && Number(min) <= max;
  return (
    <div className="qp-dlg" onClick={onClose}>
      <div className="qp-box" onClick={(e) => e.stopPropagation()}>
        <b className="qp-dt">🚀 سيطرة تسريع بعد «{step.title}»</b>
        <div className="qp-dh">للطالب المسرّع بس: طالب الجدول الخاص اللي يمتحن قبل الطلاب. تشمل <b>{a.count}</b> امتحان{a.count > 1 ? `ات، من «${a.from}» لحد هذا` : ""}. المجموع الكلي <b>{max}</b>. وسيطرة التسريع اللي بعدها تبدي تحسب من جديد.</div>
        <label className="qp-l">شگد لازم يجيب حتى يعبر (من {max})
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} />
        </label>
        <div className="qp-dh">
          {ok ? `لازم يجيب ${min} من ${max}. ` : `اكتب رقم من 1 إلى ${max}. `}
          باقي له امتحان واحد ومجموعه ما وصل: توصله هو بس «انتبه» بالدرجة اللي لازم يجيبها. خلصن وما وصل: يطلع من التسريع، وجدوله يتحدث وحده ويصير ويا الطلاب. الغياب ينحسب صفر.
        </div>
        {err && <div className="qp-err">{err}</div>}
        <div className="qp-btns">
          <button type="button" className="ok" disabled={busy || !ok} onClick={() => void call({ action: "accelSave", exam: step.id, min })}>💾 حفظ سيطرة التسريع</button>
          {a.min !== null && <button type="button" className="bad" disabled={busy} onClick={() => { if (confirm("تحذف سيطرة التسريع هاي؟")) void call({ action: "accelDel", exam: step.id }); }}>🗑 حذفها</button>}
          <button type="button" disabled={busy} onClick={onClose}>رجوع</button>
        </div>
      </div>
    </div>
  );
}

function CpDialog({ step, onClose, onSaved, onPic }: { step: Extract<Step, { kind: "exam" }>; onClose: () => void; onSaved: (notice: string) => void; onPic: (notice: string) => void }) {
  const n = step.since ?? 1, max = n * 100;
  const [min, setMin] = useState(String(step.cp?.min ?? max / 2));
  const [absent, setAbsent] = useState(step.cp?.absent ?? Math.min(2, n));
  const [honorOn, setHonorOn] = useState(!!step.cp?.honor);
  const [hMin, setHMin] = useState(String(step.cp?.honor?.min ?? 99));
  const [bday, setBday] = useState(!!step.cp?.honor?.bday);
  const [addr, setAddr] = useState(!!step.cp?.honor?.addr);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  type Pv = { stop: { media: string; bubble: string; student: string; guardian: string }; top: { media: string; student: string; guardian: string } | null };
  const [pv, setPv] = useState<Pv | null>(null);
  const preview = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/checkpoints", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: pageAuth(), action: "preview", exam: step.id }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || "صار خطأ");
      setPv(j.preview);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  // كلشي بحفظة وحدة (طلبه 2026-11-25): الصور والفيديوهات تتجهز هنا، و«💾 حفظ السيطرة» يحفظ الشرط وبعده يرفعها
  type Pend = File | "drop" | undefined;
  const [pTop, setPTop] = useState<Pend>(undefined);
  const [pStop, setPStop] = useState<Pend>(undefined);
  const post = async (body: Record<string, unknown> | FormData) => {
    const r = body instanceof FormData ? await fetch("/api/checkpoints", { method: "POST", body })
      : await fetch("/api/checkpoints", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: pageAuth(), ...body }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || "صار خطأ");
    return j;
  };
  const sendPic = async (kind: "top" | "stop", f: Pend) => {
    if (f === undefined) return;
    const fd = new FormData();
    fd.set("initData", pageAuth()); fd.set("action", "cpImage"); fd.set("exam", String(step.id)); fd.set("kind", kind);
    if (f === "drop") fd.set("dropImage", "1"); else fd.set("file", f);
    await post(fd);
  };
  const call = async (body: Record<string, unknown>) => {
    setBusy(true); setErr("");
    try { const j = await post(body); onSaved(j.notice || "✅ انحفظت"); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setErr("");
    try {
      await post({ action: "saveCp", exam: step.id, min: Number(min) || 0, absent, honor: honorOn ? { min: Number(hMin) || 0, bday, addr } : null });
      await sendPic("top", pTop); await sendPic("stop", pStop);
      onSaved("✅ انحفظت السيطرة" + (pTop instanceof File || pStop instanceof File ? " ويا الصور" : ""));
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const shown = (p: Pend, saved?: string) => (p === "drop" ? undefined : p instanceof File ? `${URL.createObjectURL(p)}#${p.type.includes("mp4") ? "x.mp4" : "x"}` : saved);
  return (
    <div className="qp-dlg" onClick={onClose}>
      <div className="qp-box" onClick={(e) => e.stopPropagation()}>
        <b className="qp-dt">🚦 سيطرة الإيقاف والعبور بعد «{step.title}»</b>
        <div className="qp-dh">تشمل <b>{n}</b> امتحان{n > 1 ? `ات، من «${step.from}» لحد هذا` : ""}. المجموع الكلي <b>{max}</b>. وبعدها الدرجات تتصفّى وتبدي من جديد، بس <b>الغيابات تنجمع</b>: غياب السيطرات اللي قبلها بنفس الفصل ينحسب هنا هم.</div>
        <label className="qp-l">أقل مجموع يعبر بيه (من {max})
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} />
        </label>
        <div className="qp-dh">اللي يجيب أقل من {Number(min) || 0}، تنوقف عليه المنصة. 0 = المجموع ما يوقف.</div>
        <div className="qp-l">يوقف إذا غاب</div>
        <div className="qp-chips">{Array.from({ length: n + 1 }, (_, i) => i).map((i) => <button key={i} type="button" className={absent === i ? "on" : ""} onClick={() => setAbsent(i)}>{i === 0 ? "ما يوقف" : `${i}`}</button>)}</div>
        <div className="qp-dh">{absent ? `إذا صار مجموع غياباته ${absent} أو أكثر (ويا غياباته بالسيطرات اللي عبرها قبل بهذا الفصل)، تنوقف المنصة.` : "الغياب وحده ما يوقف."}</div>
        <label className="qp-check"><input type="checkbox" checked={honorOn} onChange={(e) => setHonorOn(e.target.checked)} /> 🏆 دزلي قائمة المتفوقين PDF</label>
        {honorOn && <>
          <div className="qp-l">معدلهم بكل امتحان (من 100) فما فوق</div>
          <div className="qp-chips">{[100, 99, 98, 95, 90].map((v) => <button key={v} type="button" className={hMin === String(v) ? "on" : ""} onClick={() => setHMin(String(v))}>{v}</button>)}
            <input className="qp-small" inputMode="numeric" value={hMin} onChange={(e) => setHMin(e.target.value.replace(/\D/g, ""))} /></div>
          <label className="qp-check"><input type="checkbox" checked={bday} onChange={(e) => setBday(e.target.checked)} /> 🎂 بس اللي عيد ميلادهم صادف بفترة هالامتحانات</label>
          <label className="qp-check"><input type="checkbox" checked={addr} onChange={(e) => setAddr(e.target.checked)} /> 🏠 ويا عنوانهم الكامل (حتى تسويلهم هدية ومفاجأة)</label>
          <div className="qp-dh">تجيك القائمة مرة وحدة، بعد ما آخر امتحان بهالسيطرة يتصحح كله.</div>
        </>}
        <div className="qp-pics">
          <Pic label="🏆 صورة أو فيديو المتفوقين" hint={`توصل اللي جابوا معدل ${honorOn ? hMin : 95} فما فوق، ويا تهنئة`} url={shown(pTop, step.cp?.topImg)} onPick={(f) => setPTop(f)} onDrop={() => setPTop("drop")} busy={busy} />
          <Pic label="⛔ صورة أو فيديو الموقوفين" hint="توصل اللي توقف عليه بهالسيطرة (بدل الصورة العامة)" url={shown(pStop, step.cp?.stopImg)} onPick={(f) => setPStop(f)} onDrop={() => setPStop("drop")} busy={busy} />
        </div>
        {(pTop !== undefined || pStop !== undefined) && <div className="qp-dh">الصور تنحفظ من تدوس «💾 حفظ السيطرة».</div>}
        {step.cp && <button type="button" className="qp-pvbtn" disabled={busy} onClick={() => void (pv ? setPv(null) : preview())}>{pv ? "اخفي" : "👁 شنو يوصل الطالب وولي أمره؟"}</button>}
        {pv && <div className="qp-pv">
          <div className="qp-pvcol">
            <b>⛔ اللي ينوقف (مثال: جاب أقل من المطلوب)</b>
            <small>📱 يوصل الطالب:</small>
            <Media url={pv.stop.media} />
            {pv.stop.bubble && <div className="qp-bub">💬 {pv.stop.bubble}</div>}
            <div className="qp-msgx" dangerouslySetInnerHTML={{ __html: br(pv.stop.student) }} />
            <small>👪 يوصل ولي أمره (كتابة بس):</small>
            <div className="qp-msgx" dangerouslySetInnerHTML={{ __html: br(pv.stop.guardian) }} />
          </div>
          <div className="qp-pvcol">
            <b>🏆 المتفوق</b>
            {pv.top ? <>
              <small>📱 يوصل الطالب:</small>
              <Media url={pv.top.media} />
              <div className="qp-msgx">{pv.top.student}</div>
              <small>👪 يوصل ولي أمره:</small>
              <div className="qp-msgx" dangerouslySetInnerHTML={{ __html: pv.top.guardian }} />
            </> : <div className="qp-dh">حط «🏆 صورة أو فيديو المتفوقين» حتى توصلهم تهنئة. بدونها ما يوصل المتفوق شي خاص.</div>}
            <small>اللي يعبر عادي (مو متفوق) ما يوصله شي من السيطرة، إلا إذا حاط نتائج بالدرجات بصفحة الموقوفين.</small>
          </div>
        </div>}
        {err && <div className="qp-err">{err}</div>}
        <div className="qp-btns">
          <button type="button" className="ok" disabled={busy} onClick={() => void save()}>💾 حفظ السيطرة</button>
          {step.cp && <button type="button" className="bad" disabled={busy} onClick={() => { if (confirm("تحذف هاي السيطرة؟")) void call({ action: "delCp", exam: step.id }); }}>🗑 حذفها</button>}
          <button type="button" disabled={busy} onClick={onClose}>رجوع</button>
        </div>
      </div>
    </div>
  );
}

/** شرط السيطرة بكلام الطالب (طلبه 2026-11-25): «حتى ما تنسد عليك المنصة، لازم بهاي الـ8 امتحانات تجيب 400 أو أكثر، وغياباتك أقل من 2» */
const cpRule = (c: { count: number; min: number; absent: number }) => {
  const parts = [c.min > 0 ? `تجيب ${c.min} أو أكثر` : "", c.absent > 0 ? `غياباتك تكون أقل من ${c.absent}` : ""].filter(Boolean);
  return parts.length ? `حتى ما تنسد عليك المنصة، لازم بهاي ${c.count > 1 ? `الـ${c.count} امتحانات` : "الامتحان"} ${parts.join("، و")}` : "";
};
/** شرط سيطرة التسريع: للأستاذ بكلامه، وللطالب المسرّع بكلامه */
const acpRule = (c: { count: number; min: number }, teacher: boolean) => {
  const of = `${c.count > 1 ? `بهاي الـ${c.count} امتحانات` : "بهذا الامتحان"}`, max = c.count * 100;
  return teacher ? `للطالب المسرّع بس: لازم ${of} يجيب ${c.min} أو أكثر من ${max}، وإذا ما وصل يطلع من التسريع ويصير ويا الطلاب.`
    : `حتى تبقى بنظام التسريع، لازم ${of} تجيب ${c.min} أو أكثر من ${max}.`;
};
/** رسالة البوت: أسطرها بـ<br> */
const br = (t: string) => t.split(String.fromCharCode(10)).join("<br>");
function Media({ url }: { url: string }) {
  if (!url) return <span className="qp-nopic">ماكو صورة</span>;
  return /\.mp4/.test(decodeURIComponent(url)) ? <video src={url} controls playsInline className="qp-media" /> : <img src={url} alt="" className="qp-media" />;
}
function Pic({ label, hint, url, onPick, onDrop, busy }: { label: string; hint: string; url?: string; onPick: (f: File) => void; onDrop: () => void; busy: boolean }) {
  return (
    <div className="qp-pic">
      <b>{label}</b><small>{hint}</small>
      {url ? (/\.mp4/.test(decodeURIComponent(url)) ? <video src={url} controls playsInline /> : <img src={url} alt="" />) : <span className="qp-nopic">ماكو صورة ولا فيديو</span>}
      <div className="qp-chips">
        <label className="qp-up">{url ? "🔄 بدّلها" : "🖼 صورة أو 🎬 فيديو"}<input type="file" accept="image/png,image/jpeg,image/webp,video/mp4" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPick(f); }} /></label>
        {url && <button type="button" disabled={busy} onClick={onDrop}>🗑 شيلها</button>}
      </div>
    </div>
  );
}

/** الأقسام تنقسم عند كل سيطرة: الموضوع، بعده شريط السيطرة الطويل، بعده باقي الموضوع بنفس اسمه (بلا «تكملة»، طلبه 2026-12-03) */
type Part = { sec?: Section; i?: number; band?: Extract<Step, { kind: "cp" }>; aband?: Extract<Step, { kind: "acp" }> };
function splitAtCp(sections: Section[]): Part[] {
  const out: Part[] = [];
  let i = 0;
  for (const sec of sections) {
    let cur: Step[] = [];
    for (const st of sec.steps) {
      if (st.kind === "cp" || st.kind === "acp") {
        if (cur.length) out.push({ sec: { ...sec, steps: cur }, i: i++ });
        out.push(st.kind === "cp" ? { band: st } : { aband: st });
        cur = [];
      } else cur.push(st);
    }
    if (cur.length) out.push({ sec: { ...sec, steps: cur }, i: i++ });
  }
  return out;
}

const CSS = `
.qp-mini{background:#1b2a44;color:#fff;border:1px solid #2c4470;border-radius:10px;padding:6px 10px;font:inherit;font-size:13px;cursor:pointer}
.qp-mini.on{background:#f5c04a;color:#0b1424;border-color:#f5c04a;font-weight:700}
.qp-mini:disabled{opacity:.5}
.qp-teach{margin:8px 0 4px;padding:10px;border:1px dashed #2c4470;border-radius:12px}
.qp-form{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.qp-form input,.qp-form select,.qp-dlgin input{background:#0b1424;color:#fff;border:1px solid #2c4470;border-radius:10px;padding:8px;font:inherit}
.qp-dlg{position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;z-index:50;padding:16px}
.qp-dlgin{background:#141f33;border-radius:16px;padding:16px;width:100%;max-width:520px;display:flex;flex-direction:column;gap:10px;max-height:90vh;overflow:auto}
.qp-dlgin{color:#fff}.qp-dlgin>b{color:#f5c04a;font-size:16px;border-top:1px solid #2c4470;padding-top:10px}.qp-dlgin>b:first-child{border-top:0;padding-top:0}.qp-dlgin small{color:#c8d3e6}.qp-dlgin label{color:#c8d3e6}
.qp-dlgin label{display:flex;flex-direction:column;gap:4px;font-size:13px}
.qp{min-height:100vh;background:#F5F6FA;color:#141F33;font-family:QAppAr,Cairo,Tahoma,sans-serif;padding-bottom:40px}
.qp header{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;background:linear-gradient(#1F2E4A,#121C2F);color:#fff;padding:10px 16px;border-bottom:3px solid #F6C94A}
.qp header img{width:46px;height:46px;object-fit:cover;object-position:52% 54%;transform:scale(1.5)}
.qp header div{display:flex;flex-direction:column}
.qp header b{color:#F6C94A;font-size:19px}
.qp header small{color:#C9D1E0;font-size:13px}
.qp-alarm{width:44px;height:44px;border-radius:50%;border:2px solid #F6C94A;color:#F6C94A;display:flex;align-items:center;justify-content:center;font-size:20px;text-decoration:none}
.qp-bar{height:6px;background:#E3E7EF}.qp-bar i{display:block;height:100%;background:linear-gradient(90deg,#F6C94A,#D9A62E)}
.qp-ch{display:flex;gap:8px;overflow-x:auto;padding:12px 16px 0}
.qp-ch button{flex:none;min-height:44px;border:1px solid #D5DAE5;background:#fff;border-radius:22px;padding:0 16px;font:inherit;font-weight:700;color:#141F33}
.qp-ch button.on{background:#141F33;color:#F6C94A;border-color:#141F33}
.qp-stop{margin:14px 16px 0;background:#141F33;border:2px solid #F6C94A;color:#F6C94A;border-radius:12px;padding:12px;font-weight:700;line-height:1.7}
.qp-sec{margin:14px 16px 0;background:#fff;border-radius:14px;box-shadow:0 1px 6px rgba(20,31,51,.08);overflow:hidden;border:1px solid #E6E9F0;border-right:5px solid #F6C94A}
.qp-sec.gen{border:2px solid #F6C94A;border-right:5px solid #F6C94A}
.qp-head{display:flex;align-items:center;gap:10px;width:100%;min-height:56px;padding:10px 14px;background:none;border:0;font:inherit;color:inherit;text-align:right}
.qp-head b{flex:1;font-size:17px}.qp-head small{color:#6B7488;font-weight:700}
.qp-num{width:32px;height:32px;flex:none;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#141F33;color:#F6C94A;font-weight:800}
.qp-sec.done .qp-num{background:#F6C94A;color:#141F33}
.qp-arr{color:#8A93A6}
.qp-steps{border-top:1px solid #EEF0F5;padding:6px 10px 10px}
.qp-step{display:flex;align-items:center;gap:10px;width:100%;min-height:56px;margin-top:6px;padding:8px 10px;border-radius:12px;background:#fff;border:1px solid #E6E9F0;font:inherit;color:inherit;text-align:right}
.qp-step.lec{border-right:5px solid #F6C94A}
.qp-step.lec.locked,.qp-step.lec.buy{opacity:.55}
.qp-step.exam{background:#F5F6FA;border-right:5px solid #F6C94A}.qp-step.exam.open{background:#fff;border:2px solid #F6C94A;border-right:5px solid #F6C94A}
.qp-step.cp{background:#fff;border:1px dashed #141F33}
.qp-ic{font-size:18px;width:34px;height:34px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:50%;color:#141F33}
.qp-step.lec.done .qp-ic{background:#141F33;color:#F6C94A;font-weight:800}
.qp-ic.play{background:#141F33;color:#F6C94A;font-size:15px}
.qp-t{display:flex;flex-direction:column;min-width:0}.qp-t b{font-size:15px}.qp-t small{color:#5C667A;font-size:13px;line-height:1.5}
.qp-go{display:flex;flex-direction:column;gap:4px;margin:14px 16px 0;padding:16px;border-radius:14px;background:#141F33;color:#F6C94A;font-weight:800;font-size:18px;text-decoration:none;box-shadow:0 4px 14px rgba(20,31,51,.25)}.qp-go small{color:#C9D1E0;font-weight:600;font-size:13px}
a.qp-step{text-decoration:none}
.qp-cpbtns{flex:none;margin-inline-start:auto;display:flex;flex-direction:column;gap:6px;align-items:stretch;max-width:46%}
.qp-cpbtns .qp-addcp{white-space:normal;line-height:1.4;padding:6px 10px}
.qp-gate.qp-agate{border:1.5px solid #FFC947}
.qp-ain{align-items:stretch;padding:0;padding-inline-start:16px;gap:8px}
.qp-ain .qp-t{align-self:center;padding:14px 0;flex:1;min-width:0}
.qp-simg{-webkit-mask-image:radial-gradient(ellipse 56% 56% at 46% 52%,#000 48%,transparent 96%)!important;mask-image:radial-gradient(ellipse 56% 56% at 46% 52%,#000 48%,transparent 96%)!important}
.qp-aimg{flex:none;height:140px;width:auto;mix-blend-mode:lighten;align-self:center;-webkit-mask-image:radial-gradient(ellipse 62% 62% at 45% 52%,#000 52%,transparent 100%);mask-image:radial-gradient(ellipse 62% 62% at 45% 52%,#000 52%,transparent 100%)}
.qp-addcp{flex:none;margin-inline-start:auto;min-height:40px;border:1px dashed #141F33;background:#fff;color:#141F33;border-radius:10px;padding:0 10px;font:inherit;font-weight:700;font-size:13px}
.qp-link{display:block;margin:18px 16px 0;text-align:center;color:#141F33;font-weight:700}
.qp-dlg{position:fixed;inset:0;z-index:20;background:rgba(10,15,25,.55);display:flex;align-items:flex-end;justify-content:center}
.qp-box{width:min(560px,100%);max-height:92vh;overflow:auto;background:#fff;border-radius:18px 18px 0 0;padding:18px 16px 22px;display:flex;flex-direction:column;gap:8px}
.qp-dt{font-size:18px}.qp-dh{color:#5C667A;font-size:14px;line-height:1.7}
.qp-l{display:flex;flex-direction:column;gap:6px;font-weight:700;margin-top:6px}
.qp-l input,.qp-small{min-height:46px;border:1px solid #D5DAE5;border-radius:10px;padding:0 12px;font:inherit;font-size:17px}
.qp-small{width:90px}
.qp-chips{display:flex;flex-wrap:wrap;gap:8px}
.qp-chips button{min-height:44px;min-width:52px;border:1px solid #D5DAE5;background:#fff;border-radius:10px;font:inherit;font-weight:700}
.qp-chips button.on{background:#141F33;color:#F6C94A;border-color:#141F33}
.qp-check{display:flex;align-items:center;gap:10px;min-height:44px;font-weight:700}
.qp-check input{width:22px;height:22px}
.qp-err{color:#B00020;font-weight:700}
.qp-btns{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.qp-btns button{flex:1;min-height:50px;border-radius:12px;border:1px solid #D5DAE5;background:#fff;font:inherit;font-weight:800}
.qp-btns .ok{background:#141F33;color:#F6C94A;border-color:#141F33}.qp-btns .bad{color:#B00020;border-color:#F2B8B5}
.qp-gate{margin:14px 16px 0;border-radius:14px;overflow:hidden;background:#141F33;color:#fff;box-shadow:0 2px 10px rgba(20,31,51,.25)}
.qp-stripes{display:block;height:10px;background:repeating-linear-gradient(-45deg,#F6C94A 0 12px,#141F33 12px 24px)}
.qp-gin{display:flex;align-items:center;gap:12px;padding:12px 16px}
.qp-t .qp-when{color:#141F33;font-weight:700}
.qp-self{display:flex;align-items:center;gap:10px;margin:6px 0 0;padding:8px 10px;border-radius:12px;border:1.5px dashed #F6C94A;background:#FFFBEF;color:#141F33;text-decoration:none}
.qp-self .qp-sic{width:34px;height:34px;flex:none;border-radius:50%;background:#141F33;display:flex;align-items:center;justify-content:center;font-size:17px}
.qp-self b{font-size:14px}.qp-self small{color:#5C667A;font-size:12.5px;line-height:1.5}
.qp-self.off{opacity:.6}.qp-self.used{border-style:solid;background:#fff}
.qp-test{display:flex;align-items:center;gap:10px;justify-content:space-between;margin:10px 16px 0;padding:8px 12px;border-radius:12px;background:#F6C94A;color:#141F33;font-weight:800}
.qp-test button{border:0;border-radius:10px;background:#141F33;color:#F6C94A;font:inherit;font-weight:700;padding:6px 10px;min-height:36px}
.qp-try{margin:24px 16px 0;background:#fff;border-radius:14px;border:1px dashed #C9D1E0}
.qp-tryhead{display:flex;justify-content:space-between;width:100%;min-height:48px;padding:0 14px;align-items:center;border:0;background:none;font:inherit;color:#5C667A}
.qp-trybtn{display:block;width:calc(100% - 24px);margin:0 12px 12px;min-height:46px;border-radius:12px;border:1.5px solid #141F33;background:#fff;color:#141F33;font:inherit;font-weight:700}
.qp-left{display:inline-block;align-self:flex-start;margin-top:4px;background:#141F33;color:#F6C94A;border-radius:8px;padding:2px 10px;font-weight:800;font-size:14px;font-variant-numeric:tabular-nums}
.qp-gate .qp-t b{font-size:17px;color:#F6C94A}.qp-gate .qp-t small{color:#C9D1E0}
.qp-bico{font-size:26px}
.qp-pics{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px}
.qp-pic{display:flex;flex-direction:column;gap:6px;border:1px solid #E6E9F0;border-radius:12px;padding:10px}
.qp-pic small{color:#5C667A;font-size:12px;line-height:1.5}
.qp-pic img,.qp-pic video{width:100%;max-height:160px;object-fit:contain;border-radius:8px;background:#F5F6FA}
.qp-nopic{display:flex;align-items:center;justify-content:center;height:80px;border:1px dashed #D5DAE5;border-radius:8px;color:#8A93A6;font-size:13px}
.qp-up{display:inline-flex;align-items:center;min-height:44px;padding:0 12px;border:1px solid #D5DAE5;border-radius:10px;font-weight:700;cursor:pointer}
@media (max-width:480px){.qp-pics{grid-template-columns:1fr}}
.qp-pvbtn{min-height:48px;border-radius:12px;border:1px solid #141F33;background:#fff;color:#141F33;font:inherit;font-weight:800;margin-top:6px}
.qp-pv{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.qp-pvcol{display:flex;flex-direction:column;gap:6px;background:#F5F6FA;border-radius:12px;padding:10px}
.qp-pvcol small{color:#5C667A;font-weight:700}
.qp-media{width:100%;max-height:180px;object-fit:contain;border-radius:10px;background:#fff}
.qp-bub{background:#fff;border-radius:10px;padding:8px;font-size:14px}
.qp-msgx{background:#fff;border-radius:10px;padding:8px 10px;font-size:14px;line-height:1.7;border:1px solid #E6E9F0}
@media (max-width:520px){.qp-pv{grid-template-columns:1fr}}
.qp-msg{max-width:600px;margin:40px auto;padding:0 16px;text-align:center;font-size:18px;line-height:1.8}
.qp-toast{position:fixed;left:16px;right:16px;bottom:20px;background:#141F33;color:#fff;border-radius:12px;padding:12px 14px;text-align:center;font-weight:700;box-shadow:0 6px 20px rgba(0,0,0,.25)}
.qp-ch button{background:#1C2A44;color:#fff;border-color:rgba(255,201,71,.35)}
.qp-ch button.on{background:#FFC947;color:#141F33;border-color:#FFC947}
.qp-sec{background:linear-gradient(135deg,#1C2A44,#141F33);color:#fff;border:1px solid rgba(255,201,71,.22);border-right:5px solid #FFC947;box-shadow:0 4px 14px rgba(20,31,51,.22)}
.qp-sec.gen{border:1.5px solid #FFC947;border-right:5px solid #FFC947}
.qp-head small{color:#b9c4d8}.qp-arr{color:#FFC947}
.qp-num{background:#243352;color:#FFC947;border:1px solid rgba(255,201,71,.35)}.qp-sec.done .qp-num{background:#FFC947;color:#141F33}
.qp-steps{border-top:1px solid rgba(255,201,71,.18)}
.qp-step{background:#243352;border:1px solid rgba(255,201,71,.2);color:#fff}
.qp-step.lec{border-right:5px solid #FFC947}
.qp-step.exam{background:#1F2E4A;border-right:5px solid #FFC947}.qp-step.exam.open{background:rgba(255,201,71,.16);border:2px solid #FFC947;border-right:5px solid #FFC947}
.qp-ic{color:#FFC947}.qp-step.lec.done .qp-ic{background:#FFC947;color:#141F33}.qp-ic.play{background:#FFC947;color:#141F33}
.qp-t small{color:#b9c4d8}.qp-t .qp-when{color:#FFD97A}
.qp-left{background:#FFC947;color:#141F33}
.qp-self{border:1.5px dashed #FFC947;background:rgba(255,201,71,.10);color:#fff}.qp-self small{color:#b9c4d8}.qp-self.used{background:#243352}.qp-self .qp-sic{background:#FFC947}
.qp-go{background:linear-gradient(135deg,#1C2A44,#141F33);border:2px solid #FFC947;color:#FFC947}
.qp-addcp{background:transparent;border:1px dashed #FFC947;color:#FFC947}
.qp-try{background:linear-gradient(135deg,#1C2A44,#141F33);border:1px dashed rgba(255,201,71,.5)}.qp-tryhead{color:#b9c4d8}.qp-trybtn{background:transparent;border-color:#FFC947;color:#FFC947}
.qp-gate{background:#141F33;color:#fff;border:1px solid rgba(255,201,71,.45);box-shadow:0 4px 16px rgba(20,31,51,.3);scroll-margin-top:90px}
.qp-gate .qp-t b{font-size:19px;color:#FFC947}.qp-gate .qp-t small{color:#E6ECF7;font-weight:700;font-size:14px;line-height:1.7}
.qp-box{background:#141F33;color:#fff;border-top:3px solid #FFC947}.qp-dh{color:#b9c4d8}
.qp-l input,.qp-small{background:#243352;color:#fff;border-color:rgba(255,201,71,.35)}
.qp-chips button{background:#243352;color:#fff;border-color:rgba(255,201,71,.35)}.qp-chips button.on{background:#FFC947;color:#141F33;border-color:#FFC947}
.qp-err{color:#FFB4A9}
.qp-btns button{background:#243352;color:#fff;border-color:rgba(255,201,71,.35)}.qp-btns .ok{background:#FFC947;color:#141F33;border-color:#FFC947}.qp-btns .bad{color:#FFB4A9;border-color:#FFB4A9}
.qp-pic{border-color:rgba(255,201,71,.25)}.qp-pic small{color:#b9c4d8}.qp-pic img,.qp-pic video{background:#243352}.qp-nopic{border-color:rgba(255,201,71,.35);color:#b9c4d8}.qp-up{border-color:#FFC947;color:#FFC947}
.qp-pvbtn{background:transparent;border-color:#FFC947;color:#FFC947}.qp-pvcol{background:#243352}.qp-pvcol small{color:#b9c4d8}.qp-media{background:#1C2A44}
.qp-bub,.qp-msgx{background:#1C2A44;color:#fff;border-color:rgba(255,201,71,.25)}
.qp-toast{background:#FFC947;color:#141F33}
.qp-step.qp-gr{display:block;padding:0;overflow:hidden;border-radius:14px}
.qp-grtop{display:flex;align-items:center;gap:12px;padding:12px 12px}
.qp-grtop .qp-t{flex:1;min-width:0}
.qp-seg{display:flex;flex-direction:column;gap:3px;flex:none}
.qp-seg i{display:block;width:16px;height:5px;border-radius:2px;background:#2E3F63}
.qp-seg i.on{background:#FFC947}.qp-seg i.half{background:#8A7333}
.qp-grn{flex:none;text-align:center;line-height:1.2;min-width:64px}
.qp-grn b{display:block;font-size:28px;font-weight:800;color:#FFC947}
.qp-grn small{display:block;font-size:12px;color:#b9c4d8}
.qp-again{display:block;padding:8px 12px;border-top:1px solid rgba(255,201,71,.25);font-size:13px;font-weight:700;color:#FFC947}
.qp-tries{margin:-6px 0 10px;background:#141F33;border:1px solid rgba(255,201,71,.35);border-radius:0 0 14px 14px;color:#fff;overflow:hidden}
.qp-tries summary{cursor:pointer;padding:9px 12px;font-size:13px;font-weight:700;color:#FFC947;list-style:none}
.qp-tries summary::-webkit-details-marker{display:none}
.qp-try{display:flex;justify-content:space-between;gap:10px;padding:8px 12px;border-top:1px solid rgba(255,255,255,.08);font-size:14px}
.qp-try b{color:#FFC947}
.qp-quote{display:block;background:#101828;border-top:1px solid #FFC947;padding:10px 12px}
.qp-quote em{display:block;font-style:normal;font-size:12px;font-weight:700;color:#FFC947;margin-bottom:2px}
.qp-quote span{display:block;font-size:16px;font-weight:700;line-height:1.8;color:#fff}
/* 🛣 الشكل ٣ (2026-12-06): الصفحة كحلية، طريق متعرج، دوائر مرفوعة، والسيطرات بوابات على الطريق */
html:has(.qr),html:has(.qr) body{background:#101929}
.qp.qr{background:linear-gradient(180deg,#162238 0,#101929 360px);color:#F4F1E8}
.qr header{background:#141F33;border-bottom:0;border-radius:0 0 22px 22px}
.qr .qp-bar{background:#2a3b5c;margin:10px 16px 0;border-radius:6px;overflow:hidden}
.qr .qp-ch{scrollbar-width:none}.qr .qp-ch::-webkit-scrollbar{display:none}
.qr .qp-ch button{background:transparent;border:1px solid #2a3b5c;color:#9fb0c9}
.qr .qp-ch button.on{background:transparent;color:#F9C445;border-color:#F9C445}
.qr .qp-msg{color:#9fb0c9}
.qr-sec{padding:6px 12px 4px}.qr-sec.dim{opacity:.55}
.qr-tp{display:flex;justify-content:center;margin:16px 0 10px}
.qr-tp span{padding:5px 16px;border-radius:99px;background:#162238;border:1px solid #2a3b5c;border-top:2px solid #F9C445;font-weight:800;font-size:15px;color:#fff}
.qr-tp small{color:#9fb0c9;margin-inline-start:8px;font-weight:700}
.qr-row{display:flex}.qr-row.r{justify-content:flex-start}.qr-row.l{justify-content:flex-end}
.qr-node{width:54%;display:flex;flex-direction:column;align-items:center;text-align:center;gap:1px}
.qr-node b{font-size:14px;color:#fff;line-height:1.5;cursor:pointer}
.qr-node small{font-size:12px;color:#9fb0c9;line-height:1.6}
.qr-node a{text-decoration:none;color:inherit}
.qr-o{width:62px;height:62px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:22px;line-height:1;font-family:inherit;background:linear-gradient(180deg,#26375c,#1d2c47);border:2px solid #33476e;box-shadow:0 4px 0 #33476e;color:#9fb0c9;margin-bottom:6px;cursor:pointer;text-decoration:none;padding:0}
.qr-node.done .qr-o{border-color:#CEA239;box-shadow:0 4px 0 #CEA239;color:#F9C445}
.qr-node.open .qr-o{width:74px;height:74px;background:#F9C445;color:#101929;border-color:#F9C445;box-shadow:0 4px 0 #a8861f,0 0 0 8px rgba(249,196,69,.15);font-size:26px}
.qr-node.exam .qr-o{border-radius:18px;width:66px;height:66px}
.qr-node.graded .qr-o{color:#fff;font-size:18px}
.qr-node .qp-seg{display:inline-flex;vertical-align:middle;margin-inline-start:6px}
.qr-left{color:#F9C445;font-weight:700;font-size:12.5px}
.qr-again{color:#F9C445!important}
.qr-quote{display:block;margin-top:4px;font-size:13px;color:#fff;background:#162238;border-top:1px solid #F9C445;border-radius:10px;padding:6px 8px}.qr-quote em{display:block;font-style:normal;font-size:11px;color:#F9C445;font-weight:700}
.qr-tries{width:100%;margin-top:4px}
.qr-self{width:100%;margin-top:6px}.qr-self .qp-self{background:#101929;color:#F4F1E8;border-color:#F9C445;text-align:right}.qr-self .qp-self small{color:#9fb0c9}
.qr-tch{display:flex;gap:4px;align-items:center;justify-content:center;margin-top:4px;flex-wrap:wrap}
.qr-curve{display:block;width:100%;height:46px;overflow:visible}
.qr-curve path{fill:none;stroke:#2a3b5c;stroke-width:5;stroke-dasharray:2 11;stroke-linecap:round}
.qr-curve.on path{stroke:#CEA239;stroke-dasharray:none}
.qr .qp-gate.qr-gate{position:relative;margin:34px 14px 30px;background:#162238;border:1px solid #2a3b5c;border-top:3px solid #F9C445;border-radius:16px;box-shadow:0 10px 22px rgba(0,0,0,.35);overflow:visible}
.qr .qp-gate.qr-gate::before,.qr .qp-gate.qr-gate::after{content:"";position:absolute;left:50%;width:2px;height:30px;background:repeating-linear-gradient(#CEA239 0 6px,transparent 6px 12px)}
.qr .qp-gate.qr-gate::before{top:-33px}.qr .qp-gate.qr-gate::after{bottom:-31px}
.qr .qp-gate.qr-gate .qp-t b{color:#F9C445;font-size:16px}.qr .qp-gate.qr-gate .qp-t small{color:#d5dceb;font-size:13px}
.qr .qp-gate.qp-agate.qr-gate{border-top-color:#CEA239}
.qr .qp-gate.qr-gate .qp-aimg{height:100px;max-width:34%;object-fit:contain}
.qr .qp-stop{background:#162238}
`;
