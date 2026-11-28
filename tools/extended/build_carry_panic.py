#!/usr/bin/env python3
"""
Authoring tool for an urban game's carrying and panic actions, in the 4 directions,
made of drawings the standard sheet already has, plus one new prop (a shopping bag).

bag_walk    LPC's walk legs (frames 1-8) carrying a paper shopping bag in the right hand.
bag_idle    standing (LPC's idle) with the bag.
panic_run   LPC's run legs (frames 0-7) under a panicked upper body, arms up flailing.
cower       crouching with the hands over the head: a short drop, then a looping tremble.
hurt_walk   a wounded walk: slow, limping, one hand clutching the belly, bent forward.

Writes spritesheets/extended/carry_panic.png (the bag) and
sources/extended/definitions/carry_panic.json. Run from the repo root:
    python3 tools/extended/build_carry_panic.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, os, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (base cells, arm masks, head anchors, packing, JSON)
import build_fall as fall  # noqa: E402  (frame names, feet)
import build_gestures as gest  # noqa: E402  (the kneeling legs)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
OUT_JSON = os.path.join(DEF_DIR, "carry_panic.json")
OUT_PNG = os.path.join(SHEETS, "extended", "carry_panic.png")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
FILL = 6

# ----------------------------------------------------------------------------- prop art
PAL = {
    "K": (222, 180, 120),   # kraft paper, the folded rim (lit)
    "k": (196, 148, 90),    # kraft paper
    "d": (160, 114, 64),    # kraft paper in shade, the crease
    "G": (58, 122, 48),     # leek, dark green
    "g": (118, 178, 66),    # leek, light green
    "w": (232, 234, 212),   # leek, white
    "B": (196, 128, 52),    # baguette crust
    "b": (236, 190, 110),   # baguette, lit
}
OUTLINE = (40, 27, 18)
STRAP = (146, 102, 58)      # twisted paper handle: one pixel wide, not outlined

# seen from the side (its broad face), the front of the walker to the right: the handles
# meet in the fist (top centre, `h`), a leek at the back and a baguette at the front stick
# out of the top
SIDE = ["....h....",
        ".g.h.h...",
        "gG.h.h.b.",
        "wGh...hBb",
        "KKKKKKKKK",
        "kkkkkkkkd",
        "kkkkkkkkd",
        "kkkkkkkkd",
        "ddddddddd"]
# seen from the front or the back (its narrow side, with the gusset's crease): both handles
# edge-on in one line
FRONT = ["..h..",
         "g.h..",
         "gGh.b",
         "wGhBb",
         "KKKKK",
         "kkdkk",
         "kkdkk",
         "kkdkk",
         "ddddd"]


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


def bag_view(rows):
    """The bag outlined, then the handles drawn as one-pixel straps (not outlined, so they
    stay thin). Pivot: the top of the handles, which goes inside the fist."""
    img = outline(grid(rows))
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == "h":
                img[y + 1, x + 1] = (*STRAP, 255)
    top = rows[0].index("h")
    return img, (top + 1, 1)


def build_props():
    """{name: (rgba, pivot)}."""
    return {"shopping_bag_side": bag_view(SIDE), "shopping_bag_front": bag_view(FRONT)}


# ----------------------------------------------------------------------------- frames
SINGLE_ROW = {"hurt", "climb"}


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


def rect_of(part, pad=1, top=None, bottom=None):
    x0, y0 = int(part[:, 1].min()) - pad, int(part[:, 0].min()) - pad
    x1, y1 = int(part[:, 1].max()) + 1 + pad, int(part[:, 0].max()) + 1 + pad
    if top is not None: y0 = top
    if bottom is not None: y1 = bottom
    return [max(0, x0), max(0, y0), min(64, x1), min(64, y1)]


def arm_of(bt, anim, d, f, side):
    """One arm of the arm mask as (y, x) pixels, or None: "left"/"right" is the viewer's left /
    right (from the front and the back); "near" (from the side) is the arm drawn over the torso
    (the biggest part), "far" the one sticking out in front of it."""
    parts = guns.arm_parts(bt, anim, d, f)[:2]
    if side in ("left", "right"):
        by_x = sorted(parts, key=lambda p: p[:, 1].mean())
        return by_x[0] if side == "left" else by_x[-1]
    if side == "near":
        return parts[0]
    return parts[1] if len(parts) > 1 else None


def grip_of(bt, anim, d, f):
    """The right fist of a frame (`hand_info`): where the bag's handles go (the middle of the
    fist's bottom row) and the rect drawn again over them."""
    h = guns.hand_info(bt, anim, d, f)
    bx, by = h["bottom"]
    return (int(bx + 0.5), int(by)), guns.fist_rect(h["fist"])


