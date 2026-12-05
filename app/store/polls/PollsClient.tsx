"use client";
// التصويت: سؤال وكم اختيار لفئة يختارها صاحب البوت (الكل، مراكز معينة، بنين أو بنات، المنهج، الفصل اللي شاريه).
// يوصل للطلاب بالتطبيق والبوت، كل طالب يصوت مرة وحدة من حسابه. النتيجة هنا كاملة بالأسماء، وللطلاب النسب بس إذا وافق.
// 🔗 رابط لكل تصويت ينحط بالقناة، و«⚡ طبّق على المصوتين» يسوي شغل الاختيار (مثل بدء الفصل المبكر) لكل اللي اختاروه
import { useState } from "react";
import { AdminHeader, Confirm, StatusBar, useAdminApi } from "../adminPage";
import VoiceRec from "../VoiceRec";

type Name = { id: number; name: string; where: string; at: string; phone?: string };
type DoLog = { at: string; what: string; label: string; ok: number; fail: { id: number; name: string; why: string }[] };
type PList = { id: string; name: string; ids: number[]; at: string; from: string; people: { id: number; name: string; phone: string; where: string }[]; log: DoLog[] };
type Res = { voted: number; targets: number; options: { text: string; count: number; pct: number; names: Name[] }[] };
type Applied = { at: string; ok: number; fail: { id: number; name: string; why: string }[]; skipped?: { id: number; name: string }[]; running?: boolean };
type Poll = { done?: DoLog[][]; id: number; question: string; options: string[]; centers: number[]; gender: string; curr: string; chapters: string[]; buys: string[]; acts: string[]; applied: Applied | null; status: "open" | "closed"; created: string; closed_at: string; shown: boolean | null; target: string; results: Res; link: string };
type Data = { polls: Poll[]; centers: { id: number; name: string }[]; genders: string[]; currs: string[]; chapters: string[]; buys: { key: string; text: string }[]; acts: { key: string; text: string }[]; notice: string;
  doWhat: { key: string; text: string }[]; exams: { id: number; title: string; chapter: string }[]; lists: PList[] };
type Call = (b: Record<string, unknown> | FormData) => Promise<Data | null>;

export default function PollsClient() {
  const { data, error, busy, call } = useAdminApi<Data>("/api/polls", "🗳 التصويت");
  return (
    <>
      <AdminHeader title="🗳 التصويت" />
      <div className="wrap">
        {!data && error && <div className="card warn exerr">⚠️ {error}</div>}
        {!data && !error && <div className="empty qload">جاري التحميل...</div>}
        {data && <NewPoll data={data} busy={busy} call={call} />}
        {data && !data.polls.length && <div className="empty">ماكو تصويتات بعد.</div>}
        {data?.polls.map((p) => <PollCard key={p.id} p={p} data={data} busy={busy} call={call} />)}
        {data && <Lists data={data} busy={busy} call={call} />}
      </div>
      <StatusBar busy={busy} error={data ? error : ""} notice={data?.notice} />
    </>
  );
}

