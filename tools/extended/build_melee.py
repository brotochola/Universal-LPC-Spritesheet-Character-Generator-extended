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
    "K": (78, 82, 96),      # the baton: black polymer, kept light enough to show on a black uniform
    "h": (196, 202, 216),   # the light along its top
    "g": (40, 42, 50),      # the grip (rubber, darker)
}
OUTLINE = (12, 12, 14)
# side view, pointing forward (right), the grip at the left end: a straight nightstick,
# 13 px with the grip; and the same seen end-on, pointing towards or away from the viewer
# (foreshortened to 6 px)
BATON = ["gghhhhhhhhhhh",
         "ggKKKKKKKKKKK"]
BATON_SHORT = ["ghhhhh",
               "gKKKKK"]
BATON_GRIP = (3, 2)   # pivot in the outlined image: in the fist, between the two rows
SHORT_GRIP = (2, 2)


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
    return {"baton": (outline(grid(BATON)), BATON_GRIP),
            "baton_short": (outline(grid(BATON_SHORT)), SHORT_GRIP)}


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
    def __init__(self, bt, props):
        self.bt = bt
        self.props = props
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
        """A whole standard frame (never turned here): the recipe another definition gave
        it, or the plain one with no pivot."""
        name = fall.frame_name(anim, d, f)
        if name in self.shared:
            self.pieces[name] = json.loads(json.dumps(self.shared[name]))
        else:
            self.pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d, "frame": f})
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

    def hand(self, tag, anim, d, f, rect):
        """The arm pixels in `rect`, and everything of the body above the arm mask's first
        row in it (a raised hand)."""
        top = guns.mask_reference(self.bt)["rows"][0]
        whole = [[rect[0], rect[1], rect[2], min(rect[3], top)]] if rect[1] < top else []
        return self.cut(tag, "arms", anim, d, f, rects=[clamp(rect)], **({"whole": whole} if whole else {}))


