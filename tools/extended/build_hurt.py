#!/usr/bin/env python3
"""
Authoring tool for the directional "hurt" (collapse) action.

LPC's `hurt` row has a single direction: the character collapses forward,
towards the camera. This builds the same fall for the 4 directions out of frames
that are already in the standard sheet (`frame` pieces: no new pixels, nothing is
baked). Frames are only moved and rotated, never stretched:

  down   the original hurt frames, untouched
  up     facing north, the character falls backwards and ends face up:
         standing (idle) -> knees bend (jump 1) -> drops sitting (sit 2, sit 0)
         -> on the back, built from pieces (body, backpack, head, back hair) turned
         180 degrees: knees up (sit 0 body + the slightly tilted head of hurt 1),
         then flat with the arms open (jump 4 body + the more tilted head of hurt 2)
  left/  the standing frame (idle) tipping over forward around the feet:
  right  0, 20, 45, 70, 90 degrees, always resting on the ground

Writes sources/extended/definitions/hurt.json. Run from the repo root:
    python3 tools/extended/build_hurt.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, subprocess
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "hurt.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
T = 125          # LPC previews hurt at 8 fps
T_LAST = 600     # hold the body on the ground


def base(bt, anim, d, f):
    """Opaque pixels of the base body (+ head) in one standard frame."""
    a = np.zeros((64, 64), bool)
    for folder in (f"body/bodies/{bt}", f"head/heads/human/{bt}"):
        img = np.array(Image.open(os.path.join(SHEETS, folder, anim + ".png")).convert("RGBA"))
        r = 0 if anim == "hurt" else DIRS.index(d)
        a |= img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    return a


def center(mask):
    ys, xs = np.where(mask)
    return (int(round((xs.min() + xs.max() + 1) / 2)), int(round((ys.min() + ys.max() + 1) / 2)))


def feet(mask):
    """Bottom-centre of the figure: the point that stays planted."""
    ys, xs = np.where(mask)
    bottom = ys.max()
    row = np.where(mask[bottom])[0]
    return (int(round((row.min() + row.max() + 1) / 2)), int(bottom) + 1)


def ground_offset(mask, pivot, deg):
    """How far to lift the figure rotated by `deg` around `pivot` so its lowest
    pixel rests on the ground line (the pivot's y) instead of sinking into it."""
    ys, xs = np.where(mask)
    th = math.radians(deg)
    px, py = pivot
    # pixel corners, rotated clockwise (screen space) around the pivot
    lowest = -1e9
    for cx, cy in ((0, 0), (1, 0), (0, 1), (1, 1)):
        dx = xs + cx - px; dy = ys + cy - py
        lowest = max(lowest, float((dx * math.sin(th) + dy * math.cos(th)).max()))
    return -int(math.ceil(lowest)) if lowest > 0 else 0


# turning a front-facing frame 180 degrees around this point puts its head at
# the bottom of the cell, resting on the ground line
BACK_PIVOT = (32, 39)


def head_anchor(bt, anim, d, f):
    """Centre x and bottom (chin) y of the base head in a standard frame."""
    img = np.array(Image.open(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png")).convert("RGBA"))
    r = 0 if anim == "hurt" else DIRS.index(d)
    a = img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    ys, xs = np.where(a)
    return ((xs.min() + xs.max() + 1) / 2, int(ys.max()))


def ground_drop(mask):
    """Pixels to move a figure down so its lowest pixel touches the ground line."""
    ys, _ = np.where(mask)
    return max(0, 61 - int(ys.max()))


def L(p, x=0, y=0, r=0):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    return layer


def build(bt):
    pieces = {}

    def frame(anim, d, f, pivot):
        name = f"{anim}_{f}" if anim == "hurt" else f"{anim}_{d}_{f}"
        if name in pieces:
            pivot = pieces[name]["pivot"]
        pieces[name] = {"kind": "frame", "anim": anim, "dir": d, "frame": f, "pivot": list(pivot)}
        return name

    frames = {}
    # down: LPC's own frames
    frames["down"] = [{"t": T if i < 5 else T_LAST, "layers": [L(frame("hurt", "down", i, (32, 32)))]}
                      for i in range(6)]

    # up: falls backwards (towards the camera) and ends face up
    def turned(anim, d, f, head_from_hurt=None, head_dy=0):
        """A front-facing frame rebuilt from its pieces, every piece turned 180
        degrees around the same point so the head lands at the bottom.
        `head_from_hurt`: take the head (and back hair) from that frame of the
        original hurt instead, whose head is tilted, glued to this body's neck.
        `head_dy`: extra screen offset for that head, by eye (negative = up)."""
        layers = []
        for kind in ("headback", "gearback", "body", "gear", "head"):
            x = y = 0
            if head_from_hurt is not None and kind in ("head", "headback"):
                hf = head_from_hurt
                name = f"hurt_{hf}.{kind}"
                pieces[name] = {"kind": kind, "anim": "hurt", "dir": "down", "frame": hf,
                                "pivot": list(BACK_PIVOT)}
                (bx, bb), (hx, hb) = head_anchor(bt, anim, d, f), head_anchor(bt, "hurt", "down", hf)
                # upright offset from the hurt head to this body's neck; turned 180 degrees it flips sign
                x, y = -int(round(bx - hx)), -(bb - hb) + head_dy
            else:
                name = f"{anim}_{d}_{f}.{kind}"
                pieces[name] = {"kind": kind, "anim": anim, "dir": d, "frame": f, "pivot": list(BACK_PIVOT)}
            layers.append(L(name, x=x, y=y, r=180))
        return layers

    sit_drop = ground_drop(base(bt, "sit", "up", 2))
    frames["up"] = [
        {"t": T, "layers": [L(frame("idle", "up", 0, (32, 32)))]},
        {"t": T, "layers": [L(frame("jump", "up", 1, (32, 32)))]},
        {"t": T, "layers": [L(frame("sit", "up", 2, (32, 32)), y=sit_drop)]},
        {"t": T, "layers": [L(frame("sit", "up", 0, (32, 32)))]},
        {"t": T, "layers": turned("sit", "down", 0, head_from_hurt=4, head_dy=-2)},
        {"t": T_LAST, "layers": turned("jump", "down", 4, head_from_hurt=2)},
    ]

    # left / right: the standing frame tips over forward around the feet
    for d, sign in (("right", 1), ("left", -1)):
        m = base(bt, "idle", d, 0)
        pivot = feet(m)
        stand = frame("idle", d, 0, pivot)
        seq = []
        for deg, t, bounce in ((0, T, 0), (20, T, 0), (45, 100, 0), (70, 90, 0), (90, 90, -1), (90, T_LAST, 0)):
            r = deg * sign
            seq.append({"t": t, "layers": [L(stand, y=ground_offset(m, pivot, r) + bounce, r=r)]})
        frames[d] = seq

    for d in DIRS:
        frames[d][-1]["events"] = ["down"]
    return {"pieces": pieces, "actions": {"hurt_4dir": {"label": "Hurt (4 directions)", "loop": False,
                                                         "directions": frames}}}


def main():
    doc = {
        "id": "hurt",
        "generatedBy": "tools/extended/build_hurt.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        "maskReference": {},
        "actions": [{"id": "hurt_4dir", "label": "Hurt (4 directions)", "bake": False}],
        "bodyTypes": {bt: build(bt) for bt in BODY_TYPES},
    }
    with open(OUT_JSON, "w") as fh:
        json.dump(doc, fh, indent=1)
        fh.write("\n")
    try:
        subprocess.run(["npx", "prettier", "--write", OUT_JSON], cwd=ROOT, check=False,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        pass
    print("wrote", OUT_JSON)


if __name__ == "__main__":
    main()
