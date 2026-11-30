"""
Exact features of a conic section (parabola, ellipse, hyperbola, circle) from its equation, so a
student's drawing of one can be checked against numbers: the vertices, foci, centre and directrix
they mark, the axis lengths and eccentricity they write.

The curriculum's conics have axes parallel to the coordinate axes (no xy term), in standard form
(x^2/25 + y^2/9 = 1, y^2 = 8x) or general form (4x^2 + 9y^2 - 16x + 18y - 11 = 0). A rotated or
degenerate conic gives None: there is then nothing exact to compare with.

Runs inside the SymPy worker (math_engine/worker.py); request handlers call
math_engine.sandbox.conic_features, which is time-limited and never raises.

    conic_features("x^2/25 + y^2/9 = 1")
    -> {"type": "ellipse", "equation": "x^2/25 + y^2/9 = 1", "center": {"x": 0.0, "y": 0.0},
        "vertices": [{"x": -5.0, "y": 0.0}, {"x": 5.0, "y": 0.0}], "co_vertices": [...],
        "foci": [{"x": -4.0, "y": 0.0}, {"x": 4.0, "y": 0.0}], "directrices": [...], "asymptotes": [],
        "major_axis": 10.0, "minor_axis": 6.0, "focal_distance": 8.0, "eccentricity": 0.8, ...}
"""
import re
from typing import Dict, List, Optional

from sympy import Poly, Symbol, expand, nsimplify, sqrt

from math_engine.normalizer import strip_annotations, strip_arabic_text
from math_engine.verifier import safe_parse

X = Symbol("x", real=True)
Y = Symbol("y", real=True)

# Words that make "y = x^2/8" a parabola to be drawn with its focus and directrix, not a function to sketch
CONIC_WORDS = re.compile(
    r"\b(parabola|ellipse|hyperbola|conic|focus|foci|directrix|eccentricity|latus|vertices|co-vertices)\b"
    r"|القطع|قطع مكافئ|قطع ناقص|قطع زائد|بؤر|الدليل|دليل القطع|الاختلاف المركزي|المحور الكبير|المحور الصغير|المحور الحقيقي"
    r"|المحور المرافق|الرأسان|الرأسين|رأسا القطع|القطبان|القطبين|الوتر البؤري",
    re.IGNORECASE)

_SYMBOLS = str.maketrans({"–": "-", "—": "-", "−": "-", "×": "*", "÷": "/", "·": "*", "²": "^2"})
_EQUATION = re.compile(r"([^;,\n=:،]+)=([^;,\n=:،]+)")
# Arabic words removed by strip_arabic_text leave a run of spaces: the math ends there
_GAP_END = re.compile(r"\s{2,}(?![-+*/^)\s])")
_GAP_START = re.compile(r"(?<![-+*/^(\s])\s{2,}")
# "y = ..." or "f(x) = ...": a function written out, which the function engine sketches
_SOLVED_FOR_Y = re.compile(r"^\s*(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=")


def _num(v) -> float:
    return round(float(v), 6)


def _pt(x, y) -> Dict[str, float]:
    return {"x": _num(x), "y": _num(y)}


def _vertical(x) -> Dict:
    return {"vertical": True, "x": _num(x)}


def _line(slope, intercept) -> Dict:
    return {"vertical": False, "slope": _num(slope), "intercept": _num(intercept)}


def _clean(text: str) -> str:
    return strip_arabic_text(strip_annotations((text or "").translate(_SYMBOLS)))


def _equations(text: str) -> List[str]:
    """Every "left = right" in the text, each side cut where removed words left a gap."""
    out = []
    for m in _EQUATION.finditer(_clean(text)):
        if "±" in m.group(0) or "∓" in m.group(0):
            continue  # two lines at once (asymptotes), never the curve itself
        left = _GAP_START.split(m.group(1))[-1].strip()
        right = _GAP_END.split(m.group(2))[0].strip()
        if left and right:
            out.append(f"{left} = {right}")
    return out


