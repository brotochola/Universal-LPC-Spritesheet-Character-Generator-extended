#!/usr/bin/env python3
"""
Authoring tool for the gestures of an urban / police game, no weapon, in the 4 directions,
made of drawings the standard sheet already has: whole frames, and pieces of them (legs,
upper body, one arm, head, back hair, gear) cut with the arm masks and put together.

hands_up        surrender: the arms go up (spellcast 4) and the hands stay up by the head
                (spellcast 5), breathing: the upper body and the head sink a pixel and back.
kneel_hands_up  the arrested pose: the hands up, then down on the knees, breathing.
                down   hurt 2's kneeling legs under spellcast down 5's raised-arms upper body,
                       lowered by the kneel;
                right  upright on the knees, the standing legs rebuilt: the hips and the front
                left   thigh go down until the knee is on the ground, the back shin lies back
                       along the ground (a quarter turn around the knee) and a foot behind it
                       (half a turn, sole up);
                up     from behind, sitting back on the heels: sit up 0's seat on the ground,
                       the soles of the standing frame under it.
radio           talking into a shoulder radio: the standing frame (idle 0) with one arm
                swapped for an archer's drawing arm (shoot 4, shoot up 6: the hand at the chin
                and shoulder; from the side mirrored, so the elbow comes up in front of the
                chest); the head leans a pixel towards the radio and the hand keys it.
point           pointing, or ordering "stop": the arm straight out towards the target. From
                the side the archer after the release (shoot 10, like the one-handed guns);
                facing the camera that arm on the standing frame; away from the camera an arm
                raised past the shoulder (spellcast up 5's). The arm pushes out a pixel twice.
hit_front       a short jolt, without dying: from the side the standing frame tips back (hit
hit_back        from the front) or forward (from behind) a few degrees around the feet and is
                pushed a pixel or two, then recovers; facing the camera LPC's own jolt (hurt 1),
                facing away a flinch (jump up 1), pushed towards or away from the camera.

Pieces are cut at build time from the selected character, so clothes, hair and hats come
along. Every piece name has a `gesture-` part, so it never clashes with the same frame's
pieces in other definitions; whole frames (`frame` pieces) use the recipe the falls and the
deaths gave them, when they have one (one name, one recipe).

Writes sources/extended/definitions/gestures.json. Run from the repo root:
    python3 tools/extended/build_gestures.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, the weapons' mask reference)
import build_fall as fall  # noqa: E402  (frames, feet, keeping a turned frame on the ground)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
OUT_JSON = os.path.join(DEF_DIR, "gestures.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
SINGLE_ROW = {"hurt", "climb"}
EVERYWHERE = [[0, 0, 64, 64]]
FILL = 6          # widest gap closed where an arm was cut out of a piece
GROUND = 62       # where the feet of a standing frame end

# definitions whose `frame` pieces this one reuses as they are
SHARED = ["fall.json", "death.json", "pistol.json", "revolver.json"]


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def cell_mask(path, anim, d, f):
    img = np.array(Image.open(os.path.join(SHEETS, path, fall.sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0


def pants_path(bt):
    return "legs/pants/%s" % ("thin" if bt == "female" else "male")


def waist(bt, anim, d, f):
    """First row of the reference pants: where the legs start."""
    ys, _ = np.where(cell_mask(pants_path(bt), anim, d, f))
    return int(ys.min())


def bbox(mask):
    ys, xs = np.where(mask)
    return [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]


def arm_of(bt, anim, d, f, side):
    """One arm of the arm mask as (y, x) pixels: `side` "left"/"right" is the viewer's
    left / right (from the front and the back); "near"/"far" (from the side) is the arm
    drawn over the torso / the one sticking out."""
    parts = guns.arm_parts(bt, anim, d, f)[:2]
    if side in ("left", "right"):
        by_x = sorted(parts, key=lambda p: p[:, 1].mean())
        return by_x[0] if side == "left" else by_x[-1]
    return parts[0] if side == "near" else parts[1]


def rect_of(part, pad=1, top=None, bottom=None):
    x0, y0 = int(part[:, 1].min()) - pad, int(part[:, 0].min()) - pad
    x1, y1 = int(part[:, 1].max()) + 1 + pad, int(part[:, 0].max()) + 1 + pad
    if top is not None: y0 = top
    if bottom is not None: y1 = bottom
    return [max(0, x0), max(0, y0), min(64, x1), min(64, y1)]


class Author:
    def __init__(self, bt):
        self.bt = bt
        self.pieces = {}
        self.shared = {}
        for name in SHARED:
            doc = json.load(open(os.path.join(DEF_DIR, name)))
            for n, rec in doc["bodyTypes"].get(bt, {}).get("pieces", {}).items():
                if rec["kind"] == "frame":
                    self.shared.setdefault(n, rec)

    # ------------------------------------------------------------- pieces
    def frame(self, anim, d, f):
        """A whole standard frame: the recipe the other definitions gave it, or turning
        around the feet."""
        name = fall.frame_name(anim, d, f)
        if name in self.shared:
            self.pieces[name] = json.loads(json.dumps(self.shared[name]))
        else:
            self.pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d,
                                          "frame": f,
                                          "pivot": list(fall.feet(fall.base(self.bt, anim, d, f)))})
        return name

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.gesture-<tag>`."""
        name = f"{fall.frame_name(anim, d, f)}.gesture-{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name

    def split(self, anim, d, f):
        """The frame in pieces that move apart: legs, upper body (they meet at the waist),
        head, back hair and gear. Returns {part: name}."""
        cut = waist(self.bt, anim, d, f)
        return {
            "headback": self.cut("headback", "headback", anim, d, f, fill=FILL),
            "gearback": self.cut("gearback", "gearback", anim, d, f, fill=FILL),
            "lower": self.cut("lower", "lower", anim, d, f, cut=cut),
            "upper": self.cut("upper", "upper", anim, d, f, cut=cut),
            "gear": self.cut("gear", "gear", anim, d, f, fill=FILL),
            "head": self.cut("head", "head", anim, d, f),
        }


