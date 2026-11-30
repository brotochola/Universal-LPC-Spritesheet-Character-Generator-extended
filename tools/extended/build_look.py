#!/usr/bin/env python3
"""
Authoring tool for the looks: walking, running or standing while the head turns
to look at something happening to one side. No weapon, no new art.

walk_look_<t>   LPC's walk (frames 1-8)  \
run_look_<t>    LPC's run (frames 0-7)    > in each direction d the character moves or faces
idle_look_<t>   LPC's idle (frames 0, 1) /

`t` is the SCREEN direction the head faces (up = towards the top of the screen,
away from the camera), not a direction relative to the body. Every frame keeps
the body, the gear (backpack, cape) and the back gear of direction d, and takes
the head group (head, face, hair, hats...) and the back hair of the same frame
index of direction t, so any character works.

The head is glued where the body's own head was, frame by frame: the head
anchors (`build_fall.head_anchor`: centre x, chin y) of both frames, each
compared with its direction's standing frame (`walk_*_0`; a back view ends at
the nape, 2 rows above a chin). So the turned head bobs with the body even
where the two walks bob on different frames (the side walks dip on frames 1
and 5, the front and back walks on 3 and 7), and a side head turned from a
running frame loses its forward lean and takes the body's.

The head is cut at the neck row of the composed frame: long hair below the
neck is not turned with the head, it keeps hanging on the body of direction d
(the head and back-hair groups of the body's own frame, below the neck). Seen
from the side, the strands that hang in front of the face are dropped
(`FRONT_STRANDS`): with the face turned away they would float in the air. The
build closes the 1-2 px seams where the head meets the body (`closeSeams`).

t == d is the plain animation (the groups of that frame, without weapons).
t opposite to d: a head cannot turn 180 degrees, it looks back over the shoulder:
  side walkers   the other side's head on this body (looking back), 1 px lower:
                 the chin on the back shoulder;
  up / down      over the RIGHT shoulder: walking towards the camera (down) the
                 head of `left`, walking away (up) the head of `right`, 1 px towards
                 that shoulder and 1 px lower.

Writes sources/extended/definitions/look.json. Run from the repo root:
    python3 tools/extended/build_look.py
Requires Python 3 + Pillow + numpy (and `npx prettier`, used to format the JSON).
"""
import json, math, os, subprocess, sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(__file__))
import build_fall as fall  # noqa: E402  (head anchors, frame names)

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_JSON = os.path.join(ROOT, "sources", "extended", "definitions", "look.json")
BODY_TYPES = ["male", "female"]
DIRS = ["up", "left", "down", "right"]
CELL = 64
T = 125                          # LPC previews walk and run at 8 fps
IDLE_HOLD, IDLE_BREATH = 500, 250  # the look held, then LPC's 1 px breath (idle frame 1)
# animation: (label, source frames, duration of each)
ANIMS = {
    "walk": ("Walk", list(range(1, 9)), [T] * 8),
    "run": ("Run", list(range(0, 8)), [T] * 8),
    "idle": ("Idle", [0, 1], [IDLE_HOLD, IDLE_BREATH]),
}
OPPOSITE = {"up": "down", "down": "up", "left": "right", "right": "left"}
# looking back over the shoulder: the head drawn instead of the opposite one, and
# its extra offset (dx, dy): the chin dropped onto the shoulder
OVER_SHOULDER = {"down": ("left", -1, 1), "up": ("right", 1, 1),
                 "left": ("right", 0, 1), "right": ("left", 0, 1)}
# side views: hair below the neck further forward than this from the body's own head
# centre (x) hangs in front of the face (the front strands of long hair)
FRONT_STRANDS = {"left": -4.5, "right": 4.5}
# from behind (body facing up) with a side head: how far the head goes up running, and how
# far the long hair hanging down the back moves towards the back of the head
RUN_UP_LIFT = 2
HANG_SHIFT = {"walk": 2, "run": 3, "idle": 2}


def round_in(v):
    """Round half towards zero, so mirrored heads land mirrored (+0.5 and -0.5 both 0)."""
    return int(math.copysign(math.floor(abs(v) + 0.5 - 1e-9), v))


def head_for(d, t):
    """(head direction, extra dx, extra dy) of a body facing d looking at t."""
    if t == OPPOSITE[d]:
        return OVER_SHOULDER[d]
    return t, 0, 0


