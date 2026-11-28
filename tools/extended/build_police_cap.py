#!/usr/bin/env python3
"""
Authoring tool for the police cap (`hat_cap_police`): the black cap of the Policía de
la Ciudad de Buenos Aires (rounded crown, visor at the front, the force's name across
the front panel), worn with both uniforms (the classic celeste/bordó one of 2016 and
the all-black one), so every police preset uses `black`; `maroon` is an extra colour.

It writes, from the art below and the LPC base heads in `spritesheets/`:
  * spritesheets/hat/cloth/police_cap/adult/<animation>/<variant>.png
  * sheet_definitions/headwear/hats/caps/hat_cap_police.json

Art: four drawings of the cap generated with PixelLab (pixellab.ai) for this project,
one per direction, each drawn over the walk frame-0 head of that direction (so their
coordinates are the 64x64 cell's). They were reduced to the five shades of an LPC
cloth ramp by luminance (`--import-pixellab DIR` redoes that step) and cleaned by
hand: a stray outline pixel above the left view, the hair PixelLab repainted below
the rim at the back of both side views, the back view closed (PixelLab drew a strap
opening that read as a cap worn backwards) and the badge on the front replaced by
the force's name. Letters:
  O outline, d shadow, m base, l light, h highlight  -> entries 1..5 of the variant's
                                                        ramp in palette_definitions/cloth
  b the lettering on the front (light blue, the same in every variant)
The crown's sides stop inside the head's outline, which frames them, so the cap is
always drawn over a head. The hair shows below the cap's bottom edge.

Placement follows the head. Every frame of the base head sheets is matched against
the four walk frame-0 heads; most frames are exact copies of one of them, moved, and
the cap view of that direction is moved the same way. Frames where the head is
redrawn (eyes closed in spellcast, the archer's head in shoot, ...) take their best
match, which is cross-checked against where LPC's bowler hat sits in the same frame.
The male and female heads give the same offsets in every frame they share with the
walk frame (hat sheets are per body type, while the head is a separate item, so one
sheet has to fit both, as for every LPC hat). The frames where the head pitches
forward (hurt 1-5, landing from a jump towards the viewer) are listed in `TILTED`:
the front view is anchored at the top of the head and its crown made taller, so the
visor goes down with the eyes, and in the last hurt frame, lying face down, the crown
covers the whole head like the other hats do.

Run from the repo root:  python3 tools/extended/build_police_cap.py
Requires: Python 3 + Pillow + numpy.
"""
import json, os, sys
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SHEETS = os.path.join(ROOT, "spritesheets")
OUT_PATH = "hat/cloth/police_cap/adult/"
DEF_FILE = os.path.join(ROOT, "sheet_definitions", "headwear", "hats", "caps", "hat_cap_police.json")
HEADS = {"male": "head/heads/human/male/", "female": "head/heads/human/female/"}
BOWLER = "hat/formal/bowler/adult/"   # cross-check only: where an LPC hat sits
DIRS = ["up", "left", "down", "right"]
BODY_TYPES = ["male", "female", "muscular", "pregnant", "teen"]   # the bowler's: same head sheets
VARIANTS = ["black", "maroon"]
# Same animations as the bowler hat; `watering` reuses the thrust row, `combat` and the
# one-handed slashes have their own folders.
ANIMATIONS = ["spellcast", "thrust", "walk", "slash", "shoot", "hurt", "watering", "idle",
              "jump", "run", "sit", "emote", "climb", "combat", "1h_slash", "1h_backslash",
              "1h_halfslash"]
FOLDERS = {"combat": "combat_idle", "1h_slash": "backslash", "1h_backslash": "backslash",
           "1h_halfslash": "halfslash", "watering": None}
BADGE = (111, 180, 206)
LUMA_THRESHOLDS = (7, 26.5, 48, 69)    # Rec.601 luma: outline < 7 <= shadow < 26.5 <= base ...
MAX_SCORE = 120                        # pixels a redrawn head may differ from its best match

