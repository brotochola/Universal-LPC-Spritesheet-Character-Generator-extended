#!/usr/bin/env python3
"""
Authoring tool for the explosion knock-back: a blast throws the character into the air, it
flies, then lands face down. Three actions a game chains, in the 4 directions of the flight
(the character is thrown that way, head first, and lands with the head that way, ending in
the last pose of `fall_forward` for that direction):

blast_launch  the jolt (the arms flung), the feet leave the ground and the body rises and
              tips over to horizontal, face down, LIFT px above where it will lie.
blast_fly     airborne at that height, looping: the arms and legs flail (each limb swings a
              few degrees around its joint, alternating), the body bobs a pixel and wobbles
              a few degrees. Its first frame is the launch's last.
blast_land    from the flight's first frame the body drops, hits the ground (a jolt: the
              limbs flung, a pixel into the ground), bounces a few pixels and settles in
              `fall_forward`'s last frame, held so a game can stop there.

The game moves the character across the map (where it flies to is code); the frames only
draw the body: its height above the ground and its turn are in the layers' `y` and `r`, and
every frame has `points.ground`, the point on the ground where the feet stood (the standing
frame's soles), which never moves.

  right  the side frames tip over around the feet (spellcast 4: the arms flung; jump 4: the
  left   feet leave the ground; 1h_slash 2, as in fall_forward, twisting towards a back view),
         then the flying body is seen from behind with the arms held out (spellcast up 4)
         and the standing frame's head and hair (idle up 0: long hair hangs straight, with
         none of the spell's wind), turned a quarter turn, mirrored flying left as
         fall_forward is. Flailing, an arm is swapped for spellcast up 5's raised one (up
         ahead of the head) while the other swings back; coming down both are raised
         (bracing). It lands as fall_forward's shoot up 11 and thrust up 5.
  down   LPC's jolt (hurt 1), in the air with the arms flung out (jump down 4), diving
         forward (hurt 4), then LPC's hurt 5 (lying face down, the head towards the camera)
         in the air; it lands as hurt 5.
  up     the arms flung out from behind (spellcast up 4), in the air (jump up 4), the arms
         up (spellcast up 5), then hurt 5 turned half a turn (the head away from the camera)
         in the air; it lands as that, fall_forward's last frame.

The flying body is cut into pieces (`<frame>.blast-<part>`): the core (back hair, back gear,
torso and hips, gear, head) and four limbs (arms and legs). Every piece turns around the same
point, the middle of the body (`Q`), so a frame with no swing turns the whole body as one image
(RotSprite keeps its outline); a swinging limb is placed so its joint stays where the body
puts it, and it is drawn under the core with a few pixels of overlap at the joint, so turning
it never opens a gap there. The gap between a swung arm and the body is meant: the actions
have `seams: false`.

Writes sources/extended/definitions/blast.json. Run from the repo root:
    python3 tools/extended/build_blast.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, subprocess, sys
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, the weapons' mask reference)
import build_fall as fall  # noqa: E402  (frames, feet, keeping a turned frame on the ground)
import build_social as social  # noqa: E402  (the sleeve pixels around an arm)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
OUT_JSON = os.path.join(DEF_DIR, "blast.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
FILL = 6          # widest gap closed where an arm was cut out of a piece
GROUND = 62       # where the feet of a standing frame end

LIFT = 14         # px the flying body is above where it lies on the ground
# the launch, per step: (ms, height px); the side views also turn (degrees)
LAUNCH_SIDE = [(80, 0, 0), (60, 3, 25), (60, 7, 55), (70, 11, 75), (80, LIFT, 90)]
LAUNCH_FRONT = [(80, 0), (70, 5), (70, 10), (80, LIFT)]
# the flight loop, per frame: (bob px, wobble: units of WOBBLE degrees, how far each limb
# turns outwards around its joint: units of ARM_SWING / LEG_SWING degrees, which arms are
# swapped for a raised one). From the side one arm is raised ahead while the other swings
# back; lying, one arm swings out while the other comes in a little; the legs the other way
# round. Frames 0 and 2 are the body as the launch leaves it
FLY_MS = 100
UP_L, UP_R, UP = {"arml": "up"}, {"armr": "up"}, {"arml": "up", "armr": "up"}
FLY = {"side": [(0, 0, {}, {}),
                (-1, 1, {"armr": -0.6, "legl": -0.4, "legr": 1}, UP_L),
                (0, 0, {}, {}),
                (1, -1, {"arml": -0.6, "legl": 1, "legr": -0.4}, UP_R)],
       "front": [(0, 0, {}, {}),
                 (-1, 1, {"arml": 1, "armr": -0.4, "legl": -0.4, "legr": 1}, {}),
                 (0, 0, {}, {}),
                 (1, -1, {"arml": -0.4, "armr": 1, "legl": 1, "legr": -0.4}, {})]}
WOBBLE = {"side": 6, "front": 5}
ARM_SWING = {"side": 14, "front": 12}
LEG_SWING = {"side": 8, "front": 14}
BOTH = lambda arms, legs: {"arml": arms, "armr": arms, "legl": legs, "legr": legs}
# the landing, per step: (ms, height px, wobble units, limb units, arm drawings, event); then
# the last two frames of fall_forward (from the side shoot up 11, then thrust up 5: the arms
# ahead, under the body), or hurt 5 a pixel up and then fall_forward's last frame. From the
# side the arms come up ahead as the body comes down (bracing: the raised arms, unturned, so
# they turn with the body as one image) and the hit flings the legs apart; lying, the hit
# flings the arms and legs out
LAND = {"side": [(70, LIFT, 0, {}, {}, None),
                 (60, 7, 1, BOTH(0, 0.5), UP, None),          # dropping, the head first
                 (80, -1, 0, BOTH(0, 1), UP, "land"),         # the hit: a pixel into the ground
                 (80, 3, 0, BOTH(0, 0.3), UP, None)],         # the bounce
        "front": [(70, LIFT, 0, {}, {}, None),
                  (60, 7, 1, BOTH(0.5, 0.5), {}, None),
                  (80, -1, 0, BOTH(1.3, 0.9), {}, "land"),
                  (80, 3, 0, BOTH(0.4, 0.3), {}, None)]}
T_SETTLE = 80     # the frame before the last: a pixel over the ground

OVERLAP = 3       # px a limb reaches under the core at its joint
ARM_ROOT = 2      # columns of an arm the core keeps at the shoulder, over the arm's root

# flying from the side: seen from behind with the arms held out (spellcast up 4) and the
# standing frame's head (idle up 0, its head at the same place), turned a quarter turn
SIDE_SRC = ("spellcast", "up", 4)
SIDE_HEAD = ("idle", "up", 0)
SIDE_RAISED = ("spellcast", "up", 5)  # the arms raised, swapped in for the flail
SIDE_Q = (32, 44)            # the middle of the body: every piece turns around it
# lying: LPC's hurt 5, face down, the head towards the camera (legs at the top, the arms
# beside the head)
FRONT_SRC = ("hurt", "down", 5)
FRONT_Q = (32, 45)
FRONT_LEG_ROW = 35           # the legs are the rows above this (the core keeps the hips)
FRONT_ARM_ROW = 43           # the arms, beside the head, from this row down...
FRONT_ARM_X = (28, 42)       # ...left of the first column, from the second one on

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


def runs_in(row):
    """How many runs of opaque pixels a row has."""
    return int(np.count_nonzero(row[1:] & ~row[:-1]) + row[0])


def outside(keep):
    """Rects covering the cell outside rect `keep` (for `whole`, which removes them)."""
    x0, y0, x1, y1 = keep
    return [r for r in ([0, 0, 64, y0], [0, y1, 64, 64], [0, y0, x0, y1], [x1, y0, 64, y1])
            if r[2] > r[0] and r[3] > r[1]]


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
    core (back hair, back gear, torso and hips, gear, head) and four limbs, each with its joint
    and the way it turns outwards (+1 clockwise, -1 counter-clockwise). A limb can have more
    than one drawing (`variants`: an arm held out or raised). `place` gives the layers of the
    body turned `deg` degrees (mirrored when asked) with `q` at `at`, each limb drawn as
    `pose[role]` (default "base") and turned `swing[role]` degrees outwards around its joint."""

    def __init__(self, q, layers, outward, variants=None):
        self.q = q
        self.layers = layers      # [(name, role or None for the core, joint)] in draw order
        self.outward = outward    # {role: +1 / -1}
        self.variants = variants or {}   # {role: {variant: (name, joint)}}

    def place(self, at, deg, mirror=False, swing=None, pose=None):
        swing, pose = swing or {}, pose or {}
        qx, qy = self.q
        sgn = -1 if mirror else 1
        out = []
        for name, role, joint in self.layers:
            if role and pose.get(role, "base") != "base":
                name, joint = self.variants[role][pose[role]]
            s = swing.get(role, 0) * self.outward.get(role, 0)
            # the joint goes where the turned body puts it; the piece turns around q
            v = ((joint[0] - qx) * sgn, joint[1] - qy)
            r = deg + sgn * s
            jx, jy = rot(deg, v)
            kx, ky = rot(r, v)
            out.append(L(name, round(at[0] + jx - qx - kx), round(at[1] + jy - qy - ky), r,
                         -1 if mirror else 1))
        return out


