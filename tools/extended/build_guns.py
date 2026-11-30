#!/usr/bin/env python3
"""
Authoring tool for the extended weapon actions: walk, run and shoot with a
shotgun, an M16, an AK47, a pistol and a revolver, aim with each (standing, and walking
forwards or backwards) and strike with it (a rifle-butt jab with the long guns, a
pistol-whip with the handguns), in the 4 directions, for male and female.

For each weapon it writes, from the LPC base sprites in `spritesheets/`:
  * spritesheets/extended/<weapon>.png          – prop atlas (side view, pre-rotated
                                                  variants, aimed/back views, shell...),
                                                  only the views some frame draws
  * sources/extended/definitions/<weapon>.json  – piece recipes + frame-by-frame actions

The JSON is the source of truth the app reads. Every frame is explicit (no tweens or
keyframes): each layer says which piece to draw and its x, y, r (degrees), sx, sy.

Layer semantics (same as the exported extended JSON and the Pixi reader):
  a piece has a rest position `at` inside the 64x64 cell (character pieces keep their
  original place; props rest at 0,0) and a `pivot` (relative to the piece). A layer draws
  the piece with its top-left at `at + (x, y)`, rotated by `r` and scaled by (`sx`, `sy`)
  around the pivot. Canvas: translate(at+xy+pivot) rotate(r) scale(sx,sy) drawImage(piece, -pivot).

Seen from the side, the weapon goes between the arms: body, far arm, weapon, near arm,
head. The two arms are told apart on the base arm mask (the same mask the app computes):
the near arm is the one at the back of the torso, the far one sticks out in front. Pieces
whose arms were cut out, or taken from another frame (back hair, backpacks), close their
gaps (`fill`) so no transparent pixels show where pieces meet.

Every hold uses LPC poses with the arms as drawn (none turned or moved), checked against
how LPC holds its crossbow and bow, and a PixelLab render of the character with a rifle:
shooting from the side, the spear pose LPC's crossbow uses (both hands forward, gun at the
waist); shooting towards the viewer, the bow pose with the gun leaning from the cheek to
the support hand; walking and running towards the viewer, the spellcast pose with the
rifle across the chest, muzzle 30 degrees down to the shooter's left (the left hand slid
down along the gun). From the back the gun is drawn
behind the whole body: only the muzzle (walking, over the left shoulder) or the barrel
(shooting, above the head, like LPC's bow) shows.

The handguns are held in the right hand alone, so nothing of the character is cut but the
fist: walking and running are LPC's own walk/run frames, arms swinging as drawn, with the
gun hanging from the fist found in every frame (`hand_info`); shooting is LPC's archer
after the release (`shoot_*_10`), one arm out towards the target, the other on the hip.

Aiming is the shot's held pose cut at the waist: standing it breathes (the upper body a
pixel lower and back), walking it rides LPC's walk legs as one rigid block (arms, gun and
head together, no bob). The rifle-butt jab is LPC's thrust with the gun reversed, both
hands on it; the pistol-whip LPC's slash played backwards (the archer's hand towards the
viewer), the gun turned with the swing.

Run from the repo root:  python3 tools/extended/build_guns.py
Requires: Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
Body types listed here must match `EXTENDED_DEFINITIONS` in sources/extended/build.ts.
"""
import json, math, os, subprocess
from collections import deque
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
DEF_DIR = os.path.join(ROOT, "sources", "extended", "definitions")
DIRS = ["up", "left", "down", "right"]
BODY_TYPES = ["male", "female"]
FILL = 6          # widest gap closed inside cut pieces (an arm is ~5 px wide)
EVERYWHERE = [[0, 0, 64, 64]]
SIDE_REACH = 3    # shooting from the side the support hand holds the front of the handguard,
                  # so the pistol grip reaches back to the near hand
SIDE_LIFT = 2     # ...and the gun rests on that hand

# ----------------------------------------------------------------------------- prop art
PAL = {
    # wood
    "W": (156, 106, 60), "w": (123, 77, 42), "d": (90, 53, 25), "D": (66, 38, 18),
    # steel
    "M": (118, 126, 136), "m": (74, 79, 86), "k": (43, 46, 50), "h": (170, 180, 190),
    # pump / polymer
    "F": (58, 40, 28), "f": (92, 66, 48), "r": (38, 30, 24),
    "q": (52, 56, 62), "Q": (80, 86, 94),
    # black rifle furniture
    "b": (34, 36, 40), "B": (58, 62, 68), "g": (24, 25, 28),
    # shells / casings
    "R": (178, 40, 38), "y": (214, 170, 64), "Y": (240, 206, 110), "P": (120, 24, 24),
    "X": (20, 16, 14),
}
OUTLINE = (26, 20, 16)
RIM = (106, 110, 120)    # a mid-grey rim instead of the outline: a dark gun over dark clothes

# Every weapon: side view with the muzzle to the right (inner pixels, the outline is added),
# where the support hand grips it, the muzzle and the ejection port (relative to that grip),
# front view (muzzle towards the viewer) and back view (muzzle away from the viewer).
WEAPONS = {
    "shotgun": dict(
        label="Shotgun",
        notes="Pump shotgun, pre-rotated variants, pump and shell drawn for the extended actions.",
        side=[
            "dwwwwwwwkMMMhhhhhhhhhhhh",
            "wWWWWWWwkmmmmmmmmmmmmmmm",
            "wwwwwdd..kmkqqqqqqqqqQq.",
            "dddd.....kk.............",
            "DD......................",
        ],
        forend=(["ffFfFff", "FFrFrFF"], (13, 2)),   # the pump, and where it sits on the side view
        grip=(16, 2),
        muzzle=(8, -1),
        port=(-4, -1),
        front=["..ww..", ".wWWw.", ".dwwd.", "kMhMMk", "kmmmmk", ".fFFf.",
               ".FrrF.", ".FFFF.", "MhhhhM", "hXXXXh", "mXXXXm", ".mkkm."],
        back=[".hh.", ".mm.", ".mm.", ".mm.", "qmmq", "qmmq", "FffF", "FFrF",
              "FFFF", "kMMk", "kmmk", ".kk.", ".ww.", ".Ww.", "wWWw", "dDDd"],
        shell=["RR", "PR", "yY"],
        buttend=["wWWw", "WhhW", "WhhW", "dwwd"],    # the stock end-on: the butt plate in its rim
    ),
    "m16": dict(
        label="M16",
        notes="M16 rifle, pre-rotated variants and casing drawn for the extended actions.",
        side=[
            "........bBBb.......b.......",
            "........b..b.......bb......",
            "bbbbbbbbBBBBBBBBmBmBmbbbbbb",
            "BgggggbbbbbbbbbbbgbgbbbBbbh",
            "bbbb....bbgbbbbbbbbbb......",
            "........gg.bbb.............",
            ".......gg..bbb.............",
            "...........bbb.............",
            "............bbb............",
        ],
        forend=None,
        grip=(16, 3),
        muzzle=(10, -1),
        port=(-5, -1),
        front=["..bb..", ".bBBb.", ".bggb.", "bBbbBb", "bbBBbb", ".bbbb.",
               ".bBBb.", "..bb..", ".bhhb.", "bXXXXb", ".bXXb.", "..bb.."],
        back=["..h.", ".bb.", ".bb.", ".BB.", "bBBb", "bbbb", "bggb", "bbbb",
              "bBBb", ".bb.", ".bb.", ".bb.", "bBBb", "gbbg"],
        shell=["yY"],
        buttend=["bBBb", "BhhB", "BhhB", "gbbg"],
    ),
    "ak47": dict(
        label="AK47",
        notes="AK47 rifle, pre-rotated variants and casing drawn for the extended actions.",
        side=[
            "....................b......",
            "..............bbbbbbb......",
            "WWWw...bbbbbbbWWWWWWbbbbbbb",
            "dwWWwwwbMMMMMbwwwwwwbBbbbbh",
            "...ddwwbbbbbbbddddd........",
            ".........dd.bb.............",
            "........dd...bb............",
            ".............bbb...........",
            "..............bb...........",
        ],
        forend=None,
        grip=(15, 3),
        muzzle=(11, -1),
        port=(-5, -1),
        front=["..ww..", ".wWWw.", ".dwwd.", "bBMMBb", "bbbbbb", ".wWWw.",
               ".wddw.", "..bb..", ".bhhb.", "bXXXXb", ".bXXb.", "..bb.."],
        back=["..h.", ".bb.", ".bb.", ".bb.", "bwwb", "bWWb", "bddb", "bbbb",
              "bMMb", ".bb.", ".ww.", ".Ww.", "wWWw", "dDDd"],
        shell=["yY"],
        buttend=["wWWw", "WhhW", "WhhW", "dwwd"],
    ),
    # Handguns (`hand=True`): carried and fired with the right hand alone. `grip` is where
    # the fist closes (the hand is drawn over it); `front` (muzzle towards the viewer) and
    # `back` (muzzle away) are placed by `frontgrip` / `backgrip` (outlined pixels);
    # `flips` are the muzzle-flip angles of the shot, pre-rotated around the grip.
    "pistol": dict(
        label="Pistol",
        notes="9 mm semi-automatic pistol (one-handed carry and shot) drawn for the extended actions.",
        hand=True,
        side=[
            "QQQQQQQQh",
            "BBBBBBBBB",
            ".bbbbbbb.",
            ".bbb.b...",
            ".bbbbb...",
            "bbb......",
            "bbb......",
        ],
        forend=None,
        grip=(2, 4),
        muzzle=(7, -3),
        port=(2, -4),
        front=[".k.", "QQQ", "QXQ", "BBB", "bbb"], frontgrip=(2, 5), bore=(2, 3),
        back=["k.k", "QQQ", "BBB", ".b."], backgrip=(2, 4),
        # edge-on, hanging from the relaxed hand towards or away from the viewer, without
        # its grip (that is inside the fist): from the trigger guard down to the muzzle;
        # `edgecenter` is the column (inner pixels) centred under the fist
        edge=["BB", "QB", "QB", "QB", "QB", "kk"], edgecenter=0.5,
        shell=["yY"],
        flips=(-12, -5),
    ),
    "revolver": dict(
        label="Revolver",
        notes=".44 Magnum revolver, steel with a wooden grip (one-handed carry and shot), drawn "
              "for the extended actions.",
        hand=True,
        shootlift=2,      # shooting from the side its grip sits this much higher in the fist
        side=[
            ".k..........",
            ".MhhhhhhhhhM",
            ".MmMmMMMMMMm",
            "WWmMmmmmmm..",
            "Ww.k........",
            "Ww..........",
            "Ww..........",
            ".d..........",
        ],
        forend=None,
        grip=(1, 4),
        muzzle=(11, -3),
        port=None,                                   # nothing is ejected
        front=["..h..", ".MXM.", "MhMhM", "mMMMm", ".mWm."], frontgrip=(3, 5), bore=(3, 2),
        back=[".k.", "MhM", "MMM", "mmm", ".W."], backgrip=(2, 5),
        edge=["MmM", "MmM", "hM.", "hM.", "hM.", "hM.", "kk."], edgecenter=1,
        shell=None,
        flips=(-20, -10, -4),
        # swung in the whip, turned, the side view read as a blade: a bulging cylinder
        # and a dark grip
        whipside=[
            ".k..........",
            ".MhhhhhhhhhM",
            ".MmMmMMMMMMm",
            "DdmMmmmmmm..",
            "DdmmmMk.....",
            "Dd..........",
            "Dd..........",
            ".D..........",
        ],
    ),
}
ROTATIONS = {"r20": 20, "r30": 30, "rn30": -30}
# Handguns hang from the relaxed hand pointing down and forward: views turned this many
# degrees (`<w>_d45`...); the one for each frame follows the forearm (`carry_angle`).
CARRY_ANGLES = (45, 60, 75, 90)
CARRY_FORWARD = 15  # ...a little more forward than the forearm
WALK_MAX_ANGLE = 60  # walking it never points straight down: at most this far below level
RUN_ANGLES = (0, 15, 30, 45)  # running, level with the arm forward to 45 degrees with it back
AIM = -35  # shooting towards the viewer, the gun goes from the right shoulder down to the support hand


def grid(rows):
    h = len(rows); w = max(len(r) for r in rows)
    a = np.zeros((h, w, 4), np.uint8)
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in PAL:
                a[y, x] = (*PAL[ch], 255)
    return a


def outline(a):
    h, w, _ = a.shape
    b = np.zeros((h + 2, w + 2, 4), np.uint8); b[1:-1, 1:-1] = a
    m = b[..., 3] > 0
    o = np.zeros_like(m)
    o[1:, :] |= m[:-1, :]; o[:-1, :] |= m[1:, :]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    o &= ~m
    b[o] = (*OUTLINE, 255)
    return b


def rimmed(img, pivot):
    """A view whose outline is the mid-grey `RIM`: a black gun stays visible over black
    clothes."""
    out = img.copy()
    out[np.all(out[..., :3] == OUTLINE, axis=-1) & (out[..., 3] > 0)] = (*RIM, 255)
    return out, pivot


def full_side_inner(spec):
    a = grid(spec["side"]).copy()
    if spec["forend"]:
        rows, (fx, fy) = spec["forend"]; f = grid(rows)
        for y in range(f.shape[0]):
            for x in range(f.shape[1]):
                if f[y, x, 3]:
                    a[fy + y, fx + x] = f[y, x]
    return a


