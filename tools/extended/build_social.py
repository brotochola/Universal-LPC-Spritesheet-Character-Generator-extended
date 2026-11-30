#!/usr/bin/env python3
"""
Authoring tool for three social actions of an urban game, no weapon, in the 4 directions,
made of drawings the standard sheet already has: the standing frame (idle 0) with arms of
other frames swapped in, cut with the arm masks.

thumbs_up  a thumbs up: a short raise (played once), then the fist held out with the thumb
           up, jabbing it a pixel. The thumb is the fist's own pixels (a column of the hand
           no sleeve covers, moved up over it, so it takes the skin, or the glove) with a
           drawn outline around it (`social_outline_*`, computed from the base body).
flip_off   the middle finger: an arm raised with the open hand (spellcast 5), its fingers
           folded (the top of the hand erased, a knuckle line drawn across the cut) but the
           middle one, standing up from the centre of the fist; the raise plays once, then
           the finger is jabbed a pixel. From the side the archer's arm bends at the elbow
           and its forearm and fist turn a quarter up, the knuckles on top: edge-on, a raised
           middle finger would read as a thumb.
talk       chatting: small hand gestures (open hands, both hands, a hand on the hip) and
           small nods, looping in about two seconds.

Arms are cut with the arm masks (the bare arm) and the pixels a sleeve can add around them
(the union of the sleeved shirts), so long sleeves come along whole and leave nothing behind.

Writes spritesheets/extended/social.png (the outlines of the digits and knuckles) and
sources/extended/definitions/social.json. Run from the repo root:
    python3 tools/extended/build_social.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import glob, os, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (arm masks, prop packing, JSON)
import build_fall as fall  # noqa: E402  (frame names, head anchors)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "social.json")
OUT_PNG = os.path.join(SHEETS, "extended", "social.png")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
SINGLE_ROW = {"hurt", "climb"}
FILL = 6            # widest gap closed where an arm was cut out of a piece
OUTLINE = (39, 25, 32)   # LPC's skin outline (#271920)


def L(p, x=0, y=0, r=0, sx=1, sy=1):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    if r: layer["r"] = r
    if sx != 1: layer["sx"] = sx
    if sy != 1: layer["sy"] = sy
    return layer


def cell(path, anim, d, f):
    img = np.array(Image.open(os.path.join(SHEETS, path, fall.sheet_name(anim) + ".png")).convert("RGBA"))
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def body_cell(bt, anim, d, f):
    return cell(f"body/bodies/{bt}", anim, d, f)


def arm_mask(bt, anim, d, f):
    return guns.arm_mask(bt, fall.sheet_name(anim), d, f)


def arm_parts(bt, anim, d, f):
    return guns.arm_parts(bt, fall.sheet_name(anim), d, f)


def arm_of(bt, anim, d, f, side):
    """One arm of the arm mask as (y, x) pixels: `side` "left"/"right" is the viewer's
    left / right (from the front and the back); "near"/"far" (from the side) is the arm
    drawn over the torso / the one sticking out."""
    parts = arm_parts(bt, anim, d, f)[:2]
    if side in ("left", "right"):
        by_x = sorted(parts, key=lambda p: p[:, 1].mean())
        return by_x[0] if side == "left" else by_x[-1]
    if side == "far" and len(parts) < 2:
        return None          # hidden behind the body
    return parts[0] if side == "near" else parts[1]


def rect_of(part, pad=1, top=None, bottom=None):
    x0, y0 = int(part[:, 1].min()) - pad, int(part[:, 0].min()) - pad
    x1, y1 = int(part[:, 1].max()) + 1 + pad, int(part[:, 0].max()) + 1 + pad
    if top is not None: y0 = top
    if bottom is not None: y1 = bottom
    return [max(0, x0), max(0, y0), min(64, x1), min(64, y1)]


def in_rects(rects):
    m = np.zeros((64, 64), bool)
    for x0, y0, x1, y1 in rects:
        m[max(0, y0):y1, max(0, x0):x1] = True
    return m


def dilate4(m):
    o = m.copy()
    o[1:] |= m[:-1]; o[:-1] |= m[1:]; o[:, 1:] |= m[:, :-1]; o[:, :-1] |= m[:, 1:]
    return o


def mask_of(pixels):
    m = np.zeros((64, 64), bool)
    m[pixels[:, 0], pixels[:, 1]] = True
    return m


def runs(mask):
    """A mask as rects one row high (for `whole`, which takes rects)."""
    out = []
    for y in range(64):
        xs = np.where(mask[y])[0]
        if not len(xs):
            continue
        start = prev = int(xs[0])
        for x in [int(v) for v in xs[1:]] + [None]:
            if x is not None and x == prev + 1:
                prev = x
                continue
            out.append([start, y, prev + 1, y + 1])
            if x is not None:
                start = prev = x
    return out


# Shirts and jackets with sleeves: the arm mask is the bare arm, and a sleeve is a pixel or two
# wider, so the pixels a sleeve can add around an arm (the union of the sleeved torso items)
# go with the arm: cut with it, and taken out of a torso that loses it.
SLEEVE_ITEMS = ["torso/clothes/*/*/{bt}/{anim}.png", "torso/clothes/*/{bt}/{anim}.png"]
_sleeves = {}


def sleeves(bt, anim, d, f):
    """Where some sleeved shirt draws in a standard frame."""
    key = (bt, fall.sheet_name(anim))
    if key not in _sleeves:
        acc = np.zeros((256, 64 * 24), bool)
        for pattern in SLEEVE_ITEMS:
            for path in sorted(glob.glob(os.path.join(SHEETS, pattern.format(bt=bt, anim=key[1])))):
                if "sleeveless" in path:
                    continue
                a = np.array(Image.open(path).convert("RGBA"))[..., 3] > 0
                h, w = min(256, a.shape[0]), min(acc.shape[1], a.shape[1])
                acc[:h, :w] |= a[:h, :w]
        _sleeves[key] = acc
    r = 0 if anim in SINGLE_ROW else DIRS.index(d)
    return _sleeves[key][r * 64:(r + 1) * 64, f * 64:(f + 1) * 64]


def overhang(bt, src, part, top=None):
    """The sleeve pixels around an arm (`part`, arm mask pixels of frame `src`): at most 2 px
    from it, where a sleeved shirt draws, off the base body (not on the torso, the legs or the
    other arm)."""
    m = mask_of(part)
    body = body_cell(bt, *src)[..., 3] > 0
    out = dilate4(dilate4(m)) & sleeves(bt, *src) & ~body
    if top is not None:
        out[:top] = False
    return out


# ----------------------------------------------------------------------------- the digits
DIGIT_MIN = 6       # pieces under 6 pixels are cleaned away: the digit goes into the fist
THUMB = 3           # rows of skin the thumb rises over the fist's top edge...
FINGER = 5          # ...and the middle finger over the knuckles


class Author:
    def __init__(self, bt):
        self.bt = bt
        self.pieces = {}
        self.props = {}       # name: (rgba, pivot)

    def cut(self, tag, kind, anim, d, f, **kw):
        """A piece cut from a standard frame, named `<frame>.social-<tag>`."""
        name = f"{fall.frame_name(anim, d, f)}.social-{tag}"
        rec = {"kind": kind, "anim": fall.sheet_name(anim), "dir": d, "frame": f}
        rec.update(kw)
        if name in self.pieces and self.pieces[name] != rec:
            raise ValueError(f"{name}: two recipes")
        self.pieces[name] = rec
        return name

    def prop(self, img):
        """A drawn prop (an outline), shared when two are the same pixels."""
        for name, (other, _) in self.props.items():
            if other.shape == img.shape and (other == img).all():
                return name
        name = f"outline{len(self.props) + 1}"
        self.props[name] = (img, (0, 0))
        return name

    def finger(self, src, fist, silhouette, up, cut=None, source=None, dry=False, near_head=None,
               edge=None, knuckles=False):
        """A digit standing `up` rows over a fist of frame `src` (fist: rect around the hand
        in that frame), one pixel wide, over the middle of the fist's top. It is a column of
        the hand itself: a top outline and the skin under it, moved so that the outline is
        the tip and the skin stands over the fist, covering its top edge in that column (the
        digit grows out of the fist). The column is one no sleeve covers, so it is skin (or
        glove) on every character. Its sides are outlined by a drawn prop, where nothing of
        the arm (`silhouette`, cell mask of the arm as drawn) already is.
        `cut`: the rect erased from an open hand to fold its fingers (the arm piece's
        `erase`); the fist is what is left, and the cut edge (the knuckles) gets the drawn
        outline too. `source`: (frame, rect) of a bigger fist to take the column from, when
        sleeves leave too little of this one bare. `near_head`: the head the digit is drawn
        next to (cell mask); where the app's seam closer would bridge the tip to it (a body
        pixel 2 to 4 px away along the tip's row), the outline closes that side of the tip.
        `edge` (1 or -1): the digit stands at that end of the fist's top (a thumb, on the
        outer side) instead of its middle. `knuckles`: notches in the fist's top edge a pixel
        away from both sides of the digit: the folded fingers' knuckles either side.
        Returns (skin piece, its offset, outline prop, outline position): layers drawn after
        the arm, with the arm's offset."""
        drawn = silhouette & in_rects([fist])               # the fist as the arm piece draws it
        ssrc, sfist = source or (src, fist)
        body = body_cell(self.bt, *ssrc)
        opaque = body[..., 3] > 0
        hand = opaque & in_rects([sfist])                   # the hand the column comes from
        ys, xs = np.where(drawn)
        top = int(ys.min())
        tx = xs[ys == top]
        if edge is None:
            c = int(tx.min() + tx.max()) // 2
        else:                            # the outer end of the fist's top (within a row of it)
            ex = xs[ys <= top + 1]
            c = int(ex.max() if edge > 0 else ex.min())
        ctop = int(np.where(drawn[:, c])[0].min())
        # the outline colour of the base body is LPC's darkest skin shade
        dark = (np.abs(body[..., :3].astype(int) - OUTLINE).sum(-1) < 8) & opaque
        luma = body[..., :3].astype(float) @ [0.3, 0.59, 0.11]
        mid = np.array([0xE4, 0xA4, 0x7C]) @ [0.3, 0.59, 0.11]     # the skin's mid tone
        cover = sleeves(self.bt, *ssrc)
        rows = max(up + 2, DIGIT_MIN)

        # the column the digit is taken from: near it (near the middle of the other fist),
        # with a top outline and that much skin under it (a fist has lines between its
        # fingers), no sleeve over it, closest to the skin's mid tone
        if source:
            sys_, sxs = np.where(hand)
            sc0 = int(sxs[sys_ == sys_.min()].min() + sxs[sys_ == sys_.min()].max()) // 2
        else:
            sc0 = c
        found = []
        for sc in range(sc0 - 2, sc0 + 3):
            if not hand[:, sc].any():
                continue
            stop = int(np.where(hand[:, sc])[0].min())
            skin_rows = slice(stop + 1, stop + rows)
            sk = hand[skin_rows, sc] & ~dark[skin_rows, sc]
            if (dark[stop, sc] and sk.shape[0] == rows - 1 and sk.all()
                    and not cover[stop:stop + rows, sc].any()):
                tone = abs(float(luma[skin_rows, sc].mean()) - mid)
                found.append((abs(sc - sc0) > 1, tone, abs(sc - sc0), sc, stop))
        assert found, f"{self.bt} {ssrc}: no bare skin under the fist's top near {sc0}"
        *_, sc, stop = min(found)
        dx, dy = c - sc, (ctop - up - 1) - stop
        m = np.zeros((64, 64), bool)
        m[ctop - up - 1:ctop + 1, c] = True                  # tip and skin
        drawn_all = silhouette | m
        ring = dilate4(drawn_all) & ~drawn_all
        near = np.zeros((64, 64), bool)
        near[ctop - up:ctop + 1, c - 1:c + 2] = True
        if cut:
            # the knuckle line: the row over the fist, as wide as the fist
            near[cut[3] - 1, cut[0]:cut[2]] = True
        ring &= near
        if near_head is not None:
            tip = ctop - up - 1
            for side in (-1, 1):
                row = [near_head[tip, c + side * k] if 0 <= c + side * k < 64 else False for k in (1, 2, 3, 4)]
                if not row[0] and any(row[1:]) and not drawn_all[tip, c + side]:
                    ring[tip, c + side] = True
        if knuckles:
            row = cut[3] if cut else ctop + 1
            inside = drawn & ~dilate4(~drawn)
            for x in (c - 2, c + 2):
                if 0 <= x < 64 and inside[row, x]:
                    ring[row, x] = True
        if dry:                          # where the digit draws (skin, outline), no piece
            return m, ring
        skin = self.cut(f"digit{sc}x{stop}h{rows}", "arms", *ssrc, rects=[],
                        whole=[[sc, stop, sc + 1, stop + rows]])
        ry, rx = np.where(ring)
        x0, y0 = int(rx.min()), int(ry.min())
        img = np.zeros((int(ry.max()) - y0 + 1, int(rx.max()) - x0 + 1, 4), np.uint8)
        img[ry - y0, rx - x0] = (*OUTLINE, 255)
        return skin, (dx, dy), self.prop(img), (x0, y0)