def arm_cut(a, src, part, side, q):
    """An arm of frame `src` held out to the side (arm mask pixels `part`): its pixels, the hand
    above the mask's rows, the sleeve pixels around it and OVERLAP px of the torso at the
    shoulder, so drawn under the core it turns without opening a gap there. Returns (piece,
    the rect of mask pixels the core loses, the shoulder, what else the core loses)."""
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
    joint = (inner + (1 if side == "left" else 0), int(round(float(rows.mean()))))
    y0, y1 = int(rows.min()) - 1, int(rows.max()) + 2
    over = ([inner + 1, y0, inner + 1 + OVERLAP, y1] if side == "left"
            else [inner - OVERLAP, y0, inner, y1])
    name = a.cut(f"arm{side[0]}", "arms", *src, rects=[rect],
                 whole=social.runs(gone) + [over], pivot=list(q))
    # the core keeps the arm's last ARM_ROOT columns at the shoulder: drawn over the arm's root,
    # they cover the sliver a turned arm leaves there
    if side == "left":
        rect = [rect[0], rect[1], inner + 1 - ARM_ROOT, rect[3]]
        gone = gone & rect_mask([[0, 0, inner + 1 - ARM_ROOT, 64]])
    else:
        rect = [inner + ARM_ROOT, rect[1], rect[2], rect[3]]
        gone = gone & rect_mask([[inner + ARM_ROOT, 0, 64, 64]])
    return name, rect, joint, gone


