# Extended actions

The extended actions are new animations built **out of the standard LPC frames**:
the character is cut into pieces (legs, upper body, arms, head, back hair,
backpack...) and every frame of the new action lists which pieces to draw, where,
rotated and scaled how. Nothing is interpolated: every frame is explicit.

Two sets so far, for the `male` and `female` body types:

- **Shotgun**: walk, run and shoot (pump, recoil, ejected shell) in the 4
  directions. The shotgun art lives in
  [`spritesheets/extended/shotgun.png`](../../spritesheets/extended/shotgun.png).
- **Fall forward / fall backward**, each in the 4 directions the character can
  be facing, ending face down or face up. Made only of drawings the sheet already
  has, moved, rotated and mirrored (never stretched):
  - forward, `down`: LPC's own `hurt`; `right`: tips over around the feet,
    twists while falling (`1h_slash_right_2`) and lands **seen from behind**
    (`shoot_up_2`, `shoot_up_11`, `thrust_up_5` turned 90°), so the face never
    shows; `left`: the same drawings mirrored (`sx: -1`) and turned the other
    way; `up`: arms up from behind, then LPC's `hurt_5` turned 180°;
  - backward, `right`/`left`: tips over backwards with the arms flying up
    (`spellcast_*_4`, `_5`) and stays on the ground like that, face up; `up`:
    drops sitting and ends on the back, rebuilt from **pieces** (body, head,
    back hair, backpack) of front-facing frames turned 180°; `down`: jolted
    (`hurt_1`), in the air (`jump_down_3`), then on the back with the head away
    from the camera. LPC has no drawing of that, so it is rebuilt from pieces as
    seen from the feet: the legs of `jump_up_4` below the waist (short, soles
    towards the camera, drawn in front), the chest and open arms of `jump_down_4`
    above them, its head, and long back hair spread on the ground beyond the head.

  No new art and no baked rows: they only exist in the JSON.

## What the generator does

For male/female characters:

1. **Spritesheet (PNG)** is LPC's standard sheet as always, plus the **baked
   rows** of the shotgun actions below it: ordinary 64x64 frames, one row per
   direction (`up`, `left`, `down`, `right`), so engines that only read a grid
   can use them as is. Actions with `"bake": false` (the falls) get no rows.
