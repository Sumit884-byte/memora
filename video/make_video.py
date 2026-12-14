"""Memora demo video (2:50), narrated, captioned, built from real screenshots of the app.

    python video/capture.py                       # refresh screenshots (app running at localhost:5173)
    python video/capture.py offline               # offline + phone shots
    python video/make_video.py --preview preview  # stills of every narration line
    python video/make_video.py                    # -> video/memora-demo.mp4

Needs: kokoro-onnx soundfile numpy matplotlib pillow, ffmpeg, and the Kokoro model files
(see narrated_video.py / the narrated-video skill for setup).
"""
import sys
import textwrap
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import matplotlib  # noqa: E402
import numpy as np  # noqa: E402
from matplotlib.patches import FancyBboxPatch  # noqa: E402
from PIL import Image  # noqa: E402

import narrated_video as nv  # noqa: E402
from narrated_video import ICONS, S, Scene, appear, count, font, icon, main, panel, ptxt, theme, txt  # noqa: E402

# ---------------------------------------------------------------- Memora's chalkboard palette
BOARD, CARD, CHALK, MUTED = "#16231e", "#1c2c25", "#ece8dc", "#a9b5ad"
YELLOW, ORANGE, BLUE, VIOLET, GREEN, RED = "#f2d57e", "#f0b27a", "#93c5e6", "#c6aceb", "#8fd6a8", "#ef9a8a"
theme.AMBER = YELLOW
theme.CAPTION_BG = "#0b1410"
theme.DARK_MUTED = MUTED
theme.BG = BOARD

ICONS.update({
    "wifi-off": "", "print": "", "users": "", "language": "", "keyboard": "",
    "cap": "", "layers": "", "book": "", "volume": "", "shield": "",
    "list": "", "calendar": "", "question": "", "user-slash": "", "cloud": "",
    "mobile": "", "box": "", "circle-half": "", "text-height": "", "file": "",
    "bullseye": "", "ranking": "",
})

SHOTS = HERE / "shots"
_IM = {}


def im(name):
    if name not in _IM:
        _IM[name] = np.asarray(Image.open(SHOTS / f"{name}.png").convert("RGB"))
    return _IM[name]


# ---------------------------------------------------------------- helpers
def board(fig):
    """Chalkboard background: deep green with faint chalk dust."""
    ax = fig.add_axes([0, 0, 1, 1], zorder=-10)
    ax.set_axis_off()
    h, w = 270, 480
    yy, xx = np.mgrid[0:h, 0:w]
    top = np.array(matplotlib.colors.to_rgb("#101b16"))
    bot = np.array(matplotlib.colors.to_rgb(BOARD))
    t = (yy / h)[..., None]
    img = top * (1 - t) + bot * t
    glow = np.exp(-(((xx - w * 0.78) / (w * 0.4)) ** 2 + ((yy - h * 0.2) / (h * 0.5)) ** 2))[..., None]
    img = np.clip(img + glow * np.array([0.05, 0.06, 0.04]), 0, 1)
    ax.imshow(img, aspect="auto", extent=[0, 1, 0, 1], origin="upper", interpolation="bilinear")


def head(fig, kicker, title, k=None):
    p = appear(k)
    fig.add_artist(matplotlib.patches.Rectangle((0.045, 0.902), 0.024 * p, 0.005, color=YELLOW,
                                                transform=fig.transFigure))
    txt(fig, 0.045, 0.92, kicker, 17, "bold", YELLOW, k=k)
    txt(fig, 0.045, 0.835, title, 40, "bold", CHALK, k=k, delay=0.05)


