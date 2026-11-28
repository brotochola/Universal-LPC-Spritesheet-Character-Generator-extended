#!/usr/bin/env python3
"""
Authoring tool for three social actions of an urban game, no weapon, in the 4 directions,
made of drawings the standard sheet already has: the standing frame (idle 0) with arms of
other frames swapped in, cut with the arm masks.

thumbs_up  a thumbs up: a short raise, then the fist held out with the thumb up, jabbing it
           a pixel. The thumb is the fist's own pixels (a column of the hand moved up over
           it, so it takes the skin, or the glove) with a drawn outline around it
           (`social_outline_*`, computed from the base body).
flip_off   the middle finger: an arm raised high with the open hand (spellcast 5), its
           fingers folded (the top of the hand erased, a knuckle line drawn across the cut)
           but the middle one, standing up from the centre of the fist; jabbed a pixel.
           From the side the hand is turned to the camera (the front view's raised hand
           on the side arm): edge-on, a raised middle finger reads as a thumb.
talk       chatting: small hand gestures (open hands, both hands, pointing at the listener,
           a hand on the hip) and small nods, looping in about two seconds.

Writes spritesheets/extended/social.png (the outlines of the digits and knuckles) and
sources/extended/definitions/social.json. Run from the repo root:
    python3 tools/extended/build_social.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import os, sys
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


def pants_path(bt):
    return "legs/pants/%s" % ("thin" if bt == "female" else "male")


def waist(bt, anim, d, f):
    """First row of the reference pants: where the legs start."""
    ys, _ = np.where(cell(pants_path(bt), anim, d, f)[..., 3] > 0)
    return int(ys.min())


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


# ----------------------------------------------------------------------------- the finger
DIGIT_MIN = 6       # pieces under 6 pixels are cleaned away: the digit goes into the fist
THUMB = 3           # rows of skin the thumb stands over the fist...
FINGER = 4          # ...and the middle finger (each also covers the fist's top outline)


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

    def finger(self, src, fist, silhouette, up, column=None, cut=None):
        """A digit standing `up` rows over a fist of frame `src` (fist: rect around the hand
        in that frame), one pixel wide. It is a column of the hand itself: a top outline and
        the skin under it, moved so that the outline is the tip and the skin stands over the
        fist, covering its top outline in that column (the digit grows out of the fist). Its
        sides are outlined by a drawn prop, where nothing of the arm (`silhouette`, cell mask
        of the arm as drawn) already is.
        `cut`: the rect erased from an open hand to fold its fingers (the arm piece's
        `erase`); the fist is what is left, and the cut edge (the knuckles) gets the drawn
        outline too.
        Returns (skin piece, its offset, outline prop, outline position): layers drawn after
        the arm, with the arm's offset."""
        body = body_cell(self.bt, *src)
        opaque = body[..., 3] > 0
        hand = opaque & in_rects([fist])                    # the hand as LPC draws it
        drawn = silhouette & in_rects([fist])               # the fist as the arm piece draws it
        ys, xs = np.where(drawn)
        top = int(ys.min())
        tx = xs[ys == top]
        c = column if column is not None else int(tx.min() + tx.max()) // 2
        ctop = int(np.where(drawn[:, c])[0].min())
        # the outline colour of the base body is LPC's darkest skin shade
        dark = (np.abs(body[..., :3].astype(int) - OUTLINE).sum(-1) < 8) & opaque
        luma = body[..., :3].astype(float) @ [0.3, 0.59, 0.11]
        mid = np.array([0xE4, 0xA4, 0x7C]) @ [0.3, 0.59, 0.11]     # the skin's mid tone
        rows = max(up + 2, DIGIT_MIN)

        # the column the digit is taken from: near it, with a top outline and that much skin
        # under it (a fist has lines between its fingers), closest to the mid tone
        found = []
        for sc in range(c - 2, c + 3):
            if not hand[:, sc].any():
                continue
            stop = int(np.where(hand[:, sc])[0].min())
            skin_rows = slice(stop + 1, stop + rows)
            sk = hand[skin_rows, sc] & ~dark[skin_rows, sc]
            if dark[stop, sc] and sk.shape[0] == rows - 1 and sk.all():
                tone = abs(float(luma[skin_rows, sc].mean()) - mid)
                found.append((abs(sc - c) > 1, tone, abs(sc - c), sc, stop))
        assert found, f"{self.bt} {src}: no skin under the fist's top near {c}"
        *_, sc, stop = min(found)
        skin = self.cut(f"digit{sc}x{stop}h{rows}", "arms", *src, rects=[],
                        whole=[[sc, stop, sc + 1, stop + rows]])
        dx, dy = c - sc, (ctop - up - 1) - stop
        m = np.zeros((64, 64), bool)
        m[ctop - up - 1:ctop + 1, c] = True                  # tip and skin
        drawn_all = silhouette | m
        ring = dilate4(drawn_all) & ~drawn_all
        near = np.zeros((64, 64), bool)
        near[ctop - up:ctop + 1, c - 1:c + 2] = True
        if cut:
            near |= in_rects([[cut[0] - 1, cut[1], cut[2] + 1, cut[3]]])
            near[:ctop - up] = False
        ring &= near
        ry, rx = np.where(ring)
        x0, y0 = int(rx.min()), int(ry.min())
        img = np.zeros((int(ry.max()) - y0 + 1, int(rx.max()) - x0 + 1, 4), np.uint8)
        img[ry - y0, rx - x0] = (*OUTLINE, 255)
        return skin, (dx, dy), self.prop(img), (x0, y0)


