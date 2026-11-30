"""
LaTeX to the plain notation the engine reads, as the books write it.

Every reader of math text (math_engine/normalizer.normalize_expr, math_engine/finals, math_engine/families) calls
latex_to_plain first, so an answer given in LaTeX ("\\frac{3}{4}", "4\\left(\\cos\\frac{\\pi}{3} + i\\sin\\frac{\\pi}{3}\\right)",
"\\tan^{-1} x + C", "x_{1} = 2,\\ x_{2} = -2", "S = \\{2, -2\\}") is graded exactly like the same answer written plainly
("3/4", "4(cos π/3 + i sin π/3)", "tan^-1 x + c", "x1 = 2 , x2 = -2", "S = {2, -2}"). The plain notation is the one
tests/booklet_check.py checks question by question, so LaTeX inherits that coverage; tests/test_latex.py checks
the LaTeX form of every kind of answer against its plain form.

Text without a backslash, a brace or a dollar sign is returned unchanged.
"""
import re

_GREEK = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε", "varepsilon": "ε", "zeta": "ζ",
    "eta": "η", "theta": "θ", "vartheta": "θ", "iota": "ι", "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν",
    "xi": "ξ", "pi": "π", "rho": "ρ", "sigma": "σ", "tau": "τ", "phi": "φ", "varphi": "φ", "chi": "χ",
    "psi": "ψ", "omega": "ω", "Delta": "Δ", "Gamma": "Γ", "Theta": "Θ", "Lambda": "Λ", "Sigma": "Σ",
    "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
}
_SYMBOLS = {
    "cdot": "*", "times": "*", "ast": "*", "div": "/", "pm": "±", "mp": "∓",
    "approx": "≈", "simeq": "≈", "cong": "≅", "neq": "≠", "ne": "≠", "leq": "≤", "le": "≤", "leqslant": "≤",
    "geq": "≥", "ge": "≥", "geqslant": "≥", "infty": "∞", "in": "∈", "notin": "∉", "therefore": "∴",
    "because": "∵", "angle": "∠", "measuredangle": "∠", "degree": "°", "circ": "°",
    "to": "⇒", "rightarrow": "⇒", "Rightarrow": "⇒", "implies": "⇒", "longrightarrow": "⇒",
    "Longrightarrow": "⇒", "iff": "⇔", "Leftrightarrow": "⇔", "int": "∫", "partial": "d",
    "lvert": "|", "rvert": "|", "vert": "|", "mid": "|", "lVert": "|", "rVert": "|",
    "ldots": "", "cdots": "", "dots": "", "displaystyle": "", "textstyle": "", "limits": "", "nolimits": "",
}
_FUNCTIONS = ("arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "sin", "cos", "tan", "cot", "sec", "csc",
              "ln", "log", "exp", "lim", "arg", "Arg", "det", "max", "min")
_TEXT = ("text", "textrm", "textit", "textbf", "mathrm", "mathit", "mathbf", "mathsf", "operatorname",
         "boxed", "mbox", "hbox", "textnormal", "mathnormal")
_DECOR = ("overline", "bar", "hat", "widehat", "vec", "overrightarrow", "tilde", "widetilde", "underline",
          "dot", "ddot")
_SPACING = re.compile(r"\\[,;:!>\s]|\\(?:quad|qquad|enspace|thinspace|medspace|thickspace|hfill)(?![A-Za-z])")
_DELIMITER = re.compile(r"\\(?:left|right|bigl|bigr|Bigl|Bigr|biggl|biggr|Biggl|Biggr|big|Big|bigg|Bigg|middle)"
                        r"(?![A-Za-z])\s*(\\\{|\\\}|\\\||\\lvert|\\rvert|\\vert|\\langle|\\rangle|[()\[\]|.])?")


def _group(s: str, i: int):
    """The braced group starting at s[i] (or one character, as TeX reads "\\frac12"): (content, next index)."""
    while i < len(s) and s[i] == " ":
        i += 1
    if i >= len(s):
        return None
    if s[i] == "{":
        depth = 0
        for j in range(i, len(s)):
            if s[j] == "{":
                depth += 1
            elif s[j] == "}":
                depth -= 1
                if depth == 0:
                    return s[i + 1:j], j + 1
        return None
    if s[i] == "\\":
        m = re.match(r"\\[A-Za-z]+", s[i:])
        if m:
            return m.group(0), i + len(m.group(0))
    return s[i], i + 1


