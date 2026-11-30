#!/usr/bin/env python3
"""
Authoring tool for the falls: `fall_forward` (ends face down) and `fall_backward`
(ends face up), each in the 4 directions the character can be facing.

Everything is made of drawings that are already in the standard sheet: whole
frames (`frame` pieces) and, for one fall, a body and a head from different
frames. Frames are moved, rotated and mirrored, never stretched, and nothing is
baked: the falls only exist as compositions in the JSON.

fall_forward
  down   LPC's own hurt: the character collapses towards the camera.
  right  stands, tips over forward around the feet, twists while falling
         (1h_slash right 2) and lands seen from behind (shoot up 2 / 11, then
         thrust up 5), so the face never shows: those back views turned 90 degrees.
  left   the same frames mirrored (sx = -1) and turned the other way.
  up     from behind leans over to its left (idle up 0 turned 25 degrees) and twists
         down onto the ground through the same back views as falling left (shoot up 2,
         11, thrust up 5, mirrored), ending in that fall's pose.

fall_backward
  right  tips over backwards around the feet with the arms flying up (spellcast
  left   right 4, 5) and stays like that on the ground, face up, moved along as it
         turns so the lying body is in the middle of the cell (every frame inside it).
  down   facing the camera: jolted (hurt 1), the arms flung out (spellcast down 4)
         leaning to its right (screen left) 30 degrees, then falling right's last
         frames: it lies sideways on its back, the head to the left.
  up     facing away: the knees bend (jump up 1), the arms flung out (spellcast up 4)
         leaning to its right (screen right), then falling left's last frames: it
         lies sideways on its back, the head to the right. Lying poses are always
         sideways: a body lying along the screen's vertical does not match the
         projection (in a sideways pose the image height is the height above the
         floor).

Writes sources/extended/definitions/fall.json. Run from the repo root:
    python3 tools/extended/build_fall.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, subprocess
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "fall.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
T = 125          # LPC previews its animations at 8 fps
T_LAST = 600     # hold the body on the ground
SINGLE_ROW = {"hurt", "climb"}
# sheet file (ANIMATION_OFFSETS name) of the rows whose frame names differ
SHEET_OF = {"1h_slash": "backslash", "1h_halfslash": "halfslash", "combat": "combat_idle"}


def sheet_name(anim):
    return SHEET_OF.get(anim, anim)


def frame_name(anim, d, f):
    return f"{anim}_{f}" if anim in SINGLE_ROW else f"{anim}_{d}_{f}"


def base(bt, anim, d, f):
    """Opaque pixels of the base body (+ head) in one standard frame."""
    a = np.zeros((64, 64), bool)
    for folder in (f"body/bodies/{bt}", f"head/heads/human/{bt}"):
        img = np.array(Image.open(os.path.join(SHEETS, folder, sheet_name(anim) + ".png")).convert("RGBA"))
        r = 0 if anim in SINGLE_ROW else DIRS.index(d)
        a |= img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    return a


def feet(mask):
    """Bottom-centre of the figure: the point that stays planted."""
    ys, xs = np.where(mask)
    bottom = ys.max()
    row = np.where(mask[bottom])[0]
    return (int(round((row.min() + row.max() + 1) / 2)), int(bottom) + 1)


def mirror(mask, pivot):
    """The mask mirrored around the pivot's x, as `sx = -1` draws it."""
    out = np.zeros_like(mask)
    ys, xs = np.where(mask)
    mx = 2 * pivot[0] - 1 - xs
    ok = (mx >= 0) & (mx < mask.shape[1])
    out[ys[ok], mx[ok]] = True
    return out


def x_extent(mask, pivot, deg):
    """Leftmost and rightmost x (cell px, pixel edges) of the figure rotated by `deg`
    around `pivot`."""
    ys, xs = np.where(mask)
    th = math.radians(deg)
    px, py = pivot
    lo, hi = 1e9, -1e9
    for cx, cy in ((0, 0), (1, 0), (0, 1), (1, 1)):
        dx = xs + cx - px; dy = ys + cy - py
        x = px + dx * math.cos(th) - dy * math.sin(th)
        lo, hi = min(lo, float(x.min())), max(hi, float(x.max()))
    return lo, hi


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


