"use client";
// محطة طباعة الليبل بمتصفح Bluefy: متصلة بطابعة البلوتوث، والكاميرا مفتوحة.
// أول ما يبين كود الطالب ينسجل حضوره وينطبع ليبله مباشرة
import jsQR from "jsqr";
import { useEffect, useRef, useState } from "react";
import { deviceApp } from "../../../lib/deviceApp.ts";
import { isStudentQr } from "../../../lib/studentQr.ts";
import { PaperSend } from "../PaperSend";

const SERVICES = ["000018f0-0000-1000-8000-00805f9b34fb", "e7810a71-73ae-499d-8c15-faa9aef0c3f2"];
const MM = 8;   // 8 نقاط بالملم
type Job = { id: number; name: string; b64: string };
// late: يحتاج قرار (جاي بغير وقته wrongTime، لو من مركز ثاني away). exc: هذا الحساب عنده صلاحية الاستثناء
type Card = { item: number; name: string; exam: string; print: string; paper?: string; at: string; already: boolean; late?: boolean; printed?: boolean; wrongTime?: boolean; away?: string; exc?: boolean; special?: string };
const SPECIAL: Record<string, string> = { fast: "⭐ طالب استثنائي لأنه يسرّع (جدوله خاص)", early: "⭐ طالب استثنائي لأنه يسرّع (مقدِّم هذا الامتحان قبل جماعته)", slow: "⭐ طالب استثنائي لأنه يبطئ (جدول بطيء)" };
type Leave = { item: number; name: string; exam: string; n: number; at: string };
type Reply = { job?: Job | null; card?: Card; ok?: boolean; pos?: { dx: number; dy: number }; exc?: boolean; leaves?: Leave[] };