function NewPoll({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [centers, setCenters] = useState<number[]>([]);
  const [gender, setGender] = useState("");
  const [curr, setCurr] = useState("");
  const [chapters, setChapters] = useState<string[]>([]);
  const [buys, setBuys] = useState<string[]>([]);
  const [acts, setActs] = useState<string[]>(["", ""]);
  const [sure, setSure] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const actsOf = options.map((o, i) => (o.trim() ? acts[i] ?? "" : "")).filter((_, i) => options[i].trim());
  const usesAct = actsOf.some(Boolean);
  const usesEarly = actsOf.some((a) => a.startsWith("early_"));
  const actsOk = !usesEarly || (actsOf.includes("early_with") && actsOf.includes("early_without") && actsOf.some((a) => !a));
  const ready = !!question.trim() && filled.length >= 2 && actsOk;
  const toggle = (id: number) => setCenters((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const toggleCh = (ch: string) => setChapters((c) => (c.includes(ch) ? c.filter((x) => x !== ch) : [...c, ch]));
  const who = [centers.length ? data.centers.filter((c) => centers.includes(c.id)).map((c) => c.name).join("، ") : "كل الطلاب", gender && `${gender} بس`, curr && `منهج ${curr}`, chapters.length && `شاري ${chapters.join(" أو ")}`, buys.length && `شاري ${data.buys.filter((b) => buys.includes(b.key)).map((b) => b.text).join(" أو ")}`].filter(Boolean).join(" · ");
  function reset() { setQuestion(""); setOptions(["", ""]); setActs(["", ""]); setCenters([]); setGender(""); setCurr(""); setChapters([]); setBuys([]); setSure(false); setOpen(false); }
  function earlyExample() {
    setQuestion("منو يريد يبدي الفصل الرابع (التكامل) هسه قبل العطلة؟");
    setOptions(["أبدي التكامل هسه، ويا المراجعات", "أبدي التكامل هسه، بدون المراجعات", "أكمل بعد العطلة ويا جماعتي"]);
    setActs(["early_with", "early_without", ""]);
    setSure(false);
  }
  function ipadExample() {
    setQuestion("منو عنده آيباد وقلم، ويريد يمتحن بالمركز بالآيباد بدل الورقة؟");
    setOptions(["إي، عندي آيباد وقلم وأمتحن بيه", "لا، أبقى على الورقة"]);
    setActs(["ipad", ""]);
    setSure(false);
  }
  async function create() {
    const r = await call({ action: "create", question, options: filled, acts: actsOf, centers, gender, curr, chapters, buys });
    if (r) reset();
  }
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>➕ تصويت جديد</button>;
  return (
    <div className="card expad">
      <h2>➕ تصويت جديد</h2>
      <div className="exlabel">السؤال</div>
      <textarea className="plq" rows={2} value={question} maxLength={500} placeholder="مثال: شنو أحسن يوم للمراجعة؟" onChange={(e) => { setQuestion(e.target.value); setSure(false); }} />
      <div className="exlabel">الاختيارات (من 2 لـ 10)</div>
      {options.map((o, i) => (
        <div className="exadd plopt" key={i}>
          <input value={o} maxLength={100} placeholder={`الاختيار ${i + 1}`} onChange={(e) => { setOptions(options.map((x, j) => (j === i ? e.target.value : x))); setSure(false); }} />
          <select value={acts[i] ?? ""} aria-label="شغل هذا الاختيار" onChange={(e) => { setActs(options.map((_, j) => (j === i ? e.target.value : acts[j] ?? ""))); setSure(false); }}>
            <option value="">بلا شغل</option>
            {data.acts.map((a) => <option key={a.key} value={a.key}>{a.text}</option>)}
          </select>
          {options.length > 2 && <button type="button" className="exbtn" aria-label="شيل الاختيار" onClick={() => { setOptions(options.filter((_, j) => j !== i)); setActs(acts.filter((_, j) => j !== i)); }}>✕</button>}
        </div>
      ))}
      {options.length < 10 && <button type="button" className="exbtn" onClick={() => { setOptions([...options, ""]); setActs([...acts, ""]); }}>➕ اختيار ثاني</button>}
      <div className="exhint">«بلا شغل» = بس تصويت. لو تختار شغل على اختيار، بعد ما تنهي التصويت يطلعلك «⚡ طبّق على المصوتين» ويتسوى لكل اللي اختاروه (وتگدر تستثني أي واحد). «🚀 يبدي الفصل الجاي هسه»: لازم «ويا المراجعات» على اختيار و«بدون المراجعات» على اختيار ثاني، واختيار بلا شغل للي يبقى ويا جماعته. «📝 يمتحن بالآيباد»: الطالب الحضوري يصير يمتحن بالمركز بالآيباد والقلم بدل الورقة.</div>
      {/* 📋 تصويتات جاهزة (طلبه 2026-12-01: الاسم القديم «عبّيه مثال» ما چان مفهوم): تعبي النموذج بس، وما يوصل شي إلا من تدز */}
      <div className="card expad" style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 10 }}>
        <div className="exlabel">📋 تصويت جاهز (يعبي النموذج فوگ، وإنت تراجعه وتدزه)</div>
        <button type="button" className="exbtn" onClick={earlyExample}>🚀 منو يبدي التكامل (الفصل الرابع) هسه</button>
        <div className="exhint">3 اختيارات: هسه ويا المراجعات، هسه بدون المراجعات، بعد العطلة. بعد ما تنهيه، «⚡ طبّق» يفتح الفصل الرابع مبكر للي اختاروا «هسه».</div>
        <button type="button" className="exbtn" onClick={ipadExample}>📝 منو يمتحن بالآيباد بالمركز</button>
        <div className="exhint">اختيارين: إي عندي آيباد، لا أبقى على الورقة. بعد ما تنهيه، «⚡ طبّق» يحول اللي اختاروا «إي» لامتحان الآيباد.</div>
      </div>
      {usesAct && !actsOk && <div className="card warn exerr">⚠️ حط «ويا المراجعات» على اختيار، و«بدون المراجعات» على اختيار ثاني، وخلي اختيار بلا شغل.</div>}
      <div className="exlabel">منو يصوت: المراكز</div>
      <div className="exhint">ما تختار ولا مركز = كل الطلاب. تگدر تختار أكثر من مركز.</div>
      <div className="plchips">
        <button type="button" className={"exbtn" + (!centers.length ? " on" : "")} onClick={() => { setCenters([]); setSure(false); }}>👥 الكل</button>
        {data.centers.map((c) => <button type="button" key={c.id} className={"exbtn" + (centers.includes(c.id) ? " on" : "")} onClick={() => { toggle(c.id); setSure(false); }}>{c.name}</button>)}
      </div>
      <div className="exlabel">منو يصوت: الجنس</div>
      <div className="plchips">
        {["", ...data.genders].map((g) => <button type="button" key={g || "all"} className={"exbtn" + (gender === g ? " on" : "")} onClick={() => { setGender(g); setSure(false); }}>{g || "👥 الكل"}</button>)}
      </div>
      {gender && <div className="exhint">الطالب اللي ما مسجل جنسه بالتسجيل ما يوصله هذا التصويت.</div>}
      <div className="exlabel">منو يصوت: المنهج</div>
      <div className="plchips">
        {["", ...data.currs].map((c) => <button type="button" key={c || "all"} className={"exbtn" + (curr === c ? " on" : "")} onClick={() => { setCurr(c); setSure(false); }}>{c || "👥 الكل"}</button>)}
      </div>
      <div className="exlabel">منو يصوت: الفصل اللي شاريه</div>
      <div className="exhint">ما تختار ولا فصل = الكل. تختار فصل = بس اللي شاري هذا الفصل. أكثر من فصل = اللي شاري واحد منها على الأقل.</div>
      <div className="plchips">
        <button type="button" className={"exbtn" + (!chapters.length ? " on" : "")} onClick={() => { setChapters([]); setSure(false); }}>👥 الكل</button>
        {data.chapters.map((ch) => <button type="button" key={ch} className={"exbtn" + (chapters.includes(ch) ? " on" : "")} onClick={() => { toggleCh(ch); setSure(false); }}>{ch}</button>)}
      </div>
      <div className="exlabel">منو يصوت: شنو شاري</div>
      <div className="exhint">«👥 كل المسجلين» = أي طالب مسجل عدنا. مثلاً تصويت يخص الامتحانات: اختار «امتحانات بس» و«محاضرات وامتحانات» سوه، فيوصل لكل اللي شاري امتحانات.</div>
      <div className="plchips">
        <button type="button" className={"exbtn" + (!buys.length ? " on" : "")} onClick={() => { setBuys([]); setSure(false); }}>👥 كل المسجلين</button>
        {data.buys.map((b) => <button type="button" key={b.key} className={"exbtn" + (buys.includes(b.key) ? " on" : "")} onClick={() => { setBuys((x) => (x.includes(b.key) ? x.filter((y) => y !== b.key) : [...x, b.key])); setSure(false); }}>{b.text}</button>)}
      </div>
      <div className="exfoot">
        <div className="exhint">يوصل لـ: <b>{who}</b>. كل طالب يصوت مرة وحدة من حسابه، وبعد ما يأكد ما يگدر يغير.</div>
        <div className="exadd">
          {sure
            ? <button type="button" className="exbtn danger" disabled={busy || !ready} onClick={() => void create()}>⚠️ متأكد؟ اضغط حتى ينرسل</button>
            : <button type="button" className="btn" disabled={busy || !ready} onClick={() => setSure(true)}>📤 أرسل التصويت</button>}
          <button type="button" className="exbtn" disabled={busy} onClick={() => setOpen(false)}>إلغاء</button>
        </div>
      </div>
    </div>
  );
}

function PollCard({ p, data, busy, call }: { p: Poll; data: Data; busy: boolean; call: Call }) {
  const [doOpt, setDoOpt] = useState<number | null>(null);
  const [names, setNames] = useState(false);
  const [copied, setCopied] = useState(false);
  const r = p.results;
  const copy = async () => { try { await navigator.clipboard.writeText(p.link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { prompt("انسخ الرابط", p.link); } };
  return (
    <div className="card expad">
      <h2>{p.status === "open" ? "🟢" : "🔒"} {p.question}</h2>
      <div className="exhint">👥 {p.target} · صوّت <b>{r.voted}</b> من {r.targets} طالب · {p.status === "open" ? "مفتوح هسه" : "منتهي"}{p.status === "closed" ? ` · ${p.shown === true ? "📢 النتيجة منشورة للطلاب" : p.shown === false ? "🙈 ما انعرضت للطلاب" : "⏳ ما قررت تنشرها"}` : ""}</div>
      {r.options.map((o, i) => (
        <div key={i} className="plres">
          <div className="plrow"><b>{o.text}</b><span>{o.count} صوت · <b>{o.pct}%</b></span></div>
          {p.acts[i] && <div className="exhint">⚡ {ACT_TEXT[p.acts[i]] ?? p.acts[i]}</div>}
          <div className="plbar"><span style={{ width: `${o.pct}%` }} /></div>
          {names && !!o.names.length && <ol className="plnames">{o.names.map((n) => <li key={n.id}>{n.name}{n.where && <small> · {n.where}</small>}</li>)}</ol>}
          {/* ⚡ سوّي إلهم: أي شغل للي اختاروا هذا (طلبه 2026-12-01: حرية، مو قوالب) */}
          {!!o.count && <div className="exline adtop">
            <button type="button" className={doOpt === i ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setDoOpt(doOpt === i ? null : i)}>⚡ سوّي إلهم ({o.count})</button>
            <button type="button" className="exbtn" style={{ width: "auto" }} onClick={() => exportCsv(`${p.question} - ${o.text}`, o.names.map((n) => ({ name: n.name, phone: n.phone ?? "", where: n.where })))}>📋 صدّر الأسماء</button>
          </div>}
          {doOpt === i && <DoBox people={o.names} data={data} busy={busy} call={call} target={{ poll: p.id, opt: i }} from={`${p.question} ← ${o.text}`} onDone={() => setDoOpt(null)} />}
          <DoneLog log={p.done?.[i] ?? []} />
        </div>
      ))}
      {p.status === "open" && (
        <div className="exhint">🔗 رابط للقناة: <code style={{ direction: "ltr", unicodeBidi: "embed", wordBreak: "break-all" }}>{p.link}</code> <button type="button" className="exbtn" onClick={() => void copy()}>{copied ? "✅ انتسخ" : "📋 انسخ الرابط"}</button><br />حطه بقناة التليگرام: اللي يدوسه ينفتحله التطبيق على التصويت، واللي مو من الفئة يطلعله «هذا التصويت مو إلك».</div>
      )}
      {p.applied && (
        <div className="exhint">
          {p.applied.running ? "⏳ قاعد ينطبق…" : <>⚡ انطبق {p.applied.at.slice(0, 16)}: انثبت لـ <b>{p.applied.ok}</b> طالب{p.applied.fail.length ? <>، وما انثبت لـ <b>{p.applied.fail.length}</b>:</> : "."}</>}
          {!!p.applied.fail.length && <ol className="plnames">{p.applied.fail.map((f) => <li key={f.id}>{f.name}<small> · {f.why}</small></li>)}</ol>}
          {!!p.applied.skipped?.length && <>🙅 استثنيتهم: {p.applied.skipped.map((x) => x.name).join("، ")}</>}
        </div>
      )}
      {p.status === "closed" && p.acts.some(Boolean) && !p.applied && <ApplyBox p={p} busy={busy} call={call} />}
      <div className="exadd">
        {r.voted > 0 && <button type="button" className="exbtn" onClick={() => setNames(!names)}>{names ? "إخفاء الأسماء" : "👁 الأسماء"}</button>}
        {p.status === "open" && <Confirm label="🔒 إنهاء التصويت" disabled={busy} onYes={() => void call({ action: "close", id: p.id })} />}
        {p.status === "closed" && p.shown !== true && <Confirm label="📢 انشر النسب للطلاب" disabled={busy} onYes={() => void call({ action: "publish", id: p.id })} />}
        <Confirm label="🗑 حذف" disabled={busy} onYes={() => void call({ action: "delete", id: p.id })} />
      </div>
    </div>
  );
}

const ACT_TEXT: Record<string, string> = {
  early_with: "🚀 يبدي الفصل الجاي هسه، ويا المراجعات",
  early_without: "🚀 يبدي الفصل الجاي هسه، بدون المراجعات",
  ipad: "📝 يمتحن بالآيباد (الحضوري)",
};

/** بعد الإنهاء: «تطبّق على كل الـ N؟» ويا قائمة المصوتين، كلهم مأشرين، وتشيل علامة اللي تستثنيه */
function ApplyBox({ p, busy, call }: { p: Poll; busy: boolean; call: Call }) {
  const voters = p.results.options.flatMap((o, i) => (p.acts[i] ? o.names.map((n) => ({ ...n, act: p.acts[i] })) : []));
  const [skip, setSkip] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const n = voters.length - skip.length;
  const what = [...new Set(voters.map((v) => v.act))].map((a) => ACT_TEXT[a] ?? a).join(" / ");
  if (!voters.length) return <div className="exhint">⚡ ماكو أحد صوّت لاختيار بيه شغل.</div>;
  if (!open) return <button type="button" className="btn" disabled={busy} onClick={() => setOpen(true)}>⚡ طبّق على المصوتين ({voters.length})</button>;
  return (
    <div className="card expad">
      <h2>⚡ تطبّق على كل الـ {voters.length}؟</h2>
      <div className="exhint">{what}. شيل العلامة عن اللي تريد تستثنيه، فيبقى مثل ما هو.</div>
      <ol className="plnames">
        {voters.map((v) => (
          <li key={v.id}>
            <label><input type="checkbox" checked={!skip.includes(v.id)} onChange={() => setSkip((x) => (x.includes(v.id) ? x.filter((y) => y !== v.id) : [...x, v.id]))} /> {v.name}{v.where && <small> · {v.where}</small>}<small> · {ACT_TEXT[v.act] ?? v.act}</small></label>
          </li>
        ))}
      </ol>
      <div className="exadd">
        <Confirm label={`✅ إي، طبّق على ${n}`} disabled={busy || !n} onYes={() => void call({ action: "apply", id: p.id, skip })} />
        <button type="button" className="exbtn" disabled={busy} onClick={() => setOpen(false)}>❌ لا، هسه لا</button>
      </div>
      <div className="exhint">يتطبق مرة وحدة بس.</div>
    </div>
  );
}

/** 📋 صدّر الأسماء: ملف CSV يفتح بالإكسل (الاسم، الرقم، المركز) */
function exportCsv(title: string, rows: { name: string; phone: string; where: string }[]) {
  const q = (x: string) => `"${String(x).replace(/"/g, '""')}"`;
  const csv = "﻿" + [["الاسم", "الرقم", "المركز"], ...rows.map((r) => [r.name, r.phone, r.where])].map((l) => l.map(q).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `${title.replace(/[\\/:*?"<>|]/g, " ").slice(0, 60)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function DoneLog({ log }: { log: DoLog[] }) {
  if (!log.length) return null;
  return (
    <div className="exhint adtop">
      {log.map((l, k) => (
        <div key={k}>✅ {l.at.slice(0, 16)} · {l.label}: انطبق على <b>{l.ok}</b>{l.fail.length ? <>، وما انطبق على <b>{l.fail.length}</b>: {l.fail.map((f) => `${f.name} (${f.why})`).join("، ")}</> : ""}</div>
      ))}
    </div>
  );
}

/** ⚡ «سوّي إلهم»: تختار الشغل وتفاصيله، وتشيل علامة أي طالب ما تريده، وتطبق */
function DoBox({ people, data, busy, call, target, from, onDone }: { people: { id: number; name: string; where?: string }[]; data: Data; busy: boolean; call: Call; target: { poll?: number; opt?: number; list?: string }; from: string; onDone: () => void }) {
  const [what, setWhat] = useState("");
  const [skip, setSkip] = useState<number[]>([]);
  const [exam, setExam] = useState(0);
  const [ch, setCh] = useState("");
  const [at, setAt] = useState("");
  const [place, setPlace] = useState("center");
  const [reviews, setReviews] = useState("yes");
  const [center, setCenter] = useState(0);
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<Blob | null>(null);
  const [rec, setRec] = useState(false);
  const [listName, setListName] = useState("");
  const [showPeople, setShowPeople] = useState(false);
  const chs = [...new Set(data.exams.map((e) => e.chapter))];
  const n = people.length - skip.length;
  const ready = n > 0 && !rec && (what === "exam" ? !!exam && !!at : what === "center" ? !!center : what === "msg" ? !!text.trim() || !!voice : what === "list" ? !!listName.trim() : !!what);
  async function go() {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ ...target, what, skip: skip.join(","), exam, at, place, reviews, center, text, name: listName })) if (v !== undefined && v !== "") fd.set(k, String(v));
    if (voice) fd.set("voice", voice, "voice");
    const r = await call(fd);
    if (r) onDone();
  }
  return (
    <div className="card expad adtop" style={{ border: "1.5px solid var(--gold, #F6C94A)" }}>
      <div className="exlabel">⚡ شنو تسوي للي اختاروا «{from.split(" ← ").pop()}»؟</div>
      <div className="exline adtop" style={{ flexWrap: "wrap" }}>{data.doWhat.map((w) => <button key={w.key} type="button" className={what === w.key ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setWhat(w.key)}>{w.text}</button>)}</div>
      {what === "exam" && <>
        <div className="exhint adtop">الامتحان:</div>
        <div className="exline" style={{ flexWrap: "wrap" }}>{chs.map((c) => <button key={c} type="button" className={ch === c ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setCh(c)}>{c}</button>)}</div>
        {ch && <select className="tmtext" value={exam} onChange={(e) => setExam(Number(e.target.value))}><option value={0}>اختار الامتحان</option>{data.exams.filter((e) => e.chapter === ch).map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select>}
        <div className="exhint adtop">اليوم والساعة:</div>
        <input className="tmtext" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        <div className="exhint adtop">وين يمتحنون (الحضوري):</div>
        <div className="exline" style={{ flexWrap: "wrap" }}>{[["center", "🏫 بمركزه"], ["ipad", "📱 بالآيباد بمركزه"], ["online", "💻 إلكتروني من بيته"]].map(([k, t]) => <button key={k} type="button" className={place === k ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setPlace(k)}>{t}</button>)}</div>
        <div className="exhint">الطالب الإلكتروني يمتحن من بيته دائماً. يوصله إشعار بالموعد، والامتحان يطلع بـ«📝 امتحاناته».</div>
      </>}
      {what === "early" && <div className="exline adtop">{[["yes", "ويا المراجعات"], ["no", "بدون المراجعات"]].map(([k, t]) => <button key={k} type="button" className={reviews === k ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setReviews(k)}>{t}</button>)}</div>}
      {what === "center" && <select className="tmtext adtop" value={center} onChange={(e) => setCenter(Number(e.target.value))}><option value={0}>اختار المركز الجديد</option>{data.centers.filter((c) => c.id > 0).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      {what === "center" && <div className="exhint">يتغير مركزه ويوصله إشعار. مواعيد امتحاناته تبقى مثل ما هي.</div>}
      {what === "ipad" && <div className="exhint adtop">للحضوري بس، ومركزه ما يصور الأجوبة بالتلفون. اللي ما ينفع يطلع اسمه وليش.</div>}
      {what === "msg" && <>
        <textarea className="tmtext adtop" rows={4} value={text} placeholder="اكتب رسالتك" onChange={(e) => setText(e.target.value)} />
        <VoiceRec value={voice} onChange={setVoice} onRecording={setRec} btn="exbtn" label="🎙 لو سجّل فويس" />
      </>}
      {what === "list" && <>
        <input className="tmtext adtop" value={listName} maxLength={60} placeholder="اسم القائمة (مثلاً: جماعة امتحان الجمعة)" onChange={(e) => setListName(e.target.value)} />
        {!!data.lists.length && <div className="exline adtop" style={{ flexWrap: "wrap" }}><span className="exhint">لو ضيفهم لقائمة موجودة:</span>{data.lists.map((l) => <button key={l.id} type="button" className="exbtn" style={{ width: "auto" }} onClick={() => setListName(l.name)}>{l.name}</button>)}</div>}
      </>}
      <button type="button" className="exbtn adtop" style={{ width: "auto" }} onClick={() => setShowPeople(!showPeople)}>{showPeople ? "▲" : "▼"} 👥 على منو ({n} من {people.length})</button>
      {showPeople && <div className="adtop">{people.map((pp) => <label key={pp.id} style={{ display: "block", padding: "3px 0" }}><input type="checkbox" checked={!skip.includes(pp.id)} onChange={() => setSkip((x) => (x.includes(pp.id) ? x.filter((y) => y !== pp.id) : [...x, pp.id]))} /> {pp.name}{pp.where && <small> · {pp.where}</small>}</label>)}</div>}
      <div className="exline adtop">
        <button type="button" className="btn" style={{ width: "auto" }} disabled={busy || !ready} onClick={() => { if (confirm(`تطبق «${data.doWhat.find((w) => w.key === what)?.text}» على ${n} طالب؟`)) void go(); }}>⚡ طبّق على {n}</button>
        <button type="button" className="exbtn" style={{ width: "auto" }} onClick={onDone}>إلغاء</button>
      </div>
    </div>
  );
}

/** 🏷 قوائمك: الطلاب اللي حطيتهم من تصويتات، ترجعلهم وقت ما تريد بنفس «⚡ سوّي إلهم» */
function Lists({ data, busy, call }: { data: Data; busy: boolean; call: Call }) {
  const [open, setOpen] = useState<string | null>(null);
  const [doIt, setDoIt] = useState<string | null>(null);
  if (!data.lists.length) return null;
  return (
    <div className="card expad">
      <h2>🏷 قوائمك</h2>
      <div className="exhint">طلاب حطيتهم من تصويتات («⚡ سوّي إلهم» ← «🏷 حطهم بقائمة»). ترجعلهم بأي وقت.</div>
      {data.lists.map((l) => (
        <div key={l.id} className="plres">
          <div className="plrow"><b>{l.name}</b><span>{l.ids.length} طالب</span></div>
          {l.from && <div className="exhint">من: {l.from}</div>}
          <div className="exline adtop" style={{ flexWrap: "wrap" }}>
            <button type="button" className="exbtn" style={{ width: "auto" }} onClick={() => setOpen(open === l.id ? null : l.id)}>👁 الأسماء</button>
            <button type="button" className={doIt === l.id ? "btn" : "exbtn"} style={{ width: "auto" }} onClick={() => setDoIt(doIt === l.id ? null : l.id)}>⚡ سوّي إلهم</button>
            <button type="button" className="exbtn" style={{ width: "auto" }} onClick={() => exportCsv(l.name, l.people)}>📋 صدّر</button>
            <Confirm label="🗑 احذف القائمة" disabled={busy} onYes={() => void call({ action: "listDel", list: l.id })} />
          </div>
          {open === l.id && <ol className="plnames">{l.people.map((pp) => <li key={pp.id}>{pp.name}{pp.where && <small> · {pp.where}</small>}</li>)}</ol>}
          {doIt === l.id && <DoBox people={l.people} data={data} busy={busy} call={call} target={{ list: l.id }} from={`قائمة ${l.name}`} onDone={() => setDoIt(null)} />}
          <DoneLog log={l.log} />
        </div>
      ))}
    </div>
  );
}