class Pose:
    """A standard frame in pieces that move apart: the legs in two (the thighs go down with
    the upper body when it sinks, the shins stay: the knees bend), the upper body (without
    the arms in `erase`), head, back hair and gear."""

    def __init__(self, a, anim, d, f, erase=None, tag="upper"):
        bt = a.bt
        self.frame = (anim, d, f)
        w = waist(bt, anim, d, f)
        cr = crotch(bt, anim, d, f)
        knee = cr[0] if cr else w + 7
        self.headback = a.cut("headback", "headback", anim, d, f, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", anim, d, f, fill=FILL)
        self.gear = a.cut("gear", "gear", anim, d, f, fill=FILL)
        self.head = a.cut("head", "head", anim, d, f)
        self.thighs = a.cut("thighs", "body", anim, d, f, erase=EVERYWHERE, whole=[[0, 0, 64, w], [0, knee, 64, 64]],
                            fill=FILL)
        self.shins = a.cut("shins", "body", anim, d, f, erase=EVERYWHERE, whole=[[0, 0, 64, knee]], fill=FILL)
        up = {"cut": w}
        if erase:
            up.update(erase=erase, fill=FILL)
        self.upper = a.cut(tag, "upper", anim, d, f, **up)

    def layers(self, dx=0, dy=0, behind=(), front=(), top=(), flex=0, legs=None):
        """The upper body, head, back hair and gear moved (dx, dy) from the legs (the thighs
        `flex` px down); `behind` goes under everything, `front` over the body, `top` over
        the head; `legs` replaces the legs."""
        legs = [L(self.shins), L(self.thighs, 0, flex)] if legs is None else list(legs)
        return (list(behind) + [L(self.headback, dx, dy), L(self.gearback, dx, dy)] + legs
                + [L(self.upper, dx, dy), L(self.gear, dx, dy)] + list(front) + [L(self.head, dx, dy)]
                + list(top))


def timed(steps):
    out = []
    for st in steps:
        layers, t = st[0], st[1]
        fr = {"t": t, "layers": layers}
        if len(st) > 2 and st[2]:
            fr["events"] = ["hit"]
            fr["points"] = {"hit": [int(round(st[2][0])), int(round(st[2][1]))]}
        out.append(fr)
    return out


def lerp(a, b, k):
    return int(round(a + (b - a) * k))


# ----------------------------------------------------------------------------- guard
GUARD = ("1h_halfslash", 1)      # legs apart, both fists in front of the chest
BOUNCE = 200                     # ms per half bounce


class Guard:
    """The guard of one direction: its pose, and from the side the lead fist (the far arm,
    ahead of the chest) drawn again over the head, so a strand of hair in front of the
    shoulder does not hide it."""

    def __init__(self, a, d):
        bt = a.bt
        self.d = d
        G = (GUARD[0], d, GUARD[1])
        self.G = G
        self.pose = Pose(a, *G)
        self.ps = parts(bt, *G)
        self.lead_fist = None
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            lead = forward(self.ps, s)
            tip = lead[:, 1].max() if s > 0 else lead[:, 1].min()
            fist = lead[np.abs(lead[:, 1] - tip) <= 4]
            self.lead_fist = a.cut("leadfist", "arms", *G, rects=[rect_of(fist)])

    def layers(self, sink=0):
        top = [L(self.lead_fist, 0, sink)] if self.lead_fist else []
        return self.pose.layers(0, sink, top=top, flex=sink)


def guard(a):
    out = {}
    for d in DIRS:
        g = a.guards[d]
        out[d] = timed([(g.layers(), BOUNCE), (g.layers(1), BOUNCE)])
    return out


# ----------------------------------------------------------------------------- jab
JAB_ARM = ("shoot", 10)          # the archer's bow arm, straight at shoulder height
JAB_REACH = 8                    # px the fist goes past the guard's lead fist
JAB_LEAN = 2                     # the upper body follows the punch
JAB_HALF = 4                     # half way out: the arm this far back (behind the torso)
JAB_T = [50, 100, 70, 130]       # half way, out (hit), back, guard
# facing the camera: the fist comes at the viewer in front of the chest (foreshortened, the
# arm hidden behind it), the shoulders turning a pixel; away from the camera the fist shows
# beside the head (the arm thrust forward, up on screen, behind the head)
FIST_DOWN = {"left": (34, 37), "right": (29, 37)}     # by the hand: the left hand (jab), the right
FIST_UP = {"left": (18, 16), "right": (45, 16)}
RAISED = ("spellcast", "up", 5)                        # hands raised beside the head, from behind
RAISED_HANDS = {"left": [7, 21, 18, 33], "right": [46, 21, 57, 33]}


def torso_front(bt, anim, d, f, rows, s):
    """The front edge (x) of the body without its arms over some rows."""
    body = cell_mask(f"body/bodies/{bt}", anim, d, f) & ~guns.arm_mask(bt, fall.sheet_name(anim), d, f)
    xs = [np.where(body[y])[0] for y in rows]
    xs = [x for x in xs if len(x)]
    return int(min(x.max() for x in xs)) if s > 0 else int(max(x.min() for x in xs))


def jab_side(a, d):
    bt = a.bt
    s = 1 if d == "right" else -1
    g = a.guards[d]
    G = g.G
    lead = forward(g.ps, s)
    p = Pose(a, *G, erase=[rect_of(lead)], tag="upper-nolead")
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
    lean = JAB_LEAN * s
    hit = (tip_j + dx + lean, arm[:, 0].mean() + dy)
    half = p.layers(0, 0, behind=[L(arm_piece, dx - s * JAB_HALF, dy)])
    out_ = p.layers(lean, 0, behind=[L(arm_piece, dx + lean, dy)])
    back = p.layers(s, 0, behind=[L(arm_piece, dx - s, dy)])
    return timed([(half, JAB_T[0]), (out_, JAB_T[1], hit), (back, JAB_T[2]), (g.layers(), JAB_T[3])])


def punch_down(a, hand, times):
    """Facing the camera: the guard with one arm cut out; half way that arm is moved towards
    the middle of the chest, out only its fist is there, in front of the chest under the
    chin (the arm foreshortened behind it), the shoulders turning a pixel that way."""
    bt = a.bt
    g = a.guards["down"]
    G = g.G
    A = max(g.ps[:2], key=lambda q: q[:, 1].mean() * (1 if hand == "left" else -1))
    p = Pose(a, *G, erase=[rect_of(A)], tag=f"upper-no{hand}")
    arm = a.cut(f"{hand}arm", "arms", *G, rects=[rect_of(A)])
    fx, fy = fist_of(bt, *G, A)
    fist = a.cut(f"{hand}fist", "arms", *G, rects=[[fx - 3, fy - 3, fx + 3, fy + 3]])
    tx, ty = FIST_DOWN[hand]
    ox, oy = tx - fx, ty - fy
    turn = 1 if hand == "left" else -1
    half = p.layers(0, 0, front=[L(arm, lerp(0, ox, 0.5), lerp(0, oy, 0.5))])
    out_ = p.layers(turn, 1, top=[L(fist, ox, oy)])
    back = p.layers(0, 0, front=[L(arm, lerp(0, ox, 0.3), lerp(0, oy, 0.3))])
    return timed([(half, times[0]), (out_, times[1], (tx, ty)), (back, times[2]), (g.layers(), times[3])])


def punch_up(a, hand, times):
    """Away from the camera: the guard with one arm cut out; the fist thrust forward shows
    beside the head (a raised hand of spellcast up 5, behind the head and body, its forearm
    hidden by them), half way lower by the shoulder; the shoulders lean in a pixel."""
    g = a.guards["up"]
    G = g.G
    A = max(g.ps[:2], key=lambda q: q[:, 1].mean() * (1 if hand == "right" else -1))
    p = Pose(a, *G, erase=[rect_of(A)], tag=f"upper-no{hand}")
    rect = RAISED_HANDS[hand]
    piece = a.hand(f"raised{hand}", *RAISED, rect)
    m = cell_mask(f"body/bodies/{a.bt}", *RAISED)
    sub = m[rect[1]:rect[3], rect[0]:rect[2]]
    ys, xs = np.where(sub)
    # the hand's top end (the knuckles) on the target
    top = ys.min()
    hx = xs[ys <= top + 3].mean() + rect[0]
    hy = top + rect[1] + 2
    tx, ty = FIST_UP[hand]
    ox, oy = int(round(tx - hx)), int(round(ty - hy))
    gx, gy = fist_of(a.bt, *G, A)
    side = 1 if hand == "right" else -1
    arm = a.cut(f"{hand}arm", "arms", *G, rects=[rect_of(A)])
    half = p.layers(0, 0, behind=[L(piece, lerp(gx - hx, ox, 0.6), lerp(gy - hy, oy, 0.6))],
                    front=[L(arm, 0, -2)])
    out_ = p.layers(side, -1, behind=[L(piece, ox + side, oy - 1)])
    back = p.layers(0, 0, behind=[L(piece, lerp(gx - hx, ox, 0.4), lerp(gy - hy, oy, 0.4))])
    return timed([(half, times[0]), (out_, times[1], (tx + side, ty)), (back, times[2]), (g.layers(), times[3])])


def jab(a):
    return {"up": punch_up(a, "left", JAB_T), "left": jab_side(a, "left"),
            "down": punch_down(a, "left", JAB_T), "right": jab_side(a, "right")}


# ----------------------------------------------------------------------------- cross
CROSS_T = [50, 100, 80, 130]   # turning, out (hit), turning back, guard
CROSS_MARGIN = 2               # the fist stays this far inside the cell
CROSS_LEAD_BACK = 3            # the lead fist pulls back towards the chin


def back_edge_at(bt, anim, d, f, s):
    """The back edge (x) of the reference pants one row under the waist, and that row."""
    y = waist(bt, anim, d, f) + 1
    xs = np.where(pants(bt, anim, d, f)[y])[0]
    return (int(xs.min()) if s > 0 else int(xs.max())), y


def cross_side(a, d):
    """The guard's legs throughout; over them halfslash's turning upper body (frame 2 half
    way, frame 3 with the rear arm straight out at shoulder height), its waist on the
    guard's (the backs of the waists matched, so no step opens there), without its
    pulled-back far arm: the guard's lead fist stays up, pulled back towards the chin."""
    bt = a.bt
    s = 1 if d == "right" else -1
    g = a.guards[d]
    G = g.G
    lead = forward(g.ps, s)
    leadfist = a.cut("leadarm", "arms", *G, rects=[rect_of(lead)])
    gb, gy = back_edge_at(bt, *G, s)
    ghx, ghy, _, _ = head_box(bt, *G)
    ups = {}
    for f in (2, 3):
        T = ("1h_halfslash", d, f)
        tp = parts(bt, *T)
        near = forward(tp, s)
        others = [q for q in tp[:2] if q is not near and q[:, 1].mean() * s < near[:, 1].mean() * s]
        # the arm mask also catches a few pixels of the lower back under the waist (where
        # the reference shirt and pants part in the lunge): on the guard's hips they would
        # stick out behind, so only the near arm is kept below the waist
        tw = waist(bt, *T)
        nr = rect_of(near)
        band = [0, tw, nr[0], 64] if s > 0 else [nr[2], tw, 64, 64]
        pose = Pose(a, *T, erase=[rect_of(q) for q in others] + [band], tag="upper-cross")
        tb, ty = back_edge_at(bt, *T, s)
        ox, oy = gb - tb, gy - ty
        thx, thy, _, _ = head_box(bt, *T)
        # the lead fist keeps its place under the head, CROSS_LEAD_BACK px further back
        lfx = (thx + ox) - ghx - CROSS_LEAD_BACK * s
        lfy = (thy + oy) - ghy
        # the guard's own back hair, moved with the head: halfslash's long hair flies back
        # with its lunge, which these legs do not make
        hbx, hby = thx + ox - ghx, thy + oy - ghy
        ups[f] = (pose, ox, oy, lfx, lfy, near, hbx, hby)

    # the fist keeps CROSS_MARGIN px inside the cell
    pose3, ox3, oy3, lfx3, lfy3, near3, hbx3, hby3 = ups[3]
    tip = near3[:, 1].max() if s > 0 else near3[:, 1].min()
    edge = 63 - CROSS_MARGIN if s > 0 else CROSS_MARGIN
    over = max(0, s * (tip + ox3 - edge))
    ups[3] = (pose3, ox3 - s * over, oy3, lfx3 - s * over, lfy3, near3, hbx3 - s * over, hby3)

    def frame(f, back=0):
        pose, ox, oy, lfx, lfy, _, hbx, hby = ups[f]
        legs = [L(g.pose.shins), L(g.pose.thighs)]
        b = back * s
        layers = pose.layers(ox - b, oy, behind=[L(leadfist, lfx - b, lfy)], legs=legs)
        return [L(g.pose.headback, hbx - b, hby) if l["p"] == pose.headback else l for l in layers]

    fx, fy = fist_of(bt, "1h_halfslash", d, 3, near3)
    hit = (fx + ups[3][1], fy + oy3)
    # back: the same turning body a pixel further back than on the way in
    return timed([(frame(2), CROSS_T[0]), (frame(3), CROSS_T[1], hit), (frame(2, 1), CROSS_T[2]),
                  (g.layers(), CROSS_T[3])])


CROSS_UP_ARM = ("slash", "up", 4)            # the right arm raised, its fist beside the head
CROSS_UP_RECT = [40, 26, 56, 43]


def cross_up(a):
    """Away from the camera the punching arm stays in sight in every frame: half way and
    on the way back the guard's own right arm, raised 3 and 2 px; out, slash up 4's raised
    right arm (the fist beside the head, clear of it), put on the guard's shoulder (the
    heads matched), the shoulders leaning in a pixel."""
    bt = a.bt
    g = a.guards["up"]
    G = g.G
    A = max(g.ps[:2], key=lambda q: q[:, 1].mean())
    p = Pose(a, *G, erase=[rect_of(A)], tag="upper-noright")
    arm = a.cut("rightarm", "arms", *G, rects=[rect_of(A)])
    raised = a.hand("crossraised", *CROSS_UP_ARM, CROSS_UP_RECT)
    gx, gy, _, _ = head_box(bt, *G)
    tx, ty, _, _ = head_box(bt, *CROSS_UP_ARM)
    ox, oy = gx - tx, gy - ty
    m = cell_mask(f"body/bodies/{bt}", *CROSS_UP_ARM)
    r = CROSS_UP_RECT
    sub = m[r[1]:r[3], r[0]:r[2]]
    ys, xs = np.where(sub)
    fist = (xs[ys <= ys.min() + 3].mean() + r[0] + ox + 1, ys.min() + r[1] + oy + 1)
    half = p.layers(0, 0, front=[L(arm, 0, -3)])
    out_ = p.layers(1, -1, front=[L(raised, ox + 1, oy - 1)])
    back = p.layers(0, 0, front=[L(arm, 0, -2)])
    return timed([(half, CROSS_T[0]), (out_, CROSS_T[1], fist), (back, CROSS_T[2]), (g.layers(), CROSS_T[3])])


def cross(a):
    return {"up": cross_up(a), "left": cross_side(a, "left"),
            "down": punch_down(a, "right", CROSS_T), "right": cross_side(a, "right")}


# ----------------------------------------------------------------------------- kick
KICK_T = [80, 150, 90, 140]      # chamber, out (hit), chamber, guard
KICK_LEAN = 2                    # out, the upper body leans back over the support leg
KICK_ROOT = (-1, 44)             # the kicking leg's hip end: this far ahead of the hips' front, this row
FRONT_LEG = ("idle", "down", 0)  # a straight leg seen from the front, turned a quarter turn
FRONT_LEG_RECT = [21, 47, 30, 64]
FRONT_THIGH_END = 54             # ...its thigh above this row (chambered)
SOLE = ("idle", "up", 0)         # a shoe seen from behind stands for a sole facing the camera
SOLE_RECT = [21, 54, 28, 62]
KICK_UP = {"down": 5, "up": (3, 6)}


def kick_side(a, d):
    """A front (push) kick with the lead leg. The guard without its front leg stands on the
    rear leg; the kicking leg is a straight leg seen from the front (the standing frame's,
    from the hip to the shoe) turned a quarter turn, mirrored so its lit side is on top,
    level at hip height, its hip end hidden behind the hips and the near fist. Chambered,
    only its thigh is turned and the guard's own shin and foot hang under the knee. The
    upper body leans back over the support leg."""
    bt = a.bt
    s = 1 if d == "right" else -1
    g = a.guards[d]
    G = g.G
    gw = waist(bt, *G)
    cy, cx = crotch(bt, *G)
    behind = [0, 0, cx, 64] if s > 0 else [cx, 0, 64, 64]
    ahead = [cx, 0, 64, 64] if s > 0 else [0, 0, cx, 64]
    top = gw + 3
    support = a.cut("support", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, gw], [ahead[0], top, ahead[2], 64]],
                    fill=FILL)
    x0, y0, x1, y1 = FRONT_LEG_RECT
    out_rect = [[0, 0, 64, y0], [0, y0, x0, 64], [x1, y0, 64, 64]]
    pivot = [(x0 + x1) // 2, y0]
    leg = a.cut("kickleg", "body", *FRONT_LEG, erase=EVERYWHERE, whole=out_rect, fill=FILL, pivot=pivot)
    thigh = a.cut("kickthigh", "body", *FRONT_LEG, erase=EVERYWHERE, whole=out_rect + [[0, FRONT_THIGH_END, 64, 64]],
                  fill=FILL, pivot=pivot)
    shin = a.cut("shin", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, cy], behind], fill=FILL)
    hips = cell_mask(f"body/bodies/{bt}", *G) & ~guns.arm_mask(bt, fall.sheet_name(G[0]), d, G[2])
    hx = [np.where(hips[y])[0] for y in range(gw, gw + 4)]
    front = max(x.max() for x in hx) if s > 0 else min(x.min() for x in hx)
    root = (front + s * KICK_ROOT[0], KICK_ROOT[1])
    lx, ly = root[0] - pivot[0], root[1] - pivot[1]
    r, sx = (-90, -1) if s > 0 else (90, 1)
    leg_len = y1 - y0
    thigh_len = FRONT_THIGH_END - y0
    # the shin's top (the guard's front leg at the crotch row) under the thigh's end
    sm = legs_mask(bt, *G)
    sm[:cy] = False
    sm[:, behind[0]:behind[2]] = False
    sxs = np.where(sm[cy])[0]
    knee = (root[0] + s * (thigh_len - 2), root[1] + 2)
    kdx = int(round(knee[0] - sxs.mean()))
    kdy = knee[1] - cy

    def pose(lean, legs):
        lean = -lean * s
        p = g.pose
        # the kicking leg behind the hips: they hide its cut hip end
        return ([L(p.headback, lean), L(p.gearback, lean)] + legs + [L(support)]
                + [L(p.upper, lean), L(p.gear, lean), L(p.head, lean)])

    ch = pose(1, [L(shin, kdx, kdy), L(thigh, lx, ly, r, sx)])
    # on the way back the knee is already a pixel lower and the body upright again
    ch2 = pose(0, [L(shin, kdx, kdy + 1), L(thigh, lx, ly + 1, r, sx)])
    ex = pose(KICK_LEAN, [L(leg, lx, ly, r, sx)])
    hit = (root[0] + s * leg_len, root[1])
    log(bt, d, "kick root", root, "toe", hit)
    return timed([(ch, KICK_T[0]), (ex, KICK_T[1], hit), (ch2, KICK_T[2]), (g.layers(), KICK_T[3])])


