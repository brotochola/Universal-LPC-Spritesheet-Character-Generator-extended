# Extended actions

The extended actions are new animations built **out of the standard LPC frames**:
the character is cut into pieces (legs, upper body, arms, head, back hair,
backpack...) and every frame of the new action lists which pieces to draw, where,
rotated and scaled how. Nothing is interpolated: every frame is explicit.

So far, for the `male` and `female` body types:

- **Shotgun, M16 and AK47**: walk, run and shoot in the 4 directions (the
  shotgun fires once, pumps and ejects a shell; the rifles fire a three-round
  burst, a casing per shot). The weapon art lives in
  [`spritesheets/extended/`](../../spritesheets/extended/) (`shotgun.png`,
  `m16.png`, `ak47.png`). How the gun is held: always LPC poses with the arms as
  drawn (none turned or moved), checked against how LPC's own artists hold the
  crossbow and the bow, and against a PixelLab render of the character with a
  rifle (used only as a reference):
  - walking and running from the side, low ready; shooting from the side, the
    spear pose LPC's crossbow uses: both hands forward at the waist, the gun
    between the arms (far arm, gun, support hand, near arm);
  - walking or running towards the viewer, the rifle **across the chest**, level,
    resting in both hands (right hand at the pistol grip, left hand under the
    handguard, muzzle to the shooter's left), from LPC's spellcast pose;
  - shooting towards the viewer, the bow pose seen from the front (right hand at
    the cheek, left hand forward) with the gun leaning from the cheek to the
    support hand, muzzle towards the camera;
  - from the back the gun is **behind the body**: walking, only the muzzle
    shows over the left shoulder; shooting, it is hidden by the head and only
    the barrel shows above it, in line with the right eye, like LPC's bow (the
    elbow up; the muzzle rises when firing).
- **Pistol and revolver** (one-handed): walk, run and shoot in the 4 directions
  (`pistol.png`, a black 9 mm semi-automatic, and `revolver.png`, a steel .44
  Magnum with a wooden grip). The pistol fires a double tap and ejects a casing to
  the shooter's right with every shot; the revolver fires two heavier shots and
  ejects nothing; no muzzle flash. A handgun is held in the right hand alone, so
  the character is LPC's own frames as drawn (`frame` pieces): only the fist is
  cut out of the frame (`<frame>.gunhand`) and drawn again over the grip.
  - Walking and running: LPC's `walk` and `run` frames with their natural arm
    swing. The right fist is found in every frame on the arm mask (`hand_info` in
    `build_guns.py`: the last pixels of the arm, and the forearm before them) and
    the gun hangs from it pointing down and forward. From the side (the arm on the
    camera side; `left` mirrors `right`) it turns with the forearm, 45° to 90°
    below the horizontal; towards the viewer it hangs straight down from the hand
    on the viewer's left, seen edge-on (its flat side faces the leg, as in a
    PixelLab reference render), drawn without its grip: the grip is inside the
    fist, so the gun comes straight out of the bottom of the fist, centred under
    it (`<weapon>_edge`, `edgecenter`); away from the viewer it is in the hand
    on the viewer's right, in front of the body, so it is drawn behind it and only
    what sticks out shows. When the arm swings behind the body, the gun goes
    behind it too.
  - Shooting: LPC's archer after the release (`shoot_*_10`). From the side the
    arm is straight out at shoulder height towards the target, the other hand on
    the hip, the gun level in the fist and flipped up by each shot. Towards the
    viewer the fist is out at shoulder height and the gun's front view (muzzle at
    the viewer) is drawn over it. Away from the viewer the frame is mirrored (so
    the arm hidden in front of the body is the right one) and the gun peeks out
    from behind the right side of the head.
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
    (`hurt_1`), loses the floor with the arms flying out (`jump_down_4`), then
    lies on the back seen from the feet, modelled on a PixelLab render: the
    arms-spread torso of `spellcast_down_4` cut at the hips and lowered onto
    the soles (the shoes of a back view, spread apart); the legs are hidden by
    the foreshortening and the backpack is under the body. The head is thrown
    back: drawn behind the body and a little lower (the chin hides behind the
    chest), the eyes moved up (`face` piece with `shift`) and the hair and hat
    squashed from the top of the head (`hair` piece drawn with `sy` 0.75, the
    only scaled layer in the falls).

  No new art and no baked rows: they only exist in the JSON.
