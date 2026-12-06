"use client";
// شاشات التنبيهات داخل صفحة المتجر: موافقة، أو ترتيب كلمات الجملة (رجعت بدل «املأ الفراغات»، طلبه 2026-11-24)
import { useState, type ReactNode } from "react";
import { haptic } from "./shared";

/** «2 من 3»: شريط خطوات فوگ مثل التسجيل (الشكل ١ اللي اختاره 2026-12-06): الحالية ذهبي، المخلصة ذهبي غامق، وتحت الحالية «الخطوة 2 من 3» */
function StepBar({ step }: { step: string }) {
  const m = /(\d+)\s*من\s*(\d+)/.exec(step);
  if (!m) return <small className="agstep">{step}</small>;
  const n = Number(m[1]), of = Number(m[2]);
  return (
    <div className="agsteps" aria-label={`الخطوة ${n} من ${of}`}>
      {Array.from({ length: of }, (_, i) => <span key={i} className={i + 1 < n ? "done" : i + 1 === n ? "on" : ""}><i />{i + 1 === n ? `الخطوة ${n} من ${of}` : ""}</span>)}
    </div>
  );
}
const noEmoji = (t: string) => t.replace(/^(⚠️|✅|✍️)\s*/, "");

function shuffled(sentence: string) {
  const w = sentence.split(" ");
  do {
    for (let i = w.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [w[i], w[j]] = [w[j], w[i]];
    }
  } while (w.join(" ") === sentence);
  return w;
}

// 🎨 الشكل ١ (اختاره قصي العميري 2026-12-06): بطاقة بخط ذهبي فوگ ورمز ⚠، وزر مثل زر الكيبورد (بلا ✅ الأخضر)
export function AgreeNotice({ step, title = "⚠️ تنبيه مهم", children, onOk, okLabel = "✅ موافق", other }: { step?: string; title?: string; children: ReactNode; onOk: () => void; okLabel?: string; other?: ReactNode }) {
  return (
    <div className="agwrap agin">
      {step && <StepBar step={step} />}
      <div className="agcard2">
        <div className="agic">⚠</div>
        <div className="agttl">{noEmoji(title)}</div>
        <p className="agtext2">{children}</p>
      </div>
      <button type="button" className="agkey" onClick={() => { haptic(); onOk(); }}>{noEmoji(okLabel)}</button>
      {other}
    </div>
  );
}

export function WordOrder({ step, sentence, onDone, title = "✍️ رتب الجملة", intro = "حتى بعدين لا تگول آني ما انتبهت على التعليمات، عيد ترتيبها بنفسك.", okLabel = "✅ موافق" }: { step?: string; sentence: string; onDone: () => void; title?: string; intro?: string; okLabel?: string }) {
  const [pool, setPool] = useState(() => shuffled(sentence));
  const [picked, setPicked] = useState<number[]>([]);
  const [wrong, setWrong] = useState(false);
  const built = picked.map((i) => pool[i]).join(" ");
  const done = built === sentence;

  function pick(i: number) {
    haptic();
    const next = [...picked, i];
    setWrong(false);
    if (next.length === pool.length && next.map((x) => pool[x]).join(" ") !== sentence) {
      setPool(shuffled(sentence));
      setPicked([]);
      setWrong(true);
    } else setPicked(next);
  }
  return (
    <div className="agwrap agin">
      {step && <StepBar step={step} />}
      <div className="agcard2">
        <div className="agttl">{title}</div>
        <p className="agtext2">{sentence}</p>
      </div>
      {/* الجملة جوه المربع لحد ما يدوس أول كلمة، والكلمة اللي يدوسها بالمربع تنمسح وترجع جوه */}
      <div className={"agcard2 agbuilt2" + (done ? " ok" : "")} aria-live="polite">
        {!picked.length ? <span className="agph">✍️ {intro}</span> : done ? built : picked.map((i, k) => (
          <button type="button" key={k} className="agchip2" aria-label={`امسح ${pool[i]}`} onClick={() => { haptic(); setPicked(picked.filter((_, j) => j !== k)); }}>{pool[i]}</button>
        ))}
      </div>
      {!done && !!picked.length && (
        <div className="agfix2">
          <button type="button" className="aglink" onClick={() => { haptic(); setPicked(picked.slice(0, -1)); }}>↩️ رجّع كلمة</button>
          <button type="button" className="aglink" onClick={() => { haptic(); setPicked([]); }}>🗑 امسح الكل</button>
        </div>
      )}
      {wrong && <div className="agwrong">⚠️ الترتيب غلط، رتبها مرة ثانية.</div>}
      {!done && (
        <div className="agwords2">
          {pool.map((w, i) => !picked.includes(i) && <button type="button" key={i} className="agtile" onClick={() => pick(i)}>{w}</button>)}
        </div>
      )}
      <button type="button" className="agkey" disabled={!done} onClick={() => { haptic(); onDone(); }}>{noEmoji(okLabel)}</button>
    </div>
  );
}
