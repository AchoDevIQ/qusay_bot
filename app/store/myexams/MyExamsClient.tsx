"use client";
// امتحاناتي: الطالب يرتب جدوله مرة وحدة، وبعدها يشوف مواعيده
import PhotoPick from "../PhotoPick";
import AiCompare, { type AiQ } from "./AiCompare";
import PdfPages from "../PdfPages";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { addDays, ampm, leftParts, leftText, prettyAt, prettyDay } from "../../../lib/scheduleRules.ts";
import BasicsCard, { type Basics } from "../BasicsCard";
import { DateInput, deviceId, deviceNow, haptic, openOutside, platform, platformNow } from "../shared";
import { IpadGuide, IpadGuideButton } from "./IpadGuide";
import { prepare, previewUrl, rememberScan, scanDefault } from "../photoPrep";
import PenPage, { hasPenDraft, type PenHead } from "./PenPage";
import { donePicking, pickingNow } from "../picking";

type Item = { id: number; status?: string; exam?: number; skippable?: boolean; turn?: "online" | "center" | null; optional?: boolean; total?: number | null; gwait?: boolean; title: string; chapter: string; minutes: number; lectures?: string[]; at: string; exc?: string | null; retake?: boolean; ipad?: boolean; phone?: boolean; catchup?: boolean; state: "locked" | "open" | "missed" | "done" | "center" | "past" | "notbought" };
type PlacePreview = { items: { title: string; at: string; locked: boolean }[]; waiting: number };
type Preview = { items: { title: string; at: string; skip?: boolean }[]; days: number; maxPerDay: number; perWeek: number };
type Info = {
  centerInfo?: { name: string; address: string; phone: string; whatsapp: string; telegram: string } | null;
  slowOk?: boolean; basics?: Basics | null; viewOnly?: boolean; manage?: boolean; accelOut?: boolean; appLink: string; attendCode: string; myCode?: string; ipad?: boolean | null; phoneExam?: boolean; inPerson: boolean; place: string; mode: string | null; needsChoice: boolean; repick: boolean; optional: { exam: number; title: string; chapter: string; minutes: number }[]; picks: Record<string, string> | null; late: { title: string; at: string }[]; catchup?: boolean; makeup?: MakeupView | null; mkState?: MkState | null;
  early?: EarlyInfo | null; ahead?: AheadInfo | null; aheadPlan?: AheadPlan | null; guardWait?: { pending: number[]; old: boolean; travel: string; canTravel?: boolean } | null; days: { d: number; name: string; times: { t: string; label: string; full?: boolean }[] }[]; placePreview?: PlacePreview;
  name: string; remaining: number; canDrop?: { exam: number; title: string }[]; toPlan?: { exam: number; title: string; chapter: string; skip: boolean }[]; perWeekMax?: number; pace?: Pace; needsBuild: boolean; schedule: { start: string; end: string; weekdays: number[]; hour: number; times: Record<string, string[]> | null; hol?: { from: string; to: string } | null } | null; items: Item[]; holidays: Hol[]; midHol?: { from: string; to: string; reason: string } | null; gap: number;
  today: string; nowMs?: number; minStart: string; startDays?: string[]; placeHol?: { from: string; to: string } | null; placeClosed?: { from: string; to: string } | null; table?: unknown; window: number; perDay: number; week: { i: number; name: string }[]; hours: number[]; offDays?: number[]; holiday: { start: string; days: number } | null; holReq?: { from: string; to: string; at: string } | null;
  preview?: Preview; notice?: string; error?: string; cp?: { key: string; image: string; text: string } | null; stop?: { image: string; bubble?: string }; comp?: Comp | null; lectureFiles?: string[]; inExam?: boolean; lateText: string; closedText: string; room?: Room; obj?: Obj; paper?: Paper;
};
type Hol = { id: number; ids: number[]; from: string; to: string; title: string; reason: string; cancel: boolean; kept?: boolean };
type ObjState = { status: "open" | "accepted" | "rejected"; text: string; voice: boolean; old: number; mark: number | null; reason: string };
type Paper = { ai: AiQ[]; solutions: string | null; video?: string | null; id: number; title: string; chapter: string; submitted: string; graded: string; total: number | null; marks: { n: number; max: number; mark: number | null; skip?: boolean }[]; objections: { open: number; ok: number; no: number }; pages: string[]; gradedPages: boolean; questions: string[] };
type Obj = { id: number; title: string; total: number; questions: { n: number; max: number; mark: number; skip?: boolean; obj: ObjState | null }[] };
/** «أجب عن K أسئلة فقط»: تنبيه فوك الأسئلة، ويصير أحمر إذا جاوب أكثر */
/** القسم قبل الأسئلة: كلمات الجملة مربعات مخربطة، والطالب يدوسها بالترتيب. الكلمة اللي مو بمكانها ما تنقبل */
function TileOath({ sentence, busy, onDone }: { sentence: string; busy: boolean; onDone: (text: string) => void }) {
  const words = sentence.split(/\s+/).filter(Boolean);
  const [pool] = useState(() => { const a = words.map((w, i) => ({ w, i })); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; });
  const [picked, setPicked] = useState<number[]>([]);
  const [wrong, setWrong] = useState("");
  const done = picked.length === words.length;
  function pick(i: number) {
    // كلمة مكررة (مثل اسم الأب والجد) أي وحدة منهن تنقبل
    if (pool[i].w !== words[picked.length]) { haptic(); setWrong(pool[i].w); return; }
    haptic(); setWrong(""); setPicked([...picked, i]);
  }
  return (
    <div className="card agcard">
      <h2>🤲 القسم قبل الأسئلة</h2>
      <div className="agbody">
        <p className="agtext agsmall">الأسئلة تنفتح بعد ما ترتب جملة القسم. اقراها، ودوس الكلمات بالترتيب:</p>
        <div className="agtext">{sentence}</div>
        <div className={"agbuilt" + (done ? " ok" : "")} aria-live="polite">{picked.length ? picked.map((i) => pool[i].w).join(" ") : "⬇️ رتّب المربعات اللي تحت حتى تكوّن العبارة هنا"}</div>
        {wrong && <div className="agwrong">❌ «{wrong}» مو بمكانها، شوف الجملة ودوس الكلمة اللي بعدها</div>}
        {done ? <div className="agbuilt ok">✅ رتبتها صح</div> : (
          <>
            <div className="agwords">{pool.map((p, i) => !picked.includes(i) && <button type="button" key={i} className="agword" onClick={() => pick(i)}>{p.w}</button>)}</div>
            {!!picked.length && <button type="button" className="btn ghost agbtn" onClick={() => { setWrong(""); setPicked(picked.slice(0, -1)); }}>↩️ امسح آخر كلمة</button>}
          </>
        )}
        <button type="button" className="btn agbtn" disabled={!done || busy} onClick={() => { haptic(); onDone(picked.map((i) => pool[i].w).join(" ")); }}>{done ? "📖 افتح الأسئلة" : "رتب الجملة كاملة أول"}</button>
      </div>
    </div>
  );
}
function AnswerOnlyNote({ k, n, done }: { k: number; n: number; done: number }) {
  return (
    <div className={"expad exhint" + (done > k ? " exbad" : "")}>
      ✂️ <b>جاوب عن {k} أسئلة بس من {n}.</b> {done > k ? `جاوبت ${done}: تنحسب أول ${k} بالترتيب، والباقي ما ينحسب. احذف جواب السؤال اللي ما تريده.` : `جاوبت ${done} من ${k}.`}
    </div>
  );
}
type Room = { penIntro?: boolean; optional?: boolean; id: number; sid: number; title: string; oath: string; sworn: boolean; gallery: boolean; model: string; closeAt: string; now: string; minutes: number; extra: number; pages: string[]; questions: { n: number; max: number; img: string | null; text: string | null; answers: { id: number; file: string }[] }[]; head: PenHead; answerOnly?: number };
const STATE: Record<Item["state"], string> = { locked: "🔒 مقفول لحد وقته", open: "🟢 بدا هسه", missed: "⛔ فات وقته", done: "✅ مخلص", center: "🏫 بالمركز", past: "انتهى موعده", notbought: "🔒 ما مشتري" };

export default function MyExamsClient() {
  // صاحب البوت فتح صفحة طالب تجربة من صفحة الطلاب: زر يرجعه إلها
  const [fromOwner, setFromOwner] = useState(false);
  useEffect(() => { const q = new URLSearchParams(location.search); setFromOwner(q.has("owner") || q.has("view")); }, []);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");
  const [stopPic, setStopPic] = useState("");
  const [stopWords, setStopWords] = useState("");
  const [busy, setBusy] = useState(false);
  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const token = new URLSearchParams(location.search).get("t") ?? "";
      const res = await fetch("/api/myexams", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...body, device: await deviceId(), pf: await platform() }) });
      const j: Info = await res.json();
      if (!res.ok) { setError(j.error ?? "صار خطأ، حاول مرة ثانية"); if (res.status === 423) { setStopPic(j.stop?.image || "none"); setStopWords(j.stop?.bubble ?? ""); } return null; }
      setInfo(j);
      return j;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return null; } finally { setBusy(false); }
  }
  const [room, setRoom] = useState<Room | null>(null);
  const [obj, setObj] = useState<Obj | null>(null);
  const [firstQ, setFirstQ] = useState(0);
  async function openObj(item: number, q = 0) { const r = await call({ action: "objInfo", item }); if (r?.obj) { setFirstQ(q); setObj(r.obj); } }
  const [paper, setPaper] = useState<Paper | null>(null);
  async function openPaper(item: number) { const r = await call({ action: "paper", item }); if (r?.paper) setPaper(r.paper); }
  useEffect(() => {
    // زر «اعتراض على الدرجة» بالبوت يفتح الصفحة على الامتحان مباشرة
    const q = new URLSearchParams(location.search), o = Number(q.get("obj")), pp = Number(q.get("paper"));
    void (o ? openObj(o).then(() => undefined) : pp ? openPaper(pp).then(() => undefined) : call({ action: "info" }));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 🧪 من «مساري»: «تگدر تختبر نفسك» يفتح الصفحة على الاختبار الذاتي مال هذا الامتحان
  const [selfExam] = useState(() => (typeof location === "undefined" ? 0 : Number(new URLSearchParams(location.search).get("self")) || 0));
  async function enterOptional(exam: number) { const r = await call({ action: "openOptional", exam }); if (r?.room) setRoom(r.room); }
  // الآيباد: الشاشة عريضة (أصغر جهة 600 أو أكثر)، والتلفون ضيق. امتحان المركز بالآيباد ما ينفتح من التلفون
  async function enter(item: number) { const r = await call({ action: "openExam", item, tablet: isTablet() }); if (r?.room) setRoom(r.room); }
  // الحضوري بالآيباد: يوم امتحانه الصفحة تسأل كل شوية، ومن يسجلون حضوره تنفتح أسئلته وحدها (مرة وحدة لكل امتحان)
  const autoIn = useRef(new Set<number>());
  const today = info?.today ?? "";
  const waitingToday = !room && !!info?.items.some((i) => (i.ipad || i.phone) && i.state === "center" && String(i.at).startsWith(today));
  useEffect(() => {
    if (!waitingToday) return;
    const t = setInterval(() => { void call({ action: "info" }); }, 8000);
    // رجع للصفحة (الآيباد چان مطفي لو بتطبيق ثاني): يسأل فوراً بدل ما ينتظر
    const back = () => { if (document.visibilityState === "visible") void call({ action: "info" }); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [waitingToday]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!info || room || info.manage) return;
    const it = info.items.find((i) => (i.ipad || i.phone) && i.state === "open" && !autoIn.current.has(i.id));
    if (it) { autoIn.current.add(it.id); void enter(it.id); }
  }, [info, room]); // eslint-disable-line react-hooks/exhaustive-deps
  if (obj) return <Objection obj={obj} first={firstQ} setObj={setObj} leave={() => { const back = paper?.id; setObj(null); void (back ? openPaper(back) : call({ action: "info" })); }} />;
  if (paper) return <PaperView paper={paper} busy={busy} error={error} object={(id, q) => void openObj(id, q)} leave={() => { setPaper(null); void call({ action: "info" }); }} />;
  if (room) return <ExamRoom room={room} setRoom={setRoom} call={call} leave={() => { setRoom(null); void call({ action: "info" }); }} />;

  return (
    <>
      <header>
        <img src="/logo.png" alt="" />
        <h1>قصي العميري</h1>
        <p>📝 امتحاناتي</p>
      </header>
      <div className="wrap">
        {fromOwner && <button type="button" className="exbtn" style={{ marginBottom: 10 }} onClick={() => history.back()}>⬅️ رجوع للطلاب</button>}
        {/* صاحب البوت فاتح صفحة طالب تجربة: يعرف وين هو وشنو يدوس */}
        {/* 🗓 صاحب اللوحة يرتب جدول الطالب بداله */}
        {info?.manage && (
          <div className="card warn locked">🗓 إنت ترتب جدول <b>{info.name}</b> بداله. أزرار ترتيب الجدول بس تشتغل هنا.{" "}
            {info.needsChoice ? "اختار جوه شلون يمتحن (ويا الطلاب لو جدول خاص) ورتبه."
              : info.needsBuild ? "رتبه من «🗓 رتب جدول امتحاناتك» جوه. كل امتحان تگدر تحذفه، وتگدر تخلي أكثر من امتحان بيوم واحد. من تثبته يوصل الطالب خبر."
              : !info.items.length ? "ما عنده امتحانات يرتبها."
              : "جدوله مثبت. جوه كل امتحان: 🗑 احذفه و🕐 غير الوقت. حتى ترتبه من جديد ارجع ودوس «🗓 أرتب جدوله أنا من جديد»."}
          </div>
        )}
        {fromOwner && info && !info.viewOnly && !info.manage && (
          <div className="card warn locked">🧪 هذي صفحة «📝 امتحاناتي» مال <b>{info.name}</b>، مثل ما يشوفها هو.{" "}
            {info.needsChoice ? "انزل لـ «🗓 شلون تمتحن؟» ودوس «👤 بدون الطلاب (جدول خاص)»."
              : info.needsBuild ? "رتب جدوله من «🗓 رتب جدول امتحاناتك» اللي تحت."
              : !info.items.length ? "ما عنده امتحانات. ارجع للطلاب واعطيه فصل بـ «📚 اعطيه الفصل وافتح جدوله»."
              : "جدوله مرتب. تحت كل امتحان: ✅ خليه و🗑 احذفه (إذا يمكن حذفه)، و🕐 غير الوقت. حتى ترتبه من جديد ارجع ودوس «📚 اعطيه الفصل وافتح جدوله» مرة ثانية."}
          </div>
        )}
        {info?.accelOut && <div className="card warn locked">⛔ <b>طلعت من نظام التسريع.</b> جدولك تحدث وحده: امتحاناتك صارت ويا الطلاب بمواعيد مكانك، وهاي مواعيدك الجديدة جوه. الامتحانات اللي سبقتهم بيها تعيدها وياهم، والغياب ينحسب، ودرجاتك القديمة باقية. الجدول الخاص مقفول عليك.</div>}
        {info?.viewOnly && <div className="card warn exerr">👁 هذا جدول <b>{info.name}</b> مثل ما يطلعله بالضبط. عرض بس، أي زر تدوسه ما يغير شي.</div>}
        {error && stopPic ? (
          <div className="card cpflash stop">
            {stopPic !== "none" && <div className="cpbubw"><img src={stopPic} alt="سيطرة" />{stopWords && <div className="cpbub">{stopWords}</div>}</div>}
            <div className="cpflashtext">🚦 {error}</div>
          </div>
        ) : error && <div className="card warn exerr">⚠️ {error}</div>}
        {info?.cp && (
          <div className="card cpflash">
            {info.cp.image ? <div className="cpbubw"><img src={info.cp.image} alt="سيطرة" /><div className="cpbub">{info.cp.text}</div></div> : <div className="cpflashtext">🚦 {info.cp.text}</div>}
            <button type="button" className="btn agbtn" disabled={busy} onClick={() => void call({ action: "cpSeen", key: info.cp!.key })}>👍 تمام</button>
          </div>
        )}
        {!info && !error && <div className="empty qload">جاري التحميل...</div>}
        {info?.basics && !info.viewOnly && <BasicsCard need={info.basics} busy={busy} save={(b) => void call({ action: "setBasics", ...b })} />}
        {info?.repick && !info.basics && <Picker info={info} busy={busy} call={call} joined={!!info.mkState?.join} />}
        {info?.makeup && !info.basics ? <MakeupAsk key={info.makeup.chapters.join()} info={info} busy={busy} call={call} /> : info && info.late.length > 0 && <LateAsk info={info} busy={busy} call={call} />}
        {info?.mkState?.canGiveUp && !info.viewOnly && <MkGiveUp busy={busy} call={call} />}
        {info?.guardWait && (info.guardWait.pending.length > 0 || info.guardWait.old) && (
          <div className="card"><div className="hmlink">
            <div>✍️ <b>ولي أمرك بعده ما استلم {info.guardWait.pending.length > 1 ? `${info.guardWait.pending.length} درجات` : "درجتك"}.</b> الدرجة والورقة المصححة والاعتراض ينفتحن ورا ما يدوس «✅ استلمت». {info.guardWait.old ? "ولأن مرت 3 أيام، المتجر والتصويت والمنافسة مقفولين هسه. الدراسة والامتحانات مفتوحة دايماً." : "إذا مرت 3 أيام وما استلم، المتجر والتصويت والمنافسة ينقفلن."}</div>
            {info.guardWait.travel ? <div className="exhint">✈️ القفل مأجّل: {info.guardWait.travel}</div> : info.guardWait.canTravel && <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "askTravel" })}>✈️ ولي أمري مسافر</button>}
          </div></div>
        )}
        {info?.needsChoice && !info.basics && !info.makeup && <Choice info={info} busy={busy} call={call} />}
        {info && !info.basics && !info.needsChoice && info.needsBuild && info.mode === "slow" && <SlowBuild info={info} busy={busy} call={call} />}
        {info && !info.basics && !info.needsChoice && info.needsBuild && info.mode !== "slow" && (info.inPerson && info.startDays?.length ? <CenterBuild info={info} busy={busy} call={call} /> : <Build info={info} busy={busy} call={call} />)}
        {info && info.mode !== "general" && info.mode !== "slow" && info.schedule && !info.needsBuild && !info.inPerson && <MyHoliday info={info} busy={busy} call={call} />}
        {info && info.mode === "general" && !info.repick && Object.keys(info.picks ?? {}).length > 0 && <MyTimes info={info} busy={busy} call={call} />}
        {info && selfExam > 0 && !info.viewOnly && <SelfStart info={info} exam={selfExam} busy={busy} enter={enterOptional} />}
        {info?.early && !info.repick && !info.late.length && !info.viewOnly && <EarlyCard e={info.early} busy={busy} call={call} />}
        {info?.ahead && !info.early?.offer && !info.repick && !info.late.length && !info.viewOnly && <AheadCard a={info.ahead} plan={info.aheadPlan ?? null} busy={busy} call={call} />}
        {info && !info.needsChoice && !info.needsBuild && !info.items.length && <div className="empty">{info.mode === "general" ? "مواعيدك لسه ما نزلت." : "ماكو امتحانات بعد لفصولك."}</div>}
        {info?.notice && <div className="card warn exerr">{info.notice}</div>}
        {/* الكيو آر بالرئيسية بس (طلبه 2026-11-29: «ما نخليه بامتحاناتي»)، حتى طالب الحضوري */}
        {/* 📖 شرح الآيباد محفوظ للطالب (طلبه 2026-11-28): لكل اللي يمتحن بالآيباد، لو عنده امتحان بالآيباد */}
        {info && (info.ipad || info.items.some((i) => i.ipad)) && <div className="card expad"><IpadGuideButton className="btn" /></div>}
        {info && info.ipad !== null && info.ipad !== undefined && <IpadChoice on={info.ipad} phone={!!info.phoneExam} busy={busy} call={call} />}
        {/* ⏰ المنبه للإلكتروني بس (طلبه 2026-12-05): بعد ما يثبت جدوله يختار نغمته من هنا. الحضوري بلا منبه */}
        {info && !info.inPerson && !info.viewOnly && !info.needsChoice && !info.needsBuild && info.items.some((i) => i.status === "waiting" && !i.optional) && <ToneCard />}
        {info && !!info.items.length && <List info={info} busy={busy} enter={enter} opt={enterOptional} paper={(id) => void openPaper(id)} file={(name) => call({ action: "lectureFile", name })} off={(ids) => call({ action: "holidayOff", holidays: ids })} cmd={call} />}
        {info?.comp && <CompCard c={info.comp} busy={busy} call={call} />}
        {/* 🧪 قائمة «اختبر نفسك» المنفصلة انشالت 2026-12-04؛ من 2026-12-05 الاختياري سطر جوه امتحانه الرسمي بالجدول (OptRow)، ويبقى بـ«🛤 مساري» هم */}
      </div>
    </>
  );
}

