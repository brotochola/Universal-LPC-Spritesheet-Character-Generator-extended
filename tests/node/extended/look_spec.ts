import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildPiece,
  makeRgba,
  type Rgba,
  type SourceCell,
} from "../../../sources/extended/pixels.ts";
import { ANIMATION_CONFIGS } from "../../../sources/state/constants.ts";
import {
  EXTENDED_DIRECTIONS,
  type ExtendedDefinition,
  type ExtendedDirection,
  type ExtendedLayer,
  type PieceRecipe,
} from "../../../sources/extended/format.ts";

const DIR = fileURLToPath(
  new URL("../../../sources/extended/definitions/", import.meta.url),
);
const look = JSON.parse(
  fs.readFileSync(`${DIR}look.json`, "utf8"),
) as ExtendedDefinition;

const ANIMS = ["walk", "run", "idle"] as const;
const LABELS = { walk: "Walk", run: "Run", idle: "Idle" };
const OPPOSITE: Record<ExtendedDirection, ExtendedDirection> = {
  up: "down",
  down: "up",
  left: "right",
  right: "left",
};
/** The head drawn when the target is behind: over the right shoulder. */
const OVER_SHOULDER: Record<ExtendedDirection, ExtendedDirection> = {
  down: "left",
  up: "right",
  left: "right",
  right: "left",
};

/** Source frames of LPC's own animation, in the order the preview plays them. */
function lpcFrames(anim: (typeof ANIMS)[number]): number[] {
  return [...new Set(ANIMATION_CONFIGS[anim].cycle)];
}

/** The row the first `erase` rect of a split piece starts (1) or ends (3) at. */
function neckRow(recipe: PieceRecipe, edge: 1 | 3): number {
  assert.ok(recipe.erase?.length);
  return recipe.erase![0][edge];
}

test("look: 12 actions, no baked rows, no new art", () => {
  assert.equal(look.id, "look");
  assert.deepEqual(look.props, { image: "", pieces: {}, credits: [] });
  assert.deepEqual(
    look.actions,
    ANIMS.flatMap((anim) =>
      EXTENDED_DIRECTIONS.map((t) => ({
        id: `${anim}_look_${t}`,
        label: `${LABELS[anim]}, looking ${t}`,
        bake: false,
      })),
    ),
  );
  assert.deepEqual(Object.keys(look.bodyTypes), ["male", "female"]);
});

test("look: the frames of LPC's walk, run and idle, every piece defined", () => {
  for (const [bt, { pieces, actions }] of Object.entries(look.bodyTypes)) {
    const used = new Set<string>();
    for (const anim of ANIMS) {
      const frames = lpcFrames(anim);
      for (const t of EXTENDED_DIRECTIONS) {
        const action = actions[`${anim}_look_${t}`];
        assert.equal(action.loop, true);
        assert.equal(action.label, `${LABELS[anim]}, looking ${t}`);
        assert.deepEqual(Object.keys(action.directions), EXTENDED_DIRECTIONS);
        for (const d of EXTENDED_DIRECTIONS) {
          const seq = action.directions[d];
          assert.equal(seq.length, frames.length, `${bt} ${anim} ${t} ${d}`);
          seq.forEach((frame, i) => {
            assert.ok(frame.t > 0);
            for (const layer of frame.layers) {
              const recipe = pieces[layer.p];
              assert.ok(recipe, `${bt} ${layer.p}`);
              used.add(layer.p);
              // cut from the same frame index of the same animation, never turned
              assert.equal(recipe.anim, anim, layer.p);
              assert.equal(recipe.frame, frames[i], layer.p);
              assert.equal(layer.r, undefined);
              assert.equal(layer.sx, undefined);
              assert.equal(layer.sy, undefined);
            }
          });
        }
      }
    }
    // no stray pieces, every name new to this definition and of a group kind
    assert.deepEqual([...used].sort(), Object.keys(pieces).sort());
    for (const [name, recipe] of Object.entries(pieces)) {
      assert.equal(
        name.startsWith(`${recipe.anim}_${recipe.dir}_${recipe.frame}.look-`),
        true,
        name,
      );
      assert.ok(
        ["head", "headback", "body", "gear", "gearback"].includes(recipe.kind),
        `${name}: ${recipe.kind}`,
      );
    }
  }
  // the idle holds the look, then breathes (LPC's idle frame 1)
  const idle = look.bodyTypes.male.actions.idle_look_left.directions.down;
  assert.ok(idle[0].t > idle[1].t);
  // walk and run keep LPC's 8 fps
  for (const anim of ["walk", "run"]) {
    const seq = look.bodyTypes.male.actions[`${anim}_look_up`].directions.left;
    assert.ok(seq.every((f) => f.t === 125));
  }
});

