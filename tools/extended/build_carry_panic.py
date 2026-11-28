#!/usr/bin/env python3
"""
Authoring tool for an urban game's carrying and panic actions, in the 4 directions,
made of drawings the standard sheet already has, plus one new prop (a shopping bag).

bag_walk    LPC's walk legs (frames 1-8) carrying a paper shopping bag in the right hand.
bag_idle    standing (LPC's idle) with the bag.
panic_run   LPC's run legs (frames 0-7) under a panicked upper body, the arms flailing.
cower       crouching with the hands over the head: the way down plays once, then a 1 px
            tremble loops (`loopFrom`).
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
import build_gestures as gest  # noqa: E402  (the kneeling legs, loop_from)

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
# meet in the fist (`h` on the second row, the pivot); a leek leans out of the back and a
# baguette out of the front, both well above the rim
SIDE = ["g.........b",
        ".g...h...b.",
        ".gG.h.h.b..",
        "..wh...hB..",
        ".KKKKKKKKK.",
        ".kkkkkkkkd.",
        ".kkkkkkkkd.",
        ".ddddddddd."]
# seen from the front or the back (its narrow side, with the gusset's crease): both handles
# edge-on in one line
FRONT = ["g.....b",
         ".g.h.b.",
         "..gh.b.",
         "..whB..",
         ".KKKKK.",
         ".kkdkk.",
         ".kkdkk.",
         ".ddddd."]
RIM = 4                     # the rows from the rim down swing; the handles stay in the fist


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


def bag_view(rows, swing=0):
    """The bag outlined, then the handles drawn as one-pixel straps (not outlined, so they
    stay thin). `swing` moves the rows from the rim down that many pixels sideways (the bag
    swinging under the still handles). Pivot: the top of the handles, inside the fist."""
    pad = [r.replace("h", ".") for r in rows]
    pad = ["." + r + "." if y < RIM else ("." * (1 + swing) + r + "." * (1 - swing)) for y, r in enumerate(pad)]
    img = outline(grid(pad))
    apex = None
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch == "h":
                img[y + 1, x + 2] = (*STRAP, 255)
                if apex is None:
                    apex = (x + 2, y + 1)
    return img, apex


SWINGS = {"": 0, "_l": -1, "_r": 1}


def build_props():
    """{name: (rgba, pivot)}: each view still, and swung a pixel left (`_l`) and right (`_r`)."""
    props = {}
    for view, rows in (("side", SIDE), ("front", FRONT)):
        for suffix, swing in SWINGS.items():
            props[f"shopping_bag_{view}{suffix}"] = bag_view(rows, swing)
    return props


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


def chin(bt, anim, d, f):
    """Bottom row of the base head."""
    return int(np.where(cell_mask(f"head/heads/human/{bt}", anim, d, f))[0].max())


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

    def prop(self, name, at, dx=0, dy=0, sx=1):
        """A prop layer with its pivot on cell pixel `at` (mirrored around it when sx < 0)."""
        _, pv = self.props[name]
        return L(name, at[0] - pv[0] + dx + (1 if sx < 0 else 0), at[1] - pv[1] + dy, 0, sx)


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
# the bag swings under the still handles with the stride: from the side forward (+1) and back
# (-1), from the front and the back a pixel outwards
SWAY = [0, 1, 1, 0, 0, -1, -1, 0]
SWAY_FRONT = [0, 1, 1, 0, 0, 1, 1, 0]
# the arm that carries the bag: the right one. Facing right it is the near arm (the bag over
# the legs), facing left the far one (the bag behind the body); from the front the viewer's
# left, from the back the viewer's right
CARRY = {"down": "left", "up": "right"}
OUT = {"down": -1, "up": 1}     # ...a pixel outwards there, clear of the foot
FAR_FORWARD = 3          # facing left the far hand hangs a little forward of the near one, so
                         # the near hand swinging back passes over the bag's back, not its handles
HIP_ROWS = (27, 36)      # facing right: rows (from the head's top) of the standing hips drawn
                         # under the walk's legs, where the walk's swinging arm left holes


def bag_view_of(d, swing=0):
    """The bag's prop for direction d, swung `swing` px (screen x for the front view, forward
    for the side view: the side view is mirrored facing left)."""
    if d in ("left", "right"):
        return "shopping_bag_side" + {0: "", 1: "_r", -1: "_l"}[swing]
    return "shopping_bag_front" + {0: "", 1: "_r", -1: "_l"}[swing]


def bag_layer(a, d, grip, i_sway, dy=0, dx=0):
    s = 1 if d == "right" else -1
    if d in ("left", "right"):
        return a.prop(bag_view_of(d, i_sway), grip, dx, dy, s)
    return a.prop(bag_view_of(d, i_sway * OUT[d]), grip, OUT[d] + dx, dy)


def bag_walk(a):
    bt = a.bt
    out = {}
    for d in DIRS:
        S = ("walk", d, 0)
        hyS = guns.head_anchor(bt, *S)[1]
        grip, fistr = grip_of(bt, *S)
        s = 1 if d == "right" else -1
        fist = None if d == "left" else a.cut("bag-fist", "arms", *S, rects=[fistr])
        seq = []
        dys = [guns.head_anchor(bt, "walk", d, f)[1] - hyS for f in WALK]
        for i, f in enumerate(WALK):
            T = ("walk", d, f)
            dy = dys[i]
            # the handles stay in the fist (they bob with it); the bag under them swings
            sway = SWAY[i] if d in ("left", "right") else SWAY_FRONT[i]
            bag = bag_layer(a, d, grip, sway, dy, FAR_FORWARD * s if d == "left" else 0)
            head = lambda: a.cut("bag-head", "head", *T)  # noqa: E731
            headback = lambda: a.cut("bag-headback", "headback", *T, fill=FILL)  # noqa: E731
            if d == "right":
                # the standing torso with its hanging near arm on the walk's legs; the far
                # arm swings as LPC draws it (it shows in front of the body mid-stride). The
                # walk's own near arm swings over the hip: taken out of its legs, it leaves
                # holes, closed by the standing frame's hips drawn under them
                upper = a.cut("bag-upper", "upper", *S, cut=hyS + 30)
                gear = a.cut("bag-gear", "gear", *S, fill=FILL)
                gearback = a.cut("bag-gearback", "gearback", *S, fill=FILL)
                hips = a.cut("bag-hips", "body", *S, erase=EVERYWHERE,
                             whole=[[0, 0, 64, hyS + HIP_ROWS[0]], [0, hyS + HIP_ROWS[1], 64, 64]], fill=FILL)
                lower = a.cut("bag-lower", "lower", *T, cut=guns.head_anchor(bt, *T)[1] + 28)
                far = arm_of(bt, *T, "far")
                layers = [L(headback()), L(gearback, 0, dy)]
                if far is not None:
                    layers.append(L(a.cut("bag-fararm", "arms", *T, rects=[rect_of(far)])))
                layers += [L(hips, 0, dy), L(lower), L(upper, 0, dy), L(gear, 0, dy), bag, L(fist, 0, dy),
                           L(head())]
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


# standing: LPC's idle (frame 0; frame 1 is its 1 px breath), (frame, ms, sway): the bag
# rises and sinks with the fist, and swings a pixel as the breath settles
IDLE = [(0, 450, 0), (1, 300, 0), (1, 300, 1), (0, 300, 0)]


def bag_idle(a):
    bt = a.bt
    out = {}
    for d in DIRS:
        seq = []
        g0, _ = grip_of(bt, "idle", d, 0)
        s = 1 if d == "right" else -1
        for f, t, sway in IDLE:
            T = ("idle", d, f)
            grip, fistr = grip_of(bt, *T)
            # straight up and down with the fist: its column from frame 0
            bag = bag_layer(a, d, (g0[0], grip[1]), sway, 0, FAR_FORWARD * s if d == "left" else 0)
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
# the arms are cut off the torso above this row; the raised upper arm's underside below it
# goes with neither (turned with the arm it would stick out at the shoulder like a spike,
# left on the torso like a wing)
ARMPIT = 37


def torso_cols(bt, anim, d, f, row=37):
    """The torso's columns [x0, x1) at the armpits: body pixels that are not arm."""
    body = cell_mask(f"body/bodies/{bt}", anim, d, f)
    arm = guns.arm_mask(bt, anim, d, f)
    xs = np.where(body[row] & ~arm[row])[0]
    return int(xs.min()), int(xs.max()) + 1


