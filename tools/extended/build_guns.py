#!/usr/bin/env python3
"""
Authoring tool for the extended weapon actions: walk, run and shoot with a
shotgun, an M16, an AK47, a pistol and a revolver, in the 4 directions, for male and
female.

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
    ),
}
ROTATIONS = {"r20": 20, "r30": 30, "rn30": -30}
# Handguns hang from the relaxed hand pointing down and forward: views turned this many
# degrees (`<w>_d45`...); the one for each frame follows the forearm (`carry_angle`).
CARRY_ANGLES = (45, 60, 75, 90)
CARRY_FORWARD = 15  # ...a little more forward than the forearm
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
    props[f"{w}_aim"] = rotate_ss(front, AIM, (front.shape[1] // 2, front.shape[0] // 2))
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
            if side:
                near_r, far_r = arm_sides(self.bt, *S)
                far = self.named(pname(*S, "fararm"), "arms", *S, rects=far_r)
                near = self.named(pname(*S, "neararm"), "arms", *S, rects=near_r)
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
        S = (c["S"][0], d, c["S"][2]); sx = -1 if mirror else 1
        F = (63 - c["fist"][0], c["fist"][1]) if mirror else c["fist"]
        G = (F[0] - SIDE_REACH * sx, F[1] - SIDE_LIFT)     # where the gun's grip point goes
        mr = (lambda rs: [mirror_rect(r) for r in rs]) if mirror else (lambda rs: [list(r) for r in rs])
        fistr = mr(c["fistrect"]); rearw = mr(c["rearwhole"]); frontw = mr(c["frontwhole"])
        near_r, far_r = arm_sides(self.bt, *S)
        # The pose as LPC draws it, nothing moved: the far hand under the handguard, the
        # near hand on the pistol grip. The arms are cut out only to put the gun between
        # them: torso, far arm, head, gun, support hand, near arm (sleeves wider than the
        # arm are taken as a whole).
        body = self.piece("body", *S, erase=EVERYWHERE, whole=rearw + frontw, fill=FILL)
        forearm = self.named(pname(*S, "frontarm"), "arms", *S, rects=far_r, whole=frontw, erase=fistr)
        fist = self.piece("arms", *S, rects=fistr, whole=fistr)
        reararm = self.named(pname(*S, "reararm"), "arms", *S, rects=near_r, whole=rearw)
        head = self.piece("head", *S)
        headback = self.piece("headback", *S, fill=FILL)
        gear = self.piece("gear", *S, fill=FILL); gearback = self.piece("gearback", *S, fill=FILL)
        w = self.w
        _, gpv = self.props[w]
        port = self.spec["port"]
        seq = []
        for s in script:
            k = s["kick"] * sx; r = s["rot"] * sx
            # rotate around the shoulder (butt) instead of the grip: compensate the translation
            th = math.radians(r); bx = -16 * sx
            cx = round(bx - math.cos(th) * bx); cy = round(-math.sin(th) * bx)
            m1 = 1 if mirror else 0
            layers = [L(headback, k), L(gearback, k), L(body, k), L(gear, k), L(forearm, k), L(head, k)]
            p = s.get("pump", 0) * sx
            layers.append(L(w, G[0] - gpv[0] + k + cx + m1, G[1] - gpv[1] + cy, r, sx))
            layers.append(L(fist, k + p))
            if f"{w}_forend" in self.props:
                _, fpv = self.props[f"{w}_forend"]
                layers.append(L(f"{w}_forend", G[0] - fpv[0] + k + cx + p + m1, G[1] - fpv[1] + cy, r, sx))
            layers.append(L(reararm, k))
            if s["shell"]:
                ex = G[0] + port[0] * sx; ey = G[1] + port[1]
                sdx, sdy, srot = s["shell"]
                layers.append(L(shell_name(w), ex + sdx * sx - 1, ey + sdy - 1, srot))
            mz = self.spec["muzzle"]
            frame = {"t": s["t"], "layers": layers,
                     "points": {"muzzle": [G[0] + k + mz[0] * sx, G[1] + mz[1] - 1]}}
            if s.get("events"): frame["events"] = s["events"]
            seq.append(frame)
        return seq

    def shoot_vertical(self, c, script, d):
        S = c["S"]
        body = self.piece("body", *S, erase=[], fill=FILL)
        head = self.piece("head", *S)
        headback = self.piece("headback", *S, fill=FILL)
        gear = self.piece("gear", *S, fill=FILL); gearback = self.piece("gearback", *S, fill=FILL)
        arms = self.piece("arms", *S, rects=c["arms"]) if c.get("arms") else None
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
            layers = [L(headback, 0, ky), L(gearback, 0, ky), L(body, 0, ky), L(gear, 0, ky)]
            # aiming away from the viewer the gun is behind the body; towards the viewer,
            # in front of it
            if c.get("behind"): layers.insert(0, gun)
            else: layers.append(gun)
            if arms: layers.append(L(arms, 0, ky))
            if s["shell"]:
                ex, ey = c["port"]; sdx, sdy, srot = s["shell"]
                layers.append(L(shell_name(self.w), ex + side * sdx - 1, ey + sdy - 1, srot))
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
                    ang = carry_angle(hand["forearm"])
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
                if ang is None:
                    gun = self.gun_layer(f"{self.w}_edge", grip, 1)
                else:
                    gun = self.gun_layer(f"{self.w}_d{ang}", grip, s)
                body = L(self.frame_piece(*T))
                layers = [gun, body] if behind else [body, gun, L(self.fist(T, G))]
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
            frame = self.frame_piece(*T)
            seq = []
            for st in script:
                if d in ("left", "right"):
                    layers, muzzle = self.shoot_hand_side(T, frame, st)
                else:
                    layers, muzzle = self.shoot_hand_vertical(T, frame, st)
                fr = {"t": st["t"], "layers": layers, "points": {"muzzle": muzzle}}
                if st.get("events"): fr["events"] = st["events"]
                seq.append(fr)
            out[d] = seq
        return {"label": f"{self.spec['label']} shoot", "loop": False, "directions": out}

    def shoot_hand_side(self, T, frame, st):
        d = T[1]; s = -1 if d == "left" else 1
        parts = arm_parts(self.bt, *T)
        arm = max(parts[:2], key=lambda p: p[:, 1].max() * s)      # the one pointing at the target
        tip = arm[:, 1].max() if s > 0 else arm[:, 1].min()
        fistpx = arm[np.abs(arm[:, 1] - tip) <= 3]
        G = (int(round(fistpx[:, 1].mean())), int(round(fistpx[:, 0].mean())))
        k = st["kick"] * s
        prop = self.w if not st["flip"] else f"{self.w}_u{-st['flip']}"
        gun = self.gun_layer(prop, (G[0] + k, G[1]), s)
        layers = [L(frame, k), gun, L(self.fist(T, G), k)]
        port = self.spec["port"]
        if st.get("shell") and port:
            sdx, sdy, srot = st["shell"]
            ex = G[0] + k + port[0] * s; ey = G[1] + port[1]
            layers.append(L(shell_name(self.w), ex + sdx * s - 1, ey + sdy - 1, srot))
        return layers, self.hand_muzzle(st["flip"], (G[0] + k, G[1]), s)

    def shoot_hand_vertical(self, T, frame, st):
        d = T[1]
        ky = (-1 if d == "down" else 1) if st["kick"] else 0    # pushed towards the shooter's back
        rise = int(round(-st["flip"] / 8.0))                    # the muzzle flips up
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
            layers = [L(frame, 0, ky), gun]
            bx, by = self.spec["bore"]
            muzzle = [G[0] - pv[0] + bx, G[1] - pv[1] + by + ky - rise]
            port = (G[0], G[1] - pv[1] + ky - rise)
        else:
            # mirrored: the arm hidden in front is the right one; the gun shows past the
            # right side of the head
            hx, hy = mirrored_head_anchor(self.bt, *T)
            hw = head_width(self.bt, *T)
            G = (hx + hw + UP_GUN[0], hy + UP_GUN[1])
            prop = f"{self.w}_back"
            _, pv = self.props[prop]
            gun = L(prop, G[0] - pv[0], G[1] - pv[1] + ky - rise)
            layers = [gun, L(frame, 0, ky, 0, -1)]
            muzzle = [G[0], G[1] - pv[1] + ky - rise]
            port = (G[0], G[1] - pv[1] + ky - rise)
        if st.get("shell") and self.spec["port"]:
            sdx, sdy, srot = st["shell"]
            layers.append(L(shell_name(self.w), port[0] - side * sdx - 1, port[1] + sdy - 1, srot))
        return layers, muzzle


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
HIDDEN_ARM = 55        # an arm-mask part smaller than this is mostly hidden by the body
HAND_SHOOT_FRAME = 10  # shoot_*_10: the archer's bow arm still out, the other hand on the hip
UP_GUN = (1, 9)        # shooting away from the viewer: grip from the head's right edge / top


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
    "right": dict(S=("thrust", "right", 1), fist=(41, 45), gun="r20", sx=1),
    "down": LOW_DOWN,
    "up": PORT_UP,
}
RUN = {
    "right": dict(S=("run", "right", 3), fist=(35, 39), gun="rn30", sx=1),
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
    "right": dict(S=("thrust", "right", 4), fist=(46, 43),
                  rearwhole=[[20, 32, 28, 48]], frontwhole=[[38, 34, 52, 49]],
                  fistrect=[[42, 39, 52, 48]]),
    "down": dict(S=("shoot", "down", 6), gun="aim", at=(27, 40), port=(23, 37), arms=None),
    "up": dict(S=("shoot", "up", 6), gun="back", at=(37, 14), port=(41, 20), behind=True, arms=None,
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
