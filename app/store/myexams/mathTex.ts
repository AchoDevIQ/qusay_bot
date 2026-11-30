// رياضيات صفحة التصحيح: كتابة الطالب والملزمة تصير LaTeX، وKaTeX يرسمها.
// إذا KaTeX ما گدر يقرا السطر (مثلاً $ بنص الرياضيات، أو \frac(a)(b))، السطر ينكتب نص عادي بلونه، مو مصدر أحمر
import katex from "katex";

/** كتابة الطالب أو الملزمة (x^2 ، sqrt(3) ، 3/(2x)) تصير LaTeX، والكسر بخط أفقي مثل ما ينكتب باليد */
const POW = String.raw`(?:\^\{[^{}]*\}|\^-?[A-Za-z0-9.]+)*`;
// «ln 7/(2√x)»: البسط ln 7 كله، مثل ما يقراها التصحيح (ln(7)/(2√x))، مو 7 بس (من تحديث مؤمل 2026-11-29)
const OPERAND = String.raw`((?:(?<![A-Za-z])(?:ln|log)\s*[A-Za-z0-9.]+|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|\\sqrt\{[^{}]*\}|\\frac\{[^{}]*\}\{[^{}]*\}|[A-Za-z0-9.]+)${POW})`;
const unwrap = (x: string) => (x.startsWith("(") && x.endsWith(")") ? x.slice(1, -1) : x);

/** القوس اللي يبدي عند s[i] = "(": اللي داخله ونهايته، أو null إذا ما ينسد */
function group(s: string, i: number): [string, number] | null {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "(") depth++;
    else if (s[k] === ")" && --depth === 0) return [s.slice(i + 1, k), k + 1];
  }
  return null;
}

