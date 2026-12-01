// 🔢 نفس القيمة بشكل ثاني (طلب الأستاذ 2026-11-25): الذكاء خصم من طالب كاتب «6/4» والحل «3/2».
// الكود يحسب أرقام سطر الطالب الأخير وسطر الحل الأخير. إذا نفس القيم بالضبط بس مكتوبة بشكل ثاني، الخطوة ترجع كاملة.
// الحساب بالكود (مو بالذكاء)، فما يغلط ولا يكلف شي

/** LaTeX أو كتابة الموبايل → نص بسيط ينحسب: \frac{a}{b} → ((a)/(b))، \sqrt{x} → sqrt(x)، π → pi */
function plain(src: string): string {
  let s = String(src ?? "").replace(/\$/g, " ").replace(/\\left|\\right|\\displaystyle|\\,|\\;|\\!|\\quad/g, "").replace(/\\[dt]frac/g, "\\frac");
  // أقواس الـ LaTeX من الداخل للخارج
  for (let k = 0; k < 20; k++) {
    const before = s;
    s = s.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "(($1)/($2))")
      .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, "(($2)^(1/($1)))")
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, "sqrt($1)")
      .replace(/\^\s*\{([^{}]*)\}/g, "^($1)");
    if (s === before) break;
  }
  // باقي الأقواس المعقوفة (تجميع بس) بعد ما خلصت الكسور والجذور
  for (let k = 0; k < 20 && /\{[^{}]*\}/.test(s); k++) s = s.replace(/\{([^{}]*)\}/g, "($1)");
  const sup: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => `^(${[...m].map((c) => sup[c]).join("")})`);
  return s.replace(/\\pi|π/g, "pi").replace(/\\cdot|\\times|×|·/g, "*").replace(/÷/g, "/").replace(/\\pm|±|\+-/g, "±")
    .replace(/√\s*\(/g, "sqrt(").replace(/√\s*(\d+(?:\.\d+)?)/g, "sqrt($1)").replace(/[−–]/g, "-").replace(/٫/g, ".")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
}