def _coefficients(equation: str):
    """(A, C, D, E, F) of A x^2 + C y^2 + D x + E y + F = 0, exact; None when it is not such a conic."""
    left, right = equation.split("=", 1)
    a, b = safe_parse(left), safe_parse(right)
    if a is None or b is None or not hasattr(a, "free_symbols") or not hasattr(b, "free_symbols"):
        return None
    expr = a - b
    names = {s.name: s for s in expr.free_symbols}
    if set(names) != {"x", "y"}:
        return None
    expr = expand(nsimplify(expr.subs({names["x"]: X, names["y"]: Y}), rational=True))
    if not expr.is_polynomial(X, Y):
        return None
    poly = Poly(expr, X, Y)
    if poly.total_degree() != 2:
        return None
    # Exact, roots included: x^2 = -4√3 y has the coefficient 4√3
    c = lambda i, j: nsimplify(poly.coeff_monomial(X ** i * Y ** j))
    if c(1, 1) != 0:
        return None  # rotated: not in this curriculum
    return c(2, 0), c(0, 2), c(1, 0), c(0, 1), c(0, 0)


def _roots(a, b, c) -> List[float]:
    """Real roots of a t^2 + b t + c = 0 (or of b t + c = 0), sorted."""
    if a == 0:
        return [] if b == 0 else [_num(-c / b)]
    disc = b * b - 4 * a * c
    if disc < 0:
        return []
    if disc == 0:
        return [_num(-b / (2 * a))]
    r = sqrt(disc)
    return sorted({_num((-b - r) / (2 * a)), _num((-b + r) / (2 * a))})


def _features(A, C, D, E, F) -> Optional[Dict]:
    out: Dict = {"coefficients": [_num(v) for v in (A, C, D, E, F)], "asymptotes": [], "directrices": [], "co_vertices": []}
    out["x_intercepts"] = _roots(A, D, F)
    out["y_intercepts"] = _roots(C, E, F)
    if A != 0 and C != 0:
        h, k = -D / (2 * A), -E / (2 * C)
        R = A * h ** 2 + C * k ** 2 - F
        if R == 0:
            return None
        a2, b2 = R / A, R / C  # (x-h)^2/a2 + (y-k)^2/b2 = 1
        out["center"] = _pt(h, k)
        if a2 < 0 and b2 < 0:
            return None  # no real points
        if a2 > 0 and b2 > 0:
            if a2 == b2:
                r = sqrt(a2)
                out.update(type="circle", radius=_num(r), diameter=_num(2 * r), vertices=[], foci=[], eccentricity=0.0)
                return out
            along_x = a2 > b2
            big, small = (a2, b2) if along_x else (b2, a2)
            a, b, c = sqrt(big), sqrt(small), sqrt(big - small)
            out["type"] = "ellipse"
            out["major_axis"], out["minor_axis"], out["focal_distance"] = _num(2 * a), _num(2 * b), _num(2 * c)
            out["eccentricity"] = _num(c / a)
            out["latus_rectum"] = _num(2 * small / a)
        else:
            along_x = a2 > 0
            big, small = (a2, -b2) if along_x else (b2, -a2)
            a, b, c = sqrt(big), sqrt(small), sqrt(big + small)
            out["type"] = "hyperbola"
            out["transverse_axis"], out["conjugate_axis"], out["focal_distance"] = _num(2 * a), _num(2 * b), _num(2 * c)
            out["eccentricity"] = _num(c / a)
            out["latus_rectum"] = _num(2 * small / a)
            m = b / a if along_x else a / b
            out["asymptotes"] = [_line(-m, k + m * h), _line(m, k - m * h)]
        if along_x:
            out["vertices"] = [_pt(h - a, k), _pt(h + a, k)]
            out["foci"] = [_pt(h - c, k), _pt(h + c, k)]
            out["directrices"] = [_vertical(h - big / c), _vertical(h + big / c)]
            if out["type"] == "ellipse":
                out["co_vertices"] = [_pt(h, k - b), _pt(h, k + b)]
        else:
            out["vertices"] = [_pt(h, k - a), _pt(h, k + a)]
            out["foci"] = [_pt(h, k - c), _pt(h, k + c)]
            out["directrices"] = [_line(0, k - big / c), _line(0, k + big / c)]
            if out["type"] == "ellipse":
                out["co_vertices"] = [_pt(h - b, k), _pt(h + b, k)]
        out["axis"] = _line(0, k) if along_x else _vertical(h)
        return out
    # Parabola: exactly one squared variable
    if C != 0 and D != 0:      # (y - k)^2 = 4p (x - h)
        k = -E / (2 * C)
        h = (C * k ** 2 - F) / D
        p = -D / C / 4
        out.update(type="parabola", center=None, vertices=[_pt(h, k)], foci=[_pt(h + p, k)], directrices=[_vertical(h - p)],
                   axis=_line(0, k), opens="right" if p > 0 else "left")
    elif A != 0 and E != 0:    # (x - h)^2 = 4p (y - k)
        h = -D / (2 * A)
        k = (A * h ** 2 - F) / E
        p = -E / A / 4
        out.update(type="parabola", center=None, vertices=[_pt(h, k)], foci=[_pt(h, k + p)], directrices=[_line(0, k - p)],
                   axis=_vertical(h), opens="up" if p > 0 else "down")
    else:
        return None
    out["focal_length"] = _num(abs(p))
    out["latus_rectum"] = _num(abs(4 * p))
    out["eccentricity"] = 1.0
    return out


