#!/usr/bin/env python3
"""
Authoring tool for the deaths that are not plain falls.

Shot deaths, made of drawings the sheet already has (whole frames and the falls'
compositions), moved, turned and mirrored:
die_shot_gut        clutches the wound (spellcast 2: hands on the belly), doubles over
                    and goes down: on the knees then face down towards the camera
                    (LPC's hurt), or tipping forward onto the face (the falls; facing
                    away from the camera, leaning to its left and ending as falling left).
die_shot_knockback  hit hard: thrown backwards off the feet and lands on the back,
                    sliding: fall_backward carried along an arc away from the shot (facing
                    the camera only a little way up the screen, so it still lies lower
                    than it stood).
die_shot_spin       hit in the shoulder: jerked a quarter turn round with the arms flung
                    out (spellcast 4 of the next direction clockwise) and back, half the
                    turning of a full spin, then drops (facing away from the camera,
                    ending lying as when falling left).

die_blown   blown apart: the standing character (walk frame 0 of each direction)
            is cut into a dozen pieces (head, upper and lower arms, chest, hips,
            thighs, shins and feet, and the gear), they fly apart away from the
            blast, tumbling, and land scattered on the floor. No explosion, no
            particles, no blood: only the character's own pixels, moved and turned.

The pieces are cut at build time from the selected character (so clothes, hair and
hats come along). The arms are found with the arm masks, like the weapons. Every
piece turns around its own centre; the flight is a simple ballistic arc above the
ground plane of the 3/4 view (screen x and y are the ground, the height is drawn
upwards), seeded so it is the same every run.

Writes sources/extended/definitions/death.json. Run from the repo root:
    python3 tools/extended/build_death.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, random, subprocess, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, the weapons' mask reference)
import build_fall as fall  # noqa: E402  (frames, feet, keeping a turned frame on the ground)
import pitch  # noqa: E402  (card pitch per frame)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "death.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
T = 100           # a blast is quick
T_LAST = 900      # the pieces stay on the floor
GROUND = 62       # where the feet of a standing frame end

# where the standing body is cut (rows of the 64x64 cell, walk frame 0)
ELBOW = 42        # upper arm above, forearm and hand below
CHEST = 41        # chest and shoulders above, belly and hips below
CROTCH = 51       # hips above, legs below
KNEE = 56         # thighs above, shins and feet below
MID = 32          # left / right half of the cell

# the blast comes from the front: the pieces fly backwards (ground plane, screen axes)
BACKWARDS = {"down": (0, -1), "up": (0, 1), "right": (-1, 0), "left": (1, 0)}
FLIGHT = 4        # frames in the air
DEPTH = 0.7       # the floor is seen at an angle: depth looks shorter than width
# landing spot of each piece (backwards u, sideways v, px) for a piece from the right
# half of the cell; the left half mirrors v. The head flies farthest.
SCATTER = {
    "head": (30, 4), "chest": (15, 2), "hips": (6, -2),
    "upperarm": (17, 17), "forearm": (8, 27),
    "thigh": (-3, 12), "shin": (-9, 19),
}
# how far each piece has turned when it lands (degrees, either way)
TURN = {"head": (80, 120), "chest": (70, 100), "hips": (40, 90), "upperarm": (60, 140),
        "forearm": (90, 200), "thigh": (40, 110), "shin": (60, 150)}
# how high above its straight path it flies (px)
LIFT = {"head": 16, "chest": 8, "hips": 5, "lupperarm": 11, "rupperarm": 11,
        "lforearm": 13, "rforearm": 13}


def cell(path, d, f=0):
    img = np.array(Image.open(os.path.join(SHEETS, path)).convert("RGBA"))
    r = DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0


def rect_mask(rects):
    m = np.zeros((64, 64), bool)
    for x0, y0, x1, y1 in rects:
        m[y0:y1, x0:x1] = True
    return m


ALL = [[0, 0, 64, 64]]
LEFT, RIGHT = [0, 0, MID, 64], [MID, 0, 64, 64]


def fragments(bt, d):
    """(name suffix, recipe extras, pixel mask) of every piece of the standing frame.
    Together they are exactly the frame: arm pixels go to the arms, the rest of the
    body is split by rows (and the legs by halves)."""
    body = cell(f"body/bodies/{bt}/walk.png", d)
    head = cell(f"head/heads/human/{bt}/walk.png", d)
    arm = guns.arm_mask(bt, "walk", d, 0) & body
    out = []
    # arms: each arm's own columns (the mask also catches the shoulder line running
    # into the chest: that stays with the chest), upper arm and forearm
    arm_rects = []
    for part in guns.arm_parts(bt, "walk", d, 0)[:2]:
        x0, x1 = int(part[:, 1].min()) - 1, int(part[:, 1].max()) + 2
        side = "l" if part[:, 1].mean() < MID else "r"
        for name, (y0, y1) in (("upperarm", (0, ELBOW)), ("forearm", (ELBOW, 64))):
            r = [x0, y0, x1, y1]
            arm_rects.append(r)
            out.append((f"{side}{name}", {"kind": "arms", "rects": [r]}, arm & rect_mask([r])))
    in_arms = rect_mask(arm_rects) if arm_rects else np.zeros((64, 64), bool)
    rest = body & ~(arm & in_arms)

    def body_piece(name, keep_rects):
        keep = rect_mask(keep_rects)
        # the recipe removes what is outside: `whole` lists the rects to drop, and
        # `erase` the arm pixels the arms took
        drop = []
        for x0, y0, x1, y1 in keep_rects:
            drop = [[0, 0, 64, y0], [0, y1, 64, 64], [0, y0, x0, y1], [x1, y0, 64, y1]]
        out.append((name, {"kind": "body", "erase": arm_rects, "whole": drop}, rest & keep))

    body_piece("chest", [[0, 0, 64, CHEST]])
    body_piece("hips", [[0, CHEST, 64, CROTCH]])
    for side, (x0, x1) in (("l", (0, MID)), ("r", (MID, 64))):
        body_piece(f"{side}thigh", [[x0, CROTCH, x1, KNEE]])
        body_piece(f"{side}shin", [[x0, KNEE, x1, 64]])
    out.append(("head", {"kind": "head"}, head))
    return out


def centre(mask):
    ys, xs = np.where(mask)
    return (int(round((xs.min() + xs.max() + 1) / 2)), int(round((ys.min() + ys.max() + 1) / 2)))


def L(p, x=0, y=0, r=0):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    return layer


def blown(bt, pieces):
    """die_blown in the 4 directions."""
    out = {}
    for d in DIRS:
        rnd = random.Random(f"blown-{bt}-{d}")
        bx, by = BACKWARDS[d]
        frags = []
        for suffix, recipe, mask in fragments(bt, d):
            if not mask.any():
                continue
            cx, cy = centre(mask)
            name = f"walk_{d}_0.blown-{suffix}"
            pieces[name] = {**recipe, "anim": "walk", "dir": d, "frame": 0, "pivot": [cx, cy]}
            if suffix == "head":
                # the back hair and the gear go with the head and the chest
                pieces[f"walk_{d}_0.blown-headback"] = {"kind": "headback", "anim": "walk", "dir": d,
                                                  "frame": 0, "pivot": [cx, cy]}
            frags.append((suffix, name, cx, cy))
        chest = next(f for f in frags if f[0] == "chest")
        for kind in ("gearback", "gear"):
            pieces[f"walk_{d}_0.blown-{kind}"] = {"kind": kind, "anim": "walk", "dir": d, "frame": 0,
                                            "pivot": [chest[2], chest[3]]}

        # where each piece lands: `u` backwards (away from the blast), `v` to the side
        # (minus: the piece came from the left half of the cell), in px on the floor
        px_, py_ = (-by, bx) if bx else (1, 0)     # the side axis: screen x, or depth
        landing = {}
        for suffix, name, cx, cy in frags:
            u, v = SCATTER[suffix.lstrip("lr") if suffix[0] in "lr" and suffix not in ("head",) else suffix]
            side = -1 if suffix.startswith("l") else 1
            v = v * side if suffix[0] in "lr" else v
            u += (rnd.random() - 0.5) * 6
            v += (rnd.random() - 0.5) * 6
            gx = u * bx + v * px_
            gy = (u * by + v * py_) * DEPTH
            lo, hi = TURN[suffix.lstrip("lr") if suffix[0] in "lr" else suffix]
            ang = rnd.choice((-1, 1)) * (lo + rnd.random() * (hi - lo))
            lift = LIFT.get(suffix, 9) + rnd.random() * 4
            landing[name] = (cx, cy, gx, gy, ang, lift)

        def at(name, t):
            """Offset (x, y), angle and depth of a piece `t` frames after the blast."""
            cx, cy, gx, gy, ang, lift = landing[name]
            k = min(1.0, t / FLIGHT)
            ease = 1 - (1 - k) ** 1.6              # fast out of the blast, slowing down
            # from standing (centre at cy) to lying on the floor (centre at GROUND + gy)
            x = gx * ease
            y = (GROUND - cy + gy) * k - lift * math.sin(math.pi * k)
            if t == FLIGHT + 1:
                y -= 1                             # a small bounce
            return x, y, round(ang * min(1.0, t / FLIGHT)), gy * ease

        def frame(t):
            entries = []
            for suffix, name, cx, cy in frags:
                if t == 0:
                    x = y = ang = 0
                    depth = 0.0
                elif t == 1:
                    # the jolt: every piece a pixel or two apart, nothing turned yet
                    x = round((cx - MID) / 10) + bx
                    y = round((cy - 44) / 10) + by
                    ang, depth = 0, 0.0
                else:
                    gx, gy, ang, depth = at(name, t - 1)
                    x, y = round(gx), round(gy)
                group = [L(name, x, y, ang)]
                if suffix == "head":
                    group = [L(f"walk_{d}_0.blown-headback", x, y, ang)] + group
                if suffix == "chest":
                    group = ([L(f"walk_{d}_0.blown-gearback", x, y, ang)] + group
                             + [L(f"walk_{d}_0.blown-gear", x, y, ang)])
                # the floor point under the piece: below its centre, carried as it flies
                for layer in group:
                    layer["g"] = [round(cx + x), round(GROUND + depth)]
                entries.append((depth, group))
            # standing: the order of the frame; flying and lying: the farther first
            if t > 1:
                entries.sort(key=lambda e: e[0])
            return [layer for _, group in entries for layer in group]

        n = 2 + FLIGHT + 1 + 1
        frames = [{"t": T, "layers": frame(t)} for t in range(n)]
        frames[0]["t"] = 80
        frames[1]["events"] = ["blast"]
        frames[-1]["t"] = T_LAST
        frames[-1]["events"] = ["down"]
        out[d] = frames
    return out


CW = {"up": "right", "right": "down", "down": "left", "left": "up"}   # turning seen from above
SPIN_T = (80, 100)   # the spin: a quarter turn round, and back (ms)
KNOCK_BACK = [0, 3, 8, 13, 16, 17]   # px carried away from the shot, per frame
KNOCK_LIFT = [0, 2, 4, 2, 0, 0]      # px off the floor, per frame
# facing the camera the shot carries the body away from it, up the screen: by this much of
# KNOCK_BACK only. Lying on the back seen from the feet only reads as lying a few pixels lower
# than standing; carried the full way up the screen its head ended higher than it stood,
# a figure standing with its arms spread
KNOCK_AWAY = 0.2
FALL_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "fall.json")


def shot_deaths(bt, pieces):
    """die_shot_gut, die_shot_knockback and die_shot_spin in the 4 directions."""
    falls = json.load(open(FALL_JSON))["bodyTypes"][bt]
    fpieces, factions = falls["pieces"], falls["actions"]

    def use(name):
        """A piece the falls define: the same recipe (one name, one recipe)."""
        pieces[name] = json.loads(json.dumps(fpieces[name]))
        return name

    def frame(anim, d, f):
        name = fall.frame_name(anim, d, f)
        if name in fpieces:
            return use(name)
        pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d, "frame": f,
                                 "pivot": list(fall.feet(fall.base(bt, anim, d, f)))})
        return name

    def tipped(anim, d, f, deg):
        """A whole frame turned around its feet, resting on the floor."""
        name = frame(anim, d, f)
        pivot = tuple(pieces[name]["pivot"])
        return L(name, y=fall.ground_offset(fall.base(bt, anim, d, f), pivot, deg), r=deg)

    def falls_frames(action, d, start):
        """Frames of a fall from `start` on, their pieces included."""
        out = []
        for fr in factions[action]["directions"][d][start:]:
            for layer in fr["layers"]:
                use(layer["p"])
            out.append([dict(layer) for layer in fr["layers"]])
        return out

    def timed(steps):
        frames = [{"t": t, "layers": layers if isinstance(layers, list) else [layers]}
                  for layers, t in steps]
        frames[1]["events"] = ["hit"]
        frames[-1]["t"] = T_LAST
        frames[-1]["events"] = ["down"]
        return frames

    gut, knock, spin = {}, {}, {}
    for d in DIRS:
        stand = L(frame("idle", d, 0))
        clutch = L(frame("spellcast", d, 2))
        # ---- gut: clutch, double over, go down
        if d == "down":
            gut[d] = timed([(stand, 80), (clutch, 160), (L(clutch["p"], y=1), 120)]
                           + [(L(use(f"hurt_{i}")), 120) for i in (2, 3, 4, 5)])
        elif d == "up":
            # from behind it leans to its left and goes down as fall_forward does facing away:
            # onto the ground as when falling left
            gut[d] = timed([(stand, 80), (clutch, 160), (tipped("spellcast", d, 2, -15), 120)]
                           + [(layers, 110) for layers in falls_frames("fall_forward", d, 2)])
        else:
            sign = 1 if d == "right" else -1
            gut[d] = timed([(stand, 80), (clutch, 160), (tipped("spellcast", d, 2, 15 * sign), 120)]
                           + [(layers, 110) for layers in falls_frames("fall_forward", d, 2)])
        # ---- knockback: the backward fall, carried away from the shot on an arc
        bx, by = BACKWARDS[d]
        steps = []
        feet = list(fall.feet(fall.base(bt, "idle", d, 0)))
        slide = []   # the floor point carried with the body (no lift)
        for i, layers in enumerate(falls_frames("fall_backward", d, 0)):
            dx = round(bx * KNOCK_BACK[i])
            dy = round(by * KNOCK_BACK[i] * (KNOCK_AWAY if d == "down" else DEPTH)) - KNOCK_LIFT[i]
            moved = []
            for layer in layers:
                layer = dict(layer)
                if dx: layer["x"] = layer.get("x", 0) + dx
                if dy: layer["y"] = layer.get("y", 0) + dy
                moved.append(layer)
            steps.append((moved, 80 if i == 0 else 90))
            slide.append([feet[0] + dx, feet[1] + dy + KNOCK_LIFT[i]])
        knock[d] = timed(steps)
        for fr, g in zip(knock[d], slide):
            if g != feet:
                fr["points"] = {"ground": g}
        # ---- spin: jerked a quarter turn round with the arms flung out and back, then down
        cur = CW[d]
        turn = [(L(frame("spellcast", cur, 4), x=1 if cur in ("left", "up") else -1), SPIN_T[0]),
                (L(frame("spellcast", d, 4)), SPIN_T[1])]
        if d == "down":
            down = [(L(use(f"hurt_{i}")), 110) for i in (2, 3, 4, 5)]
        else:
            # facing away too, from fall_forward's 55° frame: it ends lying as falling left
            down = [(layers, 110) for layers in falls_frames("fall_forward", d, 2)]
        spin[d] = timed([(stand, 80)] + turn + down)
    order = lambda frames: {d: frames[d] for d in DIRS}
    return {
        "die_shot_gut": {"label": "Shot in the gut", "loop": False, "directions": order(gut)},
        "die_shot_knockback": {"label": "Shot, thrown back", "loop": False, "directions": order(knock)},
        "die_shot_spin": {"label": "Shot, spins and drops", "loop": False, "directions": order(spin)},
    }


def build(bt):
    pieces = {}
    actions = {"die_blown": {"label": "Blown apart", "loop": False, "directions": blown(bt, pieces)}}
    actions.update(shot_deaths(bt, pieces))
    return {"pieces": pieces, "actions": actions}


def main():
    shotgun = json.load(open(os.path.join(ROOT, "sources", "extended", "definitions", "shotgun.json")))
    doc = {
        "id": "death",
        "generatedBy": "tools/extended/build_death.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        # the arms are cut with the weapons' arm masks
        "maskReference": shotgun["maskReference"],
        "actions": [{"id": "die_blown", "label": "Blown apart", "bake": False, "seams": False},
                    {"id": "die_shot_gut", "label": "Shot in the gut", "bake": False},
                    {"id": "die_shot_knockback", "label": "Shot, thrown back", "bake": False},
                    {"id": "die_shot_spin", "label": "Shot, spins and drops", "bake": False}],
        "bodyTypes": {bt: build(bt) for bt in BODY_TYPES},
    }
    # thrown back lies on its back as fall_backward does; blown apart, the pieces land
    blown = [0, 0, 30, 60, 90, 90, 90, 90]
    pitch.apply(doc["bodyTypes"], {("die_shot_knockback", "up"): [0, 0, 10, 20, 90, 90],
                                   ("die_shot_knockback", "down"): [0, 15, 35, 90, 90, 90],
                                   **{("die_blown", d): blown for d in ("up", "left", "down", "right")}})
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