def kick_vertical(a, d):
    """Facing the camera: the rear leg (the viewer's left, drawn higher) comes up over the
    body, the knee raised; out, the sole comes at the viewer in front of the belly (a shoe
    seen from behind), the leg under it rising from the hips. Away from the camera the rear
    leg (the viewer's right, lower) rises behind the body (it is in front of it), its foot
    under the seat. The upper body leans back a pixel."""
    bt = a.bt
    g = a.guards[d]
    G = g.G
    gw = waist(bt, *G)
    cy, cx = crotch(bt, *G)
    rear_left = d == "down"
    hips = gw + 4
    rear_rect = [0, hips, cx, 64] if rear_left else [cx, hips, 64, 64]
    front_rect = [cx, 0, 64, 64] if rear_left else [0, 0, cx, 64]
    support = a.cut("support", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, gw], rear_rect], fill=FILL)
    leg = a.cut("rearleg", "body", *G, erase=EVERYWHERE, whole=[[0, 0, 64, hips], front_rect], fill=FILL)
    p = g.pose
    lean = -1 if d == "down" else 1

    def pose(legs_under, legs_over=(), on_top=()):
        return (list(legs_under) + [L(p.headback, 0, lean), L(p.gearback, 0, lean), L(support)] + list(legs_over)
                + [L(p.upper, 0, lean), L(p.gear, 0, lean), L(p.head, 0, lean)] + list(on_top))

    m = legs_mask(bt, *G)
    m[:hips] = False
    if rear_left:
        m[:, cx:] = False
    else:
        m[:, :cx] = False
    ys, xs = np.where(m)
    foot = (float(xs.mean()), int(ys.max()))
    if d == "down":
        up1 = KICK_UP["down"]
        sole = a.cut("sole", "body", *SOLE, erase=EVERYWHERE,
                     whole=[[0, 0, 64, SOLE_RECT[1]], [0, 0, SOLE_RECT[0], 64], [SOLE_RECT[2], 0, 64, 64]], fill=FILL)
        sm = cell_mask(f"body/bodies/{bt}", *SOLE)
        sm[:SOLE_RECT[1]] = False
        sm[:, :SOLE_RECT[0]] = False
        sm[:, SOLE_RECT[2]:] = False
        sy_, sx_ = np.where(sm)
        # the sole in front of the belly, rows 42-48, over the rear leg's side of the middle
        sdx = int(round((cx - 3) - sx_.mean()))
        sdy = 48 - int(sy_.max())
        ch = pose([], [L(leg, 1, -up1)])
        ch2 = pose([], [L(leg, 1, -up1 + 2)])
        ex = pose([], [L(leg, 1, -6)], [L(sole, sdx, sdy)])
        hit = (sx_.mean() + sdx, sy_.mean() + sdy)
    else:
        up1, up2 = KICK_UP["up"]
        ch = pose([L(leg, -1, -up1)])
        ch2 = pose([L(leg, -1, -up1 + 1)])
        ex = pose([L(leg, -1, -up2)])
        hit = (foot[0] - 1, foot[1] - 14)
    return timed([(ch, KICK_T[0]), (ex, KICK_T[1], hit), (ch2, KICK_T[2]), (g.layers(), KICK_T[3])])