def finger_layers(fing, ax=0, ay=0):
    skin, (dx, dy), outline, (ox, oy) = fing
    return [L(outline, ox + ax, oy + ay), L(skin, dx + ax, dy + ay)]


class Pose:
    """The standing frame (idle 0) cut so arms can be swapped: legs, the torso without the
    arms in `drop` (from row `cap` down, so the shoulders stay; all of them without it), the
    head, back hair and gear."""

    def __init__(self, a, d, drop=(), cap=None):
        bt = a.bt
        S = ("idle", d, 0)
        w = waist(bt, *S)
        gone = [rect_of(arm_of(bt, *S, side), pad=1, top=cap, bottom=58) for side in drop
                if arm_of(bt, *S, side) is not None]
        tag = "torso" + "".join(s[0] for s in sorted(drop)) + (str(cap) if cap else "")
        self.lower = a.cut("legs", "lower", *S, cut=w)
        er = {"erase": gone} if gone else {}
        self.upper = a.cut(tag, "upper", *S, cut=w, fill=FILL, **er)
        self.head = a.cut("head", "head", *S)
        self.headback = a.cut("headback", "headback", *S, fill=FILL)
        self.gear = a.cut("gear", "gear", *S, fill=FILL)
        self.gearback = a.cut("gearback", "gearback", *S, fill=FILL)

    def layers(self, behind=(), arms=(), over=(), head=(0, 0)):
        """Layers: back hair, back gear, `behind` (arms behind the body), legs, torso, gear,
        `arms`, head, `over` (in front of the head); the head and back hair moved `head`."""
        hx, hy = head
        return ([L(self.headback, hx, hy), L(self.gearback)] + list(behind)
                + [L(self.lower), L(self.upper), L(self.gear)] + list(arms)
                + [L(self.head, hx, hy)] + list(over))


def arm_piece(a, tag, src, side=None, rect=None, hand=None, erase=None, pivot=None):
    """An arm of frame `src`: one of its arm mask's two arms (`side`) or the arm pixels in
    `rect`, plus everything in `hand` (a hand above the mask's first row, row 33), minus
    `erase`. Returns (piece, cell mask of what it draws, from the base body)."""
    bt = a.bt
    if rect is None:
        rect = rect_of(arm_of(bt, *src, side), pad=1)
    kw = {}
    if hand: kw["whole"] = [hand]
    if erase: kw["erase"] = erase
    if pivot: kw["pivot"] = pivot
    name = a.cut(tag, "arms", *src, rects=[rect], **kw)
    body = body_cell(bt, *src)[..., 3] > 0
    sil = (arm_mask(bt, *src) & in_rects([rect])) | (body & in_rects([hand] if hand else []))
    if erase:
        sil &= ~in_rects(erase)
    return name, sil