def side_flyer(a):
    """Seen from behind, the arms held out (spellcast up 4) and the standing frame's head and
    back hair (idle up 0: long hair hangs straight, without the spell's wind), in pieces: the
    arms and the legs (from OVERLAP rows above the crotch) under the core."""
    bt, src = a.bt, SIDE_SRC
    q = SIDE_Q
    parts = sorted(guns.arm_parts(bt, fall.sheet_name(src[0]), src[1], src[2])[:2],
                   key=lambda p: p[:, 1].mean())
    arms, rects, gone = [], [], np.zeros((64, 64), bool)
    for side, part in zip(("left", "right"), parts):
        name, rect, joint, g = arm_cut(a, src, part, side, q)
        arms.append((name, f"arm{side[0]}", joint))
        rects.append(rect)
        gone |= g
    # the legs: below the crotch, the first row where the reference pants part (the core
    # keeps the hips down to it); each leg reaches OVERLAP rows under the core
    pants = social.cell(social_pants(bt), *src)[..., 3] > 0
    hips = next(y for y in range(64) if runs_in(pants[y]) == 1)
    crotch = next(y for y in range(hips, 64) if runs_in(pants[y]) > 1)
    legs = []
    for side, (x0, x1) in (("left", (0, 32)), ("right", (32, 64))):
        cols = np.where(pants[crotch, x0:x1])[0] + x0
        joint = (int(round((cols.min() + cols.max() + 1) / 2)), crotch)
        name = a.cut(f"leg{side[0]}", "body", *src, erase=[[0, 0, 64, 64]],
                     whole=outside([x0, crotch - OVERLAP, x1, 64]), pivot=list(q))
        legs.append((name, f"leg{side[0]}", joint))
    core = a.cut("core", "body", *src, erase=rects, fill=FILL, pivot=list(q),
                 whole=social.runs(gone) + [[0, crotch, 64, 64]])
    # the arms raised (spellcast up 5: a V, ahead of the head once turned), drawn under the
    # same core from their own shoulders
    raised = {}
    up = sorted(guns.arm_parts(bt, fall.sheet_name(SIDE_RAISED[0]), *SIDE_RAISED[1:])[:2],
                key=lambda p: p[:, 1].mean())
    for side, part in zip(("left", "right"), up):
        name, _, joint, _ = arm_cut(a, SIDE_RAISED, part, side, q)
        raised[f"arm{side[0]}"] = {"up": (name, joint)}
    g = groups(a, src, q, SIDE_HEAD)
    layers = g[:2] + legs + arms + [(core, None, q)] + g[2:]
    # an arm swinging "out" reaches ahead, towards the head: the left one clockwise
    return Flyer(q, layers, {"arml": 1, "armr": -1, "legl": 1, "legr": -1}, raised)