def held(parts, sink=0):
    """Layers of a split frame: the upper body, head, back hair and gear `sink` px lower than
    the legs (they overlap the legs' top row: no gap opens)."""
    return [L(parts["headback"], 0, sink), L(parts["gearback"], 0, sink), L(parts["lower"]),
            L(parts["upper"], 0, sink), L(parts["gear"], 0, sink), L(parts["head"], 0, sink)]


def timed(steps):
    return [{"t": t, "layers": layers} for layers, t in steps]


# ----------------------------------------------------------------------------- actions
BREATH = 650      # ms per half breath


def hands_up(a):
    """Arms spread on the way up (spellcast 4), then the hands up by the head (spellcast 5),
    breathing: the upper body, the arms and the head sink a pixel and come back."""
    out = {}
    for d in DIRS:
        parts = a.split("spellcast", d, 5)
        rest, sink = held(parts), held(parts, sink=1)
        out[d] = timed([([L(a.frame("spellcast", d, 4))], 120),
                        (rest, BREATH), (sink, BREATH), (rest, BREATH), (sink, BREATH)])
        out[d][0]["events"] = ["raise"]
        out[d][1]["events"] = ["hold"]
    return out


def hands_on_floor(bt, anim, d, f, below):
    """Rects of the hands below row `below` that the arm mask misses (its rows end at 54):
    the runs of body pixels no reference clothes cover, row by row, so they hold no leg or
    shoe pixel."""
    body = cell_mask(f"body/bodies/{bt}", anim, d, f)
    cover = np.zeros_like(body)
    for c in guns.mask_reference(bt)["clothes"]:
        cover |= cell_mask(c.rstrip("/"), anim, d, f)
    bare = body & ~cover
    bare[:below] = False
    out = []
    for part in components(bare):
        if len(part) < 6:
            continue
        for y in sorted(set(part[:, 0].tolist())):
            xs = sorted(part[part[:, 0] == y][:, 1].tolist())
            start = prev = xs[0]
            for x in xs[1:] + [None]:
                if x is not None and x == prev + 1:
                    prev = x
                    continue
                out.append([int(start), int(y), int(prev) + 1, int(y) + 1])
                if x is not None:
                    start = prev = x
    return out