def underarm(bt, anim, d, f, xl, xr):
    """First row below the armpit where only the torso's outline is left of the raised arm's
    underside (at most a pixel of arm mask on each side of the torso)."""
    arm = guns.arm_mask(bt, anim, d, f)
    y = ARMPIT
    while y < 63 and (arm[y, :xl].sum() > 1 or arm[y, xr:].sum() > 1):
        y += 1
    return y


def raised_torso(a, tag, anim, d, f, bottom=None, name="torso"):
    """The torso of a pose with both arms raised (spellcast 5): no arms, no legs (rows from
    `bottom`, the waist by default), without the arms' underside below the armpits."""
    bt = a.bt
    xl, xr = torso_cols(bt, anim, d, f, ARMPIT)
    under = underarm(bt, anim, d, f, xl, xr)
    bottom = waist(bt, anim, d, f) if bottom is None else bottom
    return a.cut(f"{tag}-{name}", "body", anim, d, f, erase=[[0, 0, 64, under]],
                 whole=[[0, 0, xl, under], [xr, 0, 64, under], [0, bottom, 64, 64]], fill=FILL)


TURNED_ROOT = 34     # a turned arm keeps no more of its root than this row: below the pivot
                     # the sleeve's cut end would turn outwards, a raw edge beside the neck


