"""
Answers with an arbitrary constant: an indefinite integral (chapter 4, "x^3/3 + x + c") and the general
solution of a differential equation (chapter 5, "y^2 = x^2 + c", "y = c e^x", "ln y = x + ln c").

Two such answers are the same when they describe the same family of curves, whatever form each is written in:
- "sin^2 x/2 + c" and "-cos^2 x/2 + c" differ by a constant, so both are right;
- "y = c e^x" and "y = e^(x + c)" and "ln y = x + c" are one family;
- "y^2/2 = x^2/2 + c" and "y^2 - x^2 = c" are one family.

How: each answer is a relation G(x, y, c) = 0 (an expression F(x) + c is y = F(x) + c). Solving it for the
constant gives c = H(x, y), whose level curves are the family. Two families are the same exactly when H_t and
H_s are functions of each other, that is when their gradients are parallel everywhere:
    J = dH_t/dx * dH_s/dy - dH_t/dy * dH_s/dx = 0.
J is checked at fixed sample points, so the verdict is the same every time.

An answer without the constant (the student dropped "+ c") is one curve of the family when the same test holds
with its own relation in place of H_s; family_verdict then reports it as equal with "constant": False, and
finals.py decides what that costs.

This module runs inside the SymPy worker (math_engine/worker.py): call math_engine.sandbox.family_verdict.
"""
import re
from typing import Dict, Optional, Tuple

import sympy
from sympy import Symbol

from math_engine.latex import latex_to_plain
from math_engine.normalizer import strip_annotations, strip_arabic_text
from math_engine.verifier import safe_parse

X, Y = Symbol("x", real=True), Symbol("y", real=True)
CONSTANTS = ("c", "c1", "c_1", "c2", "c_2")

# Points where the families are compared: inside the domain of ln, sqrt and the inverse trig functions
# for the usual book answers, and away from the common singular points 0, ±1, π/2. The larger x are for answers that
# live on x > 2 or so (√(x - 3) + c, (x - 2)^(6/5) + c); points outside an answer's domain are skipped
_POINTS = [(0.37, 0.53), (0.61, 1.27), (0.83, 0.41), (1.19, 2.07), (0.29, 1.61), (0.71, 0.87),
           (1.43, 1.13), (0.53, 2.41), (0.91, 0.23), (1.07, 1.79),
           (2.37, 0.71), (2.83, 1.37), (3.41, 2.13), (4.19, 0.67), (5.3, 1.9), (6.7, 1.1),
           # and x < 0, for curves that live there (the parabola y² = -8x)
           (-0.37, 0.61), (-0.83, 1.43), (-1.19, 0.47), (-2.37, 1.87), (-3.41, 0.79), (-5.3, 1.21),
           # and far out, for a hyperbola whose branches start at |x| = 8 or so (x²/64 - y²/36 = 1)
           (9.7, 2.3), (12.9, 3.1), (17.3, 1.7), (-9.7, 2.9), (-12.9, 1.3), (-17.3, 3.7)]

_DIFFERENTIAL = re.compile(r"\bd[xy]\b")


def _clean(text: str) -> str:
    s = latex_to_plain(text or "").replace("−", "-").replace("–", "-").replace("C", "c")
    s = strip_annotations(s)
    s = strip_arabic_text(s)
    s = s.replace("π", "pi")
    # "y = ∓∜(4e^x + c)": both signs are branches of one family (y^4 = 4e^x + c), so the sign is left out
    s = re.sub(r"(=\s*)[∓±]", r"\1", s)
    return s.strip().rstrip(".").strip()


def _sides(text: str) -> Optional[Tuple[str, Optional[str]]]:
    """(left, right) of the relation the answer states; right is None for a bare expression."""
    s = _clean(text)
    if not s or re.search(r"[<>≤≥]", s):
        return None
    parts = [p.strip() for p in s.split("=")]
    if any(not p for p in parts):
        return None
    if len(parts) == 1:
        return parts[0], None
    # "∫(2x + 1)dx = x^2 + x + c": the integral restates the question; keep what it equals
    while len(parts) > 2 or ("∫" in parts[0] or _DIFFERENTIAL.search(parts[0])):
        parts = parts[1:]
        if len(parts) == 1:
            return parts[0], None
    return parts[0], parts[1]


def _constant(expr) -> Optional[Symbol]:
    names = {str(s): s for s in expr.free_symbols}
    found = [names[n] for n in CONSTANTS if n in names]
    return found[0] if len(found) == 1 else None


def relation(text: str):
    """G(x, y, c) with G = 0 on the answer's curves, and the constant (None when it has none)."""
    sides = _sides(text)
    if sides is None or "∫" in "".join(s or "" for s in sides):
        return None
    left = safe_parse(sides[0])
    right = safe_parse(sides[1]) if sides[1] is not None else None
    if left is None or (sides[1] is not None and right is None):
        return None
    if not hasattr(left, "free_symbols") or (right is not None and not hasattr(right, "free_symbols")):
        return None
    g = Symbol("y") - left if right is None else left - right
    # On the real line, so ln|cos x| has the derivative -tan x
    g = g.subs({Symbol("x"): X, Symbol("y"): Y})
    c = _constant(g)
    others = g.free_symbols - {X, Y} - ({c} if c is not None else set())
    if X not in g.free_symbols and len(others) == 1:
        # An integral in θ or t ("tan^2 θ/2 + c"): the variable plays the part of x
        g = g.subs(others.pop(), X)
        others = set()
    if others or X not in g.free_symbols and Y not in g.free_symbols:
        return None
    return g, c


