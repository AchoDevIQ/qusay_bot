"""
Final-answer check for the QMath rubric engine: the teacher's final values against the
student's, compared as numbers (complex allowed). Same input, same verdict, every time.

Parsing runs in the SymPy sandbox (math_engine/sandbox.py: killable worker processes with
no API keys, through the safe parser), so text read from a student's page can neither run
code nor stall the server. The calls block: async code uses `amatch`.

What it understands (math_engine/finals.py):
- "sqrt(3 + 4i) = 2 + i or -2 - i (or +-(2 + i))": two values; the bracketed restatement is ignored.
- "c = +- sqrt(17)i", "c = ±√17 i": ± and ∓ give both values.
- "x = 2 , y = 1 or x = -2 , y = -1": pairs, so x = 3, y = 2 does not match x = 2, y = 3.
- Arabic digits, «أو», and the unknowns س ص ع.
- Rounded decimals: "0.707 + 0.707i" matches 1/sqrt(2) + i/sqrt(2). A written value must be the
  exact one rounded or cut off at its last digit: 0.67 and 0.66 are 2/3, 0.68 is not; "113" is 36π.
- A root the writer rejected ("x = -1 يهمل", "(rejected)") is not part of the answer, on either side.
- Chains ("x^2 = 4 => x = ±2"), sets ("S = {2, -2}"), "(x, y) = (2, 3)", numbered roots (x1, x2),
  mixed numbers ("1 1/2"), and degrees against radians (30° and π/6).
- The same root written twice counts once; labels such as "(Equation 1)" are ignored.
- Rates and function values with units: "dh/dt = -0.1 m/h", "V = 144π cm³", "f(a+h) ≅ 4.963",
  "5 سم/ثا". A reference written with ≅ / ≈ was rounded, so its own decimals count as well.
- An equation such as "x^2 - y^2 = 7" is not a final value: no verdict (None).
- An answer with an arbitrary constant (an indefinite integral "x^3/3 + x + c", a general solution "y = c e^x")
  matches any form of the same family: "sin^2 x/2 + c" and "-cos^2 x/2 + c", "y = e^(x + c)", "ln y = x + c".
  The right family without its constant earns MISSING_CONSTANT_SHARE.
"""
import asyncio
import re
from typing import Dict, List, Optional

from math_engine.latex import latex_to_plain
from math_engine.sandbox import curve_verdict, family_verdict, final_values, verify_equivalence

TOLERANCE = 1e-6
# The right antiderivative or general solution with the arbitrary constant left out ("x^3/3 + x" for
# "x^3/3 + x + c"): the ministerial marking takes a mark for the missing constant, so half the final
MISSING_CONSTANT_SHARE = 0.5
DEGREE = 3.141592653589793 / 180.0


def _part_close(exact: float, written: float, unit: float) -> bool:
    """
    One real number against the reference. Equal, or written to a digit (unit = that digit's
    size) and then either rounded there (off by at most half a unit) or cut off there (smaller
    in size by less than a unit). 0.67 and 0.66 are both 2/3; 0.68 is not, and 0.1 is not 0.2.
    """
    d = abs(written - exact)
    if d <= TOLERANCE * max(1.0, abs(exact)):
        return True
    if unit <= 0:
        return False
    if d <= 0.5 * unit * (1 + 1e-9):
        return True
    return d < unit * (1 - 1e-9) and abs(written) <= abs(exact) and written * exact >= 0


def _close(a: List[float], b: List[float], unit: float = 0.0, scale_a: float = 1.0, scale_b: float = 1.0) -> bool:
    """The reference value a against the written value b: real and imaginary parts each."""
    return all(_part_close(x * scale_a, y * scale_b, unit * scale_b) for x, y in zip(a, b))


def _same(a: Dict, b: Dict) -> bool:
    """a: the reference value, b: the student's. Only the student's decimals count as rounded;
    a teacher who writes 3.5 means exactly 3.5, but one who writes ≅ 4.963 rounded it.
    An angle in degrees on one side also matches the same angle in radians on the other."""
    unit = max(float(b.get("tol") or 0.0), float(a.get("tol") or 0.0) if a.get("approx") else 0.0)
    scales = [(1.0, 1.0)]
    if bool(a.get("deg")) != bool(b.get("deg")):
        scales.append((DEGREE, 1.0) if a.get("deg") else (1.0, DEGREE))
    for scale_a, scale_b in scales:
        if "value" in a and "value" in b:
            if _close(a["value"], b["value"], unit, scale_a, scale_b):
                return True
        elif "vars" in a and "vars" in b:
            if set(a["vars"]) == set(b["vars"]) and all(_close(a["vars"][k], b["vars"][k], unit, scale_a, scale_b) for k in a["vars"]):
                return True
    return False