def components(mask):
    """Connected parts (4-neighbours) of a mask, as (y, x) arrays."""
    seen = np.zeros_like(mask)
    parts = []
    for y, x in zip(*np.where(mask)):
        if seen[y, x]:
            continue
        seen[y, x] = True
        stack, pts = [(y, x)], []
        while stack:
            cy, cx = stack.pop(); pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < 64 and 0 <= nx < 64 and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True; stack.append((ny, nx))
        parts.append(np.array(pts))
    return parts


def knelt(up, legs, drop, breath=0, behind=(), lift=0):
    """The raised-arms upper body `drop` px lower (plus `breath`) over kneeling legs:
    `legs` are layers drawn under the upper body, `behind` under the legs too; the back hair
    `lift` px higher than the rest."""
    u = drop + breath
    return ([L(up["headback"], 0, u - lift), L(up["gearback"], 0, u)] + list(behind) + list(legs)
            + [L(up["upper"], 0, u), L(up["gear"], 0, u), L(up["head"], 0, u)])


# side kneel, upright on the knees: the standing frame's legs in pieces. The hips (from the
# waist to KNEE_SEP) and the front thigh (down to KNEE_ROW) go down until the knee is on the
# ground; the back leg's shin (KNEE_SEP to SHIN_END) turns a quarter turn around the knee and
# lies back along the ground, SHIN_TUCK px under the thigh; behind it a foot of walk frame 2
# (the front one, alone there; from FOOT_ROW down) turned half a turn, sole up
KNEE_SEP, KNEE_ROW, SHIN_END = 50, 56, 55
SHIN_TUCK = 2
FOOT_ROW = 55
# kneel from behind, sitting back on the heels: the seat of sit up 0 (from its waist down) on
# the ground, the soles of the standing frame (from SOLE_ROW down) SOLE_DROP px lower under it
SOLE_ROW, SOLE_DROP = 57, 1
# long back hair goes down with the body: kneeling low it would cross the ground, so it is
# drawn HAIR_LIFT px higher (it rests on the legs)
HAIR_LIFT = 3


