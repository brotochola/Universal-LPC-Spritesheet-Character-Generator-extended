import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildPiece,
  computeArmMask,
  cropRgba,
  despeckle,
  extractCell,
  extractMaskCell,
  makeRgba,
  opaqueBounds,
  shiftRows,
  type Rgba,
  type SourceCell,
} from "../../../sources/extended/pixels.ts";
import { bakedRowLayout, shelfPack } from "../../../sources/extended/layout.ts";
import {
  buildAtlas,
  standardFrames,
  STANDARD_FRAME_MS,
  type AtlasInput,
} from "../../../sources/extended/atlas.ts";
import { ANIMATION_OFFSETS } from "../../../sources/state/constants.ts";
import type { ExportedPiece } from "../../../sources/extended/format.ts";
import {
  extendedGroupFor,
  headPartFor,
} from "../../../sources/extended/groups.ts";
import {
  EXTENDED_DIRECTIONS,
  type ExtendedDefinition,
  type ExtendedLayer,
  type Point,
  type RectBounds,
} from "../../../sources/extended/format.ts";

function setPx(img: Rgba, x: number, y: number, rgba: number[]): void {
  img.data.set(rgba, (y * img.width + x) * 4);
}
function alpha(img: Rgba, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3];
}
function fillRect(
  img: Rgba,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgba: number[],
): void {
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) setPx(img, x, y, rgba);
}
/** The aiming actions every gun has, after its walk, run and shoot. */
const AIM_ACTIONS = ["aim", "aim_walk", "aim_back"];

function emptyCell(): SourceCell {
  return {
    body: makeRgba(64, 64),
    head: makeRgba(64, 64),
    headBack: makeRgba(64, 64),
    gear: makeRgba(64, 64),
    gearBack: makeRgba(64, 64),
    arm: new Uint8Array(64 * 64),
  };
}

test("a head thrown back: hair and face pieces, eyes moved up, neck dropped", () => {
  // hair and hats on one sheet, everything else on the head on the other
  assert.equal(headPartFor({ path: ["hair", "plain"] }), "hair");
  assert.equal(headPartFor({ path: ["headwear", "hat"] }), "hair");
  assert.equal(headPartFor({ path: ["head", "faces"] }), "face");
  assert.equal(headPartFor({}), "face");

  const cell = emptyCell();
  const face = makeRgba(64, 64);
  fillRect(face, 20, 20, 40, 36, [230, 190, 160, 255]); // skin
  fillRect(face, 24, 26, 36, 28, [40, 80, 200, 255]); // eyes
  const hair = makeRgba(64, 64);
  fillRect(hair, 20, 14, 40, 22, [200, 60, 20, 255]);
  cell.face = face;
  cell.hair = hair;
  const recipe = { anim: "spellcast", dir: "down", frame: 4 } as const;
  const hairPiece = buildPiece({ ...recipe, kind: "hair" }, cell);
  assert.equal(alpha(hairPiece, 30, 15), 255);
  assert.equal(alpha(hairPiece, 30, 30), 0, "the hair piece has no face");
  const moved = buildPiece(
    { ...recipe, kind: "face", shift: { rect: [22, 24, 38, 29], dy: -3 } },
    cell,
  );
  assert.deepEqual(
    [...moved.data.subarray((23 * 64 + 30) * 4, (23 * 64 + 30) * 4 + 3)],
    [40, 80, 200],
  );
  // the rows the eyes left take the skin below the band
  assert.deepEqual(
    [...moved.data.subarray((27 * 64 + 30) * 4, (27 * 64 + 30) * 4 + 3)],
    [230, 190, 160],
  );
  // no sheet for a part: the piece is empty
  assert.equal(
    opaqueBounds(buildPiece({ ...recipe, kind: "face" }, emptyCell())),
    null,
  );

  // moving down fills from above; a band at the edge of the image is clipped
  const down = shiftRows(face, [22, 26, 38, 28], 2);
  assert.deepEqual(
    [...down.data.subarray((29 * 64 + 30) * 4, (29 * 64 + 30) * 4 + 3)],
    [40, 80, 200],
  );
  assert.deepEqual(
    [...down.data.subarray((26 * 64 + 30) * 4, (26 * 64 + 30) * 4 + 3)],
    [230, 190, 160],
  );
  assert.equal(
    shiftRows(face, [22, 26, 38, 28], 0).data[(26 * 64 + 30) * 4 + 2],
    200,
  );
  const edge = makeRgba(64, 64);
  fillRect(edge, 0, 0, 4, 2, [9, 9, 9, 255]);
  assert.equal(
    alpha(shiftRows(edge, [0, 0, 4, 2], -1), 0, 1),
    0,
    "nothing below: cleared",
  );

  // a body drawn in front of its head loses the neck the head covered
  cell.body = makeRgba(64, 64);
  fillRect(cell.body, 20, 30, 44, 50, [10, 120, 10, 255]);
  cell.head = makeRgba(64, 64);
  fillRect(cell.head, 24, 18, 40, 34, [230, 190, 160, 255]);
  const torso = buildPiece(
    { ...recipe, kind: "upper", cut: 64, dropUnderHead: true },
    cell,
  );
  assert.equal(alpha(torso, 30, 32), 0, "under the chin: dropped");
  assert.equal(alpha(torso, 21, 32), 255, "beside the head: kept");
});

test("computeArmMask keeps bare body pixels inside the arm rows only", () => {
  const body = makeRgba(64, 64);
  fillRect(body, 20, 20, 44, 60, [200, 150, 120, 255]);
  const shirt = makeRgba(64, 64);
  fillRect(shirt, 24, 20, 40, 60, [0, 0, 255, 255]);
  const mask = computeArmMask(body, [shirt], [33, 54]);
  assert.equal(mask[40 * 64 + 21], 1, "uncovered pixel in arm rows");
  assert.equal(mask[40 * 64 + 30], 0, "covered by the shirt");
  assert.equal(mask[25 * 64 + 21], 0, "above the arm rows (neck)");
  assert.equal(mask[58 * 64 + 21], 0, "below the arm rows (ankles)");
});

test("extractCell / extractMaskCell copy one cell and pad out of range", () => {
  const sheet = makeRgba(128, 64);
  setPx(sheet, 70, 3, [1, 2, 3, 255]);
  const cell = extractCell(sheet, 64, 0);
  assert.equal(alpha(cell, 6, 3), 255);
  const edge = extractCell(sheet, 100, 0);
  assert.equal(alpha(edge, 40, 3), 0);
  const mask = new Uint8Array(128 * 64);
  mask[3 * 128 + 70] = 1;
  assert.equal(extractMaskCell(mask, 128, 64, 64, 0)[3 * 64 + 6], 1);
});

