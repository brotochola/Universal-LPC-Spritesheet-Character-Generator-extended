#!/usr/bin/env python3
"""
Authoring tool for the explosion knock-back: a blast throws the character into the air, it
flies, then lands face down. Three actions a game chains, in the 4 directions of the flight
(the character is thrown that way, head first, and lands with the head that way, ending in
the last pose of `fall_forward` for that direction):

blast_launch  the jolt with the feet planted (the arms flung), the body whipped up off the
              ground, then rising and tipping over towards horizontal, face down, LIFT px
              above where it will lie. Its last frame is one step before the flight's first.
blast_fly     airborne at that height, looping, every frame a different pose: the arms and
              legs flail (each limb swings around its joint, the arms against each other and
              the legs out of phase with them), the body bobs 2 px and wobbles a few degrees.
blast_land    one step on from any frame of the flight the body drops, faster and faster,
              hits the ground (a jolt: the limbs flung, a pixel into the ground), bounces
              and settles in `fall_forward`'s last frame, held so a game can stop there.

The game moves the character across the map (where it flies to is code); the frames only
draw the body: its height above the ground and its turn are in the layers' `y` and `r`. Every
frame has `points.ground`, the point on the ground where the feet stood (the standing frame's
soles), which never moves, and `points.shadow`, where a shadow goes under the body: the middle
of the lying body (`fall_forward`'s last frame) once it is off its feet, moving there from the
ground point as the launch tips it over.

  right  the jolt on the feet (spellcast 4: the arms flung) and the body whipped back (10°,
  left   spellcast 5: the arms thrown up), both with the standing frame's head and hair
         (idle 0: no spell wind in long hair); then fall_forward's twist (1h_slash right 2,
         55°) and the flying body at 75°: seen from behind with the arms held out
         (spellcast up 4) swept back towards the feet and the standing frame's head and hair
         (idle up 0), turned a quarter turn, mirrored flying left as fall_forward is; an arm
         swept back more than 45° is the standing frame's hanging arm turned out instead. It
         lands as fall_forward's shoot up 11 and thrust up 5.
  down   LPC's jolt (hurt 1), in the air with the arms flung out (jump down 4), then LPC's
         hurt 5 (lying face down, the head towards the camera) with its legs swung down to
         the sides, on their way up (legs hanging from the hips would be hidden behind the
         body), then hurt 5 flailing in the air; it lands as hurt 5.
  up     the arms flung out from behind (spellcast up 4), in the air (jump up 4), then hurt 5
         turned half a turn (the head away from the camera) with jump up 4's legs hanging
         from its hips, then flailing; it lands as that, fall_forward's last frame.

The flying body is cut into pieces (`<frame>.blast-<part>`): the core (back hair, back gear,
torso and hips, gear, head) and four limbs (arms and legs), each arm in two: its root, drawn
under the core, and the rest from LIMB_OVER px past the shoulder, drawn over the head (long
hair does not hide the arms; 12 layers at most, no more than other actions draw). Long hair below the neck (`hang`) is drawn HAIR_UP px nearer the
head in the air, under the rest of the head, so it ends with its own tip and the legs show.
Every piece turns around the same point, the middle of the body (`Q`), so a frame with no
swing turns the whole body as one image (RotSprite keeps its outline); a swinging limb is
placed so its joint stays where the body puts it, its root under the core with a few pixels of
overlap at the joint, so turning it never opens a gap there. The gap between a swung arm and
the body is meant: the actions have `seams: false`.

Writes sources/extended/definitions/blast.json. Run from the repo root:
    python3 tools/extended/build_blast.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import glob, json, math, os, subprocess, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, the weapons' mask reference)
import build_fall as fall  # noqa: E402  (frames, feet, keeping a turned frame on the ground)
import build_social as social  # noqa: E402  (the sleeve pixels around an arm)
import build_gestures as gest  # noqa: E402  (where the legs start)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
OUT_JSON = os.path.join(DEF_DIR, "blast.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
FILL = 6          # widest gap closed where an arm was cut out of a piece
GROUND = 62       # where the feet of a standing frame end

LIFT = 14         # px the flying body is above where it lies on the ground
# the launch, per step: (ms, height px, from the side the turn in degrees: forwards is
# positive, the whip back negative). The rise is front-loaded; the last step is one before
# the flight's first frame (the flight's last pose at 75°)
LAUNCH_SIDE = [(80, 0, 0), (60, 8, -10), (60, 12, 55), (70, LIFT, 75)]
LAUNCH_FRONT = [(80, 0), (70, 8), (70, 12), (80, LIFT)]
# where the shadow is, from the ground point (0) to the middle of the lying body (1), per
# launch step facing the camera or away from it (from the side: the turn / 90°)
SHADOW_FRONT = [0, 0.1, 0.8, 1]

# the flight: FLY_N frames of FLY_MS, one turn of a cycle (phase p = 360° k / FLY_N): the left
# arm turns ARM_BASE + ARM_AMP sin p outwards (from the side "outwards" is towards the head,
# so ARM_BASE < 0 sweeps the arms back towards the feet; lying, ARM_BASE > 0 keeps the hands
# off the head), the right arm ARM_BASE - ARM_AMP sin p; the legs LEG_AMP cos p and
# -LEG_AMP cos p (out of phase with the arms); the body BOB cos p px higher and WOBBLE sin p
# degrees turned
FLY_N, FLY_MS = 6, 90
ARM_BASE = {"side": -32, "front": 10}
ARM_AMP = {"side": 28, "front": 28}
LEG_AMP = {"side": 18, "front": 18}
BOB = 2
WOBBLE = {"side": 6, "front": 5}
# the landing, per step: (ms, height px, wobble degrees, arms, legs, hair lift (units of
# HAIR_UP), event): arms and legs are degrees outwards for both, arms None for ARM_BASE.
# Then the last two frames of fall_forward (from the side shoot up 11, then thrust up 5: the
# arms ahead, under the body), or hurt 5 a pixel up and then fall_forward's last frame
LAND = {"side": [(60, 11, 2, None, 0, 1, None),        # dropping, the head first, faster
                 (80, -1, 0, -45, 14, 0.5, "land"),   # the hit: a pixel into the ground
                 (80, 3, 0, -74, 0, 0, None)],        # the bounce, the arms back along it
        "front": [(60, 11, 2, None, 0, 1, None),
                  (80, -1, 0, 20, 16, 0.5, "land"),
                  (80, 3, 0, 5, 0, 0, None)]}
T_SETTLE = 80     # the frame before the last: a pixel over the ground

OVERLAP = 3       # px a limb reaches under the core at its joint
ARM_ROOT = 2      # columns of an arm the core keeps at the shoulder, over the arm's root
LIMB_OVER = 4     # px past its joint a limb is drawn over the head (and long hair)
HAIR_UP = {"side": 10, "front": 6}   # px long hair below the neck moves towards the head
HAIR_KEEP = 3     # lying, the head keeps this many rows of hair beyond the top of the head

# flying from the side: seen from behind with the arms held out (spellcast up 4) and the
# standing frame's head (idle up 0, its head at the same place), turned a quarter turn
SIDE_SRC = ("spellcast", "up", 4)
SIDE_HEAD = ("idle", "up", 0)
SIDE_Q = (32, 44)            # the middle of the body: every piece turns around it
# lying: LPC's hurt 5, face down, the head towards the camera (legs at the top, the arms
# beside the head)
FRONT_SRC = ("hurt", "down", 5)
FRONT_Q = (32, 45)
FRONT_LEG_ROW = 35           # the legs are the rows above this (the core keeps the hips)
FRONT_ARM_ROW = 43           # the arms, beside the head, from this row down...
FRONT_ARM_X = (28, 42)       # ...left of the first column, from the second one on
# the launch's last step but one away from the camera: hurt 5 with the legs of this jump frame
# hanging from its hips (HIP_ROW, the middle of the pants there)
HANG_LEGS = {"up": ("jump", "up", 4)}
HIP_ROW = 37
TUCK = 32         # facing the camera, that step's legs turn this far out, down to the sides

SHARED = ["fall.json", "death.json", "gestures.json", "melee.json", "carry_panic.json",
          "social.json", "phone.json", "look.json", "pistol.json", "revolver.json",
          "shotgun.json", "m16.json", "ak47.json"]


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def rot(deg, v):
    """v turned `deg` degrees clockwise on screen (y down)."""
    t = math.radians(deg)
    c, s = math.cos(t), math.sin(t)
    return (c * v[0] - s * v[1], s * v[0] + c * v[1])


def rect_mask(rects):
    m = np.zeros((64, 64), bool)
    for x0, y0, x1, y1 in rects:
        m[max(0, y0):y1, max(0, x0):x1] = True
    return m


def clip(rect, window):
    """The part of rect inside window (both [x0, y0, x1, y1]), or None."""
    r = [max(rect[0], window[0]), max(rect[1], window[1]), min(rect[2], window[2]),
         min(rect[3], window[3])]
    return r if r[2] > r[0] and r[3] > r[1] else None


def clipped(rects, window):
    return [c for c in (clip(r, window) for r in rects) if c]


def runs_in(row):
    """How many runs of opaque pixels a row has."""
    return int(np.count_nonzero(row[1:] & ~row[:-1]) + row[0])


def outside(keep):
    """Rects covering the cell outside rect `keep` (for `whole`, which removes them)."""
    x0, y0, x1, y1 = keep
    return [r for r in ([0, 0, 64, y0], [0, y1, 64, 64], [0, y0, x0, y1], [x1, y0, 64, y1])
            if r[2] > r[0] and r[3] > r[1]]


def pants_path(bt):
    return "legs/pants/%s" % ("thin" if bt == "female" else "male")


LEGWEAR = {"male": ("male",), "female": ("female", "thin")}
_legwear = {}


def legwear(bt, anim, d, f):
    """Where some trousers, shorts or skirt draw in a standard frame (the union of the legs
    items for the body type)."""
    key = (bt, anim)
    if key not in _legwear:
        acc = np.zeros((256, 64 * 24), bool)
        for folder in LEGWEAR[bt]:
            for path in sorted(glob.glob(os.path.join(fall.SHEETS, "legs", "**", folder, anim + ".png"),
                                         recursive=True)):
                a = np.array(Image.open(path).convert("RGBA"))[..., 3] > 0
                h, w = min(256, a.shape[0]), min(acc.shape[1], a.shape[1])
                acc[:h, :w] |= a[:h, :w]
        _legwear[key] = acc
    r = fall.DIRS.index(d)
    return _legwear[key][r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def centroid(mask, layer, pivot):
    """Middle of a frame's opaque pixels (a mask in its own cell) drawn by `layer` (turned and
    mirrored around `pivot`, then moved), in cell coordinates."""
    ys, xs = np.where(mask)
    cx, cy = xs + 0.5, ys + 0.5
    if layer.get("sx", 1) < 0:
        cx = 2 * pivot[0] - cx
    th = math.radians(layer.get("r", 0))
    dx, dy = cx - pivot[0], cy - pivot[1]
    x = pivot[0] + dx * math.cos(th) - dy * math.sin(th) + layer.get("x", 0)
    y = pivot[1] + dx * math.sin(th) + dy * math.cos(th) + layer.get("y", 0)
    return [int(round(float(x.mean()))), int(round(float(y.mean())))]


class Author:
    def __init__(self, bt):
        self.bt = bt
        self.pieces = {}
        self.shared = {}
        for name in SHARED:
            doc = json.load(open(os.path.join(DEF_DIR, name)))
            for n, rec in doc["bodyTypes"].get(bt, {}).get("pieces", {}).items():
                self.shared.setdefault(n, rec)
        self.falls = json.load(open(os.path.join(DEF_DIR, "fall.json")))["bodyTypes"][bt]["actions"]

    def use(self, name):
        """A piece another definition has: the same recipe (one name, one recipe)."""
        self.pieces[name] = json.loads(json.dumps(self.shared[name]))
        return name

    def frame(self, anim, d, f):
        """A whole standard frame: the recipe another definition gave it, or turning around
        the feet."""
        name = fall.frame_name(anim, d, f)
        if name in self.shared:
            return self.use(name)
        self.pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d,
                                      "frame": f,
                                      "pivot": list(fall.feet(fall.base(self.bt, anim, d, f)))})
        return name

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.blast-<tag>`."""
        name = f"{fall.frame_name(anim, d, f)}.blast-{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name

    def fall_last(self, d, back=0):
        """A frame of fall_forward in direction d, from the end (0: the last), copied."""
        fr = self.falls["fall_forward"]["directions"][d][-1 - back]
        for layer in fr["layers"]:
            self.use(layer["p"])
        return json.loads(json.dumps(fr))