def arm_piece(a, tag, anim, d, f, side, whole_arm=False, top=10):
    """One arm beside the torso (`left` / `right` on screen), sleeves too, pivoting at its
    shoulder: down to its root (to be turned), or with its underside (`whole_arm`, drawn as
    LPC drew it)."""
    xl, xr = torso_cols(a.bt, anim, d, f, ARMPIT)
    bottom, wbottom = (64, ARMPIT) if whole_arm else (TURNED_ROOT, TURNED_ROOT)
    if side == "left":
        rects, whole, pivot = [[0, 33, xl, bottom]], [[0, top, xl, wbottom]], [xl, 33]
    else:
        rects, whole, pivot = [[xr, 33, 64, bottom]], [[xr, top, 64, wbottom]], [xr - 1, 33]
    return a.cut(f"{tag}-{side}arm{'' if whole_arm else 'top'}", "arms", anim, d, f, rects=rects, whole=whole,
                 pivot=pivot)


# ----------------------------------------------------------------------------- panic run
RUN = range(0, 8)
RUN_MS = 100
# from the side the arms flail: up by the head (spellcast 5), flung out (spellcast 4)...
FLAIL = [5, 5, 4, 4, 5, 5, 4, 4]
# ...from the front and the back they go against each other: one hand slaps onto the head
# (spellcast 5's arm turned a quarter turn over it) while the other flails up and out, then
# the other way round; (left arm, right arm) degrees turned in, 45 the frame between
FLAIL_FRONT = [90, 45, 0, 0, 0, 45, 90, 90]
# the run's own rise peaks on frames 3 and 7: eased in a pixel on the frames before
BOUNCE = [0, 0, -1, 0, 0, 0, -1, 0]
HIPS = 3             # rows of the upright hips drawn over the run's legs
TAIL_LIFT = {"down": 10, "up": 10, "left": 14, "right": 14}   # long back hair below the chin
                     # is drawn this much higher, so it does not stream down to the feet


def flail_arm(a, S, side, deg, dy):
    """A layer of spellcast 5's arm turned `deg` in (0: as drawn, with its underside)."""
    if deg == 0:
        return L(arm_piece(a, "panic", *S, side, whole_arm=True), 0, dy)
    return L(arm_piece(a, "panic", *S, side), 0, dy, deg if side == "left" else -deg)