def rotate_ss(inner, angle, pivot, k=8, thresh=0.42):
    """Supersampled (k*k) majority rotation of inner pixel art around the centre of pixel `pivot`.
    Gives clean pixel art for large angles; outline is added after rotating.
    Returns (outlined image, pivot pixel in the outlined image)."""
    h, w = inner.shape[:2]
    th = math.radians(angle); c, s = math.cos(th), math.sin(th)
    pcx, pcy = pivot[0] + 0.5, pivot[1] + 0.5
    R = int(math.ceil(math.hypot(w, h))) + 2
    res = np.zeros((2 * R, 2 * R, 4), np.uint8)
    sub = (np.arange(k) + 0.5) / k
    for oy in range(2 * R):
        for ox in range(2 * R):
            du = np.broadcast_to((ox - R) + sub[None, :] - 0.5, (k, k))
            dv = np.broadcast_to((oy - R) + sub[:, None] - 0.5, (k, k))
            lx = c * du + s * dv + pcx; ly = -s * du + c * dv + pcy
            ix = np.floor(lx).astype(int).ravel(); iy = np.floor(ly).astype(int).ravel()
            ok = (ix >= 0) & (ix < w) & (iy >= 0) & (iy < h)
            if not ok.any():
                continue
            smp = inner[iy[ok], ix[ok]]
            op = smp[smp[:, 3] > 0]
            if len(op) >= thresh * k * k:
                cols, cnt = np.unique(op, axis=0, return_counts=True)
                res[oy, ox] = cols[cnt.argmax()]
    ys, xs = np.where(res[..., 3] > 0)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    return outline(res[y0:y1, x0:x1]), (int(R - x0 + 1), int(R - y0 + 1))