def L(p, x=0, y=0):
    layer = {"p": p}
    if x: layer["x"] = int(x)
    if y: layer["y"] = int(y)
    return layer


def build(bt):
    pieces = {}
    anchor = {}

    def head_anchor(anim, d, f):
        key = (anim, d, f)
        if key not in anchor:
            x, y = fall.head_anchor(bt, anim, d, f)
            anchor[key] = (float(x), int(y))
        return anchor[key]

    rest = {d: head_anchor("walk", d, 0) for d in DIRS}

    def offset(anim, d, h, f):
        """Where the head of (anim, h, f) goes on the body of (anim, d, f)."""
        (ax, ay), (bx, by) = head_anchor(anim, d, f), head_anchor(anim, h, f)
        (rax, ray), (rbx, rby) = rest[d], rest[h]
        moved_x = (ax - rax) - (bx - rbx)
        assert moved_x == int(moved_x), (anim, d, h, f)
        return int(moved_x) + round_in(rax - rbx), (ay - ray) - (by - rby)

    def piece(anim, d, f, kind, suffix=None, erase=None):
        name = f"{anim}_{d}_{f}.look-{suffix or kind}"
        recipe = {"kind": kind, "anim": anim, "dir": d, "frame": f}
        if erase:
            recipe["erase"] = erase
        assert pieces.get(name, recipe) == recipe, name
        pieces[name] = recipe
        return name

    def frame_layers(anim, d, t, f):
        h, ex, ey = head_for(d, t)
        if h == d:
            # the plain frame, as its layer groups
            return [L(piece(anim, d, f, kind)) for kind in ("headback", "gearback", "body", "gear", "head")]
        dx, dy = offset(anim, d, h, f)
        dx, dy = dx + ex, dy + ey
        # the neck row in the cell: below both chins, the turned one and the body's own
        neck = max(head_anchor(anim, d, f)[1], head_anchor(anim, h, f)[1] + dy) + 1
        hx = 0
        if d == "up" and h in ("left", "right"):
            # from behind, running hunches the shoulders up to the nape: a side head glued
            # by its chin sinks into them, so it goes up (RUN_UP_LIFT), taking more of its
            # own hair down to the same neck row (the back head's nape stays hidden); and
            # the long hair hanging down the back goes towards the back of the turned head
            # (HANG_SHIFT)
            dy -= RUN_UP_LIFT if anim == "run" else 0
            hx = HANG_SHIFT[anim] * (1 if h == "left" else -1)
        above = [[0, neck - dy, CELL, CELL]]   # in the head's frame
        below = [[0, 0, CELL, neck]]           # in the body's frame
        hang = f"hang-from{neck}"
        hang_erase = below
        if d in FRONT_STRANDS:
            # seen from the side, the strands hanging in front of the face go with
            # the face: the turned head leaves them floating, so they are dropped
            cut = round_in(head_anchor(anim, d, f)[0] + FRONT_STRANDS[d])
            hang += f"-back{cut}"
            hang_erase = below + [[0, neck, cut, CELL] if d == "left" else [cut, neck, CELL, CELL]]
        return [
            L(piece(anim, h, f, "headback", f"headback-to{neck - dy}", above), dx, dy),
            L(piece(anim, d, f, "headback", f"hangback-from{neck}", below), hx),
            L(piece(anim, d, f, "gearback")),
            L(piece(anim, d, f, "body")),
            L(piece(anim, d, f, "gear")),
            L(piece(anim, h, f, "head", f"head-to{neck - dy}", above), dx, dy),
            L(piece(anim, d, f, "head", hang, hang_erase), hx),
        ]

    actions = {}
    for anim, (label, frames, times) in ANIMS.items():
        for t in DIRS:
            actions[f"{anim}_look_{t}"] = {
                "label": f"{label}, looking {t}",
                "loop": True,
                "directions": {d: [{"t": ms, "layers": frame_layers(anim, d, t, f)}
                                   for f, ms in zip(frames, times)] for d in DIRS},
            }
    return {"pieces": pieces, "actions": actions}


def main():
    built = {bt: build(bt) for bt in BODY_TYPES}
    first = built[BODY_TYPES[0]]["actions"]
    doc = {
        "id": "look",
        "generatedBy": "tools/extended/build_look.py",
        "props": {"image": "", "pieces": {}, "credits": []},
        "maskReference": {},
        "actions": [{"id": aid, "label": a["label"], "bake": False} for aid, a in first.items()],
        "bodyTypes": built,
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