# ----------------------------------------------------------------------------- the flying body
class Flyer:
    """A body in pieces that all turn around the same point `q` (the middle of the body): the
    core (back hair, back gear, torso and hips, gear, head) and four limbs (an arm in two
    pieces, root and rest), each limb with its joint and the way it turns outwards (+1 clockwise, -1
    counter-clockwise). `place` gives the layers of the body turned `deg` degrees (mirrored
    when asked) with `q` at `at`, each limb turned `swing[role]` degrees outwards around its
    joint, pieces with an offset key moved that much (upright, before the turn), roles in
    `skip` left out. A limb with more than one drawing (`drawings`: {role: [(angle, {name:
    (name, joint)})]}, the angle each one is drawn at) is drawn with the one nearest the angle
    asked for, turned the rest of the way: no arm turns far from how it is drawn."""

    def __init__(self, q, layers, outward, drawings=None):
        self.q = q
        self.layers = layers      # [(name, role or None, joint, offset key or None)] in order
        self.outward = outward    # {role: +1 / -1}
        self.drawings = drawings or {}

    def place(self, at, deg, mirror=False, swing=None, offsets=None, skip=()):
        swing, offsets = swing or {}, offsets or {}
        qx, qy = self.q
        sgn = -1 if mirror else 1
        out = []
        for name, role, joint, okey in self.layers:
            if role in skip:
                continue
            want = swing.get(role, 0)
            if role in self.drawings:
                drawn, names = min(self.drawings[role], key=lambda dn: abs(want - dn[0]))
                name, joint = names.get(name, (name, joint))
                want -= drawn
            s = want * self.outward.get(role, 0)
            ox, oy = offsets.get(okey, (0, 0)) if okey else (0, 0)
            # the joint goes where the turned body puts it; the piece turns around q
            v = ((joint[0] - qx) * sgn, joint[1] - qy)
            vo = ((joint[0] + ox - qx) * sgn, joint[1] + oy - qy)
            r = deg + sgn * s
            jx, jy = rot(deg, vo)
            kx, ky = rot(r, v)
            out.append(L(name, round(at[0] + jx - qx - kx), round(at[1] + jy - qy - ky), r,
                         -1 if mirror else 1))
        return out

    def point(self, at, deg, p, mirror=False):
        """Where point p of the source frame goes in the cell."""
        sgn = -1 if mirror else 1
        x, y = rot(deg, ((p[0] - self.q[0]) * sgn, p[1] - self.q[1]))
        return at[0] + x, at[1] + y