def finger_layers(dig, ax=0, ay=0):
    skin, (dx, dy), outline, (ox, oy) = dig
    return [L(outline, ox + ax, oy + ay), L(skin, dx + ax, dy + ay)]


def armless(a, tag, src, parts, cap=None):
    """The body of frame `src` without the arms `parts` (arm mask pixels), from row `cap` down
    (the shoulders stay) or all of them, with the sleeve pixels around them; the holes they
    leave in the torso are filled."""
    bt = a.bt
    gone = [rect_of(p, pad=1, top=cap, bottom=58) for p in parts]
    whole = [r for p in parts for r in runs(overhang(bt, src, p, top=cap))]
    kw = {}
    if gone: kw["erase"] = gone
    if whole: kw["whole"] = whole
    return a.cut(tag, "body", *src, fill=FILL, **kw)


class Pose:
    """The standing frame (idle 0) cut so arms can be swapped: the body without the arms in
    `drop` (from row `cap` down, so the shoulders stay; all of them without it), the head,
    back hair and gear."""

    def __init__(self, a, d, drop=(), cap=None):
        bt = a.bt
        S = ("idle", d, 0)
        parts = [p for p in (arm_of(bt, *S, side) for side in drop) if p is not None]
        tag = "torso" + "".join(s[0] for s in sorted(drop)) + (str(cap) if cap else "")
        self.torso = armless(a, tag, S, parts, cap)
        self.head = a.cut("head", "head", *S)
        self.headback = a.cut("headback", "headback", *S, fill=FILL)
        self.gear = a.cut("gear", "gear", *S, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", *S, fill=FILL)

    def layers(self, behind=(), arms=(), over=(), head=(0, 0)):
        """Layers: back hair, back gear, `behind` (arms behind the body), body, gear, `arms`,
        head, `over` (in front of the head); the head and back hair moved `head`."""
        hx, hy = head
        return ([L(self.headback, hx, hy), L(self.gearback)] + list(behind)
                + [L(self.torso), L(self.gear)] + list(arms)
                + [L(self.head, hx, hy)] + list(over))


def arm_piece(a, tag, src, side=None, rect=None, hand=None, erase=None, pivot=None):
    """An arm of frame `src`: one of its arm mask's two arms (`side`) or the arm pixels in
    `rect`, with the sleeve pixels around it and everything in `hand` (a hand above the mask's
    first row, row 33), minus `erase`. Returns (piece, cell mask of what it draws, from the
    base body)."""
    bt = a.bt
    am = arm_mask(bt, *src)
    if side is not None:
        part = arm_of(bt, *src, side)
        rect = rect or rect_of(part, pad=1)
    else:
        part = np.argwhere(am & in_rects([rect]))
    gone = in_rects(erase or [])
    extra = overhang(bt, src, part) & ~gone
    whole = ([hand] if hand else []) + runs(extra)
    kw = {}
    if whole: kw["whole"] = whole
    if erase: kw["erase"] = erase
    if pivot: kw["pivot"] = pivot
    name = a.cut(tag, "arms", *src, rects=[rect], **kw)
    body = body_cell(bt, *src)[..., 3] > 0
    sil = (((am & in_rects([rect])) | (body & in_rects([hand] if hand else []))) & ~gone) | extra
    return name, sil


def timed(steps):
    return [{"t": t, "layers": layers} for layers, t in steps]


def out_arm(bt, T):
    """From the side, the arm of frame T stretched out ahead: (pixels, rect, shoulder pivot,
    front column)."""
    s = 1 if T[1] == "right" else -1
    parts = arm_parts(bt, *T)[:2]
    arm_px = max(parts, key=lambda p: p[:, 1].max() * s)
    inner = int(arm_px[:, 1].min()) if s > 0 else int(arm_px[:, 1].max()) + 1
    at_inner = arm_px[np.abs(arm_px[:, 1] - inner) <= 1]
    pivot = [inner, int(round(at_inner[:, 0].mean()))]
    front = int(arm_px[:, 1].max()) if s > 0 else int(arm_px[:, 1].min())
    return arm_px, rect_of(arm_px, pad=1), pivot, front


class Archer:
    """From the side: LPC's archer after the release (shoot 10), its body without the arm
    stretched out at the target, the head, back hair and gear."""

    def __init__(self, a, d):
        T = ("shoot", d, 10)
        self.arm_px, self.rect, self.pivot, self.front = out_arm(a.bt, T)
        self.body = armless(a, "thumb", T, [self.arm_px])
        self.head = a.cut("head", "head", *T)
        self.headback = a.cut("headback", "headback", *T, fill=FILL)
        self.gear = a.cut("gear", "gear", *T, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", *T, fill=FILL)

    def layers(self, arms=(), over=()):
        return ([L(self.headback), L(self.gearback), L(self.body), L(self.gear)] + list(arms)
                + [L(self.head)] + list(over))


# ----------------------------------------------------------------------------- thumbs up
# The arm with the fist held out, per direction:
#   right/left  the archer after the release (shoot 10, as the one-handed guns and `point`):
#               the arm straight out at the target at shoulder height, the other hand on the
#               hip; the raise is the same arm turned down (THUMB_RAISE degrees).
#   down        the slash wind-up's fist raised by the face (1h_slash down 0: the forearm
#               towards the viewer) on the standing frame, THUMB_DOWN_SHIFT px out from the
#               face, in front of the head and hair, the shoulder of the standing frame kept
#               from row THUMB_DOWN_CAP; the raise is the archer's fist at the shoulder (shoot
#               down 10, as `point`).
#   up          the slash's arm stretched out to the side (1h_slash up 12), the thumb up at the
#               fist's outer end; the raise is the same slash's fist lower (1h_slash up 1).
# The thumb stands THUMB rows over the middle of the fist's top (from behind, its outer end).
THUMB_RAISE = 50
THUMB_JAB = {"down": (0, -1), "up": (0, -1), "right": (1, 0), "left": (-1, 0)}
THUMB_DOWN = dict(src=("1h_slash", "down", 0), rect=[13, 33, 23, 38], hand=[12, 26, 23, 33],
                  fist=[12, 26, 24, 37])
# (a female shoulder is narrower: the fist a pixel further out, or the gap to the shoulder is
# 3 px, which the app's seam closer fills only in its middle, leaving specks of skin)
THUMB_DOWN_SHIFT = {"male": (-2, 0), "female": (-1, 0)}
THUMB_DOWN_CAP = 38
FIST_SRC = THUMB_DOWN["src"]
THUMB_UP = dict(src=("1h_slash", "up", 12), raise_src=("1h_slash", "up", 1))
THUMB_UP_SHIFT = (0, -1)     # a pixel higher, nearer the other views' height
GESTURE_T = [110, 500, 120, 380, 120, 600]     # the raise, then held with two jabs


def held(first, pose):
    """The raise, then the gesture held with two one-pixel jabs; events `raise` and `hold`."""
    frames = timed(zip([first] + [pose(k) for k in (0, 1, 0, 1, 0)], GESTURE_T))
    frames[0]["events"] = ["raise"]
    frames[1]["events"] = ["hold"]
    return frames


def thumbs_up(a):
    out = {}
    bt = a.bt
    for d in DIRS:
        jx, jy = THUMB_JAB[d]
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            T = ("shoot", d, 10)
            ar = Archer(a, d)
            arm, sil = arm_piece(a, "thumbarm", T, rect=ar.rect, pivot=ar.pivot)
            f = ar.front
            fist = [f - 6, 0, f + 1, 64] if s > 0 else [f, 0, f + 7, 64]
            dig = a.finger(T, fist, sil, THUMB, near_head=clearance(bt, *T))

            def pose(k, ar=ar, arm=arm, dig=dig):
                ax, ay = jx * k, jy * k
                return ar.layers([L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = ar.layers([L(arm, 0, 0, s * THUMB_RAISE)])
        elif d == "down":
            p = Pose(a, d, drop=["left"], cap=THUMB_DOWN_CAP)
            h = THUMB_DOWN
            arm, sil = arm_piece(a, "thumbarm", h["src"], rect=h["rect"], hand=h["hand"])
            up_arm, _ = arm_piece(a, "thumbraise", ("shoot", "down", 10), "left")
            sx, sy = THUMB_DOWN_SHIFT[bt]
            dig = a.finger(h["src"], h["fist"], sil, THUMB,
                           near_head=shift(clearance(bt, "idle", d, 0, hair=True), -sx, -sy))

            # facing the camera the raised fist is in front of the face and the hair
            def pose(k, p=p, arm=arm, dig=dig):
                ax, ay = jx * k + sx, jy * k + sy
                return p.layers(over=[L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(up_arm)])
        else:
            # the arm out to the side, the thumb up at the fist's outer end
            p = Pose(a, d, drop=["right"])
            h = THUMB_UP
            part = arm_of(bt, *h["src"], "right")
            arm, sil = arm_piece(a, "thumbarm", h["src"], "right")
            up_arm, _ = arm_piece(a, "thumbraise", h["raise_src"], "right")
            fist = rect_of(part[part[:, 1] >= part[:, 1].max() - 5], pad=1)
            # this fist is small and a sleeve can reach it: the thumb comes from the raise's
            low = arm_of(bt, *h["raise_src"], "right")
            low_fist = rect_of(low[low[:, 1] >= low[:, 1].max() - 5], pad=1)
            sx, sy = THUMB_UP_SHIFT
            dig = a.finger(h["src"], fist, sil, THUMB, edge=1, source=(h["raise_src"], low_fist),
                           near_head=shift(clearance(bt, "idle", d, 0), -sx, -sy))

            def pose(k, p=p, arm=arm, dig=dig, sx=sx, sy=sy):
                ax, ay = jx * k + sx, jy * k + sy
                return p.layers(arms=[L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(up_arm)])
        out[d] = held(first, pose)
    return out


# ----------------------------------------------------------------------------- middle finger
# The middle finger rises FINGER + 1 rows over the knuckles, from the centre of the fist,
# with the folded fingers marked either side (`knuckles`). Per direction:
#   down   the back of the fist to the camera, beside the face: the slash wind-up's fist
#          (1h_slash down 0, as the thumbs up) with its rounded top erased down to
#          FIST_FOLD_ROW and a knuckle line drawn across, so the top is flat and wide; in front
#          of the head and the hair, FLIP_DOWN_SHIFT px out from the face. The finger's skin
#          comes from the front view's open hand (a longer column than a fist has). The raise
#          is the thumbs up's;
#   up     the slash's arm raised out to the side (1h_slash up 9), the fist at shoulder height
#          (its top above the arm mask's rows taken whole), tucked a pixel under the head's
#          edge (FLIP_UP_SHIFT); the raise is the same slash's fist lower (1h_slash up 1);
#   side   the archer's arm (as the thumbs up) bent at the elbow: the upper arm forwards at
#          chest height (LPC's arm, lengthened by copies of its column FLIP_EXT_AT from the
#          forearm), the forearm (the FLIP_FORE columns before the fist) turned a quarter up
#          in front of the chin, and on it, at eye height in front of the face, the same flat-topped
#          fist as facing the camera, turned three-quarters to the camera (seen edge-on, a
#          raised middle finger reads as an index or a thumb). The hand is drawn over a cap's
#          brim and the hair; the forearm moves as little forwards (and down) from the
#          shoulder as keeps the app's seam closer from gluing the hand to the face or leaving
#          a speck by the head, the body, the police cap (FLIP_CLEAR) or long hair
#          (FLIP_HAIR) (FLIP_SIDE_PLACES, the same both ways). The raise is the thumbs up's.
FIST_FOLD_ROW = 30
FLIP_DOWN_SHIFT = THUMB_DOWN_SHIFT
FLIP_UP = dict(src=("1h_slash", "up", 9), raise_src=("1h_slash", "up", 1))
FLIP_UP_SHIFT = (-1, 0)
FLIP_TOP = 16          # a raised hand is above the arm mask's rows: taken whole from here
FLIP_JAB = (0, -1)
FLIP_FORE = 5          # the side view's forearm: the arm's columns before the fist...
FLIP_FIST_COLS = 6     # ...which are these last ones
FLIP_EXT_AT = 1        # the upper arm ends (and its column is repeated) this far from the fist
FLIP_FIST_PIVOT = [18, 34]   # the fist turns (mirrors) around this point of its frame
# where the side view's forearm can go (dx forwards, dy down), in the order tried
FLIP_SIDE_PLACES = sorted(((dx, dy) for dx in range(24) for dy in range(4)), key=lambda v: (v[1], v[0]))
FLIP_CLEAR = ["head/heads/human/{bt}", "hat/cloth/police_cap/adult/{anim}/black.png"]
FLIP_HAIR = ["hair/xlong/adult/fg", "hair/xlong/adult/bg", "hair/ponytail/adult/fg", "hair/ponytail/adult/bg"]
FLIP_FINGER_SRC = ("spellcast", "down", 5)
FLIP_SIDE_HAND = {"right": "left", "left": "right", "down": "left"}   # which of its hands


def knuckle_fist(a):
    """The back of the fist, flat-topped: the thumbs up's fist facing the camera without its
    rounded top. Returns (piece, silhouette in its frame, the erased rect)."""
    h = THUMB_DOWN
    cut = [h["hand"][0] - 1, FLIP_TOP, h["hand"][2] + 1, FIST_FOLD_ROW]
    fist, sil = arm_piece(a, "flipfist", h["src"], rect=h["rect"], hand=h["hand"], erase=[cut],
                          pivot=FLIP_FIST_PIVOT)
    return fist, sil, cut


def finger_source(bt, d):
    """Where a middle finger's skin comes from: the front view's open hand, fingers up."""
    part = arm_of(bt, *FLIP_FINGER_SRC, FLIP_SIDE_HAND[d])
    x0, x1 = int(part[:, 1].min()) - 4, int(part[:, 1].max()) + 1
    return FLIP_FINGER_SRC, [max(0, x0), FLIP_TOP, x1, 33]


def quarter(mask, pivot, r):
    """Where a quarter turn (`r` = 90 or -90, clockwise positive) around `pivot` (a pixel
    corner) puts the pixels of `mask`, as the renderer draws it."""
    px, py = pivot
    out = np.zeros_like(mask)
    for y, x in zip(*np.where(mask)):
        if r == 90:
            nx, ny = px + py - y - 1, py + x - px
        else:
            nx, ny = px + y - py, py + px - x - 1
        if 0 <= nx < 64 and 0 <= ny < 64:
            out[ny, nx] = True
    return out


def clearance(bt, anim, d, f, hair=False, cap=True, paths=None):
    """What the side view's hand keeps clear of: the base head and a cap's brim (and with
    `hair`, long hair: what a digit raised by the head is outlined against); with `paths`,
    those sheets instead."""
    m = np.zeros((64, 64), bool)
    if paths is None:
        paths = (FLIP_CLEAR if cap else FLIP_CLEAR[:1]) + (FLIP_HAIR if hair else [])
    for path in paths:
        path = path.format(bt=bt, anim=fall.sheet_name(anim))
        if not path.endswith(".png"):
            path = f"{path}/{fall.sheet_name(anim)}.png"
        r = 0 if anim in SINGLE_ROW else DIRS.index(d)
        img = np.array(Image.open(os.path.join(SHEETS, path)).convert("RGBA"))
        m |= img[r * 64:(r + 1) * 64, f * 64:(f + 1) * 64, 3] > 0
    return m


def specks(a, b, others):
    """Would the app's seam closer leave a speck between masks `a` and `b`? A gap of 1 or 2
    transparent pixels between two pieces it fills whole (they touch), a gap of 3 only in
    its middle: a lone pixel. True where a run of exactly 3 transparent pixels along a row
    or a column has `a` at one end and `b` at the other (`others`: opaque in between)."""
    opaque = a | b | others
    for m, am, bm in ((opaque, a, b), (opaque.T, a.T, b.T)):
        for y in range(64):
            row = m[y]
            for x in range(1, 61):
                if row[x - 1] and not row[x:x + 3].any() and row[x + 3]:
                    ends = {"a" if am[y, x - 1] else "b" if bm[y, x - 1] else None,
                            "a" if am[y, x + 3] else "b" if bm[y, x + 3] else None}
                    if ends == {"a", "b"}:
                        return True
    return False


def shift(m, dx, dy):
    """Mask `m` moved (dx, dy); what leaves the cell is gone."""
    out = np.zeros_like(m)
    h, w = m.shape
    out[max(0, dy):min(h, h + dy), max(0, dx):min(w, w + dx)] = \
        m[max(0, -dy):min(h, h - dy), max(0, -dx):min(w, w - dx)]
    return out


def side_flip(a, d, best=None):
    """The side view of the middle finger, the forearm moved `best` (dx forwards, dy down):
    (first frame, pose(k)); with no `best`, the test of a place instead: fits(dx, dy)."""
    bt = a.bt
    s = 1 if d == "right" else -1
    T = ("shoot", d, 10)
    ar = Archer(a, d)
    whole_arm, wsil = arm_piece(a, "thumbarm", T, rect=ar.rect, pivot=ar.pivot)
    # the forearm: the FLIP_FORE columns before the fist, turned a quarter up around the
    # first of them
    if s > 0:
        hi = ar.front - FLIP_FIST_COLS + 1
        lo = hi - FLIP_FORE
        px = lo
    else:
        lo = ar.front + FLIP_FIST_COLS
        hi = lo + FLIP_FORE
        px = hi
    ys = ar.arm_px[ar.arm_px[:, 1] == (lo if s > 0 else hi - 1)][:, 0]
    pivot = [px, int(ys.min() + ys.max() + 1) // 2]
    fore, fsil = arm_piece(a, "flipfore", T, rect=ar.rect, erase=[[0, 0, lo, 64], [hi, 0, 64, 64]],
                           pivot=pivot)
    r = -90 * s
    turned = quarter(fsil, pivot, r)
    # the upper arm: LPC's arm up to FLIP_EXT_AT columns short of the fist (the forearm's
    # columns too: their turned copy moves away), lengthened out to the elbow by copies of
    # its last column, one a pixel further each (an arm is the same all along: one column
    # repeated has no seams or cuffs in it)
    end = hi - FLIP_EXT_AT if s > 0 else lo + FLIP_EXT_AT
    before = [end, 0, 64, 64] if s > 0 else [0, 0, end, 64]
    upper, usil = arm_piece(a, "flipupper", T, rect=ar.rect, erase=[before])
    col = end - 1 if s > 0 else end
    ext, esil = arm_piece(a, "flipext", T, rect=ar.rect, erase=[[0, 0, col, 64], [col + 1, 0, 64, 64]])
    # the fist, its back to the camera, mirrored facing right so it reaches forwards
    fist, ksil, kcut = knuckle_fist(a)
    P = FLIP_FIST_PIVOT[0]
    if s > 0:
        ksil = np.fliplr(np.roll(ksil, 64 - 2 * P, axis=1))   # x -> 2P - 1 - x
        kcut = [2 * P - kcut[2], kcut[1], 2 * P - kcut[0], kcut[3]]
    wys, wxs = np.where(ksil)
    wrist = (float(wxs[wys == wys.max()].mean()), int(wys.max()))
    face = clearance(bt, *T, cap=False)
    near = clearance(bt, *T, hair=True)
    # a speck can open against any of them alone (a character wears one cap and one hair)
    cap = clearance(bt, *T, paths=FLIP_CLEAR[1:])
    hairs = [clearance(bt, *T, paths=FLIP_HAIR[i:i + 2]) for i in range(0, len(FLIP_HAIR), 2)]
    body = (body_cell(bt, *T)[..., 3] > 0) & ~arm_mask(bt, *T)
    looks = [face | body | c | h for c in (np.zeros_like(cap), cap) for h in [np.zeros_like(cap)] + hairs]
    source = finger_source(bt, d)

    def place(dx, dy):
        """The forearm moved (dx, dy), the fist on it, the finger: masks and offsets."""
        moved = shift(turned, s * dx, dy)
        tys, txs = np.where(moved)
        top = int(tys.min())
        ox = int(round(float(txs[tys == top].mean()) - wrist[0]))
        oy = top - wrist[1]
        drawn = shift(ksil, ox, oy)
        cut = [kcut[0] + ox, kcut[1] + oy, kcut[2] + ox, kcut[3] + oy]
        mid = int(round(txs[tys == tys.max()].mean()))       # the forearm's foot, the elbow
        # copies of the upper arm's last column (a copy at offset o covers column col + o),
        # from the next one out to the one under the elbow
        offs = list(range(s, mid - col + s, s))
        return moved, drawn, cut, (ox, oy), offs

    def digit(drawn, cut, dry):
        return a.finger(FIST_SRC, [0, 0, 64, 64], drawn, FINGER + 1, cut=cut, source=source,
                        dry=dry, near_head=near, knuckles=True)

    # the hand in front of the face, drawn over a cap's brim and the hair, never within the
    # seam closer's reach of the face (it would glue them together), and nowhere it would
    # leave a speck between the hand and the head, the body, a cap or long hair
    off_face = dilate4(dilate4(face))

    def fits(dx, dy):
        moved, drawn, cut, _, offs = place(dx, dy)
        skin, ring = digit(drawn, cut, True)
        # what moves away from LPC's arm: the forearm, the fist, the finger, the lengthening
        # (where a copy lies over LPC's own arm it only stands in for it)
        moving = moved | drawn | (np.any([shift(esil, o, 0) for o in offs], axis=0) & ~wsil)
        if ((moving | skin | ring) & off_face).any():
            return False
        # the jab moves the forearm and hand a pixel up: there too (the finger's outline is a
        # prop: the seam closer does not reach across it)
        hand = moved | drawn | skin
        return not any(specks(shift(hand, 0, -k), look & ~shift(hand, 0, -k), body | usil | shift(ring, 0, -k))
                       for k in (0, 1) for look in looks)

    if best is None:
        return fits
    dx, dy = best
    moved, drawn, cut, (ox, oy), offs = place(dx, dy)
    dig = digit(drawn, cut, False)
    jx, jy = FLIP_JAB

    def pose(k):
        ax, ay = jx * k, jy * k
        arm_l = [L(upper)] + [L(ext, o) for o in offs] + [L(fore, s * dx + ax, dy + ay, r)]
        # the hand in front of the face, a cap's brim and the hair
        hand_l = [L(fist, ox + ax, oy + ay, 0, -1 if s > 0 else 1)] + finger_layers(dig, ax, ay)
        return ar.layers(arm_l, over=hand_l)

    first = ar.layers([L(whole_arm, 0, 0, s * THUMB_RAISE)])
    return first, pose


def flip_off(a):
    out = {}
    bt = a.bt
    jx, jy = FLIP_JAB
    # from the side the hand as near the face as it can be, at eye height first (down lowers
    # it), at the same place both ways: LPC's left and right frames are mirrors
    fits = [side_flip(a, d) for d in ("left", "right")]
    best = next((v for v in FLIP_SIDE_PLACES if all(f(*v) for f in fits)), None)
    assert best, f"{bt}: no place from the side for the hand clear of the head"
    for d in DIRS:
        if d in ("left", "right"):
            out[d] = held(*side_flip(a, d, best))
            continue
        if d == "down":
            p = Pose(a, d, drop=["left"], cap=THUMB_DOWN_CAP)
            fist, ksil, kcut = knuckle_fist(a)
            up_arm, _ = arm_piece(a, "thumbraise", ("shoot", "down", 10), "left")
            sx, sy = FLIP_DOWN_SHIFT[bt]
            dig = a.finger(FIST_SRC, THUMB_DOWN["fist"], ksil, FINGER + 1, cut=kcut, source=finger_source(bt, d),
                           knuckles=True, near_head=shift(clearance(bt, "idle", d, 0, hair=True), -sx, -sy))

            # in front of the face and the hair
            def pose(k, p=p, fist=fist, dig=dig, sx=sx, sy=sy):
                ax, ay = jx * k + sx, jy * k + sy
                return p.layers(over=[L(fist, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(up_arm)])
        else:
            # the arm raised out to the side, the fist at shoulder height
            p = Pose(a, d, drop=["right"])
            h = FLIP_UP
            part = arm_of(bt, *h["src"], "right")
            mask_top = guns.mask_reference(bt)["rows"][0]
            above = body_cell(bt, *h["src"])[..., 3] > 0
            above &= in_rects([[int(part[:, 1].min()) + 2, 0, 64, mask_top]])
            fys, fxs = np.where(above)
            hand = [int(fxs.min()), int(fys.min()), int(fxs.max()) + 1, mask_top]
            arm, sil = arm_piece(a, "fliparm", h["src"], "right", hand=hand)
            up_arm, _ = arm_piece(a, "flipraise", h["raise_src"], "right")
            sx, sy = FLIP_UP_SHIFT
            # the fist is small and a sleeve can reach it: the finger's skin is an open hand's
            src = ("spellcast", "up", 5)
            hp = arm_of(bt, *src, "right")
            dig = a.finger(h["src"], [hand[0], hand[1], hand[2], mask_top + 4], sil, FINGER,
                           source=(src, [int(hp[:, 1].min()), FLIP_TOP, int(hp[:, 1].max()) + 4, 33]),
                           near_head=shift(clearance(bt, "idle", d, 0, hair=True), -sx, -sy))

            # tucked a pixel under the head's edge, so no seam opens between
            def pose(k, p=p, arm=arm, dig=dig, sx=sx, sy=sy):
                ax, ay = jx * k + sx, jy * k + sy
                return p.layers(arms=[L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(up_arm)])
        out[d] = held(first, pose)
    return out


# ----------------------------------------------------------------------------- talk
# Chatting: the standing frame with each arm taken from a frame whose torso is the same
# (spellcast 1-3, emote 0: LPC draws only the arms differently). Per frame: (arm on the
# viewer's left / near, arm on the right / far, head nod px, duration). Arm codes: "idle"
# hanging, "on" both hands in front (spellcast 1), "to" together (spellcast 2), "out" the open
# hand out to the side, palm up (spellcast 3), "hip" the hand on the hip (emote 0). The last
# frame is on its way back to the first, so the loop never stands still.
TALK_SRC = {"idle": ("idle", 0), "on": ("spellcast", 1), "to": ("spellcast", 2), "out": ("spellcast", 3),
            "hip": ("emote", 0)}
TALK = {
    "down": [("idle", "idle", 0, 260), ("out", "hip", 1, 240), ("out", "hip", 0, 220), ("on", "on", 0, 260),
             ("on", "on", 1, 220), ("to", "hip", 0, 280), ("idle", "out", 1, 240), ("idle", "on", 0, 200)],
    "up": [("idle", "idle", 0, 260), ("hip", "out", 1, 240), ("hip", "out", 0, 220), ("on", "on", 0, 260),
           ("on", "on", 1, 220), ("out", "out", 0, 280), ("out", "idle", 1, 240), ("on", "idle", 0, 200)],
    "right": [("idle", "idle", 0, 260), ("on", "idle", 1, 240), ("on", "on", 0, 220), ("to", "to", 0, 260),
              ("to", "to", 1, 220), ("hip", "on", 0, 280), ("on", "on", 1, 240), ("idle", "on", 0, 200)],
}
TALK["left"] = TALK["right"]
TALK_PAD = 2


def talk(a):
    out = {}
    bt = a.bt
    for d in DIRS:
        sides = ("left", "right") if d in ("down", "up") else ("near", "far")
        p = Pose(a, d, drop=sides)
        cache = {}

        def arm(code, side, d=d, cache=cache):
            """[layer] of one arm, [] when the frame hides it behind the body. The torso of
            these frames is the standing one's, so the arm is everything around it (TALK_PAD px
            beyond its mask): the sleeve, its outline and where it meets the shirt come whole."""
            if (code, side) not in cache:
                anim, f = TALK_SRC[code]
                src = (anim, d, f)
                part = arm_of(bt, *src, side)
                if part is None:
                    cache[code, side] = []
                else:
                    box = rect_of(part, pad=TALK_PAD)
                    cache[code, side] = [L(a.cut(f"{code}{side}", "arms", *src, rects=[], whole=[box]))]
            return cache[code, side]

        steps = []
        for left, right, nod, t in TALK[d]:
            # the far arm (from the side) is behind the body
            if d in ("down", "up"):
                layers = p.layers(arms=arm(left, sides[0]) + arm(right, sides[1]), head=(0, nod))
            else:
                layers = p.layers(behind=arm(right, "far"), arms=arm(left, "near"), head=(0, nod))
            steps.append((layers, t))
        out[d] = timed(steps)
    return out


ACTIONS = [
    ("thumbs_up", "Thumbs up", True),
    ("flip_off", "Middle finger", True),
    ("talk", "Talking", True),
]
# talking moves no piece away from where LPC draws it (the arms come from frames with the
# same torso): the gaps are LPC's own, and the seam closer would only bridge the hair to a hand
NO_SEAMS = {"talk"}


def loop_from(dirs):
    """Index of the frame with the `hold` event (0 if none), the same in every direction."""
    starts = {next((i for i, f in enumerate(frames) if "hold" in f.get("events", [])), 0)
              for frames in dirs.values()}
    assert len(starts) == 1, f"hold frame differs between directions: {starts}"
    return starts.pop()


def build(bt):
    a = Author(bt)
    dirs = {"thumbs_up": thumbs_up(a), "flip_off": flip_off(a), "talk": talk(a)}
    actions = {}
    for aid, label, loop in ACTIONS:
        action = {"label": label, "loop": loop}
        start = loop_from(dirs[aid]) if loop else 0
        if start:
            action["loopFrom"] = start  # the raise plays once, the gesture loops
        action["directions"] = {d: dirs[aid][d] for d in DIRS}
        actions[aid] = action
    return a, {"pieces": a.pieces, "actions": actions}


def main():
    built = {bt: build(bt) for bt in BODY_TYPES}
    # one outline image per shape, shared by both body types
    props, rename = {}, {}
    for bt, (a, _) in built.items():
        for name, (img, pv) in a.props.items():
            key = None
            for other, (oimg, _) in props.items():
                if oimg.shape == img.shape and (oimg == img).all():
                    key = other
            if key is None:
                key = f"social_outline_{len(props) + 1}"
                props[key] = (img, pv)
            rename[(bt, name)] = key
    body_types = {}
    for bt, (a, doc) in built.items():
        for act in doc["actions"].values():
            for frames in act["directions"].values():
                for fr in frames:
                    for layer in fr["layers"]:
                        if (bt, layer["p"]) in rename:
                            layer["p"] = rename[(bt, layer["p"])]
        body_types[bt] = doc
    rects, atlas = guns.pack_props(props)
    os.makedirs(os.path.dirname(OUT_PNG), exist_ok=True)
    Image.fromarray(atlas).save(OUT_PNG)
    doc = {
        "id": "social",
        "generatedBy": "tools/extended/build_social.py",
        "props": {
            "image": "extended/social.png",
            "pieces": {n: {"rect": list(rects[n]), "pivot": list(props[n][1])} for n in props},
            "credits": [{
                "file": "extended/social",
                "notes": "Outlines of the raised thumb, middle finger and folded knuckles, drawn for the "
                         "extended social actions.",
                "authors": ["brotochola"],
                "licenses": ["CC-BY-SA 3.0", "GPL 3.0"],
                "urls": ["https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended"],
            }],
        },
        # the arms are cut with the weapons' arm masks
        "maskReference": {bt: guns.mask_reference(bt) for bt in BODY_TYPES},
        "actions": [{"id": aid, "label": label, "bake": False, **({"seams": False} if aid in NO_SEAMS else {})}
                    for aid, label, _ in ACTIONS],
        "bodyTypes": body_types,
    }
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_PNG} ({atlas.shape[1]}x{atlas.shape[0]}) and {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
