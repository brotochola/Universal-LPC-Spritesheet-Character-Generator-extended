import { test } from "node:test";
import assert from "node:assert/strict";
import {
  preRotateActions,
  type RestingPiece,
} from "../../../sources/extended/prerotate.ts";
import { rotSprite, rotateNearest } from "../../../sources/extended/rotate.ts";
import {
  APP_DEFAULT_ROTATION,
  availableRotationMethods,
  ROTATION_LABELS,
  usableRotation,
} from "../../../sources/extended/rotators.ts";
import type {
  ExtendedAction,
  ExtendedFrame,
  ExtendedLayer,
} from "../../../sources/extended/format.ts";
import { makeRgba, type Rgba } from "../../../sources/extended/pixels.ts";

const OUTLINE = [20, 16, 24, 255];
const SKIN = [240, 200, 170, 255];
const SHIRT = [40, 90, 200, 255];

function art(rows: string[]): Rgba {
  const img = makeRgba(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c =
        ch === "#" ? OUTLINE : ch === "s" ? SKIN : ch === "b" ? SHIRT : null;
      if (c) img.data.set(c, (y * img.width + x) * 4);
    }),
  );
  return img;
}

// a head over a body, both turning around the feet (cell point 8, 20)
const HEAD: RestingPiece = {
  image: art([".####.", "#ssss#", "#ssss#", ".####."]),
  at: [5, 2],
  pivot: [3, 18],
};
const BODY: RestingPiece = {
  image: art([
    ".######.",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    "#bbbbbb#",
    ".######.",
  ]),
  at: [4, 6],
  pivot: [4, 14],
};

function action(frames: ExtendedLayer[][]): ExtendedAction {
  const f = (): ExtendedFrame[] => frames.map((layers) => ({ t: 100, layers }));
  return {
    label: "Fall",
    loop: false,
    directions: { up: f(), left: f(), down: f(), right: f() },
  };
}

function setup() {
  const store: Record<string, RestingPiece> = { head: HEAD, body: BODY };
  const added: string[] = [];
  const get = (name: string) => store[name] ?? null;
  const add = (base: string, piece: RestingPiece) => {
    store[base] = piece;
    added.push(base);
    return base;
  };
  return { store, added, get, add };
}

/** Draw a frame's layers (no turn or mirror allowed) into a 40x40 cell. */
function drawFlat(
  layers: readonly ExtendedLayer[],
  store: Record<string, RestingPiece>,
): Rgba {
  const out = makeRgba(40, 40);
  for (const l of layers) {
    assert.equal(l.r, undefined);
    assert.equal(l.sx, undefined);
    const p = store[l.p];
    for (let y = 0; y < p.image.height; y++)
      for (let x = 0; x < p.image.width; x++) {
        const s = (y * p.image.width + x) * 4;
        if (p.image.data[s + 3] === 0) continue;
        const cx = p.at[0] + (l.x ?? 0) + x + 10;
        const cy = p.at[1] + (l.y ?? 0) + y + 10;
        out.data.set(p.image.data.subarray(s, s + 4), (cy * 40 + cx) * 4);
      }
  }
  return out;
}

test("rotators: the app offers nearest plus every baker, RotSprite by default", () => {
  const methods = availableRotationMethods();
  assert.deepEqual(methods, ["nearest", "bilinear", "rotsprite", "cleanedge"]);
  assert.equal(APP_DEFAULT_ROTATION, "rotsprite");
  assert.equal(usableRotation("bilinear"), "bilinear");
  assert.equal(usableRotation("photoshop"), "rotsprite");
  for (const m of methods) assert.ok(ROTATION_LABELS[m].length > 0);
});

test("turned layers become pre-turned pieces; the rest stays", () => {
  const { store, added, get, add } = setup();
  const actions = {
    fall: action([
      [{ p: "body" }, { p: "head" }],
      [
        { p: "body", r: 30, y: -2 },
        { p: "head", r: 30, y: -2 },
      ],
      [
        { p: "body", r: 90 },
        { p: "head", r: 90 },
      ],
    ]),
  };
  const groups = preRotateActions(actions, ["fall"], get, add, rotSprite, "rs");
  // one group (body + head at 30°), turned once for the four directions
  assert.equal(groups, 1);
  assert.deepEqual(added, ["body@rs30", "head@rs30"]);
  const right = actions.fall.directions.right;
  assert.deepEqual(right[0].layers, [{ p: "body" }, { p: "head" }]);
  assert.deepEqual(right[1].layers, [
    { p: "body@rs30", y: -2 },
    { p: "head@rs30", y: -2 },
  ]);
  // quarter turns are exact already: left alone
  assert.deepEqual(right[2].layers, [
    { p: "body", r: 90 },
    { p: "head", r: 90 },
  ]);
  // the pivot stays where it was in the cell
  for (const name of added) {
    const p = store[name];
    assert.deepEqual([p.at[0] + p.pivot[0], p.at[1] + p.pivot[1]], [8, 20]);
  }
});

test("the parts turn as one image: together they draw the turned whole", () => {
  const { store, get, add } = setup();
  const actions = {
    fall: action([
      [
        { p: "body", r: 45 },
        { p: "head", r: 45 },
      ],
    ]),
  };
  preRotateActions(actions, ["fall"], get, add, rotSprite, "rs");
  const drawn = drawFlat(actions.fall.directions.down[0].layers, store);
  // the whole frame (body then head) turned in one go
  // the union of both pieces: x 4..12, y 2..21 of the cell
  const whole = makeRgba(8, 19);
  for (const p of [BODY, HEAD])
    for (let y = 0; y < p.image.height; y++)
      for (let x = 0; x < p.image.width; x++) {
        const s = (y * p.image.width + x) * 4;
        if (p.image.data[s + 3] === 0) continue;
        whole.data.set(
          p.image.data.subarray(s, s + 4),
          ((p.at[1] - 2 + y) * 8 + p.at[0] - 4 + x) * 4,
        );
      }
  const turned = rotSprite(whole, 45, [4, 18]);
  const expected = makeRgba(40, 40);
  for (let y = 0; y < turned.image.height; y++)
    for (let x = 0; x < turned.image.width; x++) {
      const s = (y * turned.image.width + x) * 4;
      const cx = 8 - turned.pivot[0] + x + 10;
      const cy = 20 - turned.pivot[1] + y + 10;
      expected.data.set(
        turned.image.data.subarray(s, s + 4),
        (cy * 40 + cx) * 4,
      );
    }
  assert.deepEqual([...drawn.data], [...expected.data]);
});

test("mirrored layers are mirrored before turning, like a canvas", () => {
  const { store, get, add } = setup();
  const actions = { fall: action([[{ p: "body", r: 30, sx: -1 }]]) };
  preRotateActions(actions, ["fall"], get, add, rotateNearest, "nn");
  const [layer] = actions.fall.directions.left[0].layers;
  assert.deepEqual(layer, { p: "body@nn30x" });
  // nearest + mirror: the left outline column ends up on the right side
  const p = store["body@nn30x"];
  assert.ok(p.image.width > BODY.image.width);
  assert.deepEqual([p.at[0] + p.pivot[0], p.at[1] + p.pivot[1]], [8, 20]);
});

test("pieces that are not known or scaled are left to the reader", () => {
  const { get, add, added } = setup();
  const actions = {
    fall: action([
      [
        { p: "gun", r: 30 },
        { p: "body", r: 30, sx: 0.5 },
      ],
    ]),
  };
  assert.equal(
    preRotateActions(actions, ["fall", "missing"], get, add, rotSprite, "rs"),
    0,
  );
  assert.deepEqual(added, []);
});