def screen(fig, name, rect, crop=(0, 0, 1, 1), k=None, delay=0.0):
    """A real app screenshot, cropped (fractions of the image: x0, y0 top, x1, y1 bottom) and fitted to rect."""
    p = appear(k, delay)
    if p <= 0:
        return
    a = im(name)
    H, W = a.shape[:2]
    rx, ry, rw, rh = rect
    fw, fh = fig.get_figwidth(), fig.get_figheight()
    if len(crop) == 3:  # (x0, y0, x1): height follows the box's aspect ratio, kept inside the image
        x0, y0, x1 = crop
        hgt = min(1.0, (x1 - x0) * W / ((rw * fw) / (rh * fh)) / H)
        y0 = min(y0, 1 - hgt)
        crop = (x0, y0, x1, y0 + hgt)
    x0, y0, x1, y1 = crop
    sub = a[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)]
    img_aspect = sub.shape[1] / sub.shape[0]
    box_aspect = (rw * fw) / (rh * fh)
    if img_aspect > box_aspect:  # wider: fit width
        h = rw * fw / img_aspect / fh
        r = (rx, ry + (rh - h) / 2, rw, h)
    else:
        w = rh * fh * img_aspect / fw
        r = (rx + (rw - w) / 2, ry, w, rh)
    r = (r[0], r[1] - 0.015 * (1 - p), r[2], r[3])
    ax = fig.add_axes(r)
    ax.imshow(sub, interpolation="antialiased", alpha=p)
    ax.set_axis_off()
    fig.add_artist(matplotlib.patches.Rectangle((r[0], r[1]), r[2], r[3], fill=False, lw=1.6,
                                                ec=matplotlib.colors.to_rgba("#4a6357", p),
                                                transform=fig.transFigure))


def notes(fig, items, k0=0, x=0.665, y0=0.70, dy=None, size=23, width=30):
    """Icon + wrapped text callouts on the right; item j appears with line k0 + j (or its own k)."""
    y = y0
    for j, item in enumerate(items):
        ic, text, color = item[:3]
        k = item[3] if len(item) > 3 else k0 + j
        lines = textwrap.wrap(text, width)
        icon(fig, x, y - 0.002, ic, size * 1.05, color, k=k)
        for n, ln in enumerate(lines):
            txt(fig, x + 0.035, y - n * 0.045, ln, size, "medium", CHALK, va="center", k=k)
        y -= (dy or (0.045 * len(lines) + 0.05))


def chip(fig, x, y, text, color, k=None, delay=0.0, size=18, ha="left"):
    p = appear(k, delay)
    if p <= 0:
        return
    fig.text(x, y, text, fontproperties=font("semibold", size), color=color, ha=ha, va="center", alpha=p,
             bbox=dict(boxstyle="round,pad=0.55,rounding_size=0.9",
                       fc=matplotlib.colors.to_rgba(color, 0.12 * p), ec=matplotlib.colors.to_rgba(color, 0.6 * p),
                       lw=1.4))


def logo(fig, x, y, r, k=None):
    """Memora's mark: a chalk ring with a dot."""
    p = appear(k)
    if p <= 0:
        return
    ax = fig.add_axes([x - r, y - r * 16 / 9, 2 * r, 2 * r * 16 / 9])
    ax.set_xlim(-1, 1)
    ax.set_ylim(-1, 1)
    ax.set_axis_off()
    ax.add_patch(matplotlib.patches.Arc((0, 0), 1.6, 1.6, theta1=110, theta2=430 - 40, lw=9,
                                        color=matplotlib.colors.to_rgba(YELLOW, p)))
    ax.add_patch(matplotlib.patches.Circle((0, 0), 0.22, color=matplotlib.colors.to_rgba(YELLOW, p)))


def stat(fig, rect, value, label, source, color, k):
    ax = panel(fig, rect, k=k, fc=(1, 1, 1, 0.05), ec=(1, 1, 1, 0.16), shadow=False)
    if ax is None:
        return
    ptxt(ax, 0.5, 0.66, value, 66, "extrabold", color, ha="center")
    ptxt(ax, 0.5, 0.36, label, 21, "medium", CHALK, ha="center", linespacing=1.45)
    ptxt(ax, 0.5, 0.10, source, 13, "regular", MUTED, ha="center")


SHOT = (0.045, 0.13, 0.585, 0.66)  # where screenshots sit on content slides
APP = (0.075, 0.0, 1.0, 1.0)  # crop that drops the app's sidebar