def kick(a):
    return {"up": kick_vertical(a, "up"), "left": kick_side(a, "left"), "down": kick_vertical(a, "down"),
            "right": kick_side(a, "right")}


# ----------------------------------------------------------------------------- shove
SHOVE_T = [90, 70, 120, 120, 90, 140]   # standing, hands in, push (hit), follow through, hands back, standing
STAND = ("idle", 0)
WIND = ("spellcast", 2)                  # both hands together in front of the chest
SHOVE_STEP = 4                           # from the side: halfslash 3 this far ahead of standing

SHOVE_GAP = 3                            # the far arm this far above the near one
PALMS = ("spellcast", "down", 4)         # open palms at the ends of spread arms
PALM_RECTS = [([6, 28, 14, 36], (25, 38)), ([50, 28, 58, 36], (39, 38))]   # rect, where its centre goes
UP_HANDS = [("left", (17, 28)), ("right", (46, 28))]


def shove_side(a, d):
    """Standing, the hands come together in front of the chest (spellcast 2) half a step in,
    then both arms push out at chest height: halfslash 3's lunge (its own legs and leaning
    upper body) put SHOVE_STEP px ahead of the standing frame's hips (not its own 6), its
    straight near arm and a copy of it SHOVE_GAP px higher behind the torso as the far arm
    (its own pulled-back far elbow taken out); the follow-through leans a pixel more; then
    back the same way."""
    bt = a.bt
    s = 1 if d == "right" else -1
    T = ("1h_halfslash", d, 3)
    S = (STAND[0], d, STAND[1])
    tp = parts(bt, *T)
    near = forward(tp, s)
    others = [q for q in tp[:2] if q is not near]
    up = Pose(a, *T, erase=[rect_of(q) for q in others], tag="upper-nofar")
    arm = a.cut("shovearm", "arms", *T, rects=[rect_of(near)])

    def centre(anim, dd, f):
        pm = pants(bt, anim, dd, f)
        y = waist(bt, anim, dd, f) + 1
        xs = np.where(pm[y])[0]
        return (xs.min() + xs.max()) / 2

    shift = int(round(centre(*S) + SHOVE_STEP * s - centre(*T)))

    def push(lean):
        legs = [L(up.shins, shift), L(up.thighs, shift)]
        k = shift + lean * s
        return up.layers(k, 0, behind=[L(arm, k - s, -SHOVE_GAP)], legs=legs)

    wind = [L(a.frame(WIND[0], d, WIND[1]), SHOVE_STEP * s // 2)]
    stand = [L(a.frame(*S))]
    fx, fy = fist_of(bt, *T, near)
    hit = (fx + shift, fy)
    return timed([(stand, SHOVE_T[0]), (wind, SHOVE_T[1]), (push(0), SHOVE_T[2], hit),
                  (push(1), SHOVE_T[3]), (wind, SHOVE_T[4]), (stand, SHOVE_T[5])])


def shove_vertical(a, d):
    """Facing the camera: the standing frame without its arms and two open palms (spellcast
    down 4's) pushed out in front of the chest, spread, the upper body leaning in a pixel.
    Away from the camera: the arms go forward, behind the body, and the hands (spellcast up
    5's) show past the shoulders. The way in and out is spellcast 2's hands together in
    front of the chest."""
    bt = a.bt
    S = (STAND[0], d, STAND[1])
    sp = parts(bt, *S)
    p = Pose(a, *S, erase=[rect_of(q) for q in sp[:2]], tag="upper-noarms")
    wind = [L(a.frame(WIND[0], d, WIND[1]))]
    stand = [L(a.frame(*S))]
    if d == "down":
        palms = []
        for i, (rect, (tx, ty)) in enumerate(PALM_RECTS):
            piece = a.hand(("palmleft", "palmright")[i], *PALMS, rect)
            palms.append(L(piece, tx - (rect[0] + rect[2]) // 2, ty - (rect[1] + rect[3]) // 2))
        push = lambda lean: p.layers(0, lean, top=palms)
        hit = (32, 38)
        k = 1
    else:
        hands = []
        m = cell_mask(f"body/bodies/{bt}", *RAISED)
        for side, (tx, ty) in UP_HANDS:
            rect = RAISED_HANDS[side]
            piece = a.hand(f"raised{side}", *RAISED, rect)
            sub = m[rect[1]:rect[3], rect[0]:rect[2]]
            ys, xs = np.where(sub)
            hx, hy = xs[ys <= ys.min() + 3].mean() + rect[0], ys.min() + rect[1] + 2
            hands.append(L(piece, int(round(tx - hx)), int(round(ty - hy))))
        push = lambda lean: p.layers(0, lean, behind=hands)
        hit = (32, 24)
        k = -1
    return timed([(stand, SHOVE_T[0]), (wind, SHOVE_T[1]), (push(k), SHOVE_T[2], hit),
                  (push(k), SHOVE_T[3]), (wind, SHOVE_T[4]), (stand, SHOVE_T[5])])


def shove(a):
    return {"up": shove_vertical(a, "up"), "left": shove_side(a, "left"), "down": shove_vertical(a, "down"),
            "right": shove_side(a, "right")}


# ----------------------------------------------------------------------------- baton
# From the side, LPC's slash frames with the baton in the swinging fist: (frame, a point the
# fist is nearest (facing right), how far the real fist is from the arm mask's end (the mask
# stops at row 33: a raised fist is above it), the baton's angle (degrees below forward),
# drawn behind the body, ms, the hit). The baton never leaves the fist: one baton per frame.
# LPC's slash swings up: played backwards, it comes down.
BATON_SIDE = [
    (2, (41, 47), (0, 0), 40, False, 100, False, None),      # ready: held low in front
    (5, (50, 33), (0, -2), -110, True, 120, False, None),    # cocked back behind the head
    (4, (52, 33), (0, -2), -55, False, 50, False, None),     # coming over
    (4, (52, 33), (0, -2), 25, False, 110, True, None),      # the hit: angled down, head high
    (3, (50, 45), (0, 0), 60, False, 100, False, None),      # following through
    (2, (41, 47), (0, 0), 40, False, 180, False, None),
]
# away from the camera, always in the right hand (the viewer's right): screen degrees
BATON_UP = [
    ("slash", 0, (43, 49), (0, 0), 95, 100, False),          # ready: hanging from the hand
    ("slash", 4, (50, 31), (0, 0), -100, 110, False),        # raised over the right shoulder
    ("slash", 3, (43, 33), (0, 0), -65, 120, True),          # the hit: the elbow and the baton's end over the shoulder
    ("slash", 2, (40, 34), (0, 0), 100, 100, False),         # following through, down in front
    ("slash", 0, (43, 49), (0, 0), 95, 180, False),
]
# facing the camera: raised beside the head, then brought down, the baton coming at the viewer
BATON_RAISED = ("spellcast", "down", 5)
BATON_RAISED_RECT = [8, 22, 25, 40]


def fist_near(part, point):
    """The fist of an arm part near a point: the part's pixel nearest to it and the pixels
    within 2.5 px of that one, averaged."""
    dn = np.hypot(part[:, 1] - point[0], part[:, 0] - point[1])
    y0, x0 = part[dn.argmin()]
    near = part[np.hypot(part[:, 1] - x0, part[:, 0] - y0) <= 2.5]
    y, x = near.mean(0)
    return int(round(x)), int(round(y))


def baton_layer(a, prop, G, ang, sx=1, alpha=None):
    _, pv = a.props[prop]
    layer = L(prop, G[0] - pv[0] + (1 if sx < 0 else 0), G[1] - pv[1], ang if sx > 0 else -ang, sx)
    if alpha is not None:
        layer["a"] = alpha
    return layer


def baton_tip(a, prop, G, screen):
    img, pv = a.props[prop]
    length = img.shape[1] - pv[0] - 1
    return (G[0] + length * math.cos(math.radians(screen)), G[1] + length * math.sin(math.radians(screen)))


def baton_side(a, d):
    bt = a.bt
    s = 1 if d == "right" else -1
    seq = []
    for f, near, off, ang, behind, t, hit, _ in BATON_SIDE:
        T = ("slash", d, f)
        pt = (near[0] if s > 0 else 63 - near[0], near[1])
        arm = nearest_part(parts(bt, *T), pt)
        fx, fy = fist_near(arm, pt)
        G = (fx + off[0] * s, fy + off[1])
        frame = a.frame(*T)
        bats = [baton_layer(a, "baton", G, ang, s)]
        if behind:
            layers = bats + [L(frame)]
        else:
            fist = a.cut("batonfist", "arms", *T, rects=[clamp([fx - 4, fy - 4, fx + 5, fy + 5])])
            layers = [L(frame)] + bats + [L(fist)]
        screen = ang if s > 0 else 180 - ang
        seq.append((layers, t, baton_tip(a, "baton", G, screen) if hit else None))
    return timed(seq)


def baton_up(a):
    bt = a.bt
    seq = []
    for anim, f, near, off, ang, t, hit in BATON_UP:
        T = (anim, "up", f)
        arm = nearest_part(parts(bt, *T), near)
        fx, fy = fist_near(arm, near)
        G = (fx + off[0], fy + off[1])
        # behind the body (the frame's own fist covers the grip)
        layers = [baton_layer(a, "baton", G, ang), L(a.frame(*T))]
        seq.append((layers, t, baton_tip(a, "baton", G, ang) if hit else None))
    return timed(seq)


def baton_down(a):
    """Facing the camera, both arms and shoulders drawn in every frame: ready, the
    standing frame with the baton hanging from the right hand (the viewer's left);
    raised, the standing frame's right arm swapped for spellcast down 5's raised arm, on
    its own shoulder (the same body), the short baton cocked behind the head; the hit,
    the standing frame a pixel towards the viewer with the arm brought down and the short
    baton coming at the viewer from the fist; following through, the whole baton swung
    down and in."""
    bt = a.bt
    d = "down"
    S = (STAND[0], d, STAND[1])
    sp = parts(bt, *S)
    right = min(sp[:2], key=lambda q: q[:, 1].mean())
    p = Pose(a, *S, erase=[rect_of(right)], tag="upper-noright")
    fx, fy = fist_of(bt, *S, right)
    fist = a.cut("batonfist", "arms", *S, rects=[[fx - 3, fy - 3, fx + 4, fy + 4]])
    stand = a.frame(*S)
    raised = a.hand("batonraised", *BATON_RAISED, BATON_RAISED_RECT)
    m = cell_mask(f"body/bodies/{bt}", *BATON_RAISED)
    r = BATON_RAISED_RECT
    sub = m[r[1]:r[3], r[0]:r[2]]
    ys, xs = np.where(sub)
    rg = (int(round(xs[ys <= ys.min() + 3].mean() + r[0])), int(ys.min() + r[1] + 2))

    def held(dy, prop, ang):
        return [L(stand, 0, dy), baton_layer(a, prop, (fx, fy + dy), ang), L(fist, 0, dy)]

    up = p.layers(0, 0, behind=[baton_layer(a, "baton_short", rg, -30)], front=[L(raised)])
    tip = baton_tip(a, "baton_short", (fx, fy + 1), 45)
    return timed([(held(0, "baton", 95), 100), (up, 110), (held(1, "baton_short", 45), 120, tip),
                  (held(0, "baton", 75), 110), (held(0, "baton", 95), 180)])


def baton(a):
    return {"up": baton_up(a), "left": baton_side(a, "left"), "down": baton_down(a), "right": baton_side(a, "right")}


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
    a = Author(bt, props)
    a.guards = {d: Guard(a, d) for d in DIRS}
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
    # a pose cuts all its parts; only the ones some frame draws are kept
    used = {l["p"] for act in actions.values() for seq in act["directions"].values() for fr in seq
            for l in fr["layers"]}
    return {"pieces": {n: r for n, r in a.pieces.items() if n in used}, "actions": actions}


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
                "notes": "Police baton (nightstick), side and foreshortened views, drawn for the extended melee actions.",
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