def hair_tail(a, tag, T, lift):
    """Long back hair in two: down to the chin, and the tail below it drawn `lift` px higher
    (under the rest of the hair and the body), so it ends higher with its own tip."""
    c = chin(a.bt, *T) + 1
    top = a.cut(f"{tag}-hairtop", "headback", *T, erase=[[0, c, 64, 64]], fill=FILL)
    tail = a.cut(f"{tag}-hairtail", "headback", *T, erase=[[0, 0, 64, c]], fill=FILL)
    return lambda x, y: [L(tail, x, y - lift), L(top, x, y)]


def panic_run(a):
    """LPC's run legs under an upright upper body, the arms flailing; the run's own head and
    hair drawn upright on it."""
    bt = a.bt
    out = {}
    for d in DIRS:
        seq = []
        for i, f in enumerate(RUN):
            T = ("run", d, f)
            side = d in ("left", "right")
            A = ("spellcast", d, FLAIL[i] if side else 5)
            hxT, hyT = guns.head_anchor(bt, *T)
            hxA, hyA = guns.head_anchor(bt, *A)
            dy = hyT - hyA + BOUNCE[i]
            hx = hxA - hxT
            gear = a.cut("panic-gear", "gear", *A, fill=FILL)
            gearback = a.cut("panic-gearback", "gearback", *A, fill=FILL)
            lower = a.cut("panic-lower", "lower", *T, cut=hyT + 28)
            head = a.cut("panic-head", "head", *T)
            hair = hair_tail(a, "panic", T, TAIL_LIFT[d])
            if side:
                # the upright hips cover the top of the run's (narrower when the legs turn); the
                # far arm is left out: LPC draws its hand as a dark blob in front of the face
                s = 1 if d == "right" else -1
                xl, xr = torso_cols(bt, *A, ARMPIT)
                front = [xr, 10, 64, ARMPIT] if s > 0 else [0, 10, xl, ARMPIT]
                far = arm_of(bt, *A, "far")
                erase = [rect_of(far)] if far is not None else []
                upper = a.cut("panic-upper", "body", *A, erase=erase, whole=[front, [0, hyA + 30 + HIPS, 64, 64]],
                              fill=FILL)
                arms = []
            else:
                # the upright hips cover the top of the run's legs, as from the side
                upper = raised_torso(a, "panic", *A, bottom=hyA + 30 + HIPS, name="runtorso")
                arms = [flail_arm(a, A, "left", FLAIL_FRONT[i], dy),
                        flail_arm(a, A, "right", FLAIL_FRONT[(i + 4) % 8], dy)]
            # the arms over the head: a hand slapped onto it shows
            layers = (hair(hx, BOUNCE[i]) + [L(gearback, 0, dy), L(lower), L(upper, 0, dy), L(gear, 0, dy),
                                             L(head, hx, BOUNCE[i])] + arms)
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


COWER_ARM = 90       # the raised arms turn a quarter turn in around the shoulders (exact, so
                     # their outlines stay whole): the forearms cross over the top of the head
COWER_DUCK = 3       # the head sinks between the shoulders
FRONT_SINK = 2       # facing the camera the kneeling legs are foreshortened: the torso sinks
                     # this much more into their hips, hunched
LANDING_DUCK = 1     # landing on the knees the head has only begun to sink
# from the side: the standing torso bends forward around the back of its waist, the head with
# it, and the near arm (spellcast 5's, raised behind) turns a quarter turn over the head; the
# far arm is hidden behind the head
SIDE_TILT = 12
CROUCH_TILT = 6
SIDE_ARM = 90
SIDE_HEAD = 1        # ...the head a pixel further forward over the chest
HAIR_LIFT = 3        # long back hair rests on the legs instead of crossing the ground
HANG_LIFT = 9        # from behind, long hair below the neck (in the head layer) is drawn this
                     # much higher kneeling, so it ends above the soles with its own tip