test("lower piece drops rows above the cut, removes loose arms, fills arms over legs", () => {
  const cell = emptyCell();
  // two legs from y=40 down, a hand overlapping the left leg and one hanging outside
  fillRect(cell.body, 20, 40, 30, 60, [10, 10, 10, 255]);
  fillRect(cell.body, 34, 40, 44, 60, [10, 10, 10, 255]);
  fillRect(cell.body, 24, 44, 27, 47, [250, 200, 160, 255]); // hand over the leg
  fillRect(cell.body, 46, 44, 50, 48, [250, 200, 160, 255]); // hand outside
  fillRect(cell.body, 20, 20, 44, 40, [99, 99, 99, 255]); // torso
  for (let y = 44; y < 47; y++)
    for (let x = 24; x < 27; x++) cell.arm[y * 64 + x] = 1;
  for (let y = 44; y < 48; y++)
    for (let x = 46; x < 50; x++) cell.arm[y * 64 + x] = 1;
  const out = buildPiece(
    { kind: "lower", anim: "walk", dir: "down", frame: 0, cut: 40 },
    cell,
  );
  assert.equal(alpha(out, 30, 30), 0, "torso above the cut is gone");
  assert.equal(alpha(out, 47, 45), 0, "loose hand is removed");
  const i = (45 * 64 + 25) * 4;
  assert.deepEqual(
    [...out.data.slice(i, i + 4)],
    [10, 10, 10, 255],
    "hole filled with the leg colour",
  );
});

test("upper / arms / body pieces respect cut, rects, erase and whole", () => {
  const cell = emptyCell();
  fillRect(cell.body, 20, 20, 44, 60, [50, 50, 50, 255]);
  fillRect(cell.body, 8, 30, 20, 38, [200, 160, 120, 255]); // arm sticking out
  for (let y = 30; y < 38; y++)
    for (let x = 8; x < 22; x++) cell.arm[y * 64 + x] = 1;
  const upper = buildPiece(
    { kind: "upper", anim: "thrust", dir: "right", frame: 1, cut: 40 },
    cell,
  );
  assert.equal(alpha(upper, 30, 50), 0);
  assert.equal(alpha(upper, 10, 33), 255);
  const arms = buildPiece(
    {
      kind: "arms",
      anim: "thrust",
      dir: "right",
      frame: 1,
      rects: [[0, 0, 15, 64]],
    },
    cell,
  );
  assert.equal(alpha(arms, 10, 33), 255);
  assert.equal(alpha(arms, 18, 33), 0, "outside rects");
  assert.equal(alpha(arms, 30, 30), 0, "not an arm pixel");
  const body = buildPiece(
    {
      kind: "body",
      anim: "shoot",
      dir: "right",
      frame: 4,
      erase: [[0, 0, 64, 64]],
      whole: [[40, 50, 44, 60]],
    },
    cell,
  );
  assert.equal(alpha(body, 10, 33), 0, "arm erased");
  assert.equal(alpha(body, 41, 55), 0, "whole area cleared");
  assert.equal(alpha(body, 30, 30), 255, "torso kept");
});

test("despeckle removes small blobs only", () => {
  const img = makeRgba(16, 16);
  setPx(img, 1, 1, [1, 1, 1, 255]);
  fillRect(img, 5, 5, 10, 10, [1, 1, 1, 255]);
  despeckle(img, 6);
  assert.equal(alpha(img, 1, 1), 0);
  assert.equal(alpha(img, 7, 7), 255);
});

test("opaqueBounds and cropRgba", () => {
  const img = makeRgba(16, 16);
  fillRect(img, 3, 4, 6, 9, [1, 1, 1, 255]);
  const b = opaqueBounds(img);
  assert.deepEqual(b, [3, 4, 3, 5]);
  assert.equal(opaqueBounds(makeRgba(4, 4)), null);
  const c = cropRgba(img, b!);
  assert.equal(c.width, 3);
  assert.equal(alpha(c, 0, 0), 255);
});

test("shelfPack wraps rows and reports the height", () => {
  const { rects, height } = shelfPack(
    [
      { name: "a", w: 30, h: 10 },
      { name: "b", w: 30, h: 20 },
      { name: "c", w: 30, h: 5 },
    ],
    64,
  );
  assert.deepEqual(rects.a, [1, 1, 30, 10]);
  assert.deepEqual(rects.b, [32, 1, 30, 20]);
  assert.deepEqual(rects.c, [1, 22, 30, 5]);
  assert.equal(height, 28);
});

test("baked rows and standard frame names", () => {
  const rows = bakedRowLayout(["a", "b"]);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[5], { id: "b", dir: "left", row: 5 });
  const frames = standardFrames();
  const byName = new Map(frames.map((f) => [f.name, f]));
  assert.deepEqual(
    { x: byName.get("walk_up_0")!.x, y: byName.get("walk_up_0")!.y },
    { x: 0, y: 512 },
  );
  assert.equal(byName.get("hurt_5")!.y, 1280);
  assert.equal(byName.get("hurt_5")!.dirRow, 0);
  assert.equal(byName.get("run_right_7")!.band, "run");
  assert.equal(byName.get("combat_left_1")!.band, "combat_idle");
  assert.equal(byName.get("1h_slash_down_12")!.band, "backslash");
  assert.equal(
    frames.filter((f) => f.name.startsWith("shoot_right_")).length,
    13,
  );
});

test("extendedGroupFor splits head, back hair, gear and body", () => {
  assert.equal(
    extendedGroupFor({ path: ["hair", "long", "x"], type_name: "hair" }, 120),
    "head",
  );
  assert.equal(
    extendedGroupFor({ path: ["hair", "long", "x"], type_name: "hair" }, 9),
    "headBack",
  );
  assert.equal(
    extendedGroupFor(
      { path: ["headwear", "hats", "x"], type_name: "hat" },
      130,
    ),
    "head",
  );
  assert.equal(
    extendedGroupFor(
      { path: ["headwear", "neck", "x"], type_name: "neck" },
      60,
    ),
    "body",
  );
  assert.equal(
    extendedGroupFor(
      { path: ["torso", "backpack", "x"], type_name: "backpack" },
      110,
    ),
    "gear",
  );
  assert.equal(
    extendedGroupFor({ path: ["torso", "cape", "x"], type_name: "cape" }, 5),
    "gearBack",
  );
  assert.equal(
    extendedGroupFor(
      { path: ["weapons", "sword", "x"], type_name: "weapon" },
      140,
    ),
    null,
  );
  assert.equal(
    extendedGroupFor({ path: ["legs", "pants", "x"], type_name: "legs" }, 20),
    "body",
  );
});