# ----------------------------------------------------------------------------- cap art
# view -> (x, y of the first row's first column in the walk frame-0 cell, rows)
VIEWS = {
    "up": (22, 12, [
        # from behind: a closed crown (a police cap has no strap opening at the back),
        # the back seam down the middle, the darker band and the bottom edge over the hair
        "....OOOOOOOOOOOO....",
        "...OmmmlmmmmmmmdO...",
        "..OmmllmmmdmmmmddO..",
        ".OmmllmmmmdmmmmdddO.",
        "OdmllmmmmmdmmmmddddO",
        "OdmlmmmmmmdmmmmmdddO",
        "OmmmmmmmmmdmmmmmdddO",
        "OmmmmmmmmmdmmmmddddO",
        ".mmmmmmmmmdmmmmdddd.",
        ".dddddddddddddddddd.",
        ".OOOOOOOOOOOOOOOOOO.",
    ]),
    "left": (19, 14, [
        ".........OOOOOOOO......",
        ".......OOmlllmdmm......",
        "......Omhhlllldmmmd....",
        ".....Omhllllllldmmmd...",
        "......lhllllllldmmmmd..",
        "....OmllllllllldmmmmddO",
        ".....mmmmmmmllldmmmmddd",
        ".....OOOOOmmmmmdmmmmmdd",
        "..OOmhhhmmOOdmmdmmmmddd",
        ".OOhhhmmmmmmOOOdmmmmddd",
        "OmOOOmlmmmmmmmOOOOOOOO.",
        "OddOOOOmmmmmOOO........",
    ]),
    "down": (22, 12, [
        "........OOOO........",
        ".....OOOmmmmOOO.....",
        "...OOmmmmmmmmmdOO...",
        "..OmhhmmmmmmmmmddO..",
        ".OmhhmmmmmmmmmmmddO.",
        "OmmhhbbbmbmbmbbbdddO",
        "OmmmmmmmmmmmmmmmmddO",
        "OmmmmmmmmmmmmmmmmddO",
        ".mmlmmmmmmmmmmmmmdd.",
        ".mmmddddddddddddddd.",
        ".mddhhmmmmmmmmmmddd.",
        ".dmmhmmmmmmmmmmmddd.",
        ".OmmhmmmmmmmmmmdddO.",
        ".dOOmmmmmmmmmmdddOd.",
    ]),
    "right": (22, 13, [
        "......OOOOOOOO..........",
        "....OOmmllllllOO........",
        "...OmmlmlllllllmO.......",
        "..OmlllmllllllllmO......",
        ".OmmllmlllllllllhdO.....",
        "OmmlllmllllllllllmO.....",
        "OmmmmmmmlllllllllmO.....",
        ".mmmmmmmllllllmmmm......",
        ".mmmmmmmllllllOOOO......",
        ".dmmmmmmOOOOOOmmmmmOO...",
        ".OOOOOOOddddmmmmmmmmdO..",
        "......OOOdddmmmmmmmmmmO.",
        ".........OOddmmmmllllldO",
        "...........OOdddOOOOOOOO",
    ]),
}
# Crown rows of the front view repeated to make it taller when the head pitches
# forward, in order (row 8 is the plain band of crown under the lettering, row 2 the top).
STRETCH_ROWS = [8, 2, 8, 2, 8, 8, 2, 8]
STRETCH_FILL = {8: ".mmmmmmmmmmmmmmmmdd."}   # the copies leave out the row's highlight

# Frames where the head pitches forward (anim file, row, frame) -> extra crown rows.
# The eyes drop below the top of the head (hurt 1-3, jump 4 towards the viewer), then
# hide (hurt 4); in hurt 5 the character lies face down and the crown covers the head.
TILTED = {
    ("hurt", 0, 1): 1,
    ("hurt", 0, 2): 2,
    ("hurt", 0, 3): 2,
    ("hurt", 0, 4): 4,
    ("hurt", 0, 5): 7,
    ("jump", 2, 4): 2,
}
VISOR_TO_EYES = 2   # rows between the visor's bottom row and the eyes (walk frame 0)
FACE_DOWN = 7       # TILTED's value for the head lying face down (hurt 5)


def load_palettes():
    with open(os.path.join(ROOT, "palette_definitions", "cloth", "cloth_ulpc.json")) as fh:
        cloth = json.load(fh)
    rgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))
    palettes = {}
    for variant in VARIANTS:
        ramp = [rgb(h) for h in cloth[variant]]
        palettes[variant] = {"O": ramp[1], "d": ramp[2], "m": ramp[3], "l": ramp[4],
                             "h": ramp[5], "b": BADGE}
    return palettes


def stretched_front(extra):
    """The front view with `extra` crown rows repeated (top row unchanged)."""
    assert extra <= len(STRETCH_ROWS), extra
    x, y, rows = VIEWS["down"]
    counts = {}
    for r in STRETCH_ROWS[:extra]:
        counts[r] = counts.get(r, 0) + 1
    out = []
    for i, row in enumerate(rows):
        out.append(row)
        out.extend([STRETCH_FILL.get(i, row)] * counts.get(i, 0))
    if extra >= FACE_DOWN:
        # lying face down the front of the cap faces the ground: no lettering
        out = [row.replace("b", "m") for row in out]
    return x, y, out