def split_limb(a, tag, kind, src, q, near, far, **kw):
    """A limb as two pieces with the same recipe but for `rects` / `whole` limited to the
    `near` window (its root, by the joint) and the `far` one (the rest)."""
    out = []
    for part, window in (("", near), ("x", far)):
        rec = dict(kw)
        if "rects" in rec and rec["rects"]:
            rec["rects"] = clipped(rec["rects"], window)
        rec["whole"] = clipped(rec.get("whole", []), window)
        if kind == "body":
            # `whole` removes: keep only what is in the window
            rec["whole"] = kw.get("whole", []) + outside(window)
        if not rec.get("whole"):
            rec.pop("whole", None)
        out.append(a.cut(f"{tag}{part}", kind, *src, pivot=list(q), **rec))
    return out


def arm_cut(a, src, part, side, q, hanging=False):
    """An arm of frame `src` held out to the side (arm mask pixels `part`): its pixels, the hand
    above the mask's rows, the sleeve pixels around it and OVERLAP px of the torso at the
    shoulder. Two pieces: the root (LIMB_OVER columns from the shoulder, with the overlap),
    drawn under the core, and the rest, drawn over the head. Returns ((root, rest), the rect
    of mask pixels the core loses, the shoulder, what else the core loses)."""
    bt = a.bt
    rect = social.rect_of(part, pad=1)
    raised = guns.bare_arms(bt, fall.sheet_name(src[0]), src[1], src[2])
    raised[guns.mask_reference(bt)["rows"][0]:] = False
    raised &= rect_mask([[rect[0] - 2, 0, rect[2] + 2, 64]])
    body = social.body_cell(bt, *src)[..., 3] > 0
    sil = social.mask_of(part) | raised
    extra = social.dilate4(social.dilate4(sil)) & social.sleeves(bt, *src) & ~body
    gone = raised | extra
    # the shoulder: the arm's end nearest the body's middle
    inner = int(part[:, 1].max()) if side == "left" else int(part[:, 1].min())
    rows = part[part[:, 1] == inner][:, 0]
    if hanging:
        # an arm hanging along the body turns around the top of its shoulder; it goes under the
        # torso, so nothing of the torso comes with it
        top = part[part[:, 0] <= part[:, 0].min() + 1]
        joint = (int(round(float(top[:, 1].mean()) + 0.5)), int(part[:, 0].min()))
        split = joint[1] + LIMB_OVER
        near, far = [0, 0, 64, split], [0, split, 64, 64]
        extra_whole = []
        # by the hips trousers or a skirt can be drawn over the hand: turned away with the arm
        # those pixels would be a dot of their colour beside it
        worn = legwear(bt, fall.sheet_name(src[0]), src[1], src[2]) & guns.arm_mask(
            bt, fall.sheet_name(src[0]), src[1], src[2]) & rect_mask([rect])
        kw = {"erase": social.runs(worn)} if worn.any() else {}
    else:
        kw = {}
        joint = (inner + (1 if side == "left" else 0), int(round(float(rows.mean()))))
        y0, y1 = int(rows.min()) - 1, int(rows.max()) + 2
        extra_whole = [[inner + 1, y0, inner + 1 + OVERLAP, y1] if side == "left"
                       else [inner - OVERLAP, y0, inner, y1]]
        split = joint[0] - LIMB_OVER if side == "left" else joint[0] + LIMB_OVER
        near = [split, 0, 64, 64] if side == "left" else [0, 0, split, 64]
        far = [0, 0, split, 64] if side == "left" else [split, 0, 64, 64]
    names = split_limb(a, f"arm{side[0]}", "arms", src, q, near, far, rects=[rect],
                       whole=social.runs(gone) + extra_whole, **kw)
    # the core keeps the arm's last ARM_ROOT columns at the shoulder: drawn over the arm's root,
    # they cover the sliver a turned arm leaves there
    if side == "left":
        rect = [rect[0], rect[1], inner + 1 - ARM_ROOT, rect[3]]
        gone = gone & rect_mask([[0, 0, inner + 1 - ARM_ROOT, 64]])
    else:
        rect = [inner + ARM_ROOT, rect[1], rect[2], rect[3]]
        gone = gone & rect_mask([[inner + ARM_ROOT, 0, 64, 64]])
    return names, rect, joint, gone