test("pieces with the same name are cut the same way in every definition", () => {
  // the build cuts a piece once and reuses it for every definition that names it
  const dir = fileURLToPath(
    new URL("../../../sources/extended/definitions/", import.meta.url),
  );
  const seen = new Map<string, string>();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const def = JSON.parse(
      fs.readFileSync(`${dir}${file}`, "utf8"),
    ) as ExtendedDefinition;
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      for (const [name, recipe] of Object.entries(btDef.pieces)) {
        const key = `${bt} ${name}`;
        const json = JSON.stringify(recipe);
        assert.equal(seen.get(key) ?? json, json, `${file}: ${key}`);
        seen.set(key, json);
      }
    }
  }
  assert.ok(seen.size > 0);
});

for (const weapon of ["shotgun", "m16", "ak47"]) {
  test(`${weapon} definition is consistent, arms around the gun`, () => {
    const file = fileURLToPath(
      new URL(
        `../../../sources/extended/definitions/${weapon}.json`,
        import.meta.url,
      ),
    );
    const def = JSON.parse(fs.readFileSync(file, "utf8")) as ExtendedDefinition;
    const propsPng = fileURLToPath(
      new URL(`../../../spritesheets/${def.props.image}`, import.meta.url),
    );
    assert.ok(fs.existsSync(propsPng), "props image exists");
    assert.ok(def.props.credits.length > 0, "props have credits");
    assert.deepEqual(
      def.actions.map((a) => a.id),
      [
        `${weapon}_walk`,
        `${weapon}_run`,
        `${weapon}_shoot`,
        ...AIM_ACTIONS.map((a) => `${weapon}_${a}`),
        `${weapon}_butt`,
      ],
    );
    // only the shotgun's walk, run and shoot are baked into the standard sheet
    assert.ok(
      def.actions.every(
        (a, i) => (a.bake === false) === (weapon !== "shotgun" || i > 2),
      ),
    );
    assert.deepEqual(Object.keys(def.bodyTypes).sort(), ["female", "male"]);
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      assert.ok(def.maskReference[bt], `mask reference for ${bt}`);
      for (const { id } of def.actions) {
        const action = btDef.actions[id];
        assert.ok(action, `${bt} ${id}`);
        for (const dir of EXTENDED_DIRECTIONS) {
          const frames = action.directions[dir];
          assert.ok(
            frames.length > 0 && frames.length <= 13,
            `${bt} ${id} ${dir} fits a row`,
          );
          for (const frame of frames) {
            assert.ok(frame.t > 0);
            for (const layer of frame.layers) {
              assert.ok(
                btDef.pieces[layer.p] || def.props.pieces[layer.p],
                `${bt} ${id} ${dir}: unknown piece ${layer.p}`,
              );
            }
          }
        }
      }
      // from the side the gun goes between the arms
      const isGun = (p: string) => Boolean(def.props.pieces[p]);
      for (const id of [`${weapon}_walk`, `${weapon}_run`]) {
        for (const dir of ["left", "right"] as const) {
          const names = btDef.actions[id].directions[dir][0].layers.map(
            (l) => l.p,
          );
          const far = names.findIndex((p) => p.endsWith(".fararm"));
          const gun = names.findIndex(isGun);
          const near = names.findIndex((p) => p.endsWith(".neararm"));
          assert.ok(far >= 0 && far < gun && gun < near, `${bt} ${id} ${dir}`);
        }
      }
      for (const dir of ["left", "right"] as const) {
        const names = btDef.actions[`${weapon}_shoot`].directions[
          dir
        ][0].layers.map((l) => l.p);
        const gun = names.indexOf(weapon);
        assert.ok(gun > names.findIndex((p) => p.endsWith(".frontarm")));
        assert.ok(gun < names.findIndex((p) => p.endsWith(".reararm")));
      }
      // walking or running towards the viewer the gun goes across the chest,
      // right-handed, at low ready: muzzle 30 degrees down to the shooter's left
      // (the viewer's right of the support hand), both hands drawn over it
      for (const id of [`${weapon}_walk`, `${weapon}_run`]) {
        for (const frame of btDef.actions[id].directions.down) {
          const hands = frame.layers.find((l) => l.p.endsWith(".arms"))!;
          const gun = frame.layers.find((l) => isGun(l.p))!;
          assert.equal(gun.p, `${weapon}_r30`, `${bt} ${id} down: low ready`);
          const moved = frame.layers.find((l) => l.p.endsWith(".movedhand"))!;
          assert.ok(frame.layers.indexOf(gun) < frame.layers.indexOf(moved));
          assert.ok(moved.y! > 0, `${bt} ${id} down: left hand slides down`);
          assert.equal(gun.sx ?? 1, 1, `${bt} ${id} down gun`);
          assert.ok(frame.layers.indexOf(gun) < frame.layers.indexOf(hands));
          const grip = gun.x! + def.props.pieces[gun.p].pivot[0];
          assert.ok(frame.points!.muzzle[0] > grip, `${bt} ${id} down muzzle`);
        }
        // from the back the gun is behind the body
        for (const frame of btDef.actions[id].directions.up) {
          assert.ok(isGun(frame.layers[0].p), `${bt} ${id} up gun behind`);
        }
      }
      // aiming away from the viewer the gun is behind the body; towards the
      // viewer it leans from the shoulder, in front of the body
      for (const frame of btDef.actions[`${weapon}_shoot`].directions.up) {
        assert.equal(frame.layers[0].p, `${weapon}_back`);
      }
      for (const frame of btDef.actions[`${weapon}_shoot`].directions.down) {
        const names = frame.layers.map((l) => l.p);
        const gun = names.indexOf(`${weapon}_aim`);
        assert.ok(gun > names.findIndex((p) => p.endsWith(".body")));
      }
      // pieces cut out of other frames close their gaps
      for (const [name, recipe] of Object.entries(btDef.pieces)) {
        if (/\.(headback|gear|gearback|upper)$/.test(name)) {
          assert.ok(recipe.fill, `${bt} ${name} fills its gaps`);
        }
      }
    }
    // the props image only holds views some frame draws
    const drawn = new Set(
      Object.values(def.bodyTypes).flatMap((b) =>
        Object.values(b.actions).flatMap((a) =>
          Object.values(a.directions).flatMap((frames) =>
            frames.flatMap((f) => f.layers.map((l) => l.p)),
          ),
        ),
      ),
    );
    for (const name of Object.keys(def.props.pieces)) {
      assert.ok(drawn.has(name), `${weapon}: prop ${name} is drawn`);
    }
  });
}