class Author:
    def __init__(self, bt, props):
        self.bt = bt
        self.props = props
        self.pieces = {}
        # `frame` pieces of the other definitions: one name, one recipe
        self.shared = {}
        for name in sorted(os.listdir(DEF_DIR)):
            if not name.endswith(".json") or name == os.path.basename(OUT_JSON):
                continue
            doc = json.load(open(os.path.join(DEF_DIR, name)))
            for n, rec in doc["bodyTypes"].get(bt, {}).get("pieces", {}).items():
                if rec["kind"] == "frame":
                    self.shared.setdefault(n, rec)

    def frame(self, anim, d, f):
        """A whole standard frame: the recipe the other definitions gave it, or turning
        around the feet."""
        name = fall.frame_name(anim, d, f)
        if name in self.shared:
            self.pieces[name] = json.loads(json.dumps(self.shared[name]))
        else:
            self.pieces.setdefault(name, {"kind": "frame", "anim": fall.sheet_name(anim), "dir": d, "frame": f,
                                          "pivot": list(fall.feet(fall.base(self.bt, anim, d, f)))})
        return name

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.<tag>` (tags start with `bag-`,
        `panic-` or `wound-`: never the name of another definition's piece)."""
        name = f"{fall.frame_name(anim, d, f)}.{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name

    def prop(self, name, at, dx=0, dy=0):
        """A prop layer with its pivot on cell pixel `at`."""
        _, pv = self.props[name]
        return L(name, at[0] - pv[0] + dx, at[1] - pv[1] + dy)


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def timed(steps):
    return [{"t": t, "layers": layers} for layers, t in steps]


# ----------------------------------------------------------------------------- the bag
WALK = range(1, 9)
WALK_MS = 125            # LPC's own walk
# side views: the bag swings 1 px forward and back with the stride (screen x, + = forward)
SWAY = [0, 1, 1, 0, 0, -1, -1, 0]
# the arm that carries the bag: the right one. Facing right it is the near arm (the bag over
# the legs), facing left the far one (the bag behind the body); from the front the viewer's
# left, from the back the viewer's right
CARRY = {"down": "left", "up": "right"}


def bag_view_of(d):
    return "shopping_bag_side" if d in ("left", "right") else "shopping_bag_front"


def bag_walk(a):
    bt = a.bt
    out = {}
    for d in DIRS:
        S = ("walk", d, 0)
        hyS = guns.head_anchor(bt, *S)[1]
        grip, fistr = grip_of(bt, *S)
        s = 1 if d == "right" else -1
        view = bag_view_of(d)
        fist = None if d == "left" else a.cut("bag-fist", "arms", *S, rects=[fistr])
        seq = []
        dys = [guns.head_anchor(bt, "walk", d, f)[1] - hyS for f in WALK]
        for i, f in enumerate(WALK):
            T = ("walk", d, f)
            dy = dys[i]
            if d in ("left", "right"):
                bag = a.prop(view, grip, SWAY[i] * s, dy)
            else:
                # the bag lags the walk's dip by a frame
                bag = a.prop(view, grip, 0, max(dy, dys[i - 1]))
            head = lambda: a.cut("bag-head", "head", *T)  # noqa: E731
            headback = lambda: a.cut("bag-headback", "headback", *T, fill=FILL)  # noqa: E731
            if d == "right":
                # the standing torso with its hanging near arm on the walk's legs; the far
                # arm swings as LPC draws it (it shows in front of the body mid-stride)
                upper = a.cut("bag-upper", "upper", *S, cut=hyS + 30)
                gear = a.cut("bag-gear", "gear", *S, fill=FILL)
                gearback = a.cut("bag-gearback", "gearback", *S, fill=FILL)
                lower = a.cut("bag-lower", "lower", *T, cut=guns.head_anchor(bt, *T)[1] + 28)
                far = arm_of(bt, *T, "far")
                layers = [L(headback()), L(gearback, 0, dy)]
                if far is not None:
                    layers.append(L(a.cut("bag-fararm", "arms", *T, rects=[rect_of(far)])))
                layers += [L(lower), L(upper, 0, dy), L(gear, 0, dy), bag, L(fist, 0, dy), L(head())]
            elif d == "left":
                # LPC's walk, the near (left) arm swinging; the far arm carries the bag
                # behind the body: when LPC swings it out in front, it is taken out
                far = arm_of(bt, *T, "far")
                if far is None:
                    layers = [bag, L(a.frame(*T))]
                else:
                    body = a.cut("bag-body", "body", *T, erase=[rect_of(far)], fill=FILL)
                    gear = a.cut("bag-gear", "gear", *T, fill=FILL)
                    gearback = a.cut("bag-gearback", "gearback", *T, fill=FILL)
                    layers = [L(headback()), L(gearback), bag, L(body), L(gear), L(head())]
            else:
                side = CARRY[d]
                body = a.cut("bag-body", "body", *T, erase=[rect_of(arm_of(bt, *T, side), bottom=56)], fill=FILL)
                arm = a.cut("bag-arm", "arms", *S, rects=[rect_of(arm_of(bt, *S, side))])
                gear = a.cut("bag-gear", "gear", *T, fill=FILL)
                gearback = a.cut("bag-gearback", "gearback", *T, fill=FILL)
                layers = [L(headback()), L(gearback), L(body), L(gear), L(arm, 0, dy), bag, L(fist, 0, dy),
                          L(head())]
            seq.append({"t": WALK_MS, "layers": layers})
        out[d] = seq
    return out


IDLE = [(0, 500), (1, 250)]   # LPC's idle: frame 0 held, then its 1 px breath


def bag_idle(a):
    bt = a.bt
    out = {}
    for d in DIRS:
        seq = []
        for f, t in IDLE:
            T = ("idle", d, f)
            grip, fistr = grip_of(bt, *T)
            bag = a.prop(bag_view_of(d), grip)
            frame = L(a.frame(*T))
            if d == "left":
                layers = [bag, frame]
            else:
                layers = [frame, bag, L(a.cut("bag-fist", "arms", *T, rects=[fistr]))]
            seq.append({"t": t, "layers": layers})
        out[d] = seq
    return out


# ----------------------------------------------------------------------------- arms apart
EVERYWHERE = [[0, 0, 64, 64]]


def torso_cols(bt, anim, d, f, row=37):
    """The torso's columns [x0, x1) at the armpits: body pixels that are not arm."""
    body = cell_mask(f"body/bodies/{bt}", anim, d, f)
    arm = guns.arm_mask(bt, anim, d, f)
    xs = np.where(body[row] & ~arm[row])[0]
    return int(xs.min()), int(xs.max()) + 1


# the arms are cut off the torso above this row; the raised upper arm's underside below it
# goes with neither (turned with the arm it would stick out at the shoulder like a spike,
# left on the torso like a wing)
ARMPIT = 37


def underarm(bt, anim, d, f, xl, xr):
    """First row below the armpit where only the torso's outline is left of the raised arm's
    underside (at most a pixel of arm mask on each side of the torso)."""
    arm = guns.arm_mask(bt, anim, d, f)
    y = ARMPIT
    while y < 63 and (arm[y, :xl].sum() > 1 or arm[y, xr:].sum() > 1):
        y += 1
    return y


def raised(a, tag, anim, d, f, top=14):
    """A pose with both arms raised (spellcast 5) in pieces: the torso (no arms, no legs) and
    each arm (everything beside the torso above the armpit, sleeves too), pivoting at its
    shoulder. The underside of the arm below the armpit goes with neither. Returns
    (torso, left arm, right arm): `left`/`right` are the screen sides."""
    bt = a.bt
    xl, xr = torso_cols(bt, anim, d, f, ARMPIT)
    w = waist(bt, anim, d, f)
    under = underarm(bt, anim, d, f, xl, xr)
    torso = a.cut(f"{tag}-torso", "body", anim, d, f, erase=[[0, 0, 64, under]],
                  whole=[[0, 0, xl, under], [xr, 0, 64, under], [0, w, 64, 64]], fill=FILL)
    left = a.cut(f"{tag}-leftarm", "arms", anim, d, f, rects=[[0, 33, xl, ARMPIT]], whole=[[0, top, xl, ARMPIT]],
                 pivot=[xl, 33])
    right = a.cut(f"{tag}-rightarm", "arms", anim, d, f, rects=[[xr, 33, 64, ARMPIT]],
                  whole=[[xr, top, 64, ARMPIT]], pivot=[xr - 1, 33])
    return torso, left, right


# ----------------------------------------------------------------------------- panic run
RUN = range(0, 8)
RUN_MS = 100
# the arms flail: up by the head (spellcast 5), flung out (spellcast 4), up again...
FLAIL = [5, 5, 4, 4, 5, 5, 4, 4]
# an extra bounce at the top of each stride (run frames 3 and 7 are the highest)
BOUNCE = [0, 0, 0, -1, 0, 0, 0, -1]
HIPS = 3             # rows of the upright hips drawn over the run's legs


def panic_run(a):
    """LPC's run legs under an upright upper body with the arms up (spellcast 5 / 4), the
    run's own head and hair drawn upright on it."""
    bt = a.bt
    out = {}
    for d in DIRS:
        seq = []
        for i, f in enumerate(RUN):
            T = ("run", d, f)
            A = ("spellcast", d, FLAIL[i])
            hxT, hyT = guns.head_anchor(bt, *T)
            hxA, hyA = guns.head_anchor(bt, *A)
            dy = hyT - hyA + BOUNCE[i]
            hx = hxA - hxT
            # the upright hips cover the top of the run's (narrower when the legs turn)
            upper = a.cut("panic-upper", "upper", *A, cut=hyA + 30 + HIPS)
            gear = a.cut("panic-gear", "gear", *A, fill=FILL)
            gearback = a.cut("panic-gearback", "gearback", *A, fill=FILL)
            lower = a.cut("panic-lower", "lower", *T, cut=hyT + 28)
            head = a.cut("panic-head", "head", *T)
            headback = a.cut("panic-headback", "headback", *T, fill=FILL)
            layers = [L(headback, hx, BOUNCE[i]), L(gearback, 0, dy), L(lower), L(upper, 0, dy), L(gear, 0, dy),
                      L(head, hx, BOUNCE[i])]
            seq.append({"t": RUN_MS, "layers": layers})
        out[d] = seq
    return out


# ----------------------------------------------------------------------------- cower
class Prefixed:
    """The gestures' kneeling legs, cut under this definition's names."""

    def __init__(self, a, prefix):
        self.a, self.bt, self.prefix = a, a.bt, prefix

    def cut(self, tag, kind, anim, d, f, **kw):
        return self.a.cut(f"{self.prefix}-{tag}", kind, anim, d, f, **kw)


COWER_ARM = 65       # degrees the raised arms turn in around the shoulders: the hands on the head
COWER_DUCK = 3       # the head sinks between the shoulders
# from the side: the standing torso bends forward around the hips, the head with it, and the
# near arm (spellcast 5's, raised behind) turns over until its hand is on the back of the head;
# the far arm is hidden behind the head
SIDE_TILT = 12
SIDE_ARM = 85
SIDE_HEAD = 1        # ...the head a pixel further forward over the chest
HAIR_LIFT = 3        # long back hair rests on the legs instead of crossing the ground
BEND_HIPS = 3        # rows of hips a bent upper body keeps (they overlap the legs: no gap opens)
TREMBLE = [(0, 90), (1, 90)] * 3   # (x of the upper body, ms), looped


def turned(p, pivot, deg):
    """Point p turned `deg` degrees clockwise around `pivot` (screen coordinates)."""
    th = np.radians(deg)
    dx, dy = p[0] - pivot[0], p[1] - pivot[1]
    return (pivot[0] + dx * np.cos(th) - dy * np.sin(th), pivot[1] + dx * np.sin(th) + dy * np.cos(th))


def nape_of(bt, anim, d, f):
    """Where long back hair hangs from: the middle of the base head, NAPE rows above its
    bottom."""
    head = cell_mask(f"head/heads/human/{bt}", anim, d, f)
    ys, xs = np.where(head)
    return ((int(xs.min()) + int(xs.max()) + 1) / 2, int(ys.max()) - NAPE)


NAPE = 4


def cower_pose(a, d):
    """(layers behind the legs, kneeling legs, standing legs, upper body(x, u, tilt, duck),
    how far the upper body drops kneeling)."""
    bt = a.bt
    S = ("spellcast", d, 5)
    H = ("idle", d, 0)       # the head and hair of the standing frame: no spell wind in them
    sw = waist(bt, *S)
    if d in ("left", "right"):
        return side_cower(a, d)
    torso, left, right = raised(a, "panic", *S)
    head = a.cut("panic-head", "head", *H)
    headback = a.cut("panic-headback", "headback", *H, fill=FILL)
    gear = a.cut("panic-gear", "gear", *S, fill=FILL)
    gearback = a.cut("panic-gearback", "gearback", *S, fill=FILL)
    if d == "down":
        kw = waist(bt, "hurt", "down", 2)
        legs = [L(a.cut("panic-kneel", "body", "hurt", "down", 2, erase=EVERYWHERE,
                        whole=[[0, 0, 64, kw]] + gest.hands_on_floor(bt, "hurt", "down", 2, kw), fill=FILL))]
        behind, drop, lift = [], kw - sw, 0
    elif d == "up":
        kw = waist(bt, "sit", "up", 0)
        seat = a.cut("panic-kneel", "body", "sit", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, kw]], fill=FILL)
        soles = a.cut("panic-soles", "body", "idle", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, gest.SOLE_ROW]],
                      fill=FILL)
        legs, behind, drop, lift = [L(seat)], [L(soles, 0, gest.SOLE_DROP)], kw - sw, HAIR_LIFT
    # standing (the first frame): the standing frame's legs under the same upper body
    stand = [L(a.cut("panic-stand", "lower", *H, cut=guns.head_anchor(bt, *H)[1] + 28))]

    def upper(x, u, kneeling=True, duck=COWER_DUCK):
        """The upper body `u` px lower than standing, `x` px aside, the head `duck` px lower
        still: (layers behind the legs, layers in front of them)."""
        hu = u + (duck if kneeling else 0)
        hl = lift if kneeling else 0
        return ([L(headback, x, hu - hl), L(gearback, x, u)],
                [L(torso, x, u), L(gear, x, u), L(head, x, hu), L(left, x, u, COWER_ARM),
                 L(right, x, u, -COWER_ARM)])

    return behind, legs, stand, upper, drop


def side_cower(a, d):
    """From the side: the standing frame's torso (its arm taken out), bent forward around the
    hips with the head, and spellcast 5's near arm turned over the back of the head."""
    bt = a.bt
    s = 1 if d == "right" else -1
    S = ("spellcast", d, 5)
    H = ("idle", d, 0)
    iw = waist(bt, *H)
    near = arm_of(bt, *H, "near")
    # the torso bends around the back of its waist: the back stays on the hips (no gap opens
    # there) and the belly comes down over the thighs
    body = cell_mask(f"body/bodies/{bt}", *H) & ~guns.arm_mask(bt, *H)
    xs = np.where(body[iw - 1])[0]
    hip = [int(xs.min()) if s > 0 else int(xs.max()) + 1, iw]
    # the arm hangs at the back of the torso: without it the torso is whole (no fill: it would
    # smear the edge)
    torso = a.cut("panic-torso", "body", *H, erase=[rect_of(near)], whole=[[0, iw, 64, 64]], pivot=hip)
    head = a.cut("panic-head", "head", *H, pivot=hip)
    gear = a.cut("panic-gear", "gear", *H, fill=FILL, pivot=hip)
    gearback = a.cut("panic-gearback", "gearback", *H, fill=FILL, pivot=hip)
    headback = a.cut("panic-headback", "headback", *H, fill=FILL)
    nape = nape_of(bt, *H)
    # spellcast 5's arm raised behind the back, pivoting at its shoulder
    xl, xr = torso_cols(bt, *S, ARMPIT)
    if s > 0:
        shoulder = [xl, 33]
        arm = a.cut("panic-neararm", "arms", *S, rects=[[0, 33, xl, ARMPIT]], whole=[[0, 14, xl, ARMPIT]], pivot=shoulder)
    else:
        shoulder = [xr - 1, 33]
        arm = a.cut("panic-neararm", "arms", *S, rects=[[xr, 33, 64, ARMPIT]], whole=[[xr, 14, 64, ARMPIT]],
                    pivot=shoulder)
    legs, behind, kdrop = gest.side_kneel(Prefixed(a, "panic"), d)
    drop = kdrop + waist(bt, *S) - iw      # side_kneel's drop is for spellcast 5's waist
    stand = [L(a.cut("panic-stand", "lower", *H, cut=guns.head_anchor(bt, *H)[1] + 28))]

    def upper(x, u, kneeling=True, duck=COWER_DUCK):
        tilt = SIDE_TILT * s if kneeling else 0
        duck = duck if kneeling else 0
        hx = x + (SIDE_HEAD * s if kneeling else 0)
        # the arm's shoulder goes where the bent torso takes it
        sx, sy = turned(shoulder, hip, tilt)
        ax, ay = round(sx - shoulder[0]), round(sy - shoulder[1])
        # long back hair goes with the bent head's nape but hangs straight down, a little higher
        nx, ny = turned(nape, hip, tilt)
        hbx, hby = round(nx - nape[0]), round(ny - nape[1]) - (HAIR_LIFT if kneeling else 0)
        return ([L(headback, hx + hbx, u + duck + hby), L(gearback, x, u, tilt)],
                [L(torso, x, u, tilt), L(gear, x, u, tilt), L(head, hx, u + duck, tilt),
                 L(arm, x + ax, u + ay, (SIDE_ARM * s) if kneeling else (SIDE_ARM - SIDE_TILT) * s)])

    return behind, legs, stand, upper, drop


LANDING_DUCK = 1     # landing on the knees the head has only begun to sink


def cower(a):
    """Down on the knees with the hands over the head: the hands go to the head standing, the
    body drops onto the knees, the head sinks between the shoulders, then the upper body
    trembles a pixel (looped)."""
    out = {}
    for d in DIRS:
        behind, legs, stand, upper, drop = cower_pose(a, d)
        b, f = upper(0, 0, kneeling=False)
        steps = [(b + stand + f, 110)]
        b, f = upper(0, drop, duck=LANDING_DUCK)
        steps.append((b + behind + legs + f, 80))
        for x, t in TREMBLE:
            b, f = upper(x, drop)
            steps.append((b + behind + legs + f, t))
        out[d] = timed(steps)
        out[d][0]["events"] = ["cower"]
        out[d][2]["events"] = ["hold"]
    return out


# ----------------------------------------------------------------------------- wounded walk
# slow and limping: the step onto the good leg is held, the one onto the hurt leg is quick and
# the body sinks a pixel more on it
WOUND_T = [170, 170, 170, 240, 110, 110, 110, 130]
WOUND_DIP = [0, 0, 0, 0, 0, 1, 1, 0]
WOUND_TILT = 8       # degrees the upper body bends forward, from the side
WOUND_HAND = {"down": "left", "up": "right"}   # the right hand clutches the belly


def eyes(bt, anim, d, f):
    """Rect of the eyes in a frame (as the phone's look down): the neutral expression patch
    without the brows and the lid above them."""
    x0, y0, x1, y1 = fall.eye_band(bt, anim, d, f)
    return [x0, y0 + fall.BROWS + 3, x1, y1]


def hurt_walk(a):
    bt = a.bt
    out = {}
    for d in DIRS:
        C = ("spellcast", d, 2)     # the hands on the belly
        hxC, hyC = guns.head_anchor(bt, *C)
        seq = []
        for i, f in enumerate(WALK):
            T = ("walk", d, f)
            hxT, hyT = guns.head_anchor(bt, *T)
            dy = hyT - hyC + WOUND_DIP[i]
            if d in ("left", "right"):
                s = 1 if d == "right" else -1
                w = waist(bt, *C)
                xs = np.where(cell_mask(pants_path(bt), *C)[w])[0]
                hip = [int(xs.min() + xs.max() + 1) // 2, w]
                upper = a.cut("wound-upper", "upper", *C, cut=hyC + 30 + BEND_HIPS, pivot=hip)
                head = a.cut("wound-head", "head", *C, pivot=hip)
                headback = a.cut("wound-headback", "headback", *C, fill=FILL)
                gear = a.cut("wound-gear", "gear", *C, fill=FILL, pivot=hip)
                gearback = a.cut("wound-gearback", "gearback", *C, fill=FILL, pivot=hip)
                lower = a.cut("wound-lower", "lower", *T, cut=hyT + 28)
                r = WOUND_TILT * s
                # long back hair goes with the bent head's nape but hangs straight down
                nape = nape_of(bt, *C)
                nx, ny = turned(nape, hip, r)
                hang = (round(nx - nape[0]), round(ny - nape[1]))
                layers = [L(headback, hang[0], dy + hang[1]), L(gearback, 0, dy, r), L(lower), L(upper, 0, dy, r),
                          L(gear, 0, dy, r), L(head, 0, dy, r)]
            else:
                # the walk's legs, and its upper body with the clutching arm taken out: the
                # upper body sinks on the hurt leg, the legs stay on the ground
                side = WOUND_HAND[d]
                dip = WOUND_DIP[i]
                lower = a.cut("wound-lower", "lower", *T, cut=hyT + 28)
                upper = a.cut("wound-upper", "upper", *T, cut=hyT + 30,
                              erase=[rect_of(arm_of(bt, *T, side), bottom=56)], fill=FILL)
                arm = a.cut("wound-arm", "arms", *C, rects=[rect_of(arm_of(bt, *C, side))])
                headback = a.cut("wound-headback", "headback", *T, fill=FILL)
                gear = a.cut("wound-gear", "gear", *T, fill=FILL)
                gearback = a.cut("wound-gearback", "gearback", *T, fill=FILL)
                # bent forward: the head a pixel lower on the shoulders; facing the camera it
                # looks down too (the eyes a pixel lower)
                if d == "down":
                    heads = [a.cut("wound-face", "face", *T, shift={"rect": eyes(bt, *T), "dy": 1}),
                             a.cut("wound-hair", "hair", *T)]
                else:
                    heads = [a.cut("wound-head", "head", *T)]
                layers = ([L(headback, 0, 1 + dip), L(gearback, 0, dip), L(lower), L(upper, 0, dip), L(gear, 0, dip),
                           L(arm, 0, dy)] + [L(h, 0, 1 + dip) for h in heads])
            seq.append({"t": WOUND_T[i], "layers": layers})
        out[d] = seq
    return out


ACTIONS = [
    ("bag_walk", "Carrying a bag", True),
    ("bag_idle", "Standing with a bag", True),
    ("panic_run", "Running in panic", True),
    ("cower", "Cowering", True),
    ("hurt_walk", "Wounded walk", True),
]


def build(bt, props):
    a = Author(bt, props)
    dirs = {"bag_walk": bag_walk(a), "bag_idle": bag_idle(a), "panic_run": panic_run(a), "cower": cower(a),
            "hurt_walk": hurt_walk(a)}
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
        "id": "carry_panic",
        "generatedBy": "tools/extended/build_carry_panic.py",
        "props": {
            "image": "extended/carry_panic.png",
            "pieces": {n: {"rect": list(rects[n]), "pivot": list(props[n][1])} for n in props},
            "credits": [{
                "file": "extended/carry_panic",
                "notes": "Paper shopping bag with a leek and a baguette (side and front views) drawn for the "
                         "extended actions.",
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
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_PNG} ({atlas.shape[1]}x{atlas.shape[0]}) and {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