/** يحسب تعبير أرقام بس (+ - * / ^ أقواس sqrt pi، والضرب بلا علامة مثل 2pi). null إذا بيه حرف ثاني */
export function evalNum(expr: string): number | null {
  const t = expr.replace(/\s+/g, "");
  if (!t || /[^0-9.+\-*/^()a-z]/.test(t) || /[a-z]/.test(t.replace(/sqrt|pi/g, ""))) return null;
  let i = 0;
  const peek = () => t[i];
  const num = (): number => {
    if (peek() === "(") { i++; const v = add(); if (peek() !== ")") throw 0; i++; return v; }
    if (t.startsWith("sqrt", i)) { i += 4; const v = atom(); return Math.sqrt(v); }
    if (t.startsWith("pi", i)) { i += 2; return Math.PI; }
    const m = /^\d+(?:\.\d+)?|^\.\d+/.exec(t.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return Number(m[0]);
  };
  const atom = (): number => { let v = num(); while (peek() === "^") { i++; v = v ** unary(); } return v; };
  const unary = (): number => (peek() === "-" ? (i++, -unary()) : peek() === "+" ? (i++, unary()) : atom());
  const mul = (): number => {
    let v = unary();
    for (;;) {
      const c = peek();
      if (c === "*") { i++; v *= unary(); }
      else if (c === "/") { i++; v /= unary(); }
      else if (c === "(" || (c && /[0-9.]/.test(c)) || t.startsWith("sqrt", i) || t.startsWith("pi", i)) v *= atom();   // 2pi ، 3sqrt(2)
      else return v;
    }
  };
  const add = (): number => { let v = mul(); for (;;) { if (peek() === "+") { i++; v += mul(); } else if (peek() === "-") { i++; v -= mul(); } else return v; } };
  try { const v = add(); return i === t.length && Number.isFinite(v) ? v : null; } catch { return null; }
}

/** كل القيم بسطر: يتقسم على = و، و; و→ والكلام، و± تطلع قيمتين */
export function valuesOf(line: string): number[] {
  const s = plain(line);
  const out: number[] = [];
  for (const raw of s.split(/=|,|،|;|→|\\to|\\Rightarrow|\\therefore|[؀-ۿ]+|\b(?!sqrt|pi)[A-Za-z]+\b|\\[A-Za-z]+/)) {
    let c = (raw ?? "").trim();
    if (!c) continue;
    // قوس النقطة «(1» و«3/2)» بعد القسمة على الفارزة
    while (c.startsWith("(") && (c.match(/\(/g)?.length ?? 0) > (c.match(/\)/g)?.length ?? 0)) c = c.slice(1).trim();
    while (c.endsWith(")") && (c.match(/\)/g)?.length ?? 0) > (c.match(/\(/g)?.length ?? 0)) c = c.slice(0, -1).trim();
    if (!/\d|pi/.test(c)) continue;
    if (c.includes("±")) {
      const [a, b] = [evalNum(c.replace(/±/g, "+")), evalNum(c.replace(/±/g, "-"))];
      if (a === null || b === null) continue;
      out.push(a, b);
    } else { const v = evalNum(c); if (v !== null) out.push(v); }
  }
  return out;
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const lastLine = (t: string) => String(t ?? "").split(/\s;\s|;|\n/).map((x) => x.trim()).filter(Boolean).pop() ?? "";
const squash = (t: string) => plain(t).replace(/[\s()]/g, "");

/** سطر الطالب الأخير نفس قيم سطر الحل الأخير، بس بشكل ثاني (6/4 و3/2)؟ */
export function sameValueOtherForm(scheme: string, student: string): boolean {
  const a = lastLine(scheme), b = lastLine(student);
  if (!a || !b) return false;
  // بالترتيب (مو مرتبة): «x=2، y=3» مو نفس «x=3، y=2»
  const va = valuesOf(a), vb = valuesOf(b);
  if (!va.length || va.length > 6 || va.length !== vb.length) return false;
  if (!va.every((v, k) => close(v, vb[k]))) return false;
  // نفس الكتابة بالضبط: الخصم على شي ثاني (مو على الشكل)، فما نلمسه
  return squash(a) !== squash(b);
}

type StepLike = { text: string; points: number; awarded: number; note: string; w?: string; eq?: 1 };
/** خطوات انخصمت وجواب الطالب نفس القيمة بشكل ثاني: ترجع كاملة وبلا ملاحظة. يرجع عدد اللي رجعت */
export function restoreSameValues(steps: StepLike[]): number {
  let n = 0;
  for (const s of steps) {
    if (s.awarded >= s.points || !s.w || !sameValueOtherForm(s.text, s.w)) continue;
    s.awarded = s.points; s.note = ""; s.eq = 1; n++;
  }
  return n;
}

// ---------- 🔢 الجواب النهائي مو نفس جوابك (2026-12-01، طلبه: «سويها إنت» بدون ما نمس محرك مؤمل)
// الذكاء انطى الخطوة الأخيرة درجة كاملة بس الحساب يلگي جواب الطالب غير جواب الحل: ما نغير الدرجة، بس السؤال
// يصير «⚠️ ما متأكد» حتى قصي العميري يشوفه. الحساب بالكود (مو بالذكاء)، فما يكلف شي.
// يحكم بس إذا متأكد: أرقام (2/3، √2، π/4، ±3) لو تعبير بمتغير واحد (3x^2+2، sin 2x). اللي بيه ثابت التكامل c ما يحكم بيه.

const FN = ["sqrt", "sin", "cos", "tan", "sec", "csc", "cot", "ln", "log", "exp"];
/** يحسب تعبير بيه متغير واحد (x أو غيره)، دوال، pi وe. null إذا ما انفهم */
export function evalAt(expr: string, v: string, x: number): number | null {
  const t = expr.replace(/\s+/g, "");
  let i = 0;
  const peek = () => t[i];
  const fnAt = (): string | null => FN.find((f) => t.startsWith(f, i)) ?? null;
  const num = (): number => {
    if (peek() === "(" || peek() === "|") {
      const close = peek() === "(" ? ")" : "|";
      i++; const val = add(); if (peek() !== close) throw 0; i++;
      return close === "|" ? Math.abs(val) : val;
    }
    const f = fnAt();
    if (f) {
      i += f.length;
      let pw = 1;
      if (peek() === "^") { i++; pw = unary(); }      // sin^2 x
      // «cos 2x» تعني cos(2x): بلا قوس، الضرب اللاصق كله يروح للدالة (لحد علامة أو دالة ثانية)
      let a = atom();
      if (t[i - 1] !== ")") while (peek() !== "|" && !fnAt() && startsAtom()) a *= atom();
      const r = f === "sqrt" ? Math.sqrt(a) : f === "sin" ? Math.sin(a) : f === "cos" ? Math.cos(a) : f === "tan" ? Math.tan(a)
        : f === "sec" ? 1 / Math.cos(a) : f === "csc" ? 1 / Math.sin(a) : f === "cot" ? 1 / Math.tan(a) : f === "exp" ? Math.exp(a) : Math.log(a) / (f === "log" ? Math.LN10 : 1);
      return r ** pw;
    }
    if (t.startsWith("pi", i)) { i += 2; return Math.PI; }
    if (v && t.startsWith(v, i)) { i += v.length; return x; }
    if (peek() === "e") { i++; return Math.E; }
    const m = /^\d+(?:\.\d+)?|^\.\d+/.exec(t.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    return Number(m[0]);
  };
  const atom = (): number => { let b = num(); while (peek() === "^") { i++; b = b ** unary(); } return b; };
  const unary = (): number => (peek() === "-" ? (i++, -unary()) : peek() === "+" ? (i++, unary()) : atom());
  const startsAtom = () => { const c = peek(); return c === "(" || c === "|" || (!!c && /[0-9.]/.test(c)) || !!fnAt() || t.startsWith("pi", i) || (!!v && t.startsWith(v, i)) || c === "e"; };
  const mul = (): number => {
    let r = unary();
    for (;;) {
      const c = peek();
      if (c === "*") { i++; r *= unary(); } else if (c === "/") { i++; r /= unary(); }
      else if (c !== "|" && startsAtom()) r *= atom();
      else return r;
    }
  };
  const add = (): number => { let r = mul(); for (;;) { if (peek() === "+") { i++; r += mul(); } else if (peek() === "-") { i++; r -= mul(); } else return r; } };
  try { const r = add(); return i === t.length && Number.isFinite(r) ? r : null; } catch { return null; }
}

/** أجوبة السطر الأخير: اللي بعد آخر = بكل جزء (x = 2 , x = -2 → «2» و«-2»)، بلا كلام ولا وحدات، و± تصير اثنين */
function answersOf(line: string): string[] {
  const s = plain(lastLine(line)).replace(/\\(sin|cos|tan|sec|csc|cot|ln|log|exp)\b/g, "$1").replace(/\\cdot/g, "*");
  const out: string[] = [];
  for (const seg of s.split(/,|،|;|\bor\b|\s(?:أو|او|و)\s/)) {
    let r = (seg.split("=").pop() ?? "").replace(/[؀-ۿ]+/g, " ").replace(/\b(cm|mm|km|m|sec|s|units?|unit|degrees?)\b(\^?\(?\d\)?)?/gi, " ").replace(/°/g, "").trim();
    if (!r) continue;
    if (r.includes("±")) out.push(r.replace(/±/g, "+"), r.replace(/±/g, "-"));
    else out.push(r);
  }
  return out;
}
const varOf = (e: string) => [...new Set((e.replace(new RegExp(FN.join("|"), "g"), "").replace(/pi/g, "").match(/[a-df-z]/gi) ?? []))];

/** جواب الطالب النهائي غير جواب الحل بالحساب، وإحنا متأكدين؟ (false إذا ما انحسب أو بيه شك) */
export function finalDiffers(scheme: string, student: string): boolean {
  const a = answersOf(scheme), b = answersOf(student);
  if (!a.length || !b.length || a.length > 6 || a.length !== b.length) return false;
  // أرقام: نفس القيم بأي ترتيب
  const na = a.map((x) => evalAt(x, "", 0)), nb = b.map((x) => evalAt(x, "", 0));
  if (na.every((x) => x !== null) && nb.every((x) => x !== null)) {
    const sa = (na as number[]).slice().sort((p, q) => p - q), sb = (nb as number[]).slice().sort((p, q) => p - q);
    return !sa.every((x, k) => close(x, sb[k]));
  }
  // تعبير بمتغير واحد (جواب وحيد): نفس القيمة بكم نقطة. ثابت التكامل c ما نحكم بيه
  if (a.length !== 1) return false;
  const va = varOf(a[0]), vb = varOf(b[0]);
  if (va.length !== 1 || vb.length !== 1 || va[0] !== vb[0] || /^c$/i.test(va[0])) return false;
  let checked = 0, diff = 0;
  for (const x of [0.37, 0.81, 1.53, 2.29, 3.11]) {
    const p = evalAt(a[0], va[0], x), q = evalAt(b[0], va[0], x);
    if (p === null || q === null) continue;
    checked++;
    if (Math.abs(p - q) > 1e-6 * Math.max(1, Math.abs(p), Math.abs(q))) diff++;
  }
  return checked >= 3 && diff === checked;
}