def hair_split(a, src, q, row, below=True):
    """The head group in two at `row`: long hair below it (`hang`; above it with below=False)
    and the rest of the head (the crown)."""
    up, down = [[0, 0, 64, row]], [[0, row, 64, 64]]
    crown = a.cut("head", "head", *src, erase=down if below else up, pivot=list(q))
    hang = a.cut("hang", "head", *src, erase=up if below else down, pivot=list(q))
    return crown, hang


def side_flyer(a):
    """Seen from behind, the arms held out (spellcast up 4) and the standing frame's head and
    back hair (idle up 0: long hair hangs straight, without the spell's wind), in pieces: the
    legs (from OVERLAP rows above the crotch) under the core, the arms' roots under it and the
    rest of them over the head; the hair below the neck can move up."""
    bt, src = a.bt, SIDE_SRC
    q = SIDE_Q
    parts = sorted(guns.arm_parts(bt, fall.sheet_name(src[0]), src[1], src[2])[:2],
                   key=lambda p: p[:, 1].mean())
    roots, rests, rects, gone = [], [], [], np.zeros((64, 64), bool)
    for side, part in zip(("left", "right"), parts):
        (root, rest), rect, joint, g = arm_cut(a, src, part, side, q)
        roots.append((root, f"arm{side[0]}", joint, None))
        rests.append((rest, f"arm{side[0]}", joint, None))
        rects.append(rect)
        gone |= g
    # the legs: below the crotch, the first row where the reference pants part (the core
    # keeps the hips down to it); each leg reaches OVERLAP rows under the core
    pants = social.cell(pants_path(bt), *src)[..., 3] > 0
    hips = next(y for y in range(64) if runs_in(pants[y]) == 1)
    crotch = next(y for y in range(hips, 64) if runs_in(pants[y]) > 1)
    for side, (x0, x1) in (("left", (0, 32)), ("right", (32, 64))):
        cols = np.where(pants[crotch, x0:x1])[0] + x0
        joint = (int(round((cols.min() + cols.max() + 1) / 2)), crotch)
        leg = a.cut(f"leg{side[0]}", "body", *src, erase=[[0, 0, 64, 64]],
                    whole=outside([x0, crotch - OVERLAP, x1, 64]), pivot=list(q))
        roots.insert(0, (leg, f"leg{side[0]}", joint, None))
    core = a.cut("core", "body", *src, erase=rects, fill=FILL, pivot=list(q),
                 whole=social.runs(gone) + [[0, crotch, 64, 64]])
    # the arms hanging along the body (the standing frame's), drawn at -90° (towards the feet)
    hanging = {}
    down = sorted(guns.arm_parts(bt, fall.sheet_name(SIDE_HEAD[0]), *SIDE_HEAD[1:])[:2],
                  key=lambda p: p[:, 1].mean())
    for side, part, (root, _, _, _), (rest, _, _, _) in zip(("left", "right"), down,
                                                             roots[2:], rests):
        (hroot, hrest), _, hjoint, _ = arm_cut(a, SIDE_HEAD, part, side, q, hanging=True)
        hanging[f"arm{side[0]}"] = [(0, {}), (-90, {root: (hroot, hjoint), rest: (hrest, hjoint)})]
    crown, hang = hair_split(a, SIDE_HEAD, q, guns.chin(bt, *SIDE_HEAD) + 1)
    layers = ([(a.cut("headback", "headback", *SIDE_HEAD, fill=FILL, pivot=list(q)), None, q, None),
               (a.cut("gearback", "gearback", *src, fill=FILL, pivot=list(q)), None, q, None)]
              + roots + [(core, None, q, None),
                         (a.cut("gear", "gear", *src, fill=FILL, pivot=list(q)), None, q, None),
                         (hang, None, q, "hair"), (crown, None, q, None)] + rests)
    # an arm swinging "out" reaches ahead, towards the head: the left one clockwise
    return Flyer(q, layers, {"arml": 1, "armr": -1, "legl": 1, "legr": -1}, hanging)