# ---------------------------------------------------------------- scenes
def sc_hook(fig, i, f):
    board(fig)
    head(fig, "Why it matters", "Remembering needs practice, and practice needs access")
    stat(fig, (0.06, 0.30, 0.42, 0.42), f"{count(0, 61):.0f}%" + (f" vs {count(1, 40):.0f}%" if i >= 1 else ""),
         "of a passage recalled a week later:\nself-testing vs. rereading",
         "Roediger & Karpicke, Psychological Science, 2006", YELLOW, 0)
    stat(fig, (0.52, 0.30, 0.42, 0.42), f"{count(2, 2.2):.1f} billion", "people are still offline,\n96% of them in low- and middle-income countries",
         "ITU, Facts and Figures 2025", BLUE, 2)
    txt(fig, 0.5, 0.19, "Most learning apps need the cloud. The learners who need them most often don't have it.",
        22, "semibold", ORANGE, ha="center", k=3)


def sc_title(fig, i, f):
    board(fig)
    logo(fig, 0.5, 0.70, 0.045, k=0)
    txt(fig, 0.5, 0.50, "Memora", 104, "extrabold", CHALK, ha="center", k=0, delay=0.05)
    txt(fig, 0.5, 0.415, "An adaptive learning engine for any subject", 32, "medium", MUTED, ha="center", k=0,
        delay=0.15)
    for j, (t, c) in enumerate([("Works offline", GREEN), ("No account", BLUE), ("No cloud AI", VIOLET),
                                ("Any subject", YELLOW)]):
        chip(fig, 0.29 + j * 0.14, 0.29, t, c, k=1, delay=0.12 * j, ha="center", size=20)


LOOP = [("question", "Ask a question", YELLOW), ("gauge", "Ask how sure", BLUE),
        ("search", "Find the misconception", ORANGE), ("wrench", "Fix it with a short activity", ORANGE),
        ("clock", "Check again later", VIOLET), ("rotate", "Use it somewhere new", GREEN)]


def sc_loop(fig, i, f):
    board(fig)
    head(fig, "How it works", "One learning loop, every subject")
    reveal = [0, 1, 2, 2, 3, 3]  # loop step j appears at narration line reveal[j]
    for j, (ic, t, c) in enumerate(LOOP):
        cx = 0.115 + j * 0.154
        ax = panel(fig, (cx - 0.07, 0.36, 0.14, 0.30), k=reveal[j], delay=0.1 * (j % 2),
                   fc=(1, 1, 1, 0.05), ec=matplotlib.colors.to_rgba(c, 0.55), shadow=False)
        if ax is None:
            continue
        ptxt(ax, 0.5, 0.86, str(j + 1), 18, "bold", MUTED, ha="center")
        ax.text(0.5, 0.58, ICONS[ic], fontproperties=font("icon", 38), color=c, ha="center", va="center",
                transform=ax.transAxes)
        ptxt(ax, 0.5, 0.24, "\n".join(textwrap.wrap(t, 13)), 18, "semibold", CHALK, ha="center", linespacing=1.3)
        if j < 5:
            icon(fig, cx + 0.077, 0.51, "arrow-right", 16, MUTED, k=reveal[j + 1])
    txt(fig, 0.5, 0.24, "Each subject is a JSON content pack. The engine has no subject-specific code.", 22,
        "medium", MUTED, ha="center", k=0)


def sc_learn(fig, i, f):
    board(fig)
    head(fig, "Learn", "A wrong answer gets a reason, not just a red cross")
    shots = [("02-learn-question", (0.225, 0.05, 0.925)), ("03-learn-misconception", (0.225, 0.05, 0.925)),
             ("03b-learn-activity", (0.225, 0.14, 0.925)), ("03b-learn-activity", (0.225, 0.29, 0.925)),
             ("04-learn-why", (0.225, 0.05, 0.925))]
    name, crop = shots[min(i, len(shots) - 1)]
    screen(fig, name, SHOT, crop, k=i)
    notes(fig, [("gauge", "Every answer comes with a confidence rating", BLUE),
                ("bullseye", "Certain and wrong? Memora names the likely misconception", ORANGE, 2),
                ("wrench", "Then a short corrective activity with a worked example", YELLOW, 3),
                ("rotate", "A fresh question checks the fix worked", GREEN, 4)], y0=0.72)