# the ground line: where the feet of a standing frame end
GROUND = 62
# falling forward facing away from the camera: after leaning left (idle up 0 turned 25°),
# these back views, mirrored as when falling left, (anim, frame, degrees, bounce)
UP_LANDING = [("shoot", 2, -55, 0), ("shoot", 2, -80, 0), ("shoot", 11, -90, -1),
              ("thrust", 5, -90, 0)]
# falling backwards facing the camera or away from it: how far the arms-flung frame leans
# towards the side it falls to (degrees)
SIDE_LEAN = 30
# the eye band's brows: rows above the neutral expression patch (other tools move the eyes)
BROWS = 2


def eye_band(bt, anim, d, f):
    """Rect of the eyes in a frame: the neutral expression patch, plus the brows above it."""
    img = np.array(Image.open(os.path.join(SHEETS, "head", "faces", bt, "neutral",
                                           sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    a = img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    ys, xs = np.where(a)
    # the patch's last row is plain skin under the eyes: it stays, and fills the rows they leave
    return [int(xs.min()), int(ys.min()) - BROWS, int(xs.max()) + 1, int(ys.max())]


def head_top(bt, anim, d, f):
    """Centre x and top y of the base head in a standard frame."""
    img = np.array(Image.open(os.path.join(SHEETS, "head", "heads", "human", bt, sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    a = img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    ys, xs = np.where(a)
    return [int(round((xs.min() + xs.max() + 1) / 2)), int(ys.min())]


def head_anchor(bt, anim, d, f):
    """Centre x and bottom (chin) y of the base head in a standard frame."""
    img = np.array(Image.open(os.path.join(SHEETS, "head", "heads", "human", bt, sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    a = img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    ys, xs = np.where(a)
    return ((xs.min() + xs.max() + 1) / 2, int(ys.max()))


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

    def frame(anim, d, f, pivot=None):
        """A whole standard frame. Its pivot is the point it turns around (the
        feet by default); a frame keeps the first pivot it was given."""
        name = frame_name(anim, d, f)
        if name not in pieces:
            pieces[name] = {"kind": "frame", "anim": sheet_name(anim), "dir": d, "frame": f,
                            "pivot": list(pivot or feet(base(bt, anim, d, f)))}
        return name

    def tipping(steps, d, mirrored=False):
        """Frames turning around their feet: (anim, frame, degrees, bounce) per step."""
        seq = []
        for anim, f, deg, bounce in steps:
            name = frame(anim, d, f)
            pivot = tuple(pieces[name]["pivot"])
            m = base(bt, anim, d, f)
            if mirrored:
                m = mirror(m, pivot)
            # a frame in the air (jump) comes down to the ground line
            landed = max(0, GROUND - pivot[1])
            seq.append(L(name, y=ground_offset(m, pivot, deg) + landed + bounce, r=deg,
                         sx=-1 if mirrored else 1))
        return seq

    def centred(steps, d, shift):
        """tipping(), each frame moved `shift` px along x by how far it has turned (|deg| / 90),
        and never past the cell's edges: turning around the feet, the lying body would stick
        out of the cell; moved, it lies in the middle of it."""
        out = []
        for layer, (anim, f, deg, _) in zip(tipping(steps, d), steps):
            lo, hi = x_extent(base(bt, anim, d, f), pieces[layer["p"]]["pivot"], deg)
            dx = max(math.ceil(-lo), min(math.floor(64 - hi), round(shift * abs(deg) / 90)))
            if dx: layer["x"] = dx
            out.append(layer)
        return out

    def timed(layer_lists):
        frames = [{"t": T, "layers": [l] if isinstance(l, dict) else l} for l in layer_lists]
        frames[-1]["t"] = T_LAST
        frames[-1]["events"] = ["down"]
        return frames

    forward, backward = {}, {}

    # ---- fall_forward ----------------------------------------------------------------
    # hurt 5 turns around the feet (other definitions turn it half a turn); first, so it keeps
    # that pivot (down draws it unturned)
    hurt5 = frame("hurt", "down", 5, (32, 62))
    assert pieces[hurt5]["pivot"] == [32, 62]
    forward["down"] = timed([L(frame("hurt", "down", i, (32, 32))) for i in range(6)])
    # right: lands seen from behind; left: the same drawings mirrored
    landing = [("1h_slash", "right", 2, 55, 0), ("shoot", "up", 2, 80, 0),
               ("shoot", "up", 11, 90, -1), ("thrust", "up", 5, 90, 0)]
    for d, sign in (("right", 1), ("left", -1)):
        seq = tipping([("idle", 0, 0, 0), ("idle", 0, 25 * sign, 0)], d)
        for anim, src, f, deg, bounce in landing:
            seq += tipping([(anim, f, deg * sign, bounce)], src, mirrored=sign < 0)
        forward[d] = timed(seq)
    # up: seen from behind it leans over to its left and twists down onto the ground, ending
    # in the same pose as falling left (the back views of that fall, mirrored)
    seq = tipping([("idle", 0, 0, 0), ("idle", 0, -25, 0)], "up")
    for anim, f, deg, bounce in UP_LANDING:
        seq += tipping([(anim, f, deg, bounce)], "up", mirrored=True)
    forward["up"] = timed(seq)
    assert forward["up"][-1]["layers"] == forward["left"][-1]["layers"]

    # ---- fall_backward ---------------------------------------------------------------
    # right / left: tip over backwards with the arms flying up, and stay like that
    falling = [("idle", 0, 0, 0), ("idle", 0, 20, 0), ("spellcast", 4, 45, 0),
               ("spellcast", 5, 70, 0), ("spellcast", 5, 90, -1), ("spellcast", 5, 90, 0)]
    # moved so that lying it is in the middle of the cell, every frame inside it
    shifts = {}
    for d, sign in (("right", -1), ("left", 1)):
        a, f, deg, _ = falling[-1]
        name = frame(a, d, f)
        lo, hi = x_extent(base(bt, a, d, f), pieces[name]["pivot"], deg * sign)
        shifts[d] = round(32 - (lo + hi) / 2)
        backward[d] = timed(centred([(a, f, deg * sign, b) for a, f, deg, b in falling], d,
                                    shifts[d]))

    # down / up: lying sideways on the back as falling from the side does (a body lying along
    # the screen's vertical does not match the projection), over its right shoulder: facing the
    # camera that is screen left, so it ends as falling right (the head to the left); facing
    # away, screen right, as falling left. Jolted (hurt 1) or the knees bending (jump up 1),
    # the arms flung out leaning that way (spellcast 4 turned SIDE_LEAN), then the side fall's
    # last three frames.
    for d, side, sign, jolt in (("down", "right", -1, L(frame("hurt", "down", 1, (32, 32)))),
                                ("up", "left", 1, L(frame("jump", "up", 1)))):
        seq = [L(frame("idle", d, 0)), jolt] + centred([("spellcast", 4, SIDE_LEAN * sign, 0)], d,
                                                        shifts[side])
        seq += centred([(a, f, deg * sign, b) for a, f, deg, b in falling[3:]], side, shifts[side])
        backward[d] = timed(seq)
        assert backward[d][-1]["layers"] == backward[side][-1]["layers"]

    order = lambda frames: {d: frames[d] for d in DIRS}
    return {"pieces": pieces, "actions": {
        "fall_forward": {"label": "Fall forward", "loop": False, "directions": order(forward)},
        "fall_backward": {"label": "Fall backward", "loop": False, "directions": order(backward)},
    }}


def main():
    doc = {
        "id": "fall",
        "generatedBy": "tools/extended/build_fall.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        "maskReference": {},
        "actions": [{"id": "fall_forward", "label": "Fall forward", "bake": False},
                    {"id": "fall_backward", "label": "Fall backward", "bake": False}],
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