def _near(a: Dict, b: Dict) -> bool:
    """
    Not the same value, but within one unit of the last digit the student wrote: 1.984 for 1.9834,
    0.4 for 1/3, 4.9 for 5. A student who rounded along the way lands here, and so does a small
    slip. The algebra cannot tell which, so it gives no verdict and the grader's own stands.
    """
    unit = float(b.get("tol") or 0.0)
    if not (0.0 < unit < 1.0) or "value" not in a or "value" not in b:
        return False
    return all(abs(x - y) <= unit * (1 + 1e-9) for x, y in zip(a["value"], b["value"]))


def _distinct(solutions: List[Dict]) -> List[Dict]:
    """The same root written twice ("x = ±2" and then "x = 2") is one answer, not a guess."""
    out: List[Dict] = []
    for sol in solutions:
        if not any(_same(sol, kept) or _same(kept, sol) for kept in out):
            out.append(sol)
    return out


def values(text: str) -> Optional[List[Dict]]:
    """The solutions one final line states, or None (not values, unreadable, or timed out)."""
    return final_values(text or "")


def _name(solution: Dict) -> str:
    """The unknown a value was given to, without its number: "x" for x1, "" when it has none."""
    return str(solution.get("name") or "").lower().rstrip("0123456789").rstrip("_")


def _teacher_sets(t: List[Dict]) -> List[List[Dict]]:
    """
    The sets of values a student may match in full. Normally one: everything the teacher's line states.
    A line of several statements that are not all the same unknown restates its result
    ("dh/dt = -1 ; rate of decrease 1", "V = 36π ; = 113.1"): any one statement is then a full answer.
    The same unknown on every statement ("x = 2 ; x = -2") is its roots, and stays one set.
    """
    segments = sorted({v["seg"] for v in t if v.get("seg") is not None})
    if len(segments) < 2 or len({_name(v) for v in t}) == 1:
        return [_distinct(t)]
    return [_distinct(t)] + [_distinct([v for v in t if v.get("seg") == k]) for k in segments]


def _share(t: List[Dict], s: List[Dict]) -> Optional[float]:
    """Share of the values in t the student got, minus wrong extras. None when a value is a near miss."""
    left = list(s)
    hit, undecided = 0, False
    for a in t:
        j = next((k for k, b in enumerate(left) if _same(a, b)), None)
        if j is not None:
            hit += 1
            left.pop(j)
        elif any(_near(a, b) for b in left):
            undecided = True
    if undecided:
        return None
    extra = max(0, len(s) - len(t))
    return max(0.0, (hit - extra) / len(t))


def match(teacher: str, student: List[str]) -> Optional[float]:
    """
    Share of the teacher's final values the student got (0..1), minus wrong extra values,
    or None when the algebra has no firm verdict (the model's verdict then stands): either side
    cannot be read as values, or the student's value is within one unit of its last digit.
    One right and one wrong: half. Writing more values than the answer has costs the extras.
    A value the student gave to another quantity (r = 3 beside the answer h = 6) is not an extra.
    """
    t = values(teacher)
    if not t:
        # The answer is an equation ("form the quadratic equation": x^2 - 6x + 25 = 0): equal when the algebra
        # proves the student's equation has the same solutions, wrong when it proves they differ
        return equation_match(teacher, student)
    s: List[Dict] = []
    for item in student or []:
        if not (item or "").strip():
            continue
        v = values(item)
        if v is None:
            return None
        s += v
    if not s:
        return 0.0
    if {("vars" in x) for x in t} != {("vars" in x) for x in s}:
        return None  # pairs on one side, single values on the other: not comparable
    # Only the values given to the teacher's unknown count, when the student named theirs
    wanted = {_name(v) for v in t} - {""}
    if wanted:
        named = [b for b in s if not _name(b) or _name(b) in wanted]
        s = named or s
    s = _distinct(s)
    shares = [_share(group, s) for group in _teacher_sets(t)]
    firm = [x for x in shares if x is not None]
    if any(x >= 1.0 for x in firm):
        return 1.0
    if len(firm) < len(shares):
        return None
    return max(firm)


# The left side of a derivative answer: y', y′, dy/dx, f'(x), y'' ... all name the same thing
_DERIVATIVE_LHS = re.compile(r"^\s*(?:y\s*['′`]{1,2}|d\s*\^?\s*2?\s*y\s*/\s*d\s*x\s*\^?\s*2?|[fgFG]\s*['′`]{1,2}\s*\(\s*x\s*\))\s*$")


def _derivative_side(text: str) -> Optional[str]:
    """The right side of "y' = ...", "dy/dx = ...", "f'(x) = ..." (the last such statement), else None."""
    parts = [p for p in re.split(r";|\n|=>|⟹|⇒", text or "") if "=" in p]
    if not parts:
        return None
    left, _, right = parts[-1].rpartition("=")
    left = left.split("=")[0]
    return right.strip() if _DERIVATIVE_LHS.match(left) and right.strip() else None