- **Blown apart** (`die_blown`), in the 4 directions: the standing character
  (`walk_*_0`) is cut into a dozen pieces at build time (head with its back
  hair, upper arms and forearms found with the arm masks, chest with the gear,
  hips, thighs, shins and feet). A jolt splits them a pixel apart, then they fly
  away from the blast (backwards from the way the character faces), tumbling,
  each on its own arc, and land scattered on the floor; the head goes farthest.
  No explosion, no particles, no blood: the character's own pixels, moved and
  turned (with the rotation method picked in the app). Its definition sets
  `"seams": false`, so the gaps between the flying pieces are not closed. Events:
  `blast` on the jolt, `down` on the last frame.
- **Shot deaths**, in the 4 directions, made of drawings the sheet already has
  (whole frames and the falls' own compositions). Events: `hit` on the second
  frame, `down` on the last:
  - `die_shot_gut`: clutches the wound (`spellcast_*_2`, hands on the belly),
    doubles over and goes down: on the knees then face down towards the camera
    (LPC's `hurt`), or tipping forward onto the face (the end of *fall forward*);
  - `die_shot_knockback`: hit hard, thrown off the feet: *fall backward* carried
    up to 17 px away from the shot on a short arc, landing on the back;
  - `die_shot_spin`: hit in the shoulder, spun a full turn with the arms flung
    out (`spellcast_*_4` of each direction, clockwise seen from above), then drops
    (LPC's `hurt` facing the camera, *fall forward* otherwise).

## What the generator does

For male/female characters:

1. **Spritesheet (PNG)** is LPC's standard sheet as always, plus the **baked
   rows** of the shotgun actions below it: ordinary 64x64 frames, one row per
   direction (`up`, `left`, `down`, `right`), so engines that only read a grid
   can use them as is. Actions with `"bake": false` (the rifles, the handguns
   and the falls) get no rows, so the sheet does not grow 12 rows per weapon.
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
- `hair`, `face`: the `head` group split in two (two more sheets, see
  `HeadPart` in `groups.ts`): `hair` is the hair and the hats, `face` everything
  else on the head. They let a piece squash the hair or move the eyes apart from
  the rest of the head.

Recipe options besides `cut`, `rects`, `erase`, `whole`, `pivot` and `fill`:
`shift: { rect, dy }` moves the pixels of a rect `dy` rows, the rows it leaves
taking the row next to it (eyes moved up, the cheek below fills in);
`dropUnderHead` drops the body pixels the head covers in the source frame (the
neck under the chin), for a body drawn in front of its head.
- `frame`: a whole frame of the standard sheet. Nothing is cut: in the export, a
  layer that draws it becomes one layer per part of that frame, with the same
  position, rotation and scale (the parts turn around the frame's pivot).

A tiny clean-up (`despeckle`) removes blobs smaller than 6 pixels left by the cuts.

### No holes where pieces meet

Two things keep transparent pixels from showing between pieces:

- **`fill`** (recipe option, `fillGaps` in `pixels.ts`): closes gaps up to that
  many pixels wide inside a piece, with the colour next to them: the holes LPC
  leaves in back hair or backpacks where an arm covered them, or that a cut-out
  arm leaves in a torso. `body`/`upper`/`lower` only fill where the arm was (the
  arm mask and the `whole` rects), so the gap between the legs stays.
- **Seam patches** ([`seams.ts`](../../sources/extended/seams.ts)): after
  cutting, the build composes every frame and looks for transparent pixels with
  body on both sides, at most 2 pixels away, where the two sides are pieces
  that were not together: cut from different frames, or from the same frame but
  moved, turned or mirrored differently. Those pixels get the colour next to
  them, in a small `<action>_<dir>_<frame>.seam` piece drawn last. Gaps between
  pieces of one frame drawn together (an arm next to its torso) are LPC's own
  art and stay; weapons never count, so a gun is not glued to the body.

## The exported JSON (`format: "lpc-extended"`, version 2)

```jsonc
{
  "format": "lpc-extended",
  "version": 2,
  "meta": { "image": "character-extended.png", "size": { "w": 624, "h": 575 },
            "cell": 64, "bodyType": "male", "generator": "…", "rotation": "rotsprite" },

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

## Turned layers (rotation methods)

Most layers are drawn as cut, mirrored or turned by quarter turns, which are
exact. Some are turned by other angles: the falls seen from the side (20°-80°)
and some gun views. Nearest-neighbour turning breaks 1 px outlines into steps,
so the **Rotation** select in the Download panel offers several ways to draw them:

| Method | What the export holds | Look |
| --- | --- | --- |
| Nearest | the layer keeps its `r`; the canvas or the game turns it | crisp, broken outlines |
| Bilinear | pieces turned once with bilinear filtering | smooth, soft edges, new colours |
| RotSprite (default) | pieces turned once with RotSprite: Scale2x three times (8x), sampled at the turned position | crisp, palette kept, continuous outlines |
| cleanEdge | pieces turned once with torcado's cleanEdge ([`clean-edge.ts`](../../sources/extended/clean-edge.ts), a CPU port of the shader, dark outline colour first) | crisp, palette kept, solid outlines |

Every method but nearest bakes the turn: the layer draws a pre-turned piece
(`idle_right_0.body@rotsprite25`) without `r`, `sx` or `sy`, so every reader
(the canvas preview, the baked rows, Pixi, a `.lpc` file in a game) shows it with
no rotation at runtime and no filtering choice to make. The parts of one frame
that turn together (the body and head of a fall) are turned as one image and
split again, so their edges still match ([`prerotate.ts`](../../sources/extended/prerotate.ts),
[`rotate.ts`](../../sources/extended/rotate.ts)). The cost is a few dozen more
pieces (about 6% more atlas). `meta.rotation` names the method, and the choice
is saved with the character (clipboard JSON and `.lpc`).

## The `.lpc` file

**Download → Character file (.lpc)** puts one character in one file: the
extended export (atlas PNG + the JSON above) and the editor configuration that
recreates it. A game loads it, and **Download → Open .lpc** opens it again in the
generator, editable.

Layout ([`sources/extended/lpc-file.ts`](../../sources/extended/lpc-file.ts)):

```text
"LPC"  version (1)  gzip( Pack2 { format: "lpc", version: 1, doc, png, character } )
3 B    1 B          rest of the file
```

- `doc`: the extended JSON (`format: "lpc-extended"`, version 2), as an object.
- `png`: the atlas, as PNG bytes. When the atlas has 256 colours or fewer (a
  character has 50-60) it is written as a palette PNG with exactly the same
  pixels, about 70% smaller ([`sources/extended/png.ts`](../../sources/extended/png.ts));
  otherwise it is the canvas PNG.
- `character`: what **Export to Clipboard (JSON)** gives (version 2, `bodyType`,
  `selections`, the URL…), without the layer list.

[Pack2](https://github.com/brotochola/json_binary_pack) is a binary JSON
serializer that keeps `Uint8Array`s as raw bytes;
[`sources/extended/pack2.ts`](../../sources/extended/pack2.ts) is a byte-identical
TypeScript port. The gzip is the browser's `CompressionStream`. Any other first
bytes are refused ("Not a .lpc file"), as is a newer version.

## Reference reader (Pixi v8)

[`tools/extended-viewer/index.html`](../extended-viewer/index.html) (published next
to the app as `extended-viewer.html` by
[`vite/vite-plugin-extended-viewer.ts`](../../vite/vite-plugin-extended-viewer.ts)) is a single
HTML page with the reader (`ExtendedSheet` + `ExtendedCharacter`, ~100 lines,
shown in the page itself) and a viewer around it. It loads the PNG and the JSON
(file pickers or `?png=…&json=…`) or a `.lpc` file (file picker or `?lpc=…`;
in code, `await ExtendedCharacter.fromLpc("guard.lpc", container)` or
`ExtendedSheet.fromLpc(source)`, where the source is a URL, a `Blob` or an
`ArrayBuffer`), plays every action in the 4 directions with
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

`python3 tools/extended/build_death.py` regenerates
[`death.json`](../../sources/extended/definitions/death.json): where the
standing body is cut (`ELBOW`, `CHEST`, `CROTCH`, `KNEE`), where each piece
lands (`SCATTER`), how far it turns (`TURN`) and how high it flies (`LIFT`).
Piece names start with `blown-` so they never clash with the same frame's
pieces in other definitions.

### Weapons

The definitions (`shotgun.json`, `m16.json`, `ak47.json`, `pistol.json`,
`revolver.json` in
[`sources/extended/definitions/`](../../sources/extended/definitions/)) and the
props PNGs are generated by [`build_guns.py`](build_guns.py), which holds the
weapon art (`WEAPONS`: side, front and back views as pixel rows), the poses
(which source frame each part comes from, where the hands and the gun go) and
writes every frame explicitly:

```bash
python3 tools/extended/build_guns.py
```

Requires Python 3 with Pillow and numpy. Edit the pose tables (`WALK`, `RUN`,
`SHOOT`, `LOW_DOWN`, `PORT_UP`) or the `SHOTGUN_SCRIPT` / `RIFLE_SCRIPT`
timing, regenerate, and check the result in the app's preview. The handguns
(`hand=True` in `WEAPONS`) have no pose tables: `Author.carry` follows the fist
of every walk/run frame (`CARRY_ANGLES`, `CARRY_FORWARD`, `HANG_INWARD`) and
`Author.shoot_hand` uses `HAND_SHOOT_FRAME` with the `PISTOL_SCRIPT` /
`REVOLVER_SCRIPT` timing. Only the views of
a weapon that some frame draws go into its PNG. A piece name used by several
definitions (the weapons share their poses) must have the same recipe in all of
them: the build cuts it once. New actions can also be written by hand: any JSON with the same
shape added to `EXTENDED_DEFINITIONS` in
[`sources/extended/build.ts`](../../sources/extended/build.ts) shows up in the app.

### Police cap

The *Police Cap* hat (`hat_cap_police`, `black`, worn by all the
[police presets](../../README.md#preset-policía-de-la-ciudad-de-buenos-aires))
is an ordinary LPC item, not an extended action: its spritesheets in
`spritesheets/hat/cloth/police_cap/adult/` and its sheet definition are written
by [`build_police_cap.py`](build_police_cap.py). The script holds the cap art
(one PixelLab drawing per direction, as pixel rows of the five cloth-ramp
shades plus the lettering; the back view is closed and the lettering replaces
PixelLab's badge, both by hand) and places it on every frame of every animation by
matching each frame of the base heads against walk frame 0; `TILTED` lists the
frames where the head pitches forward (hurt, landing a jump). The extended
actions pick the cap up with the rest of the head.

```bash
python3 tools/extended/build_police_cap.py
```

## Known limits

- Only `male` and `female` are authored.
- Items without `run` sprites (several jackets and backpacks) are missing from
  LPC's own `run` row; the shotgun run takes the upper body from a `run` frame, so
  such jackets are missing there too. Backpacks/capes are taken from a walking frame.
- Shooting away from the viewer, a handgun is mostly hidden by the head: only
  its back peeks out at the right side, and a wide hat or long hair can hide it
  all (as with LPC's own bow).
- Pixel art rotated at arbitrary angles gets jagged; large angles use
  pre-rotated sprites (`shotgun_r20`, `shotgun_rn30`...) and runtime rotation is
  kept to small kicks and the spinning shell.

## Credits

The weapon art (`spritesheets/extended/shotgun.png`, `m16.png`, `ak47.png`,
`pistol.png`, `revolver.png`) is
credited in each definition's `props.credits` (CC-BY-SA 3.0 / GPL 3.0,
brotochola). The app adds it
to the credits list and downloads whenever the extended actions are rendered.
Everything else in the extended region is cut from the selected LPC items, whose
credits already apply.

The `cleanedge` rotation (`sources/extended/clean-edge.ts`) ports
[cleanEdge](https://torcado.com/cleanEdge/) by torcado (MIT) to rotate pieces.