STRANDS = 6          # from the side, kneeling, hair hanging more than this below the chin goes
BEND_HIPS = 3        # rows of hips a bent upper body keeps (they overlap the legs: no gap opens)
TREMBLE = [(0, 90), (1, 90)] * 3   # (x of the upper body, ms), looped
# the way down: standing with the arms flung out (spellcast 4), crouching with the hands up
# by the head (spellcast 5, the jump's crouch), landing on the knees with the arms over the
# head; then the head sinks (the loop starts there)
INTRO_T = [100, 90, 80]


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


def cower_front(a, d):
    """Facing the camera or away from it: [(layers, ms)] of the way down, and the held pose
    as a function of the upper body's x."""
    bt = a.bt
    S, F, H, J = ("spellcast", d, 5), ("spellcast", d, 4), ("idle", d, 0), ("jump", d, 1)
    sw = waist(bt, *S)
    torso = raised_torso(a, "panic", *S)
    up = {s: arm_piece(a, "panic", *S, s, whole_arm=True) for s in ("left", "right")}
    over = {s: arm_piece(a, "panic", *S, s) for s in ("left", "right")}
    out4 = {s: arm_piece(a, "panic", *F, s, whole_arm=True) for s in ("left", "right")}
    head = a.cut("panic-head", "head", *H)
    headback = a.cut("panic-headback", "headback", *H, fill=FILL)
    gear = a.cut("panic-gear", "gear", *S, fill=FILL)
    gearback = a.cut("panic-gearback", "gearback", *S, fill=FILL)
    stand = [L(a.cut("panic-stand", "lower", *H, cut=guns.head_anchor(bt, *H)[1] + 28))]
    crouch = [L(a.cut("panic-crouch", "lower", *J, cut=guns.head_anchor(bt, *J)[1] + 28))]
    cdy = guns.head_anchor(bt, *J)[1] - guns.head_anchor(bt, *H)[1]
    if d == "down":
        kw = waist(bt, "hurt", "down", 2)
        legs = [L(a.cut("panic-kneel", "body", "hurt", "down", 2, erase=EVERYWHERE,
                        whole=[[0, 0, 64, kw]] + gest.hands_on_floor(bt, "hurt", "down", 2, kw), fill=FILL))]
        # hunched over the knees: the torso sinks a little into the kneeling hips
        behind, drop, lift = [], kw - sw + FRONT_SINK, 0
        heads = lambda x, y: [L(head, x, y)]  # noqa: E731
    else:
        kw = waist(bt, "sit", "up", 0)
        seat = a.cut("panic-kneel", "body", "sit", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, kw]], fill=FILL)
        soles = a.cut("panic-soles", "body", "idle", "up", 0, erase=EVERYWHERE, whole=[[0, 0, 64, gest.SOLE_ROW]],
                      fill=FILL)
        legs, behind, drop, lift = [L(seat)], [L(soles, 0, gest.SOLE_DROP)], kw - sw, HAIR_LIFT
        # from behind long hair is in the head layer, over the back: below the neck it is
        # drawn higher, under the rest of the head
        neck = chin(bt, *H) + 1
        hang = a.cut("panic-hang", "head", *H, erase=[[0, 0, 64, neck]])
        crown = a.cut("panic-crown", "head", *H, erase=[[0, neck, 64, 64]])
        heads = lambda x, y: [L(hang, x, y - HANG_LIFT), L(crown, x, y)]  # noqa: E731

    # facing the camera long back hair would run off the bottom of the cell kneeling: below
    # the chin it is drawn higher, under the rest of it
    tail = hair_tail(a, "panic", H, HANG_LIFT) if d == "down" else None

    def pose(x, u, duck, arms, kneeling=True):
        hu = u + duck
        if kneeling and tail:
            back = tail(x, hu) + [L(gearback, x, u)]
        else:
            back = [L(headback, x, hu - (lift if kneeling else 0)), L(gearback, x, u)]
        front = [L(torso, x, u), L(gear, x, u)]
        hs = heads(x, hu) if kneeling else [L(head, x, hu)]
        if arms == "over":
            return back, front + hs + [L(over["left"], x, u, COWER_ARM), L(over["right"], x, u, -COWER_ARM)]
        return back, front + [L(arms[s], x, u) for s in ("left", "right")] + hs

    intro = []
    b, f = pose(0, 0, 0, out4, kneeling=False)
    intro.append(b + stand + f)
    b, f = pose(0, cdy, 0, up, kneeling=False)
    intro.append(b + crouch + f)
    b, f = pose(0, drop, LANDING_DUCK, "over")
    intro.append(b + behind + legs + f)

    def held(x):
        b, f = pose(x, drop, COWER_DUCK, "over")
        return b + behind + legs + f

    return intro, held


