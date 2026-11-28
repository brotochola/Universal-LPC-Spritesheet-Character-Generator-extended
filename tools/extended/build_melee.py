#!/usr/bin/env python3
"""
Authoring tool for hand-to-hand combat in an urban game (police, thugs, brawls), in the
4 directions, made of drawings the standard sheet already has: whole frames and pieces of
them (legs, upper body, one arm, one leg, head, back hair, gear) cut with the arm masks.
Only the police baton is new art.

guard         the fighting stance, fists up (LPC's halfslash 1: legs apart, both fists in
              front of the chest), the upper body and head bouncing a pixel. LPC's
              combat_idle is a crouch with the hands together at the belt, holding a
              weapon's hilt: no fists up, so the guard is its own action.
jab           the lead hand straight out and back. From the side the guard with its far
              (lead) fist swapped for the archer's straight bow arm (shoot 10), drawn behind
              the torso and sliding out of it, the upper body 2 px into the punch; facing
              the camera and away from it LPC's halfslash thrust mirrored, so the left hand
              goes (the head unmirrored).
cross         the rear hand with the torso turning into it: LPC's own halfslash 2, 3, 2 (the
              rear arm straight out at shoulder height, the far shoulder pulled back),
              between two guard frames.
kick          a front (push) kick with the lead leg. From the side the guard's own front leg
              cut at the hip and the knee: chambered (the thigh turned level, the shin
              hanging under the knee), then the whole leg straight out, sole first, pushed
              2 px forward and up, while the upper body leans back over the rear leg; all
              quarter turns, so no rotation method smears the leg. Facing the camera the
              rear leg comes up (knee raised), then the sole comes at the viewer (a shoe
              seen from behind, at the end of the raised leg); away from the camera the rear
              foot comes up under the seat, then the leg is hidden in front of the body.
shove         both hands thrust forward with the body leaning in, from the standing frame
              and back to it, the hands first coming together in front of the chest
              (spellcast 2). From the side halfslash 3's lunge with a copy of its straight
              near arm as the far arm, 2 px higher and behind the torso; facing the camera
              and away from it spellcast 2's arms moved 2 px towards the target.
baton_strike  a police nightstick (the only new art, `melee.png`) swung down. From the side
              LPC's slash frames played backwards (it swings up: backwards it comes down):
              ready low in front, raised over the head, the hit level in front, the follow
              through. Facing the camera raised by the face (the backslash's wind-up) and
              brought down on the right (the slash's last frames); away from the camera
              raised over the right shoulder and brought down in front of the body (hidden
              by it). The fist is found in every frame on the arm mask, the baton turns in it
              and the fist is drawn again over the grip.

The jab, the cross and the kick start and end on the guard's own layers, so a game chains
guard → jab → cross → kick → guard freely. The hit frames fire `hit` and give
`points.hit`, where the blow lands (cell pixels); the way in is quicker than the way back.

Pieces are cut at build time from the selected character, so clothes, hair and hats come
along. Every cut piece name has a `melee-` part (`<frame>.melee-<part>`), so it never
clashes with the same frame's pieces in other definitions; whole frames reuse the recipe
another definition gave them (one name, one recipe).

Writes spritesheets/extended/melee.png (the baton) and
sources/extended/definitions/melee.json. Run from the repo root:
    python3 tools/extended/build_melee.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, the props' packing, writing the JSON)
import build_fall as fall  # noqa: E402  (frame names, feet)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
OUT_JSON = os.path.join(DEF_DIR, "melee.json")
OUT_PNG = os.path.join(SHEETS, "extended", "melee.png")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
SINGLE_ROW = {"hurt", "climb"}
EVERYWHERE = [[0, 0, 64, 64]]
FILL = 6
DEBUG = "--debug" in sys.argv


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def log(*a):
    if DEBUG:
        print(*a)


# ----------------------------------------------------------------------------- prop art
PAL = {
    "K": (30, 32, 37),      # the baton: black polymer
    "k": (78, 84, 96),      # its upper face
    "h": (156, 164, 178),   # the light along it
    "g": (24, 25, 29),      # the grip (rubber, darker)
}
OUTLINE = (12, 12, 14)
# side view, pointing forward (right), the grip at the left end: a straight nightstick,
# 13 px with the grip
BATON = ["ggkhhhhhhhhhk",
         "ggKKKKKKKKKKK"]
BATON_GRIP = (3, 2)   # pivot in the outlined image: in the fist, between the two rows


def grid(rows):
    h = len(rows); w = max(len(r) for r in rows)
    a = np.zeros((h, w, 4), np.uint8)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in PAL:
                a[y, x] = (*PAL[ch], 255)
    return a


def outline(a):
    """The art with a 1 px outline around it (4-neighbours)."""
    h, w, _ = a.shape
    b = np.zeros((h + 2, w + 2, 4), np.uint8); b[1:-1, 1:-1] = a
    m = b[..., 3] > 0
    o = np.zeros_like(m)
    o[1:, :] |= m[:-1, :]; o[:-1, :] |= m[1:, :]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    b[o & ~m] = (*OUTLINE, 255)
    return b


def build_props():
    """{name: (rgba, pivot)}."""
    return {"baton": (outline(grid(BATON)), BATON_GRIP)}


# ----------------------------------------------------------------------------- measuring
def cell_mask(path, anim, d, f):
    p = os.path.join(SHEETS, path, fall.sheet_name(anim) + ".png")
    img = np.array(Image.open(p).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0


def thin(bt):
    return "thin" if bt == "female" else "male"


def pants(bt, anim, d, f):
    return cell_mask(f"legs/pants/{thin(bt)}", anim, d, f)


def legs_mask(bt, anim, d, f):
    """The reference pants and shoes: the legs."""
    return pants(bt, anim, d, f) | cell_mask(f"feet/shoes/basic/{thin(bt)}", anim, d, f)


def waist(bt, anim, d, f):
    """First row of the reference pants: where the legs start."""
    ys, _ = np.where(pants(bt, anim, d, f))
    return int(ys.min())


def parts(bt, anim, d, f):
    return guns.arm_parts(bt, fall.sheet_name(anim), d, f)


def head_box(bt, anim, d, f):
    m = cell_mask(f"head/heads/human/{bt}", anim, d, f)
    ys, xs = np.where(m)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def rect_of(part, pad=1):
    x0, y0 = int(part[:, 1].min()) - pad, int(part[:, 0].min()) - pad
    x1, y1 = int(part[:, 1].max()) + 1 + pad, int(part[:, 0].max()) + 1 + pad
    return [max(0, x0), max(0, y0), min(64, x1), min(64, y1)]


def forward(ps, s):
    """The arm part reaching furthest forward (s = 1 facing right, -1 facing left)."""
    return max(ps[:2], key=lambda p: p[:, 1].max() * s)


def fist_of(bt, anim, d, f, part):
    """Centre of the fist of an arm part: the pixels farthest from its shoulder (the
    pixel nearest the neck)."""
    hx0, _, hx1, hy1 = head_box(bt, anim, d, f)
    neck = np.array([hy1, (hx0 + hx1) / 2])
    dn = np.hypot(part[:, 0] - neck[0], part[:, 1] - neck[1])
    sh = part[dn.argmin()]
    ds = np.hypot(part[:, 0] - sh[0], part[:, 1] - sh[1])
    tip = part[ds >= ds.max() - 3]
    y, x = tip.mean(0)
    return int(round(x)), int(round(y))


def clamp(rc):
    return [max(0, rc[0]), max(0, rc[1]), min(64, rc[2]), min(64, rc[3])]


def nearest_part(ps, point):
    return min(ps, key=lambda p: np.hypot(p[:, 1].mean() - point[0], p[:, 0].mean() - point[1]))


def row_runs(mask, y):
    """Runs of opaque pixels in one row: [(x0, x1)], x1 exclusive."""
    xs = np.where(mask[y])[0]
    runs = []
    for x in xs:
        if runs and x == runs[-1][1]:
            runs[-1][1] = x + 1
        else:
            runs.append([int(x), int(x) + 1])
    return runs


def crotch(bt, anim, d, f):
    """(row, column) where the legs part: the top of the gap between them, scanning up from
    the feet (the column is the gap's middle)."""
    m = legs_mask(bt, anim, d, f)
    ys = np.where(m.any(1))[0]
    top = None
    for y in range(int(ys.max()), int(ys.min()) - 1, -1):
        runs = row_runs(m, y)
        if len(runs) >= 2:
            a, b = runs[0], runs[1]
            top = (int(y), int((a[1] + b[0]) // 2))
        elif top is not None:
            break
    return top


# ----------------------------------------------------------------------------- pieces
class Author:
    def __init__(self, bt):
        self.bt = bt
        self.pieces = {}
        self.shared = {}
        for name in sorted(os.listdir(DEF_DIR)):
            if not name.endswith(".json") or name == os.path.basename(OUT_JSON):
                continue
            doc = json.load(open(os.path.join(DEF_DIR, name)))
            for n, rec in doc["bodyTypes"].get(bt, {}).get("pieces", {}).items():
                if rec["kind"] == "frame":
                    self.shared.setdefault(n, rec)

    def frame(self, anim, d, f):
        """A whole standard frame: the recipe another definition gave it, or turning around
        the feet."""
        name = fall.frame_name(anim, d, f)
        if name in self.shared:
            self.pieces[name] = json.loads(json.dumps(self.shared[name]))
        else:
            self.pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d,
                                          "frame": f,
                                          "pivot": list(fall.feet(fall.base(self.bt, anim, d, f)))})
        return name

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.melee-<tag>`."""
        name = f"{fall.frame_name(anim, d, f)}.melee-{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name

    def split(self, anim, d, f, upper_erase=None):
        """The frame in pieces that move apart: legs, upper body (they meet at the waist),
        head, back hair and gear."""
        cut = waist(self.bt, anim, d, f)
        up = {"cut": cut}
        tag = "upper"
        if upper_erase:
            up["erase"] = upper_erase
            up["fill"] = FILL
            tag = "upper-noarm"
        return {
            "headback": self.cut("headback", "headback", anim, d, f, fill=FILL),
            "gearback": self.cut("gearback", "gearback", anim, d, f, fill=FILL),
            "lower": self.cut("lower", "lower", anim, d, f, cut=cut),
            "upper": self.cut(tag, "upper", anim, d, f, **up),
            "gear": self.cut("gear", "gear", anim, d, f, fill=FILL),
            "head": self.cut("head", "head", anim, d, f),
        }

    def groups(self, anim, d, f, mirror_pivot=None):
        """Head, back hair and gear of a frame (the body is cut by the caller); the back
        hair and gear turn around `mirror_pivot` (to be drawn mirrored) when given."""
        g = {"pivot": mirror_pivot} if mirror_pivot else {}
        tag = "-m" if mirror_pivot else ""
        return {
            "headback": self.cut("headback" + tag, "headback", anim, d, f, fill=FILL, **g),
            "gearback": self.cut("gearback" + tag, "gearback", anim, d, f, fill=FILL, **g),
            "gear": self.cut("gear" + tag, "gear", anim, d, f, fill=FILL, **g),
            "head": self.cut("head", "head", anim, d, f),
        }


def held(p, dx=0, dy=0, extra_behind=(), extra_front=(), legs=True):
    """Layers of a split frame, the upper body, head, back hair and gear moved (dx, dy)
    from the legs; `extra_behind` goes between the back gear and the body (a far arm)."""
    out = [L(p["headback"], dx, dy), L(p["gearback"], dx, dy)] + list(extra_behind)
    if legs:
        out.append(L(p["lower"]))
    out += [L(p["upper"], dx, dy), L(p["gear"], dx, dy)] + list(extra_front) + [L(p["head"], dx, dy)]
    return out


def timed(steps):
    out = []
    for st in steps:
        layers, t = st[0], st[1]
        fr = {"t": t, "layers": layers}
        if len(st) > 2 and st[2]:
            fr["events"] = ["hit"]
            fr["points"] = {"hit": [int(st[2][0]), int(st[2][1])]}
        out.append(fr)
    return out


# ----------------------------------------------------------------------------- guard
GUARD = ("1h_halfslash", 1)      # legs apart, both fists in front of the chest
BOUNCE = 220                     # ms per half bounce


def guard_layers(a, d, sink=0):
    return held(a.split(GUARD[0], d, GUARD[1]), 0, sink)


def guard(a):
    out = {}
    for d in DIRS:
        out[d] = timed([(guard_layers(a, d), BOUNCE), (guard_layers(a, d, 1), BOUNCE)])
    return out


# ----------------------------------------------------------------------------- jab
JAB_ARM = ("shoot", 10)          # the archer's bow arm, straight at shoulder height
JAB_REACH = 8                    # px the fist goes past the guard's lead fist
JAB_LEAN = 2                     # the upper body follows the punch
JAB_HALF = 4                     # half way out: the arm this far back (behind the torso)
JAB_T = [70, 50, 120, 80, 130]   # guard, half, out (hit), half, guard


def torso_front(bt, anim, d, f, rows, s):
    """The front edge (x) of the body without its arms over some rows."""
    body = cell_mask(f"body/bodies/{bt}", anim, d, f) & ~guns.arm_mask(bt, fall.sheet_name(anim), d, f)
    xs = [np.where(body[y])[0] for y in rows]
    xs = [x for x in xs if len(x)]
    return int(min(x.max() for x in xs)) if s > 0 else int(max(x.min() for x in xs))


def jab_side(a, d):
    bt = a.bt
    s = 1 if d == "right" else -1
    G = (GUARD[0], d, GUARD[1])
    lead = forward(parts(bt, *G), s)
    p = a.split(*G, upper_erase=[rect_of(lead)])
    J = (JAB_ARM[0], d, JAB_ARM[1])
    arm = forward(parts(bt, *J), s)
    arm_piece = a.cut("jabarm", "arms", *J, rects=[rect_of(arm)])
    # out: the fist JAB_REACH px past the guard's lead fist, at its top row less one; the
    # shoulder end stays hidden behind the torso
    tip_g = lead[:, 1].max() if s > 0 else lead[:, 1].min()
    tip_j = arm[:, 1].max() if s > 0 else arm[:, 1].min()
    root_j = arm[:, 1].min() if s > 0 else arm[:, 1].max()
    front = torso_front(bt, *G, range(int(lead[:, 0].min()), int(lead[:, 0].min()) + 5), s)
    dx = int(tip_g + s * JAB_REACH - tip_j)
    if s * (root_j + dx) > s * (front - s):   # the shoulder end would show in front
        dx = int(front - s - root_j)
    dy = int(lead[:, 0].min() - 1 - arm[:, 0].min())
    log(bt, d, "jab dx", dx, "dy", dy, "tip", tip_j + dx, "guard tip", tip_g, "front", front)
    lean = JAB_LEAN * s
    hit = (int(tip_j + dx + lean), int(arm[:, 0].mean() + dy))
    out_ = held(p, lean, 0, [L(arm_piece, dx + lean, dy)])
    half = held(p, 0, 0, [L(arm_piece, dx - s * JAB_HALF, dy)])
    g = guard_layers(a, d)
    return timed([(g, JAB_T[0]), (half, JAB_T[1]), (out_, JAB_T[2], hit), (half, JAB_T[3]), (g, JAB_T[4])])


def jab_vertical(a, d):
    """Facing the camera or away from it: LPC's halfslash thrust (frames 2 and 3, the
    right arm thrust at the target, the torso turning into it) mirrored, so the left (lead)
    hand goes: the body, the back hair (it hangs the way the torso turns) and the gear
    mirrored around the middle of the cell; the head is the frame's own, unmirrored, moved
    where the mirrored head would be (a parting or a fringe stays on its side)."""
    bt = a.bt
    g = guard_layers(a, d)
    seq = []
    for f in (2, 3):
        T = ("1h_halfslash", d, f)
        body = a.cut("body-m", "body", *T, pivot=[32, 32])
        grp = a.groups(*T, mirror_pivot=[32, 32])
        tx0, ty0, tx1, _ = head_box(bt, *T)
        # sx = -1 around x = 32: a head at [tx0, tx1) goes to [64 - tx1, 64 - tx0)
        hdx = (64 - tx1) - tx0
        seq.append([L(grp["headback"], 0, 0, 0, -1), L(grp["gearback"], 0, 0, 0, -1), L(body, 0, 0, 0, -1),
                    L(grp["gear"], 0, 0, 0, -1), L(grp["head"], hdx)])
    T3 = ("1h_halfslash", d, 3)
    if d == "down":
        arm = min(parts(bt, *T3)[:2], key=lambda q: q[:, 1].mean())
        fx, fy = fist_of(bt, *T3, arm)
        hit = (63 - fx, fy)
    else:
        tx0, ty0, tx1, _ = head_box(bt, *T3)
        hit = (64 - (tx0 + tx1) // 2 - 6, ty0 - 2)
    return timed([(g, JAB_T[0]), (seq[0], JAB_T[1]), (seq[1], JAB_T[2], hit), (seq[0], JAB_T[3]), (g, JAB_T[4])])


def jab(a):
    return {"up": jab_vertical(a, "up"), "left": jab_side(a, "left"), "down": jab_vertical(a, "down"),
            "right": jab_side(a, "right")}


# ----------------------------------------------------------------------------- cross
CROSS_T = [70, 50, 130, 80, 140]   # guard, turning, out (hit), turning back, guard


def cross(a):
    """LPC's halfslash 1, 2, 3, 2, 1: the rear arm straight out with the torso turning."""
    out = {}
    for d in DIRS:
        g = guard_layers(a, d)
        mid = [L(a.frame("1h_halfslash", d, 2))]
        ext = [L(a.frame("1h_halfslash", d, 3))]
        bt = a.bt
        T = ("1h_halfslash", d, 3)
        tp = parts(bt, *T)
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            arm = forward(tp, s)
            hit = fist_of(bt, *T, arm)
        elif d == "down":
            arm = min(tp[:2], key=lambda q: q[:, 1].mean())
            hit = fist_of(bt, *T, arm)
        else:
            hx0, hy0, hx1, _ = head_box(bt, *T)
            hit = ((hx0 + hx1) // 2 + 6, hy0 - 2)
        out[d] = timed([(g, CROSS_T[0]), (mid, CROSS_T[1]), (ext, CROSS_T[2], hit), (mid, CROSS_T[3]),
                        (g, CROSS_T[4])])
    return out


# ----------------------------------------------------------------------------- kick
KICK_T = [70, 80, 150, 90, 140]  # guard, chamber, out (hit), chamber, guard
KICK_LEAN = 2                    # out, the upper body leans back over the support leg
# where the lead leg points, in degrees below forward (side views): chambered, the thigh
# level and the shin hanging under the knee; out, the whole leg straight, a little up
KICK_CHAMBER = (-5, 90)
KICK_OUT = -5
KICK_HIPS = 3                    # the lead leg from this many rows under the waist
KICK_PUSH = 2                    # out, the leg pushed this far forward from its hip...
KICK_RISE = 2                    # ...and up


def rot(v, deg):
    """A vector turned `deg` degrees clockwise on screen (y down)."""
    th = math.radians(deg)
    return (v[0] * math.cos(th) - v[1] * math.sin(th), v[0] * math.sin(th) + v[1] * math.cos(th))


def angle(v):
    return math.degrees(math.atan2(v[1], v[0]))


def turn(target_facing, current, s):
    """Degrees to turn something pointing at screen angle `current` so it points at
    `target_facing` (degrees below forward; facing left mirrors it)."""
    target = target_facing if s > 0 else 180 - target_facing
    return int(round((target - current + 180) % 360 - 180))


def snap(r):
    return int(round(r / 90.0)) * 90


def centre_of(mask, rows):
    ys, xs = np.where(mask[rows[0]:rows[1]])
    return (float(xs.mean()), float(ys.mean()) + rows[0])


def kick_side(a, d):
    """A front (push) kick with the lead leg: the guard's own front leg, cut at the hip and
    the knee, chambered (the thigh level, the shin hanging under the knee) and then straight
    out a little above level, sole first, turned around the hip; the rear leg stays as the
    support and the upper body leans back over it."""
    bt = a.bt
    s = 1 if d == "right" else -1
    G = (GUARD[0], d, GUARD[1])
    gw = waist(bt, *G)
    cy, cx = crotch(bt, *G)
    behind = [0, 0, cx, 64] if s > 0 else [cx, 0, 64, 64]
    ahead = [cx, 0, 64, 64] if s > 0 else [0, 0, cx, 64]
    top = gw + KICK_HIPS              # the front leg from here down
    knee = cy                         # ...its thigh above this row, the shin and foot below
    R = legs_mask(bt, *G)
    R[:top] = False
    R[:, behind[0]:behind[2]] = False
    ys = np.where(R.any(1))[0]
    hip = centre_of(R, (top, top + 2))
    kn = centre_of(R, (knee - 1, knee + 1))
    foot = centre_of(R, (int(ys.max()) - 3, int(ys.max()) + 1))
    H = [int(round(hip[0])), top]
    K = [int(round(kn[0])), knee]
    support = a.cut("support", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, gw], [*ahead[:1], top, *ahead[2:]]],
                    fill=FILL)
    leg = a.cut("leadleg", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, top], behind], fill=FILL, pivot=H)
    thigh = a.cut("thigh", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, top], behind, [0, knee, 64, 64]],
                  fill=FILL, pivot=H)
    shin = a.cut("shin", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, knee], behind], fill=FILL, pivot=K)
    p = a.split(*G)
    ft = angle((kn[0] - H[0], kn[1] - H[1]))
    fs = angle((foot[0] - K[0], foot[1] - K[1]))
    fl = angle((foot[0] - H[0], foot[1] - H[1]))
    # quarter turns are exact (no rotation method smears a thin leg): the turns are
    # snapped to the nearest one
    rt = snap(turn(KICK_CHAMBER[0], ft, s))
    rs = snap(turn(KICK_CHAMBER[1], fs, s))
    rl = snap(turn(KICK_OUT, fl, s))
    k2 = rot((K[0] - H[0], K[1] - H[1]), rt)
    kdx, kdy = int(round(H[0] + k2[0] - K[0])), int(round(H[1] + k2[1] - K[1]))
    log(bt, d, "kick hip", H, "knee", K, "foot", foot, "angles", round(ft), round(fs), round(fl), "->", rt, rs, rl)
    push = KICK_PUSH * s

    def pose(lean, legs):
        lean = -lean * s
        # the kicking leg over the arms (the guard's near fist is in front of the hips)
        return ([L(p["headback"], lean), L(p["gearback"], lean), L(support), L(p["upper"], lean),
                 L(p["gear"], lean)] + legs + [L(p["head"], lean)])

    ch = pose(1, [L(thigh, 0, 0, rt), L(shin, kdx, kdy, rs)])
    ex = pose(KICK_LEAN, [L(leg, push, -KICK_RISE, rl)])
    f2 = rot((foot[0] - H[0], foot[1] - H[1]), rl)
    hit = (H[0] + push + f2[0] + 2 * s, H[1] + f2[1] - KICK_RISE)
    g = guard_layers(a, d)
    return timed([(g, KICK_T[0]), (ch, KICK_T[1]), (ex, KICK_T[2], hit), (ch, KICK_T[3]), (g, KICK_T[4])])


# facing the camera / away from it: how far the rear leg rises, chambered and out
KICK_UP = {"down": (5, 2), "up": (4, 0)}
SOLE = ("idle", "up", 0)        # the shoes seen from behind stand for the sole


def kick_vertical(a, d):
    """Facing the camera or away from it: the rear leg (the right one) lifts, foreshortened.
    Facing the camera: chambered, the knee comes up (the leg's shin and foot raised over the
    body); out, the sole comes at the viewer (a shoe seen from behind, at the end of the
    raised leg). Away from the camera the leg goes in front of the body, so behind it on
    screen: chambered, the foot comes up under the seat; out, it is hidden by the body and
    the guard stands on the support leg."""
    bt = a.bt
    G = (GUARD[0], d, GUARD[1])
    gw = waist(bt, *G)
    cy, cx = crotch(bt, *G)
    # the rear leg: facing the camera the one drawn higher (further away), the viewer's
    # left; away from the camera the lower one, the viewer's right
    rear_left = d == "down"
    hips = gw + 4
    rear_rect = [0, hips, cx, 64] if rear_left else [cx, hips, 64, 64]
    front_rect = [cx, 0, 64, 64] if rear_left else [0, 0, cx, 64]
    support = a.cut("support", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, gw], rear_rect], fill=FILL)
    leg = a.cut("rearleg", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, hips], front_rect], fill=FILL)
    p = a.split(*G)
    # leaning back, away from the target: up facing the camera, down facing away
    lean = -1 if d == "down" else 1
    up1, up2 = KICK_UP[d]
    under = [L(p["headback"], 0, lean), L(p["gearback"], 0, lean), L(support)]
    over = [L(p["upper"], 0, lean), L(p["gear"], 0, lean), L(p["head"], 0, lean)]
    m = legs_mask(bt, *G)
    m[:hips] = False
    if rear_left:
        m[:, cx:] = False
    else:
        m[:, :cx] = False
    ys, xs = np.where(m)
    foot = (float(xs.mean()), int(ys.max()))
    if d == "down":
        # the sole: the matching shoe seen from behind (the viewer's left one)
        sw, split = 54, 32
        sole = a.cut("sole", "body", *SOLE, erase=EVERYWHERE, whole=[[0, 0, 64, sw], [split, 0, 64, 64]],
                     fill=FILL)
        sm = cell_mask(f"body/bodies/{bt}", *SOLE)
        sm[:sw] = False
        sm[:, split:] = False
        sys_, sxs = np.where(sm)
        # the sole on the end of the raised leg, moved in towards the middle of the body
        sdx = int(round(foot[0] - sxs.mean())) + 3
        sdy = (foot[1] - up2 - 2) - int(sys_.max())
        ch = under + [L(leg, 1, -up1)] + over
        ex = under + [L(leg, 2, -up2), L(sole, sdx, sdy)] + over
        hit = (int(sxs.mean()) + sdx, int(sys_.mean()) + sdy)
    else:
        ch = [L(leg, -1, -up1)] + under + over
        # out, the leg is in front of the body (hidden by it): only the support shows
        ex = under + over
        hit = (int(foot[0]) - 1, foot[1] - up2 - 12)
    g = guard_layers(a, d)
    return timed([(g, KICK_T[0]), (ch, KICK_T[1]), (ex, KICK_T[2], hit), (ch, KICK_T[3]), (g, KICK_T[4])])


def kick(a):
    return {"up": kick_vertical(a, "up"), "left": kick_side(a, "left"), "down": kick_vertical(a, "down"),
            "right": kick_side(a, "right")}


# ----------------------------------------------------------------------------- shove
SHOVE_T = [90, 80, 130, 110, 150]   # standing, hands in, push (hit), follow through, standing
STAND = ("idle", 0)
WIND = ("spellcast", 2)             # both hands together in front of the chest


def shove_side(a, d):
    """Halfslash 3's lunge (the near arm straight out at shoulder height) with the far arm
    out beside it: a copy of the near arm 2 px higher and a pixel back, behind the torso
    (its own far elbow, pulled back, is taken out of the body)."""
    bt = a.bt
    s = 1 if d == "right" else -1
    T = ("1h_halfslash", d, 3)
    tp = parts(bt, *T)
    near = forward(tp, s)
    others = [q for q in tp[:2] if q is not near]
    body = a.cut("shovebody", "body", *T, erase=[rect_of(q) for q in others], fill=FILL)
    grp = a.groups(*T)
    arm = a.cut("shovearm", "arms", *T, rects=[rect_of(near)])
    push = lambda k: [L(grp["headback"], k), L(grp["gearback"], k), L(arm, k - s, -2), L(body, k),
                      L(grp["gear"], k), L(grp["head"], k)]
    wind = [L(a.frame(WIND[0], d, WIND[1]))]
    stand = [L(a.frame(STAND[0], d, STAND[1]))]
    hit = fist_of(bt, *T, near)
    return timed([(stand, SHOVE_T[0]), (wind, SHOVE_T[1]), (push(0), SHOVE_T[2], hit),
                  (push(s), SHOVE_T[3]), (stand, SHOVE_T[4])])


def shove_vertical(a, d):
    """Facing the camera or away from it: spellcast 2's hands together in front of the
    chest pushed out: the arms cut out and moved 2 px towards the target (towards the
    viewer is down, away from it is up; the seam closer joins them to the shoulders), and
    the upper body leaning in."""
    bt = a.bt
    W = (WIND[0], d, WIND[1])
    wp = parts(bt, *W)
    rects = [rect_of(q) for q in wp[:2]]
    p = a.split(*W, upper_erase=rects)
    arms = a.cut("shovearms", "arms", *W, rects=rects)
    k = 1 if d == "down" else -1
    push = lambda lean, reach: held(p, 0, lean * k, extra_front=[L(arms, 0, (lean + reach) * k)])
    wind = [L(a.frame(*W))]
    stand = [L(a.frame(STAND[0], d, STAND[1]))]
    ys = np.concatenate([q[:, 0] for q in wp[:2]])
    hit = (32, int(ys.max()) + 3 if d == "down" else int(ys.min()) - 3)
    return timed([(stand, SHOVE_T[0]), (wind, SHOVE_T[1]), (push(1, 2), SHOVE_T[2], hit),
                  (push(1, 2), SHOVE_T[3]), (stand, SHOVE_T[4])])


def shove(a):
    return {"up": shove_vertical(a, "up"), "left": shove_side(a, "left"), "down": shove_vertical(a, "down"),
            "right": shove_side(a, "right")}


# ----------------------------------------------------------------------------- baton
# Per direction, LPC frames with the baton in the swinging hand: (animation, frame, a point
# the fist is nearest (right-facing x for the side views), how far the real fist is from
# the arm mask's end (the mask stops at row 33: a raised fist is above it), the baton's
# angle (side views: degrees below forward; facing the camera or away: screen degrees
# clockwise from pointing right), drawn behind the body, ms, the hit).
# From the side LPC's slash swings up: played backwards, it comes down.
BATON_SIDE = [
    ("slash", 2, (41, 47), (0, 0), 40, False, 100, False),      # ready: held low in front
    ("slash", 5, (50, 33), (0, -2), -115, False, 110, False),   # raised, back over the head
    ("slash", 4, (52, 33), (0, -2), -70, False, 50, False),     # coming down
    ("slash", 3, (50, 45), (0, 0), 10, False, 130, True),       # the hit: level in front
    ("slash", 2, (41, 47), (0, 0), 55, False, 120, False),      # following through, down
    ("slash", 2, (41, 47), (0, 0), 40, False, 180, False),
]
# facing the camera: raised by the face (the backslash's wind-up, the fist at the chin),
# then brought down on the right (the slash's last frames)
BATON_DOWN = [
    ("slash", 0, (43, 49), (0, 0), 85, False, 100, False),      # ready: hanging from the hand
    ("1h_slash", 3, (44, 33), (0, 0), -70, False, 110, False),  # raised by the head
    ("slash", 3, (43, 47), (0, 0), 20, False, 50, False),       # coming down
    ("slash", 4, (52, 45), (0, 0), 65, False, 130, True),       # the hit: down to the right
    ("slash", 5, (56, 41), (0, 0), 85, False, 120, False),      # following through
    ("slash", 0, (43, 49), (0, 0), 85, False, 180, False),
]
# away from the camera: raised over the right shoulder, brought down in front of the body
# (hidden by it), following through low on the left
BATON_UP = [
    ("slash", 0, (43, 49), (0, 0), 95, True, 100, False),       # ready: hanging from the hand
    ("slash", 5, (52, 33), (0, -2), -80, True, 110, False),     # raised over the right shoulder
    ("slash", 4, (45, 33), (0, -2), -110, True, 50, False),     # coming over
    ("slash", 3, (43, 36), (0, 0), -95, True, 130, True),       # the hit: in front of the body
    ("slash", 2, (24, 46), (0, 0), 120, True, 120, False),      # following through to the left
    ("slash", 0, (43, 49), (0, 0), 95, True, 180, False),
]


def fist_near(part, point):
    """The fist of an arm part near a point: the part's pixel nearest to it and the pixels
    within 2.5 px of that one, averaged."""
    dn = np.hypot(part[:, 1] - point[0], part[:, 0] - point[1])
    y0, x0 = part[dn.argmin()]
    near = part[np.hypot(part[:, 1] - x0, part[:, 0] - y0) <= 2.5]
    y, x = near.mean(0)
    return int(round(x)), int(round(y))


def baton(a):
    bt = a.bt
    out = {}
    img, pv = a.props["baton"]
    length = img.shape[1] - pv[0] - 1
    for d in DIRS:
        side = d in ("left", "right")
        s = 1 if d != "left" else -1
        table = BATON_SIDE if side else (BATON_DOWN if d == "down" else BATON_UP)
        seq = []
        for anim, f, near, off, ang, behind, t, hit in table:
            T = (anim, d, f)
            pt = (near[0] if s > 0 else 63 - near[0], near[1])
            arm = nearest_part(parts(bt, *T), pt)
            fx, fy = fist_near(arm, pt)
            G = (fx + off[0] * s, fy + off[1])
            frame = a.frame(*T)
            r, sx = (ang, 1) if s > 0 or not side else (-ang, -1)
            bat = L("baton", G[0] - pv[0] + (1 if sx < 0 else 0), G[1] - pv[1], r, sx)
            if behind:
                # behind the body: the frame's own fist covers the grip
                layers = [bat, L(frame)]
            else:
                fist = a.cut("batonfist", "arms", *T, rects=[clamp([fx - 4, fy - 4, fx + 5, fy + 5])])
                layers = [L(frame), bat, L(fist)]
            screen = ang if s > 0 or not side else 180 - ang
            tip = (G[0] + length * math.cos(math.radians(screen)), G[1] + length * math.sin(math.radians(screen)))
            seq.append((layers, t, tip if hit else None))
        out[d] = timed(seq)
    return out


# ----------------------------------------------------------------------------- build
ACTIONS = [
    ("guard", "Guard", True),
    ("jab", "Jab", False),
    ("cross", "Cross", False),
    ("kick", "Kick", False),
    ("shove", "Shove", False),
    ("baton_strike", "Baton strike", False),
]


def build(bt, props):
    a = Author(bt)
    a.props = props
    dirs = {
        "guard": guard(a),
        "jab": jab(a),
        "cross": cross(a),
        "kick": kick(a),
        "shove": shove(a),
        "baton_strike": baton(a),
    }
    actions = {aid: {"label": label, "loop": loop, "directions": {d: dirs[aid][d] for d in DIRS}}
               for aid, label, loop in ACTIONS}
    return {"pieces": a.pieces, "actions": actions}


def main():
    props = build_props()
    body_types = {bt: build(bt, props) for bt in BODY_TYPES}
    used = {layer["p"] for b in body_types.values() for act in b["actions"].values()
            for seq in act["directions"].values() for fr in seq for layer in fr["layers"]}
    props = {n: v for n, v in props.items() if n in used}
    rects, atlas = guns.pack_props(props)
    os.makedirs(os.path.dirname(OUT_PNG), exist_ok=True)
    Image.fromarray(atlas).save(OUT_PNG)
    doc = {
        "id": "melee",
        "generatedBy": "tools/extended/build_melee.py",
        "props": {
            "image": "extended/melee.png",
            "pieces": {n: {"rect": list(rects[n]), "pivot": list(props[n][1])} for n in props},
            "credits": [{
                "file": "extended/melee",
                "notes": "Police baton (nightstick) drawn for the extended melee actions.",
                "authors": ["brotochola"],
                "licenses": ["CC-BY-SA 3.0", "GPL 3.0"],
                "urls": ["https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended"],
            }],
        },
        # the arms are cut with the weapons' arm masks
        "maskReference": {bt: guns.mask_reference(bt) for bt in BODY_TYPES},
        "actions": [{"id": aid, "label": label, "bake": False} for aid, label, _ in ACTIONS],
        "bodyTypes": body_types,
    }
    # numpy numbers from the measurements become plain ones
    doc = json.loads(json.dumps(doc, default=lambda o: o.item() if hasattr(o, "item") else o))
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_PNG} ({atlas.shape[1]}x{atlas.shape[0]}) and {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