for (const weapon of ["pistol", "revolver"]) {
  test(`${weapon}: one-handed, LPC's own walk and run, the gun in the right hand`, () => {
    const file = fileURLToPath(
      new URL(
        `../../../sources/extended/definitions/${weapon}.json`,
        import.meta.url,
      ),
    );
    const def = JSON.parse(fs.readFileSync(file, "utf8")) as ExtendedDefinition;
    const propsPng = fileURLToPath(
      new URL(`../../../spritesheets/${def.props.image}`, import.meta.url),
    );
    assert.ok(fs.existsSync(propsPng), "props image exists");
    assert.ok(def.props.credits.length > 0, "props have credits");
    // exported with the other weapons, no baked rows
    assert.deepEqual(
      def.actions.map((a) => `${a.id} ${a.bake}`),
      [
        `${weapon}_walk false`,
        `${weapon}_run false`,
        `${weapon}_shoot false`,
        ...AIM_ACTIONS.map((a) => `${weapon}_${a} false`),
        `${weapon}_whip false`,
      ],
    );
    assert.deepEqual(Object.keys(def.bodyTypes).sort(), ["female", "male"]);
    const props = def.props.pieces;
    assert.ok(
      Object.keys(props).every((p) => !p.includes("flash")),
      "no muzzle flash",
    );
    // the pistol ejects a casing per shot, the revolver nothing
    assert.equal(Boolean(props[`${weapon}_shell`]), weapon === "pistol");
    // where the gun's grip lands in the cell
    const grip = (l: ExtendedLayer): Point => {
      const pv = props[l.p].pivot;
      return [
        (l.x ?? 0) + pv[0] - ((l.sx ?? 1) < 0 ? 1 : 0),
        (l.y ?? 0) + pv[1],
      ];
    };
    const inside = ([x, y]: Point, [x0, y0, x1, y1]: RectBounds) =>
      x >= x0 && x < x1 && y >= y0 && y < y1;
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      assert.ok(def.maskReference[bt], `mask reference for ${bt}`);
      // walking, running and shooting, the character is LPC's frames as drawn:
      // whole frames, and the fist cut out of them to go over the grip
      const carried = new Set(
        [`${weapon}_walk`, `${weapon}_run`, `${weapon}_shoot`].flatMap((id) =>
          Object.values(btDef.actions[id].directions).flatMap((frames) =>
            frames.flatMap((f) => f.layers.map((l) => l.p)),
          ),
        ),
      );
      for (const [name, recipe] of Object.entries(btDef.pieces)) {
        if (!carried.has(name)) continue;
        if (recipe.kind === "frame") {
          assert.equal(name, `${recipe.anim}_${recipe.dir}_${recipe.frame}`);
        } else {
          assert.equal(recipe.kind, "arms", `${bt} ${name}`);
          assert.match(name, /\.gunhand$/);
          assert.equal(recipe.rects!.length, 1);
        }
      }
      for (const { id } of def.actions) {
        for (const dir of EXTENDED_DIRECTIONS) {
          const frames = btDef.actions[id].directions[dir];
          assert.ok(
            frames.length > 0 && frames.length <= 13,
            `${bt} ${id} ${dir}`,
          );
          for (const frame of frames) {
            assert.ok(
              frame.t > 0 && frame.points?.muzzle,
              `${bt} ${id} ${dir}`,
            );
            const guns = frame.layers.filter((l) => props[l.p]);
            assert.ok(guns.length >= 1, `${bt} ${id} ${dir}: a gun`);
            for (const layer of frame.layers) {
              assert.ok(
                btDef.pieces[layer.p] || props[layer.p],
                `${bt} ${id} ${dir}: unknown piece ${layer.p}`,
              );
              // arms are never turned
              if (btDef.pieces[layer.p]) assert.equal(layer.r ?? 0, 0);
            }
          }
        }
      }
      // walking and running are LPC's own cycles, arms swinging as drawn
      const cycles = {
        walk: [1, 2, 3, 4, 5, 6, 7, 8],
        run: [0, 1, 2, 3, 4, 5, 6, 7],
      };
      for (const [anim, cycle] of Object.entries(cycles)) {
        for (const dir of EXTENDED_DIRECTIONS) {
          const frames = btDef.actions[`${weapon}_${anim}`].directions[dir];
          assert.deepEqual(
            frames.map(
              (f) =>
                f.layers.find((l) => btDef.pieces[l.p]?.kind === "frame")!.p,
            ),
            cycle.map((f) => `${anim}_${dir}_${f}`),
            `${bt} ${anim} ${dir}`,
          );
          for (const frame of frames) {
            const names = frame.layers.map((l) => l.p);
            const gunAt = names.findIndex((p) => props[p]);
            const gun = frame.layers[gunAt];
            // hanging from the relaxed hand, pointing down (and forward); towards
            // or away from the viewer seen edge-on, its flat side to the leg
            const side = dir === "left" || dir === "right";
            assert.match(
              gun.p,
              side
                ? new RegExp(`^${weapon}_d(45|60|75|90)$`)
                : new RegExp(`^${weapon}_edge$`),
            );
            const g = grip(gun);
            const m = frame.points!.muzzle;
            assert.ok(m[1] > g[1], `${bt} ${anim} ${dir}: muzzle down`);
            if (dir === "right")
              assert.ok(m[0] >= g[0], `${bt} ${anim}: forward`);
            if (dir === "left")
              assert.ok(m[0] <= g[0], `${bt} ${anim}: forward`);
            // right hand: the viewer's left towards the viewer (running, the fist
            // swings in to the middle), the viewer's right away from the viewer,
            // where the gun is in front of the body, hidden
            if (dir === "down")
              assert.ok(g[0] <= 32, `${bt} ${anim} down: right hand`);
            if (dir === "up") {
              assert.ok(g[0] > 32, `${bt} ${anim} up: right hand`);
              assert.equal(gunAt, 0, `${bt} ${anim} up: behind the body`);
            }
            if (gunAt > 0) {
              // the fist is drawn again over the grip
              const fist = names[gunAt + 1];
              assert.match(fist, /\.gunhand$/);
              assert.ok(inside(g, btDef.pieces[fist].rects![0] as RectBounds));
            }
          }
        }
      }
      // shooting: LPC's archer after the release (`shoot_*_10`), one arm out
      // towards the target, the other hand on the hip
      const shoot = btDef.actions[`${weapon}_shoot`].directions;
      for (const dir of EXTENDED_DIRECTIONS) {
        const fired = shoot[dir].filter((f) => f.events?.includes("fire"));
        assert.equal(fired.length, 2, `${bt} shoot ${dir}: two shots`);
        assert.ok(
          fired.every(
            (f) => f.events!.includes("eject") === (weapon === "pistol"),
          ),
        );
        for (const frame of shoot[dir]) {
          const names = frame.layers.map((l) => l.p);
          const body = frame.layers.filter(
            (l) => btDef.pieces[l.p]?.kind === "frame",
          );
          assert.deepEqual(
            body.map((l) => l.p),
            [`shoot_${dir}_10`],
          );
          const gunAt = names.findIndex(
            (p) => props[p] && !p.endsWith("_shell"),
          );
          const gun = frame.layers[gunAt];
          const m = frame.points!.muzzle;
          if (dir === "left" || dir === "right") {
            // the arm straight out at shoulder height, the gun level in the
            // fist (or flipped up by the shot), muzzle towards the target
            assert.match(gun.p, new RegExp(`^${weapon}(_u\\d+)?$`));
            assert.ok(gunAt > names.indexOf(body[0].p));
            assert.match(names[gunAt + 1], /\.gunhand$/);
            const g = grip(gun);
            assert.ok(dir === "right" ? m[0] > g[0] + 4 : m[0] < g[0] - 4);
            assert.ok(
              m[1] > 24 && m[1] < 40,
              `${bt} shoot ${dir}: shoulder height`,
            );
          } else if (dir === "down") {
            // pointing at the viewer, in front of the right fist
            assert.equal(gun.p, `${weapon}_front`);
            assert.ok(gunAt > names.indexOf(body[0].p));
            assert.ok(grip(gun)[0] < 32);
          } else {
            // away from the viewer: the frame mirrored so the arm hidden in
            // front is the right one, the gun behind the head
            assert.equal(gunAt, 0);
            assert.equal(gun.p, `${weapon}_back`);
            assert.equal(body[0].sx, -1);
            assert.ok(grip(gun)[0] > 32);
          }
        }
      }
    }
    // the props image only holds views some frame draws
    const drawn = new Set(
      Object.values(def.bodyTypes).flatMap((b) =>
        Object.values(b.actions).flatMap((a) =>
          Object.values(a.directions).flatMap((frames) =>
            frames.flatMap((f) => f.layers.map((l) => l.p)),
          ),
        ),
      ),
    );
    for (const name of Object.keys(props)) {
      assert.ok(drawn.has(name), `${weapon}: prop ${name} is drawn`);
    }
  });
}