def side_cower(a, d):
    """From the side: the standing frame's torso (its arm taken out), bent forward around the
    back of its waist with the head, and spellcast 5's near arm turned over the head."""
    bt = a.bt
    s = 1 if d == "right" else -1
    S, F, H, J = ("spellcast", d, 5), ("spellcast", d, 4), ("idle", d, 0), ("jump", d, 1)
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
    # kneeling, hunched, long front strands would hang to the floor: they end below the chin
    headk = a.cut("panic-headk", "head", *H, erase=[[0, chin(bt, *H) + STRANDS, 64, 64]], pivot=hip)
    gear = a.cut("panic-gear", "gear", *H, fill=FILL, pivot=hip)
    gearback = a.cut("panic-gearback", "gearback", *H, fill=FILL, pivot=hip)
    headback = a.cut("panic-headback", "headback", *H, fill=FILL)
    nape = nape_of(bt, *H)
    # the near arms: spellcast 5's raised behind the back (turned over the head kneeling) and
    # spellcast 4's flung back, both pivoting at the shoulder
    xl, xr = torso_cols(bt, *S, ARMPIT)
    shoulder = [xl, 33] if s > 0 else [xr - 1, 33]
    arm = arm_piece(a, "panic", *S, "left" if s > 0 else "right")
    arm_up = arm_piece(a, "panic", *S, "left" if s > 0 else "right", whole_arm=True)
    arm_out = arm_piece(a, "panic", *F, "left" if s > 0 else "right", whole_arm=True)
    legs, behind, kdrop = gest.side_kneel(Prefixed(a, "panic"), d)
    drop = kdrop + waist(bt, *S) - iw      # side_kneel's drop is for spellcast 5's waist
    stand = [L(a.cut("panic-stand", "lower", *H, cut=guns.head_anchor(bt, *H)[1] + 28))]
    crouch = [L(a.cut("panic-crouch", "lower", *J, cut=guns.head_anchor(bt, *J)[1] + 28))]
    # the crouch: the jump leans forward, the torso goes onto its hips, as low as its head
    jbody = cell_mask(f"body/bodies/{bt}", *J) & ~guns.arm_mask(bt, *J)
    jxs = np.where(jbody[waist(bt, *J) - 1])[0]
    cdx = (int(jxs.min()) if s > 0 else int(jxs.max()) + 1) - hip[0]
    cdy = guns.head_anchor(bt, *J)[1] - guns.head_anchor(bt, *H)[1]

    def pose(x, u, tilt, duck, arm_layer, hd, lift):
        hx = x + (SIDE_HEAD * s if tilt == SIDE_TILT * s else 0)
        sx_, sy_ = turned(shoulder, hip, tilt)
        ax, ay = round(sx_ - shoulder[0]), round(sy_ - shoulder[1])
        # long back hair goes with the bent head's nape but hangs straight down
        nx, ny = turned(nape, hip, tilt)
        hbx, hby = round(nx - nape[0]), round(ny - nape[1]) - lift
        a_name, a_r = arm_layer
        return ([L(headback, hx + hbx, u + duck + hby), L(gearback, x, u, tilt)],
                [L(torso, x, u, tilt), L(gear, x, u, tilt), L(hd, hx, u + duck, tilt),
                 L(a_name, x + ax, u + ay, a_r)])

    intro = []
    b, f = pose(0, 0, 0, 0, (arm_out, 0), head, 0)
    intro.append(b + stand + f)
    b, f = pose(cdx, cdy, CROUCH_TILT * s, 0, (arm_up, 0), head, 0)
    intro.append(b + crouch + f)
    b, f = pose(0, drop, SIDE_TILT * s, LANDING_DUCK, (arm, SIDE_ARM * s), headk, HAIR_LIFT)
    intro.append(b + behind + legs + f)

    def held(x):
        b, f = pose(x, drop, SIDE_TILT * s, COWER_DUCK, (arm, SIDE_ARM * s), headk, HAIR_LIFT)
        return b + behind + legs + f

    return intro, held