def load(path):
    return np.array(Image.open(os.path.join(SHEETS, path)).convert("RGBA")).astype(int)


def cell(sheet, row, frame):
    return sheet[row * 64:(row + 1) * 64, frame * 64:(frame + 1) * 64]


def templates(sheet):
    """The walk frame-0 drawing of each direction, cropped, with its position."""
    out = {}
    for row, d in enumerate(DIRS):
        c = cell(sheet, row, 0)
        ys, xs = np.nonzero(c[..., 3])
        out[d] = (c[ys.min():ys.max() + 1, xs.min():xs.max() + 1], xs.min(), ys.min())
    return out


def match(c, tpls, dirs=DIRS):
    """Best (score, direction, dx, dy): the template moved by dx, dy that covers the cell's
    drawing with the fewest differing pixels (0 = an exact copy)."""
    ys, xs = np.nonzero(c[..., 3])
    if not len(ys):
        return None
    opaque = c[..., 3] > 0
    total = opaque.sum()
    best = None
    for d in dirs:
        t, x0, y0 = tpls[d]
        h, w = t.shape[:2]
        tmask = t[..., 3] > 0
        for oy in range(max(0, ys.min() - 4), min(64 - h, ys.max() - h + 4) + 1):
            for ox in range(max(0, xs.min() - 4), min(64 - w, xs.max() - w + 4) + 1):
                win = c[oy:oy + h, ox:ox + w]
                wmask = opaque[oy:oy + h, ox:ox + w]
                both = wmask & tmask
                score = ((wmask != tmask).sum()
                         + (both & (np.abs(win[..., :3] - t[..., :3]).sum(-1) > 8)).sum()
                         + total - wmask.sum())
                if best is None or score < best[0]:
                    best = (int(score), d, ox - x0, oy - y0)
    return best


def head_geometry(c):
    """Top row, left column and first row of the eyes (blue pixels) of a head cell."""
    opaque = c[..., 3] > 0
    ys, xs = np.nonzero(opaque)
    eyes = np.nonzero((opaque & (c[..., 2] > c[..., 0] + 20)).any(axis=1))[0]
    return ys.min(), xs.min(), (eyes.min() if len(eyes) else None)


def paste(canvas, view, dx, dy, row, frame):
    x0, y0, rows = view
    for j, line in enumerate(rows):
        for i, ch in enumerate(line):
            if ch == ".":
                continue
            x, y = x0 + dx + i, y0 + dy + j
            if not (0 <= x < 64 and 0 <= y < 64):
                raise ValueError(f"cap leaves the cell at row {row} frame {frame}")
            canvas[row * 64 + y, frame * 64 + x] = ch