def front_flyer(a):
    """LPC's hurt 5 in pieces: the legs (the rows at the top: thighs and feet, bent up) under the
    core, and the arms beside the head, their roots under it and the rest over the head. Every limb
    piece is a window of the body group (`arms` with no arm pixels and the window as
    `whole`); the hair beyond the top of the head (towards the legs) can move down."""
    src, q = FRONT_SRC, FRONT_Q
    xl, xr = FRONT_ARM_X
    top, row = FRONT_ARM_ROW, FRONT_LEG_ROW
    body = social.body_cell(a.bt, *src)[..., 3] > 0
    pants = social.cell(pants_path(a.bt), *src)[..., 3] > 0
    # the core keeps the hips from `row` down (the pants there); the feet beside them, on the
    # same rows, go with the legs
    hips = np.where(pants[row + 1])[0]
    h0, h1 = int(hips.min()), int(hips.max()) + 1
    roots, rests = [], []
    for side, (x0, x1), foot in (("left", (0, 32), [0, row, h0, row + 3]),
                                 ("right", (32, 64), [h1, row, 64, row + 3])):
        # the hip: the leg's inner corner where it meets the core, so the crotch stays shut
        cols = np.where(body[row - 1, x0:x1])[0] + x0
        joint = (int(cols.max()) + 1, row) if side == "left" else (int(cols.min()), row)
        leg = a.cut(f"leg{side[0]}", "arms", *src, rects=[], whole=[[x0, 0, x1, row + 2], foot],
                    pivot=list(q))
        roots.append((leg, f"leg{side[0]}", joint, None))
    for side, keep, over, joint, near, far in (
            ("left", [0, top, xl, 64], [xl, top, xl + OVERLAP, top + 5], (xl, top + 1),
             [xl - LIMB_OVER, 0, 64, 64], [0, 0, xl - LIMB_OVER, 64]),
            ("right", [xr, top, 64, 64], [xr - OVERLAP, top, xr, top + 5], (xr, top + 1),
             [0, 0, xr + LIMB_OVER, 64], [xr + LIMB_OVER, 0, 64, 64])):
        root, rest = split_limb(a, f"arm{side[0]}", "arms", src, q, near, far, rects=[],
                                whole=[keep, over])
        roots.append((root, f"arm{side[0]}", joint, None))
        rests.append((rest, f"arm{side[0]}", joint, None))
    core = a.cut("core", "body", *src,
                 whole=[[0, 0, 64, row], [0, row, h0, row + 3], [h1, row, 64, row + 3],
                        [0, top, xl, 64], [xr, top, 64, 64]],
                 pivot=list(q))
    # the hair beyond the top of the base head lies over the back, towards the legs
    skull = guns.base_cell(os.path.join(fall.SHEETS, "head", "heads", "human", a.bt, "hurt.png"),
                           "up", 5)[..., 3] > 0
    crown, hang = hair_split(a, src, q, int(np.where(skull.any(1))[0].min()) - HAIR_KEEP, False)
    layers = ([(a.cut("headback", "headback", *src, fill=FILL, pivot=list(q)), None, q, None),
               (a.cut("gearback", "gearback", *src, fill=FILL, pivot=list(q)), None, q, None)]
              + roots + [(core, None, q, None),
                         (a.cut("gear", "gear", *src, fill=FILL, pivot=list(q)), None, q, None),
                         (hang, None, q, "hair"), (crown, None, q, None)] + rests)
    # the left leg points up and out from the hip: outwards is counter-clockwise
    return Flyer(q, layers, {"arml": 1, "armr": -1, "legl": -1, "legr": 1})