def cower(a):
    """Down on the knees with the hands over the head: the arms fly out standing, the body
    crouches with the hands going up, lands on the knees with the arms over the head, the head
    sinks between the shoulders, then the upper body trembles a pixel (looped from there)."""
    out = {}
    for d in DIRS:
        intro, held = side_cower(a, d) if d in ("left", "right") else cower_front(a, d)
        steps = list(zip(intro, INTRO_T)) + [(held(x), t) for x, t in TREMBLE]
        out[d] = timed(steps)
        out[d][0]["events"] = ["cower"]
        out[d][len(intro)]["events"] = ["hold"]
    return out


# ----------------------------------------------------------------------------- wounded walk
# slow and limping: the step onto the good leg is held, the one onto the hurt leg is quick, the
# hurt leg stays stiff (its pose held a frame) and the body sinks 2 px on it, lurching towards
# the hurt side with the clutching shoulder a pixel lower
WOUND_T = [170, 170, 170, 240, 110, 130, 130, 120]
WOUND_LEGS = [1, 2, 3, 4, 5, 5, 7, 8]
WOUND_DIP = [0, 0, 0, 0, 1, 2, 2, 1]
WOUND_LURCH = [0, 0, 0, 0, 0, 1, 1, 0]
WOUND_TILT = 8       # degrees the upper body bends forward, from the side
WOUND_HAND = {"down": "left", "up": "right"}   # the right hand clutches the belly
HURT_SIDE = {"down": -1, "up": 1}              # ...the right side: screen x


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
            T = ("walk", d, WOUND_LEGS[i])
            hxT, hyT = guns.head_anchor(bt, *T)
            dip = WOUND_DIP[i]
            dy = hyT - hyC + dip
            if d in ("left", "right"):
                s = 1 if d == "right" else -1
                w = waist(bt, *C)
                xs = np.where(cell_mask(pants_path(bt), *C)[w])[0]
                hip = [int(xs.min() + xs.max() + 1) // 2, w]
                upper = a.cut("wound-upper", "upper", *C, cut=hyC + 30 + BEND_HIPS, pivot=hip)
                head = a.cut("wound-head", "head", *C, pivot=hip)
                # the hands on the belly again over the head layer, so long front hair does
                # not hide them
                hands = a.cut("wound-hands", "arms", *C, rects=[rect_of(arm_of(bt, *C, "near"))], pivot=hip)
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
                          L(gear, 0, dy, r), L(head, 0, dy, r), L(hands, 0, dy, r)]
            else:
                # the walk's legs, and its upper body with the clutching arm taken out: the
                # upper body sinks and lurches on the hurt leg, the legs stay on the ground
                side = WOUND_HAND[d]
                lx = WOUND_LURCH[i] * HURT_SIDE[d]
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
                shoulder = 1 if dip else 0
                layers = ([L(headback, lx, 1 + dip), L(gearback, lx, dip), L(lower), L(upper, lx, dip),
                           L(gear, lx, dip), L(arm, lx, dy + shoulder)] + [L(h, lx, 1 + dip) for h in heads])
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
    actions = {}
    for aid, label, loop in ACTIONS:
        action = {"label": label, "loop": loop}
        start = gest.loop_from(dirs[aid]) if loop else 0
        if start:
            action["loopFrom"] = start  # the way into the pose plays once
        action["directions"] = {d: dirs[aid][d] for d in DIRS}
        actions[aid] = action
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
                "notes": "Paper shopping bag with a leek and a baguette (side and front views, still and "
                         "swinging) drawn for the extended actions.",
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