def social_pants(bt):
    return "legs/pants/%s" % ("thin" if bt == "female" else "male")


def front_flyer(a):
    """LPC's hurt 5 in pieces: the legs (the rows at the top: thighs and feet, bent up) and the
    arms beside the head, both drawn under the core (and the head). Every piece is a window of
    the body group (`arms` with no arm pixels and the window as `whole`)."""
    src, q = FRONT_SRC, FRONT_Q
    xl, xr = FRONT_ARM_X
    top, row = FRONT_ARM_ROW, FRONT_LEG_ROW
    body = social.body_cell(a.bt, *src)[..., 3] > 0
    pants = social.cell(social_pants(a.bt), *src)[..., 3] > 0
    # the core keeps the hips from `row` down (the pants there); the feet beside them, on the
    # same rows, go with the legs
    hips = np.where(pants[row + 1])[0]
    h0, h1 = int(hips.min()), int(hips.max()) + 1
    legs = []
    for side, (x0, x1), foot in (("left", (0, 32), [0, row, h0, row + 3]),
                                 ("right", (32, 64), [h1, row, 64, row + 3])):
        name = a.cut(f"leg{side[0]}", "arms", *src, rects=[], whole=[[x0, 0, x1, row + 2], foot],
                     pivot=list(q))
        # the hip: the leg's inner corner where it meets the core, so the crotch stays shut
        cols = np.where(body[row - 1, x0:x1])[0] + x0
        joint = (int(cols.max()) + 1, row) if side == "left" else (int(cols.min()), row)
        legs.append((name, f"leg{side[0]}", joint))
    arms = []
    for side, keep, over, joint in (
            ("left", [0, top, xl, 64], [xl, top, xl + OVERLAP, top + 5], (xl, top + 1)),
            ("right", [xr, top, 64, 64], [xr - OVERLAP, top, xr, top + 5], (xr, top + 1))):
        name = a.cut(f"arm{side[0]}", "arms", *src, rects=[], whole=[keep, over], pivot=list(q))
        arms.append((name, f"arm{side[0]}", joint))
    core = a.cut("core", "body", *src,
                 whole=[[0, 0, 64, row], [0, row, h0, row + 3], [h1, row, 64, row + 3],
                        [0, top, xl, 64], [xr, top, 64, 64]],
                 pivot=list(q))
    g = groups(a, src, q)
    layers = g[:2] + legs + arms + [(core, None, q)] + g[2:]
    # the left leg points up and out from the hip: outwards is counter-clockwise
    return Flyer(q, layers, {"arml": 1, "armr": -1, "legl": -1, "legr": 1})


def groups(a, src, q, head_src=None):
    """The layer groups of the core: back hair and back gear (under everything), gear and
    head (over everything), as (name, None, q); the head and back hair from `head_src` when
    given (a frame whose head is at the same place)."""
    hs = head_src or src
    return [(a.cut("headback", "headback", *hs, fill=FILL, pivot=list(q)), None, q),
            (a.cut("gearback", "gearback", *src, fill=FILL, pivot=list(q)), None, q),
            (a.cut("gear", "gear", *src, fill=FILL, pivot=list(q)), None, q),
            (a.cut("head", "head", *hs, pivot=list(q)), None, q)]


def swings(kind, k):
    """Degrees each limb turns outwards: `k` is {role: units} (missing: 0)."""
    amp = {"arm": ARM_SWING[kind], "leg": LEG_SWING[kind]}
    return {role: round(amp[role[:3]] * u) for role, u in k.items()}


# ----------------------------------------------------------------------------- the actions
def head_top_at(layer, piece, bt):
    """Where a whole frame's head top lands when the layer draws it turned around its pivot."""
    anim, d, f = piece["anim"], piece["dir"], piece["frame"]
    hx, hy = fall.head_top(bt, anim, d, f)
    px, py = piece["pivot"]
    sx = layer.get("sx", 1)
    vx, vy = rot(layer.get("r", 0), ((hx - px) * sx, hy - py))
    return (px + layer.get("x", 0) + vx, py + layer.get("y", 0) + vy)