2. **The extended export** (**Extended JSON**, **ZIP: PNG + extended JSON**,
   **View in Pixi**) is a separate PNG where **every drawing appears once**, plus
   the JSON that rebuilds every animation from it, LPC's own and the extended
   ones ([`atlas.ts`](../../sources/extended/atlas.ts)):
   - every frame of the standard sheet is split by layer group (back hair,
     backpack, body, head...). Where an extended action already cut the legs of
     that frame (`walk_*`, `run_*`), the body is split into those same legs plus
     the rest, so `run` and `shotgun_run` share them;
   - identical parts are stored once: a head that only bobs up and down is one
     drawing used by dozens of frames (they share the `rect`, each has its `at`);
   - when a name is already taken by a different drawing (the shotgun's
     `run_right_3.upper` has its arms erased, LPC's own does not), the second one
     is `run_right_3.upper#2`;
   - anything outside the groups (a weapon) goes to a `rest` layer on top. Every
     split is checked pixel by pixel against the original frame, and a frame
     that cannot be rebuilt exactly is stored whole.

   For a typical character that is a ~600x600 PNG instead of the 832x3456
   standard sheet, with all 15 LPC animations, the extended actions and every
   standard frame by name.

**Download → View in Pixi** opens the
[reference reader](#reference-reader-pixi-v8) in a new tab with the current
character already loaded (no files to download). The animation preview lists the
new actions as `Shotgun walk (extended)`, `Fall forward (extended)`… and
draws them from the same atlas and JSON, like a game would.

## How pieces are cut

The renderer draws the character a second time split by layer group
([`sources/extended/groups.ts`](../../sources/extended/groups.ts)):

| Group      | Items                                                        |
| ---------- | ------------------------------------------------------------ |
| `head`     | head, face, eyes, hair, hats, glasses, earrings...            |
| `headBack` | head layers drawn behind the body (long hair, ponytails)      |
| `gear`     | backpacks and capes (`gearBack` for their layers behind body) |
| `body`     | everything else (body, clothes, legs, shoes...)               |

Weapons and tools are left out: the actions bring their own props.

Arms are found with an **arm mask**: pixels of the bare base body that a
reference sleeveless shirt + pants + shoes leave uncovered
([`pixels.ts`](../../sources/extended/pixels.ts) `computeArmMask`). The mask is
computed in the browser from the base sprites, so it works with any outfit.
Piece kinds (`PieceRecipe.kind` in [`format.ts`](../../sources/extended/format.ts)):

- `lower`: body rows below `cut`; arm pixels are removed and, where an arm was in
  front of a leg, the hole is filled with the leg colour next to it.
- `upper`: body rows above `cut` plus the arms below it.
- `arms`: arm pixels only (limited to `rects`, plus everything inside `whole`
  for clothes wider than the arm, minus `erase`).
- `body`: the whole body group minus arm pixels in `erase` and everything in `whole`.
- `head`, `headback`, `gear`, `gearback`: the matching group as is.
- `frame`: a whole frame of the standard sheet. Nothing is cut: in the export, a
  layer that draws it becomes one layer per part of that frame, with the same
  position, rotation and scale (the parts turn around the frame's pivot).

A tiny clean-up (`despeckle`) removes blobs smaller than 6 pixels left by the cuts.

## The exported JSON (`format: "lpc-extended"`, version 2)

```jsonc
{
  "format": "lpc-extended",
  "version": 2,
  "meta": { "image": "character-extended.png", "size": { "w": 624, "h": 575 },
            "cell": 64, "bodyType": "male", "generator": "…" },

  // pieces inside the PNG; several pieces can share a rect (same drawing)
  "pieces": {
    "walk_down_1.head":   { "rect": [x, y, w, h], "at": [21, 14], "pivot": [11, 18] },
    "walk_down_2.head":   { "rect": [x, y, w, h], "at": [21, 15], "pivot": [11, 17] },
    "run_left_3.lower":   { "rect": [x, y, w, h], "at": [ax, ay], "pivot": [px, py] },
    "shotgun":            { "rect": [x, y, w, h], "at": [0, 0],   "pivot": [17, 3] }
  },

  // every frame of the standard sheet by its usual name, also those no action plays
  "frames": {
    "walk_down_0": [ { "p": "walk_down_0.body" }, { "p": "walk_down_0.head" } ]
  },

  // every action, frame by frame: the extended ones first, then LPC's own
  "actions": {
    "walk": {
      "label": "Walk", "loop": true, "source": "lpc",
      "directions": { "down": [ { "t": 125, "layers": [ { "p": "walk_down_1.body" },
                                                          { "p": "walk_down_1.head" } ] } ] }
    },
    "shotgun_shoot": {
      "label": "Shotgun shoot", "loop": false, "source": "extended",
      "directions": {
        "right": [
          { "t": 60,                                   // duration (ms)
            "layers": [                                // draw order
              { "p": "shoot_right_4.body", "x": -2 },
              { "p": "shotgun", "x": 27, "y": 30, "r": -8 },
              { "p": "shoot_right_4.reararm", "sx": -1 }
            ],
            "points": { "muzzle": [52, 30] },          // for game logic
            "events": ["fire"] }                       // fired when the frame starts
        ]
      }
    }
  },
  "credits": [ … ]
}
```

LPC's own animations use the app preview's frame cycles at 8 FPS (`walk` plays
frames 1-8, `idle` holds frame 0 twice as long...); `hurt` and `climb` have one
row, so their 4 directions are the same frames.

**Layer semantics.** A piece rests at `at` (its top-left inside the 64x64 cell;
character pieces keep the position they had in the source frame, props rest at
`0,0`). A layer draws it with its top-left at `at + (x, y)`, rotated `r` degrees
(clockwise) and scaled `sx`, `sy` around `pivot` (relative to the piece). Negative
scale mirrors. `a` is alpha. Omitted values are `0` / `1`.

- Canvas: `translate(at + xy + pivot) rotate(r) scale(sx, sy) drawImage(piece, -pivot)`
- Pixi: `anchor = pivot / size`, `position = origin + at + xy + pivot`, `rotation = r·π/180`

Every piece is a rectangle of the same PNG, so a whole crowd can be drawn with a
single Pixi `ParticleContainer` (one `Particle` per layer).

## Reference reader (Pixi v8)

[`tools/extended-viewer/index.html`](../extended-viewer/index.html) (published next
to the app as `extended-viewer.html` by
[`vite/vite-plugin-extended-viewer.ts`](../../vite/vite-plugin-extended-viewer.ts)) is a single
HTML page with the reader (`ExtendedSheet` + `ExtendedCharacter`, ~100 lines,
shown in the page itself) and a viewer around it. It loads the PNG and the JSON
(file pickers or `?png=…&json=…`), plays every action in the 4 directions with
one `ParticleContainer`, next to the baked frames when there are any, and shows
the JSON of the current frame and the pieces it uses. Pause and step with ◀ ▶;
"Piece boxes" outlines every layer, rotated as Pixi draws it.

To get a page that opens from disk with characters already inside (PNG as a data
URI, no server, no file pickers):

```bash
python3 tools/extended-viewer/embed.py demo.html \
  "Redhead=character-spritesheet.png,character-spritesheet.json" \
  "Other=other.png,other.json"
```

## Regenerating the definitions

`python3 tools/extended/build_fall.py` regenerates
[`fall.json`](../../sources/extended/definitions/fall.json): which frame each
step of each fall uses, its rotation, the pivot (the feet) and how far to lift
it so it rests on the ground.

### Shotgun

The definition ([`sources/extended/definitions/shotgun.json`](../../sources/extended/definitions/shotgun.json))
and the props PNG are generated by [`build_shotgun.py`](build_shotgun.py), which
holds the poses (which source frame each part comes from, where the hands and the
gun go) and writes every frame explicitly:

```bash
python3 tools/extended/build_shotgun.py
```

Requires Python 3 with Pillow and numpy. Edit the pose tables (`WALK`, `RUN`,
`SHOOT`) or the `SHOOT_SCRIPT` timing, regenerate, and check the result in the
app's preview. New actions can also be written by hand: any JSON with the same
shape added to `EXTENDED_DEFINITIONS` in
[`sources/extended/build.ts`](../../sources/extended/build.ts) shows up in the app.

## Known limits

- Only `male` and `female` are authored.
- Items without `run` sprites (several jackets and backpacks) are missing from
  LPC's own `run` row; the shotgun run takes the upper body from a `run` frame, so
  such jackets are missing there too. Backpacks/capes are taken from a walking frame.
- Pixel art rotated at arbitrary angles gets jagged; large angles use
  pre-rotated sprites (`shotgun_r20`, `shotgun_rn30`...) and runtime rotation is
  kept to small kicks and the spinning shell.

## Credits

The shotgun art (`spritesheets/extended/shotgun.png`) is credited in the
definition's `props.credits` (CC-BY-SA 3.0 / GPL 3.0, brotochola). The app adds it
to the credits list and downloads whenever the extended actions are rendered.
Everything else in the extended region is cut from the selected LPC items, whose
credits already apply.