def side_kneel(a, d):
    bt = a.bt
    s = 1 if d == "right" else -1
    S = ("idle", d, 0)
    iw = waist(bt, *S)
    legs = cell_mask(pants_path(bt), *S) | (cell_mask(f"body/bodies/{bt}", *S) & ~guns.arm_mask(bt, *S))
    band = legs[KNEE_SEP:SHIN_END]
    cols = np.where(cell_mask(pants_path(bt), *S)[KNEE_SEP:SHIN_END].any(0))[0]
    split = int(cols.min() + cols.max() + 1) // 2
    front_out = [0, 0, split, 64] if s > 0 else [split, 0, 64, 64]
    back_out = [split, 0, 64, 64] if s > 0 else [0, 0, split, 64]
    hips = a.cut("kneel", "body", *S, erase=EVERYWHERE, whole=[[0, 0, 64, iw], [0, KNEE_SEP, 64, 64]], fill=FILL)
    thigh = a.cut("thigh", "body", *S, erase=EVERYWHERE,
                  whole=[[0, 0, 64, KNEE_SEP], [0, KNEE_ROW, 64, 64], front_out], fill=FILL)
    shin = a.cut("shin", "body", *S, erase=EVERYWHERE,
                 whole=[[0, 0, 64, KNEE_SEP], [0, SHIN_END, 64, 64], back_out], fill=FILL,
                 pivot=[split, KNEE_SEP])
    drop = GROUND - KNEE_ROW
    # the shin turned around its knee corner (split, KNEE_SEP): its front edge comes down to
    # that corner's row, its length runs back from the corner
    back_cols = np.where(band.any(0))[0]
    back_cols = back_cols[back_cols < split] if s > 0 else back_cols[back_cols >= split]
    bottom = KNEE_SEP + (int(back_cols.max()) + 1 - split) if s > 0 else KNEE_SEP - (int(back_cols.min()) - split)
    shin_dx = SHIN_TUCK * s
    shin_l = L(shin, shin_dx, GROUND - bottom, 90 * s)
    ankle = split - s * (SHIN_END - KNEE_SEP) + shin_dx       # the shin's back end (x)
    # the front foot of walk 2: past the gap between the feet
    W = ("walk", d, 2)
    feet = cell_mask(f"body/bodies/{bt}", *W) & ~guns.arm_mask(bt, *W)
    feet[:FOOT_ROW] = False
    fc = np.where(feet.any(0))[0]
    gap = [x for x in range(int(fc.min()), int(fc.max())) if not feet[:, x].any()]
    fsplit = gap[len(gap) // 2] if gap else 32
    if s > 0:
        feet[:, :fsplit] = False
        foot_out = [[0, 0, 64, FOOT_ROW], [0, FOOT_ROW, fsplit, 64]]
    else:
        feet[:, fsplit + 1:] = False
        foot_out = [[0, 0, 64, FOOT_ROW], [fsplit + 1, FOOT_ROW, 64, 64]]
    fx0, fy0, fx1, fy1 = bbox(feet)
    px, py = (fx0 + fx1) // 2, (fy0 + fy1) // 2
    foot = a.cut("foot", "body", *W, erase=EVERYWHERE, whole=foot_out, fill=FILL, pivot=[px, py])
    # half a turn around (px, py) puts the box at [2px - fx1, 2px - fx0) x [2py - fy1, 2py - fy0)
    fdx = (ankle + 1) - (2 * px - fx0) if s > 0 else (ankle - 1) - (2 * px - fx1)
    foot_l = L(foot, fdx, GROUND - (2 * py - fy0), 180)
    return [L(hips, 0, drop), L(thigh, 0, drop)], [foot_l, shin_l], drop + iw - waist(bt, "spellcast", d, 5)


def kneel_legs(a, d):
    """(layers of the kneeling legs, layers behind them, how far the upper body goes down)."""
    bt = a.bt
    sw = waist(bt, "spellcast", d, 5)
    if d == "down":
        # hurt 2 leans on its hands: the arms, and the hands on the floor below the arm mask's
        # rows, are taken out of the legs (the hole an arm leaves in a leg is filled)
        kw = waist(bt, "hurt", "down", 2)
        legs = a.cut("kneel", "body", "hurt", "down", 2, erase=EVERYWHERE,
                     whole=[[0, 0, 64, kw]] + hands_on_floor(bt, "hurt", "down", 2, kw), fill=FILL)
        return [L(legs)], [], kw - sw
    if d == "up":
        kw = waist(bt, "sit", "up", 0)
        seat = a.cut("kneel", "body", "sit", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, kw]], fill=FILL)
        soles = a.cut("soles", "body", "idle", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, SOLE_ROW]],
                      fill=FILL)
        return [L(seat)], [L(soles, 0, SOLE_DROP)], kw - sw
    return side_kneel(a, d)


def kneel_hands_up(a):
    """Hands up, then down on the knees with the hands still up, breathing."""
    out = {}
    for d in DIRS:
        up = a.split("spellcast", d, 5)
        legs, behind, drop = kneel_legs(a, d)
        lift = 0 if d == "down" else HAIR_LIFT
        k = lambda breath: knelt(up, legs, drop, breath, behind, lift)
        out[d] = timed([([L(a.frame("spellcast", d, 5))], 150), (k(1), 110),
                        (k(0), BREATH), (k(1), BREATH), (k(0), BREATH), (k(1), BREATH)])
        out[d][0]["events"] = ["kneel"]
        out[d][2]["events"] = ["hold"]
    return out