/** الآيباد: الشاشة عريضة (أصغر جهة 600 أو أكثر)، والتلفون ضيق */
// الآيباد: الشاشة عريضة. بعض المتصفحات (وجوه بعض التطبيقات) ترجع عرض الشاشة صفر، فناخذ الأكبر من الشاشة والنافذة،
// والآيباد الحديث يگول عن نفسه «Macintosh» ويا لمس، فهو آيباد حتى لو القياس غلط (طلبه 2026-11-28: «ما فتح عنده بالآيباد»)
const isTablet = () => {
  try {
    const ipad = /iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const side = Math.max(Math.min(window.screen.width || 0, window.screen.height || 0), Math.min(window.innerWidth || 0, window.innerHeight || 0));
    return ipad || side >= 600;
  } catch { return false; }
};
/** 📅 جدول التعويض (اتفاق قصي العميري 2026-12-07): نحسبله من يبدي وكم امتحان بالأسبوع حتى يلحگ جماعته،
 *  وهو يوافق يلحگهم لو يبقى جدول خاص لحد نهاية الفصل. بعدها إطارات: العدد، الأيام، ووقت كل يوم */
type MkDay = { d: number; name: string; times: { t: string; label: string }[] };
type MakeupView = { chapters: string[]; count: number; start: string; starts: string[]; phase2: string | null; next?: string | null; needs?: Record<string, { online: number | null; ipad: number | null }>; max: number; exams: { title: string; group: string | null }[];
  need: { online: number | null; ipad: number | null }; online: MkDay[]; center: { name: string; days: MkDay[]; end?: string } | null };
type MkPlan = { items: { title: string; at: string; ipad?: boolean }[]; done: boolean; join: { title: string; day: string | null } | null; slowFrom: string | null };
type MkState = { join: boolean; joined: boolean; waiting: number; canGiveUp: boolean };
const NUMS = ["امتحان واحد", "امتحانين", "3 امتحانات", "4 امتحانات"];
function MakeupAsk({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const m = info.makeup!;
  const [mode, setMode] = useState<"online" | "ipad">("online");
  const [kit, setKit] = useState(false);
  const [start, setStart] = useState(m.start);
  const [early, setEarly] = useState(false);
  const [join, setJoin] = useState<boolean | null>(null);
  const [per, setPer] = useState(1);
  const [days, setDays] = useState<number[]>([]);
  const [times, setTimes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [plan, setPlan] = useState<MkPlan | null>(null);
  const [alone, setAlone] = useState(false);
  const ipad = mode === "ipad" && !!m.center;
  const week = ipad ? m.center!.days : m.online;
  // العدد اللي يلحگ بيه يتغير ويا يوم البداية
  const needOf = (d: string) => { const n = m.needs?.[d] ?? (d === m.start ? m.need : null); return n ? (ipad ? n.ipad : n.online) : null; };
  const need = needOf(start);
  const earlier = !need && m.starts.some((d) => d < start && needOf(d));
  const body = { mode, kit, start, join: !!join, per, days, times };
  const ready = days.length === per && days.every((d) => times[String(d)]) && (!ipad || kit);
  const reset = () => { setDays([]); setTimes({}); setOpen(null); setPlan(null); };
  const chs = m.chapters.join(" و");
  // 🚶 يمشي وحده لنهاية الكتاب: جدول خاص لكل فصوله، مثل أي طالب خاص (الحضوري يخلص قبل نهاية المنهج بمركزه)
  if (alone) {
    return (
      <>
        <button type="button" className="exbtn adtop" onClick={() => setAlone(false)}>⬅️ رجوع</button>
        {info.inPerson && info.startDays?.length ? <CenterBuild info={info} busy={busy} call={call} /> : <Build info={info} busy={busy} call={call} />}
      </>
    );
  }
  if (join === null) {
    return (
      <div className="card rgcard rghi">
        <h2>📅 جدول تعويضك</h2>
        <div className="hmlink">
          <div>{chs} بدا من فترة، وفاتك منه امتحانات. نرتبلك امتحاناته ({m.count} امتحان) بجدول خاص بالأيام اللي تختارها.</div>
          <div className="mkplan">
            {need
              ? <>📌 حتى تلحگ جماعتك تبدي من <b>{prettyDay(start)}</b>، ولازم تمتحن <b>{NUMS[need - 1]} بالأسبوع</b> أو أكثر. إذا أقل، ما تلحگهم وتبقى جدول خاص لحد نهاية الفصل.</>
              : earlier
                ? <>📌 إذا تبدي من <b>{prettyDay(start)}</b> ما تلحگ جماعتك. ابدي أوگت حتى تلحگهم، لو ابقى جدول خاص لحد نهاية الفصل.</>
                : <>📌 تبدي من <b>{prettyDay(start)}</b>. جماعتك سابقيك بهذا الفصل، فتمتحنه كله بجدول خاص.</>}
            {!early && <><br /><button type="button" className="mked" onClick={() => setEarly(true)}>✏️ تريد تبدي أوگت لو بعدين؟</button></>}
            {early && <div className="mkgrid">{m.starts.map((d) => <button type="button" key={d} className={`mkchip sm${start === d ? " on" : ""}`} onClick={() => { haptic(); setStart(d); }}>{prettyDay(d).split(" ")[0]}<span className="t">{d === m.start ? "⭐ " : ""}{Number(d.slice(8, 10))}/{Number(d.slice(5, 7))}</span></button>)}</div>}
            {early && <div className="exhint">⭐ المفضل: بعد ما اشتريت بيومين. وتگدر تختار أي يوم.</div>}
            {m.phase2 && <><br />🐢 من يبدون جماعتك الفصل الجاي (<b>{prettyDay(m.phase2)}</b>) تمشي وياهم بيه، والباقي من هذا الفصل يخف وحده لـ<b>امتحان واحد بالأسبوع</b>.</>}
          </div>
          {m.center && (
            <>
              <div className="mklbl">وين تمتحن التعويض؟</div>
              <div className="mkgrid two">
                <button type="button" className={`mkchip${mode === "online" ? " on" : ""}`} onClick={() => { haptic(); setMode("online"); reset(); }}>💻 إلكتروني من البيت</button>
                <button type="button" className={`mkchip${mode === "ipad" ? " on" : ""}`} onClick={() => { haptic(); setMode("ipad"); reset(); }}>🏫 حضوري بـ{m.center.name}</button>
              </div>
              {ipad && <>
                <div className="exhint">بالمركز ما تنطبعلك أسئلة: تحل على آيبادك بالقلم. من يسجلون حضورك تنفتح أسئلتك بالآيباد بس، مو بالتلفون.{m.center.end ? ` الحضوري لحد نهاية المنهج (${prettyDay(m.center.end)})، والباقي بعده إلكتروني من البيت.` : ""}</div>
                <label className="chk"><input type="checkbox" checked={kit} onChange={(e) => setKit(e.target.checked)} /> ✅ عندي آيباد وقلم، وإنترنت شغال وياي بالمركز</label>
              </>}
            </>
          )}
          {need && <button type="button" className="agkey" disabled={busy} onClick={() => { haptic(); setJoin(true); setPer(need); reset(); }}>✅ موافق، ألحگ جماعتي</button>}
          <button type="button" className="agkey" disabled={busy} onClick={() => { haptic(); setJoin(false); setPer(Math.min(2, week.length)); reset(); }}>👤 أبقى جدول خاص لحد نهاية الفصل</button>
          <button type="button" className="agkey" disabled={busy} onClick={async () => { haptic(); if (info.mode === "general" && !await call({ action: "latePrivate" })) return; setAlone(true); }}>🚶 أمشي وحدي لنهاية الكتاب</button>
          <div className="exhint">«أمشي وحدي»: جدول خاص لكل فصولك بدون جماعتك، تختار بيه كم امتحان بالأسبوع وأيامك.{info.inPerson ? " الحضوري لازم يخلص قبل نهاية المنهج بمركزك." : ""}</div>
        </div>
      </div>
    );
  }
  const tap = (d: number) => {
    haptic(); setPlan(null);
    if (!days.includes(d)) { if (days.length < per) { setDays([...days, d]); setOpen(d); } return; }
    if (open === d) { setDays(days.filter((x) => x !== d)); const t = { ...times }; delete t[String(d)]; setTimes(t); setOpen(null); } else setOpen(d);
  };
  const openDay = week.find((x) => x.d === open);
  return (
    <div className="card rgcard rghi">
      <h2>📅 جدول تعويضك</h2>
      <div className="hmlink">
        <button type="button" className="exbtn" onClick={() => setJoin(null)}>⬅️ رجوع</button>
        <div className="mkplan">{join ? <>✅ <b>تلحگ جماعتك.</b> تبدي من {prettyDay(start)}.</> : <>👤 <b>جدول خاص لحد نهاية الفصل.</b> تبدي من {prettyDay(start)}.</>}</div>
        <div className="mklbl">كم امتحان بالأسبوع؟</div>
        <div className="mkgrid four">{NUMS.slice(0, Math.min(m.max, week.length)).map((t, i) => (
          <button type="button" key={t} disabled={!!join && !!need && i + 1 < need} className={`mkchip${per === i + 1 ? " on" : ""}`} onClick={() => { haptic(); setPer(i + 1); reset(); }}>{t}</button>
        ))}</div>
        {m.phase2 && m.phase2 > start && <div className="mkplan">⚠️ ترى من <b>{prettyDay(m.phase2)}</b> يصير عندك <b>امتحان واحد بالأسبوع</b> من {chs}، لأن راح تبدي {m.next ?? "الفصل الجاي"} ويا جماعتك.</div>}
        <div className="mklbl">بيا أيام؟ دوس اليوم واختار وقته</div>
        <div className="mkgrid">{week.map((w) => {
          const on = days.includes(w.d), t = times[String(w.d)];
          return (
            <button type="button" key={w.d} disabled={!on && days.length >= per} className={`mkchip${on ? " on" : ""}${open === w.d ? " open" : ""}`} onClick={() => tap(w.d)}>
              {w.name}{on && <span className="t">{t ? ampm(t) : "اختار الوقت ⌄"}</span>}
            </button>
          );
        })}</div>
        {openDay && (
          <div className="mktimes">
            <div className="mklbl">وقت يوم {openDay.name}:</div>
            <div className="mkgrid">{openDay.times.map((x) => (
              <button type="button" key={x.t} className={`mkchip sm${times[String(openDay.d)] === x.t ? " on" : ""}`} onClick={() => { haptic(); setPlan(null); setTimes({ ...times, [String(openDay.d)]: x.t }); setOpen(null); }}>{x.label}</button>
            ))}</div>
            <div className="exhint">دوس اليوم مرة ثانية إذا تريد تشيله.</div>
          </div>
        )}
        {!plan && <button type="button" className="agkey" disabled={busy || !ready} onClick={async () => { const r = await call({ action: "mkPreview", ...body }) as (Info & { mkPlan?: MkPlan }) | null; if (r?.mkPlan) setPlan(r.mkPlan); }}>📅 سويلي الجدول</button>}
        {plan && (
          <>
            {plan.items.length > 0 && <table className="extable"><tbody>{plan.items.map((i) => <tr key={i.title + i.at}><td>{i.ipad === undefined ? "" : i.ipad ? "🏫 " : "💻 "}{i.title}</td><td className="adphone">{prettyAt(i.at)}</td></tr>)}</tbody></table>}
            {plan.items.some((i) => i.ipad === false) && <div className="exhint">💻 هاي بعد نهاية المنهج بالمركز، فتمتحنها إلكتروني من البيت.</div>}
            {plan.join && <div className="mkplan">🎉 بعدها <b>تلحگ جماعتك</b> وتمتحن وياهم من <b>{plan.join.title}</b>{plan.join.day ? ` (${prettyDay(plan.join.day)})` : ""}. وقتك وياهم تختاره من تقرب.</div>}
            {join && !plan.join && <div className="exhint exbad">بهالعدد والأيام ما تلحگ جماعتك. زيد العدد، لو ارجع واختار «👤 أبقى جدول خاص لحد نهاية الفصل».</div>}
            {!plan.done && <div className="exhint exbad">ما گدرنا نرتب كل امتحاناتك بهالأيام، اختار أيام ثانية.</div>}
            {plan.slowFrom && <div className="exhint">🐢 من {prettyDay(plan.slowFrom)} يخف لامتحان واحد بالأسبوع.</div>}
            <div className="exhint exbad">الامتحان اللي يفوتك وما تدخله ينحسب غياب وصفر، ويدخل بحساب السيطرة، ويوصل خبر لولي أمرك.</div>
            <button type="button" className="agkey" disabled={busy || !plan.done || (!!join && !plan.join)} onClick={() => void call({ action: "mkConfirm", ...body })}>✅ ثبّت جدول تعويضي</button>
          </>
        )}
      </div>
    </div>
  );
}
/** وافق يلحگ جماعته وبعده بالتعويض: إذا شاف نفسه ما يلحگ، الباقي ينبني خاص لحد نهاية الفصل وحده */
function MkGiveUp({ busy, call }: { busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="card rgcard">
      <div className="hmlink">
        <div>📅 إنت بجدول تعويض حتى تلحگ جماعتك. إذا شفت نفسك ما تلحگ، نرتبلك الباقي جدول خاص لحد نهاية الفصل بنفس أيامك وأوقاتك.</div>
        {!sure ? <button type="button" className="agkey" disabled={busy} onClick={() => setSure(true)}>😕 ما دا ألحگ</button> : <>
          <div className="exhint">متأكد؟ بعدها ما ترجع وياهم بهذا الفصل.</div>
          <button type="button" className="agkey" disabled={busy} onClick={() => void call({ action: "mkGiveUp" })}>✅ إي، خليه خاص لحد نهاية الفصل</button>
          <button type="button" className="exbtn" onClick={() => setSure(false)}>⬅️ لا، أكمل</button>
        </>}
      </div>
    </div>
  );
}

/** ⏩ يقدم امتحانات الفصل اللي جماعته بعدهم ما بدوه: يختار الأيام والأوقات (حتى امتحان واحد بالأسبوع)، وفصله الحالي ما ينلمس */
type AheadInfo = { chapter: string; perWeek: number; exams: { title: string; day: string }[]; week: { d: number; name: string }[]; hours: number[];
  center: { name: string; days: { d: number; name: string; times: { t: string; label: string }[] }[] } | null };
type AheadPlan = { items: { title: string; at: string; day: string }[]; stay: { title: string; day: string }[] };
function AheadCard({ a, plan, busy, call }: { a: AheadInfo; plan: AheadPlan | null; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"online" | "ipad" | "phone">("online");
  const [kit, setKit] = useState(false);
  const [picks, setPicks] = useState<Record<string, string>>({});
  // المواعيد اللي انعرضت تخص هاي الاختيارات بالضبط: أي تغيير يشيلها لحد ما يدوس «شوف المواعيد» من جديد
  const key = JSON.stringify([mode, picks]);
  const [seen, setSeen] = useState("");
  const atCenter = mode !== "online" && !!a.center;
  const days = atCenter ? a.center!.days.map((d) => ({ d: d.d, name: d.name, times: d.times })) : a.week.map((d) => ({ d: d.d, name: d.name, times: a.hours.map((h) => { const t = `${String(h).padStart(2, "0")}:00`; return { t, label: ampm(t) }; }) }));
  const n = Object.keys(picks).length;
  const pickMode = (m: "online" | "ipad" | "phone") => { setMode(m); setPicks({}); setKit(false); };
  const toggle = (d: number, first: string) => setPicks((p) => { const q = { ...p }; if (q[String(d)]) delete q[String(d)]; else q[String(d)] = first; return q; });
  const shown = plan && seen === key ? plan : null;
  const ready = !!shown && shown.items.length > 0 && (mode !== "ipad" || kit);
  return (
    <div className="card">
      <h2>⏩ تريد تقدّم امتحانات {a.chapter}؟</h2>
      <div className="hmlink">
        <div>جماعتك بعدهم ما بدوا {a.chapter}. تگدر تقدّم امتحاناته ({a.exams.length}) وتمتحنها قبلهم بالأيام والأوقات اللي تختارها، حتى لو امتحان واحد بالأسبوع. امتحاناتك الحالية ويا الطلاب ما تتغير.</div>
        {!open ? <>
          <button type="button" className="btn" disabled={busy} onClick={() => setOpen(true)}>⏩ أريد أقدّمها</button>
          <div className="exhint">إذا ما تريد، لا تسوي شي: تبقى بمواعيدها ويا جماعتك.</div>
        </> : <>
          {a.center && (
            <div className="expad">
              <b>وين تمتحن المقدَّم؟</b>
              <label className="chk"><input type="radio" checked={mode === "online"} onChange={() => pickMode("online")} /> 💻 إلكتروني من البيت</label>
              <label className="chk"><input type="radio" checked={mode === "ipad"} onChange={() => pickMode("ipad")} /> 🏫 بـ{a.center.name} بالآيباد</label>
              <label className="chk"><input type="radio" checked={mode === "phone"} onChange={() => pickMode("phone")} /> 📱 بـ{a.center.name} بتلفوني (أصور أجوبتي)</label>
              {mode === "ipad" && <>
                <div className="exhint">بالمركز ما تنطبعلك أسئلة: تحل على آيبادك بالقلم. من يسجلون حضورك تنفتح أسئلتك بالآيباد بس.</div>
                <label className="chk"><input type="checkbox" checked={kit} onChange={(ev) => setKit(ev.target.checked)} /> ✅ عندي آيباد وقلم، وإنترنت شغال وياي بالمركز</label>
              </>}
              {mode === "phone" && <div className="exhint">بالمركز ما تنطبعلك أسئلة: من يسجلون حضورك تنفتح أسئلتك بتلفونك، تحل على ورقتك وتصور أجوبتك.</div>}
            </div>
          )}
          <div className="expad">
            <b>اختار أيامك ووقت كل يوم</b>
            <div className="exhint">كل يوم تختاره = امتحان واحد مقدَّم بالأسبوع. يوم واحد = امتحان بالأسبوع. أكثر شي {a.perWeek}.</div>
            {days.map((d) => (
              <div key={d.d} className="exline">
                <label className="chk"><input type="checkbox" checked={!!picks[String(d.d)]} disabled={!d.times.length || (!picks[String(d.d)] && n >= a.perWeek)} onChange={() => toggle(d.d, d.times[0]?.t ?? "")} /> {d.name}</label>
                {picks[String(d.d)] && (
                  <select value={picks[String(d.d)]} onChange={(ev) => setPicks((p) => ({ ...p, [String(d.d)]: ev.target.value }))}>
                    {d.times.map((t) => <option key={t.t} value={t.t}>{t.label}</option>)}
                  </select>
                )}
              </div>
            ))}
          </div>
          <button type="button" className="btn ghost" disabled={busy || !n} onClick={() => { setSeen(key); void call({ action: "aheadPreview", mode, picks }); }}>👀 شوف المواعيد</button>
          {shown && (
            <div className="expad">
              {shown.items.length > 0 ? <>
                <b>⏩ تنقدم ({shown.items.length}):</b>
                <ul className="hmsteps">{shown.items.map((x) => <li key={x.title + x.at}>{x.title} <small>{prettyAt(x.at)} (ويا الطلاب چان {prettyDay(x.day)})</small></li>)}</ul>
              </> : <div className="exhint exbad">ولا امتحان يلحگ ينقدم قبل موعد مكانه بهاي الأيام. اختار أيام أكثر.</div>}
              {shown.stay.length > 0 && <>
                <b>🏫 يبقن بمواعيدهن ويا الطلاب ({shown.stay.length}):</b>
                <ul className="hmsteps">{shown.stay.map((x) => <li key={x.title + x.day}>{x.title} <small>{prettyDay(x.day)}</small></li>)}</ul>
                <div className="exhint">هذني ما يلحگن ينقدمن قبل موعد مكانهن بهالعدد بالأسبوع.</div>
              </>}
            </div>
          )}
          <div className="exhint exbad">الامتحان اللي تقدمه إنت اللي حددت يومه وساعته: إذا فاتك وما دخلته ينحسب غياب وصفر، وما يرجع لموعد الطلاب، ويدخل بحساب السيطرة، ويوصل خبر لولي أمرك.</div>
          <button type="button" className="btn" disabled={busy || !ready} onClick={() => void call({ action: "aheadStart", mode, picks, kit })}>✅ ثبت التقديم</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>لا، أبقى بمواعيدها ويا جماعتي</button>
        </>}
      </div>
    </div>
  );
}

/** 🚀 يبدي الفصل اللي ورا عطلة نصف السنة من هسه. المراجعات إجبارية، بس هو يختار يمتحنها ويا الفصل لو يشيلها */
type EarlySum = { first: string; last: string; before: number };
type EarlyInfo = { offer?: { chapter: string; count: number; midFrom: string; reviews: { title: string; at: string }[]; withPlan: EarlySum | null; withoutPlan: EarlySum | null; center: string };
  chosen?: { chapter: string; with: boolean; place: string; ahead?: boolean } };
function EarlyCard({ e, busy, call }: { e: EarlyInfo; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [open, setOpen] = useState(false);
  const [withR, setWithR] = useState(true);
  const [mode, setMode] = useState<"online" | "ipad">("online");
  const [kit, setKit] = useState(false);
  if (e.chosen?.ahead) return (
    <div className="card">
      <h2>⏩ قدّمت امتحانات {e.chosen.chapter}</h2>
      <div className="hmlink">
        <div>مواعيدها المقدَّمة بجدولك تحت، وباقي امتحاناتك ويا الطلاب مثل ما هي. إذا غيرت رأيك، تگدر ترجعهن لمواعيدهن ويا الطلاب لحد ما يجي موعد أول امتحان مقدَّم.</div>
        <div className="exhint exbad">الامتحان اللي قدمته ويفوتك ينحسب غياب وصفر، وما يرجع لموعد الطلاب.</div>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "earlyUndo" })}>↩️ رجعهن لمواعيدهن ويا الطلاب</button>
      </div>
    </div>
  );
  if (e.chosen) return (
    <div className="card">
      <h2>🚀 بديت {e.chosen.chapter} قبل جماعتك</h2>
      <div className="hmlink">
        <div>{e.chosen.with ? "ويا المراجعات بمواعيدها." : "بدون المراجعات."} امتحاناته بجدولك تحت. إذا غيرت رأيك، تگدر ترجع ويا جماعتك لحد ما يجي موعد أول امتحان.</div>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "earlyUndo" })}>↩️ رجعني ويا جماعتي</button>
      </div>
    </div>
  );
  const o = e.offer;
  if (!o) return null;
  const plan = o.reviews.length && !withR ? o.withoutPlan : o.withPlan;
  const sumText = (p: EarlySum | null) => p ? `أول امتحان ${prettyAt(p.first)}، وآخر امتحان ${prettyDay(p.last.slice(0, 10))}. قبل العطلة تلحق ${p.before} من ${o.count}.` : "ما تلحق بأيام مكانك.";
  const ready = !!plan && (mode !== "ipad" || kit);
  return (
    <div className="card">
      <h2>🚀 تريد تبدي {o.chapter} من هسه؟</h2>
      <div className="hmlink">
        <div>جماعتك يبدون {o.chapter} ورا عطلة نصف السنة ({prettyDay(o.midFrom)}). إذا تريد تبديه هسه، امتحاناته ({o.count}) تنحط بأيام {o.center || "امتحانك"} وبنفس الأوقات اللي اخترتها، امتحان واحد باليوم.</div>
        {!open ? <>
          <button type="button" className="btn" disabled={busy} onClick={() => setOpen(true)}>🚀 أريد أبديه هسه</button>
          <div className="exhint">إذا ما تريد، لا تسوي شي: تبقى ويا جماعتك.</div>
        </> : <>
          {o.reviews.length > 0 && (
            <div className="expad">
              <b>المراجعات اللي بجدولك:</b>
              <ul className="hmsteps">{o.reviews.map((r) => <li key={r.title + r.at}>{r.title} <small>{prettyAt(r.at)}</small></li>)}</ul>
              <label className="chk"><input type="radio" checked={withR} onChange={() => setWithR(true)} /> 📚 {o.chapter} ويا المراجعات</label>
              <div className="exhint">المراجعات تبقى بمواعيدها، ويوم المراجعة ما ينحط بيه امتحان {o.chapter}. {sumText(o.withPlan)}</div>
              <label className="chk"><input type="radio" checked={!withR} onChange={() => setWithR(false)} /> ⏩ {o.chapter} بدون المراجعات</label>
              <div className="exhint">المراجعات تنشال من جدولك. {sumText(o.withoutPlan)}</div>
            </div>
          )}
          {o.reviews.length === 0 && <div className="exhint">{sumText(o.withPlan)}</div>}
          {o.center && (
            <div className="expad">
              <b>وين تمتحن {o.chapter}؟</b>
              <label className="chk"><input type="radio" checked={mode === "online"} onChange={() => setMode("online")} /> 💻 إلكتروني من البيت</label>
              <label className="chk"><input type="radio" checked={mode === "ipad"} onChange={() => setMode("ipad")} /> 🏫 حضوري بـ{o.center} بالآيباد</label>
              {mode === "ipad" && <>
                <div className="exhint">بالمركز ما تنطبعلك أسئلة: تحل على آيبادك بالقلم. من يسجلون حضورك تنفتح أسئلتك بالآيباد بس.</div>
                <label className="chk"><input type="checkbox" checked={kit} onChange={(ev) => setKit(ev.target.checked)} /> ✅ عندي آيباد وقلم، وإنترنت شغال وياي بالمركز</label>
              </>}
            </div>
          )}
          <div className="exhint exbad">الامتحان اللي يفوتك وما تدخله ينحسب غياب وصفر، ويدخل بحساب السيطرة، ويوصل خبر لولي أمرك.</div>
          <button type="button" className="btn" disabled={busy || !ready} onClick={() => void call({ action: "earlyStart", with: withR, mode, kit })}>✅ ثبتها</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>لا، أبقى ويا جماعتي</button>
        </>}
      </div>
    </div>
  );
}