/** A gun definition, parsed. */
function gunDefinition(weapon: string): ExtendedDefinition {
  const file = fileURLToPath(
    new URL(
      `../../../sources/extended/definitions/${weapon}.json`,
      import.meta.url,
    ),
  );
  return JSON.parse(fs.readFileSync(file, "utf8")) as ExtendedDefinition;
}

/** The legs a walk-like frame stands on: its `walk_<dir>_<f>.lower` layer. */
function walkLegs(layers: ExtendedLayer[]): string {
  return layers.find((l) => /^walk_\w+_\d\.lower$/.test(l.p))!.p;
}

for (const weapon of ["shotgun", "m16", "ak47", "pistol", "revolver"]) {
  test(`${weapon}: aiming, standing and walking, the upper body one rigid block`, () => {
    const def = gunDefinition(weapon);
    const isProp = (p: string) => Boolean(def.props.pieces[p]);
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      const act = (a: string) => btDef.actions[`${weapon}_${a}`];
      assert.equal(act("aim").label.endsWith(" aim"), true);
      for (const a of AIM_ACTIONS) assert.equal(act(a).loop, true);
      for (const dir of EXTENDED_DIRECTIONS) {
        // standing: the shoot's held pose breathing, the legs still and everything
        // else (torso, arms, gun, head) a pixel lower, the muzzle with it
        const [rest, breath] = act("aim").directions[dir];
        assert.equal(act("aim").directions[dir].length, 2);
        assert.equal(rest.layers.length, breath.layers.length);
        rest.layers.forEach((l, i) => {
          const b = breath.layers[i];
          assert.equal(b.p, l.p);
          const legs = l.p.endsWith(".aim-legs");
          assert.equal(
            (b.y ?? 0) - (l.y ?? 0),
            legs ? 0 : 1,
            `${bt} ${dir} ${l.p}`,
          );
        });
        assert.equal(
          rest.layers.filter((l) => l.p.endsWith(".aim-legs")).length,
          1,
        );
        assert.deepEqual(breath.points!.muzzle, [
          rest.points!.muzzle[0],
          rest.points!.muzzle[1] + 1,
        ]);
        assert.ok(
          rest.layers.some((l) => isProp(l.p)),
          `${bt} ${dir}: a gun`,
        );
        assert.ok(!rest.events && !rest.layers.some((l) => /shell/.test(l.p)));
        // walking: LPC's walk legs (frames 1-8) under the aimed upper body, which
        // does not move at all (no bob: the head stays still, the hands on the gun)
        const walk = act("aim_walk").directions[dir];
        assert.deepEqual(
          walk.map((f) => walkLegs(f.layers)),
          [1, 2, 3, 4, 5, 6, 7, 8].map((f) => `walk_${dir}_${f}.lower`),
        );
        const block = (f: { layers: ExtendedLayer[] }) =>
          JSON.stringify(f.layers.filter((l) => !/^walk_/.test(l.p)));
        assert.ok(
          walk.every((f) => block(f) === block(walk[0])),
          `${bt} ${dir}`,
        );
        assert.ok(walk.every((f) => f.t === 100));
        // the same upper body as standing, moved onto the walk's hips
        const upper = rest.layers.filter((l) => !l.p.endsWith(".aim-legs"));
        const walking = walk[0].layers.filter((l) => !/^walk_/.test(l.p));
        assert.deepEqual(
          walking.map((l) => l.p),
          upper.map((l) => l.p),
        );
        const dx = (walking[0].x ?? 0) - (upper[0].x ?? 0);
        assert.ok(Math.abs(dx) <= 3);
        walking.forEach((l, i) => {
          assert.equal((l.x ?? 0) - (upper[i].x ?? 0), dx);
          assert.equal(l.y ?? 0, upper[i].y ?? 0);
        });
        // backwards: the same frames in reverse
        assert.deepEqual(act("aim_back").directions[dir], [...walk].reverse());
      }
      // from the side the arms still go around a long gun: far arm, gun, support
      // hand, near arm (both hands on the gun); a handgun has its fist over the grip
      for (const dir of ["left", "right"] as const) {
        const names = act("aim_walk").directions[dir][0].layers.map((l) => l.p);
        const gun = names.findIndex(isProp);
        if (weapon === "pistol" || weapon === "revolver") {
          assert.match(names[gun + 1], /\.gunhand$/);
        } else {
          assert.ok(names.findIndex((p) => p.endsWith(".frontarm")) < gun);
          assert.ok(gun < names.findIndex((p) => p.endsWith(".reararm")));
        }
      }
    }
  });
}