def build_props(w):
    """{name: (rgba, pivot)}: every view of one weapon."""
    spec = WEAPONS[w]
    if spec.get("hand"):
        return build_hand_props(w)
    props = {}
    gx, gy = spec["grip"]
    grip = (gx + 1, gy + 1)
    props[w] = (outline(grid(spec["side"])), grip)
    if spec["forend"]:
        rows, (fx, fy) = spec["forend"]
        props[f"{w}_forend"] = (outline(grid(rows)), (grip[0] - fx, grip[1] - fy))
    inner = full_side_inner(spec)
    for suffix, ang in ROTATIONS.items():
        props[f"{w}_{suffix}"] = rotate_ss(inner, ang, spec["grip"])
    # aimed at the viewer: the front view (muzzle towards the camera) leaning from the
    # shoulder to the support hand
    front = grid(spec["front"])
    props[f"{w}_aim"] = rimmed(*rotate_ss(front, AIM, (front.shape[1] // 2, front.shape[0] // 2)))
    back = outline(grid(spec["back"])); props[f"{w}_back"] = (back, (back.shape[1] // 2, back.shape[0] // 2))
    props[shell_name(w)] = (grid(spec["shell"]), (1, 1))
    return props


def build_hand_props(w):
    """Views of a handgun: side (aimed), turned down for the carry, flipped up by the shot,
    front and back, and the casing. All pivot on the grip."""
    spec = WEAPONS[w]
    inner = grid(spec["side"])
    gx, gy = spec["grip"]
    props = {w: (outline(inner), (gx + 1, gy + 1))}
    for a in CARRY_ANGLES:
        props[f"{w}_d{a}"] = rotate_ss(inner, a, spec["grip"])
    for a in spec["flips"]:
        props[f"{w}_u{-a}"] = rotate_ss(inner, a, spec["grip"])
    props[f"{w}_front"] = (outline(grid(spec["front"])), spec["frontgrip"])
    props[f"{w}_back"] = (outline(grid(spec["back"])), spec["backgrip"])
    # pivot: the first inner column, on the top outline row (that row goes on the fist's
    # bottom row, so the gun comes out of the fist)
    props[f"{w}_edge"] = (outline(grid(spec["edge"])), (1, 0))
    if spec["shell"]:
        props[shell_name(w)] = (grid(spec["shell"]), (1, 1))
    return props


def pack_props(props):
    """Simple shelf packing (2px gap): the atlas and {name: rect}."""
    W = 128; x = y = rowh = 0; rects = {}
    for name, (img, _) in props.items():
        h, iw = img.shape[:2]
        if x + iw > W:
            x = 0; y += rowh + 2; rowh = 0
        rects[name] = (x, y, iw, h); x += iw + 2; rowh = max(rowh, h)
    atlas = np.zeros((y + rowh, W, 4), np.uint8)
    for name, (img, _) in props.items():
        rx, ry, iw, h = rects[name]; atlas[ry:ry + h, rx:rx + iw] = img
    return rects, atlas


def shell_name(w):
    return "shell" if w == "shotgun" else f"{w}_shell"


# ----------------------------------------------------------------------------- base sprite data
def base_cell(path, d, f):
    img = np.array(Image.open(path).convert("RGBA"))
    r = DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def back_edge(bt, anim, d, f):
    """x of the torso's back edge (side views), from the base body around the belt."""
    cell = base_cell(os.path.join(SHEETS, "body", "bodies", bt, anim + ".png"), d, f)[..., 3] > 0
    xs = [(np.where(cell[y])[0].min() if d == "right" else np.where(cell[y])[0].max()) for y in range(42, 46)]
    return int(round(float(np.median(xs))))


def head_anchor(bt, anim, d, f):
    """Top-left of the base human head in a cell; used to keep cut pieces glued together."""
    cell = base_cell(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png"), d, f)[..., 3] > 0
    ys = np.where(cell.any(1))[0]; xs = np.where(cell.any(0))[0]
    return int(xs.min()), int(ys.min())


def head_width(bt, anim, d, f):
    cell = base_cell(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png"), d, f)[..., 3] > 0
    xs = np.where(cell.any(0))[0]
    return int(xs.max() - xs.min() + 1)


def mirrored_head_anchor(bt, anim, d, f):
    """Top-left of the head of a cell drawn mirrored around the cell's centre (sx=-1)."""
    cell = base_cell(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png"), d, f)[..., 3] > 0
    ys = np.where(cell.any(1))[0]; xs = np.where(cell.any(0))[0]
    return 63 - int(xs.max()), int(ys.min())


def mask_reference(bt):
    return {
        "body": f"body/bodies/{bt}/",
        "clothes": [
            f"torso/clothes/sleeveless/sleeveless2/{bt}/",
            "legs/pants/%s/" % ("thin" if bt == "female" else "male"),
            "feet/shoes/basic/%s/" % ("thin" if bt == "female" else "male"),
        ],
        "rows": [33, 54],
    }


def arm_mask(bt, anim, d, f):
    """Bare-body pixels the reference clothes leave uncovered: what the app calls arms."""
    ref = mask_reference(bt)
    body = base_cell(os.path.join(SHEETS, ref["body"], anim + ".png"), d, f)[..., 3] > 0
    cover = np.zeros_like(body)
    for c in ref["clothes"]:
        p = os.path.join(SHEETS, c, anim + ".png")
        if os.path.exists(p):
            cover |= base_cell(p, d, f)[..., 3] > 0
    m = body & ~cover
    m[:ref["rows"][0]] = False; m[ref["rows"][1]:] = False
    return m


def arm_sides(bt, anim, d, f):
    """Rects of the near arm (at the back of a side view, over the torso) and of the far arm
    (sticking out in front), from the connected parts of the arm mask."""
    m = arm_mask(bt, anim, d, f)
    lab = np.zeros(m.shape, int); comps = []
    for y, x in zip(*np.where(m)):
        if lab[y, x]:
            continue
        lab[y, x] = len(comps) + 1; q = deque([(y, x)]); pts = []
        while q:
            cy, cx = q.popleft(); pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < 64 and 0 <= nx < 64 and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = lab[y, x]; q.append((ny, nx))
        ys = np.array([p[0] for p in pts]); xs = np.array([p[1] for p in pts])
        comps.append((len(pts), float(xs.mean()),
                      [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]))
    big = sorted(comps, key=lambda c: -c[0])[:2]
    split = (big[0][1] + big[1][1]) / 2
    near = [c[2] for c in comps if (c[1] < split) == (d == "right")]
    far = [c[2] for c in comps if (c[1] < split) != (d == "right")]
    return near, far


def arm_parts(bt, anim, d, f):
    """Connected parts of the arm mask as (y, x) arrays, biggest first, without the specks
    the mask picks up at the neck."""
    m = arm_mask(bt, anim, d, f)
    lab = np.zeros(m.shape, int); parts = []
    for y, x in zip(*np.where(m)):
        if lab[y, x]:
            continue
        lab[y, x] = len(parts) + 1; q = deque([(y, x)]); pts = []
        while q:
            cy, cx = q.popleft(); pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < 64 and 0 <= nx < 64 and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = lab[y, x]; q.append((ny, nx))
        parts.append(np.array(pts))
    parts = [p for p in parts if len(p) >= 12 and p[:, 0].max() > 36]
    return sorted(parts, key=lambda p: -len(p))


def right_arm(bt, anim, d, f):
    """The arm that holds a handgun. From the side, the arm on the camera side (drawn over
    the torso, the biggest part; left is right mirrored); towards the viewer the one on the
    viewer's left, away from the viewer the one on the viewer's right. None when that arm
    is wholly hidden by the body (only the other one shows)."""
    parts = arm_parts(bt, anim, d, f)
    if d in ("left", "right"):
        return parts[0]
    by_x = sorted(parts[:2], key=lambda p: p[:, 1].mean())
    arm = by_x[0] if d == "down" else by_x[-1]
    if (arm[:, 1].mean() < 32) != (d == "down"):
        return None
    return arm


def hand_info(bt, anim, d, f):
    """The right fist of a frame: its centre (the last 4 px of the arm, measured from the
    shoulder) and the forearm direction, in degrees below the horizontal, forward positive
    (from the 5 px of arm before the fist to the fist). None when the arm is hidden."""
    part = right_arm(bt, anim, d, f)
    if part is None:
        return None
    top = part[part[:, 0] <= part[:, 0].min() + 1]
    sy, sx = top.mean(0)
    dist = np.hypot(part[:, 0] - sy, part[:, 1] - sx)
    fist = part[dist >= dist.max() - 4]
    fore = part[(dist < dist.max() - 4) & (dist >= dist.max() - 9)]
    fy, fx = fist.mean(0)
    ay, ax = fore.mean(0) if len(fore) else (sy, sx)
    s = -1 if d == "left" else 1
    ang = math.degrees(math.atan2(fy - ay, (fx - ax) * s))
    by = int(fist[:, 0].max())
    bx = float(fist[fist[:, 0] >= by - 1][:, 1].mean())
    return {"fist": (int(round(fx)), int(round(fy))), "forearm": ang, "size": len(part),
            "bottom": (bx, by)}


def carry_angle(forearm):
    """How far below the horizontal a carried handgun points: along the forearm, a little
    more forward (the wrist relaxed), between CARRY_ANGLES' ends and snapped to one of them."""
    a = min(max(forearm - CARRY_FORWARD, CARRY_ANGLES[0]), CARRY_ANGLES[-1])
    return min(CARRY_ANGLES, key=lambda c: abs(c - a))


def fist_rect(G):
    """The fist around grip point G (cell pixels): drawn again over the grip of the gun."""
    return [G[0] - 4, G[1] - 3, G[0] + 5, G[1] + 4]


def components(m):
    """Connected parts (4-neighbours) of a boolean mask, as (y, x) arrays."""
    lab = np.zeros(m.shape, int); parts = []
    for y, x in zip(*np.where(m)):
        if lab[y, x]:
            continue
        lab[y, x] = len(parts) + 1; q = deque([(y, x)]); pts = []
        while q:
            cy, cx = q.popleft(); pts.append((cy, cx))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < m.shape[0] and 0 <= nx < m.shape[1] and m[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = lab[y, x]; q.append((ny, nx))
        parts.append(np.array(pts))
    return parts


def low_hands(bt, anim, d, f, cut):
    """Boxes around the arm pixels at or below row `cut - 2` (hands low on the body, with
    a pixel around them for cuffs wider than the bare hand): the legs of a pose cut at the
    waist leave them to the upper body, which can then breathe without a ghost cuff."""
    m = arm_mask(bt, anim, d, f).copy(); m[:cut - 2] = False
    return [[int(p[:, 1].min()) - 1, int(p[:, 0].min()) - 1, int(p[:, 1].max()) + 2, int(p[:, 0].max()) + 2]
            for p in components(m)]


def torso_rows(bt, anim, d, f, rows, mirror=False):
    """Base body without the arms, rows `rows` (a slice), mirrored around the cell when asked."""
    body = base_cell(os.path.join(SHEETS, "body", "bodies", bt, anim + ".png"), d, f)[..., 3] > 0
    t = body & ~arm_mask(bt, anim, d, f)
    return (t[:, ::-1] if mirror else t)[rows]


def waist_dx(bt, S, d, mirror=False):
    """How far to move the upper body of pose S (mirrored when asked) so its waist sits on
    the hips of LPC's walk (`walk_<d>_0`): the shift that best overlaps the 6 rows above
    the cut, where the torso meets the legs."""
    hy = head_anchor(bt, *S)[1]
    rows = slice(hy + 24, hy + 30)
    a = torso_rows(bt, *S, rows, mirror); b = torso_rows(bt, "walk", d, 0, rows)
    def overlap(dx):
        s = np.roll(a, dx, axis=1)
        return (s & b).sum() / max(1, (s | b).sum())
    def centred(dx):
        # a torso narrower than the hips (a turned aiming pose) sits in their middle, so the
        # step at the waist is split between both sides
        xs = np.where(np.roll(a, dx, axis=1).any(0))[0]; xb = np.where(b.any(0))[0]
        return abs((xs.min() - xb.min()) - (xb.max() - xs.max())) if len(xs) and len(xb) else 0
    return max(range(-3, 4), key=lambda dx: (round(overlap(dx), 3), -centred(dx), -abs(dx)))


def bare_arms(bt, anim, d, f):
    """Arm pixels in every row (the app's mask starts at row 33, under the chin): the bare
    body the reference clothes leave uncovered, minus the head and the neck under it. Only
    used here to find a raised fist."""
    ref = mask_reference(bt)
    body = base_cell(os.path.join(SHEETS, ref["body"], anim + ".png"), d, f)[..., 3] > 0
    cover = np.zeros_like(body)
    for c in ref["clothes"]:
        p = os.path.join(SHEETS, c, anim + ".png")
        if os.path.exists(p):
            cover |= base_cell(p, d, f)[..., 3] > 0
    head = base_cell(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png"), d, f)[..., 3] > 0
    m = body & ~cover & ~head
    xs = np.where(head.any(0))[0]
    cx = (int(xs.min()) + int(xs.max())) // 2
    m[:ref["rows"][0], cx - 5:cx + 6] = False      # the neck, under the chin
    m[ref["rows"][1]:] = False
    return m


def mask_runs(m):
    """A boolean mask as rects, one per run of a row, runs that repeat on the next rows
    merged into taller rects."""
    rects = []; open_ = {}
    for y in range(m.shape[0]):
        row = []; x = 0
        while x < m.shape[1]:
            if m[y, x]:
                x0 = x
                while x < m.shape[1] and m[y, x]:
                    x += 1
                row.append((x0, x))
            else:
                x += 1
        nxt = {}
        for run in row:
            if run in open_:
                nxt[run] = open_.pop(run)
            else:
                nxt[run] = y
        for (x0, x1), y0 in open_.items():
            rects.append([x0, y0, x1, y])
        open_ = nxt
    for (x0, x1), y0 in open_.items():
        rects.append([x0, y0, x1, m.shape[0]])
    return sorted(rects, key=lambda r: (r[1], r[0]))


def raised_arms(bt, anim, d, f):
    """The arm pixels above the rows the app's arm mask covers (a hand raised to the head,
    an arm held out at the shoulder), as rects: with the mask's own pixels they cut the
    whole arms out of a frame."""
    m = bare_arms(bt, anim, d, f).copy()
    m[mask_reference(bt)["rows"][0]:] = False
    return mask_runs(m)


def chin(bt, anim, d, f):
    """The row under the base head (its chin, or its nape seen from behind)."""
    cell = base_cell(os.path.join(SHEETS, "head", "heads", "human", bt, anim + ".png"), d, f)[..., 3] > 0
    return int(np.where(cell.any(1))[0].max()) + 1


def find_fist(bt, anim, d, f, hint, reach=3):
    """The fist near `hint` (where it is on the male body): the centre of the bare arm
    pixels within `reach` of it, so each body type gets its own; `hint` when none."""
    m = bare_arms(bt, anim, d, f)
    x, y = hint
    box = np.zeros_like(m); box[max(0, y - reach):y + reach + 1, max(0, x - reach):x + reach + 1] = True
    ys, xs = np.where(m & box)
    if not len(xs):
        return tuple(hint)
    return int(round(float(xs.mean()))), int(round(float(ys.mean())))


def turned(v, a):
    """Vector v turned by a degrees (clockwise on screen, y down)."""
    t = math.radians(a); c, s = math.cos(t), math.sin(t)
    return (c * v[0] - s * v[1], s * v[0] + c * v[1])


def moved(layer, dx=0, dy=0):
    """A copy of a layer moved by (dx, dy)."""
    out = dict(layer)
    x = out.pop("x", 0) + dx; y = out.pop("y", 0) + dy
    rest = {k: out.pop(k) for k in list(out) if k != "p"}
    out = {"p": out["p"]}
    if x: out["x"] = int(x)
    if y: out["y"] = int(y)
    out.update(rest)
    return out


# ----------------------------------------------------------------------------- authoring helpers
def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def pname(anim, d, f, kind):
    return f"{anim}_{d}_{f}.{kind}"


def mirror_rect(rc):
    x0, y0, x1, y1 = rc
    return [64 - x1, y0, 64 - x0, y1]


class Author:
    def __init__(self, bt, weapon, props):
        self.bt = bt; self.w = weapon; self.spec = WEAPONS[weapon]
        self.props = props; self.pieces = {}

    def piece(self, kind, anim, d, f, **kw):
        name = pname(anim, d, f, kind)
        rec = {"kind": kind, "anim": anim, "dir": d, "frame": f}
        rec.update(kw)
        self.pieces[name] = rec
        return name

    def named(self, name, kind, anim, d, f, **kw):
        rec = {"kind": kind, "anim": anim, "dir": d, "frame": f}
        rec.update(kw)
        self.pieces[name] = rec
        return name

    def prop(self, suffix):
        return f"{self.w}_{suffix}" if suffix else self.w

    def gun_layer(self, prop, G, sx, extra_rot=0):
        """Place a prop so that its grip pixel lands on world pixel G."""
        _, pv = self.props[prop]
        x = G[0] - pv[0] + (1 if sx < 0 else 0); y = G[1] - pv[1]
        return L(prop, x, y, extra_rot, sx)

    def aim_muzzle(self, center):
        """Muzzle of the aimed (front) view placed by its centre: the bottom end, leaning by AIM."""
        fh = len(self.spec["front"]); oy = fh - 1 - fh // 2; th = math.radians(AIM)
        return [round(center[0] - oy * math.sin(th)), round(center[1] + oy * math.cos(th))]

    def muzzle_point(self, prop, G, sx):
        if prop == f"{self.w}_aim":
            return self.aim_muzzle(G)
        ang = ROTATIONS.get(prop[len(self.w) + 1:], 0) if prop != self.w else 0
        mx0, my0 = self.spec["muzzle"]
        th = math.radians(ang)
        mx = mx0 * math.cos(th) - my0 * math.sin(th)
        my = mx0 * math.sin(th) + my0 * math.cos(th)
        return [int(round(G[0] + mx * sx)), int(round(G[1] + my))]

    # ------------------------------------------------------------- walk / run (legs + upper body mix)
    def combo(self, action, anim, frames, cfgs, ms):
        out = {}
        for d in DIRS:
            cfg = cfgs[d] if d != "left" else mirror_combo(cfgs["right"])
            S = cfg["S"]; S = (S[0], d if S[1] == "*" else S[1], S[2])
            side = d in ("left", "right")
            hxS, hyS = head_anchor(self.bt, *S)
            # `mirror`: the upper body (torso and arms) is drawn mirrored, so a pose that
            # holds the spear left-handed holds the gun right-handed
            msx = -1 if cfg.get("mirror") else 1
            hxM = mirrored_head_anchor(self.bt, *S)[0] if msx < 0 else hxS
            # from the side the arms go around the gun: the torso alone, then far arm,
            # gun, near arm. From the front the hands go over the gun; from the back the
            # gun is behind the whole body.
            # `movehand`: one hand is cut out and moved along the gun (its old place in the
            # torso is filled)
            moved_rects, moved_by = cfg.get("movehand", ([], (0, 0)))
            upper = self.piece("upper", *S, cut=hyS + 30,
                               erase=EVERYWHERE if side else cfg.get("erase", []) + moved_rects,
                               fill=cfg.get("fill", FILL))
            grip = None
            if side:
                near_r, far_r = arm_sides(self.bt, *S)
                far = self.named(pname(*S, "fararm"), "arms", *S, rects=far_r)
                near = self.named(pname(*S, "neararm"), "arms", *S, rects=near_r)
                if cfg.get("gripfist"):
                    # the far hand holds the gun under the handguard: its fist drawn
                    # again over the gun, so it closes on it
                    F = cfg["fist"]
                    grip = self.named(pname(*S, "gripfist"), "arms", *S,
                                      rects=[[F[0] - 4, F[1] - 4, F[0] + 5, F[1] + 5]])
            else:
                arms = cfg.get("arms", "all")
                near = None if arms is None else self.piece("arms", *S, rects=arms)
                far = None
            moved = self.named(pname(*S, "movedhand"), "arms", *S, rects=moved_rects) if moved_rects else None
            # backpacks/capes move with the upper body. Many LPC backpacks/capes have no
            # `run` sprites: when the pose comes from `run`, take them from a walking frame.
            gdx = gdy = 0
            if S[0] == "run":
                W = ("walk", d, 0)
                gdx = back_edge(self.bt, *S) - back_edge(self.bt, *W)
                gdy = head_anchor(self.bt, *S)[1] - head_anchor(self.bt, *W)[1]
                gear = self.piece("gear", *W, fill=FILL); gearback = self.piece("gearback", *W, fill=FILL)
            else:
                gear = self.piece("gear", *S, fill=FILL); gearback = self.piece("gearback", *S, fill=FILL)
            gun_name = self.prop(cfg["gun"])
            seq = []
            for f in frames:
                T = (anim, d, f)
                hxT, hyT = head_anchor(self.bt, *T)
                dx, dy = hxT - hxS, hyT - hyS
                lower = self.piece("lower", *T, cut=hyT + 28)
                head = self.piece("head", *T)
                headback = self.piece("headback", *T, fill=FILL)
                G = (cfg["fist"][0] + dx, cfg["fist"][1] + dy)
                gun = self.gun_layer(gun_name, G, cfg["sx"])
                muzzle = self.muzzle_point(gun_name, G, cfg["sx"])
                mdx = hxT - hxM       # the (mirrored) upper body follows the head
                layers = [L(headback), L(gearback, dx + gdx, dy + gdy), L(lower), L(upper, mdx, dy, 0, msx),
                          L(gear, dx + gdx, dy + gdy)]
                if far: layers.append(L(far, dx, dy))
                if cfg.get("behind"): layers.insert(0, gun)
                else: layers.append(gun)
                if grip: layers.append(L(grip, dx, dy))
                if near: layers.append(L(near, mdx, dy, 0, msx))
                if moved: layers.append(L(moved, mdx + moved_by[0], dy + moved_by[1], 0, msx))
                layers.append(L(head))
                seq.append({"t": ms, "layers": layers, "points": {"muzzle": muzzle}})
            out[d] = seq
        return {"label": action[1], "loop": True, "directions": out}

    # ------------------------------------------------------------- shoot standing
    def shoot(self, cfg, script):
        out = {}
        for d in DIRS:
            if d in ("left", "right"):
                out[d] = self.shoot_side(cfg["right"], script, mirror=(d == "left"))
            else:
                out[d] = self.shoot_vertical(cfg[d], script, d)
        return {"label": f"{self.spec['label']} shoot", "loop": False, "directions": out}

    def shoot_side(self, c, script, mirror):
        d = "left" if mirror else "right"
        sx = -1 if mirror else 1
        parts, G, S = self.side_pose(d)
        w = self.w
        _, gpv = self.props[w]
        port = self.spec["port"]
        seq = []
        for st in script:
            k = st["kick"] * sx; r = st["rot"] * sx
            # rotate around the shoulder (butt) instead of the grip: compensate the translation
            th = math.radians(r); bx = -16 * sx
            cx = round(bx - math.cos(th) * bx); cy = round(-math.sin(th) * bx)
            m1 = 1 if mirror else 0
            pp = st.get("pump", 0) * sx
            layers = []
            for role, l in parts:
                if role == "gun" and l["p"] == w:
                    layers.append(L(w, G[0] - gpv[0] + k + cx + m1, G[1] - gpv[1] + cy, r, sx))
                elif role == "gun":                                    # the shotgun's pump
                    _, fpv = self.props[f"{w}_forend"]
                    layers.append(L(f"{w}_forend", G[0] - fpv[0] + k + cx + pp + m1, G[1] - fpv[1] + cy, r, sx))
                elif l["p"].endswith(".gunfist"):
                    layers.append(moved(l, k + pp))                    # the support hand pumps
                else:
                    layers.append(moved(l, k))
            if st["shell"]:
                ex = G[0] + port[0] * sx; ey = G[1] + port[1]
                sdx, sdy, srot = st["shell"]
                layers.append(L(shell_name(w), ex + sdx * sx - 1, ey + sdy - 1, srot))
            mz = self.spec["muzzle"]
            frame = {"t": st["t"], "layers": layers,
                     "points": {"muzzle": [G[0] + k + mz[0] * sx, G[1] + mz[1] - 1]}}
            if st.get("events"): frame["events"] = st["events"]
            seq.append(frame)
        return seq

    def side_pose(self, d):
        """A long gun from the side, aimed at the shoulder (`SHOOT["right"]`): LPC's archer
        nocking (`shoot_*_4`), whose far arm holds the handguard (that fist drawn again over
        the gun), with the walk's head (`walk_*_0`, the eye open; glued at the neck) and the
        gun in front of the face, its top just under the eye and the stock against the
        cheek. The archer's near arm, folded at the chest, is moved forward (`near`) and
        drawn under the head, its hand drawn again over the pistol grip (`hand`). The frame
        is cut into legs, torso and arms (`split_side`), for the shot and the aim alike, so
        aiming breathes and the shot's first frame is the aim's. (role, layer) pairs, the
        grip and the frame."""
        c = SHOOT["right"]; s = 1 if d == "right" else -1
        S = (c["S"][0], d, c["S"][2])
        W = (c["head"][0], d, c["head"][1])
        side = (lambda p: p) if s > 0 else (lambda p: (63 - p[0], p[1]))
        F = find_fist(self.bt, *S, side(c["front"]))
        G = (F[0] - SIDE_REACH * s, F[1] - SIDE_LIFT)
        top = mask_reference(self.bt)["rows"][0]
        fr = [F[0] - 5, F[1] - 4, F[0] + 6, F[1] + 5]
        fist = self.named(pname(*S, "gunfist"), "arms", *S, rects=[fr], **({"whole": [fr]} if fr[1] < top else {}))
        # the near arm with a pixel around it (the outline it shares with the torso), and
        # its hand: the part in front of the chest once moved
        parts = [p for p in components(bare_arms(self.bt, *S)) if len(p) >= 8]
        R = side(c["rear"])
        near = min(parts, key=lambda p: np.hypot(p[:, 1] - R[0], p[:, 0] - R[1]).min())
        m = np.zeros((64, 64), bool); m[near[:, 0], near[:, 1]] = True
        ring = m.copy()
        for oy in (-1, 0, 1):
            for ox in (-1, 0, 1):
                ring |= np.roll(np.roll(m, oy, 0), ox, 1)
        nx, ny = c["near"][0] * s, c["near"][1]
        hand = ring.copy()
        cols = np.arange(64)[None, :] + nx                 # where each column and row lands
        rows = np.arange(64)[:, None] + ny
        hand &= (cols >= c["hand"][0]) if s > 0 else (cols <= 63 - c["hand"][0])
        hand &= rows >= G[1] + c["hand"][1]                # under the receiver, on the grip
        nearp = self.named(pname(*S, "aim-near"), "arms", *S, rects=[], whole=mask_runs(ring))
        handp = self.named(pname(*S, "aim-nearhand"), "arms", *S, rects=[], whole=mask_runs(hand))
        head, back = self.walk_head(S, W)
        P = [("back", back), ("back", L(self.piece("gearback", *S, fill=FILL)))]
        gear = L(self.piece("gear", *S, fill=FILL))
        # LPC never draws the back of the torso behind the near arm: moved, that arm leaves
        # a notch there. The archer's back once the elbow is up (`back`), from a little under
        # the shoulder to the waist, goes under the torso
        B = (c["back"][0], d, c["back"][1])
        hyB = head_anchor(self.bt, *B)[1]
        y0, y1 = hyB + c["backrows"][0], hyB + c["backrows"][1]
        x0, x1 = (0, 33) if s > 0 else (31, 64)
        keep = [[0, 0, 64, y0], [0, y1, 64, 64], [0, y0, x0, y1], [x1, y0, 64, y1]]
        P.append(("torso", L(self.named(pname(*B, "aim-back"), "body", *B, erase=[],
                                        whole=[r for r in keep if r[0] < r[2] and r[1] < r[3]]))))
        legs, torso, far = self.split_side(S, ring)
        P += [("legs", L(legs)), ("torso", L(torso)), ("torso", gear), ("arms", L(far))]
        P += [("arms", L(nearp, nx, ny)), ("head", head)]
        w = self.w; m1 = 1 if s < 0 else 0
        _, gpv = self.props[w]
        P.append(("gun", L(w, G[0] - gpv[0] + m1, G[1] - gpv[1], 0, s)))
        if f"{w}_forend" in self.props:
            _, fpv = self.props[f"{w}_forend"]
            P.append(("gun", L(f"{w}_forend", G[0] - fpv[0] + m1, G[1] - fpv[1], 0, s)))
        P += [("arms", L(fist)), ("arms", L(handp, nx, ny))]
        return P, G, S

    def walk_head(self, S, W):
        """The walk's head and back hair (`walk_*_0`: the eye open, the hair as it hangs
        when walking, a ponytail or long locks included) as layers glued at frame S's neck."""
        hS = head_anchor(self.bt, *S); hW = head_anchor(self.bt, *W)
        hx, hy = hS[0] - hW[0], hS[1] - hW[1]
        head = self.named(pname(*W, "aim-head"), "head", *W)
        back = self.named(pname(*W, "aim-headback"), "headback", *W, fill=FILL)
        return L(head, hx, hy), L(back, hx, hy)

    def split_side(self, S, near):
        """`split_pose` for the side aim: the legs, the torso without the arms, and the far
        arm alone (the near arm, `near`, is moved on its own)."""
        legs, torso, ring = self.split_pose(S, arms=False)
        far = self.named(pname(*S, "aim-far"), "arms", *S, rects=[], whole=mask_runs(ring & ~near))
        return legs, torso, far

    def shoot_vertical(self, c, script, d):
        S = c["S"]
        body = self.piece("body", *S, erase=[], fill=FILL)
        head = self.head_piece(S)
        headback = self.piece("headback", *S, fill=FILL)
        gear = self.piece("gear", *S, fill=FILL); gearback = self.piece("gearback", *S, fill=FILL)
        arms = self.piece("arms", *S, rects=c["arms"]) if c.get("arms") else None
        # away from the viewer: the left elbow LPC's bow pose hides, and the long hair LPC
        # cuts flat where the bow arm is, made whole again
        elbow = self.up_elbow(S) if d == "up" else None
        hairfill = self.hair_fill(S) if d == "up" else None
        prop = self.prop(c["gun"])
        img, pv = self.props[prop]
        # the gun is placed by its centre; the muzzle is at its far end
        gx, gy = c["at"][0] - pv[0], c["at"][1] - pv[1]
        if prop.endswith("_aim"):                # front view leaning by AIM: muzzle at the bottom
            mz = self.aim_muzzle(c["at"])
        else:                                    # back view: muzzle at the top
            mz = [c["at"][0], c["at"][1] - img.shape[0] // 2]
        sgn = -1 if d == "down" else 1           # recoil pushes towards the shooter's back
        side = 1 if d == "down" else -1          # casings fly out on the shooter's right
        seq = []
        for s in script:
            ky = sgn if s["kick"] else 0
            gun = L(prop, gx, gy + (c.get("gunkick", 2 * sgn) if s["kick"] else 0))
            layers = [L(headback, 0, ky), L(gearback, 0, ky)]
            if elbow: layers.append(moved(elbow, 0, ky))
            layers += [L(body, 0, ky), L(gear, 0, ky)]
            # aiming away from the viewer the gun is behind the body; towards the viewer,
            # in front of it
            if c.get("behind"): layers.insert(0, gun)
            else: layers.append(gun)
            if arms: layers.append(L(arms, 0, ky))
            if s["shell"]:
                ex, ey = c["port"]; sdx, sdy, srot = s["shell"]
                layers.append(L(shell_name(self.w), ex + side * sdx - 1, ey + sdy - 1, srot))
            if hairfill: layers.append(moved(hairfill, 0, ky))
            layers.append(L(head, 0, ky))
            muzzle = [mz[0], mz[1] + (c.get("gunkick", 2 * sgn) if s["kick"] else 0)]
            frame = {"t": s["t"], "layers": layers, "points": {"muzzle": muzzle}}
            if s.get("events"): frame["events"] = s["events"]
            seq.append(frame)
        return seq

    # ------------------------------------------------------------- handguns
    def frame_piece(self, anim, d, f):
        """A whole frame of the standard sheet, as LPC draws it."""
        return self.named(f"{anim}_{d}_{f}", "frame", anim, d, f)

    def fist(self, T, G):
        """The fist that closes around the grip at G, cut from frame T (arm pixels only)."""
        return self.named(pname(*T, "gunhand"), "arms", *T, rects=[fist_rect(G)])

    def hand_muzzle(self, angle, G, sx):
        mx0, my0 = self.spec["muzzle"]
        th = math.radians(angle)
        mx = mx0 * math.cos(th) - my0 * math.sin(th)
        my = mx0 * math.sin(th) + my0 * math.cos(th)
        return [int(round(G[0] + mx * sx)), int(round(G[1] + my))]

    def edge_place(self, hand):
        """Where the edge-on view goes: its pivot (first inner column, top outline row) on
        the fist's bottom row, the view centred under the fist's bottom."""
        bx, by = hand["bottom"]
        return (math.floor(bx - self.spec["edgecenter"] + 0.5), by)

    def edge_muzzle(self, G):
        """Muzzle of the edge-on view placed at G (`edge_place`): its bottom end."""
        return [G[0] + int(self.spec["edgecenter"]), G[1] + len(self.spec["edge"])]

    def carry(self, action, anim, frames, ms):
        """Walking or running with a handgun: LPC's own frames, arms swinging as drawn, and
        the gun in the right hand, pointing down and forward. The fist is found in every
        frame on the arm mask (`hand_info`); the gun's grip goes under it (the fist is drawn
        again over the grip). From the side the gun turns with the forearm; towards the
        viewer it hangs straight down outside the leg; away from the viewer it is in front
        of the body, hidden but for the muzzle under the hand. It goes behind the body when
        the hand does (the arm swung behind it)."""
        out = {}
        for d in DIRS:
            side = d in ("left", "right")
            seq = []
            hands = [hand_info(self.bt, anim, d, f) for f in frames]
            # running from the side the gun turns with the arm's swing: level, pointing
            # where the character runs, with the arm stretched forward, 45 degrees down
            # with it back
            reach = [h["fist"][0] * (-1 if d == "left" else 1) for h in hands if h]
            swing = (min(reach), max(reach)) if reach else None
            for i, f in enumerate(frames):
                T = (anim, d, f)
                hand = hands[i]
                if hand is None:
                    # the arm swung wholly behind the body: the gun stays where the hand
                    # was the last frame it showed, behind the body too
                    seen = next(h for k in range(1, len(hands)) if (h := hands[i - k]))
                    hand = dict(seen, size=0)
                G = hand["fist"]
                if side:
                    s = -1 if d == "left" else 1
                    if anim == "run" and swing and swing[1] > swing[0]:
                        t = (G[0] * s - swing[0]) / (swing[1] - swing[0])
                        a = RUN_ANGLES[-1] + t * (RUN_ANGLES[0] - RUN_ANGLES[-1])
                        ang = min(RUN_ANGLES, key=lambda c: abs(c - a))
                    else:
                        ang = min(carry_angle(hand["forearm"]), WALK_MAX_ANGLE)
                    behind = False
                    grip = G
                else:
                    # straight down, seen edge-on (its flat side faces the leg): the grip
                    # is inside the fist, so only the rest shows, coming out of the bottom
                    # of the fist. Away from the viewer the gun is in front of the body and
                    # the hand, so drawn behind them: only the part that sticks out shows.
                    ang = None
                    behind = hand["size"] < HIDDEN_ARM or d == "up"
                    grip = self.edge_place(hand)
                    if not behind:
                        # towards the viewer it is held in front of the hand, drawn over
                        # it: only the barrel shows below the fist
                        grip = (grip[0], grip[1] - (len(self.spec["edge"]) - CARRY_BARREL))
                if ang is None:
                    gun = self.gun_layer(f"{self.w}_edge", grip, 1)
                else:
                    gun = self.gun_layer(self.view(ang), grip, s)
                body = L(self.frame_piece(*T))
                if behind:
                    layers = [gun, body]
                elif side:
                    layers = [body, gun, L(self.fist(T, G))]
                else:
                    layers = [body, gun]
                muzzle = (self.edge_muzzle(grip) if ang is None else self.hand_muzzle(ang, grip, s))
                seq.append({"t": ms, "layers": layers, "points": {"muzzle": muzzle}})
            out[d] = seq
        return {"label": action[1], "loop": True, "directions": out}

    def shoot_hand(self, script):
        """One-handed shot: the gun arm straight out towards the target, the other hand on
        the hip (LPC's archer after the release, `shoot_*_10`: from the side the arm points
        at the target at shoulder height, the gun level in the fist, drawn again over the
        grip; towards the viewer the fist is out at shoulder height and the gun, muzzle at
        the viewer, is in front of it; away from the viewer the arm is hidden in front of
        the body, the frame mirrored so it is the right one, and the gun peeks out behind
        the head). Arms as drawn. Recoil: the body rocks back a pixel and the muzzle flips
        up; the pistol ejects a casing to the shooter's right."""
        out = {}
        for d in DIRS:
            T = ("shoot", d, HAND_SHOOT_FRAME)
            parts = self.hand_parts(T, split=False)
            seq = []
            for st in script:
                layers, muzzle = self.hand_pose(T, st, parts)
                fr = {"t": st["t"], "layers": layers, "points": {"muzzle": muzzle}}
                if st.get("events"): fr["events"] = st["events"]
                seq.append(fr)
            out[d] = seq
        return {"label": f"{self.spec['label']} shoot", "loop": False, "directions": out}

    def hand_parts(self, T, split):
        """The character of a one-handed shot frame T as (role, layer) pairs: whole for the
        shot (`body`), cut into legs, torso and arms for aiming (`split`). Away from the
        viewer it is mirrored, so the arm hidden in front of the body is the right one,
        and the right arm of the rifles' pose (`shoot_up_6`) holds the gun up by the head."""
        d = T[1]; sx = -1 if d == "up" else 1
        side = d in ("left", "right")
        if side:                          # the walk's head: the hair as it hangs walking
            head, back = self.walk_head(T, ("walk", d, 0))
        else:
            head, back = L(self.head_piece(T), sx=sx), L(self.piece("headback", *T, fill=FILL), sx=sx)
        P = [("back", back), ("back", L(self.piece("gearback", *T, fill=FILL), sx=sx))]
        gear = L(self.piece("gear", *T, fill=FILL), sx=sx)
        if split:
            legs, torso, arms = self.split_pose(T)
            P += [("legs", L(legs, sx=sx)), ("torso", L(torso, sx=sx)), ("torso", gear), ("arms", L(arms, sx=sx))]
        else:
            P += [("body", L(self.piece("body", *T, erase=[], fill=FILL), sx=sx)), ("torso", gear)]
        if d == "up":
            P.append(("head", self.hair_fill(T, sx)))
            P.append(("arms", self.up_gun_arm(T)[0]))
        P.append(("head", head))
        return P

    def hand_gun(self, T, st):
        """Where a one-handed shot's gun goes in frame T at step st (flip and recoil): the
        layers drawn behind the character, after it, the muzzle and the recoil offset."""
        d = T[1]
        rise = int(round(-st["flip"] / 8.0))                    # the muzzle flips up
        if d in ("left", "right"):
            s = -1 if d == "left" else 1
            parts = arm_parts(self.bt, *T)
            arm = max(parts[:2], key=lambda p: p[:, 1].max() * s)  # the one pointing at the target
            tip = arm[:, 1].max() if s > 0 else arm[:, 1].min()
            fistpx = arm[np.abs(arm[:, 1] - tip) <= 3]
            F = (int(round(fistpx[:, 1].mean())), int(round(fistpx[:, 0].mean())))
            G = (F[0], F[1] - self.spec.get("shootlift", 0))     # the barrel over the fist
            k = st["kick"] * s
            prop = self.w if not st["flip"] else f"{self.w}_u{-st['flip']}"
            after = [self.gun_layer(prop, (G[0] + k, G[1]), s), L(self.fist(T, F), k)]
            port = self.spec["port"]
            if st.get("shell") and port:
                sdx, sdy, srot = st["shell"]
                ex = G[0] + k + port[0] * s; ey = G[1] + port[1]
                after.append(L(shell_name(self.w), ex + sdx * s - 1, ey + sdy - 1, srot))
            return [], after, self.hand_muzzle(st["flip"], (G[0] + k, G[1]), s), (k, 0)
        ky = (-1 if d == "down" else 1) if st["kick"] else 0    # pushed towards the shooter's back
        side = -1 if d == "down" else 1                         # the shooter's right, on screen
        if d == "down":
            # the right fist out at shoulder height, the gun pointing at the viewer in front
            # of it: the muzzle over the top of the fist, the fingers showing under it
            arm = min(arm_parts(self.bt, *T)[:2], key=lambda p: p[:, 1].mean())
            fistpx = arm[arm[:, 1] <= arm[:, 1].min() + 3]
            G = (int(round(fistpx[:, 1].mean())), int(round(fistpx[:, 0].mean())))
            prop = f"{self.w}_front"
            _, pv = self.props[prop]
            gun = L(prop, G[0] - pv[0], G[1] - pv[1] + ky - rise)
            before, after = [], [gun]
            bx, by = self.spec["bore"]
            muzzle = [G[0] - pv[0] + bx, G[1] - pv[1] + by + ky - rise]
        else:
            # in the raised right hand, in front of it (behind it on screen): the top of the
            # gun shows over the fist, by the right side of the head
            _, (hx, hy) = self.up_gun_arm(T)
            G = (hx + UP_GUN[0], hy + UP_GUN[1])
            prop = f"{self.w}_back"
            _, pv = self.props[prop]
            gun = L(prop, G[0] - pv[0], G[1] - pv[1] + ky - rise)
            before, after = [gun], []
            muzzle = [G[0], G[1] - pv[1] + ky - rise]
        port = (G[0], G[1] - pv[1] + ky - rise)
        if st.get("shell") and self.spec["port"]:
            sdx, sdy, srot = st["shell"]
            after.append(L(shell_name(self.w), port[0] - side * sdx - 1, port[1] + sdy - 1, srot))
        return before, after, muzzle, (0, ky)

    def hand_pose(self, T, st, parts):
        """A frame of the one-handed shot: the character (`hand_parts`) rocked by the recoil,
        the gun before or after it."""
        before, after, muzzle, (kx, ky) = self.hand_gun(T, st)
        return before + [moved(l, kx, ky) for _, l in parts] + after, muzzle

    # ------------------------------------------------------------- pieces for aiming
    def head_piece(self, S):
        """The head group of frame S. Facing the viewer or from the side, the locks of long
        hair LPC lets hang in the air beside some poses are dropped below the chin
        (`onBody`: they stay where they lie over the body); away from the viewer the hair
        hangs over the back, wider than it, and is kept whole."""
        if S[1] == "up":
            return self.piece("head", *S)
        return self.piece("head", *S, onBody=chin(self.bt, *S))

    def hair_fill(self, S, sx=1):
        """Away from the viewer LPC cuts long hair flat where a pose's bow arm is: from the
        waist down the standing frame's hair (`walk_up_0`) goes under the pose's, so it
        keeps its natural edge. A layer (mirrored with the pose), or None for short hair."""
        W = ("walk", "up", 0)
        hyS = head_anchor(self.bt, *S)[1]; hyW = head_anchor(self.bt, *W)[1]
        if sx < 0:
            dx = mirrored_head_anchor(self.bt, *S)[0] - mirrored_head_anchor(self.bt, *W)[0]
        else:
            dx = head_anchor(self.bt, *S)[0] - head_anchor(self.bt, *W)[0]
        dy = hyS - hyW
        # from a little above the waist, but not over the pose's arms (drawn over it, the
        # hair would hide them): the arms with a pixel around, where they land in the fill;
        # the pixel around only inside the body's outline (outside it nothing else is drawn)
        arms = bare_arms(self.bt, *S)
        ring = arms.copy()
        for oy in (-1, 0, 1):
            for ox in (-1, 0, 1):
                ring |= np.roll(np.roll(arms, oy, 0), ox, 1)
        body = base_cell(os.path.join(SHEETS, mask_reference(self.bt)["body"], S[0] + ".png"), S[1], S[2])[..., 3] > 0
        ring &= body | arms
        ys, xs = np.where(ring)
        hole = np.zeros((64, 64), bool)
        xw = xs + dx if sx < 0 else xs - dx; yw = ys - dy
        ok = (xw >= 0) & (xw < 64) & (yw >= 0) & (yw < 64)
        hole[yw[ok], xw[ok]] = True
        tag = f"hairfill-{S[0]}{S[2]}" + ("m" if sx < 0 else "")
        fill = self.named(pname(*W, tag), "head", *W,
                          erase=[[0, 0, 64, hyS + HAIRFILL_FROM - dy]] + mask_runs(hole))
        return L(fill, dx, dy, 0, sx)

    def borrowed_arm(self, A, right, kind):
        """An arm cut from frame A (the one on the viewer's right or left): the arm mask's
        pixels and, above its rows, the bare arm's. The piece and the arm's pixels."""
        parts = [p for p in components(bare_arms(self.bt, *A)) if len(p) >= 8]
        part = (max if right else min)(parts, key=lambda p: p[:, 1].mean())
        top = mask_reference(self.bt)["rows"][0]
        m = np.zeros((64, 64), bool); m[part[:, 0], part[:, 1]] = True
        low = m.copy(); low[:top] = False
        high = m.copy(); high[top:] = False
        ys, xs = np.where(low)
        rects = [[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]] if len(xs) else []
        return self.named(pname(*A, kind), "arms", *A, rects=rects, whole=mask_runs(high)), part

    def torso_edge(self, S, right, mirror=False):
        """The torso's outer edge (no arms) at the shoulders of frame S."""
        hy = head_anchor(self.bt, *S)[1]
        rows = torso_rows(self.bt, *S, slice(hy + 20, hy + 25), mirror)
        xs = np.where(rows.any(0))[0]
        return int(xs.max() if right else xs.min())

    def up_gun_arm(self, T):
        """Away from the viewer the one-handed shot's gun arm: the right arm of `shoot_up_6`
        (raised, the hand by the head), on the right shoulder of the mirrored frame T. The
        layer and where the hand's top is."""
        A = ("shoot", "up", 6)
        arm, part = self.borrowed_arm(A, right=True, kind="gunarm")
        dx = self.torso_edge(T, True, mirror=True) - self.torso_edge(A, True) - UP_ARM_INSET
        top = part[part[:, 0] <= part[:, 0].min() + 2]
        return L(arm, dx), (int(round(float(top[:, 1].mean()))) + dx, int(part[:, 0].min()))

    def up_elbow(self, S):
        """Away from the viewer the left arm the bow pose (`shoot_up_6`) hides in front of
        the body: `spellcast_up_2`'s, its elbow out, drawn behind the torso, so the hand is
        forward on the gun."""
        A = ("spellcast", "up", 2)
        arm, _ = self.borrowed_arm(A, right=False, kind="elbow")
        return L(arm, self.torso_edge(S, False) - self.torso_edge(A, False) + UP_ELBOW_OUT)

    def split_pose(self, S, arms=True):
        """A whole frame in parts for aiming: the legs (from `cut` down), the torso and the
        arms (all of them, raised hands too), so a breath can move the torso and the head
        while the arms, the hands and the gun stay; unmoved, they are the frame as drawn."""
        cut = head_anchor(self.bt, *S)[1] + AIM_CUT
        # the arms with a pixel around them: cut out, the outline they share with the torso
        # would otherwise be left as specks the clean-up drops
        m = bare_arms(self.bt, *S)
        ring = m.copy()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                ring |= np.roll(np.roll(m, dy, 0), dx, 1)
        runs = mask_runs(ring)
        legs = self.named(pname(*S, "aim-legs"), "body", *S, erase=EVERYWHERE, whole=[[0, 0, 64, cut]] + runs)
        torso = self.named(pname(*S, "aim-torso"), "body", *S, erase=EVERYWHERE,
                           whole=runs + [[0, cut, 64, 64]], fill=FILL)
        if not arms:                       # the arms' mask instead, to cut them up
            return legs, torso, ring
        arms = self.named(pname(*S, "aim-arms"), "arms", *S, rects="all", whole=runs)
        return legs, torso, arms

    # ------------------------------------------------------------- aiming: the held shoot pose
    def held(self, d):
        """The shoot's held pose of direction d (no recoil, no shell) as (role, layer)
        pairs in draw order, and the muzzle. Roles: `back` (back hair and back gear),
        `legs`, `torso` (with the gear), `arms`, `gun`, `head`. Unmoved, they draw the
        shot's first frame exactly; breathing moves `back`, `torso` and `head` (the arms,
        the hands and the gun stay), walking moves everything but the legs, as one block."""
        if self.spec.get("hand"):
            T = ("shoot", d, HAND_SHOOT_FRAME)
            parts = self.hand_parts(T, split=True)
            before, after, muzzle, _ = self.hand_gun(T, dict(t=1, kick=0, flip=0))
            return [("gun", l) for l in before] + parts + [("gun", l) for l in after], muzzle, T, d == "up"
        if d in ("left", "right"):
            return self.held_side(d)
        # towards or away from the viewer, as `shoot_vertical` draws it
        c = SHOOT[d]; S = c["S"]
        prop = self.prop(c["gun"]); img, pv = self.props[prop]
        gun = L(prop, c["at"][0] - pv[0], c["at"][1] - pv[1])
        muzzle = (self.aim_muzzle(c["at"]) if prop.endswith("_aim")
                  else [c["at"][0], c["at"][1] - img.shape[0] // 2])
        legs, torso, arms = self.split_pose(S)
        P = [("back", L(self.piece("headback", *S, fill=FILL))), ("back", L(self.piece("gearback", *S, fill=FILL)))]
        if d == "up":
            P.insert(0, ("gun", gun))
            P.append(("arms", self.up_elbow(S)))
        P += [("legs", L(legs)), ("torso", L(torso)), ("torso", L(self.piece("gear", *S, fill=FILL))), ("arms", L(arms))]
        if d == "down":
            P.append(("gun", gun))
        else:
            P.append(("head", self.hair_fill(S)))
        P.append(("head", L(self.head_piece(S))))
        return P, muzzle, S, False

    def held_side(self, d):
        """From the side, the shot's pose (`side_pose`)."""
        P, G, S = self.side_pose(d)
        sx = 1 if d == "right" else -1
        mz = self.spec["muzzle"]
        return P, [G[0] + mz[0] * sx, G[1] + mz[1] - 1], S, False

    def aim(self):
        """Standing, aiming: the held pose, breathing (`AIM_SCRIPT`): the whole upper body
        (torso, head, arms, hands and gun, one rigid block) a pixel lower and back; the legs
        stay."""
        out = {}
        for d in DIRS:
            parts, muzzle, _, _ = self.held(d)
            seq = []
            for st in AIM_SCRIPT:
                b = st["breath"]
                seq.append({"t": st["t"],
                            "layers": [l if role in STILL else moved(l, 0, b) for role, l in parts],
                            "points": {"muzzle": [muzzle[0], muzzle[1] + b]}})
            out[d] = seq
        return {"label": f"{self.spec['label']} aim", "loop": True, "directions": out}

    def aim_walk(self, ms, back=False, strafe=None):
        """Walking while aiming: the held pose's upper body as one rigid block (torso, arms,
        gun and head, the hands on the gun) over LPC's walk legs (frames 1-8, the legs of
        `<w>_walk`), bobbing with LPC's walk (a pixel down where its head goes down), its
        waist set on the walk's hips (`waist_dx`). The walk's own waist (belt, waistband)
        goes over the bottom of the torso (cut `WALK_WAIST` rows higher), so the join is
        LPC's. `back`: the same frames in reverse, walking backwards. `strafe`
        ("right" or "left", the shooter's own side): the legs walk that way, across the
        aim (facing the viewer, stepping to the right walks to the left of the screen)."""
        out = {}
        for face in DIRS:
            parts, muzzle, S, mirror = self.held(face)
            d = STRAFE[strafe][face] if strafe else face        # the way the legs walk
            dx = waist_dx(self.bt, S, d, mirror)
            # from the side the walk's near hand swings over the hips and the far thigh, and
            # cut out it leaves holes there: the hips of a frame where both arms are up off
            # them (a band under the waist), drawn under the walking legs and dipping with
            # them, fill them
            W = (HIPS_FRAME[0], d, HIPS_FRAME[1]); hyW = head_anchor(self.bt, *W)[1]
            hips = (self.named(pname(*W, "aim-hips"), "body", *W, erase=EVERYWHERE,
                               whole=[[0, 0, 64, hyW + 28], [0, hyW + HIPS_BAND, 64, 64]], fill=FILL)
                    if d in ("left", "right") else None)
            # the torso that walks ends where the walk's waist begins
            parts = [(role, L(self.walk_torso(l["p"]), *[l.get(k, dv) for k, dv in
                                                        (("x", 0), ("y", 0), ("r", 0), ("sx", 1))]))
                     if l["p"].endswith(".aim-torso") else (role, l) for role, l in parts]
            # the walk's legs go after the torso (and the gear on it), before the arms
            at = next(i for i, (role, _) in enumerate(parts) if role == "legs")
            end = at + 1
            while end < len(parts) and parts[end][0] == "torso":
                end += 1
            hy0 = head_anchor(self.bt, "walk", d, 0)[1]
            seq = []
            for f in range(1, 9):
                T = ("walk", d, f)
                hyT = head_anchor(self.bt, *T)[1]
                bob = hyT - hy0
                legs = [L(self.piece("lower", *T, cut=hyT + 28))]
                if hips and self.hand_over_hips(T, W):
                    legs.insert(0, L(hips, 0, hyT - hyW))
                layers = []
                for i, (role, l) in enumerate(parts):
                    if role != "legs":
                        layers.append(moved(l, dx, bob))
                    if i == end - 1:
                        layers += legs
                seq.append({"t": ms, "layers": layers, "points": {"muzzle": [muzzle[0] + dx, muzzle[1] + bob]}})
            out[face] = seq[::-1] if back else seq
        kind = f"strafe_{strafe}" if strafe else ("back" if back else "walk")
        return {"label": AIM_LABELS[kind].format(self.spec["label"]), "loop": True, "directions": out}

    def hand_over_hips(self, T, W):
        """Whether walk frame T's arm lies over the hips band of frame W (cut out, it
        leaves holes there; elsewhere the band would show behind narrower hips)."""
        hyT = head_anchor(self.bt, *T)[1]; hyW = head_anchor(self.bt, *W)[1]
        body = base_cell(os.path.join(SHEETS, mask_reference(self.bt)["body"], W[0] + ".png"), W[1], W[2])[..., 3] > 0
        band = np.zeros((64, 64), bool)
        band[hyW + 28:hyW + HIPS_BAND] = True
        band &= body & ~bare_arms(self.bt, *W)
        band = np.roll(band, hyT - hyW, 0)
        return int((bare_arms(self.bt, *T) & band).sum()) >= HIPS_MIN

    def walk_torso(self, name):
        """The aiming torso `name` ending `WALK_WAIST` rows higher, for walking."""
        rec = dict(self.pieces[name])
        cut = head_anchor(self.bt, rec["anim"], rec["dir"], rec["frame"])[1] + AIM_CUT
        rec["whole"] = [r for r in rec["whole"] if r != [0, cut, 64, 64]] + [[0, cut - WALK_WAIST, 64, 64]]
        walk = name.replace(".aim-torso", ".aim-torso-walk")
        self.pieces[walk] = rec
        return walk

    # ------------------------------------------------------------- melee with the gun
    def whole_frame(self, anim, d, f):
        """A whole frame of the standard sheet, with the recipe (the pivot) another
        definition already gave that name, so one name keeps one recipe."""
        name = f"{anim}_{d}_{f}"
        rec = OTHER_FRAMES.get((self.bt, name))
        if rec:
            self.pieces[name] = dict(rec)
            return name
        return self.frame_piece(anim, d, f)

    def view(self, a, whip=False):
        """The side view turned `a` degrees (clockwise, muzzle down when positive), pre-turned
        like the carry and recoil views and added to the props the first time a frame
        draws it: `<w>_d<a>` / `<w>_u<a>` for a handgun, `<w>_r<a>` / `<w>_rn<a>` for a long
        gun (with its pump in place). `whip`: a handgun's `whipside` drawing when it has one
        (`<w>_wd<a>` / `<w>_wu<a>`)."""
        a = int(a)
        art = "whipside" if whip and "whipside" in self.spec else "side"
        if a == 0 and art == "side":
            return self.w
        if self.spec.get("hand"):
            tag = "w" if art == "whipside" else ""
            name = f"{self.w}_{tag}d{a}" if a >= 0 else f"{self.w}_{tag}u{-a}"
            inner = grid(self.spec[art])
        else:
            name = f"{self.w}_r{a}" if a > 0 else f"{self.w}_rn{-a}"
            inner = full_side_inner(self.spec)
        if name not in self.props:
            self.props[name] = rotate_ss(inner, a, self.spec["grip"])
        return name

    def front_view(self):
        """Muzzle towards the viewer, upright, pivot on its centre (long guns; a handgun's
        `<w>_front` pivots on its grip)."""
        name = f"{self.w}_front"
        if name not in self.props:
            img = outline(grid(self.spec["front"]))
            self.props[name] = (img, (img.shape[1] // 2, img.shape[0] // 2))
        return name

    def art_point(self, a, G, sx, p):
        """Where pixel p of the side art (inner pixels) lands when the view turned `a` and
        mirrored by sx has its grip on G."""
        gx, gy = self.spec["grip"]
        vx, vy = turned((p[0] - gx, p[1] - gy), a)
        return [int(round(G[0] + sx * vx)), int(round(G[1] + vy))]

    def side_gun(self, a, F, sx, anchor):
        """The side view turned `a` and mirrored by sx with its art pixel `anchor` on cell
        pixel F: its layers (the pump too when it is not part of the view) and its grip."""
        prop = self.view(a)
        gx, gy = self.spec["grip"]
        vx, vy = turned((anchor[0] - gx, anchor[1] - gy), a)
        G = (F[0] - int(round(sx * vx)), F[1] - int(round(vy)))
        layers = [self.gun_layer(prop, G, sx)]
        if a == 0 and f"{self.w}_forend" in self.props:
            _, fpv = self.props[f"{self.w}_forend"]
            layers.append(L(f"{self.w}_forend", G[0] - fpv[0] + (1 if sx < 0 else 0), G[1] - fpv[1], 0, sx))
        return layers, G

    def butt(self):
        """Rifle-butt strike (`BUTT`): from the aiming pose, the gun pulled back to the hip
        still pointing forward (the torso a pixel back), turned through an in-between
        (stock low and forward, a smear behind it), and driven forward with the stock
        leading at head height (LPC's archer, both hands up on the gun, the torso two pixels
        forward), a two-pixel recoil, then the aiming pose again. Towards the viewer the
        stock ends at the middle of the chest seen end-on (`<w>_buttend`, a light butt
        plate); away from the viewer it rises over the right shoulder."""
        out = {}
        for d in DIRS:
            seq = []; prev = None
            parts, aim_muzzle, _, _ = self.held(d)
            for i, (st, step) in enumerate(zip(BUTT_SCRIPT, BUTT[d if d != "left" else "right"])):
                if step is None:                                   # the aiming pose
                    layers = [l for _, l in parts]
                    points = {"muzzle": list(aim_muzzle), "end": None}
                elif d in ("left", "right"):
                    layers, points = self.butt_side(d, step)
                elif d == "down":
                    layers, points = self.butt_down(step)
                else:
                    layers, points = self.butt_up(step)
                end_pt = points.pop("end")
                pivot = points.pop("pivot", None) or BUTT_PIVOT
                if st.get("smear") and prev and end_pt and d in ("left", "right"):
                    smear = self.smear(f"butt_{d}", prev, end_pt, pivot, BUTT_SMEAR)
                    gun = next(i for i, l in enumerate(layers) if l["p"] in self.props)
                    if smear: layers.insert(gun, smear)
                prev = end_pt
                fr = {"t": st["t"], "layers": layers, "points": points}
                if st.get("events"):
                    fr["events"] = st["events"]
                    points["hit"] = list(end_pt)
                seq.append(fr)
            out[d] = seq
        return {"label": f"{self.spec['label']} butt strike", "loop": False, "directions": out}

    def side_hands(self, T, step, s):
        """The two fists of a side frame (the leading, far one and the near one) and the
        pieces drawn again over the gun: the far fist, and the near arm."""
        side = (lambda p: p) if s > 0 else (lambda p: (63 - p[0], p[1]))
        F = find_fist(self.bt, *T, side(step["front"]))
        B = find_fist(self.bt, *T, side(step["rear"]))
        top = mask_reference(self.bt)["rows"][0]
        fr = [F[0] - 5, F[1] - 4, F[0] + 6, F[1] + 5]
        fist = self.named(pname(*T, "gunfist"), "arms", *T, rects=[fr], **({"whole": [fr]} if fr[1] < top else {}))
        parts = [p for p in components(bare_arms(self.bt, *T)) if len(p) >= 8]
        near = min(parts, key=lambda p: np.hypot(p[:, 1] - B[0], p[:, 0] - B[1]).min())
        m = np.zeros((64, 64), bool); m[near[:, 0], near[:, 1]] = True
        low = m.copy(); low[:top] = False; high = m.copy(); high[top:] = False
        ys, xs = np.where(low)
        rects = [[int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1]] if len(xs) else []
        arm = self.named(pname(*T, "neararm"), "arms", *T, rects=rects, **({"whole": mask_runs(high)} if high.any() else {}))
        return F, B, fist, arm

    def butt_side(self, d, step):
        s = 1 if d == "right" else -1
        if "block" in step:
            return self.butt_lunge(d, step, s)
        anim, f = step["f"]
        T = (anim, d, f)
        F, B, fist, near = self.side_hands(T, step, s)
        k = step.get("dx", 0) * s
        if step["turn"] == "forward":
            # the gun as aimed, pulled back: the support grip in the far fist, the barrel
            # forward along the line from the near fist
            sx = s
            a = 5 * round(math.degrees(math.atan2(F[1] - B[1], sx * (F[0] - B[0]))) / 5)
            guns, G = self.side_gun(a, F, sx, self.spec["grip"])
        else:
            sx = -s                                            # reversed: the stock leads
            a = step["a"] if "a" in step else 5 * round(math.degrees(math.atan2(B[1] - F[1], sx * (B[0] - F[0]))) / 5)
            guns, G = self.side_gun(a, F, sx, BUTT_HOLD[self.w])
        gx, gy = self.spec["grip"]; mx, my = self.spec["muzzle"]
        end = self.art_point(a, G, sx, BUTT_END[self.w])
        points = {"muzzle": self.art_point(a, G, sx, (gx + mx, gy + my)), "end": [end[0] + k, end[1]]}
        points["muzzle"][0] += k
        body, head = self.frame_parts(T)
        guns = [moved(l, k) for l in guns]
        layers = [moved(l, k) for l in body] + guns + [L(fist, k), L(near, k)] + [moved(l, k) for l in head]
        hx, hy = head_anchor(self.bt, *T)
        points["pivot"] = (hx + head_width(self.bt, *T) / 2 + k, hy + 20)
        return layers, points

    def butt_lunge(self, d, step, s):
        """A butt-strike step from the side built on the aiming pose (`side_pose`: both
        hands on the gun at the chest and face, the eye over it): the gun turned `a`
        degrees, reversed (`rev`: the stock leads, the barrel back over the shoulder),
        the upper body moved `block` (x forward, y down) and, with `legs`, standing on
        that LPC frame's legs (a lunge: the front leg forward, the back leg stretched),
        their hips under the waist; without, on the aiming legs."""
        parts, G0, S = self.side_pose(d)
        F = (G0[0] + SIDE_REACH * s, G0[1] + SIDE_LIFT)       # the far fist
        bx, by = step["block"][0] * s, step["block"][1]
        a = step.get("a", 0); sx = -s if step.get("rev") else s
        anchor = BUTT_HOLD[self.w] if step.get("rev") else self.spec["grip"]
        guns, G = self.side_gun(a, F, sx, anchor)
        legs = None
        if "legs" in step:
            T = (step["legs"][0], d, step["legs"][1])
            hyS = head_anchor(self.bt, *S)[1]; hyT = head_anchor(self.bt, *T)[1]
            # the lunge's hips under the aiming torso's waist (their middles)
            a_ = torso_rows(self.bt, *S, slice(hyS + 25, hyS + 28))
            b_ = torso_rows(self.bt, *T, slice(hyT + 28, hyT + 31))
            ca = np.where(a_.any(0))[0]; cb = np.where(b_.any(0))[0]
            ox = int(round((ca.min() + ca.max()) / 2 - (cb.min() + cb.max()) / 2)) + bx
            oy = (hyS - hyT) + by
            legs = [L(self.piece("lower", *T, cut=hyT + 28), ox, oy)]
            parts = [(role, L(self.walk_torso(l["p"]), l.get("x", 0), l.get("y", 0)))
                     if l["p"].endswith(".aim-torso") else (role, l) for role, l in parts]
        # reversed, the gun and the hands on it go up towards the head (`BUTT_RAISE`): the
        # stock leads at face height, the barrel goes back across the face, over it
        up = BUTT_RAISE if step.get("rev") else 0
        layers = []; placed = False
        for i, (role, l) in enumerate(parts):
            if role == "legs":
                if legs is None:
                    layers.append(l)
                continue
            if role == "gun":
                if not placed:
                    layers += [moved(g, bx, by - up) for g in guns]; placed = True
                continue
            layers.append(moved(l, bx, by - (up if role == "arms" else 0)))
            nxt = parts[i + 1][0] if i + 1 < len(parts) else None
            if legs and role == "torso" and nxt != "torso":
                layers += legs; legs = []
        gx, gy = self.spec["grip"]; mx, my = self.spec["muzzle"]
        end = self.art_point(a, G, sx, BUTT_END[self.w] if step.get("rev") else (gx + mx, gy + my))
        mz = self.art_point(a, G, sx, (gx + mx, gy + my))
        hx, hy = head_anchor(self.bt, *S)
        points = {"muzzle": [mz[0] + bx, mz[1] + by - up], "end": [end[0] + bx, end[1] + by - up],
                  "pivot": (hx + head_width(self.bt, *S) / 2 + bx, hy + 20 + by)}
        return layers, points

    def butt_down(self, step):
        anim, f = step["f"]
        T = (anim, "down", f)
        H = find_fist(self.bt, *T, step["hands"], reach=4)
        hands = self.named(pname(*T, "gunhands"), "arms", *T, rects=[[H[0] - 6, H[1] - 3, H[0] + 7, H[1] + 4]])
        body, head = self.frame_parts(T)
        if step.get("buttend"):
            # end-on at the viewer, in front of the chest, over the hands
            prop = self.butt_end(); img, pv = self.props[prop]
            C = (H[0] + step["buttend"][0], H[1] + step["buttend"][1])
            layers = body + [L(hands), L(prop, C[0] - pv[0], C[1] - pv[1])] + head
            return layers, {"muzzle": [C[0], C[1]], "end": [C[0], C[1]]}
        # seen from its butt, its far end up behind the head (like LPC's spear)
        prop = f"{self.w}_back"; img, pv = self.props[prop]
        C = (H[0], H[1] + step.get("dy", 0) - 1)
        h = img.shape[0] // 2
        layers = body + [L(prop, C[0] - pv[0], C[1] - pv[1]), L(hands)] + head
        return layers, {"muzzle": [C[0], C[1] - h], "end": [C[0], C[1] + h]}

    def butt_up(self, step):
        anim, f = step["f"]
        T = (anim, "up", f)
        hx, hy = head_anchor(self.bt, *T)
        ox, oy = step["at"]
        prop = self.front_view(); img, pv = self.props[prop]
        C = (hx + ox, hy + oy)
        h = img.shape[0] // 2
        body, head = self.frame_parts(T)
        # in front of the body, so behind it on screen: only the stock shows
        return [L(prop, C[0] - pv[0], C[1] - pv[1])] + body + head, {"muzzle": [C[0], C[1] + h], "end": [C[0], C[1] - h]}

    def butt_end(self):
        """The stock seen end-on (`buttend` art: the butt plate in its rim), outlined."""
        name = f"{self.w}_buttend"
        if name not in self.props:
            img = outline(grid(self.spec["buttend"]))
            self.props[name] = (img, (img.shape[1] // 2, img.shape[0] // 2))
        return name

    def whip(self):
        """Pistol-whip: a downward chop of the gun hand, LPC's own frames (`WHIP`), the gun
        turned with the swing: cocked up over the raised fist, swung over on the hit (the
        forearm below the horizontal, the barrel pointing down, held), a light smear from
        the wind-up to the hit. From the side LPC's slash played backwards from its raised
        arm; away from the viewer the arm out to the side and then up by the head, the gun
        pointing forward over the fist; towards the viewer the archer's hand raised by the
        head, chopping down across the chest (the right arm of `spellcast_down_2`, the fist
        at the middle of the chest, on the aiming pose's body). The heads stay at one
        height; the locks of hair that hang in the air are dropped as when aiming."""
        out = {}
        for d in DIRS:
            seq = []; prev = None
            for st, step in zip(WHIP_SCRIPT, WHIP["right" if d == "left" else d]):
                layers, points = self.whip_frame(d, step)
                pivot = points.pop("pivot")
                if st.get("smear") and prev:
                    smear = self.smear(f"whip_{d}", prev["muzzle"], points["muzzle"], pivot)
                    gun = next(i for i, l in enumerate(layers) if l["p"].startswith(self.w))
                    if smear: layers.insert(gun, smear)
                fr = {"t": st["t"], "layers": layers, "points": points}
                if st.get("events"):
                    fr["events"] = st["events"]
                    points["hit"] = list(points["grip"])
                prev = dict(points)
                points.pop("grip")
                seq.append(fr)
            out[d] = seq
        return {"label": f"{self.spec['label']} whip", "loop": False, "directions": out}

    def frame_parts(self, T, sx=1, erase=None):
        """A whole frame as its layer groups (back hair, back gear, body, gear, head), so
        the head can drop the locks of hair that hang in the air (`head_piece`); `erase`
        takes an arm out of the body (its arm pixels in those rects)."""
        body = (self.named(pname(*T, "noarm"), "body", *T, erase=erase, fill=FILL) if erase
                else self.piece("body", *T, erase=[], fill=FILL))
        return ([L(self.piece("headback", *T, fill=FILL), sx=sx), L(self.piece("gearback", *T, fill=FILL), sx=sx),
                 L(body, sx=sx), L(self.piece("gear", *T, fill=FILL), sx=sx)],
                [L(self.head_piece(T), sx=sx)])

    def whip_frame(self, d, step):
        anim, f = step["f"]
        T = (anim, d, f)
        s = -1 if d == "left" else 1
        hint = step["hint"] if s > 0 else (63 - step["hint"][0], step["hint"][1])
        if step.get("arm"):
            # the frame's own gun arm swapped for another frame's, set on the shoulder
            A = (step["arm"][0], d, step["arm"][1])
            own = [p for p in components(arm_mask(self.bt, *T)) if len(p) >= 8]
            mine = min(own, key=lambda p: p[:, 1].mean())          # the viewer's left: the right arm
            box = [int(mine[:, 1].min()) - 1, int(mine[:, 0].min()) - 1, int(mine[:, 1].max()) + 2, 64]
            body, head = self.frame_parts(T, erase=[box])
            arm, _ = self.borrowed_arm(A, right=False, kind="gunarm")
            dx = self.torso_edge(T, False) - self.torso_edge(A, False)
            hand = [L(arm, dx)]                                   # drawn over the gun's grip
            F = find_fist(self.bt, *A, hint)
            F = (F[0] + dx, F[1])
        else:
            body, head = self.frame_parts(T)
            hand = []
            F = find_fist(self.bt, *T, hint)
        view = step["view"]
        if view == "side":
            sx = s * step.get("sx", 1)
            gun = self.gun_layer(self.view(step["a"], whip=True), F, sx)
            muzzle = self.hand_muzzle(step["a"], F, sx)
        elif view == "front":                              # muzzle at the viewer, over the fist
            prop = f"{self.w}_front"; _, pv = self.props[prop]
            gun = L(prop, F[0] - pv[0], F[1] - pv[1])
            bx, by = self.spec["bore"]
            muzzle = [F[0] - pv[0] + bx, F[1] - pv[1] + by]
        elif view == "back":                               # muzzle away, over the fist
            prop = f"{self.w}_back"; _, pv = self.props[prop]
            ox, oy = step.get("at", (0, 0))
            gun = L(prop, F[0] + ox - pv[0], F[1] + oy - pv[1])
            muzzle = [F[0] + ox, F[1] + oy - pv[1]]
        else:                                              # edge-on, hanging from the fist
            m = bare_arms(self.bt, *T)
            ys, xs = np.where(m[max(0, F[1] - 3):F[1] + 4, max(0, F[0] - 3):F[0] + 4])
            by = F[1] - 3 + int(ys.max()) if len(ys) else F[1] + 2
            bot = xs[ys == ys.max()] + F[0] - 3 if len(ys) else np.array([F[0]])
            G = self.edge_place({"bottom": (float(bot.mean()), by)})
            rim = f"{self.w}_edgerim"              # over dark trousers: rimmed
            if rim not in self.props: self.props[rim] = rimmed(*self.props[f"{self.w}_edge"])
            gun = self.gun_layer(rim, G, 1)
            muzzle = self.edge_muzzle(G)
        if step.get("behind"):
            layers = [gun] + body + head
        elif hand:
            layers = body + [gun] + hand + head
        elif view == "side":
            r = fist_rect(F)
            # a raised fist is above the rows the arm mask covers: take the rect whole
            extra = {"whole": [r]} if r[1] < mask_reference(self.bt)["rows"][0] else {}
            layers = body + head + [gun, L(self.named(pname(*T, "gunhand"), "arms", *T, rects=[r], **extra))]
        else:
            layers = body + head + [gun]
        hx, hy = head_anchor(self.bt, *T)
        pivot = (hx + head_width(self.bt, *T) / 2, hy + 20)     # the shoulders: the swing turns there
        return layers, {"muzzle": muzzle, "grip": list(F), "pivot": pivot}

    def smear(self, tag, p1, p2, pivot, width=1):
        """A light smear `width` px wide from p1 (where the swinging end was) to p2 (where
        it is now), bowed away from the pivot of the swing and stopping short of p2, drawn
        once per body type and direction into the props (`<w>_smear_<tag>_<bt>`). A layer,
        or None."""
        name = f"{self.w}_smear_{tag}_{self.bt}"
        (x1, y1), (x2, y2) = p1, p2
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2
        cx, cy = mx + (mx - pivot[0]) * SMEAR_BOW, my + (my - pivot[1]) * SMEAR_BOW
        cx, cy = min(max(cx, 2), 61), min(max(cy, 2), 61)       # the curve stays in the cell
        n = int(3 * (abs(x2 - x1) + abs(y2 - y1))) + 2
        img = np.zeros((64, 64, 4), np.uint8)
        for i in range(n):
            t = i / n
            x = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2
            y = (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2
            if math.hypot(x - x2, y - y2) < SMEAR_GAP:
                continue
            # the curve's direction here: a wider smear grows across it
            tx = 2 * (1 - t) * (cx - x1) + 2 * t * (x2 - cx); ty = 2 * (1 - t) * (cy - y1) + 2 * t * (y2 - cy)
            across = (0, 1) if abs(tx) > abs(ty) else (1, 0)
            for k in range(width):
                xi, yi = int(round(x)) + across[0] * k, int(round(y)) + across[1] * k
                if 0 <= xi < 64 and 0 <= yi < 64:
                    img[yi, xi] = SMEAR_RGBA
        ys, xs = np.where(img[..., 3] > 0)
        if not len(xs):
            return None
        x0, y0 = int(xs.min()), int(ys.min())
        self.props[name] = (img[y0:ys.max() + 1, x0:xs.max() + 1].copy(), (0, 0))
        return L(name, x0, y0)


# Shotgun: one shot, recoil, pump, the shell flies out.
SHOTGUN_SCRIPT = [
    dict(t=150, kick=0, rot=0, pump=0, shell=None),
    dict(t=60, kick=-2, rot=-8, pump=0, shell=None, events=["fire"]),
    dict(t=70, kick=-1, rot=-4, pump=0, shell=None),
    dict(t=110, kick=0, rot=0, pump=0, shell=None),
    dict(t=90, kick=0, rot=0, pump=-3, shell=(0, -2, 0), events=["pump", "eject"]),
    dict(t=70, kick=0, rot=0, pump=-3, shell=(-3, -7, 90)),
    dict(t=70, kick=0, rot=0, pump=0, shell=(-6, -9, 180)),
    dict(t=70, kick=0, rot=0, pump=0, shell=(-9, -7, 270)),
    dict(t=70, kick=0, rot=0, pump=0, shell=(-11, -2, 0)),
    dict(t=200, kick=0, rot=0, pump=0, shell=None),
]
# Rifles: a three-round burst, a casing out with every shot.
RIFLE_SCRIPT = [
    dict(t=150, kick=0, rot=0, shell=None),
    dict(t=55, kick=-1, rot=-3, shell=(0, -2, 0), events=["fire", "eject"]),
    dict(t=55, kick=0, rot=-1, shell=(-4, -6, 90)),
    dict(t=55, kick=-1, rot=-3, shell=(0, -2, 0), events=["fire", "eject"]),
    dict(t=55, kick=0, rot=-1, shell=(-4, -6, 90)),
    dict(t=55, kick=-1, rot=-3, shell=(0, -2, 0), events=["fire", "eject"]),
    dict(t=55, kick=0, rot=-1, shell=(-4, -6, 90)),
    dict(t=70, kick=0, rot=0, shell=(-8, -4, 180)),
    dict(t=200, kick=0, rot=0, shell=None),
]
# Handguns: `flip` is the muzzle flip (a pre-rotated view, degrees), `kick` how far the
# body rocks back. The pistol fires a double tap, a casing out with every shot; the
# revolver two heavier shots and ejects nothing.
PISTOL_SCRIPT = [
    dict(t=150, kick=0, flip=0, shell=None),
    dict(t=60, kick=-1, flip=-12, shell=(0, -2, 0), events=["fire", "eject"]),
    dict(t=60, kick=0, flip=-5, shell=(-2, -6, 90)),
    dict(t=70, kick=0, flip=0, shell=(-4, -5, 180)),
    dict(t=60, kick=-1, flip=-12, shell=(0, -2, 0), events=["fire", "eject"]),
    dict(t=60, kick=0, flip=-5, shell=(-2, -6, 90)),
    dict(t=70, kick=0, flip=0, shell=(-4, -5, 180)),
    dict(t=70, kick=0, flip=0, shell=(-6, -1, 270)),
    dict(t=200, kick=0, flip=0, shell=None),
]
REVOLVER_SCRIPT = [
    dict(t=150, kick=0, flip=0),
    dict(t=70, kick=-2, flip=-20, events=["fire"]),
    dict(t=70, kick=-1, flip=-10),
    dict(t=90, kick=0, flip=-4),
    dict(t=150, kick=0, flip=0),
    dict(t=70, kick=-2, flip=-20, events=["fire"]),
    dict(t=70, kick=-1, flip=-10),
    dict(t=90, kick=0, flip=-4),
    dict(t=200, kick=0, flip=0),
]
# Aiming, standing: the held shoot pose breathing (`breath`: the upper body, the arms, the
# gun and the head that many pixels lower; the legs stay).
AIM_SCRIPT = [
    dict(t=650, breath=0),
    dict(t=650, breath=1),
]
WALK_WAIST = 3         # walking, the torso ends this many rows above `AIM_CUT`: the walk's waist
AIM_WALK_MS = 100      # like `<w>_walk`, so a game can switch between them on any frame
AIM_CUT = 31           # aiming poses are cut at the waist, this many rows under the head's top
STILL = ("legs",)      # what the breath leaves; the rest (arms, hands and gun too) moves as one
UP_ARM_INSET = 2       # the borrowed gun arm (away from the viewer) overlaps the shoulder this much
UP_ELBOW_OUT = 1       # the borrowed left elbow (rifles, away from the viewer) sticks out this much
HIPS_FRAME = ("shoot", 6)  # walking from the side, the hips of this frame (the arms up, off them)...
HIPS_BAND = 37         # ...rows `cut` to head top + this, go under the legs, in the frames
HIPS_MIN = 25          # where the walk's hand covers at least this many of its pixels
AIM_LABELS = {"aim": "{} aim", "walk": "{} aim walk", "back": "{} aim walk backwards",
              "strafe_right": "{} aim, strafe right", "strafe_left": "{} aim, strafe left"}
# Strafing: the way the legs walk for each facing, stepping to the shooter's right or left.
STRAFE = {
    "right": {"down": "left", "up": "right", "right": "down", "left": "up"},
    "left": {"down": "right", "up": "left", "right": "up", "left": "down"},
}
# Also write `<w>_aim_strafe_right` / `_left`. Off: tried and left out. The twist reads at
# 1x, but zoomed in the waist does not match (a torso facing the viewer is 4-5 px wider
# than hips seen from the side, and the other way round) and the walk legs of the other
# direction keep bits of their swinging arms (sleeve cuffs) at the hips. A game strafes
# with `<w>_aim_walk` while the sprite moves across.
STRAFE_ACTIONS = False
# Rifle-butt strike (long guns), 6 steps: the aiming pose (None), then from the side LPC's
# spear thrust with the gun turned round in both hands, the stock leading: pulled back
# (the torso back: `dx`), the jab (a smear behind the stock), the hit (the lunge, the torso
# forward), back, and the aiming pose. `front` / `rear`: the fists (male, facing right;
# `find_fist` adjusts them); `a`: the gun's angle.
LUNGE = 7           # from the side the hit drives the upper body this far forward
BUTT_RAISE = 2      # turned round, the gun and the hands go this far up, to the face
BUTT_SCRIPT = [
    dict(t=120),
    dict(t=110),
    dict(t=110),
    dict(t=150, smear=True, events=["hit"]),
    dict(t=130),
    dict(t=130),
]
BUTT = {
    "right": [
        None,
        dict(block=(-1, 0), a=-80),                       # pulled back, the gun swinging up
        dict(block=(-2, 0), a=0, rev=True),               # turned round, the stock in front
        dict(block=(LUNGE, 2), a=0, rev=True, legs=("halfslash", 3)),   # the lunge: the hit
        dict(block=(LUNGE - 3, 1), a=0, rev=True, legs=("halfslash", 1)),  # coming back
        None,
    ],
    # towards the viewer: the clasped hands (`hands`); the stock end-on (`buttend`: where,
    # from the hands) on the hit
    "down": [
        None,
        dict(f=("thrust", 3), hands=(30, 42), dy=-1),
        dict(f=("thrust", 4), hands=(31, 45), dy=0),
        dict(f=("thrust", 5), hands=(31, 46), buttend=(0, -7)),
        dict(f=("thrust", 6), hands=(31, 45), buttend=(0, -5)),
        None,
    ],
    # away from the viewer: the gun's centre from the head's top-left
    "up": [
        None,
        dict(f=("thrust", 3), at=(21, 29)),
        dict(f=("thrust", 4), at=(21, 22)),
        dict(f=("thrust", 5), at=(21, 12)),
        dict(f=("thrust", 6), at=(21, 16)),
        None,
    ],
}
BUTT_SMEAR = 2      # the butt's smear is this many pixels wide
BUTT_PIVOT = (32, 34)  # towards and away from the viewer the swing turns around the chest
# where the leading hand holds the reversed gun (the stock's wrist) and the butt plate, as
# pixels of the side art
BUTT_HOLD = {"shotgun": (6, 1), "m16": (6, 3), "ak47": (5, 3)}
BUTT_END = {"shotgun": (0, 2), "m16": (0, 3), "ak47": (0, 3)}
# Pistol-whip (handguns): the frames of each step (ready, wind-up, hit, follow-through x2,
# recover), where the fist is (male, facing right or the viewer), and how the gun is seen:
# `side` turned `a` degrees (mirrored with `sx` -1), `front` (muzzle at the viewer), `back`
# (muzzle away) or `edge` (hanging down); `behind` draws it behind the body.
WHIP_SCRIPT = [
    dict(t=120),
    dict(t=160),
    dict(t=140, smear=True, events=["hit"]),
    dict(t=110),
    dict(t=150),
]
WHIP = {
    "right": [
        dict(f=("slash", 2), hint=(40, 47), view="side", a=80),
        dict(f=("slash", 5), hint=(50, 31), view="side", a=-45),
        dict(f=("slash", 3), hint=(49, 45), view="side", a=45),
        dict(f=("slash", 2), hint=(40, 47), view="side", a=90),
        dict(f=("slash", 2), hint=(40, 47), view="side", a=80),
    ],
    "up": [
        dict(f=("slash", 0), hint=(43, 48), view="edge", behind=True),
        dict(f=("slash", 5), hint=(53, 36), view="side", a=90),
        dict(f=("slash", 4), hint=(50, 30), view="back", at=(0, -4), behind=True),
        dict(f=("slash", 3), hint=(42, 39), view="back", behind=True),
        dict(f=("slash", 0), hint=(43, 48), view="edge", behind=True),
    ],
    "down": [
        dict(f=("shoot", 10), hint=(21, 38), view="front"),
        dict(f=("shoot", 7), hint=(22, 30), view="side", a=-90),
        dict(f=("shoot", 10), arm=("spellcast", 2), hint=(28, 42), view="side", a=45),
        dict(f=("shoot", 11), hint=(25, 44), view="edge"),
        dict(f=("shoot", 11), hint=(25, 44), view="edge"),     # it ends pointing down
    ],
}
SMEAR_RGBA = (236, 240, 244, 200)   # the 1 px smear of a swing
SMEAR_GAP = 3                       # it stops this far from the swinging end
SMEAR_BOW = 0.3                     # how far it bows away from the shoulders
CARRY_BARREL = 3       # carried towards the viewer, this many rows of the gun show below the fist
HIDDEN_ARM = 55        # an arm-mask part smaller than this is mostly hidden by the body
HAND_SHOOT_FRAME = 10  # shoot_*_10: the archer's bow arm still out, the other hand on the hip
UP_GUN = (0, 0)        # away from the viewer: the handgun's grip from the top of the raised fist
HAIRFILL_FROM = 26     # away from the viewer the standing hair fills in from this row under the head's top


def other_frames():
    """Whole-frame recipes of the definitions other scripts write (a fall gives some a
    pivot): `whole_frame` reuses them, so a name keeps one recipe across definitions."""
    out = {}
    for name in sorted(os.listdir(DEF_DIR)):
        if not name.endswith(".json"):
            continue
        with open(os.path.join(DEF_DIR, name)) as fh:
            doc = json.load(fh)
        if doc.get("generatedBy") == "tools/extended/build_guns.py":
            continue
        for bt, btd in doc["bodyTypes"].items():
            for n, rec in btd["pieces"].items():
                if rec["kind"] == "frame":
                    out[(bt, n)] = rec
    return out


OTHER_FRAMES = other_frames()


def mirror_combo(c):
    m = dict(c)
    m["S"] = (c["S"][0], "left", c["S"][2])
    m["fist"] = (63 - c["fist"][0], c["fist"][1])
    m["sx"] = -c["sx"]
    if "erase" in c: m["erase"] = [mirror_rect(r) for r in c["erase"]]
    if isinstance(c.get("arms"), list): m["arms"] = [mirror_rect(r) for r in c["arms"]]
    return m


# Pose tables (right-facing; left is mirrored). S = source pose for the upper body.
# `gun` names a view of the weapon ("" = side, "r20" = turned 20 degrees, "back"...).
# `mirror: True` draws the upper body (torso and arms) mirrored, for a pose held the other
# way round. From the back, walking and running, the gun is behind the body and only the
# muzzle shows over the left shoulder.
# Towards the viewer, walking and running: the rifle across the chest at low ready, the
# muzzle 30 degrees down to the shooter's left. LPC's spellcast pose holds both hands in
# front of the chest, palms up: the right hand stays on the pistol grip and the left hand
# slides 4 px down along the gun to the handguard (its place in the torso is filled). The
# hands go over the gun.
LOW_DOWN = dict(S=("spellcast", "down", 2), fist=(35, 44), gun="r30", sx=1,
                arms=[[22, 37, 31, 46]], movehand=([[32, 37, 41, 46]], (-1, 4)), fill=10)
PORT_UP = dict(S=("thrust", "up", 2), fist=(26, 36), gun="rn30", sx=-1, behind=True, arms=None)
WALK = {
    "right": dict(S=("thrust", "right", 1), fist=(41, 45), gun="r20", sx=1, gripfist=True),
    "down": LOW_DOWN,
    "up": PORT_UP,
}
RUN = {
    "right": dict(S=("run", "right", 3), fist=(35, 39), gun="r20", sx=1),
    "down": LOW_DOWN,
    "up": PORT_UP,
}
# Shooting. From the side, the spear pose LPC's crossbow uses: both hands forward at the
# waist, the gun between the arms (far arm, gun, support hand, near arm). Towards the
# viewer, the bow pose (right hand at the cheek, left hand forward) with the gun leaning from
# the cheek to the support hand; away from the viewer it is hidden by the head and only
# the barrel shows above it, like LPC's bow (`gunkick`: the muzzle rises when firing).
# `at` is the centre of the gun.
SHOOT = {
    # the frame, the head (the walk's: the eye open), the far fist (male), the near arm
    # (a point of it), where that arm moves, and where (once moved: from this column, and
    # this many rows under the grip row) its hand is drawn again over the gun; the frame and
    # the rows (from the head's top) of the back of the torso drawn under it
    "right": dict(S=("shoot", "right", 4), head=("walk", 0), front=(48, 35), rear=(22, 37),
                  near=(8, -2), hand=(33, 2), back=("shoot", 6), backrows=(23, 31)),
    "down": dict(S=("shoot", "down", 6), gun="aim", at=(27, 40), port=(23, 37), arms=None),
    "up": dict(S=("shoot", "up", 6), gun="back", at=(40, 15), port=(42, 21), behind=True, arms=None,
               gunkick=-1),
}


def write_json(path, doc):
    with open(path, "w") as fh:
        json.dump(doc, fh, indent=1)
        fh.write("\n")
    try:  # keep the JSON in the repo's prettier style
        subprocess.run(["npx", "prettier", "--write", path], cwd=ROOT, check=False,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except OSError:
        pass


def build_weapon(w):
    spec = WEAPONS[w]
    props = build_props(w)
    label = spec["label"]
    body_types = {}
    for bt in BODY_TYPES:
        a = Author(bt, w, props)
        if spec.get("hand"):
            script = PISTOL_SCRIPT if spec["shell"] else REVOLVER_SCRIPT
            actions = {
                f"{w}_walk": a.carry((f"{w}_walk", f"{label} walk"), "walk", range(1, 9), 100),
                f"{w}_run": a.carry((f"{w}_run", f"{label} run"), "run", range(0, 8), 80),
                f"{w}_shoot": a.shoot_hand(script),
            }
        else:
            script = SHOTGUN_SCRIPT if w == "shotgun" else RIFLE_SCRIPT
            actions = {
                f"{w}_walk": a.combo((f"{w}_walk", f"{label} walk"), "walk", range(1, 9), WALK, 100),
                f"{w}_run": a.combo((f"{w}_run", f"{label} run"), "run", range(0, 8), RUN, 80),
                f"{w}_shoot": a.shoot(SHOOT, script),
            }
        # aiming, standing and walking (forwards and backwards), and the melee strike
        actions[f"{w}_aim"] = a.aim()
        actions[f"{w}_aim_walk"] = a.aim_walk(AIM_WALK_MS)
        actions[f"{w}_aim_back"] = a.aim_walk(AIM_WALK_MS, back=True)
        if STRAFE_ACTIONS:
            for side in ("right", "left"):
                actions[f"{w}_aim_strafe_{side}"] = a.aim_walk(AIM_WALK_MS, strafe=side)
        if spec.get("hand"):
            actions[f"{w}_whip"] = a.whip()
        else:
            actions[f"{w}_butt"] = a.butt()
        body_types[bt] = {"pieces": a.pieces, "actions": actions}
    # only the views some frame draws go in the atlas
    used = {layer["p"] for bt in body_types.values() for act in bt["actions"].values()
            for seq in act["directions"].values() for fr in seq for layer in fr["layers"]}
    props = {n: v for n, v in props.items() if n in used}
    rects, atlas = pack_props(props)
    png = os.path.join(SHEETS, "extended", f"{w}.png")
    os.makedirs(os.path.dirname(png), exist_ok=True)
    Image.fromarray(atlas).save(png)
    # the shotgun is also baked as rows of the standard sheet (grid engines); the rifles
    # only exist in the extended export, so the spritesheet does not grow 24 rows
    bake = w == "shotgun"
    doc = {
        "id": w,
        "generatedBy": "tools/extended/build_guns.py",
        "props": {
            "image": f"extended/{w}.png",
            "pieces": {n: {"rect": list(rects[n]), "pivot": list(props[n][1])} for n in props},
            "credits": [{
                "file": f"extended/{w}",
                "notes": spec["notes"],
                "authors": ["brotochola"],
                "licenses": ["CC-BY-SA 3.0", "GPL 3.0"],
                "urls": ["https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended"],
            }],
        },
        "maskReference": {bt: mask_reference(bt) for bt in BODY_TYPES},
        "actions": [
            {"id": f"{w}_walk", "label": f"{label} walk", **({} if bake else {"bake": False})},
            {"id": f"{w}_run", "label": f"{label} run", **({} if bake else {"bake": False})},
            {"id": f"{w}_shoot", "label": f"{label} shoot", **({} if bake else {"bake": False})},
        ] + [
            # the new actions are never baked: the spritesheet does not grow 16 rows per
            # weapon (the shotgun's walk, run and shoot keep their rows)
            {"id": id, "label": body_types[BODY_TYPES[0]]["actions"][id]["label"], "bake": False}
            for id in body_types[BODY_TYPES[0]]["actions"] if id not in (f"{w}_walk", f"{w}_run", f"{w}_shoot")
        ],
        "bodyTypes": body_types,
    }
    out = os.path.join(DEF_DIR, f"{w}.json")
    write_json(out, doc)
    n = sum(len(v["pieces"]) for v in doc["bodyTypes"].values())
    print(f"wrote {png} ({atlas.shape[1]}x{atlas.shape[0]}) and {out} ({n} piece recipes)")


def main():
    for w in WEAPONS:
        build_weapon(w)


if __name__ == "__main__":
    main()