RUNGS = [("Learning", ORANGE, "Started on the skill"), ("Practised", BLUE, "3 different questions right, estimate ≥ 80%"),
         ("Recalled", VIOLET, "Right again at least a day later"), ("Durable", YELLOW, "Right on a transfer question in a new context")]


def sc_ladder(fig, i, f):
    board(fig)
    head(fig, "Mastery", "A ladder, not a streak")
    for j, (name, c, desc) in enumerate(RUNGS):
        k = max(0, j)
        y = 0.18 + j * 0.15
        x = 0.045 + j * 0.04
        ax = panel(fig, (x, y, 0.48, 0.12), k=k if j else 0, fc=matplotlib.colors.to_rgba(c, 0.12),
                   ec=matplotlib.colors.to_rgba(c, 0.7), shadow=False)
        if ax is None:
            continue
        ptxt(ax, 0.04, 0.5, name, 28, "bold", c)
        ptxt(ax, 0.33, 0.5, desc, 19, "medium", CHALK)
    txt(fig, 0.69, 0.56, "Repeating an answer", 30, "bold", CHALK, k=4)
    txt(fig, 0.69, 0.50, "before it is due", 30, "bold", CHALK, k=4)
    txt(fig, 0.69, 0.44, "earns nothing.", 30, "bold", RED, k=4)
    txt(fig, 0.69, 0.33, "Unsure but right?", 22, "semibold", BLUE, k=5)
    txt(fig, 0.69, 0.285, "The recall check comes sooner.", 22, "regular", CHALK, k=5)


def sc_today(fig, i, f):
    board(fig)
    head(fig, "Today and Practice", "Every day starts with a plan")
    shots = [("05-today", (0.205, 0.03, 0.945)), ("07-practice", (0.205, 0.03, 0.945)),
             ("08-practice-sets", (0.205, 0.0, 0.945))]
    name, crop = shots[min(i, 2)]
    screen(fig, name, SHOT, crop, k=i)
    notes(fig, [("calendar", "What is due in every subject, and a daily goal", YELLOW),
                ("list", "Today's set: 8 questions from what's due, mistakes and weak skills", BLUE),
                ("bolt", "Booster: aimed at the misconceptions you have actually shown", ORANGE)], y0=0.72)


def sc_notes(fig, i, f):
    board(fig)
    head(fig, "Revision notes", "Written once, compiled for every skill")
    shots = [("09-notes", (0.32, 0.05, 0.83)), ("10-notes-mistakes", (0.32, 0.04, 0.83))]
    name, crop = shots[min(i, 1)]
    screen(fig, name, SHOT, crop, k=i)
    notes(fig, [("book", "One sheet per skill, built from the pack", YELLOW),
                ("print", "Mistakes to avoid, the fix, a solved example. Ready to print", GREEN)], y0=0.70)


def sc_tests(fig, i, f):
    board(fig)
    head(fig, "Tests", "No hints until the end, then the whole picture")
    shots = [("12-test-running", (0.225, 0.03, 0.925)), ("13-test-result", (0.205, 0.03, 0.945)),
             ("14-test-analysis", (0.205, 0.0, 0.945))]
    name, crop = shots[min(i, 2)]
    screen(fig, name, SHOT, crop, k=i)
    notes(fig, [("clock", "Question palette, flag for review, optional timer", BLUE),
                ("chart", "Results by skill, misconception, time and confidence", YELLOW),
                ("rotate", "One click to practise what went wrong", GREEN)], y0=0.72)