def conic_features(text: str, explicit_ok: Optional[bool] = None) -> Optional[Dict]:
    """
    The first conic equation in the text and its features, or None. An equation solved for y with no y^2
    (y = x^2/8) is a function to sketch, unless the text uses conic words (focus, directrix, parabola,
    القطع، البؤرة) or explicit_ok is True: then it is a parabola too.
    """
    explicit_ok = bool(CONIC_WORDS.search(text or "")) if explicit_ok is None else explicit_ok
    for equation in _equations(text):
        coeffs = _coefficients(equation)
        if coeffs is None:
            continue
        A, C, D, E, F = coeffs
        if C == 0 and not explicit_ok and _SOLVED_FOR_Y.match(equation):
            continue  # y = a x^2 + ...: the function engine sketches it
        features = _features(A, C, D, E, F)
        if features is not None:
            left, right = equation.split("=", 1)
            features["equation"] = f"{left.strip()} = {right.strip()}"
            return features
    return None


def distance_to_conic(conic: Dict, x: float, y: float) -> float:
    """How far (x, y) is from the curve, to first order: |F| / |grad F|. Large when it is far."""
    A, C, D, E, F = conic["coefficients"]
    value = A * x * x + C * y * y + D * x + E * y + F
    gx, gy = 2 * A * x + D, 2 * C * y + E
    norm = (gx * gx + gy * gy) ** 0.5
    if norm < 1e-9:
        return 0.0 if abs(value) < 1e-9 else float("inf")
    return abs(value) / norm


def lines_of(equations: List[str]) -> List[Optional[List[Dict]]]:
    """Each straight-line equation as lines ({"vertical", "x"} or {"slope", "intercept"}); "y = ±3/4 x" is
    two lines. None for an item that is not a straight line in x and y."""
    out: List[Optional[List[Dict]]] = []
    for text in list(equations)[:16]:
        s = _clean(str(text or ""))
        if s.count("=") != 1:
            out.append(None)
            continue
        variants = [s.replace("±", "+").replace("∓", "-"), s.replace("±", "-").replace("∓", "+")] if ("±" in s or "∓" in s) else [s]
        lines: Optional[List[Dict]] = []
        for v in variants:
            left, right = v.split("=", 1)
            a, b = safe_parse(left), safe_parse(right)
            if a is None or b is None or not hasattr(a, "free_symbols") or not hasattr(b, "free_symbols"):
                lines = None
                break
            expr = a - b
            names = {sym.name: sym for sym in expr.free_symbols}
            if not names or not set(names) <= {"x", "y"}:
                lines = None
                break
            expr = expand(expr.subs({names[n]: {"x": X, "y": Y}[n] for n in names}))
            if not expr.is_polynomial(X, Y) or Poly(expr, X, Y).total_degree() != 1:
                lines = None
                break
            p = Poly(expr, X, Y)
            ca, cb, cc = p.coeff_monomial(X), p.coeff_monomial(Y), p.coeff_monomial(1)
            lines.append(_vertical(-cc / ca) if cb == 0 else _line(-ca / cb, -cc / cb))
        out.append(lines)
    return out