def _level(g, c):
    """H(x, y) with the family G = 0 being H = const; G itself when it has no constant."""
    if c is None:
        return g
    if sympy.diff(g, c, 2) == 0 and sympy.diff(g, c) != 0:
        h = sympy.solve(g, c)
        return h[0] if len(h) == 1 else None
    h = sympy.solve(g, c)
    return h[0] if len(h) == 1 else None


def _value(expr, x: float, y: float) -> Optional[complex]:
    try:
        v = complex(expr.evalf(30, subs={X: x, Y: y}))
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    if v != v or abs(v) == float("inf") or abs(v.imag) > 1e-9 * max(1.0, abs(v.real)):
        return None
    return v


def family_verdict(teacher: str, student: str) -> Optional[Dict]:
    """
    {"equal": True/False, "constant": whether the student wrote the constant} when the teacher's answer is a
    family with an arbitrary constant and both answers could be compared; None otherwise.
    """
    t, s = relation(teacher), relation(student)
    if t is None or s is None or t[1] is None:
        return None
    if s[1] is None:
        return _member(_level(*t), s[0])
    ht, hs = _level(*t), _level(*s)
    if ht is None or hs is None:
        return None
    grads = [(sympy.diff(h, X), sympy.diff(h, Y)) for h in (ht, hs)]
    jac = grads[0][0] * grads[1][1] - grads[0][1] * grads[1][0]
    same, differ = 0, 0
    for x, y in _POINTS:
        j = _value(jac, x, y)
        sizes = [_value(sympy.sqrt(gx ** 2 + gy ** 2), x, y) for gx, gy in grads]
        if j is None or any(v is None or abs(v) < 1e-9 for v in sizes):
            continue
        if abs(j) <= 1e-8 * abs(sizes[0]) * abs(sizes[1]):
            same += 1
        else:
            differ += 1
    if differ >= 2 or (differ and not same):
        return {"equal": False, "constant": s[1] is not None}
    if same >= 3 and not differ:
        return {"equal": True, "constant": s[1] is not None}
    return None


def _member(ht, gs) -> Optional[Dict]:
    """An answer with no constant is one curve of the family when H is constant along it: the student's
    "y = e^x" is the curve c = 1 of "y = c e^x", and "x^3/3 + x" the curve c = 0 of "x^3/3 + x + c"."""
    if ht is None:
        return None
    try:
        branches = sympy.solve(gs, Y)
    except Exception:
        return None
    if not branches or len(branches) > 2:
        return None
    same, differ = 0, 0
    for f in branches:
        along = sympy.diff(ht.subs(Y, f), X)
        for x, _ in _POINTS:
            v = _value(along, x, 0.0)
            if v is None:
                continue
            if abs(v) <= 1e-8 * max(1.0, abs(_value(sympy.diff(ht, X).subs(Y, f), x, 0.0) or 1.0)):
                same += 1
            else:
                differ += 1
    if differ >= 2 or (differ and not same):
        return {"equal": False, "constant": False}
    if same >= 3 and not differ:
        return {"equal": True, "constant": False}
    return None


def _on_curve(g_on, g_from) -> Tuple[int, int]:
    """(points that fit, points that do not): the points of the curve g_from = 0, solved for y, put into g_on."""
    try:
        branches = sympy.solve(g_from, Y)
    except Exception:
        return 0, 0
    if not branches or len(branches) > 4:
        return 0, 0
    fit, miss = 0, 0
    for f in branches:
        for x, _ in _POINTS:
            y = _value(f, x, 0.0)
            if y is None:
                continue
            v = _value(g_on, x, y.real)
            scale = max([1.0] + [abs(t) for t in (_value(a, x, y.real) for a in sympy.Add.make_args(g_on)) if t is not None])
            if v is None:
                continue
            if abs(v) <= 1e-8 * scale:
                fit += 1
            else:
                miss += 1
    return fit, miss


def curve_verdict(teacher: str, student: str) -> Optional[bool]:
    """Two relations in x and y without a constant (a particular solution "√y = x²/4 + 2", "1/e^y = (3 - e^(2x))/2"):
    True when each one's points lie on the other (the same curve, in any form), False when points of either miss
    the other, None when it cannot tell."""
    t, s = relation(teacher), relation(student)
    if t is None or s is None or t[1] is not None or s[1] is not None:
        return None
    if not ({X, Y} <= t[0].free_symbols and {X, Y} <= s[0].free_symbols):
        return None
    fit_1, miss_1 = _on_curve(t[0], s[0])
    fit_2, miss_2 = _on_curve(s[0], t[0])
    if miss_1 >= 2 or miss_2 >= 2:
        return False
    if fit_1 >= 3 and fit_2 >= 3 and not miss_1 and not miss_2:
        return True
    return None


def has_constant(text: str) -> bool:
    r = relation(text)
    return bool(r and r[1] is not None)