def sc_teacher(fig, i, f):
    board(fig)
    head(fig, "Teacher view", "What the class needs, never who got it wrong")
    shots = [("16-teacher", (0.205, 0.03, 0.945)), ("17-teacher-insight", (0.225, 0.17, 0.92)),
             ("18-teacher-kanon", (0.205, 0.03, 0.945))]
    name, crop = shots[min(i, 2)]
    screen(fig, name, SHOT, crop, k=i)
    notes(fig, [("users", "Aggregates only: a synthetic demo class or imported summaries", BLUE),
                ("lightbulb", "Most common misconception, with a reteach plan from the pack", YELLOW),
                ("shield", "Fewer than 5 real summaries? Nothing is shown", GREEN)], y0=0.72)


def sc_access(fig, i, f):
    board(fig)
    head(fig, "Offline and accessible", "Install once, learn anywhere")
    if i == 0:
        screen(fig, "22-offline-learn", SHOT, (0.225, 0.0, 0.925), k=0)
    else:
        screen(fig, "20-today-es", (0.045, 0.13, 0.43, 0.66), (0.205, 0.0, 0.945), k=1)
        screen(fig, "23-mobile", (0.49, 0.13, 0.14, 0.66), (0, 0, 1, 1), k=1, delay=0.2)
    notes(fig, [("wifi-off", "Works in airplane mode after one visit", GREEN, 0),
                ("keyboard", "Keyboard-only use, screen-reader feedback", BLUE, 1),
                ("volume", "Read aloud with the device's offline voices", YELLOW, 1),
                ("text-height", "High contrast, text up to 200%, Spanish UI", VIOLET, 1)], y0=0.72, size=21)


PACKS = [("Science", "Food-web energy flow", GREEN), ("Maths", "Adding unlike fractions", YELLOW),
         ("Reading", "Context clues, claim and evidence", BLUE), ("History", "Source reliability", ORANGE),
         ("Spanish", "Articles, agreement, ser and estar", VIOLET)]


def sc_packs(fig, i, f):
    board(fig)
    head(fig, "Any subject", "Five complete units today, more without new code")
    for j, (name, topic, c) in enumerate(PACKS):
        ax = panel(fig, (0.045 + j * 0.185, 0.42, 0.17, 0.30), k=0, delay=0.1 * j, fc=(1, 1, 1, 0.05),
                   ec=matplotlib.colors.to_rgba(c, 0.6), shadow=False)
        if ax is None:
            continue
        ptxt(ax, 0.08, 0.80, name, 26, "bold", c)
        ptxt(ax, 0.08, 0.55, "\n".join(textwrap.wrap(topic, 16)), 17, "medium", CHALK, linespacing=1.35, va="top")
        ptxt(ax, 0.08, 0.12, "28–29 questions · 5 misconceptions", 12.5, "regular", MUTED)
    nv.code_box(fig, ["public/packs/your-subject.json   # questions, skills,",
                      "                                  # misconceptions, fixes"],
                rect=(0.045, 0.16, 0.6, 0.15), size=17, k=1)
    txt(fig, 0.68, 0.25, "Or import a pack in the", 21, "medium", CHALK, k=1, delay=0.3)
    txt(fig, 0.68, 0.205, "Teacher view, even offline.", 21, "medium", CHALK, k=1, delay=0.3)


def sc_limits(fig, i, f):
    board(fig)
    head(fig, "Honest limits", "What Memora is not")
    notes(fig, [("warning", "Estimates choose the next question. They are not grades or diagnoses.", ORANGE),
                ("wrench", "Model parameters are authored by hand, not trained on data", YELLOW),
                ("users", "Not yet evaluated with real classrooms", BLUE)], x=0.08, y0=0.66, size=27, width=60,
          dy=0.15)


def sc_close(fig, i, f):
    board(fig)
    logo(fig, 0.5, 0.78, 0.032, k=0)
    nv.code_box(fig, ["$ npm install", "$ npm start      # http://localhost:5173"], rect=(0.29, 0.44, 0.42, 0.18),
                size=22, k=0)
    txt(fig, 0.5, 0.32, "Learn it, recall it later, use it somewhere new.", 34, "bold", CHALK, ha="center", k=1)
    txt(fig, 0.5, 0.25, "Memora · offline · private · any subject", 22, "medium", YELLOW, ha="center", k=1, delay=0.2)