def derivative_match(teacher: str, student: List[str]) -> Optional[float]:
    """A derivative answer: y' and dy/dx are the same left side, so only the right sides are compared; a student who
    wrote the right side alone is compared on it too. 1.0 or 0.0 when the algebra is sure, None otherwise."""
    want = _derivative_side(teacher)
    mine = [s for s in (student or []) if (s or "").strip()]
    if want is None or not mine:
        return None
    last = mine[-1]
    got = _derivative_side(last)
    if got is None:
        if "=" in last:
            return None
        got = last
    result = verify_equivalence(want, got)
    if getattr(result, "status", "") != "certain":
        return None
    return 1.0 if result.equivalent else 0.0


def _one_equation(text: str) -> bool:
    text = text or ""
    return text.count("=") == 1 and bool(re.search(r"(?<![A-Za-z])[a-zA-Z](?![A-Za-z(])", text)) and not re.search(r"[<>≤≥]", text)


def family_match(teacher: str, student: List[str]) -> Optional[float]:
    """When the teacher's answer has an arbitrary constant: 1.0 for the same family in any form, MISSING_CONSTANT_SHARE
    for the right family with no constant, 0.0 for another family, None when the algebra cannot tell."""
    mine = [s for s in (student or []) if (s or "").strip()]
    if not mine:
        return None
    verdict = family_verdict(teacher, mine[-1])
    if not verdict or verdict.get("equal") is None:
        return None
    if not verdict["equal"]:
        return 0.0
    return 1.0 if verdict.get("constant") else MISSING_CONSTANT_SHARE


def equation_match(teacher: str, student: List[str]) -> Optional[float]:
    """1.0 or 0.0 when the teacher's final answer is one equation and the algebra is sure whether the student's
    last equation is the same one (the same solutions); None otherwise. An answer with an arbitrary constant
    is compared as a family of curves (family_match)."""
    # LaTeX ("\frac{dy}{dx} = ...") into the plain notation every check below reads
    teacher = latex_to_plain(teacher or "")
    student = [latex_to_plain(x or "") for x in (student or [])]
    family = family_match(teacher, student)
    if family is not None:
        return family
    derivative = derivative_match(teacher, student)
    if derivative is not None:
        return derivative
    if not _one_equation(teacher):
        return None
    mine = [s for s in (student or []) if _one_equation(s)]
    if not mine:
        return None
    # The same unknown solved for on both sides ("y = √(x³) + 6√x" against "y = 6√x + √(x³)"): the right sides are
    # compared as expressions, which is exact and fast where solving the two equations can take seconds
    t_left, _, t_right = teacher.partition("=")
    s_left, _, s_right = mine[-1].partition("=")
    name = t_left.strip()
    if (re.fullmatch(r"[a-zA-Z]", name) and s_left.strip() == name
            and not re.search(rf"(?<![A-Za-z]){name}(?![A-Za-z])", t_right + " " + s_right)):
        result = verify_equivalence(t_right, s_right)
        if getattr(result, "status", "") == "certain":
            return 1.0 if result.equivalent else 0.0
    result = verify_equivalence(teacher, mine[-1])
    if getattr(result, "status", "") != "certain":
        # A relation in x and y the solver cannot settle ("√y = x²/4 + 2" against "y = (x²/4 + 2)²"): the same curve?
        same = curve_verdict(teacher, mine[-1])
        return None if same is None else (1.0 if same else 0.0)
    return 1.0 if result.equivalent else 0.0


async def amatch(teacher: str, student: List[str]) -> Optional[float]:
    return await asyncio.to_thread(match, teacher, student)


def _shape(solution: Dict) -> tuple:
    """What kind of answer a solution is, without its numbers: a single value or the unknowns it
    pairs, and whether each number is real or complex."""
    if "vars" in solution:
        names = sorted(solution["vars"])
        return ("vars", tuple(names), tuple(abs(solution["vars"][k][1]) > TOLERANCE for k in names))
    return ("value", abs(solution["value"][1]) > TOLERANCE)


def same_format(teacher: str, student: List[str]) -> bool:
    """
    True when the student's final answer has the form of the teacher's, whatever its numbers:
    as many solutions, of the same kind (single values, or the same unknowns paired), real where
    the teacher's are real and complex where they are complex. An answer keeps this form when
    only an earlier mistake changed its numbers: "x = 3 or x = -3" for "x = 2 or x = -2".
    """
    t = values(teacher)
    if not t:
        return False
    s: List[Dict] = []
    for item in student or []:
        if not (item or "").strip():
            continue
        v = values(item)
        if v is None:
            return False
        s += v
    t, s = _distinct(t), _distinct(s)
    return bool(s) and sorted(map(repr, map(_shape, t))) == sorted(map(repr, map(_shape, s)))


async def asame_format(teacher: str, student: List[str]) -> bool:
    return await asyncio.to_thread(same_format, teacher, student)
