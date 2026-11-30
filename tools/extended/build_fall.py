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
  up     facing north, falls towards the camera and ends face up: knees bend
         (jump up 1), drops sitting (sit up 2, 0), then on the back, rebuilt
         from pieces turned 180 degrees (sit down 0 / jump down 4 bodies with the
         tilted heads of hurt 4 / hurt 2).
  right  tips over backwards around the feet with the arms flying up (spellcast
  left   right 4, 5) and stays like that on the ground, face up.
  down   facing the camera: jolted (hurt 1), loses the floor with the arms flying
         out (jump down 4), then lies on the back seen from the feet: arms spread
         (spellcast down 4 torso cut at the hips and lowered), the head a little
         lower on the shoulders, the soles towards the camera (back-view shoes,
         spread apart).

Writes sources/extended/definitions/fall.json. Run from the repo root:
    python3 tools/extended/build_fall.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, subprocess
import numpy as np
from PIL import Image
import pitch  # card pitch per frame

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
# the ground line: where the feet of a standing frame end
GROUND = 62
# falling forward facing away from the camera: after leaning left (idle up 0 turned 25°),
# these back views, mirrored as when falling left, (anim, frame, degrees, bounce)
UP_LANDING = [("shoot", 2, -55, 0), ("shoot", 2, -80, 0), ("shoot", 11, -90, -1),
              ("thrust", 5, -90, 0)]
# lying on the back seen from the feet: the torso is cut at the hips and lowered onto the
# soles (the shoes of a back view, below SOLES); the head sinks NECK more on the shoulders
HIPS, SOLES, LYING_DROP, NECK = 50, 54, 5, 2
SPREAD = 3        # each sole moves this far out
# the head thrown back on the floor, seen from the feet: the eyes (and brows) move up
# EYES_UP rows, the hair (with hats) is squashed to HAIR_SY of its height keeping the top
# of the head, and the head goes behind the body (the chin hides behind the chest)
EYES_UP, BROWS, HAIR_SY = 3, 2, 0.75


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


def ground_drop(mask):
    """Pixels to move a figure down so its lowest pixel touches the ground line."""
    ys, _ = np.where(mask)
    return max(0, 61 - int(ys.max()))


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
    def turned(anim, d, f, head_from_hurt, head_dy=0):
        """A front-facing frame rebuilt from its pieces, every piece turned 180
        degrees around the same point so the head lands at the bottom, with the
        tilted head (and back hair) of a hurt frame glued to this body's neck.
        `head_dy`: extra screen offset for that head, by eye (negative = up)."""
        layers = []
        for kind in ("headback", "gearback", "body", "gear", "head"):
            x = y = 0
            if kind in ("head", "headback"):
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
    backward["up"] = timed([L(frame("idle", "up", 0)), L(frame("jump", "up", 1)),
                            L(frame("sit", "up", 2), y=sit_drop), L(frame("sit", "up", 0)),
                            turned("sit", "down", 0, 4, head_dy=-2), turned("jump", "down", 4, 2)])
    # right / left: tip over backwards with the arms flying up, and stay like that
    falling = [("idle", 0, 0, 0), ("idle", 0, 20, 0), ("spellcast", 4, 45, 0),
               ("spellcast", 5, 70, 0), ("spellcast", 5, 90, -1), ("spellcast", 5, 90, 0)]
    for d, sign in (("right", -1), ("left", 1)):
        backward[d] = timed(tipping([(a, f, deg * sign, b) for a, f, deg, b in falling], d))

    # down: facing the camera, falls backwards and ends on the back seen from the
    # feet (modelled on a PixelLab render): jolted (hurt 1), loses the floor with the
    # arms flying out (jump down 4), then lies with the arms spread (spellcast down 4
    # torso, cut at the hips and lowered), the head a little lower on the shoulders
    # (the neck seen end-on), and the soles towards the camera (the shoes of a back
    # view) right under the hips: the legs are hidden by the foreshortening. The
    # backpack is under the body and not drawn.
    def on_back(drop):
        """The lying composition, `drop` pixels of the way down (LYING_DROP = landed)."""
        upper = "spellcast_down_4.upper"
        # in front of the head: without the neck the head hid
        pieces[upper] = {"kind": "upper", "anim": "spellcast", "dir": "down", "frame": 4, "cut": HIPS,
                         "dropUnderHead": True}
        # each sole on its own, spread apart like the feet of someone on the back
        soles = []
        for side, keep in (("left", [[0, 0, 64, SOLES], [32, SOLES, 64, 64]]),
                           ("right", [[0, 0, 64, SOLES], [0, SOLES, 32, 64]])):
            name = f"idle_up_0.{side}sole"
            pieces[name] = {"kind": "body", "anim": "idle", "dir": "up", "frame": 0, "whole": keep}
            soles.append((name, -SPREAD if side == "left" else SPREAD))
        layers = []
        for kind in ("headback", "gear"):
            pieces[f"spellcast_down_4.{kind}"] = {"kind": kind, "anim": "spellcast", "dir": "down", "frame": 4}
        # the head thrown back: the face with the eyes moved up, the hair squashed from
        # the top of the head; both behind the body
        pieces["spellcast_down_4.face"] = {"kind": "face", "anim": "spellcast", "dir": "down", "frame": 4,
                                           "shift": {"rect": eye_band(bt, "spellcast", "down", 4), "dy": -EYES_UP}}
        pieces["spellcast_down_4.hair"] = {"kind": "hair", "anim": "spellcast", "dir": "down", "frame": 4,
                                           "pivot": head_top(bt, "spellcast", "down", 4)}
        landed = drop >= LYING_DROP
        # back hair stays spread behind the body
        layers.append(L("spellcast_down_4.headback", y=drop + NECK))
        layers.append(L("spellcast_down_4.face", y=drop + NECK))
        layers.append(L("spellcast_down_4.hair", y=drop + NECK, sy=HAIR_SY))
        sole_y = 0 if landed else drop - LYING_DROP
        if landed: layers += [L(n, x=x) for n, x in soles]
        layers.append(L(upper, y=drop))
        if not landed: layers += [L(n, x=x, y=sole_y) for n, x in soles]
        layers.append(L("spellcast_down_4.gear", y=drop))
        return layers
    backward["down"] = timed([L(frame("idle", "down", 0)), L(frame("hurt", "down", 1, (32, 32))),
                              L(frame("jump", "down", 4)), on_back(LYING_DROP - 3),
                              on_back(LYING_DROP - 1), on_back(LYING_DROP)])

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
    # on the back, rebuilt from pieces (no turn to read the lean from)
    pitch.apply(doc["bodyTypes"], {("fall_backward", "up"): [0, 0, 10, 20, 90, 90],
                                   ("fall_backward", "down"): [0, 15, 35, 90, 90, 90]})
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
