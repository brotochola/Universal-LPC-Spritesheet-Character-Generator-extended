#!/usr/bin/env python3
"""
Authoring tool for a social action of an urban game, no weapon, in the 4 directions, made
of drawings the standard sheet already has: the standing frame (idle 0) with arms of other
frames swapped in, cut with the arm masks.

talk       chatting: small hand gestures (open hands, both hands, a hand on the hip) and
           small nods, looping in about two seconds.

Arms are cut with the arm masks (the bare arm) and the pixels a sleeve can add around them
(the union of the sleeved shirts), so long sleeves come along whole and leave nothing behind.

Writes sources/extended/definitions/social.json (no props: nothing is drawn). Run from the
repo root:
    python3 tools/extended/build_social.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import glob, os, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, JSON)
import build_fall as fall  # noqa: E402  (frame names, head anchors)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "social.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
SINGLE_ROW = {"hurt", "climb"}
FILL = 6            # widest gap closed where an arm was cut out of a piece


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def cell(path, anim, d, f):
    img = np.array(Image.open(os.path.join(SHEETS, path, fall.sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def body_cell(bt, anim, d, f):
    return cell(f"body/bodies/{bt}", anim, d, f)


def arm_parts(bt, anim, d, f):
    return guns.arm_parts(bt, fall.sheet_name(anim), d, f)


def arm_of(bt, anim, d, f, side):
    """One arm of the arm mask as (y, x) pixels: `side` "left"/"right" is the viewer's
    left / right (from the front and the back); "near"/"far" (from the side) is the arm
    drawn over the torso / the one sticking out."""
    parts = arm_parts(bt, anim, d, f)[:2]
    if side in ("left", "right"):
        by_x = sorted(parts, key=lambda p: p[:, 1].mean())
        return by_x[0] if side == "left" else by_x[-1]
    if side == "far" and len(parts) < 2:
        return None          # hidden behind the body
    return parts[0] if side == "near" else parts[1]


def rect_of(part, pad=1, top=None, bottom=None):
    x0, y0 = int(part[:, 1].min()) - pad, int(part[:, 0].min()) - pad
    x1, y1 = int(part[:, 1].max()) + 1 + pad, int(part[:, 0].max()) + 1 + pad
    if top is not None: y0 = top
    if bottom is not None: y1 = bottom
    return [max(0, x0), max(0, y0), min(64, x1), min(64, y1)]


def dilate4(m):
    o = m.copy()
    o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    return o


def mask_of(pixels):
    m = np.zeros((64, 64), bool)
    m[pixels[:, 0], pixels[:, 1]] = True
    return m


def runs(mask):
    """A mask as rects one row high (for `whole`, which takes rects)."""
    out = []
    for y in range(64):
        xs = np.where(mask[y])[0]
        if not len(xs):
            continue
        start = prev = int(xs[0])
        for x in [int(v) for v in xs[1:]] + [None]:
            if x is not None and x == prev + 1:
                prev = x
                continue
            out.append([start, y, prev + 1, y + 1])
            if x is not None:
                start = prev = x
    return out


# Shirts and jackets with sleeves: the arm mask is the bare arm, and a sleeve is a pixel or two
# wider, so the pixels a sleeve can add around an arm (the union of the sleeved torso items)
# go with the arm: cut with it, and taken out of a torso that loses it.
SLEEVE_ITEMS = ["torso/clothes/*/*/{bt}/{anim}.png", "torso/clothes/*/{bt}/{anim}.png"]
_sleeves = {}


def sleeves(bt, anim, d, f):
    """Where some sleeved shirt draws in a standard frame."""
    key = (bt, fall.sheet_name(anim))
    if key not in _sleeves:
        acc = np.zeros((256, 64 * 24), bool)
        for pattern in SLEEVE_ITEMS:
            for path in sorted(glob.glob(os.path.join(SHEETS, pattern.format(bt=bt, anim=key[1])))):
                if "sleeveless" in path:
                    continue
                a = np.array(Image.open(path).convert("RGBA"))[..., 3] > 0
                h, w = min(256, a.shape[0]), min(acc.shape[1], a.shape[1])
                acc[:h, :w] |= a[:h, :w]
        _sleeves[key] = acc
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return _sleeves[key][r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def overhang(bt, src, part, top=None):
    """The sleeve pixels around an arm (`part`, arm mask pixels of frame `src`): at most 2 px
    from it, where a sleeved shirt draws, off the base body (not on the torso, the legs or the
    other arm)."""
    m = mask_of(part)
    body = body_cell(bt, *src)[..., 3] > 0
    out = dilate4(dilate4(m)) & sleeves(bt, *src) & ~body
    if top is not None:
        out[:top] = False
    return out


class Author:
    def __init__(self, bt):
        self.bt = bt
        self.pieces = {}

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.social-<tag>`."""
        name = f"{fall.frame_name(anim, d, f)}.social-{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name


def armless(a, tag, src, parts, cap=None):
    """The body of frame `src` without the arms `parts` (arm mask pixels), from row `cap` down
    (the shoulders stay) or all of them, with the sleeve pixels around them; the holes they
    leave in the torso are filled."""
    bt = a.bt
    gone = [rect_of(p, pad=1, top=cap, bottom=58) for p in parts]
    whole = [r for p in parts for r in runs(overhang(bt, src, p, top=cap))]
    kw = {}
    if gone: kw["erase"] = gone
    if whole: kw["whole"] = whole
    return a.cut(tag, "body", *src, fill=FILL, **kw)