SCENES = [
    Scene("hook", [
        S("In a classic study, students who tested themselves recalled 61% of a passage a week later.",
          "In a classic study, students who tested themselves recalled sixty one percent of a passage a week later."),
        S("Students who only reread it recalled 40%.", "Students who only reread it recalled forty."),
        S("And 2.2 billion people are still offline.", "And two point two billion people are still offline."),
        S("Most learning apps need the cloud, so they miss the learners who need them most."),
    ], sc_hook),
    Scene("title", [
        S("This is Memora: an adaptive learning engine for any subject.", "This is Memora. An adaptive learning engine for any subject."),
        S("It works with no internet, no account, and no cloud AI.", "It works with no internet, no account, and no cloud A I."),
    ], sc_title),
    Scene("loop", [
        S("Every subject runs through the same loop."),
        S("Ask a question, and ask how sure the learner is."),
        S("Find the likely misconception, and fix it with a short activity."),
        S("Then check again later, and in a new situation."),
    ], sc_loop),
    Scene("learn", [
        S("Here is the fractions unit. Every answer comes with a confidence rating."),
        S("This learner says three fifths is bigger than two thirds, and is certain."),
        S("Memora names the likely cause: thinking bigger numbers make a bigger fraction."),
        S("Certain and wrong triggers a short corrective activity, with steps and an example."),
        S("Then a fresh question checks that the fix worked, and says why it was chosen."),
    ], sc_learn),
    Scene("ladder", [
        S("Mastery is a ladder, not a streak."),
        S("Practised means three different questions right."),
        S("Recalled means right again at least a day later."),
        S("Durable means right in a new context."),
        S("Repeating an answer before it is due earns nothing."),
        S("And a lucky, unsure answer brings the recall check sooner."),
    ], sc_ladder),
    Scene("today", [
        S("The Today page shows what is due in every subject, and a daily goal."),
        S("Practice builds a fixed set of eight questions each day, from what is due, recent mistakes, and weak skills."),
        S("Booster sets aim at the misconceptions this learner has actually shown."),
    ], sc_today),
    Scene("notes", [
        S("Revision notes are compiled from the pack, one sheet per skill."),
        S("Mistakes to avoid, how to fix them, and a solved example, ready to print."),
    ], sc_notes),
    Scene("tests", [
        S("Tests give no hints until the end."),
        S("Then a breakdown by skill, misconception, time and confidence,"),
        S("with one click to practise what went wrong."),
    ], sc_tests),
    Scene("teacher", [
        S("Teachers see only aggregates, never a single learner's answers."),
        S("Here, a demo class: the most common misconception, and a reteach plan from the pack."),
        S("Real summaries stay hidden until there are at least five, to protect anonymity."),
    ], sc_teacher),
    Scene("access", [
        S("After one visit, the app works in airplane mode."),
        S("It supports keyboard use, read aloud, high contrast, large text, phones, and a Spanish interface."),
    ], sc_access),
    Scene("packs", [
        S("Five complete units ship today: science, maths, reading, history and Spanish."),
        S("A new subject is just a JSON file. The engine does not change."),
    ], sc_packs),
    Scene("limits", [
        S("Some honest limits. Estimates choose the next question; they are not grades or diagnoses."),
        S("The model parameters are written by hand, not trained."),
        S("And Memora has not yet been tested with real classrooms."),
    ], sc_limits),
    Scene("close", [
        S("Two commands run it locally.", "Two commands run it locally. N P M install, and N P M start."),
        S("Memora. Learn it, recall it later, use it somewhere new."),
    ], sc_close),
]

if __name__ == "__main__":
    main(SCENES, out=str(HERE / "memora-demo.mp4"), target_s=170)