def fly_pose(kind, k):
    """(bob px, wobble degrees, limb swings) of frame k of the flight cycle (k = -1: the
    frame before the first)."""
    p = 2 * math.pi * k / FLY_N
    arm, leg = ARM_AMP[kind] * math.sin(p), LEG_AMP[kind] * math.cos(p)
    base = ARM_BASE[kind]
    swing = {"arml": round(base + arm), "armr": round(base - arm),
             "legl": round(leg), "legr": round(-leg)}
    return -round(BOB * math.cos(p)), round(WOBBLE[kind] * math.sin(p)), swing


# ----------------------------------------------------------------------------- the actions
def head_top_at(layer, piece, bt):
    """Where a whole frame's head top lands when the layer draws it turned around its pivot."""
    anim, d, f = piece["anim"], piece["dir"], piece["frame"]
    hx, hy = fall.head_top(bt, anim, d, f)
    px, py = piece["pivot"]
    sx = layer.get("sx", 1)
    vx, vy = rot(layer.get("r", 0), ((hx - px) * sx, hy - py))
    return (px + layer.get("x", 0) + vx, py + layer.get("y", 0) + vy)


def standing(a, d, f):
    """Spellcast frame f of side direction d (the arms flung) with the standing frame's head
    and hair (no spell wind in long hair: its thin strands would float beside the body), all
    turning around the feet. Returns the layer names in draw order and the pivot."""
    bt = a.bt
    S, H = ("spellcast", d, f), ("idle", d, 0)
    piv = list(fall.feet(fall.base(bt, *S)))
    assert guns.head_anchor(bt, *S) == guns.head_anchor(bt, *H)
    names = [a.cut("standheadback", "headback", *H, fill=FILL, pivot=piv),
             a.cut("gearback", "gearback", *S, fill=FILL, pivot=piv),
             a.cut("body", "body", *S, pivot=piv),
             a.cut("gear", "gear", *S, fill=FILL, pivot=piv),
             a.cut("standhead", "head", *H, pivot=piv)]
    return names, piv


