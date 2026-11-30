#!/usr/bin/env python3
"""
Authoring tool for the phone actions: a character with a smartphone, in the 4
directions, standing and walking, looking at the phone or looking ahead.

phone_look_idle   standing, looking at the phone held in both hands in front of the
                  chest (LPC's spellcast 2: both hands together, a natural texting
                  pose). It breathes (the upper body a pixel), the screen scrolls and
                  the head nods; it loops.
phone_idle        the same hold and the same frames, the head up, looking ahead.
phone_look_walk   LPC's walk legs (frames 1-8) under the same hold, the upper body
                  bobbing with the walk, the head down.
phone_walk        the same walk, the head up.

The two actions of a pair have the same frames, timing and layers but the head ones
(`head`, `face`, `hair` and the back hair), so a game can swap them on any frame: the
character looks down at the phone or up ahead and nothing else moves.

How the head looks down at the phone:
  down   the eyes a pixel lower (`face` piece with `shift`) and the head 1 px lower;
  up     the head 1 px lower, the neck bent;
  side   the face and hair tipped forward around the nape (TIP degrees; turned with
         the method picked in the app) and the eyes a pixel lower; the back hair
         keeps hanging straight down.

How the phone is held (the prop is drawn below as outlined pixel rows):
  down   its back (the case and the camera lens) standing on the fists, under the
         chin, over the head and the torso; the fists drawn again over its bottom;
  up     in front of the chest, so behind the body: only a glint of the lit screen
         shows over the right shoulder, next to the neck (none under long hair);
  side   edge-on over the hands, rising forward, the screen throwing a little light
         towards the face; the near hand's fingers over it.

Writes spritesheets/extended/phone.png (the prop) and
sources/extended/definitions/phone.json. Run from the repo root:
    python3 tools/extended/build_phone.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import os, sys
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_guns as guns  # noqa: E402  (packing, arm masks, head anchors, layers, JSON)
import build_fall as fall  # noqa: E402  (the neutral expression patch: the eyes)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "phone.json")
OUT_PNG = os.path.join(SHEETS, "extended", "phone.png")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
POSE = ("spellcast", 2)   # both hands together in front of the chest
WALK_FRAMES = range(1, 9)
WALK_MS = 125             # LPC's own walk: a game can also swap with `walk`

# ----------------------------------------------------------------------------- prop art
PAL = {
    "c": (96, 104, 120),    # case: mid grey, so it shows on dark clothes and on skin
    "C": (134, 144, 160),   # case, lit edge
    "l": (26, 28, 34),      # camera lens
    "S": (120, 190, 232),   # screen
    "T": (206, 238, 252),   # screen, bright (the top, a line of text)
    "s": (78, 140, 196),    # screen, a darker line
}
OUTLINE = (20, 21, 27)
GLOW = (176, 224, 255, 80)   # light the screen throws towards the face (side view)

# seen from the back, facing the camera: the case and the camera lens (top left)
BACK = ["lcC",
        "ccC",
        "ccC",
        "ccc"]
# the lit screen, seen from behind the character; two pages for the scroll
SCREEN = {"a": ["TTS",
                "SsS",
                "SSS",
                "sSs"],
          "b": ["TSS",
                "SSs",
                "SsS",
                "SSS"]}
# edge-on from the side, facing right: the case with the screen on top, rising
# towards the front (held tilted towards the face); two brightnesses of the screen
SIDE = {"a": ["...TT",
              ".TTcc",
              "Tcc..",
              "c...."],
        "b": ["...TS",
              ".STcc",
              "Tcc..",
              "c...."]}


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


def side_view(rows):
    """The edge-on phone, outlined, with the light of its screen above it (towards the
    face): a faint row over the outline above every lit pixel."""
    img = outline(grid(rows))
    lit = np.zeros(img.shape[:2], bool)
    for ch in "TS":
        lit |= (img[..., :3] == PAL[ch]).all(-1) & (img[..., 3] > 0)
    out = np.zeros((img.shape[0] + 1, img.shape[1], 4), np.uint8)
    out[1:] = img
    lit = np.pad(lit, ((1, 0), (0, 0)))
    glow = np.zeros_like(lit)
    glow[:-2] = lit[2:]
    glow &= out[..., 3] == 0
    out[glow] = GLOW
    h, w = out.shape[:2]
    return out, (w // 2, h // 2)


def build_props():
    """{name: (rgba, pivot)}. Flat views pivot on their centre."""
    props = {}
    back = outline(grid(BACK))
    props["phone_back"] = (back, (back.shape[1] // 2, back.shape[0] // 2))
    for k, rows in SCREEN.items():
        img = outline(grid(rows))
        props[f"phone_screen_{k}"] = (img, (img.shape[1] // 2, img.shape[0] // 2))
    for k, rows in SIDE.items():
        props[f"phone_side_{k}"] = side_view(rows)
    return props


# ----------------------------------------------------------------------------- the pose
def cell_mask(path, d, f):
    return guns.base_cell(os.path.join(SHEETS, path), d, f)[..., 3] > 0


def head_mask(bt, anim, d, f):
    return cell_mask(f"head/heads/human/{bt}/{anim}.png", d, f)


def body_mask(bt, anim, d, f):
    return cell_mask(f"body/bodies/{bt}/{anim}.png", d, f)


def eyes(bt, anim, d, f):
    """Rect of the eyes in a frame: the neutral expression patch without the brows above
    them and the plain skin row under them (moved down, they cover that row)."""
    x0, y0, x1, y1 = fall.eye_band(bt, anim, d, f)
    # eye_band = [x0, top - BROWS, x1, last row]: the patch starts with the brows
    return [x0, y0 + fall.BROWS + EYES_BELOW_TOP, x1, y1]


EYES_BELOW_TOP = 3   # the patch's first rows are the brow and the lid above the eyes
TIP = 12             # degrees the head tips forward from the side
NOD = 3              # ...and a little more on the idle's nod
NAPE = 4             # rows above the bottom of the base head (its neck) searched for the nape
UP_SHOW = 4          # from behind: screen pixels that show over the shoulder (bare head)
SIDE_AT = (-5, 1)    # from the side: the phone's centre from the front and top of the hands
FINGERS_OVER = 2     # facing the camera: bottom rows of the phone the fingers close over
DOWN_GAP = 2         # facing the camera: rows from the bottom of the neck to the phone


class Author:
    def __init__(self, bt, props):
        self.bt = bt
        self.props = props
        self.pieces = {}

    def piece(self, kind, anim, d, f, **kw):
        """A piece cut from frame (anim, d, f). Names are `<frame>.phone-<kind>`: one
        recipe per name, never shared with the other definitions."""
        tag = kw.pop("tag", kind)
        name = f"{anim}_{d}_{f}.phone-{tag}"
        rec = {"kind": kind, "anim": anim, "dir": d, "frame": f, **kw}
        assert self.pieces.get(name, rec) == rec, f"{name}: two recipes"
        self.pieces[name] = rec
        return name

    def prop_at(self, prop, center, sx=1):
        """A prop layer with its pivot on cell pixel `center`."""
        _, pv = self.props[prop]
        x = center[0] - pv[0] + (1 if sx < 0 else 0)
        return guns.L(prop, x, center[1] - pv[1], 0, sx)

    # ------------------------------------------------------------- where things go
    def hold(self, d):
        """The pose frame of direction d: where the phone goes and which hand pixels are
        drawn again over it."""
        anim, f = POSE
        bt = self.bt
        arm = guns.arm_mask(bt, anim, d, f)
        if d == "down":
            # the fists meet in front of the chest: the phone stands on them, centred on
            # the gap between them, its top under the chin; the fingers close over its
            # bottom rows
            near = arm.copy(); near[:36] = False; near[:, :25] = False; near[:, 40:] = False
            ys, xs = np.where(near)
            fists = int(ys.min())
            rows = near[fists:fists + 5]
            gap = [x for x in range(26, 39) if not rows[:, x].any()]
            cx = int(round((min(gap) + max(gap)) / 2)) if gap else 32
            chin = int(np.where(head_mask(bt, anim, d, f)[:, cx])[0].max())
            back, bpv = self.props["phone_back"]
            top = chin + DOWN_GAP
            grip = top + back.shape[0] - FINGERS_OVER
            return {"phone": (cx, top + bpv[1]), "hands": [[cx - 9, grip, cx + 10, grip + 10]]}
        if d == "up":
            return {"phone": self.peek(), "hands": []}
        # side: over the hands, in front of the belly
        s = 1 if d == "right" else -1
        hands = arm.copy(); hands[:38] = False
        ys, xs = np.where(hands)
        front = int(xs.max() if s > 0 else xs.min())
        top = int(np.where(hands[:, max(0, front - 5 * s):front + 1] if s > 0
                           else hands[:, front:front + 6])[0].min())
        cx = front + SIDE_AT[0] * s
        near = [front - 11, top, front - 4, top + 9] if s > 0 else [front + 5, top, front + 12, top + 9]
        return {"phone": (cx, top + SIDE_AT[1]), "hands": [near], "sx": s}

    def peek(self):
        """From behind: the phone is in front of the chest, drawn behind the body, and only
        the top of its lit screen shows over the right shoulder (the viewer's right), next
        to the neck. Searches the place where about UP_SHOW screen pixels show over the
        bare body and head, tucked against the neck, and the phone does not stick out
        below the shoulder anywhere (its bottom row hidden in every column)."""
        anim, f = POSE
        head = head_mask(self.bt, anim, "up", f)
        cover = head | body_mask(self.bt, anim, "up", f)
        ys, xs = np.where(head)
        cx = (xs.min() + xs.max() + 1) // 2
        img, pv = self.props["phone_screen_a"]
        h, w = img.shape[:2]
        inner = np.zeros((h, w), bool); inner[1:-1, 1:-1] = True
        best = None
        for left in range(cx + 2, cx + 12):
            for top in range(18, 40):
                win = cover[top:top + h, left:left + w]
                if win.shape != (h, w) or not win[-1].all():
                    continue
                shown = int((inner & ~win).sum())
                score = (abs(shown - UP_SHOW), left, -top)
                if shown and (best is None or score < best[0]):
                    best = (score, (left + pv[0], top + pv[1]))
        assert best, f"{self.bt}: no place for the phone over the shoulder"
        return best[1]

    def neck(self, anim, d, f):
        """Where the head turns: the nape, at the back of the base head's neck. Tipped
        forward around it, the back of the head stays on the neck (no gap opens there)
        and the chin sinks a little into the collar."""
        head = head_mask(self.bt, anim, d, f)
        ys, xs = np.where(head)
        bottom = int(ys.max())
        low = xs[ys >= bottom - NAPE]
        back = int(low.min()) + 1 if d == "right" else int(low.max())
        return [back, bottom - 1]

    # ------------------------------------------------------------- one frame
    def frame(self, d, T, breath, screen, look, nod=0):
        """Layers of one frame: legs from frame T (the pose frame when standing); the
        upper body, gear, phone and head from the pose frame, as one block that does
        not bob while walking, so the head stays still; the head looks down at the
        phone when `look`."""
        anim, f = POSE
        S = (anim, d, f)
        hxS, hyS = guns.head_anchor(self.bt, *S)
        hxT, hyT = guns.head_anchor(self.bt, *T)
        # walking, the upper body, the phone and the head glide: no bob, so the head
        # stays still while the legs walk (someone reading a phone); standing, they
        # breathe
        dx, dy = (0, breath) if T == S else (0, 0)
        if T == S:
            # standing: the pose's own legs, with its hands and arms below the cut kept,
            # so breathing (the upper body a pixel lower) opens no holes around them
            lower = self.piece("body", *S, whole=[[0, 0, 64, hyS + 28]], tag="legs")
        else:
            # walking: the walk's legs without its swinging arms
            lower = self.piece("lower", *T, cut=hyT + 28)
        upper = self.piece("upper", *S, cut=hyS + 30)
        gear = self.piece("gear", *S, fill=guns.FILL)
        gearback = self.piece("gearback", *S, fill=guns.FILL)
        h = self.hold(d)
        side = d in ("left", "right")
        neck = self.neck(*S) if side else None
        headback = self.piece("headback", *S, fill=guns.FILL)
        cx, cy = h["phone"]
        if d == "down":
            phone = self.prop_at("phone_back", (cx + dx, cy + dy))
        elif d == "up":
            phone = self.prop_at(f"phone_screen_{screen}", (cx + dx, cy + dy))
        else:
            phone = self.prop_at(f"phone_side_{screen}", (cx + dx, cy + dy), h["sx"])
        hands = (self.piece("arms", *S, rects=h["hands"], tag="hands") if h["hands"] else None)

        # the head: the pose's own, moved with the upper body; looking at the phone,
        # lower or tipped
        hx, hy = dx, dy
        if not look:
            heads = [guns.L(self.piece("head", *S), hx, hy)]
            back = guns.L(headback, hx, hy)
        elif d == "up":
            heads = [guns.L(self.piece("head", *S), hx, hy + 1 + nod)]
            back = guns.L(headback, hx, hy + 1 + nod)
        elif d == "down":
            face = self.piece("face", *S, shift={"rect": eyes(self.bt, *S), "dy": 1})
            hair = self.piece("hair", *S)
            heads = [guns.L(face, hx, hy + 1 + nod), guns.L(hair, hx, hy + 1 + nod)]
            back = guns.L(headback, hx, hy + 1 + nod)
        else:
            s = 1 if d == "right" else -1
            # the tip is the look down: the whole head turned (split into face and
            # hair, the face part lacks the skin under a fringe that hangs forward)
            # only above the chin: long hair below it (in front of the shoulder and down
            # the back) keeps hanging straight, turned it would swing out behind the back
            below = neck[1] + 2
            head = self.piece("head", *S, pivot=neck, erase=[[0, below, 64, 64]], tag="head-tip")
            hang = self.piece("head", *S, erase=[[0, 0, 64, below]], tag="head-hang")
            r = s * (TIP + NOD * nod)
            heads = [guns.L(hang, hx, hy), guns.L(head, hx, hy, r)]
            # the back hair hangs from the head but falls straight down: turned with it,
            # long hair would swing back at the bottom
            back = guns.L(headback, hx, hy)

        body = [guns.L(gearback, dx, dy), guns.L(lower), guns.L(upper, dx, dy), guns.L(gear, dx, dy)]
        held = [phone] + ([guns.L(hands, dx, dy)] if hands else [])
        if d == "up":
            # in front of the chest: behind everything, only the screen's top shows
            layers = [phone, back] + body + heads
        elif d == "down":
            # in front of the chest, under the chin: over the head
            layers = [back] + body + heads + held
        else:
            layers = [back] + body + held + heads
        return layers

    # ------------------------------------------------------------- actions
    def idle(self, look):
        """Standing in the pose frame: IDLE's breathing, screen pages and nods."""
        out = {}
        anim, f = POSE
        for d in DIRS:
            S = (anim, d, f)
            out[d] = [{"t": st["t"], "layers": self.frame(d, S, st["breath"], st["screen"], look,
                                                          st["nod"] if look else 0)}
                      for st in IDLE]
        return out

    def walk(self, look):
        """LPC's walk 1-8 under the pose; the screen turns a page half way."""
        out = {}
        for d in DIRS:
            out[d] = [{"t": WALK_MS, "layers": self.frame(d, ("walk", d, f), 0,
                                                          "a" if f <= 4 else "b", look)}
                      for f in WALK_FRAMES]
        return out


# Standing: breathing (the upper body, the phone and the head 1 px lower), a thumb
# scrolls the screen, and looking at the phone, a small nod.
IDLE = [
    dict(t=260, breath=0, screen="a", nod=0),
    dict(t=140, breath=0, screen="b", nod=0),
    dict(t=260, breath=1, screen="b", nod=0),
    dict(t=260, breath=1, screen="b", nod=1),
    dict(t=140, breath=1, screen="a", nod=1),
    dict(t=260, breath=0, screen="a", nod=0),
]

ACTIONS = [
    ("phone_look_idle", "Phone, looking at it"),
    ("phone_idle", "Phone, looking ahead"),
    ("phone_look_walk", "Phone, looking at it (walk)"),
    ("phone_walk", "Phone, looking ahead (walk)"),
]


def build(bt, props):
    a = Author(bt, props)
    labels = dict(ACTIONS)
    actions = {
        "phone_look_idle": {"label": labels["phone_look_idle"], "loop": True, "directions": a.idle(True)},
        "phone_idle": {"label": labels["phone_idle"], "loop": True, "directions": a.idle(False)},
        "phone_look_walk": {"label": labels["phone_look_walk"], "loop": True, "directions": a.walk(True)},
        "phone_walk": {"label": labels["phone_walk"], "loop": True, "directions": a.walk(False)},
    }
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
        "id": "phone",
        "generatedBy": "tools/extended/build_phone.py",
        "props": {
            "image": "extended/phone.png",
            "pieces": {n: {"rect": list(rects[n]), "pivot": list(props[n][1])} for n in props},
            "credits": [{
                "file": "extended/phone",
                "notes": "Smartphone (case, lit screen and edge-on views) drawn for the extended actions.",
                "authors": ["brotochola"],
                "licenses": ["CC-BY-SA 3.0", "GPL 3.0"],
                "urls": ["https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended"],
            }],
        },
        # the hands are cut with the weapons' arm masks
        "maskReference": {bt: guns.mask_reference(bt) for bt in BODY_TYPES},
        "actions": [{"id": i, "label": label, "bake": False} for i, label in ACTIONS],
        "bodyTypes": body_types,
    }
    guns.write_json(OUT_JSON, doc)
    n = sum(len(v["pieces"]) for v in body_types.values())
    print(f"wrote {OUT_PNG} ({atlas.shape[1]}x{atlas.shape[0]}) and {OUT_JSON} ({n} piece recipes)")


if __name__ == "__main__":
    main()