def place(anim, heads, bowler, ref, bowler_ref, report):
    """Char canvas of the cap for one animation file."""
    height, width = heads["male"].shape[:2]
    canvas = np.full((height, width), ".", dtype="<U1")
    for row in range(height // 64):
        for frame in range(width // 64):
            cells = {sex: cell(sheet, row, frame) for sex, sheet in heads.items()}
            if not cells["male"][..., 3].any() or not cell(bowler, row, frame)[..., 3].any():
                continue   # no head, or no hat in the reference: nothing to wear
            key = (anim, row, frame)
            if key in TILTED:
                geo = {sex: head_geometry(c) for sex, c in cells.items()}
                top = min(g[0] for g in geo.values())
                left = min(g[1] for g in geo.values())
                extra = TILTED[key]
                view = stretched_front(extra)
                dx, dy = left - ref["down"][1], top - ref["down"][2]
                visor = view[1] + dy + len(view[2]) - 1
                for sex, (_, _, eyes) in geo.items():
                    assert eyes is None or eyes - visor >= VISOR_TO_EYES, (key, sex)
                paste(canvas, view, dx, dy, row, frame)
                report["tilted"].append(f"{anim} {frame}: +{extra} rows at {dx:+d},{dy:+d}")
                continue
            found = {sex: match(c, ref_t) for (sex, c), ref_t in
                     zip(cells.items(), (ref["tpl_male"], ref["tpl_female"]))}
            score, d, dx, dy = found["male"]
            if found["female"][1:] != (d, dx, dy):
                raise ValueError(f"{key}: male and female heads disagree {found}")
            if max(found["male"][0], found["female"][0]) > MAX_SCORE:
                raise ValueError(f"{key}: the head is redrawn ({found}), add it to TILTED")
            paste(canvas, VIEWS[d], dx, dy, row, frame)
            # where the bowler sits in this frame, against where it sits in walk frame 0
            b = match(cell(bowler, row, frame), bowler_ref, [d])
            report["frames"] += 1
            report["redrawn"] += bool(score)
            delta = (int(b[2] - dx), int(b[3] - dy))
            if delta != (0, 0):
                report["bowler"].setdefault(f"{anim} row {row}", {}).setdefault(delta, []).append(frame)
    return canvas


def save_indexed(canvas, palette, path):
    """Palette PNG: entry 0 transparent, then the letters' colours."""
    codes = np.zeros(canvas.shape, dtype=np.uint8)
    flat = [0, 0, 0]
    for i, ch in enumerate("Odmlhb", start=1):
        codes[canvas == ch] = i
        flat.extend(palette[ch])
    im = Image.fromarray(codes, "P")
    im.putpalette(flat)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, transparency=0, optimize=True)


def definition():
    return {
        "name": "Police Cap",
        "layer_1": {"zPos": 130, **{bt: OUT_PATH for bt in BODY_TYPES}},
        "variants": VARIANTS,
        "animations": ANIMATIONS,
        "credits": [{
            "file": OUT_PATH.rstrip("/").rsplit("/", 1)[0],
            "notes": "Peaked cap for the Policía de la Ciudad de Buenos Aires presets: "
                     "generated with PixelLab (pixellab.ai) for this fork, cleaned and placed "
                     "by tools/extended/build_police_cap.py",
            "authors": ["brotochola"],
            "licenses": ["CC-BY-SA 3.0", "GPL 3.0"],
            "urls": ["https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended"],
        }],
        "type_name": "hat",
    }


def import_pixellab(folder):
    """Print a PixelLab template (cap_tpl_<dir>.png, cap pixels only) as rows of letters."""
    for d in DIRS:
        a = np.array(Image.open(os.path.join(folder, f"cap_tpl_{d}.png")).convert("RGBA")).astype(int)
        ys, xs = np.nonzero(a[..., 3])
        print(f'    "{d}": ({xs.min()}, {ys.min()}, [')
        for y in range(ys.min(), ys.max() + 1):
            line = ""
            for x in range(xs.min(), xs.max() + 1):
                r, g, b, alpha = a[y, x]
                luma = 0.299 * r + 0.587 * g + 0.114 * b
                if not alpha:
                    line += "."
                elif b > r + 30:
                    line += "b"
                else:
                    line += "Odmlh"[sum(luma >= t for t in LUMA_THRESHOLDS)]
            print(f'        "{line}",')
        print("    ]),")


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "--import-pixellab":
        import_pixellab(sys.argv[2])
        return
    palettes = load_palettes()
    walk = {sex: load(path + "walk.png") for sex, path in HEADS.items()}
    tpl = {sex: templates(sheet) for sex, sheet in walk.items()}
    for d in DIRS:   # both heads start from the same place
        assert tpl["male"][d][1:] == tpl["female"][d][1:], d
    ref = {"tpl_male": tpl["male"], "tpl_female": tpl["female"],
           **{d: tpl["male"][d] for d in DIRS}}
    bowler_ref = templates(load(BOWLER + "walk/black.png"))
    report = {"frames": 0, "redrawn": 0, "tilted": [], "bowler": {}}
    files = sorted({FOLDERS.get(a, a) for a in ANIMATIONS} - {None})
    for anim in files:
        heads = {sex: load(path + anim + ".png") for sex, path in HEADS.items()}
        canvas = place(anim, heads, load(BOWLER + anim + "/black.png"), ref, bowler_ref, report)
        for variant in VARIANTS:
            save_indexed(canvas, palettes[variant],
                         os.path.join(SHEETS, OUT_PATH, anim, variant + ".png"))
    with open(DEF_FILE, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(definition(), indent=2, ensure_ascii=False) + "\n")
    print(f"{report['frames']} frames follow the head ({report['redrawn']} redrawn heads, "
          f"best match), {len(report['tilted'])} tilted:")
    for line in report["tilted"]:
        print("   ", line)
    print("the bowler hat sits elsewhere (dx, dy: frames) in:")
    for k, v in report["bowler"].items():
        print("   ", k, "  ".join(f"{d}: {fs}" for d, fs in v.items()))
    print("wrote", os.path.join(SHEETS, OUT_PATH), "and", DEF_FILE)


if __name__ == "__main__":
    main()