const why = (e: unknown) => (e as Error)?.message || String(e);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function StationClient() {
  const [status, setStatus] = useState("ماكو اتصال بالطابعة");
  const [ready, setReady] = useState(false);
  const [camera, setCamera] = useState(false);
  const [camErr, setCamErr] = useState("");
  const [count, setCount] = useState(0);
  const [last, setLast] = useState<Card | null>(null);
  // الجايين بغير وقتهم: كل واحد قراره لحاله، والكاميرا تبقى تقرا غيرهم (طلبه 2026-11-28: «ما أريد يرتبط قرار الطالب اللي بعده باللي قبله»)
  const [pendings, setPendings] = useState<Card[]>([]);
  // 🚪 طلاب سجلت حضورهم وطلعوا برا صفحة الامتحان (طلبه 2026-11-28)
  const [leaves, setLeaves] = useState<Leave[]>([]);
  const drop = (item: number) => setPendings((l) => l.filter((x) => x.item !== item));
  const [num, setNum] = useState("");
  const [pos, setPos] = useState({ dx: 0, dy: 0 });
  const video = useRef<HTMLVideoElement>(null);
  const dev = useRef<any>(null);
  const ch = useRef<any>(null);
  const busy = useRef(false);
  const attaching = useRef(false);
  const chunk = useRef(180);
  const seen = useRef({ code: "", at: 0 });
  // الكاميرا بعدها على نفس الطالب: سطر صغير تحت النتيجة، والنتيجة نفسها تبقى (طلبه 2026-11-28: الجاي بغير وقته
  // چان يطلع «توه انقرا» بداله، لأن الكاميرا تقرا نفس الكود بعد ربع ثانية وتمسح رسالته)
  const [same, setSame] = useState(false);
  const sameOff = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { void api({ action: "pos" }).then((r) => { if (r.pos) setPos(r.pos); }).catch(() => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  function move(dx: number, dy: number) {
    const next = { dx: Math.max(-80, Math.min(80, pos.dx + dx)), dy: Math.max(-80, Math.min(80, pos.dy + dy)) };
    setPos(next);
    void api({ action: "pos", ...next }).catch((e) => setStatus(`⚠️ ما انحفظ الضبط: ${why(e)}`));
  }

  async function api(body: Record<string, unknown>): Promise<Reply> {
    const station = new URLSearchParams(location.search).get("k") ?? "";
    const res = await fetch("/api/attend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ station, ...body }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error ?? "صار خطأ بالسيرفر");
    return j;
  }
  /** اتصال واحد بالوكت، ويعيد المحاولة: الأندرويد أحياناً يفصل بأول لحظة بعد الاتصال */
  async function attach() {
    if (attaching.current) return;
    attaching.current = true;
    try {
      for (let n = 1; ; n++) {
        try {
          const gatt = await dev.current.gatt.connect();
          await sleep(700);
          const s = await gatt.getPrimaryService(SERVICES[0]);
          ch.current = (await s.getCharacteristics()).find((c: any) => c.properties.write) ?? null;
          if (!ch.current) throw new Error("الطابعة ما تقبل الكتابة");
          break;
        } catch (e) {
          ch.current = null;
          if (n >= 4) throw e;
          setStatus(`⏳ دا أحاول أتصل (${n + 1} من 4)...`);
          try { dev.current.gatt.disconnect(); } catch { /* مو متصلة */ }
          await sleep(1000 * n);
        }
      }
      setReady(true);
      setStatus("✅ متصلة بالطابعة");
    } finally { attaching.current = false; }
  }
  async function connect() {
    // تطبيق جهاز البيع (طابعة ليبل داخلية): ماكو بلوتوث، الطباعة تروح للطابعة مباشرة
    const app = deviceApp();
    if (app) {
      if (!app.printerReady()) { setStatus("⚠️ طابعة الجهاز مو جاهزة، طفي التطبيق وشغله مرة ثانية"); return; }
      ch.current = { device: true };
      setReady(true); setStatus("✅ طابعة الجهاز جاهزة"); setCamera(true);
      return;
    }
    const bt = (navigator as any).bluetooth;
    if (!bt) { setStatus("⚠️ افتح هاي الصفحة بمتصفح Bluefy"); return; }
    try {
      dev.current = await bt.requestDevice({ filters: [{ namePrefix: "Thermal" }], optionalServices: SERVICES });
      dev.current.addEventListener("gattserverdisconnected", () => { ch.current = null; setReady(false); setStatus("⚠️ انقطع الاتصال، دا أرجع أتصل..."); });
      await attach();
      setCamera(true);
    } catch (e) { setStatus(`⚠️ ما انربطت: ${why(e)}`); }
  }
  // الطابعة تاخذ ليبل وحد بالوكت: كل كتابة تنتظر اللي قبلها، حتى لو جت من مكانين
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  function write(job: Job) {
    const p = chain.current.then(() => writeRaw(job));
    chain.current = p.catch(() => undefined);
    return p;
  }
  // 🖨 الطباعة بالخلفية (طلبه 2026-11-28: «أكو تأخير بالإرسال، أريد أمشي الطلاب بسرعة»): القراية تگول «انقرا، عبّر على اللي بعده»
  // فوراً، والليبلات تنطبع وحدة وراء الثانية بطابور، والكاميرا تكمل تقرا
  const waiting = useRef(0);
  const [printing, setPrinting] = useState("");
  function printBg(job: Job, item: number, name: string) {
    waiting.current++;
    setPrinting(`🖨 دا يطبع: ${name}${waiting.current > 1 ? ` (وراه ${waiting.current - 1})` : ""}`);
    void write(job).then(async () => {
      await api({ action: "printed", id: item }).catch(() => undefined);
      waiting.current--;
      setPrinting(waiting.current ? `🖨 باقي ${waiting.current} ليبل ينطبع` : `✅ آخر ليبل انطبع: ${name}`);
    }, (e) => {
      waiting.current--;
      setPrinting(`⚠️ ما انطبع ليبل ${name}: ${why(e)}. دوس «🏷 اطبع ليبل مرة ثانية» على كارته`);
    });
  }
  async function writeRaw(job: Job) {
    if (ch.current?.device) {
      const err = deviceApp()!.printTspl(job.b64);
      if (err) throw new Error(`الطابعة: ${err}`);
      setCount((n) => n + 1);
      return;
    }
    const bytes = Uint8Array.from(atob(job.b64), (x) => x.charCodeAt(0));
    for (let i = 0; i < bytes.length;) {
      const part = bytes.slice(i, i + chunk.current);
      try { await (ch.current.writeValueWithResponse ? ch.current.writeValueWithResponse(part) : ch.current.writeValue(part)); }
      catch (e) {
        if (i === 0 && chunk.current > 20) { chunk.current = chunk.current === 180 ? 100 : 20; continue; }
        throw e;
      }
      i += part.length;
      await sleep(4);
    }
    setCount((n) => n + 1);
  }
  /** شغلة وحدة بالوكت: حتى ليبلين ما يتداخلون بالطابعة */
  async function once(run: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try { await run(); } catch (e) { setStatus(`⚠️ ${why(e)}`); await sleep(1200); } finally { busy.current = false; }
  }
  // الحضور ينسجل حتى لو الطابعة مو متصلة (طالب الآيباد والجاي بغير وقته ما يحتاجون طابعة)، وإذا يحتاج ليبل يگله يتصل ويطبعه
  const noPrinter = (name: string) => setStatus(`✅ انسجل حضور ${name}، بس الطابعة مو متصلة: اتصل بيها ودوس «🏷 اطبع ليبل مرة ثانية»`);
  const handle = (code: string) => once(async () => {
    setLast(null);
    setStatus("⏳ دا يسجل الحضور...");
    const r = await api({ action: "scan", code });
    const c = r.card!;
    if (c.late) {
      setPendings((l) => [{ ...c, exc: !!r.exc }, ...l.filter((x) => x.item !== c.item)]);
      setStatus(`${c.away ? `🏫 ${c.name}: من مركز ثاني (${c.away})` : `⏰ ${c.name}: جاي بغير وقته`}. كارته تحت، تقرر عليه وقت ما تريد، وكمل باللي بعده`);
      return;
    }
    setLast(c);
    if (r.job && !ch.current) { noPrinter(c.name); return; }
    if (r.job) {
      try { navigator.vibrate?.(80); } catch { /* ما يهتز */ }
      setStatus(`✅ انقرا: ${c.name}. عبّر على اللي بعده، ليبله دا ينطبع`);
      printBg(r.job, c.item, c.name);
    } else setStatus((c.special ? SPECIAL[c.special] + ". " : "") + (c.print === "phone" ? `✅ تم تسجيل حضور ${c.name}. 📱 يمتحن بتلفونه: أسئلته تنفتح هسه بتلفونه وحدها، لا تطبعله شي` : c.print === "ipad" ? `✅ تم تسجيل حضور ${c.name}. 📱 يمتحن بالآيباد: أسئلته تنفتح هسه بالآيباد مالته وحدها، لا تطبعله شي` : c.printed ? `⚠️ ${c.name}: مطبوع له ليبل` : c.already ? `⚠️ ${c.name}: كان مسجل حضوره` : `✅ انسجل ${c.name}. مركزه يطبع ورقة كاملة`));
  });
  /** قرار الجاي بغير وقته: لكل طالب لحاله */
  const decide = (c: Card, allow: boolean) => once(async () => {
    if (!allow) {
      await api({ action: "rejectLate", item: c.item });
      drop(c.item);
      setStatus(`❌ انرفض: ${c.name}`);
      return;
    }
    const r = await api({ action: "except", item: c.item });
    drop(c.item);
    setLast(r.card!);
    if (r.job && !ch.current) { noPrinter(c.name); return; }
    if (r.job) { setStatus(`🖨 دا يطبع: ${c.name}`); await write(r.job); await api({ action: "printed", id: c.item }); setStatus(`✅ انطبع: ${c.name}`); }
    else setStatus(`✅ انسجل ${c.name} باستثناء`);
  });
  const reprint = (item: number, force = false) => once(async () => {
    if (!ch.current) { setStatus("⚠️ اتصل بالطابعة أول"); return; }
    const r = await api({ action: "reprint", item, force });
    if (r.job) { setStatus(`🖨 دا يطبع: ${r.job.name}`); await write(r.job); setStatus(`✅ انطبع: ${r.job.name}`); }
  });
  // 🎯 معايرة الطابعة (طلبه 2026-11-28: «أول ليبل طلع فارغ، وطلع زاحف»): الطابعة تمشي كم ليبل وتقيس الفراغ بيناتهم،
  // فتعرف وين يبدي كل ليبل. مرة وحدة بعد ما يحط رول جديد
  const calibrate = () => once(async () => {
    if (!ch.current) { setStatus("⚠️ اتصل بالطابعة أول"); return; }
    setStatus("🎯 دا تعاير: تطلع كم ليبل فارغة، عادي");
    await write({ id: 0, name: "", b64: btoa("GAPDETECT\r\n") } as Job);
    setStatus("✅ خلصت المعايرة. اطبع ليبل تجربة وشوف");
  });
  const testLabel = () => once(async () => {
    if (!ch.current) { setStatus("⚠️ اتصل بالطابعة أول"); return; }
    const r = await api({ action: "test" });
    if (r.job) { setStatus("🖨 دا يطبع ليبل تجربة"); await write(r.job); setStatus("✅ انطبع ليبل التجربة"); }
  });

  // 🚪 كل 5 ثواني: منو طلع برا صفحة الامتحان من الطلاب اللي سجلت حضورهم. يهتز الجهاز من يطلع واحد جديد
  useEffect(() => {
    let known = "";
    const t = setInterval(() => {
      void api({ action: "leaves" }).then((r) => {
        const l = r.leaves ?? [];
        const sig = l.map((x) => `${x.item}:${x.n}`).join();
        if (sig && sig !== known) { try { navigator.vibrate?.([300, 150, 300]); } catch { /* ما يهتز */ } }
        known = sig;
        setLeaves(l);
      }).catch(() => undefined);
    }, 5000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // الليبلات اللي تنرسل من صفحة الحضوري بتليگرام
  useEffect(() => {
    const t = setInterval(() => void once(async () => {
      if (!ch.current && dev.current && !attaching.current) await attach();
      if (!ch.current) return;
      const r = await api({ action: "next" });
      if (!r.job) return;
      setStatus(`🖨 دا يطبع: ${r.job.name}`);
      await write(r.job);
      await api({ action: "done", id: r.job.id });
      setStatus(`✅ انطبع: ${r.job.name}`);
    }), 3000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** كود صحيح لطالب: ينطبع فوراً أول مرة. نفس الكود ما ينقرا مرة ثانية خلال 8 ثواني */
  function found(raw: string) {
    if (!isStudentQr(raw)) return;
    const now = Date.now();
    // نفس الكود مرة ثانية خلال 8 ثواني: ما ينطبع مرتين، ويگله بدل ما يسكت
    // نفس الكود والكاميرا بعدها عليه: ما ينطبع مرتين، ونتيجته تبقى مكتوبة. ما دام الكاميرا عليه ما ينقرا مرة ثانية،
    // ومن تشيلها عنه 8 ثواني وترجعها ينقرا من جديد
    if (seen.current.code === raw && now - seen.current.at < 8000) { seen.current.at = now; setSame(true); if (sameOff.current) clearTimeout(sameOff.current); sameOff.current = setTimeout(() => setSame(false), 1500); return; }
    seen.current = { code: raw, at: now };
    setSame(false);
    void handle(raw);
  }
  useEffect(() => {
    if (!camera) return;
    let stream: MediaStream | null = null, timer: ReturnType<typeof setInterval> | null = null, off = false;
    const canvas = document.createElement("canvas");
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
        if (off) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setCamErr("");
        // قارئ الكيو آر الداخلي مال أندرويد (جهاز البيع وكروم) أسرع وأدق بهواية، وإذا ما موجود القارئ القديم بدقة أعلى (طلبه 2026-11-28: «ما يقرا»)
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        let det: { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> } | null = null;
        try { det = BD ? new BD({ formats: ["qr_code"] }) : null; } catch { det = null; }
        let reading = false;
        timer = setInterval(() => {
          if (busy.current || !v.videoWidth || reading) return;
          // كل مرة صورة جديدة من الكاميرا (رسمها بالكانفس): بجهاز البيع القراية من الفيديو مباشرة چانت تبقى على أول صورة
          // فتظل تقرا أول طالب («توه انقرا») حتى لو وجهها على غيره (طلبه 2026-11-28)
          const s = Math.min(1, 1280 / v.videoWidth);
          canvas.width = v.videoWidth * s; canvas.height = v.videoHeight * s;
          const g = canvas.getContext("2d", { willReadFrequently: true })!;
          g.drawImage(v, 0, 0, canvas.width, canvas.height);
          if (det) {
            reading = true;
            void det.detect(canvas).then((codes) => {
              const raw = codes.map((c) => c.rawValue).filter(Boolean);
              // أكثر من كود بالصورة: الجديد أول
              const pick = raw.find((x) => x !== seen.current.code) ?? raw[0];
              if (pick) found(pick);
            }).catch(() => { det = null; }).finally(() => { reading = false; });
            return;
          }
          const d = g.getImageData(0, 0, canvas.width, canvas.height);
          const r = jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" });
          if (r?.data) found(r.data);
        }, 250);
      } catch (e) { setCamErr(why(e)); setCamera(false); }
    })();
    return () => { off = true; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [camera]); // eslint-disable-line react-hooks/exhaustive-deps

  /** إذا Bluefy ما فتح الكاميرا الحية: تصور الكود صورة */
  async function photo(f: File | undefined) {
    if (!f) return;
    try {
      const url = URL.createObjectURL(f);
      const im = new Image();
      await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = url; });
      const s = Math.min(1, 1600 / im.width);
      const canvas = document.createElement("canvas");
      canvas.width = im.width * s; canvas.height = im.height * s;
      const g = canvas.getContext("2d")!;
      g.drawImage(im, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      // القارئ الداخلي أول (أدق)، وبعدين القديم
      let code = "";
      try {
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(s: CanvasImageSource): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        if (BD) code = (await new BD({ formats: ["qr_code"] }).detect(canvas)).map((c) => c.rawValue).find((x) => isStudentQr(x)) ?? "";
      } catch { /* القديم */ }
      if (!code) { const d = g.getImageData(0, 0, canvas.width, canvas.height); code = jsQR(d.data, d.width, d.height, { inversionAttempts: "attemptBoth" })?.data ?? ""; }
      const r = { data: code };
      if (r?.data && isStudentQr(r.data)) { seen.current = { code: "", at: 0 }; found(r.data); }
      else setStatus("⚠️ ما انقرا الكيو آر. قرب الكاميرا وصور مرة ثانية");
    } catch (e) { setStatus(`⚠️ ${why(e)}`); }
  }
  const mm = (dots: number) => dots / MM;
  return (
    <div className="wrap">
      <div className="card expad">
        <div className="exlabel">🖨 محطة طباعة الليبل</div>
        {leaves.map((x) => (
          <div key={x.item} className="atcard" style={{ borderColor: "#d32f2f", background: "#3a1414" }}>
            <b style={{ color: "#ffb4ab", fontSize: 18 }}>🚪 {x.name} طلع برا صفحة الامتحان</b>
            <div className="exhint">{x.exam} · الساعة <span dir="ltr">{x.at}</span>{x.n > 1 ? ` · المرة ${x.n}` : ""}</div>
            <div className="exhint">يمتحن بالآيباد وإنت سجلت حضوره. روح شوفه.</div>
            <button type="button" className="btn adtop" onClick={() => void api({ action: "leaveSeen", item: x.item }).then((r) => setLeaves(r.leaves ?? []))}>👀 شفته</button>
          </div>
        ))}
        <div className="exhint atok" style={{ fontSize: 17 }}>{status}</div>
        {printing && <div className="exhint">{printing}</div>}
        {same && camera && <div className="exhint">👀 الكاميرا بعدها على نفس الطالب. وجهها على اللي بعده</div>}
        {/* ⏰ ينتظرون قرار (طلبه 2026-11-28: «منزل هالقد جوه»): فوگ جوه النتيجة. كل كارت باسم طالبه، والقرار لكل واحد لحاله.
            الاستثناء بس للمشتري اللي عنده امتحان: جاي بغير وقته لو من مركز ثاني. غير المشترك ما يطلعله كارت أصلاً */}
        {!!pendings.length && <div className="exlabel adtop">⏳ ينتظرون قرارك</div>}
        {pendings.map((c) => (
          <div key={c.item} className="atcard">
            <b>{c.name}</b>
            {c.away && <div className="exhint exbad">🏫 من مركز ثاني: {c.away}</div>}
            {(c.wrongTime || !c.away) && <div className="exhint exbad">⏰ جاي بغير وقته. موعده: <span dir="ltr">{c.at}</span></div>}
            <div className="exhint">{c.exam}</div>
            {!!c.special && <div className="exhint atstar">{SPECIAL[c.special]}</div>}
            {!c.exc && <div className="exhint">🔒 هذا الحساب ما عنده صلاحية الاستثناء. قصي العميري يعطيها من 👥 المساعدين ← «🔓 فتح امتحان فايت باستثناء»، وبعدها سد الصفحة وافتحها.</div>}
            <div className="atrow adtop">
              {c.exc && <button type="button" className="btn" onClick={() => void decide(c, true)}>🔓 استثناء، دخّله</button>}
              <button type="button" className="exbtn" onClick={() => void decide(c, false)}>❌ رفض</button>
              <button type="button" className="exbtn" onClick={() => drop(c.item)}>✖ عوفه</button>
            </div>
          </div>
        ))}
        {!ready && <button type="button" className="btn agbtn adtop" onClick={() => void connect()}>🔌 اتصل بالطابعة</button>}
        {count > 0 && <div className="exhint">انطبع: <b>{count}</b></div>}
      </div>
      {ready && (
        <div className="card expad">
          <div className="exlabel">📷 وجه الكاميرا على كيو آر الطالب</div>
          {camera ? <video ref={video} playsInline muted style={{ width: "100%", borderRadius: 12, background: "#000" }} /> : <button type="button" className="btn agbtn adtop" onClick={() => setCamera(true)}>📷 افتح الكاميرا</button>}
          {camErr && <div className="exhint exbad">⚠️ الكاميرا الحية ما انفتحت: {camErr}</div>}
          <label className="exbtn adtop">📸 صور الكيو آر صورة<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void photo(f); }} /></label>
          <div className="atrow adtop">
            <input className="exinput" inputMode="numeric" dir="ltr" aria-label="رقم الطالب" placeholder="رقم الطالب" value={num} onChange={(e) => setNum(e.target.value.replace(/\D/g, ""))} />
            <button type="button" className="exbtn" disabled={!num} onClick={() => { void handle(num); setNum(""); }}>سجل واطبع</button>
          </div>
          {last && (
            <div className="atcard">
              <div className="exhint">آخر طالب انسجل:</div>
              <b>{last.name}</b>
              {last.printed && <div className="exhint exbad">⚠️ هذا الطالب مطبوع له ليبل</div>}
              <div className="exhint">{last.exam}</div>
              {!!last.special && <div className="exhint atstar">{SPECIAL[last.special]}</div>}
              {last.print === "phone" ? <>
                <div className="exhint">📱 يمتحن بتلفونه بالمركز: انسجل حضوره بس، ما ينطبعله ليبل</div>
                <button type="button" className="exbtn adtop" onClick={() => void reprint(last.item, true)}>🔓 استثناء: تلفونه مو وياه، اطبعله ليبل</button>
              </> : last.print === "ipad" ? <>
                <div className="exhint">📱 يمتحن بالآيباد: انسجل حضوره بس، ما ينطبعله ليبل</div>
                <button type="button" className="exbtn adtop" onClick={() => void reprint(last.item, true)}>🔓 استثناء: نسى الآيباد، اطبعله ليبل</button>
              </> : <button type="button" className="exbtn adtop" onClick={() => void reprint(last.item)}>🏷 اطبع ليبل مرة ثانية</button>}
              {(last.print === "phone" || last.print === "ipad") && !!last.paper && <PaperSend token={last.paper} name={last.name} exam={last.exam} />}
            </div>
          )}
        </div>
      )}
      {ready && (
        <details className="card cpch">
          <summary><b>📐 ضبط مكان الطباعة</b> <small className="pdmode">يمين {mm(pos.dx)} ملم · جوة {mm(pos.dy)} ملم</small></summary>
          <div className="expad">
            <div className="exhint">إذا الليبل زاحف، حركه بالأزرار، كل دوسة 1 ملم، وبعدها اطبع تجربة. الضبط ينحفظ ويبقى لكل الطلاب والأيام لحد ما تغيره.</div>
            <div className="atrow adtop">
              <button type="button" className="exbtn" onClick={() => move(-MM, 0)}>⬅️ يسار</button>
              <button type="button" className="exbtn" onClick={() => move(MM, 0)}>➡️ يمين</button>
              <button type="button" className="exbtn" onClick={() => move(0, -MM)}>⬆️ فوك</button>
              <button type="button" className="exbtn" onClick={() => move(0, MM)}>⬇️ جوة</button>
            </div>
            <div className="exhint adtop">إذا أول ليبل يطلع فارغ، لو الليبلات تزحف شوية شوية وحدة ورا الثانية: دوس «🎯 عاير الطابعة» مرة وحدة بعد ما تحط رول جديد. تطلع كم ليبل فارغة وهي تقيس، وبعدها كل ليبل ينطبع بمكانه.</div>
            <button type="button" className="exbtn adtop" onClick={() => void calibrate()}>🎯 عاير الطابعة</button>
            <button type="button" className="btn agbtn adtop" onClick={() => void testLabel()}>🧪 اطبع ليبل تجربة</button>
          </div>
        </details>
      )}
    </div>
  );
}
