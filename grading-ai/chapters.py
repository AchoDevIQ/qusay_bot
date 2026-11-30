"""
The curriculum chapter a question belongs to (Iraqi 6th scientific, mathematics), picked by the teacher when setting up
the question or read from the rubric's words. Each chapter has its own fixed grading rules, which go to the grader
with every paper of that question, and its own algebra checks:

    complex                 chapter 1, complex numbers: a + bi, the pair (a, b) and the polar form are one number (finals.py)
    conics                  chapter 2, conic sections: the conic's exact features and its equation in any form (figure_engine.py, finals.py)
    derivatives             chapter 3, applications of differentiation: rejected roots, rates, curve sketching (figure_engine.py)
    integration             chapter 4, integration: an antiderivative in any form, + c (math_engine/families.py)
    differential_equations  chapter 5, differential equations: a general solution in any form (math_engine/families.py)

tests/booklet_check.py checks every question of the reference booklet (Haider Walid's ministerial questions) chapter
by chapter against these checks.
"""
import re
from typing import Iterable, Optional

CHAPTERS = ("complex", "conics", "derivatives", "integration", "differential_equations")

RULES = {
    "complex": (
        "Chapter 1, complex numbers. i^2 = -1. a + bi, the ordered pair (a, b) and the polar form r(cos θ + i sin θ) "
        "are the same number. An argument may differ by a whole turn (2π or 360°) and is still right. Square roots "
        "and solutions of an equation come in sets: every one is required. The conjugate of a + bi is a - bi."),
    "conics": (
        "Chapter 2, conic sections. The same equation multiplied out, divided through or rearranged is the same conic. "
        "Foci, vertices, the centre and the ends of the minor axis are points with both coordinates. Mixing up the "
        "major and the minor axis (a with b) is wrong. An ellipse has 0 < e < 1, a hyperbola e > 1, a parabola e = 1."),
    "derivatives": (
        "Chapter 3, applications of differentiation. A critical value outside the question's domain, or one that makes "
        "a length negative, must be rejected («يهمل»): keeping it as an answer is wrong for that step, rejecting it "
        "is right. A maximum or minimum needs its test (the sign of f' or of f''). A related rate keeps its sign "
        "(a decrease is negative) unless the student writes that the quantity decreases. A tangent or normal line in "
        "any equivalent form is the same line."),
    "integration": (
        "Chapter 4, integration. An indefinite integral that differs from the teacher's by a constant is still right "
        "(sin^2 x/2 + c and -cos^2 x/2 + c). Leaving out + c costs only the step that writes the final antiderivative. "
        "A definite integral, an area or a volume is a number: an area is never negative (take |∫| where the curve is "
        "below the axis), a volume of revolution has π, and limits substituted in the wrong order give a wrong sign."),
    "differential_equations": (
        "Chapter 5, differential equations. A general solution in any equivalent form is right "
        "(y = c e^x, ln y = x + c and y = e^(x + c) are one answer); the arbitrary constant may be renamed or absorbed "
        "(2c, ln c, e^c are still a constant). A particular solution must satisfy the given condition. Separating the "
        "variables in another order than the teacher's is a different valid route."),
}

NAMES_AR = {
    "complex": "الأعداد المركبة",
    "conics": "القطوع المخروطية",
    "derivatives": "تطبيقات التفاضل",
    "integration": "التكامل",
    "differential_equations": "المعادلات التفاضلية",
}

_DE = re.compile(r"معادلة\s*تفاضلية|المعادلات\s*التفاضلية|الحل\s*العام|حل\s*خاص|differential\s+equation|general\s+solution"
                 r"|\bdy\s*/\s*dx\b.*\bc\b|فصل\s*المتغيرات|separat", re.IGNORECASE)
_INTEGRAL = re.compile(r"∫|\\int|تكامل|\bintegra|المساحة\s*المحددة|مساحة\s*المنطقة|المنطقة\s*المحددة|area\s+(?:of\s+the\s+)?region|حجم\s*(?:الجسم\s*)?(?:الناتج|الدوراني)|دوران", re.IGNORECASE)
_CONIC = re.compile(r"قطع\s*(?:مكافئ|ناقص|زائد)|القطع(?!ة)|البؤرة|بؤرت|الدليل|الاختلاف\s*المركزي|parabola|ellipse|hyperbola"
                    r"|focus|foci|directrix|eccentricity", re.IGNORECASE)
_COMPLEX = re.compile(r"عدد\s*مركب|الأعداد\s*المركبة|مرافق|المقياس|السعة|ديموافر|شكل\s*أرجاند|complex|conjugate|modulus|argument"
                      r"|de\s*moivre|argand|\bi\s*\^\s*\d|\d\s*i\b|\bcis\b", re.IGNORECASE)
_DERIVATIVE = re.compile(r"مشتق|معدل\s*التغير|نهاية\s*عظمى|نهاية\s*صغرى|التقعر|الانقلاب|المماس|رول|القيمة\s*المتوسطة|التقريب"
                         r"|f\s*'|dy\s*/\s*dx|d[a-zA-Z]\s*/\s*dt|derivative|maximum|minimum|tangent|rolle|mean\s+value",
                         re.IGNORECASE)


def detect(texts: Iterable[str]) -> Optional[str]:
    """The chapter the rubric's words point to, or None when they point nowhere. Later chapters build on the earlier
    ones (an area needs derivatives' words too), so the most specific is looked for first."""
    text = "\n".join(t for t in texts if t)
    for chapter, pattern in (("differential_equations", _DE), ("integration", _INTEGRAL), ("conics", _CONIC),
                             ("complex", _COMPLEX), ("derivatives", _DERIVATIVE)):
        if pattern.search(text):
            return chapter
    return None


def resolve(chosen: Optional[str], texts: Iterable[str]) -> Optional[str]:
    """The teacher's choice wins; "auto" or nothing reads the chapter from the rubric."""
    if chosen in CHAPTERS:
        return chosen
    if chosen == "none":
        return None
    return detect(texts)


def rules_text(chapter: Optional[str]) -> str:
    """The chapter's grading rules for the grader's prompt, or "" when the chapter is unknown."""
    if chapter not in RULES:
        return ""
    return "Grading rules for this question's chapter, apply them the same way every time:\n" + RULES[chapter]