def build(bt):
    a = Author(bt)
    launch, fly, land = {}, {}, {}
    side, front = side_flyer(a), front_flyer(a)
    for d in DIRS:
        ground = list(fall.feet(fall.base(bt, "idle", d, 0)))
        final = a.fall_last(d)
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            mirror = s < 0
            kind, body, base = "side", side, 90 * s
            # the flying body lies where fall_forward's last frame lies: its head on that one
            # (thrust up 5 turned a quarter turn around its feet)
            fl = final["layers"][0]
            hx, hy = head_top_at(fl, a.pieces[fl["p"]], bt)
            sx_, sy_ = fall.head_top(bt, *SIDE_SRC)
            vx, vy = rot(base, ((sx_ - SIDE_Q[0]) * (-1 if mirror else 1), sy_ - SIDE_Q[1]))
            rest = (round(hx - vx), round(hy - vy))
        else:
            kind, body, mirror = "front", front, False
            base = 0 if d == "down" else 180
            # the flying body is hurt 5 where fall_forward's last frame draws it
            fl = final["layers"][0]
            piv = a.pieces[fl["p"]]["pivot"]
            vx, vy = rot(fl.get("r", 0), (FRONT_Q[0] - piv[0], FRONT_Q[1] - piv[1]))
            rest = (round(piv[0] + fl.get("x", 0) + vx), round(piv[1] + fl.get("y", 0) + vy))

        def pose(h, wob=0, k=None, bob=0, deg=None, arms=None):
            turn = 1 if d != "left" else -1
            return body.place((rest[0], rest[1] - h + bob),
                              (base if deg is None else deg * turn) + wob * WOBBLE[kind] * turn,
                              mirror, swings(kind, k or {}), arms)

        def frame(t, layers, events=None):
            fr = {"t": t, "layers": layers, "points": {"ground": ground}}
            if events: fr["events"] = events
            return fr

        # ---- launch
        steps = []
        if kind == "side":
            stand = a.frame("spellcast", d, 4)
            jump = a.frame("jump", d, 4)
            slash = a.use("1h_slash_right_2") if mirror else a.frame("1h_slash", d, 2)
            for i, (t, h, deg) in enumerate(LAUNCH_SIDE):
                if i == 0:
                    layers = [L(stand)]
                elif i in (1, 2):
                    name = jump if i == 1 else slash
                    rec = a.pieces[name]
                    piv = tuple(rec["pivot"])
                    m = fall.base(bt, rec["anim"], rec["dir"], rec["frame"])
                    flip = mirror and name == slash
                    if flip:
                        m = fall.mirror(m, piv)
                    landed = max(0, GROUND - piv[1])
                    y = fall.ground_offset(m, piv, deg * s) + landed - h
                    # mirrored where LPC's left frames are (around the middle of the cell), not
                    # around its own feet as fall_forward does: there it would be 12 px ahead of
                    # the flying body and jump back into it
                    x = 2 * (32 - piv[0]) if flip else 0
                    layers = [L(name, x, y, deg * s, -1 if flip else 1)]
                else:
                    layers = pose(h, deg=deg)
                steps.append(frame(t, layers))
        else:
            seq = ([a.frame("hurt", "down", 1), a.frame("jump", "down", 4), a.frame("hurt", "down", 4)]
                   if d == "down" else
                   [a.frame("spellcast", "up", 4), a.frame("jump", "up", 4), a.frame("spellcast", "up", 5)])
            for i, (t, h) in enumerate(LAUNCH_FRONT):
                if i < len(seq):
                    rec = a.pieces[seq[i]]
                    m = fall.base(bt, rec["anim"], rec["dir"], rec["frame"])
                    bottom = int(np.where(m.any(1))[0].max()) + 1
                    layers = [L(seq[i], 0, GROUND - bottom - h if i else 0)]
                else:
                    layers = pose(h)
                steps.append(frame(t, layers))
        steps[0]["events"] = ["launch"]
        launch[d] = steps

        # ---- fly: the launch's last frame, then the limbs flail
        fly[d] = [frame(FLY_MS, pose(LIFT, wob, k, bob, arms=v)) for bob, wob, k, v in FLY[kind]]
        assert fly[d][0]["layers"] == launch[d][-1]["layers"]

        # ---- land
        steps = []
        for t, h, wob, k, v, ev in LAND[kind]:
            steps.append(frame(t, pose(h, wob, k, arms=v), [ev] if ev else None))
        assert steps[0]["layers"] == fly[d][0]["layers"]
        if kind == "side":
            before = a.fall_last(d, 1)        # fall_forward's shoot up 11
            steps.append(frame(T_SETTLE, before["layers"]))
        else:
            near = [dict(l) for l in final["layers"]]
            for l in near:
                l["y"] = l.get("y", 0) - 1
            steps.append(frame(T_SETTLE, near))
        last = final
        last["points"] = {"ground": ground}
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