def timed(steps):
    return [{"t": t, "layers": layers} for layers, t in steps]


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
#   up          the slash's arm bent out to the side (1h_slash up 1), the fist at shoulder
#               height, on the standing frame; the raise is that arm turned down.
# The thumb stands THUMB rows over the middle of the fist's top.
THUMB_RAISE = 50
THUMB_UP_RAISE = 30
THUMB_JAB = {"down": (0, -1), "up": (0, -1), "right": (1, 0), "left": (-1, 0)}
THUMB_DOWN = dict(src=("1h_slash", "down", 0), rect=[13, 33, 23, 38], hand=[12, 26, 23, 33],
                  fist=[12, 26, 24, 37])
THUMB_DOWN_SHIFT, THUMB_DOWN_CAP = (-2, 0), 38
THUMB_UP_SRC = ("1h_slash", "up", 1)
GESTURE_T = [110, 500, 120, 380, 120, 600]     # the raise, then held with two jabs


def shoulder(part):
    """Where an arm (arm mask pixels) meets the torso: the middle of its top rows."""
    top = part[part[:, 0] <= part[:, 0].min() + 1]
    return [int(round(top[:, 1].mean())), int(part[:, 0].min()) + 1]


def held(steps_first, pose):
    """The raise, then the gesture held with two one-pixel jabs."""
    return timed(zip([steps_first] + [pose(k) for k in (0, 1, 0, 1, 0)], GESTURE_T))


def thumbs_up(a):
    out = {}
    bt = a.bt
    for d in DIRS:
        jx, jy = THUMB_JAB[d]
        if d in ("left", "right"):
            s = 1 if d == "right" else -1
            T = ("shoot", d, 10)
            parts = arm_parts(bt, *T)[:2]
            arm_px = max(parts, key=lambda p: p[:, 1].max() * s)       # the one pointing ahead
            ar = rect_of(arm_px, pad=1)
            # the shoulder: the arm's inner end, half way down it
            inner = int(arm_px[:, 1].min()) if s > 0 else int(arm_px[:, 1].max()) + 1
            at_inner = arm_px[np.abs(arm_px[:, 1] - inner) <= 1]
            pivot = [inner, int(round(at_inner[:, 0].mean()))]
            body = a.cut("thumb", "body", *T, erase=[ar], fill=FILL)
            arm, sil = arm_piece(a, "thumbarm", T, rect=ar, pivot=pivot)
            hd = a.cut("head", "head", *T)
            hb = a.cut("headback", "headback", *T, fill=FILL)
            gr = a.cut("gear", "gear", *T, fill=FILL)
            gb = a.cut("gearback", "gearback", *T, fill=FILL)
            front = int(arm_px[:, 1].max()) if s > 0 else int(arm_px[:, 1].min())
            fist = [front - 6, 0, front + 1, 64] if s > 0 else [front, 0, front + 7, 64]
            dig = a.finger(T, fist, sil, THUMB)

            def pose(k=0, raised=True, r=0, arm=arm, dig=dig, parts=(hb, gb, body, gr, hd)):
                hb, gb, body, gr, hd = parts
                ax, ay = jx * k, jy * k
                arm_l = [L(arm, ax, ay, r)] + (finger_layers(dig, ax, ay) if raised else [])
                return [L(hb), L(gb), L(body), L(gr)] + arm_l + [L(hd)]

            first = pose(raised=False, r=s * THUMB_RAISE)
        elif d == "down":
            p = Pose(a, d, drop=["left"], cap=THUMB_DOWN_CAP)
            h = THUMB_DOWN
            arm, sil = arm_piece(a, "thumbarm", h["src"], rect=h["rect"], hand=h["hand"])
            up_arm, _ = arm_piece(a, "thumbraise", ("shoot", "down", 10), "left")
            dig = a.finger(h["src"], h["fist"], sil, THUMB)
            sx, sy = THUMB_DOWN_SHIFT

            # facing the camera the raised fist is in front of the face and the hair
            def pose(k=0, p=p, arm=arm, dig=dig):
                ax, ay = jx * k + sx, jy * k + sy
                return p.layers(over=[L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(up_arm)])
        else:
            p = Pose(a, d, drop=["right"])
            part = arm_of(bt, *THUMB_UP_SRC, "right")
            arm, sil = arm_piece(a, "thumbarm", THUMB_UP_SRC, "right", pivot=shoulder(part))
            fist = rect_of(part[part[:, 1] >= part[:, 1].max() - 5], pad=1)
            dig = a.finger(THUMB_UP_SRC, fist, sil, THUMB)

            def pose(k=0, p=p, arm=arm, dig=dig):
                ax, ay = jx * k, jy * k
                return p.layers(arms=[L(arm, ax, ay)] + finger_layers(dig, ax, ay))

            first = p.layers(arms=[L(arm, 0, 0, THUMB_UP_RAISE)])
        out[d] = held(first, pose)
        out[d][0]["events"] = ["raise"]
        out[d][1]["events"] = ["hold"]
    return out