class Swap:
    """The standing frame (idle 0) with one arm taken out and another frame's arm drawn
    in its place: the body without the arm, the arm, the head, back hair and gear."""

    def __init__(self, a, tag, d, idle_arm, src, src_arm, top=None, pivot=None, shift=(0, 0), clip=None):
        bt = a.bt
        S = ("idle", d, 0)
        gone = rect_of(arm_of(bt, *S, idle_arm), pad=1, bottom=56)
        self.body = a.cut(tag, "body", *S, erase=[gone], fill=FILL)
        ar = rect_of(arm_of(bt, *src, src_arm), pad=1)
        if clip:   # columns of the source arm to keep, [x0, x1) (its shoulder only fits its own torso)
            ar = [max(ar[0], clip[0]), ar[1], min(ar[2], clip[1]), ar[3]]
        self.shift = shift
        # the arm mask starts at row 33: a hand or an elbow above it is taken whole
        whole = [[ar[0], top, ar[2], ar[1] + 1]] if top is not None and top < ar[1] else []
        kw = {"pivot": pivot} if pivot else {}
        self.arm = a.cut(f"{tag}arm", "arms", *src, rects=[ar], **({"whole": whole} if whole else {}), **kw)
        self.head = a.cut("head", "head", *S)
        self.headback = a.cut("headback", "headback", *S, fill=FILL)
        self.gear = a.cut("gear", "gear", *S, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", *S, fill=FILL)

    def layers(self, arm=(0, 0), head=(0, 0), sx=1):
        ax, ay = arm[0] + self.shift[0], arm[1] + self.shift[1]
        return [L(self.headback, *head), L(self.gearback), L(self.body), L(self.gear),
                L(self.arm, ax, ay, 0, sx), L(self.head, *head)]


# Radio: the arm with the hand at the chin and shoulder (an archer drawing the string), per
# direction: (frame, which arm). From the side the drawing arm points its elbow backwards: it
# is drawn mirrored around the shoulder, so the elbow comes up in front of the chest and the
# hand stays under the chin. The head leans towards the radio (RADIO_LEAN) and back.
RADIO_ARM = {"down": (("shoot", "down", 4), "left"), "up": (("shoot", "up", 6), "right"),
             "right": (("shoot", "right", 4), "near"), "left": (("shoot", "left", 4), "near")}
RADIO_LEAN = {"down": (-1, 0), "up": (1, 0), "right": (0, 1), "left": (0, 1)}
# the archer's torso is turned: its arm moves this far to meet the standing frame's shoulder,
# keeping only these columns of it (from behind, not the shoulder line across its back)
RADIO_SHIFT = {"up": (3, 0), "down": (-1, 0)}
RADIO_CLIP = {"up": (36, 64)}


def radio(a):
    out = {}
    for d in DIRS:
        src, side = RADIO_ARM[d]
        idle_arm = side if side in ("left", "right") else "near"
        sx = 1
        pivot = None
        if d in ("left", "right"):
            part = arm_of(a.bt, *src, side)
            # mirrored around the arm's edge at the shoulder (its inner end)
            edge = int(part[:, 1].max()) + 1 if d == "right" else int(part[:, 1].min())
            pivot, sx = [edge, 37], -1
        sw = Swap(a, "radio", d, idle_arm, src, side, top=24, pivot=pivot,
                  shift=RADIO_SHIFT.get(d, (0, 0)), clip=RADIO_CLIP.get(d))
        lean = RADIO_LEAN[d]
        rest, talk, key = sw.layers(sx=sx), sw.layers(head=lean, sx=sx), sw.layers((0, -1), lean, sx)
        out[d] = timed([(rest, 700), (talk, 450), (key, 300), (talk, 450)])
    return out


# Point / stop: the arm straight out towards the target. From the side LPC's archer after
# the release (shoot 10, like the one-handed guns): the arm out at shoulder height, the other
# hand on the hip. Facing the camera the same arm (the fist out at the shoulder, towards the
# viewer) on the standing frame; away from the camera an arm pointing ahead rises above the
# shoulder, beside the head: spellcast up 5's raised arm on the standing frame. The arm
# pushes out a pixel twice ("stop!"), then holds.
POINT_PUSH = {"down": (0, 1), "up": (0, -1), "right": (1, 0), "left": (-1, 0)}


def point(a):
    out = {}
    for d in DIRS:
        px, py = POINT_PUSH[d]
        if d in ("left", "right"):
            T = ("shoot", d, 10)
            parts = guns.arm_parts(a.bt, *T)[:2]
            s = 1 if d == "right" else -1
            out_arm = max(parts, key=lambda p: p[:, 1].max() * s)      # the one pointing ahead
            ar = rect_of(out_arm, pad=1)
            body = a.cut("point", "body", *T, erase=[ar], fill=FILL)
            arm = a.cut("pointarm", "arms", *T, rects=[ar])
            hd = a.cut("head", "head", *T)
            hb = a.cut("headback", "headback", *T, fill=FILL)
            gr = a.cut("gear", "gear", *T, fill=FILL)
            gb = a.cut("gearback", "gearback", *T, fill=FILL)
            pose = lambda k: [L(hb), L(gb), L(body), L(gr), L(arm, px * k, py * k), L(hd)]
        else:
            src, side = (("shoot", "down", 10), "left") if d == "down" else (("spellcast", "up", 5), "right")
            # the raised hand (from behind) is above the arm mask's rows: taken whole
            sw = Swap(a, "point", d, side, src, side, top=18 if d == "up" else None)
            pose = lambda k, sw=sw: sw.layers((px * k, py * k))
        out[d] = timed([(pose(0), 500), (pose(1), 110), (pose(0), 110), (pose(1), 110), (pose(0), 700)])
    return out


# Hit reactions: (degrees, px pushed) per frame, from the side; the last frame stands again.
HIT_TILT = [(7, 1), (9, 2), (5, 1), (2, 0)]
HIT_T = [70, 90, 90, 90, 160]


def hit(a, front):
    """A jolt without falling. From the side the standing frame tips around its feet, back
    (hit from the front) or forward (hit from behind), and is pushed a pixel or two. Facing the
    camera LPC's own jolt (hurt 1), facing away a flinch (jump up 1: knees bent, arms out),
    pushed towards or away from the camera, then standing again."""
    out = {}
    for d in DIRS:
        stand = a.frame("idle", d, 0)
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            push = -s if front else s          # the way the body goes (screen x)
            poses = [L(stand, push * dx, 0, push * deg) for deg, dx in HIT_TILT]
        else:
            # pushed back (from the front) or forward (from behind): towards the camera is down
            toward = 1 if (d == "down") != front else -1
            jolt = a.frame("hurt", "down", 1) if d == "down" else a.frame("jump", "up", 1)
            poses = [L(jolt, 0, toward), L(jolt, 0, 2 * toward), L(stand, 0, toward)]
        steps = [([p], t) for p, t in zip(poses, HIT_T)] + [([L(stand)], HIT_T[-1])]
        out[d] = timed(steps)
        out[d][0]["events"] = ["hit"]
    return out


ACTIONS = [
    ("hands_up", "Hands up", True),
    ("kneel_hands_up", "Kneeling, hands up", True),
    ("radio", "Radio", True),
    ("point", "Point / stop", True),
    ("hit_front", "Hit from the front", False),
    ("hit_back", "Hit from behind", False),
]


def build(bt):
    a = Author(bt)
    dirs = {
        "hands_up": hands_up(a),
        "kneel_hands_up": kneel_hands_up(a),
        "radio": radio(a),
        "point": point(a),
        "hit_front": hit(a, True),
        "hit_back": hit(a, False),
    }
    actions = {}
    for aid, label, loop in ACTIONS:
        action = {"label": label, "loop": loop}
        start = loop_from(dirs[aid]) if loop else 0
        if start:
            action["loopFrom"] = start  # the way into the pose plays once
        action["directions"] = {d: dirs[aid][d] for d in DIRS}
        actions[aid] = action
    return {"pieces": a.pieces, "actions": actions}


def loop_from(dirs):
    """Index of the frame with the `hold` event (0 if none), the same in every direction."""
    starts = {next((i for i, f in enumerate(frames) if "hold" in f.get("events", [])), 0)
              for frames in dirs.values()}
    assert len(starts) == 1, f"hold frame differs between directions: {starts}"
    return starts.pop()


def main():
    shotgun = json.load(open(os.path.join(DEF_DIR, "shotgun.json")))
    doc = {
        "id": "gestures",
        "generatedBy": "tools/extended/build_gestures.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        # the arms are cut with the weapons' arm masks
        "maskReference": shotgun["maskReference"],
        "actions": [{"id": aid, "label": label, "bake": False} for aid, label, _ in ACTIONS],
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
