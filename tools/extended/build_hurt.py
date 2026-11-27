#!/usr/bin/env python3
"""
Authoring tool for the directional "hurt" (collapse) action.

LPC's `hurt` row has a single direction: the character collapses forward,
towards the camera. This builds the same fall for the 4 directions out of frames
that are already in the standard sheet (`frame` pieces: no new pixels, nothing is
baked), moved, rotated and scaled frame by frame:

  down   the original hurt frames, untouched
  left/  standing -> crouch (jump frame 1) -> tipping forward (rotated around the
  right  feet) -> lying (hurt frame 5 rotated 90 degrees, a lossless rotation)
  up     standing -> crouch -> squashed towards the feet (the body tips away from
         the camera) -> lying with the head away (hurt frame 5 rotated 180 degrees)

Writes sources/extended/definitions/hurt.json. Run from the repo root:
    python3 tools/extended/build_hurt.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, os, subprocess
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "hurt.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
T = 125          # LPC previews hurt at 8 fps
T_LAST = 600     # hold the body on the ground


def lying_center(bt):
    """Centre of the base body lying on the ground (hurt frame 5)."""
    img = np.array(Image.open(os.path.join(SHEETS, "body", "bodies", bt, "hurt.png")).convert("RGBA"))
    a = img[0:64, 5 * 64:6 * 64, 3] > 0
    ys, xs = np.where(a)
    return (int(round((xs.min() + xs.max() + 1) / 2)), int(round((ys.min() + ys.max() + 1) / 2)))


def feet(bt, anim, d, f):
    """Bottom-centre of the base body in a frame (the point that stays planted)."""
    img = np.array(Image.open(os.path.join(SHEETS, "body", "bodies", bt, anim + ".png")).convert("RGBA"))
    r = DIRS.index(d)
    a = img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    ys, xs = np.where(a)
    return (int(round((xs.min() + xs.max() + 1) / 2)), int(ys.max()) + 1)


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def build(bt):
    pieces = {}

    def full(anim, d, f, pivot):
        name = f"{anim}_{f}" if anim == "hurt" else f"{anim}_{d}_{f}"
        pieces.setdefault(name, {"kind": "frame", "anim": anim, "dir": d, "frame": f, "pivot": list(pivot)})
        return name

    cx, cy = lying_center(bt)
    lying = full("hurt", "down", 5, (cx, cy))
    frames = {}
    # down: LPC's own frames
    frames["down"] = [{"t": T if i < 5 else T_LAST, "layers": [L(full("hurt", "down", i, (32, 32)))]}
                      for i in range(6)]
    # left / right: tip over forward, around the feet
    for d, sign in (("right", 1), ("left", -1)):
        fx, fy = feet(bt, "jump", d, 1)
        stand = full("idle", d, 0, (32, 32))
        crouch = full("jump", d, 1, (fx, fy))
        shift = 10 * sign                      # the body lands in front of the feet
        frames[d] = [
            {"t": T, "layers": [L(stand)]},
            {"t": T, "layers": [L(crouch)]},
            {"t": T, "layers": [L(crouch, r=20 * sign)]},
            {"t": T, "layers": [L(crouch, x=sign, y=1, r=40 * sign)]},
            {"t": T, "layers": [L(lying, x=shift, y=1, r=-90 * sign)]},
            {"t": T_LAST, "layers": [L(lying, x=shift, y=2, r=-90 * sign)]},
        ]
    # up: the body tips away from the camera -> it gets shorter towards the feet
    fx, fy = feet(bt, "jump", "up", 1)
    stand = full("idle", "up", 0, (32, 32))
    crouch_up = full("jump", "up", 1, (fx, fy))
    frames["up"] = [
        {"t": T, "layers": [L(stand)]},
        {"t": T, "layers": [L(crouch_up)]},
        {"t": T, "layers": [L(crouch_up, sy=0.85)]},
        {"t": T, "layers": [L(crouch_up, sy=0.7)]},
        {"t": T, "layers": [L(lying, y=-1, r=180)]},
        {"t": T_LAST, "layers": [L(lying, r=180)]},
    ]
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