# ----------------------------------------------------------------------------- middle finger
# An arm raised high with the open hand, fingers up (spellcast 5; the raise before it is the
# arm out at shoulder height, spellcast 4), per direction the arm of the hand that reads best:
#   down   the arm on the viewer's left (the right hand), up beside the head, in front of the
#          head and the hair;
#   up     the arm on the viewer's right (the right hand), up beside the head;
#   side   seen edge-on a raised middle finger reads as a thumb, so the hand is turned to the
#          camera: the archer's arm out at the target (as the thumbs up) without the end of its
#          fist, raised FLIP_SIDE_RAISE degrees, and at its wrist the front view's raised hand
#          (spellcast down 5, its top FLIP_HAND_ROWS rows); the raise is the thumbs up's.
# The hand's top FLIP_FOLD rows are erased (the fingers folded) and an outline is drawn along
# the cut, the knuckle line; the middle finger stands FINGER rows over its centre.
FLIP_ARM = {"down": "left", "up": "right"}
FLIP_TOP = 16          # the raised hand is above the arm mask's rows: taken whole from here
FLIP_FOLD = 5
FLIP_JAB = (0, -1)
FLIP_SIDE_RAISE = 15    # from the side the arm out at the target is raised this far...
FLIP_SIDE_FIST = 3      # ...without its last columns (the fist)...
FLIP_SIDE_HAND = {"right": "left", "left": "right"}   # ...and a raised hand of the front view
FLIP_HAND_ROWS = 8      # rows of that hand above its wrist...
FLIP_HAND_SINK = (0, 1)  # ...which sinks onto the forearm's end (forwards, down)


def raised_hand(a, tag, src, side, fold=None, rows=None):
    """The arm `side` of frame `src` with its raised hand (body pixels above the arm mask's
    first row, in the arm's columns and three more on its outer side), optionally with its
    top `fold` rows erased, or only the top `rows` rows of the hand (without the forearm).
    Returns (arm piece, hand-only piece, arm silhouette, hand rect, cut rect)."""
    bt = a.bt
    part = arm_of(bt, *src, side)
    ar = rect_of(part, pad=1)
    mask_top = guns.mask_reference(bt)["rows"][0]
    body = body_cell(bt, *src)[..., 3] > 0
    x0, x1 = (ar[0] - 3, ar[2]) if part[:, 1].mean() < 32 else (ar[0], ar[2] + 3)
    hand = [max(0, x0), FLIP_TOP, min(64, x1), mask_top]
    hys, hxs = np.where(body & in_rects([hand]))
    cut = None
    kw = {}
    if not len(hys):           # the hand is within the mask's rows
        arm = a.cut(tag, "arms", *src, rects=[ar])
        return arm, None, arm_mask(bt, *src) & in_rects([ar]), None, None
    hand = [int(hxs.min()), FLIP_TOP, int(hxs.max()) + 1, mask_top]
    if rows:
        hand[3] = int(hys.min()) + rows
        _, hxs = np.where(body & in_rects([hand]))
        hand[0], hand[2] = int(hxs.min()), int(hxs.max()) + 1
    if fold:
        top = int(hys.min())
        _, fxs = np.where(body & in_rects([[hand[0], top, hand[2], top + fold]]))
        cut = [int(fxs.min()) - 1, FLIP_TOP, int(fxs.max()) + 2, top + fold]
        kw["erase"] = [cut]
    # with `rows` only the hand is used (no arm piece); otherwise only the arm
    arm = None if rows else a.cut(tag, "arms", *src, rects=[ar], whole=[hand], **kw)
    only = a.cut(tag, "arms", *src, rects=[], whole=[hand], **kw) if rows else None
    sil = (arm_mask(bt, *src) & in_rects([ar])) | (body & in_rects([hand]))
    if cut:
        sil &= ~in_rects([cut])
    return arm, only, sil, hand, cut