test("look: no piece name is shared with another definition", () => {
  const names = new Set(
    Object.values(look.bodyTypes).flatMap((b) => Object.keys(b.pieces)),
  );
  for (const file of fs.readdirSync(DIR)) {
    if (!file.endsWith(".json") || file === "look.json") continue;
    const other = JSON.parse(
      fs.readFileSync(`${DIR}${file}`, "utf8"),
    ) as ExtendedDefinition;
    for (const b of Object.values(other.bodyTypes)) {
      for (const name of Object.keys(b.pieces)) {
        assert.equal(names.has(name), false, `${file}: ${name}`);
      }
    }
  }
});

test("look: the body of the moving direction, the head of the target cut at the neck", () => {
  for (const [bt, { pieces, actions }] of Object.entries(look.bodyTypes)) {
    for (const anim of ANIMS) {
      for (const t of EXTENDED_DIRECTIONS) {
        for (const d of EXTENDED_DIRECTIONS) {
          for (const frame of actions[`${anim}_look_${t}`].directions[d]) {
            const kinds = frame.layers.map((l) => {
              const name = l.p.split(".look-")[1];
              return name.replace(/-(to|from)\d+(-back\d+)?$/, "");
            });
            const dirOf = (l: ExtendedLayer) => pieces[l.p].dir;
            if (t === d) {
              // the plain animation: the groups of one frame, in LPC's order
              assert.deepEqual(kinds, [
                "headback",
                "gearback",
                "body",
                "gear",
                "head",
              ]);
              for (const l of frame.layers) {
                assert.equal(dirOf(l), d);
                assert.equal(l.x ?? 0, 0);
                assert.equal(l.y ?? 0, 0);
              }
              continue;
            }
            assert.deepEqual(kinds, [
              "headback",
              "hangback",
              "gearback",
              "body",
              "gear",
              "head",
              "hang",
            ]);
            const head = t === OPPOSITE[d] ? OVER_SHOULDER[d] : t;
            const [headback, hangback, , , , headLayer, hang] = frame.layers;
            for (const l of [headback, headLayer]) {
              assert.equal(dirOf(l), head, `${bt} ${anim} ${t} ${d}`);
            }
            // from behind, the hair hanging down the back moves towards the back
            // of a side head (left of a head facing right, right of one facing left)
            const hx =
              d === "up" && (head === "left" || head === "right")
                ? (anim === "run" ? 3 : 2) * (head === "left" ? 1 : -1)
                : 0;
            for (const l of frame.layers.slice(1, 5).concat(hang)) {
              assert.equal(dirOf(l), d, `${bt} ${anim} ${t} ${d} ${l.p}`);
              const hangs = l === hangback || l === hang;
              assert.equal(
                l.x ?? 0,
                hangs ? hx : 0,
                `${bt} ${anim} ${t} ${d} ${l.p}`,
              );
              assert.equal(l.y ?? 0, 0);
            }
            // head and back hair move together; the head ends where the
            // hanging hair of the body begins: one neck row in the cell
            assert.deepEqual(
              [headback.x, headback.y],
              [headLayer.x, headLayer.y],
            );
            const neck = neckRow(pieces[hang.p], 3);
            assert.equal(neckRow(pieces[hangback.p], 3), neck);
            for (const l of [headback, headLayer]) {
              assert.equal(neckRow(pieces[l.p], 1) + (l.y ?? 0), neck, l.p);
              assert.deepEqual(pieces[l.p].erase, [
                [0, neck - (l.y ?? 0), 64, 64],
              ]);
            }
            const [hangAbove, front] = pieces[hang.p].erase!;
            assert.deepEqual(hangAbove, [0, 0, 64, neck]);
            if (d === "up" || d === "down") {
              assert.equal(front, undefined);
            } else {
              // seen from the side, the strands in front of the face are dropped
              const cut = Number(hang.p.split("-back")[1]);
              assert.deepEqual(
                front,
                d === "left" ? [0, neck, cut, 64] : [cut, neck, 64, 64],
              );
              assert.ok(
                d === "left" ? cut > 20 && cut < 32 : cut > 32 && cut < 44,
              );
            }
          }
        }
      }
    }
  }
});