class Pose:
    """The standing frame (idle 0) cut so arms can be swapped: the body without the arms in
    `drop` (from row `cap` down, so the shoulders stay; all of them without it), the head,
    back hair and gear."""

    def __init__(self, a, d, drop=(), cap=None):
        bt = a.bt
        S = ("idle", d, 0)
        parts = [p for p in (arm_of(bt, *S, side) for side in drop) if p is not None]
        tag = "torso" + "".join(s[0] for s in sorted(drop)) + (str(cap) if cap else "")
        self.torso = armless(a, tag, S, parts, cap)
        self.head = a.cut("head", "head", *S)
        self.headback = a.cut("headback", "headback", *S, fill=FILL)
        self.gear = a.cut("gear", "gear", *S, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", *S, fill=FILL)

    def layers(self, behind=(), arms=(), over=(), head=(0, 0)):
        """Layers: back hair, back gear, `behind` (arms behind the body), body, gear, `arms`,
        head, `over` (in front of the head); the head and back hair moved `head`."""
        hx, hy = head
        return ([L(self.headback, hx, hy), L(self.gearback)] + list(behind)
                + [L(self.torso), L(self.gear)] + list(arms)
                + [L(self.head, hx, hy)] + list(over))


def timed(steps):
    return [{"t": t, "layers": layers} for layers, t in steps]


# ----------------------------------------------------------------------------- talk
# Chatting: the standing frame with each arm taken from a frame whose torso is the same
# (spellcast 1-3, emote 0: LPC draws only the arms differently). Per frame: (arm on the
# viewer's left / near, arm on the right / far, head nod px, duration). Arm codes: "idle"
# hanging, "on" both hands in front (spellcast 1), "to" together (spellcast 2), "out" the open
# hand out to the side, palm up (spellcast 3), "hip" the hand on the hip (emote 0). The last
# frame is on its way back to the first, so the loop never stands still.
TALK_SRC = {"idle": ("idle", 0), "on": ("spellcast", 1), "to": ("spellcast", 2), "out": ("spellcast", 3),
            "hip": ("emote", 0)}
TALK = {
    "down": [("idle", "idle", 0, 260), ("out", "hip", 1, 240), ("out", "hip", 0, 220), ("on", "on", 0, 260),
             ("on", "on", 1, 220), ("to", "hip", 0, 280), ("idle", "out", 1, 240), ("idle", "on", 0, 200)],
    "up": [("idle", "idle", 0, 260), ("hip", "out", 1, 240), ("hip", "out", 0, 220), ("on", "on", 0, 260),
           ("on", "on", 1, 220), ("out", "out", 0, 280), ("out", "idle", 1, 240), ("on", "idle", 0, 200)],
    "right": [("idle", "idle", 0, 260), ("on", "idle", 1, 240), ("on", "on", 0, 220), ("to", "to", 0, 260),
              ("to", "to", 1, 220), ("hip", "on", 0, 280), ("on", "on", 1, 240), ("idle", "on", 0, 200)],
}
TALK["left"] = TALK["right"]
TALK_PAD = 2


def talk(a):
    out = {}
    bt = a.bt
    for d in DIRS:
        sides = ("left", "right") if d in ("down", "up") else ("near", "far")
        p = Pose(a, d, drop=sides)
        cache = {}

        def arm(code, side, d=d, cache=cache):
            """[layer] of one arm, [] when the frame hides it behind the body. The torso of
            these frames is the standing one's, so the arm is everything around it (TALK_PAD px
            beyond its mask): the sleeve, its outline and where it meets the shirt come whole."""
            if (code, side) not in cache:
                anim, f = TALK_SRC[code]
                src = (anim, d, f)
                part = arm_of(bt, *src, side)
                if part is None:
                    cache[code, side] = []
                else:
                    box = rect_of(part, pad=TALK_PAD)
                    cache[code, side] = [L(a.cut(f"{code}{side}", "arms", *src, rects=[], whole=[box]))]
            return cache[code, side]

        steps = []
        for left, right, nod, t in TALK[d]:
            # the far arm (from the side) is behind the body
            if d in ("down", "up"):
                layers = p.layers(arms=arm(left, sides[0]) + arm(right, sides[1]), head=(0, nod))
            else:
                layers = p.layers(behind=arm(right, "far"), arms=arm(left, "near"), head=(0, nod))
            steps.append((layers, t))
        out[d] = timed(steps)
    return out


ACTIONS = [
    ("talk", "Talking", True),
]
# talking moves no piece away from where LPC draws it (the arms come from frames with the
# same torso): the gaps are LPC's own, and the seam closer would only bridge the hair to a hand
NO_SEAMS = {"talk"}


def build(bt):
    a = Author(bt)
    dirs = {"talk": talk(a)}
    actions = {}
    for aid, label, loop in ACTIONS:
        actions[aid] = {"label": label, "loop": loop, "directions": {d: dirs[aid][d] for d in DIRS}}
    return {"pieces": a.pieces, "actions": actions}


def main():
    body_types = {bt: build(bt) for bt in BODY_TYPES}
    doc = {
        "id": "social",
        "generatedBy": "tools/extended/build_social.py",
        # nothing is drawn: every piece is cut from the character's own frames
        "props": {"image": "", "pieces": {}, "credits": []},
        # the arms are cut with the weapons' arm masks
        "maskReference": {bt: guns.mask_reference(bt) for bt in BODY_TYPES},
        "actions": [{"id": aid, "label": label, "bake": False, **({"seams": False} if aid in NO_SEAMS else {})}
                    for aid, label, _ in ACTIONS],
        "bodyTypes": body_types,
    }
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