def side_flip(a, d):
    """From the side: the arm out at the target (the archer's, as the thumbs up) without its
    fist, raised FLIP_SIDE_RAISE degrees, and at its wrist the raised hand of the front view
    (spellcast down 5) folded with the middle finger up: the hand turned to the camera, so the
    knuckle line shows. Returns (first frame, pose(k))."""
    bt = a.bt
    s = 1 if d == "right" else -1
    T = ("shoot", d, 10)
    parts = arm_parts(bt, *T)[:2]
    arm_px = max(parts, key=lambda p: p[:, 1].max() * s)
    ar = rect_of(arm_px, pad=1)
    inner = int(arm_px[:, 1].min()) if s > 0 else int(arm_px[:, 1].max()) + 1
    at_inner = arm_px[np.abs(arm_px[:, 1] - inner) <= 1]
    pivot = [inner, int(round(at_inner[:, 0].mean()))]
    body = a.cut("thumb", "body", *T, erase=[ar], fill=FILL)
    hd = a.cut("head", "head", *T)
    hb = a.cut("headback", "headback", *T, fill=FILL)
    gr = a.cut("gear", "gear", *T, fill=FILL)
    gb = a.cut("gearback", "gearback", *T, fill=FILL)
    whole_arm, _ = arm_piece(a, "thumbarm", T, rect=ar, pivot=pivot)
    front = int(arm_px[:, 1].max()) if s > 0 else int(arm_px[:, 1].min())
    wx = front - s * FLIP_SIDE_FIST
    fist_cols = [wx + 1, 0, 64, 64] if s > 0 else [0, 0, wx, 64]
    fore, _ = arm_piece(a, "flipfore", T, rect=ar, erase=[fist_cols], pivot=pivot)
    # the wrist, turned with the forearm around the shoulder
    r = -s * FLIP_SIDE_RAISE
    wy = float(arm_px[arm_px[:, 1] == wx][:, 0].mean())
    th = np.radians(r)
    ux, uy = wx + 0.5 - pivot[0], wy + 0.5 - pivot[1]
    wrist = (pivot[0] + ux * np.cos(th) - uy * np.sin(th), pivot[1] + ux * np.sin(th) + uy * np.cos(th))
    H = ("spellcast", "down", 5)
    side = FLIP_SIDE_HAND[d]
    _, only, sil, hand, cut = raised_hand(a, f"fliptwist{side[0]}", H, side, FLIP_FOLD, FLIP_HAND_ROWS)
    sil = sil & in_rects([hand])
    dig = a.finger(H, [cut[0], FLIP_TOP, cut[2], hand[3]], sil, FINGER, cut=cut)
    # the hand's wrist: the middle of its bottom row
    bys, bxs = np.where(sil)
    bot = int(bys.max())
    hw = (float(bxs[bys == bot].mean()) + 0.5, bot + 0.5)
    sx, sy = FLIP_HAND_SINK
    ox, oy = int(round(wrist[0] - hw[0])) + s * sx, int(round(wrist[1] - hw[1])) + sy
    jx, jy = FLIP_JAB

    def pose(k=0):
        ax, ay = jx * k, jy * k
        hand_l = [L(only, ox + ax, oy + ay)] + finger_layers(dig, ox + ax, oy + ay)
        return [L(hb), L(gb), L(body), L(gr), L(fore, ax, ay, r), L(hd)] + hand_l

    first = [L(hb), L(gb), L(body), L(gr), L(whole_arm, 0, 0, s * THUMB_RAISE), L(hd)]
    return first, pose