test("look: the turned head follows the body's bob, frame by frame", () => {
  for (const bt of ["male", "female"]) {
    const { actions } = look.bodyTypes[bt];
    const headY = (id: string, d: ExtendedDirection) =>
      actions[id].directions[d].map((f) => f.layers[0].y ?? 0);
    const headX = (id: string, d: ExtendedDirection) =>
      actions[id].directions[d].map((f) => f.layers[0].x ?? 0);
    // the side walk dips on frames 1 and 5, the front walk on 3 and 7: a front
    // head on a side walker goes down on 1 and 5 and up on 3 and 7
    assert.deepEqual(
      headY("walk_look_down", "left"),
      [1, 0, -1, 0, 1, 0, -1, 0],
    );
    assert.deepEqual(
      headY("walk_look_left", "down"),
      [-1, 0, 1, 0, -1, 0, 1, 0],
    );
    // a side head turned on a front or back walker stays put
    assert.deepEqual(headX("walk_look_left", "down"), Array(8).fill(0));
    assert.deepEqual(headX("walk_look_right", "up"), Array(8).fill(0));
    // running, the side heads lean 2 px forward: on a front runner the lean
    // goes, on a side runner the front head takes the body's lean
    assert.deepEqual(headX("run_look_left", "down"), Array(8).fill(2));
    assert.deepEqual(headX("run_look_down", "left"), Array(8).fill(-2));
    // the runs bob together: only the back head is drawn a row higher
    assert.deepEqual(headY("run_look_up", "down"), Array(8).fill(1));
    // from behind the runner hunches its shoulders: a side head goes 2 px up
    // more (its lean, 1 px, goes too), so it does not sink into them
    assert.deepEqual(headY("run_look_left", "up"), Array(8).fill(-3));
    assert.deepEqual(headY("run_look_down", "up"), Array(8).fill(-2));
  }
});

test("look: behind the character the head looks back over the shoulder", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = look.bodyTypes[bt];
    for (const anim of ANIMS) {
      for (const d of EXTENDED_DIRECTIONS) {
        const t = OPPOSITE[d];
        const behind = actions[`${anim}_look_${t}`].directions[d];
        const aside = actions[`${anim}_look_${OVER_SHOULDER[d]}`].directions[d];
        behind.forEach((frame, i) => {
          const head = frame.layers[0];
          assert.equal(pieces[head.p].dir, OVER_SHOULDER[d]);
          if (d === "left" || d === "right") return;
          // up / down walkers: the same side head as a look aside, a pixel
          // towards that shoulder and the chin a row lower, on the shoulder
          const side = aside[i].layers[0];
          assert.equal(pieces[side.p].dir, pieces[head.p].dir);
          assert.equal((head.y ?? 0) - (side.y ?? 0), 1, `${anim} ${d}`);
          assert.equal((head.x ?? 0) - (side.x ?? 0), d === "down" ? -1 : 1);
        });
      }
    }
  }
});

test("erase on a group piece drops everything inside the rects", () => {
  const solid = (): Rgba => {
    const img = makeRgba(64, 64);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255;
    return img;
  };
  const cell: SourceCell = {
    body: makeRgba(64, 64),
    head: solid(),
    headBack: solid(),
    gear: solid(),
    gearBack: solid(),
    hair: solid(),
    face: solid(),
    arm: new Uint8Array(64 * 64),
  };
  const alpha = (img: Rgba, x: number, y: number) =>
    img.data[(y * 64 + x) * 4 + 3];
  for (const kind of [
    "head",
    "headback",
    "gear",
    "gearback",
    "hair",
    "face",
  ] as const) {
    const recipe = { kind, anim: "walk", dir: "down", frame: 1 } as const;
    const above = buildPiece({ ...recipe, erase: [[0, 36, 64, 64]] }, cell);
    assert.equal(alpha(above, 30, 35), 255, kind);
    assert.equal(alpha(above, 30, 36), 0, kind);
    const below = buildPiece({ ...recipe, erase: [[0, 0, 64, 36]] }, cell);
    assert.equal(alpha(below, 30, 35), 0, kind);
    assert.equal(alpha(below, 30, 36), 255, kind);
    assert.equal(alpha(buildPiece(recipe, cell), 30, 0), 255, kind);
  }
  // a part sheet that was not drawn: an empty piece, erase or not
  const bare = { ...cell, hair: undefined };
  const hair = buildPiece(
    { kind: "hair", anim: "walk", dir: "down", frame: 1, erase: [] },
    bare,
  );
  assert.equal(alpha(hair, 30, 30), 0);
});