for (const weapon of ["shotgun", "m16", "ak47"]) {
  test(`${weapon}: rifle-butt strike, the stock leading, both hands on the gun`, () => {
    const def = gunDefinition(weapon);
    const props = def.props.pieces;
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      const butt = btDef.actions[`${weapon}_butt`];
      assert.equal(butt.loop, false);
      assert.match(butt.label, / butt strike$/);
      for (const dir of EXTENDED_DIRECTIONS) {
        const frames = butt.directions[dir];
        assert.ok(frames.length >= 5 && frames.length <= 7, `${bt} ${dir}`);
        // one hit, on the same frame in every direction, with where it lands
        const hits = frames.flatMap((f, i) =>
          f.events?.includes("hit") ? [i] : [],
        );
        assert.deepEqual(hits, [3], `${bt} ${dir}`);
        assert.ok(frames[3].points!.hit);
        for (const frame of frames) {
          const names = frame.layers.map((l) => l.p);
          const gunAt = names.findIndex((p) => props[p]);
          const gun = frame.layers[gunAt];
          // LPC's thrust as drawn, nothing turned
          for (const l of frame.layers) {
            const recipe = btDef.pieces[l.p];
            if (recipe) {
              assert.equal(recipe.anim, "thrust");
              assert.equal(l.r ?? 0, 0);
            }
          }
          if (dir === "left" || dir === "right") {
            // reversed: the stock towards the target, the muzzle behind
            assert.equal(gun.sx ?? 1, dir === "right" ? -1 : 1, `${bt} ${dir}`);
            if (frame.points!.hit) {
              const ahead = frame.points!.hit[0] - frame.points!.muzzle[0];
              assert.ok(dir === "right" ? ahead > 15 : ahead < -15);
            }
            // the leading fist and the near arm are drawn over the gun
            assert.match(names[names.length - 2], /\.gunfist$/);
            assert.match(names[names.length - 1], /\.neararm$/);
            assert.ok(
              gunAt > names.findIndex((p) => btDef.pieces[p]?.kind === "frame"),
            );
          } else if (dir === "down") {
            // seen from its butt, in the clasped hands, under the head
            assert.equal(gun.p, `${weapon}_back`);
            assert.match(names[gunAt + 1], /\.gunhands$/);
            assert.match(names[names.length - 1], /\.head$/);
          } else {
            // in front of the body: behind it, only the stock shows
            assert.equal(gunAt, 0);
            assert.equal(gun.p, `${weapon}_front`);
          }
        }
        // the hit pushes the gun towards the target
        if (dir === "down" || dir === "up") {
          const y = (i: number) =>
            frames[i].layers.find((l) => props[l.p])!.y ?? 0;
          assert.ok(dir === "down" ? y(3) > y(2) : y(3) < y(2));
        }
      }
    }
  });
}

for (const weapon of ["pistol", "revolver"]) {
  test(`${weapon}: pistol-whip, LPC's own frames, the gun turned with the swing`, () => {
    const def = gunDefinition(weapon);
    const props = def.props.pieces;
    for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
      const whip = btDef.actions[`${weapon}_whip`];
      assert.equal(whip.loop, false);
      assert.match(whip.label, / whip$/);
      for (const dir of EXTENDED_DIRECTIONS) {
        const frames = whip.directions[dir];
        assert.ok(frames.length >= 5 && frames.length <= 6, `${bt} ${dir}`);
        const hits = frames.flatMap((f, i) =>
          f.events?.includes("hit") ? [i] : [],
        );
        assert.deepEqual(hits, [2], `${bt} ${dir}`);
        assert.ok(frames[2].points!.hit);
        const views: string[] = [];
        for (const frame of frames) {
          const names = frame.layers.map((l) => l.p);
          // one whole frame of LPC's (slash from the side or away, the archer
          // towards the viewer), not turned
          const body = frame.layers.filter(
            (l) => btDef.pieces[l.p]?.kind === "frame",
          );
          assert.equal(body.length, 1);
          assert.equal(body[0].r ?? 0, 0);
          assert.equal(
            btDef.pieces[body[0].p].anim,
            dir === "down" ? "shoot" : "slash",
          );
          const gunAt = names.findIndex((p) => props[p]);
          views.push(names[gunAt]);
          // seen from the side and in front of the body, the fist closes over
          // the grip
          const side = new RegExp(`^${weapon}(_[ud]\\d+)?$`).test(names[gunAt]);
          if (gunAt > 0 && side) assert.match(names[gunAt + 1], /\.gunhand$/);
        }
        // from the side the gun goes from pointing up (raised) to pointing down
        if (dir === "left" || dir === "right") {
          assert.match(views[1], new RegExp(`^${weapon}_u\\d+$`));
          assert.ok(
            views
              .slice(2)
              .every((v) => new RegExp(`^${weapon}_d\\d+$`).test(v)),
          );
        }
      }
    }
  });
}