def build(bt):
    a = Author(bt)
    launch, fly, land = {}, {}, {}
    side, front = side_flyer(a), front_flyer(a)
    for d in DIRS:
        ground = list(fall.feet(fall.base(bt, "idle", d, 0)))
        final = a.fall_last(d)
        fl = final["layers"][0]
        fpiece = a.pieces[fl["p"]]
        # the shadow at rest: the middle of the lying body
        rest_shadow = centroid(fall.base(bt, fpiece["anim"], fpiece["dir"], fpiece["frame"]), fl,
                               fpiece["pivot"])
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            mirror = s < 0
            kind, body, base = "side", side, 90 * s
            # the flying body lies where fall_forward's last frame lies: its head on that one
            # (thrust up 5 turned a quarter turn around its feet)
            hx, hy = head_top_at(fl, fpiece, bt)
            sx_, sy_ = fall.head_top(bt, *SIDE_SRC)
            vx, vy = rot(base, ((sx_ - SIDE_Q[0]) * (-1 if mirror else 1), sy_ - SIDE_Q[1]))
            rest = (round(hx - vx), round(hy - vy))
        else:
            s, kind, body, mirror = 1, "front", front, False
            base = 0 if d == "down" else 180
            # the flying body is hurt 5 where fall_forward's last frame draws it
            piv = fpiece["pivot"]
            vx, vy = rot(fl.get("r", 0), (FRONT_Q[0] - piv[0], FRONT_Q[1] - piv[1]))
            rest = (round(piv[0] + fl.get("x", 0) + vx), round(piv[1] + fl.get("y", 0) + vy))
        turn = 1 if d != "left" else -1

        def pose(h, wob=0, swing=None, deg=None, hair=1.0, skip=()):
            return body.place((rest[0], rest[1] - h),
                              (base if deg is None else deg * turn) + wob * turn,
                              mirror, swing, {"hair": (0, -HAIR_UP[kind] * hair * (1 if kind == "side" else -1))},
                              skip)

        def frame(t, layers, k=1.0, events=None):
            shadow = [round(ground[0] + k * (rest_shadow[0] - ground[0])),
                      round(ground[1] + k * (rest_shadow[1] - ground[1]))]
            fr = {"t": t, "layers": layers, "points": {"ground": ground, "shadow": shadow}}
            if events: fr["events"] = events
            return fr

        # ---- launch
        steps = []
        if kind == "side":
            slash = a.use("1h_slash_right_2") if mirror else a.frame("1h_slash", d, 2)
            for i, (t, h, deg) in enumerate(LAUNCH_SIDE):
                k = min(1.0, max(0.0, deg / 90))
                if i < 2:
                    # the jolt on the feet, then whipped back off them, as if struck
                    names, piv = standing(a, d, 4 if i == 0 else 5)
                    m = fall.base(bt, "spellcast", d, 4 if i == 0 else 5)
                    y = (fall.ground_offset(m, piv, deg * s) - h) if i else 0
                    layers = [L(n, 0, y, deg * s) for n in names]
                elif i == 2:
                    rec = a.pieces[slash]
                    piv = tuple(rec["pivot"])
                    m = fall.base(bt, rec["anim"], rec["dir"], rec["frame"])
                    if mirror:
                        m = fall.mirror(m, piv)
                    y = fall.ground_offset(m, piv, deg * s) + max(0, GROUND - piv[1]) - h
                    # mirrored where LPC's left frames are (around the middle of the cell), not
                    # around its own feet as fall_forward does: there it would be 12 px ahead
                    # of the flying body and jump back into it
                    x = 2 * (32 - piv[0]) if mirror else 0
                    layers = [L(slash, x, y, deg * s, -1 if mirror else 1)]
                else:
                    _, _, swing = fly_pose(kind, -1)
                    layers = pose(h, 0, swing, deg=deg)
                steps.append(frame(t, layers, k))
        else:
            legs_src = HANG_LEGS.get(d)
            first = ([a.frame("hurt", "down", 1), a.frame("jump", "down", 4)] if d == "down"
                     else [a.frame("spellcast", "up", 4), a.frame("jump", "up", 4)])
            for i, (t, h) in enumerate(LAUNCH_FRONT):
                if i < 2:
                    rec = a.pieces[first[i]]
                    m = fall.base(bt, rec["anim"], rec["dir"], rec["frame"])
                    bottom = int(np.where(m.any(1))[0].max()) + 1
                    layers = [L(first[i], 0, GROUND - bottom - h if i else 0)]
                elif i == 2 and d == "down":
                    # tipped over towards the camera, legs hanging from the hips would be
                    # hidden behind the body: hurt 5 with its legs swung down to the sides,
                    # on their way up
                    swing = dict(fly_pose(kind, -1)[2], legl=TUCK, legr=TUCK)
                    layers = pose(h, 0, swing)
                elif i == 2:
                    # tipped over away from the camera, the legs still hanging from the hips
                    # (unturned) under hurt 5 turned half a turn
                    w = gest.waist(bt, *legs_src)
                    pants = social.cell(pants_path(bt), *legs_src)[..., 3] > 0
                    wc = np.where(pants[w])[0]
                    wx = (int(wc.min()) + int(wc.max()) + 1) / 2
                    legs = a.cut("legs", "lower", *legs_src, cut=w, pivot=[int(round(wx)), w])
                    hp = np.where(social.cell(pants_path(bt), *FRONT_SRC)[..., 3][HIP_ROW] > 0)[0]
                    hip = ((int(hp.min()) + int(hp.max()) + 1) / 2, HIP_ROW)
                    hx, hy = body.point((rest[0], rest[1] - h), base, hip)
                    layers = ([L(legs, round(hx - wx), round(hy - w))]
                              + pose(h, 0, fly_pose(kind, -1)[2], skip=("legl", "legr")))
                else:
                    layers = pose(h, 0, fly_pose(kind, -1)[2])
                steps.append(frame(t, layers, SHADOW_FRONT[i]))
        steps[0]["events"] = ["launch"]
        launch[d] = steps

        # ---- fly: FLY_N poses of the flailing cycle
        fly[d] = []
        for k in range(FLY_N):
            bob, wob, swing = fly_pose(kind, k)
            fly[d].append(frame(FLY_MS, pose(LIFT - bob, wob, swing)))

        # ---- land: from any frame of the flight, the drop, the hit, the bounce, then settled
        steps = []
        for t, h, wob, arms, legs, hair, ev in LAND[kind]:
            arm = ARM_BASE[kind] if arms is None else arms
            swing = {"arml": arm, "armr": arm, "legl": legs, "legr": legs}
            steps.append(frame(t, pose(h, wob, swing, hair=hair), events=[ev] if ev else None))
        if kind == "side":
            before = a.fall_last(d, 1)        # fall_forward's shoot up 11
            steps.append(frame(T_SETTLE, before["layers"]))
        else:
            near = [dict(l) for l in final["layers"]]
            for l in near:
                l["y"] = l.get("y", 0) - 1
            steps.append(frame(T_SETTLE, near))
        last = final
        last["points"] = {"ground": ground, "shadow": rest_shadow}
        steps.append(last)
        land[d] = steps

    order = lambda frames: {d: frames[d] for d in DIRS}
    return {"pieces": a.pieces, "actions": {
        "blast_launch": {"label": "Blast: thrown up", "loop": False, "directions": order(launch)},
        "blast_fly": {"label": "Blast: flying", "loop": True, "directions": order(fly)},
        "blast_land": {"label": "Blast: landing", "loop": False, "directions": order(land)},
    }}


ACTIONS = [("blast_launch", "Blast: thrown up"), ("blast_fly", "Blast: flying"),
           ("blast_land", "Blast: landing")]


def main():
    shotgun = json.load(open(os.path.join(DEF_DIR, "shotgun.json")))
    doc = {
        "id": "blast",
        "generatedBy": "tools/extended/build_blast.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        # the arms are cut with the weapons' arm masks
        "maskReference": shotgun["maskReference"],
        # the limbs swing away from the body on purpose (their joints are covered by the
        # core): the gaps around them are not seams to close
        "actions": [{"id": aid, "label": label, "bake": False, "seams": False}
                    for aid, label in ACTIONS],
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