def _commands(s: str) -> str:
    """\\frac, \\sqrt, text and decoration commands, from the inside out."""
    out, i = [], 0
    while i < len(s):
        m = re.match(r"\\([A-Za-z]+)", s[i:])
        if not m:
            out.append(s[i])
            i += 1
            continue
        name, j = m.group(1), i + len(m.group(0))
        if name in ("frac", "dfrac", "tfrac", "cfrac"):
            num = _group(s, j)
            den = _group(s, num[1]) if num else None
            if num and den:
                a, b = _commands(num[0]).strip(), _commands(den[0]).strip()
                # A rate or derivative keeps its name: \frac{dh}{dt} -> dh/dt, \frac{d^2y}{dx^2} -> d^2y/dx^2
                # The bare operator \frac{d}{dx} is dropped (what it acts on is the expression)
                if a == "d" and re.fullmatch(r"d\s*[A-Za-z]", b):
                    out.append(" ")
                elif re.fullmatch(r"d(?:\^\(?2\)?)?\s*[A-Za-zα-ω]", a) and re.fullmatch(r"d\s*[A-Za-z](?:\^\(?2\)?)?", b):
                    out.append(f"{a.replace(' ', '')}/{b.replace(' ', '')}")
                else:
                    out.append(f"(({a})/({b}))")
                i = den[1]
                continue
        elif name == "sqrt":
            k = j
            while k < len(s) and s[k] == " ":
                k += 1
            index = None
            if k < len(s) and s[k] == "[":
                end = s.find("]", k)
                if end > 0:
                    index, k = s[k + 1:end].strip(), end + 1
            arg = _group(s, k)
            if arg:
                body = _commands(arg[0])
                out.append(f"(({body})^(1/({index})))" if index and index != "2" else f"√({body})")
                i = arg[1]
                continue
        elif name in _TEXT:
            arg = _group(s, j)
            if arg:
                out.append(f" {_commands(arg[0])} ")
                i = arg[1]
                continue
        elif name in ("overline", "bar") and _group(s, j) and re.fullmatch(r"\s*[A-Za-z]\s*", _group(s, j)[0]):
            # The conjugate z̄ stays a different quantity from z: a name for a final value, never read as z itself
            arg = _group(s, j)
            out.append(arg[0].strip() + "̄")
            i = arg[1]
            continue
        elif name in _DECOR and name not in ("overline", "bar"):
            arg = _group(s, j)
            if arg:
                out.append(_commands(arg[0]))
                i = arg[1]
                continue
        out.append(m.group(0))
        i = j
    return "".join(out)


def _braces(s: str) -> str:
    """^{...} -> ^(...), _{...} -> _..., and the grouping braces left over -> brackets. \\{ \\} stay set braces."""
    s = s.replace("\\{", "\u2983").replace("\\}", "\u2984")
    s = re.sub(r"\^\s*\{\s*\\?circ\s*\}|\^\s*\\circ", "°", s)
    s = re.sub(r"\s*\^\s*\{\s*(\d+)\s*\}", r"^\1", s)  # x^{2} -> x^2, \cot^{3} -> cot^3, unit^{2} -> unit^2
    s = re.sub(r"_\s*\{\s*([A-Za-z0-9]+)\s*\}", r"_\1", s)
    s = re.sub(r"_\s*\{[^{}]*\}", "", s)
    previous = None
    while previous != s:
        previous = s
        s = re.sub(r"\^\s*\{([^{}]*)\}", r"^(\1)", s)
        s = re.sub(r"\{([^{}]*)\}", r"(\1)", s)
    return s.replace("\u2983", "{").replace("\u2984", "}")


def latex_to_plain(text: str) -> str:
    # Plain text passes untouched (so a second pass changes nothing): a set "{2, -2}" stays a set
    if not text or not re.search(r"[\\$]|[\^_]\s*\{", text):
        return text
    s = text
    # Math delimiters
    s = re.sub(r"\\[\[\]()]", " ", s)
    s = s.replace("$", " ")
    # Size and delimiter commands: \left( -> (, \left| -> |, \left. -> nothing, \left\{ -> {
    s = _DELIMITER.sub(lambda m: {"\\{": "\\{", "\\}": "\\}", "\\|": "|", "\\lvert": "|", "\\rvert": "|",
                                  "\\vert": "|", "\\langle": "(", "\\rangle": ")", ".": ""}.get(m.group(1) or "", m.group(1) or ""), s)
    s = _SPACING.sub(" ", s)
    s = re.sub(r"\\(?:begin|end)\s*\{[^}]*\}", " ", s)
    s = s.replace("\\\\", " ; ").replace("&", " ")
    s = re.sub(r"\\(?:hspace|vspace|tag|label|color|phantom)\*?\s*\{[^}]*\}", " ", s)
    s = _commands(s)
    # Functions keep their names; \sin^{-1} keeps its power for the inverse rule ("sin^(-1) x" -> asin x)
    fns = "|".join(_FUNCTIONS)
    s = re.sub(rf"\\({fns})(?![A-Za-z])(?=\s*[\^(_])", r" \1", s)  # \cot^{3} 2x -> cot^3 2x, \sin(x) -> sin(x)
    s = re.sub(rf"\\({fns})(?![A-Za-z])\s*", r" \1 ", s)
    s = re.sub(r"\\mathrm\s*cis|\\operatorname\s*cis|\\cis(?![A-Za-z])", " cis ", s)
    s = re.sub(r"\\([A-Za-z]+)", lambda m: _GREEK.get(m.group(1), _SYMBOLS.get(m.group(1), m.group(0))), s)
    s = s.replace("\\%", "%").replace("\\_", "_").replace("\\#", "#")
    s = _braces(s)
    # "arcsin x" is the inverse sine
    s = re.sub(r"\barc(sin|cos|tan)\b", r"a\1", s)
    # Tidy: a function name followed by its spaced argument, and runs of spaces
    s = re.sub(r"\s+\(", lambda m: " (", s)
    s = re.sub(r"[ \t]{2,}", " ", s)
    return s.strip()