/** اشترى متأخر وبعض مواعيد مجموعته فاتت */
function LateAsk({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  // الفصل صار تعويضي: جدول تعويض بالأيام اللي يختارها، وما يبقى خيار «تنحسب فايتة»
  return (
    <div className="card">
      <h2>⏰ بعض الامتحانات فات موعدها</h2>
      <div className="hmlink">
        <div>هاي الامتحانات فات موعدها ويا مجموعتك:</div>
        <ul className="hmsteps">{info.late.map((e) => <li key={e.title}>{e.title} <small>{prettyAt(e.at)}</small></li>)}</ul>
        <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "latePrivate" })}>👤 أحولها لجدول خاص بأيامي</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={() => void call({ action: "lateKeep" })}>👥 أبقى ويا الطلاب، وهاي تنحسب فايتة</button>
      </div>
    </div>
  );
}

/** وقت لكل يوم، بكيف الطالب */
function Picker({ info, busy, call, back, joined }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null>; back?: () => void; joined?: boolean }) {
  const [picks, setPicks] = useState<Record<string, string>>(info.picks ?? {});
  const [seen, setSeen] = useState<PlacePreview | null>(null);
  const ready = info.days.every((d) => d.times.some((x) => x.t === picks[String(d.d)]));
  return (
    <div className="card">
      <h2>👥 أوقات {info.place}</h2>
      <div className="form">
        {back && <button type="button" className="exbtn" onClick={back}>⬅️ رجوع</button>}
        {joined && <div className="mkplan">🎉 <b>{info.mkState?.joined ? "لحگت جماعتك!" : "قربت تلحگ جماعتك."}</b> اختار وقتك وياهم بكل يوم.</div>}
        {info.days.map((d) => (
          <div key={d.d}>
            <label>وقتك يوم {d.name}</label>
            <div className="seg wrap2">
              {d.times.map((x) => <button type="button" key={x.t} disabled={x.full && picks[String(d.d)] !== x.t} className={picks[String(d.d)] === x.t ? "on" : ""} onClick={() => { haptic(); setSeen(null); setPicks({ ...picks, [String(d.d)]: x.t }); }}>{x.label}{x.full ? " · مكتمل" : ""}</button>)}
            </div>
          </div>
        ))}
        {!seen && <button type="button" className="btn agbtn adtop" disabled={busy || !ready} onClick={async () => { const r = await call({ action: "placePreview", picks }); if (r?.placePreview) setSeen(r.placePreview); }}>شوف جدولي</button>}
        {seen && (
          <>
            {seen.items.length ? <table className="extable adtop"><tbody>{seen.items.map((i) => <tr key={i.title + i.at} className={i.locked ? "mxlocked" : ""}><td>{i.locked ? "🔒 " : ""}{i.title}</td><td className="adphone">{prettyAt(i.at)}</td></tr>)}</tbody></table> : <div className="hint adtop">المواعيد لسه ما نزلت.</div>}
            {seen.waiting > 0 && !!seen.items.length && <div className="hint adtop">و{seen.waiting} امتحان موعده ينزل بعدين.</div>}
            <div className="rgalert adtop">بعد التثبيت تگدر تغير وقت أي يوم بنفسك، إذا بيه مكان، وبشرط امتحانك الجاي بذاك اليوم بعده أكثر من 24 ساعة.</div>
            <button type="button" className="btn agbtn adtop" disabled={busy} onClick={() => void call({ action: "joinPlace", picks })}>✅ ثبت أوقاتي</button>
          </>
        )}
      </div>
    </div>
  );
}