test("fall definition: existing frames and pieces of them, no new art", () => {
  const file = fileURLToPath(
    new URL("../../../sources/extended/definitions/fall.json", import.meta.url),
  );
  const def = JSON.parse(fs.readFileSync(file, "utf8")) as ExtendedDefinition;
  assert.equal(def.props.image, "", "no new images");
  assert.deepEqual(def.actions, [
    { id: "fall_forward", label: "Fall forward", bake: false },
    { id: "fall_backward", label: "Fall backward", bake: false },
  ]);
  for (const [bt, btDef] of Object.entries(def.bodyTypes)) {
    for (const recipe of Object.values(btDef.pieces)) {
      assert.ok(
        [
          "frame",
          "body",
          "upper",
          "lower",
          "head",
          "headback",
          "gear",
          "gearback",
          "hair",
          "face",
        ].includes(recipe.kind),
        recipe.kind,
      );
    }
    const forward = btDef.actions.fall_forward;
    const backward = btDef.actions.fall_backward;
    for (const action of [forward, backward]) {
      assert.equal(action.loop, false);
      for (const dir of EXTENDED_DIRECTIONS) {
        const frames = action.directions[dir];
        assert.equal(frames.length, 6, dir);
        assert.deepEqual(frames[5].events, ["down"]);
        for (const frame of frames) {
          for (const layer of frame.layers) {
            assert.ok(btDef.pieces[layer.p], layer.p);
            // nothing is stretched: only moves, rotations and flips; the one
            // exception is the hair of a head thrown back, squashed vertically
            assert.ok([undefined, 1, -1].includes(layer.sx), "sx");
            const squashed = btDef.pieces[layer.p].kind === "hair";
            assert.ok(
              [undefined, 1, -1].includes(layer.sy) ||
                (squashed && layer.sy! > 0 && layer.sy! < 1),
              `sy ${layer.p}`,
            );
          }
        }
      }
    }
    // forward, down is LPC's own hurt, untouched
    assert.deepEqual(
      forward.directions.down.map((f) => f.layers),
      [0, 1, 2, 3, 4, 5].map((i) => [{ p: `hurt_${i}` }]),
    );
    // forward: lands seen from behind; left is right mirrored and turned the other way
    const last = (dir: "left" | "right") =>
      forward.directions[dir][5].layers[0];
    assert.deepEqual(
      { p: last("right").p, r: last("right").r, sx: last("right").sx },
      { p: "thrust_up_5", r: 90, sx: undefined },
    );
    assert.deepEqual(
      { p: last("left").p, r: last("left").r, sx: last("left").sx },
      { p: "thrust_up_5", r: -90, sx: -1 },
    );
    // backward, sides: the drawing it falls with stays on the ground
    for (const dir of ["left", "right"] as const) {
      const frames = backward.directions[dir];
      assert.equal(frames[3].layers[0].p, frames[5].layers[0].p, dir);
      assert.equal(Math.abs(frames[5].layers[0].r ?? 0), 90, dir);
    }
    // backward, south: ends on the back seen from the feet: the arms-spread torso
    // lowered onto the soles, spread apart, and the head a little lower still
    const south = backward.directions.down;
    const at = (i: number, p: string) =>
      south[i].layers.find((l) => l.p === p) ?? assert.fail(`${bt} ${p}`);
    const torso = at(5, "spellcast_down_4.upper");
    assert.ok(torso.y! > 0, `${bt} torso lowered`);
    // the head thrown back: lower on the shoulders, behind the body, the hair
    // squashed and the eyes moved up
    const face = at(5, "spellcast_down_4.face");
    assert.ok(face.y! > torso.y!, `${bt} neck`);
    assert.ok(south[5].layers.indexOf(face) < south[5].layers.indexOf(torso));
    assert.ok(at(5, "spellcast_down_4.hair").sy! < 1, `${bt} hair squashed`);
    assert.ok(btDef.pieces["spellcast_down_4.face"].shift!.dy < 0);
    assert.equal(btDef.pieces["spellcast_down_4.upper"].dropUnderHead, true);
    assert.ok(at(5, "idle_up_0.leftsole").x! < 0);
    assert.ok(at(5, "idle_up_0.rightsole").x! > 0);
    assert.ok(torso.y! > at(3, "spellcast_down_4.upper").y!, `${bt} falling`);
  }
});

// ---- atlas: every drawing once ------------------------------------------------

const BANDS = Object.keys(ANIMATION_OFFSETS);
const WALK_DOWN_Y = 10 * 64; // walk row 8 + down (2)
const RUN_DOWN_Y = 40 * 64; // run row 38 + down (2)

/** Groups + standard sheet big enough for the walk and run rows. */
function atlasInput(): AtlasInput & {
  draw: (
    group: "body" | "head" | "headBack",
    band: string,
    dirRow: number,
    frame: number,
    fill: (cell: Rgba) => void,
  ) => void;
} {
  const width = 9 * 64;
  const standard = makeRgba(width, 42 * 64);
  const groups = {
    head: makeRgba(width, BANDS.length * 256),
    headBack: makeRgba(width, BANDS.length * 256),
    body: makeRgba(width, BANDS.length * 256),
    gear: makeRgba(width, BANDS.length * 256),
    gearBack: makeRgba(width, BANDS.length * 256),
  };
  const bandY = (a: string): number | null =>
    BANDS.includes(a) ? BANDS.indexOf(a) * 256 : null;
  return {
    standard,
    groups,
    bandY,
    regionImage: null,
    regionPieces: {},
    framePieces: {},
    extendedActions: [],
    draw(group, band, dirRow, frame, fill) {
      const cell = makeRgba(64, 64);
      fill(cell);
      const gy = bandY(band)! + dirRow * 64;
      const sy =
        ANIMATION_OFFSETS[band as keyof typeof ANIMATION_OFFSETS] + dirRow * 64;
      for (let y = 0; y < 64; y++)
        for (let x = 0; x < 64; x++) {
          const i = (y * 64 + x) * 4;
          if (cell.data[i + 3] === 0) continue;
          const px = [...cell.data.subarray(i, i + 4)];
          setPx(groups[group], frame * 64 + x, gy + y, px);
          setPx(standard, frame * 64 + x, sy + y, px); // drawn in call order, like the renderer
        }
    },
  };
}

/** Draw a frame of an action from the atlas (no transforms), like a game would. */
function composeFrame(
  image: Rgba,
  pieces: Record<string, ExportedPiece>,
  layers: { p: string }[],
): Rgba {
  const cell = makeRgba(64, 64);
  for (const { p } of layers) {
    const piece = pieces[p];
    const [rx, ry, w, h] = piece.rect;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const s = ((ry + y) * image.width + rx + x) * 4;
        if (image.data[s + 3] === 0) continue;
        setPx(cell, piece.at[0] + x, piece.at[1] + y, [
          ...image.data.subarray(s, s + 4),
        ]);
      }
  }
  return cell;
}