/** \frac(a)(b) ← \frac{a}{b}، \sqrt(a) ← \sqrt{a}، x^(2) ← x^{2}، x_(1) ← x_{1} */
export function braceArgs(s: string): string {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const frac = /^\\[dt]?frac\s*\(/.exec(s.slice(i));
    if (frac) {
      const a = group(s, i + frac[0].length - 1);
      if (a) {
        let j = a[1];
        while (s[j] === " ") j++;
        const b = s[j] === "(" ? group(s, j) : null;
        if (b) { out += `\\frac{${braceArgs(a[0])}}{${braceArgs(b[0])}}`; i = b[1]; continue; }
      }
    }
    const arg = /^(\\sqrt|\^|_)\s*\(/.exec(s.slice(i)) ?? (s[i - 1] !== "\\" && !/[A-Za-z]/.test(s[i - 1] ?? "") ? /^(sqrt)\s*\(/.exec(s.slice(i)) : null);
    if (arg) {
      const g = group(s, i + arg[0].length - 1);
      if (g) { out += `${arg[1] === "sqrt" ? "\\sqrt" : arg[1]}{${braceArgs(g[0])}}`; i = g[1]; continue; }
    }
    out += s[i++];
  }
  return out;
}

/** فواصل الرياضيات ($ و \( \) و \[ \]) تنشال: KaTeX يرسم الرياضيات بدونها، وما يقبل $ بداخلها */
export const stripDelimiters = (s: string) => s.replace(/\$+|\\\(|\\\)|\\\[|\\\]/g, " ").replace(/\s{2,}/g, " ").trim();

/** شكل الكتاب العراقي (طلب الأستاذ 2026-11-22): الأس كله مرفوع (x^10 مو x¹0، و^-5)، و«isinθ» = i sinθ،
 *  والدوال sin وcos مستقيمة مثل الكتاب، وtheta وomega رموز */
const FUNCS = /(?<![\\A-Za-z])(sin|cos|tan|sec|csc|cot|ln|log)(?![A-Za-z])/g;
/** «x²» و«x⁻¹» المكتوبة بالآيباد: أس عادي (x^2) حتى ينكتب فوك مثل الكتاب */
const SUP: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "ⁿ": "n" };
const supToPow = (s: string) => s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿ]+/g, (m) => "^" + [...m].map((c) => SUP[c]).join(""));
/** √( ∛( ∜( بأقواس متداخلة («∛((3x-1)²)» من الـ Word): \sqrt{..} و\sqrt[3]{..} */
function roots(s: string): string {
  const re = /([√∛∜])\s*\(/;
  for (let m = re.exec(s), k = 0; m && k < 50; m = re.exec(s), k++) {
    let d = 0, j = m.index + m[0].length - 1;
    for (; j < s.length; j++) { if (s[j] === "(") d++; else if (s[j] === ")" && --d === 0) break; }
    if (j >= s.length) break;
    const n = m[1] === "∛" ? "[3]" : m[1] === "∜" ? "[4]" : "";
    s = s.slice(0, m.index) + `\\sqrt${n}{${roots(s.slice(m.index + m[0].length, j))}}` + s.slice(j + 1);
  }
  return s;
}
export function toTex(p: string) {
  let t = braceArgs(supToPow(stripDelimiters(p)).replace(/(?<![A-Za-z\\])i(sin|cos|tan)(?![A-Za-z])/g, "i $1")
    // «F2(-5,0) & F1(5,0)» و«R\{0}» و«➔»: رموز تنكتب مثل ما هي
    .replace(/(?<!\\)&/g, "\\&").replace(/\\\{([^{}\\]*)\}/g, "\\setminus\\{$1\\}").replace(/➔/g, "→")).replace(/sqrt\(([^()]*)\)/g, "\\sqrt{$1}").replace(/[√∛∜]\s*\(.*$/s, (m) => roots(m)).replace(/√\s*([A-Za-z0-9]+)/g, "\\sqrt{$1}")
    .replace(/π/g, "pi").replace(/=>|⇒|⟹/g, "\\Rightarrow ").replace(/->|→/g, "\\to ").replace(/∓/g, "\\mp ").replace(/±/g, "\\pm ").replace(/−/g, "-").replace(/×/g, "\\times ");
  // جذر كأس: 7^√x تصير 7^{\sqrt{x}} (KaTeX ما يرسم أمر بلا قوس كأس)
  t = t.replace(/\^\s*(\\sqrt(?:\[\d\])?\{[^{}]*\})/g, "^{$1}");
  // الأس اللي أكثر من رقم أو بيه سالب: كله فوك
  t = t.replace(/\^(-?\d+(?:\.\d+)?)/g, (m, x: string) => (x.length > 1 ? `^{${x}}` : m)).replace(/\^-([A-Za-z])/g, "^{-$1}");
  t = t.replace(/\s\*\s|(?<=[\d)])\*(?=[\d(])/g, " \\times ");
  const re = new RegExp(`${OPERAND}\\s*/\\s*${OPERAND}`);
  for (let i = 0; i < 12 && re.test(t); i++) t = t.replace(re, (_, x: string, y: string) => `\\frac{${unwrap(x)}}{${unwrap(y)}}`);
  // «pi» و«π» يصيرن رمز الباي مثل الكتاب (بعد الكسور، حتى pi/4 يصير كسر بيه π)
  // الكلام بداخل \text{...} يبقى كلام: الرموز والدوال برا منه بس
  return wordsAsText(t).split(/(\\text\{[^{}]*\})/).map((x) => (x.startsWith("\\text{") ? x
    : x.replace(/(?<![\\A-Za-z])pi(?![A-Za-z])|(?<=(?:^|[^\\A-Za-z])[a-z])pi(?![A-Za-z])/g, "\\pi ")
      .replace(FUNCS, "\\$1 ").replace(/(?<![\\A-Za-z])(theta|omega|alpha|beta)(?![A-Za-z])/g, "\\$1 "))).join("");
}

/** أسماء الدوال والرموز اللي تبقى رياضيات حتى لو حروفها 3 أو أكثر */
const MATH_WORDS = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "sinh", "cosh", "tanh", "arcsin", "arccos", "arctan", "log", "ln", "exp", "lim", "max", "min", "det", "arg", "mod", "gcd", "lcm", "sqrt", "frac", "pi", "theta", "alpha", "beta", "gamma", "delta", "omega", "infty", "inf"]);
/** الكلمات الإنجليزية (square root both sides) بالرياضيات: KaTeX يشيل المسافات بين الحروف فتلتصق
 *  «squarerootbothsides». الكلمة (4 حروف أو أكثر) أو الكلام (كلمتين أو أكثر) يصير \text{...} بمسافاته.
 *  الحرف الوحيد أو الحرفين (x، dx، xy) واسم الدالة (sin، log) يبقى رياضيات */
export function wordsAsText(t: string): string {
  if (/\\(?:text|mathrm|textbf|operatorname)\b/.test(t)) return t;
  return t.replace(/(?<![\\A-Za-z])[A-Za-z]{3,}(?:\s+[A-Za-z]{3,})*(?![A-Za-z])/g, (m) => {
    const words = m.split(/\s+/);
    if (words.every((w) => MATH_WORDS.has(w.toLowerCase()))) return m;
    if (words.length === 1 && m.length < 4) return m;
    return `\\text{ ${m} }`;
  });
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** HTML الرياضيات، أو null إذا KaTeX ما يگدر يقراها */
export function renderTex(p: string): string | null {
  try { return katex.renderToString(toTex(p), { throwOnError: true, strict: false, output: "html" }); } catch { return null; }
}

const ARROWS = /\s*(?:=>|⇒|⟹|->|→|\\Rightarrow|\\to)\s*/;
/** كل سطر بالخطوة ينرسم؟ (السطر اللي بيه كلام عربي ينكتب نص، فينحسب ماشي) */
export function canRender(text: string): boolean {
  return String(text ?? "").split(/\s*;\s*/).filter(Boolean).every((line) =>
    /[؀-ۿ]/.test(line) || line.split(ARROWS).filter((x) => x.trim()).every((x) => renderTex(x) !== null));
}

/** الرياضيات مرسومة، وإذا ما انقرت: نفس الكتابة نص عادي (بدون $، ومحمية من HTML) */
export const mathHtml = (p: string) => renderTex(p) ?? `<span class="aiplain">${escapeHtml(stripDelimiters(p))}</span>`;