/** أول مرة: ويا الطلاب بمواعيد المكان، لو جدول خاص */
function Choice({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [way, setWay] = useState<"" | "general" | "private" | "slow">(info.days.length || info.slowOk ? "" : "private");
  if (way === "slow") {
    return (
      <>
        <button type="button" className="exbtn adtop" onClick={() => setWay("")}>⬅️ رجوع</button>
        <SlowBuild info={info} busy={busy} call={call} />
      </>
    );
  }
  if (way === "private") {
    return (
      <>
        {!!info.days.length && <button type="button" className="exbtn adtop" onClick={() => setWay("")}>⬅️ رجوع</button>}
        {info.inPerson && info.startDays?.length ? <CenterBuild info={info} busy={busy} call={call} /> : <Build info={info} busy={busy} call={call} />}
      </>
    );
  }
  if (way === "general") return <Picker info={info} busy={busy} call={call} back={() => setWay("")} />;
  return (
    <div className="card">
      <h2>🗓 شلون تمتحن؟</h2>
      <div className="hmlink">
        {!!info.days.length && <button type="button" className="btn" onClick={() => { haptic(); setWay("general"); }}>👥 تريد تمشي ويا الطلاب (جدول عام)</button>}
        {!!info.days.length && <div className="hint">أيام ثابتة ويا الطلاب، وتختار الوقت اللي يناسبك بكل يوم.</div>}
        <button type="button" className="btn ghost" onClick={() => { haptic(); setWay("private"); }}>👤 تريد تمشي وحدك (جدول خاص)</button>
        <div className="hint">{info.inPerson ? "تمشي على تواريخ مركزك وتبدي باليوم اللي تختاره، وتسرّع بامتحانين باليوم حتى تخلص أبكر." : "إنت ترتب امتحاناتك: كم امتحان بالأسبوع، وأيامك ووقت كل يوم، وتحذف الامتحانات اللي مو إجبارية."}</div>
        {info.slowOk && <button type="button" className="btn ghost" onClick={() => { haptic(); setWay("slow"); }}>🐢 جدول بطيء (لطلاب الخامس)</button>}
        {info.slowOk && <div className="hint">إنت تحط تاريخ ووقت كل امتحان بإيدك، على راحتك.</div>}
      </div>
    </div>
  );
}

/** 🐢 الجدول البطيء (طلاب الخامس): يحط تاريخ ووقت كل امتحان بإيده، بالترتيب */
function slowTimes(info: Info, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const wd = (new Date(`${day}T12:00:00`).getDay() + 6) % 7;
  return info.inPerson ? (info.days.find((x) => x.d === wd)?.times.filter((x) => !x.full).map((x) => x.t) ?? []) : info.hours.map((h) => `${String(h).padStart(2, "0")}:00`);
}
function SlowBuild({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const list = info.toPlan ?? [];
  const [at, setAt] = useState<Record<number, { d: string; t: string }>>({});
  const [every, setEvery] = useState("7");
  const [from, setFrom] = useState("");
  const set = (e: number, x: Partial<{ d: string; t: string }>) => setAt((o) => ({ ...o, [e]: { ...(o[e] ?? { d: "", t: "" }), ...x } }));
  // يملي الكل: امتحان كل كم يوم من تاريخ يختاره، وبعدها يغير اللي يريده
  const fill = () => {
    if (!from) return;
    const out: Record<number, { d: string; t: string }> = {};
    list.forEach((x, i) => { const d = addDays(from, i * Number(every)); out[x.exam] = { d, t: slowTimes(info, d)[0] ?? "" }; });
    setAt(out);
  };
  const ready = list.every((x) => at[x.exam]?.d && at[x.exam]?.t);
  return (
    <div className="card">
      <h2>🐢 جدولك البطيء</h2>
      <div className="form">
        <div className="hint">حط تاريخ ووقت كل امتحان بإيدك. لازم بالترتيب، من باچر وطالع، ومو بيوم عطلة.</div>
        <div className="exline">
          <span>املأها: امتحان كل</span>
          <select value={every} onChange={(e) => setEvery(e.target.value)}>{["3", "5", "7", "10", "14"].map((n) => <option key={n} value={n}>{n} أيام</option>)}</select>
          <span>من</span>
          <DateInput label="أول امتحان" min={info.minStart} value={from} onChange={setFrom} />
          <button type="button" className="exbtn" disabled={!from} onClick={fill}>📅 املأ</button>
        </div>
        <table className="extable adtop"><tbody>
          {list.map((x) => {
            const v = at[x.exam] ?? { d: "", t: "" }, times = slowTimes(info, v.d);
            return (
              <tr key={x.exam}><td><b>{x.title}</b><small className="pdmode">{x.chapter}</small>
                <div className="exline">
                  <DateInput label={`تاريخ ${x.title}`} min={info.minStart} value={v.d} onChange={(d) => set(x.exam, { d, t: slowTimes(info, d).includes(v.t) ? v.t : "" })} />
                  <select aria-label={`وقت ${x.title}`} value={v.t} disabled={!v.d} onChange={(e) => set(x.exam, { t: e.target.value })}>
                    <option value="">{v.d && !times.length ? "ماكو وقت بهذا اليوم" : "الوقت"}</option>
                    {times.map((t) => <option key={t} value={t}>{ampm(t)}</option>)}
                  </select>
                </div>
              </td></tr>
            );
          })}
        </tbody></table>
        <button type="button" className="btn agbtn adtop" disabled={busy || !ready} onClick={() => void call({ action: "slowSave", items: list.map((x) => ({ exam: x.exam, at: `${at[x.exam].d} ${at[x.exam].t}` })) })}>✅ ثبت جدولي</button>
        <div className="hint">بعد التثبيت تگدر تغير موعد أي امتحان، قبل 24 ساعة منه.</div>
      </div>
    </div>
  );
}
/** يغير تاريخ ووقت امتحان من جدوله البطيء، قبل 24 ساعة منه */
function SlowMove({ info, item, busy, cmd }: { info: Info; item: Item; busy: boolean; cmd: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState("");
  const [t, setT] = useState("");
  if (!open) return <button type="button" className="exbtn adtop" onClick={() => setOpen(true)}>📅 غير الموعد</button>;
  const times = slowTimes(info, d);
  return (
    <div className="hint adtop">الموعد الجديد:
      <div className="exline">
        <DateInput label="التاريخ الجديد" min={info.minStart} value={d} onChange={(x) => { setD(x); setT(""); }} />
        <select aria-label="الوقت الجديد" value={t} disabled={!d} onChange={(e) => setT(e.target.value)}>
          <option value="">الوقت</option>
          {times.map((x) => <option key={x} value={x}>{ampm(x)}</option>)}
        </select>
      </div>
      <div className="exline">
        <button type="button" className="exbtn" disabled={busy || !d || !t} onClick={() => void cmd({ action: "slowMove", item: item.id, at: `${d} ${t}` }).then((r) => { if (r) { setOpen(false); setD(""); setT(""); } })}>💾 احفظ</button>
        <button type="button" className="exbtn" onClick={() => setOpen(false)}>رجوع</button>
      </div>
    </div>
  );
}

/** عطلة الطالب الخاص: يشوفها، ويطلب يغيرها، والإدارة توافق */
function MyHoliday({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const cur = info.schedule?.hol ?? (info.holiday ? { from: info.holiday.start, to: addDays(info.holiday.start, info.holiday.days - 1) } : { from: "", to: "" });
  const [edit, setEdit] = useState(false);
  const [from, setFrom] = useState(cur.from);
  const [to, setTo] = useState(cur.to);
  const show = (h: { from: string; to: string }) => (h.from && h.to ? `من ${prettyDay(h.from)} إلى ${prettyDay(h.to)}` : "بدون عطلة");
  const ok = (!from && !to) || (!!from && !!to && to >= from);
  return (
    <div className="card">
      <h2>🏖 عطلتك</h2>
      <div className="form">
        <div className="hint">{show(cur)}</div>
        {info.holReq ? (
          <>
            <div className="warn locked">⏳ طلبت تغييرها: {show(info.holReq)}. ينتظر موافقة الإدارة.</div>
            <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void call({ action: "holRequestCancel" })}>إلغاء الطلب</button>
          </>
        ) : !edit ? (
          <button type="button" className="exbtn adtop" onClick={() => setEdit(true)}>✏️ أريد أغير عطلتي</button>
        ) : (
          <>
            <label>من</label>
            <DateInput label="عطلتي من" min={info.minStart} value={from} placeholder="بدون عطلة" onChange={setFrom} />
            <label>إلى</label>
            <DateInput label="عطلتي إلى" min={from || info.minStart} value={to} placeholder="بدون عطلة" onChange={setTo} />
            {!ok && <div className="hint exbad">اختار «من» و«إلى»، و«إلى» بعد «من».</div>}
            <div className="hint">التغيير يحتاج موافقة الإدارة، وبعدها جدولك ينعاد من باجر.</div>
            <div className="atrow">
              <button type="button" className="btn agbtn" disabled={busy || !ok} onClick={() => void call({ action: "holRequest", holFrom: from, holTo: to }).then((r) => { if (r) setEdit(false); })}>📨 أرسل الطلب</button>
              <button type="button" className="exbtn" onClick={() => { setFrom(""); setTo(""); }}>بدون عطلة</button>
              <button type="button" className="exbtn" onClick={() => setEdit(false)}>رجوع</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

type Pace = { n: number; nAll: number; chapters: string[]; later: string[]; options: { k: number; end: string; all: string | null; late?: boolean }[]; genEnd?: string; place?: string; minK?: number; wish?: { day: string; k?: number; end?: string; msg?: string } };
const countWord = (k: number) => (k === 1 ? "امتحان واحد" : k === 2 ? "امتحانين" : k <= 10 ? `${k} امتحانات` : `${k} امتحان`);

/** الجدول الخاص بأربع خطوات: تاريخ البداية، امتحاناته بالترتيب (ويحذف اللي مو إجباري)، شوكت يخلص (وكم بالأسبوع)، الأيام والأوقات.
 *  كل خطوة تطلع وحدها والصفحة تصعد لبدايتها (طلبه 2026-12-04: «الطالب هيك راح يتيه») */
function Build({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const old = info.schedule;
  // الحضوري: أيام مركزه وأوقاته بس. الإلكتروني: أي يوم، ومن ساعات الإدارة
  const center = info.inPerson;
  const allowed = center ? info.days.map((d) => d.d) : info.week.map((w) => w.i).filter((d) => !(info.offDays ?? []).includes(d));
  const nameOf = (d: number) => info.week.find((w) => w.i === d)?.name ?? "";
  const hours = info.hours.map((h) => `${String(h).padStart(2, "0")}:00`);
  const slotsOf = (d: number) => (center ? info.days.find((x) => x.d === d)?.times.map((x) => x.t) ?? [] : hours);
  const slotsPerDay = Math.max(1, Math.min(info.perDay, 3));
  const [step, setStep] = useState(1);
  // 📅 الحضوري: يوم البداية من تواريخ أيام مركزه الجاية بس
  const startDays = center ? info.startDays ?? [] : [];
  const [start, setStart] = useState(startDays[0] ?? info.minStart);
  // الامتحانات اللي «يمكن حذفه» وحذفها من هسه
  const [drop, setDrop] = useState<number[]>([]);
  const [pace, setPace] = useState<Pace | null>(null);
  // كم امتحان بالأسبوع
  const [k, setK] = useState(0);
  const [days, setDays] = useState<number[]>((old?.weekdays ?? []).filter((d) => allowed.includes(d)));
  // كل يوم إله وقته: الطالب يگدر يمتحن الأحد ب8 والثلاثاء ب4
  const [perDay, setPerDayTimes] = useState<Record<string, string[]>>(() => old?.times ?? (old ? Object.fromEntries((old.weekdays ?? []).map((d) => [String(d), [`${String(old.hour).padStart(2, "0")}:00`]])) : {}));
  const [shown, setShown] = useState<Preview | null>(null);
  // 📅 «شوكت تريد تخلص؟»: اليوم اللي اختاره، وجواب السيرفر عليه
  const [wishDay, setWishDay] = useState("");
  const [wishMsg, setWishMsg] = useState("");
  // ⬆️ كل خطوة تصعد لبدايتها، والجدول بتواريخه يطلع گدامه أول ما ينحسب
  const top = useRef<HTMLDivElement>(null), shownAt = useRef<HTMLDivElement>(null), first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } top.current?.scrollIntoView({ block: "start" }); }, [step]);
  useEffect(() => { if (shown) shownAt.current?.scrollIntoView({ block: "start" }); }, [shown]);
  // عطلته: تبدي بعطلة نصف السنة مال الإدارة (أو اللي اختارها قبل)، ويغيرها أو يحذفها
  const adminHol = info.holiday ? { from: info.holiday.start, to: addDays(info.holiday.start, info.holiday.days - 1) } : { from: "", to: "" };
  const [holFrom] = useState(old?.hol ? old.hol.from : adminHol.from);
  const [holTo] = useState(old?.hol ? old.hol.to : adminHol.to);
  const timesOf = (d: number) => (perDay[String(d)] ?? []).filter(Boolean);
  const ordered = [...days].sort((a, b) => allowed.indexOf(a) - allowed.indexOf(b));
  const times = Object.fromEntries(days.map((d) => [String(d), timesOf(d)]));
  const total = days.reduce((t, d) => t + timesOf(d).length, 0);
  const form = { start, weekdays: days, times, holFrom, holTo, drop, pack: true };
  // تغيير البداية أو العطلة أو الحذف يغير حساب «شوكت تخلص»، فينحسب من جديد
  const base = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPace(null); setShown(null); };
  const change = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setShown(null); };
  const holOk = (!holFrom && !holTo) || (!!holFrom && !!holTo && holTo >= holFrom);
  const list = info.toPlan ?? [];
  const left = list.filter((x) => !drop.includes(x.exam)).length;
  const chosen = pace?.options.find((o) => o.k === k);
  async function toPace() {
    const r = await call({ action: "pace", start, holFrom, holTo, drop });
    if (!r?.pace) return;
    setPace(r.pace);
    // اللي كان مرتب جدوله قبل يبقى على عدده إذا بعده من الاختيارات
    const free = r.pace.options.filter((o) => !o.late);
    if (!free.some((o) => o.k === k)) setK(free.some((o) => o.k === total) ? total : 0);
    setWishDay(""); setWishMsg("");
    setStep(3);
  }
  // يختار يوم النهاية: السيرفر يگله إذا بيه امتحان بمكانه، ويختارله كم امتحان بالأسبوع
  async function wish(day: string) {
    setWishDay(day); setWishMsg(""); setShown(null);
    if (!day) return;
    const r = await call({ action: "pace", start, holFrom, holTo, drop, wish: day });
    if (!r?.pace) return;
    setPace(r.pace);
    const w = r.pace.wish;
    if (w?.k) { setK(w.k); setWishMsg(""); } else { setK(0); setWishMsg(w?.msg ?? ""); }
  }
  // اختيار وقت الامتحان رقم n يمسح اللي بعده إذا صار قبله
  const pick = (l: string[], n: number, t: string) => { const out = l.slice(0, n); if (t) out[n] = t; return out; };
  const Picks = ({ list: l, options, set }: { list: string[]; options: string[]; set: (l: string[]) => void }) => (
    <>
      {Array.from({ length: slotsPerDay }, (_, n) => n).filter((n) => n === 0 || (l[n - 1] && options.some((t) => t > l[n - 1]))).map((n) => (
        <div key={n}>
          <label>{n === 0 ? "وقت الامتحان" : `وقت امتحان ${["", "ثاني", "ثالث"][n]} بنفس اليوم (إذا تريد)`}</label>
          <select value={l[n] ?? ""} onChange={(e) => change(set)(pick(l, n, e.target.value))}>
            <option value="">{n === 0 ? "اختار الوقت" : "ما أريد"}</option>
            {options.filter((t) => n === 0 || t > l[n - 1]).map((t) => <option key={t} value={t}>{ampm(t)}</option>)}
          </select>
        </div>
      ))}
    </>
  );
  const Back = ({ to }: { to: number }) => <button type="button" className="exbtn" onClick={() => { haptic(); setShown(null); setStep(to); }}>⬅️ رجوع</button>;
  return (
    <div className="card" ref={top} style={{ scrollMarginTop: 8 }}>
      <h2>🗓 {old ? "رتب جدولك من جديد" : "رتب جدول امتحاناتك"}</h2>
      <div className="form">
        <div className="pcsteps">{[1, 2, 3, 4].map((n) => <span key={n} className={n === step ? "on" : n < step ? "done" : ""}>{n}</span>)}</div>

        {step === 1 && (
          <>
            <div className="warn locked"><b>الخطوة 1: شوكت تبدي؟</b>{old && <> اشتريت فصل جديد، فنرتب امتحاناتك الباقية من جديد.</>}</div>
            <label>{startDays.length ? "تبدي من يوم (تواريخ امتحانات مركزك الجاية)" : "تبدي من تاريخ"}</label>
            {startDays.length ? (
              <select aria-label="تبدي من يوم" value={start} onChange={(e) => base(setStart)(e.target.value)}>
                {startDays.map((d) => <option key={d} value={d}>{prettyDay(d)}</option>)}
              </select>
            ) : <DateInput label="تبدي من تاريخ" min={info.minStart} value={start} onChange={base(setStart)} />}
            {!!startDays.length && <div className="hint">🏫 {info.place} يمتحن أيام {info.days.map((d) => d.name).join(" و")}، فتختار من تواريخها.</div>}
            {/* 🏖 عطلة نصف السنة ثابتة، الطالب يشوفها بس (طلب قصي العميري 2026-12-07) */}
            {holFrom && holTo && <div className="warn locked adtop">🏖 <b>عطلة نصف السنة: من {prettyDay(holFrom)} إلى {prettyDay(holTo)}</b><br />هاي الأيام ما بيها امتحانات، ونحسبها وحدنا بجدولك.</div>}
            <button type="button" className="btn agbtn adtop" disabled={!start || !holOk} onClick={() => { haptic(); setStep(2); }}>التالي: شوف امتحاناتك</button>
          </>
        )}

        {step === 2 && (
          <>
            <div className="warn locked"><b>الخطوة 2: هاي امتحاناتك بالترتيب.</b> عندك <b>{countWord(left)}</b>.{list.some((x) => x.skip) && <> الامتحان المكتوب جنبه «مو إجباري» تگدر تحذفه من جدولك.</>}</div>
            {/* التواريخ ما تنعرف قبل ما يختار شوكت يخلص وأيامه (طلبه 2026-12-04: «طلع لي الجدول بدون تواريخ، شلون راح أعرف؟») */}
            <div className="hint">📅 تاريخ ووقت كل امتحان يطلعلك بآخر خطوة، بعد ما تختار شوكت تخلص وأيامك.</div>
            <table className="extable"><tbody>
              {list.map((x, n) => {
                const gone = drop.includes(x.exam);
                return (
                  <Fragment key={x.exam}>
                    {(n === 0 || list[n - 1].chapter !== x.chapter) && <tr className="lcrow"><td colSpan={2}><b>📚 {x.chapter}</b></td></tr>}
                    <tr className={gone ? "mxlocked" : ""}>
                      <td>{gone ? <s>{x.title}</s> : x.title}{x.skip && <span className="pctag">{gone ? "🗑 محذوف" : "مو إجباري"}</span>}</td>
                      <td className="p">{x.skip && (gone
                        ? <button type="button" className="exbtn" onClick={() => base(setDrop)(drop.filter((y) => y !== x.exam))}>↩️ رجعه</button>
                        : <button type="button" className="exbtn" onClick={() => base(setDrop)([...new Set([...drop, x.exam])])}>🗑 احذفه</button>)}</td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody></table>
            <div className="atrow adtop">
              <Back to={1} />
              <button type="button" className="btn agbtn" disabled={busy || !left} onClick={() => void toPace()}>{busy ? "جاري الحساب..." : "التالي: شوكت تريد تخلص؟"}</button>
            </div>
          </>
        )}

        {step === 3 && pace && (
          <>
            <div className="warn locked"><b>الخطوة 3: شوكت تريد تخلص؟</b> عندك <b>{countWord(pace.n)}</b>.
              {pace.genEnd && <> 🏫 {pace.place} يخلص هاي الامتحانات يوم <b>{prettyDay(pace.genEnd)}</b>، فلازم تخلص وياهم أو قبلهم.</>}</div>
            {!pace.options.length && <div className="hint exbad">ماكو أيام تكفي للامتحانات. راجع الإدارة.</div>}
            {!!pace.options.length && (
              <>
                <label>أريد أخلص يوم</label>
                <DateInput label="أريد أخلص يوم" min={start} value={wishDay} placeholder="اختار يوم النهاية" onChange={(d) => void wish(d)} />
                {wishMsg && <div className="hint exbad">⚠️ {wishMsg}</div>}
                {wishDay && !wishMsg && chosen && <div className="hint">✅ حتى تخلص بهذا اليوم تمتحن <b>{countWord(chosen.k)} بالأسبوع</b>، وتخلص تقريباً يوم <b>{prettyDay(chosen.end)}</b>.</div>}
                <label>لو اختار كم امتحان بالأسبوع (كل اختيار مكتوب جواه شوكت تخلص)</label>
              </>
            )}
            {pace.options.map((o) => (
              <button type="button" key={o.k} disabled={!!o.late} style={o.late ? { opacity: 0.5 } : undefined} className={`pcopt ${k === o.k ? "on" : ""}`} onClick={() => { haptic(); setWishDay(""); setWishMsg(""); change(setK)(o.k); }}>
                <b>{k === o.k ? "✅ " : ""}{countWord(o.k)} بالأسبوع</b>
                <span>تخلص {pace.chapters.join(" و")} تقريباً يوم <b>{prettyDay(o.end)}</b></span>
                {o.late && <span>⛔ ما يصير: تخلص بعد {pace.place}.</span>}
                {!o.late && o.all && <span>وإذا كملت هيج واشتريت {pace.later.join(" و")}، تخلص المنهج كله تقريباً يوم <b>{prettyDay(o.all)}</b></span>}
              </button>
            ))}
            <div className="atrow adtop">
              <Back to={2} />
              <button type="button" className="btn agbtn" disabled={!chosen} onClick={() => { haptic(); setStep(4); }}>التالي: الأيام والأوقات</button>
            </div>
          </>
        )}

        {step === 4 && (
          <>
            <div className="warn locked"><b>الخطوة 4: اختار أيامك ووقت كل يوم.</b> اخترت {countWord(k)} بالأسبوع، فلازم تختار <b>{k}</b> أوقات بالأسبوع. اخترت <b>{total}</b> من <b>{k}</b>.{info.perDay > 1 && <> تگدر تخلي امتحانين بنفس اليوم.</>}</div>
            <label>أيام الامتحان بالأسبوع{center ? " (أيام مركزك)" : ""}</label>
            <div className="seg wrap2">
              {allowed.map((d) => (
                <button type="button" key={d} className={days.includes(d) ? "on" : ""} onClick={() => { haptic(); change(setDays)(days.includes(d) ? days.filter((x) => x !== d) : [...days, d]); }}>{nameOf(d)}</button>
              ))}
              {/* اليوم اللي حجبته الإدارة يطلع مطفي، حتى الطالب يعرف ليش */}
              {!center && info.week.filter((w) => (info.offDays ?? []).includes(w.i)).map((w) => <button type="button" key={w.i} disabled style={{ opacity: 0.45 }}>🚫 {w.name}</button>)}
            </div>
            {!center && !!(info.offDays ?? []).length && <div className="hint">🚫 {info.week.filter((w) => (info.offDays ?? []).includes(w.i)).map((w) => w.name).join("، ")}: لا يوجد امتحانات في هذا اليوم.</div>}
            {ordered.map((d) => (
              <div key={d} className="adsale">
                <b>📅 يوم {nameOf(d)}</b>
                <Picks list={perDay[String(d)] ?? []} options={slotsOf(d)} set={(l) => setPerDayTimes({ ...perDay, [String(d)]: l })} />
              </div>
            ))}
            {info.perDay > 1 && <div className="hint">الامتحان الثاني بنفس اليوم لازم يكون بعد نهاية الأول بـ {info.gap} دقيقة على الأقل.</div>}
            {total > k && <div className="hint exbad">اخترت {total} أوقات، وإنت تريد {countWord(k)} بالأسبوع. احذف يوم أو وقت، أو ارجع وغير العدد.</div>}
            {total < k && total > 0 && <div className="hint">باقي {k - total}: اختار يوم ثاني، أو وقت ثاني بنفس اليوم.</div>}
            {!shown && (
              <div className="atrow adtop">
                <Back to={3} />
                <button type="button" className="btn agbtn" disabled={busy || total !== k || days.some((d) => !timesOf(d).length)} onClick={async () => { const r = await call({ action: "preview", ...form }); if (r?.preview) setShown(r.preview); }}>{busy ? "جاري الحساب..." : "شوف جدولي"}</button>
              </div>
            )}
            {shown && (
              <>
                <div className="warn locked adtop" ref={shownAt} style={{ scrollMarginTop: 8 }}>📊 {countWord(shown.items.length)}، {countWord(k)} بالأسبوع. آخر امتحان يوم <b>{prettyDay(shown.items[shown.items.length - 1].at.slice(0, 10))}</b>.</div>
                <table className="extable"><tbody>{shown.items.map((i) => <tr key={i.title + i.at}><td>{i.title}{i.skip && <span className="pctag">مو إجباري</span>}</td><td className="adphone">{prettyAt(i.at)}</td></tr>)}</tbody></table>
                <div className="rgalert adtop">⚠️ بعد التثبيت، تگدر تغير وقت أي امتحان لحد اليوم اللي قبله (🕐 غير الوقت). غير هذا يكون عن طريق الإدارة.</div>
                <div className="atrow adtop">
                  <Back to={3} />
                  <button type="button" className="btn agbtn" disabled={busy} onClick={() => void call({ action: "confirm", ...form })}>✅ ثبت جدولي</button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** 🏫 الجدول الخاص للحضوري (اتفاق 2026-12-04): خطوتين. الأولى يوم البداية من تواريخ مركزه ووقته المعتاد لكل يوم (وعطلته: يقصّرها بس).
 *  الثانية جدول بعمودين: يمين تواريخ مركزه لآخرها، يسار امتحان كل يوم. إحنا نمليه بالترتيب، وهو يسرّع بـ«⬆️ صعّده لهذا اليوم بهذا اليوم».
 *  ماكو يوم فارغ، والترتيب ثابت، ولازم يخلص ويا مركزه أو قبله */
type TRow = { day?: string; exams?: { exam: number; title: string; at: string; skip?: boolean; extra?: boolean }[]; add?: string[]; late?: boolean; block?: "hol" | "closed"; from?: string; to?: string };
type Table = { rows: TRow[]; end: string; genEnd: string; over: boolean; canConfirm: boolean; n: number; extra: Record<string, string[]>; dropped: { exam: number; title: string }[] };
function CenterBuild({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const startDays = info.startDays ?? [];
  const mid = info.placeHol ?? null, shut = info.placeClosed ?? null;
  const [step, setStep] = useState(1);
  const [start, setStart] = useState(startDays[0] ?? "");
  // وقته المعتاد لكل يوم من أيام مركزه: أول وقت بيه مكان
  const [usual, setUsual] = useState<Record<string, string>>(() => Object.fromEntries(info.days.map((d) => [String(d.d), (d.times.find((x) => !x.full) ?? d.times[0])?.t ?? ""])));
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [drop, setDrop] = useState<number[]>([]);
  const [holFrom] = useState(mid?.from ?? "");
  const [holTo] = useState(mid?.to ?? "");
  const [tb, setTb] = useState<Table | null>(null);
  const top = useRef<HTMLDivElement>(null), first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } top.current?.scrollIntoView({ block: "start" }); }, [step]);
  const holBad = !!mid && ((!!holFrom || !!holTo) && (!holFrom || !holTo || holTo < holFrom || holFrom < mid.from || holTo > mid.to));
  const ready = !!start && info.days.every((d) => usual[String(d.d)]) && !holBad;
  // كل تغيير ينحسب بالسيرفر، ويرجع الجدول بتواريخه
  async function load(x: { extra?: Record<string, string[]>; drop?: number[] } = {}) {
    const r = await call({ action: "table", start, usual, extra: x.extra ?? extra, drop: x.drop ?? drop, ...(mid ? { holFrom, holTo } : {}) });
    if (!r?.table) return false;
    const t = r.table as Table;
    setTb(t); setExtra(t.extra); if (x.drop) setDrop(x.drop);
    return true;
  }
  const form = () => ({ start, usual, extra, drop, ...(mid ? { holFrom, holTo } : {}) });
  const nth = ["", "ثاني", "ثالث"];
  // الامتحان اللي جوه آخر امتحان بهذا اليوم: هو اللي يصعد إذا الطالب ضاف وقت ثاني
  type TbRow = Table["rows"][number];
  const flat = (tb?.rows ?? []).flatMap((r) => (r.block ? [] : r.exams ?? []));
  const nextOf = (r: TbRow) => { const last = r.exams?.[r.exams.length - 1]; const k = last ? flat.findIndex((x) => x.exam === last.exam) : -1; return k >= 0 ? flat[k + 1] : undefined; };
  return (
    <div className="card" ref={top} style={{ scrollMarginTop: 8 }}>
      <h2>🗓 {info.schedule ? "رتب جدولك من جديد" : "رتب جدول امتحاناتك"}</h2>
      <div className="form">
        <div className="pcsteps">{[1, 2].map((n) => <span key={n} className={n === step ? "on" : n < step ? "done" : ""}>{n}</span>)}</div>

        {step === 1 && (
          <>
            <div className="warn locked"><b>الخطوة 1: شوكت تبدي، وبيا وقت؟</b> 🏫 {info.place} يمتحن أيام {info.days.map((d) => d.name).join(" و")}.</div>
            <label>تبدي من يوم (تواريخ امتحانات مركزك الجاية)</label>
            <select aria-label="تبدي من يوم" value={start} onChange={(e) => { setStart(e.target.value); setExtra({}); setTb(null); }}>
              {startDays.map((d) => <option key={d} value={d}>{prettyDay(d)}</option>)}
            </select>
            {info.days.map((d) => (
              <div key={d.d}>
                <label>وقتك يوم {d.name}</label>
                <select aria-label={`وقتك يوم ${d.name}`} value={usual[String(d.d)] ?? ""} onChange={(e) => { setUsual({ ...usual, [String(d.d)]: e.target.value }); setExtra({}); setTb(null); }}>
                  {d.times.map((x) => <option key={x.t} value={x.t} disabled={!!x.full}>{ampm(x.t)}{x.full ? " (ممتلي)" : ""}</option>)}
                </select>
              </div>
            ))}
            <div className="hint">هذا وقتك بكل امتحان بذاك اليوم. وإذا تريد تسرّع، بالخطوة الجاية تصعّد امتحان لليوم اللي قبله (يصير امتحانين بنفس اليوم) وتختار وقته.</div>
            {/* 🏖 عطلة مركزه ثابتة، يشوفها بس (طلب قصي العميري 2026-12-07) */}
            {mid && <div className="warn locked adtop">🏖 <b>عطلة نصف السنة: من {prettyDay(mid.from)} إلى {prettyDay(mid.to)}</b><br />هاي الأيام ما بيها امتحانات، ونحسبها وحدنا بجدولك.</div>}
            {shut && <div className="hint">🔒 من {prettyDay(shut.from)} إلى {prettyDay(shut.to)} المركز مسدود، فما بيه امتحانات.</div>}
            <button type="button" className="btn agbtn adtop" disabled={busy || !ready} onClick={async () => { haptic(); if (await load()) setStep(2); }}>{busy ? "جاري الحساب..." : "التالي: شوف جدولك بتواريخه"}</button>
          </>
        )}

        {step === 2 && tb && (
          <>
            <div className="warn locked"><b>الخطوة 2: هذا جدولك.</b> عندك <b>{countWord(tb.n)}</b>، واحد بكل يوم من أيام مركزك بالترتيب. تريد تخلص أبكر؟ جوه كل يوم مكتوب اسم الامتحان اللي وراه: دوس <b>«⬆️ صعّده لهذا اليوم»</b> واختار وقته، فيصير عندك امتحانين بذاك اليوم، وكل اللي وراه يصعد.</div>
            <div className="hint">ما يصير تعوف يوم من أيام مركزك بلا امتحان، وترتيب الامتحانات ما يتغير.</div>
            {/* بطاقات بألوان التطبيق (كحلي وذهبي) مثل صفحة الامتحانات بيه، بدل الجدول الأبيض (طلبه 2026-12-05) */}
            <div className="ctlist">
              {tb.rows.map((r, n) => r.block ? (
                <div key={`b${n}`} className="ctpill"><b>{r.block === "hol" ? "🏖 عطلة" : "🔒 المركز مسدود"}</b> من {prettyDay(r.from ?? "")} إلى {prettyDay(r.to ?? "")}<br />ماكو امتحانات</div>
              ) : (
                <div key={r.day} className={"ctcard" + (r.late ? " late" : "") + (!r.exams?.length ? " empty" : "")}>
                  {!r.exams?.length && (
                    <div className="ctex">
                      <span className="ctico">✅</span>
                      <div className="ctbody"><b>خلصت امتحاناتك قبل هذا اليوم</b><div className="ctwhen">📅 {prettyDay(r.day ?? "")}</div></div>
                    </div>
                  )}
                  {r.exams?.map((e) => (
                    <div key={e.exam} className="ctex">
                      <span className="ctico">📝</span>
                      <div className="ctbody">
                        <b>{e.title}</b>
                        <div className="ctwhen">📅 {prettyDay(r.day ?? "")} – {ampm(e.at.slice(11))}</div>
                        <div className="ctchips">
                          <span className="ctchip">حضوري</span>
                          {e.extra && <span className="ctchip">⬆️ صعد لهذا اليوم</span>}
                          {e.skip && <span className="ctchip">مو إجباري</span>}
                          {e.extra && <button type="button" className="ctchip ctbtn" disabled={busy} aria-label={`رجّع ${e.title} ليومه`} onClick={() => { const day = r.day ?? "", t = e.at.slice(11); void load({ extra: { ...extra, [day]: (extra[day] ?? []).filter((x) => x !== t) } }); }}>⬇️ رجّعه ليومه</button>}
                          {e.skip && <button type="button" className="ctchip ctbtn" disabled={busy} onClick={() => void load({ drop: [...new Set([...drop, e.exam])] })}>🗑 احذفه</button>}
                        </div>
                      </div>
                    </div>
                  ))}
                  {r.late && <div className="ctlate">⛔ هذا اليوم بعد آخر يوم لمركزك.</div>}
                  {/* ⬆️ يگول للطالب اسم الامتحان اللي جوه وراح يصعد لهذا اليوم (طلبه 2026-12-05: «يدري إن الجوه راح يصعد فوگ») */}
                  {!!r.add?.length && nextOf(r) && (
                    <div className="ctupbox">
                      <div className="ctup">⬆️ تريد تصعّد <b>«{nextOf(r)!.title}»</b> لهذا اليوم؟ يصير امتحانك ال{nth[r.exams?.length ?? 1] ?? "زايد"} بيه، وكل اللي وراه يصعد وياه.</div>
                      <select className="ctadd" aria-label={`امتحان ${nth[r.exams?.length ?? 1] ?? "زايد"} يوم ${prettyDay(r.day ?? "")}`} value="" disabled={busy} onChange={(e) => { const day = r.day ?? "", t = e.target.value; if (t) { haptic(); void load({ extra: { ...extra, [day]: [...(extra[day] ?? []), t].sort() } }); } }}>
                        <option value="">⬆️ صعّده لهذا اليوم: اختار وقته</option>
                        {r.add.map((t) => <option key={t} value={t}>الساعة {ampm(t)}</option>)}
                      </select>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {!!tb.dropped.length && <div className="hint">🗑 محذوف: {tb.dropped.map((x) => <span key={x.exam}>{x.title} <button type="button" className="exbtn" disabled={busy} onClick={() => void load({ drop: drop.filter((y) => y !== x.exam) })}>↩️ رجعه</button> </span>)}</div>}
            <div className="warn locked adtop">📊 {countWord(tb.n)}. تخلص يوم <b>{prettyDay(tb.end)}</b>.{tb.genEnd && <> 🏫 {info.place} يخلصها يوم <b>{prettyDay(tb.genEnd)}</b>.</>}</div>
            {tb.over && <div className="hint exbad">⛔ تخلص بعد مركزك. {tb.canConfirm ? "ماكو يوم يشيل امتحان زايد، فيمشي هيج." : "صعّد امتحانات لبعض الأيام (⬆️) حتى تخلص وياهم أو قبلهم."}</div>}
            <div className="rgalert adtop">⚠️ بعد التثبيت، تگدر تغير وقت أي امتحان لحد اليوم اللي قبله (🕐 غير الوقت). غير هذا يكون عن طريق الإدارة.</div>
            <div className="atrow adtop">
              <button type="button" className="exbtn" onClick={() => { haptic(); setStep(1); }}>⬅️ رجوع</button>
              <button type="button" className="btn agbtn" disabled={busy || !tb.canConfirm} onClick={() => void call({ action: "tableConfirm", ...form() })}>✅ ثبت جدولي</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** طالب «ويا الطلاب» يغير وقت يوم من أيامه بنفسه: كل امتحاناته الجاية بذاك اليوم تمشي على الوقت الجديد.
 *  الوقت المكتمل ما ينختار، وإذا امتحانه الجاي بذاك اليوم بعده أقل من 24 ساعة يرفض */
function MyTimes({ info, busy, call }: { info: Info; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [day, setDay] = useState<number | null>(null);
  const [t, setT] = useState("");
  const picks = info.picks ?? {};
  if (!info.days.length || info.viewOnly) return null;
  return (
    <div className="card">
      <h2>🕐 أوقاتي</h2>
      <div className="exhint expad">تگدر تغير وقت أي يوم بنفسك، إذا بيه مكان، وبشرط امتحانك الجاي بذاك اليوم بعده أكثر من 24 ساعة.</div>
      <table className="extable"><tbody>
        {info.days.map((d) => (
          <tr key={d.d}>
            <td><b>{d.name}</b> {picks[String(d.d)] ? ampm(picks[String(d.d)]) : "—"}
              {day === d.d && (
                <div className="hint adtop">الوقت الجديد:
                  <div className="seg wrap2">
                    {d.times.filter((x) => x.t !== picks[String(d.d)]).map((x) => <button type="button" key={x.t} disabled={x.full} className={t === x.t ? "on" : ""} onClick={() => setT(x.t)}>{x.label}{x.full ? " · مكتمل" : ""}</button>)}
                  </div>
                  <div className="exline">
                    <button type="button" className="exbtn" disabled={busy || !t} onClick={() => void call({ action: "movePick", d: d.d, time: t }).then((r) => { if (r) { setDay(null); setT(""); } })}>💾 احفظ</button>
                    <button type="button" className="exbtn" onClick={() => { setDay(null); setT(""); }}>رجوع</button>
                  </div>
                </div>
              )}
            </td>
            <td className="p">{day !== d.d && d.times.length > 1 && <button type="button" className="exbtn" onClick={() => { setDay(d.d); setT(""); }}>🕐 غير</button>}</td>
          </tr>
        ))}
      </tbody></table>
    </div>
  );
}

/** طالب الجدول الخاص يغير وقت امتحان بنفس يومه، قبل 24 ساعة منه */
function MoveTime({ info, item, busy, cmd }: { info: Info; item: Item; busy: boolean; cmd: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [t, setT] = useState("");
  const day = String(item.at).slice(0, 10), cur = String(item.at).slice(11, 16);
  const wd = (new Date(`${day}T12:00:00`).getDay() + 6) % 7;
  const options = (info.inPerson ? info.days.find((x) => x.d === wd)?.times.filter((x) => !x.full).map((x) => x.t) ?? [] : info.hours.map((h) => `${String(h).padStart(2, "0")}:00`)).filter((x) => x !== cur);
  if (!options.length) return null;
  if (!open) return <button type="button" className="exbtn adtop" onClick={() => setOpen(true)}>🕐 غير الوقت</button>;
  return (
    <div className="hint adtop">نفس اليوم ({prettyDay(day)})، بس بوقت ثاني:
      <select value={t} onChange={(e) => setT(e.target.value)}>
        <option value="">اختار الوقت</option>
        {options.map((x) => <option key={x} value={x}>{ampm(x)}</option>)}
      </select>
      <div className="exline">
        <button type="button" className="exbtn" disabled={busy || !t} onClick={() => void cmd({ action: "moveTime", item: item.id, time: t }).then((r) => { if (r) { setOpen(false); setT(""); } })}>💾 احفظ الوقت</button>
        <button type="button" className="exbtn" onClick={() => setOpen(false)}>رجوع</button>
      </div>
    </div>
  );
}

/** عطلة بالجدول. الطالب الخاص يگدر يلغيها فيتقدم جدوله */
function HolRow({ h, busy, off, keep }: { h: Hol; busy: boolean; off: (ids: number[]) => Promise<unknown>; keep: (ids: number[]) => Promise<unknown> }) {
  return (
    <tr className="lcrow mxholrow">
      <td>🏖 <b>عطلة{h.reason ? `: ${h.reason}` : ""}</b><small className="pdmode">{h.from === h.to ? prettyDay(h.from) : `من ${prettyDay(h.from)} إلى ${prettyDay(h.to)}`}{h.title ? ` · قبل ${h.title}` : ""}</small>
        {h.cancel && <div className="hint">تريد العطلة؟ 🗑 يحذفها ويصعد جدولك.</div>}
        {h.kept && <small className="pdmode">✅ خليتها</small>}
      </td>
      <td className="p">
        {h.cancel && <>
          <button type="button" className="exbtn" disabled={busy} onClick={() => void keep(h.ids)}>✅ خليها</button>
          <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void off(h.ids)}>🗑 احذفها</button>
        </>}
      </td>
    </tr>
  );
}

/** الحضوري يختار يمتحن بالآيباد: الحساب كله لازم يكون على الآيباد (جهاز واحد) */
function IpadChoice({ on, phone, busy, call }: { on: boolean; phone: boolean; busy: boolean; call: (b: Record<string, unknown>) => Promise<Info | null> }) {
  const [sure, setSure] = useState(false);
  return (
    <div className="card expad">
      {/* 📱 جدوله خاص وما مختار آيباد: كأنه إلكتروني بس بالمركز (طلبه 2026-12-05) */}
      {phone && <div className="exhint atok" style={{ marginBottom: 10 }}>📱 <b>امتحانك بالمركز بتلفونك:</b> ما تنطبعلك ورقة. تجي لمركزك، ومن يسجلون حضورك تنفتح أسئلتك بتلفونك وحدها والوقت يبدي. تحل على ورقتك وتصور أجوبتك وتدزها. قبل تسجيل حضورك الأسئلة مقفولة.</div>}
      <div className="exlabel">📱 تمتحن بالآيباد؟</div>
      {on ? (
        <>
          <div className="exhint atok">✅ إنت تمتحن بالآيباد. بالمركز ما تنطبعلك ورقة، ومن يسجلون حضورك تنفتح أسئلتك بالآيباد وحدها، وتجاوب بالقلم.</div>
          <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void call({ action: "ipadExam", on: false })}>📄 رجعني أمتحن بلا آيباد</button>
        </>
      ) : sure ? (
        <>
          <div className="exhint exbad">⚠️ حسابك يشتغل على جهاز واحد بس. إذا تمتحن بالآيباد، لازم تفتح البوت كله من الآيباد (مو من الموبايل)، وتجيبه وياك للمركز مشحون.</div>
          <div className="exline adtop">
            <button type="button" className="btn" disabled={busy} onClick={() => void call({ action: "ipadExam", on: true })}>✅ إي، أمتحن بالآيباد</button>
            <button type="button" className="exbtn" onClick={() => setSure(false)}>رجوع</button>
          </div>
        </>
      ) : (
        <>
          <div className="exhint">{phone ? "إذا تجيب آيباد وياك للمركز، تگدر تجاوب بالقلم عليه بدال التصوير بالتلفون." : "إذا تجيب آيباد وياك للمركز، تگدر تجاوب بالقلم عليه بدال الورقة. الأسئلة تنفتح بس من يسجلون حضورك بالمركز."}</div>
          <button type="button" className="exbtn adtop" disabled={busy} onClick={() => setSure(true)}>📱 أمتحن بالآيباد</button>
        </>
      )}
    </div>
  );
}

/** ⏳ عداد «بعد له» جوه موعد كل امتحان جاي: يعد ثانية ثانية، ومن يوصل صفر الصفحة تتحدث وحدها حتى ينفتح الامتحان */
function Left({ at, skew, onZero }: { at: string; skew: number; onZero: () => void }) {
  const [, setTick] = useState(0);
  const fired = useRef(false);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  const p = leftParts(at, Date.now() + skew);
  const over = !p;
  useEffect(() => {
    if (!over || fired.current) return;
    fired.current = true;
    const t = setTimeout(onZero, 1500);
    return () => clearTimeout(t);
  }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return null;
  const x = leftText(p);
  return <div className="mxleft">⏳ بعد له <b>{x.big}</b><span>{x.small}</span></div>;
}

/** ⏰ نغمة منبه الامتحان (طلبه 2026-12-05): الطالب الإلكتروني يسمع النغمات ويختار وحدة.
 *  النغمة اللي مخليها قصي العميري عليها مستطيل ذهبي، ويگدر يختار غيرها. اللي بعده ما اختار تنفتحله القائمة وحدها */
type ToneRow = { id: string; name: string; url: string };
function ToneCard() {
  const [d, setD] = useState<{ tones: ToneRow[]; tone: string; def: string; picked: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const api = async (body: Record<string, unknown>) => {
    try {
      const r = await fetch("/api/alarm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ t: new URLSearchParams(location.search).get("t") ?? "", ...body }) });
      if (!r.ok) return null;
      const j = await r.json(); setD(j); return j as { picked: boolean };
    } catch { return null; }
  };
  const stop = () => { const a = audio.current; audio.current = null; if (a) { a.pause(); a.currentTime = 0; } setPlaying(""); };
  useEffect(() => { void api({ action: "state" }).then((j) => { if (j && !j.picked) setOpen(true); }); return stop; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const play = (t: ToneRow) => {
    const same = playing === t.id;
    stop();
    if (same) return;
    try { const a = new Audio(t.url); audio.current = a; a.onended = () => { if (audio.current === a) stop(); }; setPlaying(t.id); void a.play().catch(() => { if (audio.current === a) stop(); }); } catch { /* ما يشتغل الصوت */ }
  };
  if (!d || !d.tones.length) return null;
  const mine = d.tones.find((t) => t.id === d.tone);
  return (
    <div className="card mxtone">
      <h2>⏰ منبه امتحاناتك</h2>
      <div className="expad">
        {!open ? (
          <div className="mxtonenow"><span>يرن بوقت كل امتحان بنغمة <b>{mine?.name ?? ""}</b></span><button type="button" className="exbtn" onClick={() => { haptic(); setOpen(true); }}>🎵 غيّر النغمة</button></div>
        ) : (
          <>
            <div className="exhint">تلفونك يرن وحده بوقت كل امتحان. دوس ▶ تسمع النغمة، ودوس اسمها تختارها. اللي عليها المستطيل الذهبي هي نغمة قصي العميري، وتگدر تختار غيرها.</div>
            {d.tones.map((t) => (
              <div key={t.id} className={"mxtonerow" + (t.id === d.def ? " def" : "") + (t.id === d.tone ? " on" : "")}>
                <button type="button" className="mxtoneplay" aria-label={playing === t.id ? "سكت" : "اسمع"} onClick={() => play(t)}>{playing === t.id ? "⏹" : "▶"}</button>
                <button type="button" className="mxtonename" onClick={() => { haptic(); void api({ action: "tone", tone: t.id }); }}>{t.name}{t.id === d.def && <small>⭐ نغمة قصي العميري</small>}</button>
                {t.id === d.tone && <span className="mxtoneok">✓ نغمتك</span>}
              </div>
            ))}
            {d.picked && <button type="button" className="btn agbtn adtop" onClick={() => { stop(); setOpen(false); }}>✅ تمام</button>}
          </>
        )}
      </div>
    </div>
  );
}

function List({ info, busy, enter, opt, paper, file, off, cmd }: { info: Info; busy: boolean; enter: (id: number) => void; opt: (exam: number) => void; paper: (id: number) => void; file: (name: string) => Promise<unknown>; off: (ids: number[]) => Promise<unknown>; cmd: (b: Record<string, unknown>) => Promise<unknown> }) {
  // العطلة تطلع قبل أول امتحان بعدها
  // عطلة نصف السنة سطر بين الامتحانات ويا العطل الثانية
  const hols: Hol[] = [...info.holidays, ...(info.midHol ? [{ id: 0, ids: [], title: "", cancel: false, ...info.midHol }] : [])].sort((a, b) => a.from.localeCompare(b.from));
  const holAt = (i: number) => hols.filter((h) => info.items.findIndex((x) => String(x.at).slice(0, 10) >= h.from) === i);
  const holLast = hols.filter((h) => !info.items.some((x) => String(x.at).slice(0, 10) >= h.from));
  // وين وصل الطالب: الامتحان المفتوح هسه، وإذا ماكو فآخر امتحان امتحنه (طلب الأستاذ 2026-11-22)، وإذا ماكو فالجاي.
  // الزر فوق الجدول ينزله عليه (ويا محاضراته اللي قبله)، والصفحة تنزل عليه وحدها أول ما تنفتح
  const now = info.items.find((i) => i.state === "open") ?? [...info.items].reverse().find((i) => i.state === "done") ?? info.items.find((i) => i.state === "locked" || i.state === "center");
  // ⏳ العداد يمشي على ساعة السيرفر، مو ساعة التلفون (لو ساعته غلط العداد يبقى صح)
  const skew = useMemo(() => (info.nowMs ? info.nowMs - Date.now() : 0), [info.nowMs]);
  const scrolled = useRef(false);
  useEffect(() => {
    if (scrolled.current || !now) return;
    scrolled.current = true;
    requestAnimationFrame(() => document.getElementById("mx-now")?.scrollIntoView({ block: "center" }));
  }, [now]);
  return (
    <div className="card">
      <h2>🗓 جدول امتحاناتك</h2>
      <div className="who adnopad expad adtop">{info.place} · {info.mode === "general" ? "ويا الطلاب" : "جدول خاص"}</div>
      {/* 🏫 عنوان مركزه وتواصله */}
      {info.centerInfo && <div className="expad exhint">
        {info.centerInfo.address && <div>📍 {info.centerInfo.address}</div>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {info.centerInfo.phone && <a href={`tel:${info.centerInfo.phone}`}>📞 {info.centerInfo.phone}</a>}
          {info.centerInfo.whatsapp && <a href={`https://wa.me/${info.centerInfo.whatsapp.replace(/^0/, "964").replace(/^\+/, "")}`} target="_blank" rel="noreferrer">💬 واتساب</a>}
          {info.centerInfo.telegram && <a href={`https://t.me/${info.centerInfo.telegram}`} target="_blank" rel="noreferrer">✈️ تليگرام</a>}
        </div>
      </div>}
      {now && <div className="expad"><button type="button" className="btn agbtn" onClick={() => document.getElementById("mx-now")?.scrollIntoView({ behavior: "smooth", block: "start" })}>📍 وين وصلت؟</button></div>}
      <table className="extable"><tbody>
        {info.items.map((i, n) => (
          <Fragment key={i.id}>
          {holAt(n).map((h) => <HolRow key={h.id} h={h} busy={busy} off={off} keep={(ids) => cmd({ action: "holidayKeep", holidays: ids })} />)}
          {(i.lectures ?? []).map((l, k) => (
            <tr key={l} className={"lcrow" + (i.id === now?.id ? " mxnow" : "")} id={i.id === now?.id && k === 0 ? "mx-now" : undefined}>
              <td>{i.id === now?.id && k === 0 && <span className="adentag">📍 وصلت هنا</span>}<span className="mxkind mxlec">📺 محاضرة</span>{l}<small className="pdmode">{info.appLink ? "شوفها بالتطبيق قبل الامتحان" : "ادرسها قبل الامتحان"}</small></td>
              <td className="p">
                {info.appLink && !info.inExam && <button type="button" className="exbtn" onClick={() => openOutside(info.appLink)}>▶️ افتح</button>}
                {info.lectureFiles?.includes(l) && <button type="button" className="exbtn adtop" disabled={busy} onClick={() => void file(l)}>📄 الملف</button>}
              </td>
            </tr>
          ))}
          <tr className={`mxexamrow ${i.state === "open" ? "sel" : i.state === "notbought" ? "mxlocked" : ""}${i.id === now?.id ? " mxnow" : ""}`} id={i.id === now?.id && !(i.lectures ?? []).length ? "mx-now" : undefined}>
            <td>{i.id === now?.id && <span className="mxnext">⭐ امتحانك الجاي</span>}{i.phone && i.status === "waiting" && <span className="adentag">📱 جيب جهازك وياك</span>}{i.id === now?.id && !(i.lectures ?? []).length && <span className="adentag">📍 وصلت هنا</span>}<span className="mxkind mxexam">📝 امتحان</span><b>{i.optional ? "🧪 " : ""}{i.retake ? "🔁 " : ""}{i.title}</b>{i.optional && <span className="adentag">اختبر نفسك</span>}{i.retake && <span className="adentag">إعادة</span>}{i.total !== null && i.total !== undefined && <span className="adentag">{i.total} من 100</span>}{i.gwait && <span className="adentag">👨‍👧 الدرجة عند ولي أمرك</span>}<small className="pdmode">{i.chapter} · {i.minutes} دقيقة<br />{STATE[i.state]}{i.phone && i.state === "center" && <><br />📱 أسئلتك تنفتح بتلفونك من يسجلون حضورك</>}</small>
              {i.state === "open" && <button type="button" className="btn agbtn adtop" disabled={busy} onClick={() => enter(i.id)}>📝 ادخل الامتحان</button>}
              {i.skippable && (
                <div className="hint adtop">هذا الامتحان مو إجباري. تگدر تحذفه من جدولك، فيصعد جدولك:
                  <div className="exline"><button type="button" className="exbtn" disabled={busy} onClick={() => void cmd({ action: "keepExam", item: i.id })}>✅ خليه</button><button type="button" className="exbtn" disabled={busy} onClick={() => void cmd({ action: "skipExam", item: i.id })}>🗑 احذفه</button></div>
                </div>
              )}
              {i.turn === "online" && (
                <div className="hint adtop">هذا الامتحان تگدر تمتحنه إلكتروني من بيتك بدل المركز، بنفس موعده (قبل 24 ساعة منه):
                  <div className="exline"><button type="button" className="exbtn" disabled={busy} onClick={() => void cmd({ action: "goOnline", item: i.id })}>💻 حوله إلكتروني</button></div>
                </div>
              )}
              {i.turn === "center" && (
                <div className="hint adtop">💻 هذا الامتحان إلكتروني: تمتحنه من بيتك بنفس موعده.
                  <div className="exline"><button type="button" className="exbtn" disabled={busy} onClick={() => void cmd({ action: "goCenter", item: i.id })}>🏫 رجعه لمركزي</button></div>
                </div>
              )}
              {info.mode === "private" && !i.optional && i.status === "waiting" && String(i.at).slice(0, 10) > info.today && <MoveTime info={info} item={i} busy={busy} cmd={cmd} />}
              {info.mode === "slow" && !i.optional && !i.catchup && i.status === "waiting" && String(i.at).slice(0, 10) > info.today && <SlowMove info={info} item={i} busy={busy} cmd={cmd} />}
              {i.state === "done" && <button type="button" className="exbtn adtop" disabled={busy} onClick={() => paper(i.id)}>📂 ورقتي وتصحيحها</button>}
            </td>
            <td className="adphone">{prettyAt(i.at)}{(i.state === "locked" || i.state === "center") && <Left at={i.at} skew={skew} onZero={() => void cmd({ action: "info" })} />}</td>
          </tr>
          {/* 🧪 الاختياري سطر كامل بعرض الجدول جوه امتحانه الرسمي (العمود ضيق على التلفون) */}
          {!i.optional && !info.viewOnly && info.optional.some((o) => o.exam === i.exam) && <tr className={"mxoptrow" + (i.id === now?.id ? " mxnow" : "")}><td colSpan={2}><OptRow o={info.optional.find((o) => o.exam === i.exam)!} busy={busy} enter={opt} /></td></tr>}
          </Fragment>
        ))}
        {holLast.map((h) => <HolRow key={h.id} h={h} busy={busy} off={off} keep={(ids) => cmd({ action: "holidayKeep", holidays: ids })} />)}
      </tbody></table>
      {!info.inPerson && <div className="expad exhint adtop">تگدر تدخل الامتحان خلال {info.window} دقيقة من موعده. الامتحان اللي يفوت وقته ما يرجع.</div>}
    </div>
  );
}

/** 🧪 الامتحان الاختياري جوه امتحانه الرسمي بالجدول (طلبه 2026-12-05): ظاهر للكل، ينفتح بأي وقت قبل أو بعد الرسمي، وإلكتروني حتى للحضوري.
 *  أول دوسة تطلع التنبيه (مرة وحدة والوقت يبدي)، والثانية تدخله */
function OptRow({ o, busy, enter }: { o: { exam: number; title: string; minutes: number }; busy: boolean; enter: (exam: number) => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <div className="mxopt">
      <b>🧪 امتحان اختياري</b>
      <div>تگدر تمتحنه بأي وقت تريده قبل أو بعد الامتحان الرسمي، من تلفونك أو آيبادك. وأجوبتك تتصحح حال الامتحان الرسمي، بس ما تنحسب بالمعدل إلك.</div>
      {!ask ? <button type="button" className="exbtn adtop" disabled={busy} onClick={() => setAsk(true)}>🧪 امتحن الاختياري</button> : <>
        <div className="adtop">⚠️ مرة وحدة بس. أول ما تدخل يبدي وقته (<b>{o.minutes} دقيقة</b>) وما يتوقف إذا طلعت، ومن يخلص الوقت ينسد.</div>
        <div className="exline"><button type="button" className="exbtn" disabled={busy} onClick={() => enter(o.exam)}>✅ ابدي هسه</button><button type="button" className="exbtn" disabled={busy} onClick={() => setAsk(false)}>↩️ مو هسه</button></div>
      </>}
    </div>
  );
}

/** 🧪 الاختبار الذاتي اللي جاي من «مساري»: فوك الصفحة، ويا «ادخل» */
function SelfStart({ info, exam, busy, enter }: { info: Info; exam: number; busy: boolean; enter: (exam: number) => void }) {
  const o = info.optional.find((x) => x.exam === exam);
  if (!o) return <div className="card"><h2>🧪 اختبر نفسك</h2><div className="expad exhint">هذا الاختبار مو متاح هسه: يا امتحنته من قبل، يا امتحانه الرسمي مفتوح هسه.</div></div>;
  return (
    <div className="card" style={{ borderColor: "#F6C94A" }}>
      <h2>🧪 الامتحان الاختياري</h2>
      <div className="expad">
        <b>{o.title}</b>
        <div className="exhint adtop">تگدر تمتحنه قبل أو بعد الامتحان الرسمي. وأجوبتك تتصحح حال الامتحان الرسمي، بس ما تنحسب بالمعدل إلك.<br />⚠️ مرة وحدة بس. لمن تدخل يبدي وقته ({o.minutes} دقيقة)، وما يتوقف إذا طلعت.</div>
        <button type="button" className="btn adtop" disabled={busy} onClick={() => enter(o.exam)}>🧪 ادخل الاختبار</button>
      </div>
    </div>
  );
}

/** الاعتراض: يختار السؤال اللي يشوف درجته مو صحيحة، ويكتب ليش (كتابة بس). كل سؤال مرة وحدة */
function Objection({ obj, first, setObj, leave }: { obj: Obj; first: number; setObj: (o: Obj) => void; leave: () => void }) {
  const [pick, setPick] = useState<Record<number, { text: string }>>(() => (first && obj.questions.some((q) => q.n === first && !q.obj) ? { [first]: { text: "" } } : {}));
  const rec = false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const picked = Object.entries(pick).map(([n, v]) => ({ n: Number(n), ...v }));
  const ready = picked.length > 0 && picked.every((p) => p.text.trim());
  const set = (n: number, v: { text: string } | null) => setPick((x) => { const y = { ...x }; if (v) y[n] = v; else delete y[n]; return y; });
  async function send() {
    setBusy(true); setError(""); setNotice("");
    try {
      const f = new FormData();
      f.set("token", new URLSearchParams(location.search).get("t") ?? ""); f.set("device", await deviceId()); f.set("pf", await platform());
      f.set("action", "object"); f.set("item", String(obj.id)); f.set("qs", picked.map((p) => p.n).join(","));
      for (const p of picked) f.set(`text_${p.n}`, p.text);
      const res = await fetch("/api/myexams", { method: "POST", body: f });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setError(j.error ?? "ما وصل الاعتراض، حاول مرة ثانية"); return; }
      setObj(j.obj); setPick({}); setNotice(j.notice ?? "");
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); } finally { setBusy(false); }
  }
  const STATUS = (o: ObjState) => o.status === "open" ? "⏳ اعتراضك ينتظر رد المصحح"
    : o.status === "accepted" ? `✅ انقبل اعتراضك: صارت درجته ${o.mark} بدل ${o.old}` : `❌ انرفض اعتراضك${o.reason ? `: ${o.reason}` : ""}`;
  return (
    <>
      <header>
        <img src="/logo.png" alt="" />
        <h1>قصي العميري</h1>
        <p>✋ اعتراض على الدرجة</p>
      </header>
      <div className="wrap">
        <button type="button" className="exbtn" disabled={busy || rec} onClick={leave}>⬅️ رجوع لامتحاناتي</button>
        <div className="card adtop">
          <h2>📝 {obj.title}</h2>
          <div className="who">درجتك: <b>{obj.total}</b> من 100</div>
          <div className="expad exhint">اختار السؤال اللي تشوف درجته مو صحيحة، واكتب أو سجل بصوتك ليش. كل سؤال تگدر تعترض عليه مرة وحدة، والمصحح يرد عليك بالبوت.</div>
        </div>
        <div className="card">
          <div className="form">
            {obj.questions.map((q) => {
              const mine = pick[q.n];
              return (
                <div key={q.n} className={"obq" + (mine ? " on" : "")}>
                  <div className="obhead"><b>السؤال {q.n}</b><span>{q.skip ? "⏭ ترك" : <>{q.obj?.status === "accepted" ? q.obj.mark : q.mark} من {q.max}</>}</span></div>
                  {q.skip ? null : q.obj ? (
                    <div className={"obstate " + q.obj.status}>{STATUS(q.obj)}{q.obj.text && <small>اعتراضك: {q.obj.text}</small>}{q.obj.voice && <small>🎙 دزيت تسجيل صوتي</small>}</div>
                  ) : mine ? (
                    <>
                      <textarea rows={3} value={mine.text} placeholder="ليش تشوف درجة هذا السؤال مو صحيحة؟" onChange={(e) => set(q.n, { ...mine, text: e.target.value })} />
                      <button type="button" className="exbtn" disabled={rec} onClick={() => set(q.n, null)}>إلغاء الاعتراض على هذا السؤال</button>
                    </>
                  ) : (
                    <button type="button" className="exbtn" onClick={() => { haptic(); set(q.n, { text: "" }); }}>✋ أعترض على هذا السؤال</button>
                  )}
                </div>
              );
            })}
            {error && <div className="err">⚠️ {error}</div>}
            {notice && <div className="card warn exerr">{notice}</div>}
            {picked.length > 0 && <button type="button" className="btn agbtn adtop" disabled={busy || rec || !ready} onClick={() => void send()}>{busy ? "جاري الإرسال..." : `📤 دز الاعتراض (${picked.length} سؤال)`}</button>}
            {picked.length > 0 && !ready && <div className="hint">لكل سؤال اخترته اكتب السبب.</div>}
          </div>
        </div>
      </div>
    </>
  );
}

/** ملف الحلول الكامل بتقسيم الدرجات، ينفتح داخل الصفحة لأن تليجرام ما يعرض PDF بالموبايل */
function SolutionsFile({ url }: { url: string }) {
  const [open, setOpen] = useState(false);
  const [src] = useState(url);
  return (
    <div className="card expad">
      <button type="button" className="btn" onClick={() => { haptic(); setOpen(!open); }}>{open ? "✖️ سد ملف الحلول" : "📄 افتح ملف الحلول كاملة مع تقسيم الدرجات"}</button>
      {open && <PdfPages url={src} outside={false} />}
    </div>
  );
}

/** «📂 ورقتي وتصحيحها»: كل شي عن امتحان واحد بمكان واحد */
function PaperView({ paper, busy, error, object, leave }: { paper: Paper; busy: boolean; error: string; object: (id: number, q?: number) => void; leave: () => void }) {
  const graded = paper.total !== null;
  const o = paper.objections;
  return (
    <>
      <header>
        <img src="/logo.png" alt="" />
        <h1>قصي العميري</h1>
        <p>📂 {paper.title}</p>
      </header>
      <div className="wrap">
        <button type="button" className="exbtn" disabled={busy} onClick={leave}>⬅️ رجوع لامتحاناتي</button>
        {error && <div className="card warn exerr">⚠️ {error}</div>}
        <div className="card adtop">
          <h2>📝 {paper.title}</h2>
          <div className="who">{graded ? <>درجتك: <b>{paper.total}</b> من 100</> : "⏳ ورقتك وصلت، وبعدها ما اتصححت"}</div>
          <div className="expad exhint">{paper.chapter}{paper.submitted ? ` · سلمتها ${paper.submitted.slice(0, 16)}` : ""}{paper.graded ? ` · تم التصحيح ${paper.graded.slice(0, 16)}` : ""}</div>
          {(o.open + o.ok + o.no > 0) && <div className="expad exhint">✋ اعتراضاتك: {o.open ? `${o.open} تنتظر رد · ` : ""}{o.ok ? `${o.ok} انقبلت · ` : ""}{o.no ? `${o.no} انرفضت` : ""}</div>}
        </div>
        {graded && !!paper.ai.length && <AiCompare qs={paper.ai} fileUrl={(r) => fileUrl(paper.id, r)} />}
        {/* صححها نظام التصحيح AI: صور جوابه موجودة داخل كل سؤال («📷 ورقتي»)، فما نكررها هنا. الورقة المصححة بالقلم من مصحح تبقى */}
        {!!paper.pages.length && (paper.gradedPages || !paper.ai.length) && (
          <div className="card">
            <h2>{paper.gradedPages ? "✅ ورقتك المصححة" : "📷 جوابك مثل ما دزيته"}</h2>
            {paper.pages.map((p) => <img key={p} className="eximg" src={fileUrl(paper.id, p)} alt="ورقتك" />)}
          </div>
        )}
        {graded && paper.solutions && <SolutionsFile url={fileUrl(paper.id, paper.solutions)} />}
        {/* 🎬 فيديو حل الامتحان (طلبه 2026-12-03) */}
        {graded && paper.video && <div className="card expad"><a className="btn" href={paper.video} target="_blank" rel="noreferrer">🎬 فيديو حل الامتحان</a></div>}
        {graded && !!paper.marks.length && (
          <div className="card">
            <h2>✋ درجة كل سؤال</h2>
            <div className="expad exhint">شفت التصحيح وتشوف درجة سؤال مو صحيحة؟ دوس «اعترض» جنبه واكتب ليش.</div>
            <table className="extable"><tbody>
              {paper.marks.map((m) => (
                <tr key={m.n}><td>السؤال {m.n}<small className="pdmode">{m.skip ? "⏭ ترك" : <><b>{m.mark ?? "—"}</b> من {m.max}</>}</small></td>
                  <td className="p">{!m.skip && <button type="button" className="exbtn" disabled={busy} onClick={() => object(paper.id, m.n)}>✋ اعترض</button>}</td></tr>
              ))}
            </tbody></table>
          </div>
        )}
        {/* بعد التصحيح أسئلة الامتحان ما تطلع (طلب الأستاذ 2026-11-21) */}
        {!graded && !!paper.questions.length && (
          <div className="card">
            <h2>📄 أسئلة الامتحان</h2>
            {paper.questions.map((p) => <img key={p} className="eximg" src={fileUrl(paper.id, p)} alt="أسئلة الامتحان" />)}
          </div>
        )}
      </div>
    </>
  );
}

const fileUrl = (item: number, ref: string) => `/api/myexams/file?t=${encodeURIComponent(new URLSearchParams(location.search).get("t") ?? "")}&item=${item}&ref=${encodeURIComponent(ref)}&pf=${encodeURIComponent(platformNow())}&d=${encodeURIComponent(deviceNow())}`;
const minutesLeft = (closeAt: string, nowAt: string, since: number) => {
  const end = new Date(closeAt.replace(" ", "T") + ":00Z").getTime(), start = new Date(nowAt.replace(" ", "T") + ":00Z").getTime();
  return Math.ceil((end - start - (Date.now() - since)) / 60000);
};
function ExamRoom({ room, setRoom, call, leave }: { room: Room; setRoom: (r: Room) => void; call: (b: Record<string, unknown>) => Promise<Info | null>; leave: () => void }) {
  const [since] = useState(() => Date.now());
  const [tick, setTick] = useState(0);
  const [draft, setDraft] = useState<{ q: number; file: File; url: string; turns: number } | null>(null);
  const [scan, setScan] = useState(scanDefault);
  // صور كثيرة مرة وحدة (أو صفحات PDF): كل وحدة تطلع للمعاينة وتندز، وبعدها اللي وراها
  const [more, setMore] = useState<File[]>([]);
  async function pickPhoto(q: number, files: File[]) {
    const [f, ...rest] = files;
    setMore(rest);
    if (f) setDraft({ q, file: f, url: await previewUrl(f, scan), turns: 0 }); else setDraft(null);
    // الصورة تطلع بمربع سؤالها، فننزل لهناك حتى يشوفها بمكانها
    if (f) requestAnimationFrame(() => document.getElementById(`exq-${q}`)?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }
  async function toggleScan() { const on = !scan; setScan(on); rememberScan(on); if (draft) setDraft({ ...draft, url: await previewUrl(draft.file, on) }); }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState(false);
  useEffect(() => { const t = setInterval(() => setTick((x) => x + 1), 5000); return () => clearInterval(t); }, []);
  const left = minutesLeft(room.closeAt, room.now, since);
  useEffect(() => { if (left <= 0) setClosed(true); }, [left, tick]);
  // ✏️ اكتب بالقلم: رقم السؤال المفتوح بورقة الكتابة
  const [pen, setPen] = useState<number | null>(null);
  // 📖 شرح الإرسال بأول ورقة القلم (طلبه 2026-11-28: «الطلاب يگولون ما ندري»): مرة وحدة لكل امتحان، يدوس «فهمت» وتنفتح الأسئلة
  // بس بأول امتحان للطالب: الخادم يگول إذا بعده ما شافه
  const [introOk, setIntroOk] = useState(!room.penIntro);
  // الآيباد (شاشة عريضة): السؤال مكتوب فوك ورقة القلم، فما نطلع صفحات الأسئلة، وورقة القلم تنفتح وحدها بعد القسم
  const [wide, setWide] = useState(false);
  useEffect(() => { setWide(window.innerWidth >= 700); }, []);
  const autoPen = useRef(false);
  useEffect(() => {
    if (!wide || !room.sworn || autoPen.current) return;
    autoPen.current = true;
    setPen(room.questions.find((q) => !q.answers.length)?.n ?? room.questions[0]?.n ?? 1);
  }, [wide, room.sworn]); // eslint-disable-line react-hooks/exhaustive-deps
  // ⚠️ رجع بعد ما طلع: تنبيه بالشاشة (طلبه 2026-11-28)
  const [leftMsg, setLeftMsg] = useState(false);
  useLeaveWatch(room.id, room.sworn && !closed && !room.optional, () => setLeftMsg(true)); // الاختياري بلا مراقبة طلعة (طلبه 2026-12-05)
  const leftBox = leftMsg && (
    <div className="pen-done" role="alertdialog">
      <div className="card agcard">
        <h2>⚠️ طلعت برا صفحة الامتحان</h2>
        <div className="exhint exbad" style={{ fontSize: 16 }}>وصل تنبيه لأستاذك ولولي أمرك إنك طلعت برا صفحة الامتحان وإنت تمتحن. لا تطلع مرة ثانية لحد ما تسلّم.</div>
        <button type="button" className="btn agbtn" onClick={() => setLeftMsg(false)}>✅ فهمت، أكمّل الامتحان</button>
      </div>
    </div>
  );
  /** يدز صورة جواب سؤال (من الكاميرا أو من ورقة القلم). الجديدة تبدل القديمة */
  async function upload(q: number, file: Blob) {
    setBusy(true); setError("");
    try {
      const f = new FormData();
      f.set("token", new URLSearchParams(location.search).get("t") ?? ""); f.set("device", await deviceId()); f.set("pf", await platform());
      f.set("item", String(room.id)); f.set("q", String(q));
      f.set("file", file, "answer.jpg");
      const res = await fetch("/api/myexams", { method: "POST", body: f });
      const j = await res.json();
      if (!res.ok) { setError(j.error ?? "ما وصلت الصورة، حاول مرة ثانية"); if (res.status === 403) setClosed(true); return false; }
      setRoom(j.room);
      return true;
    } catch { setError("ماكو اتصال، حاول مرة ثانية"); return false; } finally { setBusy(false); }
  }
  async function send() {
    if (!draft) return;
    if (!await upload(draft.q, await prepare(draft.file, draft.turns, scan))) return;
    if (more.length) await pickPhoto(draft.q, more); else setDraft(null);
  }
  const total = room.questions.reduce((n, q) => n + q.answers.length, 0);
  // زر التسليم بس بعد ما يجاوب كل الأسئلة (أو K بـ«أجب عن K»)، حتى ما يدوسه بالغلط بنص الامتحان
  const answered = room.questions.filter((q) => q.answers.length).length;
  const need = room.answerOnly ? Math.min(room.answerOnly, room.questions.length) : room.questions.length;
  if (closed) {
    return (
      <div className="wrap"><div className="card warn exerr">{total ? "انتهى الوقت، وأجوبتك اللي دزيتها انحفظت." : "⛔ انتهى وقت الامتحان المحدد، وأعطيناك وقت إضافي، ولم ترسل الإجابة."}</div>
        <button type="button" className="btn agbtn" onClick={leave}>رجوع لامتحاناتي</button></div>
    );
  }
  if (pen !== null && room.sworn && !introOk) {
    return (
      <div className="wrap">
        <div className="card agcard pen-intro">
          <h2>📖 قبل ما تبدي: شلون ترسل أجوبتك</h2>
          <IpadGuide part="send" />
          <div className="exhint">📖 هذا الشرح محفوظلك: تلگاه بزر «📖 الشرح» فوگ ورقة القلم، وبصفحة «امتحاناتي».</div>
          <button type="button" className="btn agbtn" onClick={() => { setIntroOk(true); void call({ action: "penIntro" }); }}>✅ فهمت، افتح الأسئلة</button>
        </div>
      </div>
    );
  }
  // ✏️ الكتابة بالقلم: صفحة وحدة لكل الأسئلة، تنفتح على السؤال اللي داسه
  if (pen !== null && room.sworn) {
    return (
      <>
        {leftBox}
        {error && <div className="wrap"><div className="err">⚠️ {error}</div></div>}
        <PenPage item={room.id} sid={room.sid} model={room.model} head={room.head} start={pen} busy={busy} left={left} answered={answered} need={need}
          questions={room.questions.map((q) => ({ n: q.n, img: q.img ? fileUrl(room.id, q.img) : null, done: q.answers.length > 0 }))}
          timer={<b className={"pen-time" + (left <= 10 ? " low" : "")} role="timer">⏳ {Math.max(0, left)} دقيقة</b>}
          onSend={async (list) => { for (const x of list) if (!await upload(x.n, x.file)) return false; return true; }}
          onSubmit={async () => { setBusy(true); const r = await call({ action: "submitExam", item: room.id }); setBusy(false); if (r) leave(); }}
          onClose={() => setPen(null)} />
      </>
    );
  }
  return (
    <div className="wrap">
      {leftBox}
      <ExamTimer left={left} minutes={room.minutes} extra={room.extra} />
      <div className="card"><h2>📝 {room.title}</h2></div>
      {/* طلب الأستاذ 2026-11-17: أول ما ينفتح الامتحان نبلغه إن الطلعة من الصفحة تنحسب غش */}
      <div className="card"><div className="exhint exbad">⚠️ ما يصير تطلع من صفحة الامتحان لأي صفحة أو تطبيق ثاني (غير الكاميرا والاستوديو لصور جوابك). ما دام إنت بالامتحان، أي طلعة برا صفحة الامتحان يوصل تنبيه بيها بوقتها لأستاذك ولولي أمرك وللمراقب.</div></div>
      {/* رقم الطالب فوك كل صفحة: إذا أحد صورها ونشرها نعرف منو */}
      {!room.sworn ? (
        <TileOath key={room.id} sentence={room.oath} busy={busy}
          onDone={async (text) => { setBusy(true); const r = await call({ action: "oath", item: room.id, text }); setBusy(false); if (r?.room) setRoom(r.room); }} />
      ) : (
      <>
      {!wide && room.pages.map((p) => <div key={p} className="exidwrap"><span className="exid">🆔 {room.sid}</span><img className="eximg" src={fileUrl(room.id, p)} alt="أسئلة الامتحان" /></div>)}
      <div className="card"><h2>📷 صور جواب كل سؤال</h2>
        {!!room.answerOnly && <AnswerOnlyNote k={room.answerOnly} n={room.questions.length} done={room.questions.filter((q) => q.answers.length).length} />}
        <div className="expad">
          <button type="button" className="btn agbtn" disabled={busy} onClick={() => setPen(room.questions.find((q) => !q.answers.length)?.n ?? room.questions[0]?.n ?? 1)}>✏️ جاوب بالقلم على الآيباد (كل الأسئلة)</button>
          <div className="exhint">تنفتح ورقة لكل سؤال، وفوگ أرقام الأسئلة. كل ما تخلص ورقة دوس «✅ تم» ويصير رقمها أخضر، وبالأخير «📤 أرسل الأجوبة» مرة وحدة.</div>
        </div>
        <div className="form">
          {/* كل سؤال بمربع وحده: عنوانه فوك، وصوره وأزراره جوه بس، وبين سؤال وسؤال خط فاصل.
              حتى الطالب يعرف الصورة لأي سؤال راحت */}
          {room.questions.map((q, qi) => (
            <Fragment key={q.n}>
              {qi > 0 && <div className="exqsep" aria-hidden="true" />}
              <section id={`exq-${q.n}`} className={"exqblk" + (q.answers.length ? " done" : "") + (draft?.q === q.n ? " now" : "")}>
                <div className="exqtitle"><b>السؤال {q.n}</b><span>{q.answers.length ? `✅ ${q.answers.length === 1 ? "صورة وحدة" : `${q.answers.length} صور`}` : "بعده ما جاوبته"}</span></div>
                <div className="exqin">
                  {q.answers.map((a, ai) => (
                    <div key={a.id}><div className="exqtag">📷 صورة {ai + 1} · السؤال {q.n}</div><img className="eximg" src={fileUrl(room.id, a.file)} alt={`جواب ${q.n}`} /><button type="button" className="exbtn" disabled={busy} onClick={async () => { setBusy(true); const r = await call({ action: "delAnswer", item: room.id, answer: a.id }); if (r?.room) setRoom(r.room); setBusy(false); }}>🗑 احذف هاي الصورة</button></div>
                  ))}
                  {draft?.q === q.n ? (
                    <div>
                      <div className="exqtag now">📌 هاي الصورة الجديدة راح تنحفظ لـ «السؤال {q.n}»</div>
                      {more.length > 0 && <div className="exhint">باقي {more.length} صورة وراها</div>}
                      <div className="exhint exbad">⚠️ لازم الصورة عدلة مو مگلوبة، عداها الورقة ما تتصحح.</div>
                      <img className="eximg mxdraft" src={draft.url} alt="معاينة" style={{ transform: `rotate(${draft.turns * 90}deg)` }} />
                      <div className="exline">
                        <button type="button" className="exbtn" onClick={() => setDraft({ ...draft, turns: (draft.turns + 1) % 4 })}>🔄 دور الصورة</button>
                        <button type="button" className={scan ? "btn" : "exbtn"} onClick={() => void toggleScan()}>📄 سكانر {scan ? "✓" : ""}</button>
                        <button type="button" className="exbtn" onClick={() => void pickPhoto(draft.q, more)}>{more.length ? "تخطّى هاي الصورة" : "إلغاء"}</button>
                        <PhotoPick gallery={room.gallery} label="بدّل الصورة" onFiles={(fs) => void pickPhoto(draft.q, fs)} />
                        <button type="button" className="btn" disabled={busy} onClick={() => void send()}>{busy ? "جاري الإرسال..." : "✅ تم"}</button>
                      </div>
                    </div>
                  ) : q.answers.length ? (
                    <>
                      <div className="exhint">✅ جوابك انحفظ. تگدر تغيره لحد ما تسلم الامتحان: {hasPenDraft(room.id, q.n) ? "دوس «✏️ عدل كتابتك»، أو احذف الصورة وجاوب من جديد" : "احذف الصورة وصور غيرها"}.</div>
                      {hasPenDraft(room.id, q.n) && <button type="button" className="exbtn" disabled={busy} onClick={() => setPen(q.n)}>✏️ عدل كتابتك</button>}
                    </>
                  ) : (
                    <>
                      <div className="exhint">جاوب بالكاميرا (تصور ورقتك)، أو اكتب بالقلم على الشاشة إذا عندك آيباد.</div>
                      <div className="exline">
                        <PhotoPick gallery={room.gallery} label={`السؤال ${q.n}`} onFiles={(fs) => void pickPhoto(q.n, fs)} />
                        <button type="button" className="exbtn" disabled={busy} onClick={() => setPen(q.n)}>✏️ اكتب بالقلم</button>
                      </div>
                    </>
                  )}
                </div>
              </section>
            </Fragment>
          ))}
          {error && <div className="err">⚠️ {error}</div>}
          {answered >= need
            ? <SubmitExam busy={busy} onYes={async () => { setBusy(true); const r = await call({ action: "submitExam", item: room.id }); setBusy(false); if (r) leave(); }} />
            : <div className="exhint adtop">📤 زر «سلّم الامتحان» يطلع بعد ما تجاوب {room.answerOnly ? `${need} أسئلة` : "كل الأسئلة"}. باقي {need - answered}. إذا ما تعرف سؤال، ورقتك تتسلم وحدها من يخلص الوقت.</div>}
        </div>
      </div>
      </>
      )}
    </div>
  );
}

/** زر التسليم: دستين حتى ما ينداس بالغلط */
function SubmitExam({ busy, onYes }: { busy: boolean; onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask
    ? <div className="exline adtop"><button type="button" className="btn agbtn" disabled={busy} onClick={onYes}>✅ إي، سلّم الامتحان</button><button type="button" className="exbtn" onClick={() => setAsk(false)}>لا، رجوع</button></div>
    : <button type="button" className="btn agbtn adtop" disabled={busy} onClick={() => setAsk(true)}>📤 سلّم الامتحان</button>;
}

type TgEvents = { onEvent?(e: string, f: () => void): void; offEvent?(e: string, f: () => void): void };
/**
 * الطالب طلع من صفحة الامتحان وهو يمتحن (تطبيق ثاني، أو صغّر التليجرام): خبر للسيرفر، والسيرفر يبلغه ويبلغ الأستاذ وولي أمره.
 * الكاميرا وقائمة الصور ما تنحسب خروج. الرجوع ينكتب ويا المدة
 */
function useLeaveWatch(item: number, on: boolean, onBack?: () => void) {
  useEffect(() => {
    if (!on) return;
    let away = 0, dev = "", pf = "";
    void deviceId().then((d) => { dev = d; }).catch(() => undefined);
    void platform().then((p) => { pf = p; }).catch(() => undefined);
    const token = new URLSearchParams(location.search).get("t") ?? "";
    const tell = (phase: "left" | "back", secs = 0) => {
      try {
        void fetch("/api/myexams", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "examLeft", item, phase, secs, device: dev, pf }) }).catch(() => undefined);
      } catch { /* بدون اتصال */ }
    };
    const gone = () => { if (away || pickingNow()) return; away = Date.now(); tell("left"); };
    const back = () => {
      setTimeout(donePicking, 1500);
      if (!away) return;
      const secs = Math.round((Date.now() - away) / 1000); away = 0; tell("back", secs);
      onBack?.();
    };
    // الآيباد (خصوصاً جوه التطبيق) أحياناً ما يگول إن الصفحة انخفت، بس يوقف الصفحة وهو برا. فكل ثانية نشوف الساعة:
    // إذا فات أكثر من 6 ثواني بين ثانية وثانية، يعني الصفحة چانت واقفة لأنه طلع برا (طلبه 2026-11-28: «جربت طلعت وما وصل»)
    let last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now(), gap = now - last;
      last = now;
      // 6 ثواني: حتى تجهيز الأوراق الثقيلة وقت الإرسال ما ينحسب طلعة
      if (gap < 6000 || away || pickingNow() || document.visibilityState === "hidden") return;
      away = now - gap; tell("left");
      setTimeout(back, 800);
    }, 1000);
    const vis = () => (document.visibilityState === "hidden" ? gone() : back());
    document.addEventListener("visibilitychange", vis);
    const w = (window as unknown as { Telegram?: { WebApp?: TgEvents } }).Telegram?.WebApp;
    try { w?.onEvent?.("deactivated", gone); w?.onEvent?.("activated", back); } catch { /* نسخة قديمة */ }
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", vis);
      try { w?.offEvent?.("deactivated", gone); w?.offEvent?.("activated", back); } catch { /* نسخة قديمة */ }
    };
  }, [item, on]);
}

/** عداد الامتحان: ثابت فوك الصفحة، ينزل دقيقة دقيقة بدون صوت. يبدي من وقت الامتحان + الوقت الإضافي */
function ExamTimer({ left, minutes, extra, flat = false }: { left: number; minutes: number; extra: number; flat?: boolean }) {
  const n = Math.max(0, left);
  return (
    <div className={"extimer" + (n <= 10 ? " low" : "") + (flat ? " flat" : "")} role="timer" aria-live="off">
      <b>⏳ {n}</b><span>دقيقة باقية</span>
      <small>الامتحان {minutes} دقيقة + {extra} دقيقة للتصوير والإرسال</small>
    </div>
  );
}

type CompMember = { id: number; name: string; avg: number | null; exams: number; rank: number };
type Comp = {
  group: { name: string; status: string; count: number; need: number; link: string; owner: boolean; members: CompMember[] } | null;
  center: { name: string; avg: number | null; rank: number | null; total: number } | null; myAvg: number | null; kind: string;
};
/** المنافسة: مجموعته وترتيبهم، أو يسوي مجموعة أو يفوت لوحدة بالكود. وترتيبه بمركزه إذا من أول 100 */
function CompCard({ c, busy, call }: { c: Comp; busy: boolean; call: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [sure, setSure] = useState(false);
  const g = c.group;
  const share = (link: string) => openOutside(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(`تعال ويانا بمجموعة المنافسة «${g?.name ?? ""}» 🏆`)}`);
  return (
    <div className="card">
      <h2>🏆 المنافسة</h2>
      <div className="expad">
        {c.center && (
          <div className="atcard">
            <b>🏫 {c.center.name}</b>
            {c.center.rank ? <div className="exhint atok">ترتيبك بالمركز: <b>{c.center.rank}</b> من {c.center.total} · معدلك {c.center.avg}</div>
              : <div className="exhint">معدلك {c.center.avg ?? "—"}. ترتيبك يبين من تصير من أول 100 بالمركز 💪</div>}
          </div>
        )}
        {!g && (
          <>
            <div className="exhint adtop">سوي مجموعة ويا أصدقائك ({c.kind})، وتتنافسون بالمعدل. من تصيرون {5} أو أكثر يروح طلبكم للإدارة.</div>
            <div className="exadd adtop">
              <input className="exinput" maxLength={30} placeholder="اسم المجموعة، مثلاً المجد" value={name} onChange={(e) => setName(e.target.value)} />
              <button type="button" className="exbtn" disabled={busy || name.trim().length < 3} onClick={() => void call({ action: "compCreate", name })}>➕ سوي</button>
            </div>
            <div className="exadd adtop">
              <input className="exinput" dir="ltr" maxLength={8} placeholder="كود مجموعة صديقك" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
              <button type="button" className="exbtn" disabled={busy || code.length !== 8} onClick={() => void call({ action: "compJoin", code })}>👥 فوت</button>
            </div>
          </>
        )}
        {g && (
          <>
            <div className="exlabel adtop">👥 مجموعة «{g.name}» <small className="pdmode">الكود: <span dir="ltr">{g.link.split("grp_")[1]}</span></small></div>
            {g.status === "approved" ? (
              <table className="extable"><tbody>
                {g.members.map((m) => (
                  <tr key={m.id}>
                    <td><b>{m.rank <= 3 && m.avg !== null ? ["🥇", "🥈", "🥉"][m.rank - 1] : `${m.rank}.`} {m.name}</b><small className="pdmode">{m.exams ? `${m.exams} امتحان` : "بعده ما امتحن"}</small></td>
                    <td className="p"><b>{m.avg ?? "—"}</b></td>
                  </tr>
                ))}
              </tbody></table>
            ) : (
              <>
                <div className="exhint">{g.status === "pending" ? "⏳ صرتوا " + g.count + "، وطلبكم عند الإدارة. ننتظر الموافقة." : `بيها ${g.count} من ${g.need}. دز الرابط لأصدقائك، ومن يصيرون ${g.need} يروح طلبكم للإدارة.`}</div>
                <div className="exhint">{g.members.map((m) => m.name).join("، ")}</div>
              </>
            )}
            <div className="exline adtop">
              <button type="button" className="btn" onClick={() => share(g.link)}>📤 دز الرابط لأصدقائك</button>
              {!sure ? <button type="button" className="exbtn" onClick={() => setSure(true)}>🚪 اطلع من المجموعة</button>
                : <button type="button" className="exbtn exbad" disabled={busy} onClick={() => void call({ action: "compLeave" })}>متأكد؟ اطلع</button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
