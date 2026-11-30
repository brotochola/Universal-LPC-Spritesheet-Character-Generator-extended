"""Card pitch of the frames where the body leaves upright (falls, deaths).

A frame's `pitch` (degrees) says how far the character's card leans back around its
ground line: 0 standing (the default, not written), 90 lying on the floor (a body seen
from above), in between while it goes down. The lit viewer places every pixel of the
frame on that card (tools/extended/README.md, "Card pitch").

- A frame whose body (first layer) is turned around its feet leans as far as it is
  turned: min(|r|, 90) (a fall from the side, a body turned half a turn lying).
- A frame drawn from LPC's `hurt` (towards the camera, unturned) leans as that frame
  collapses: HURT[n].
- Anything else stands, unless the generator lists the action and direction in
  `explicit` ({(action, dir): [pitch per frame]}).
"""

HURT = [0, 15, 35, 60, 80, 90]


def frame_pitch(frame):
    first = frame["layers"][0] if frame["layers"] else {}
    r = abs(first.get("r", 0))
    if r:
        return min(r, 90)
    name = first.get("p", "")
    if name.startswith("hurt_"):
        n = name[5:].split(".")[0]
        if n.isdigit() and int(n) < len(HURT):
            return HURT[int(n)]
    return 0


def apply(body_types, explicit=None):
    """Writes `pitch` into every frame of every body type's actions (0 is left out)."""
    explicit = explicit or {}
    for bt in body_types.values():
        for action, a in bt["actions"].items():
            for d, frames in a["directions"].items():
                listed = explicit.get((action, d))
                for i, fr in enumerate(frames):
                    p = listed[min(i, len(listed) - 1)] if listed else frame_pitch(fr)
                    fr.pop("pitch", None)
                    if p:
                        fr["pitch"] = int(round(p))