const RED = [200, 30, 30, 255];
const BLUE = [30, 30, 200, 255];
const SKIN = [230, 180, 150, 255];

test("buildAtlas stores a head that only bobs once and rebuilds every frame exactly", () => {
  const input = atlasInput();
  for (let f = 0; f < 9; f++) {
    input.draw("body", "walk", 2, f, (c) => {
      fillRect(c, 24, 30, 40, 60, BLUE);
      fillRect(c, 20 + (f % 3), 34, 22 + (f % 3), 44, SKIN); // a swinging arm
    });
    input.draw("head", "walk", 2, f, (c) =>
      fillRect(c, 26, 12 + (f % 2), 38, 30 + (f % 2), RED),
    );
  }
  const atlas = buildAtlas(input);
  assert.equal(atlas.stats.frames, 9);
  assert.equal(atlas.stats.whole, 0);
  assert.equal(atlas.stats.images, 4); // 1 head + 3 bodies
  const walk = atlas.actions.walk;
  assert.equal(walk.label, "Walk");
  assert.equal(walk.loop, true);
  assert.equal(walk.directions.down.length, 8);
  assert.equal(walk.directions.down[0].t, STANDARD_FRAME_MS);
  assert.deepEqual(walk.directions.down[0].layers, [
    { p: "walk_down_1.body" },
    { p: "walk_down_1.head" },
  ]);
  assert.deepEqual(
    atlas.pieces["walk_down_1.head"].rect,
    atlas.pieces["walk_down_2.head"].rect,
  );
  assert.notDeepEqual(
    atlas.pieces["walk_down_1.head"].at,
    atlas.pieces["walk_down_2.head"].at,
  );
  assert.deepEqual(atlas.order, ["walk"]);
  // the standing frame (not in the walk cycle) is still exported
  assert.deepEqual(atlas.frames.walk_down_0, [
    "walk_down_0.body",
    "walk_down_0.head",
  ]);
  for (let f = 1; f <= 8; f++) {
    const rebuilt = composeFrame(
      atlas.image,
      atlas.pieces,
      walk.directions.down[f - 1].layers,
    );
    assert.deepEqual(
      rebuilt.data,
      extractCell(input.standard, f * 64, WALK_DOWN_Y).data,
      `walk_down_${f}`,
    );
  }
});

test("buildAtlas reuses the legs cut for an extended action and expands frame layers", () => {
  const input = atlasInput();
  input.draw("body", "run", 2, 0, (c) => {
    fillRect(c, 26, 44, 38, 62, BLUE); // legs
    fillRect(c, 24, 28, 40, 44, RED); // torso
    fillRect(c, 22, 40, 26, 50, SKIN); // arm over the legs
  });
  // the legs piece as the extended actions cut it: arm removed, hole filled
  const legs = makeRgba(12, 18);
  fillRect(legs, 0, 0, 12, 18, BLUE);
  input.regionImage = legs;
  input.regionPieces = {
    "run_down_0.lower": { rect: [0, 0, 12, 18], at: [26, 44], pivot: [6, 9] },
  };
  input.framePieces = {
    run_down_0: { rect: [0, 2560, 64, 64], at: [0, 0], pivot: [32, 62] },
  };
  const frame = {
    t: 100,
    layers: [
      { p: "run_down_0", r: 90, y: -3 },
      { p: "run_down_0.lower", x: 1 },
      { p: "gone" },
    ],
  };
  input.extendedActions = [
    {
      id: "fall",
      action: {
        label: "Fall",
        loop: false,
        directions: {
          up: [frame],
          left: [frame],
          down: [frame],
          right: [frame],
        },
      },
    },
  ];
  const atlas = buildAtlas(input);
  assert.deepEqual(atlas.order, ["fall", "run"]);
  const run0 = atlas.actions.run.directions.down[0].layers.map((l) => l.p);
  assert.deepEqual(run0, ["run_down_0.lower", "run_down_0.upper"]);
  const rebuilt = composeFrame(
    atlas.image,
    atlas.pieces,
    atlas.actions.run.directions.down[0].layers,
  );
  assert.deepEqual(
    rebuilt.data,
    extractCell(input.standard, 0, RUN_DOWN_Y).data,
  );
  // the extended action: whole-frame layer → one layer per part, same transform;
  // those parts turn around the frame's pivot, so the legs get a variant (same drawing)
  const fall = atlas.actions.fall.directions.down[0].layers;
  assert.deepEqual(fall, [
    { p: "run_down_0.lower#2", r: 90, y: -3 },
    { p: "run_down_0.upper", r: 90, y: -3 },
    { p: "run_down_0.lower", x: 1 },
  ]);
  for (const name of ["run_down_0.lower#2", "run_down_0.upper"]) {
    const piece = atlas.pieces[name];
    assert.deepEqual(
      [piece.at[0] + piece.pivot[0], piece.at[1] + piece.pivot[1]],
      [32, 62],
    );
  }
  assert.deepEqual(
    atlas.pieces["run_down_0.lower#2"].rect,
    atlas.pieces["run_down_0.lower"].rect,
  );
  assert.equal(atlas.stats.images, 2);
});

test("buildAtlas keeps stray pixels in a rest layer and stores unbuildable frames whole", () => {
  const input = atlasInput();
  input.draw("body", "walk", 2, 1, (c) => fillRect(c, 24, 30, 40, 60, BLUE));
  setPx(input.standard, 64 + 10, WALK_DOWN_Y + 10, [1, 2, 3, 255]); // a weapon pixel: no group
  input.draw("body", "walk", 2, 2, (c) => fillRect(c, 24, 30, 40, 60, BLUE));
  setPx(input.standard, 128 + 30, WALK_DOWN_Y + 40, [9, 9, 9, 100]); // translucent over the body
  const atlas = buildAtlas(input);
  const layers = (f: number) =>
    atlas.actions.walk.directions.down[f - 1].layers.map((l) => l.p);
  assert.deepEqual(layers(1), ["walk_down_1.body", "walk_down_1.rest"]);
  assert.deepEqual(layers(2), ["walk_down_2"]);
  assert.equal(atlas.stats.whole, 1);
  for (const f of [1, 2]) {
    const rebuilt = composeFrame(
      atlas.image,
      atlas.pieces,
      atlas.actions.walk.directions.down[f - 1].layers,
    );
    assert.deepEqual(
      rebuilt.data,
      extractCell(input.standard, f * 64, WALK_DOWN_Y).data,
    );
  }
});