def flip_off(a):
    out = {}
    for d in DIRS:
        if d in ("left", "right"):
            first, pose = side_flip(a, d)
            out[d] = held(first, pose)
            out[d][0]["events"] = ["raise"]
            out[d][1]["events"] = ["hold"]
            continue
        side = FLIP_ARM[d]
        src, rsrc = ("spellcast", d, 5), ("spellcast", d, 4)
        p = Pose(a, d, drop=[side])
        arm, _, sil, hand, cut = raised_hand(a, "fliparm", src, side, FLIP_FOLD)
        fist = [cut[0], FLIP_TOP, cut[2], hand[3] + 4]
        dig = a.finger(src, fist, sil, FINGER, cut=cut)
        up_arm, *_ = raised_hand(a, "flipraise", rsrc, side)
        jx, jy = FLIP_JAB

        def pose(k=0, p=p, arm=arm, dig=dig, d=d):
            ax, ay = jx * k, jy * k
            fing = finger_layers(dig, ax, ay)
            if d == "down":
                return p.layers(over=[L(arm, ax, ay)] + fing)
            return p.layers(arms=[L(arm, ax, ay)] + fing)

        first = p.layers(over=[L(up_arm)]) if d == "down" else p.layers(arms=[L(up_arm)])
        out[d] = held(first, pose)
        out[d][0]["events"] = ["raise"]
        out[d][1]["events"] = ["hold"]
    return out


# ----------------------------------------------------------------------------- talk
# Chatting: the standing frame with each arm taken from a frame whose torso is the same
# (spellcast 1-3, emote 0: LPC draws only the arms differently) or from the archer pointing
# (shoot down 10, as `point`). Per frame: (arm on the viewer's left / near, arm on the right
# / far, head nod px, duration). Arm codes: "idle" hanging, "on" both hands in front (spellcast
# 1), "to" together (spellcast 2), "out" the open hand out to the side, palm up (spellcast 3),
# "hip" the hand on the hip (emote 0), "pt" pointing at the listener.
TALK_SRC = {"idle": ("idle", 0), "on": ("spellcast", 1), "to": ("spellcast", 2), "out": ("spellcast", 3),
            "hip": ("emote", 0), "pt": ("shoot", 10)}
TALK = {
    "down": [("idle", "idle", 0, 260), ("out", "hip", 1, 240), ("out", "hip", 0, 220), ("on", "on", 0, 260),
             ("on", "on", 1, 220), ("pt", "hip", 0, 280), ("idle", "out", 1, 240), ("idle", "idle", 0, 200)],
    "up": [("idle", "idle", 0, 260), ("hip", "out", 1, 240), ("hip", "out", 0, 220), ("on", "on", 0, 260),
           ("on", "on", 1, 220), ("out", "out", 0, 280), ("out", "idle", 1, 240), ("idle", "idle", 0, 200)],
    "right": [("idle", "idle", 0, 260), ("on", "idle", 1, 240), ("on", "on", 0, 220), ("to", "to", 0, 260),
              ("to", "to", 1, 220), ("hip", "on", 0, 280), ("on", "on", 1, 240), ("idle", "idle", 0, 200)],
}
TALK["left"] = TALK["right"]


def talk(a):
    out = {}
    bt = a.bt
    for d in DIRS:
        sides = ("left", "right") if d in ("down", "up") else ("near", "far")
        p = Pose(a, d, drop=sides)
        cache = {}

        def arm(code, side, p=p, d=d, cache=cache):
            """[layer] of one arm, [] when the frame hides it behind the body."""
            if (code, side) not in cache:
                anim, f = TALK_SRC[code]
                src = (anim, d, f)
                part = arm_of(bt, *src, side)
                cache[code, side] = [] if part is None else [L(arm_piece(a, f"{code}{side}", src, side)[0])]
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


def build(bt):
    a = Author(bt)
    dirs = {"thumbs_up": thumbs_up(a), "flip_off": flip_off(a), "talk": talk(a)}
    actions = {aid: {"label": label, "loop": loop, "directions": {d: dirs[aid][d] for d in DIRS}}
               for aid, label, loop in ACTIONS}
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
        "actions": [{"id": aid, "label": label, "bake": False} for aid, label, _ in ACTIONS],
        "bodyTypes": body_types,
    }
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_PNG} ({atlas.shape[1]}x{atlas.shape[0]}) and {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
