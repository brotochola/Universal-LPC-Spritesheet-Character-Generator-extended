import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type {
  ExtendedDefinition,
  ExtendedFrame,
  ExtendedLayer,
} from "../../../sources/extended/format.ts";

const DEFINITIONS = new URL(
  "../../../sources/extended/definitions/",
  import.meta.url,
);
const load = (name: string): ExtendedDefinition =>
  JSON.parse(
    readFileSync(new URL(name, DEFINITIONS), "utf8"),
  ) as ExtendedDefinition;
const def = load("carry_panic.json");

const DIRS = ["up", "left", "down", "right"] as const;
const IDS = ["bag_walk", "bag_idle", "panic_run", "cower", "hurt_walk"];
const FRAMES: Record<string, number> = {
  bag_walk: 8,
  bag_idle: 4,
  panic_run: 8,
  cower: 9,
  hurt_walk: 8,
};
const BAG = new Set(
  ["side", "front"].flatMap((v) =>
    ["", "_l", "_r"].map((s) => `shopping_bag_${v}${s}`),
  ),
);

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(url: URL): [number, number] {
  const bytes = readFileSync(url);
  assert.equal(bytes.toString("latin1", 12, 16), "IHDR");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const frames = (bt: string, id: string, d: string): ExtendedFrame[] =>
  def.bodyTypes[bt].actions[id].directions[d as (typeof DIRS)[number]];

test("carry_panic: five looping actions, labelled, no baked rows", () => {
  assert.equal(def.id, "carry_panic");
  assert.equal(def.generatedBy, "tools/extended/build_carry_panic.py");
  assert.deepEqual(def.actions, [
    { id: "bag_walk", label: "Carrying a bag", bake: false },
    { id: "bag_idle", label: "Standing with a bag", bake: false },
    { id: "panic_run", label: "Running in panic", bake: false },
    { id: "cower", label: "Cowering", bake: false },
    { id: "hurt_walk", label: "Wounded walk", bake: false },
  ]);
  assert.deepEqual(Object.keys(def.bodyTypes).sort(), ["female", "male"]);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(def.maskReference, load("shotgun.json").maskReference);
});

test("carry_panic: the bag is inside its PNG and credited", () => {
  assert.equal(def.props.image, "extended/carry_panic.png");
  const [w, h] = pngSize(
    new URL(`../../../spritesheets/${def.props.image}`, import.meta.url),
  );
  assert.deepEqual(Object.keys(def.props.pieces).sort(), [...BAG].sort());
  for (const [name, { rect, pivot }] of Object.entries(def.props.pieces)) {
    const [x, y, rw, rh] = rect;
    assert.ok(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h, name);
    // the handles' top (the pivot) in the top rows: the leek and the baguette stick up
    // beside the fist
    if (name.startsWith("shopping_bag_side")) assert.ok(rw >= 10, name);
    assert.ok(pivot[1] <= 2 && rh <= 10, name);
  }
  assert.equal(def.props.credits.length, 1);
  const [credit] = def.props.credits;
  assert.equal(credit.file, "extended/carry_panic");
  assert.deepEqual(credit.authors, ["brotochola"]);
  assert.deepEqual(credit.licenses, ["CC-BY-SA 3.0", "GPL 3.0"]);
  assert.ok(credit.urls[0].includes("Character-Generator-extended"));
  assert.match(credit.notes, /extended actions/);
});

test("carry_panic: every layer draws a known piece, 4 directions, no recipe left over", () => {
  for (const [bt, { pieces, actions }] of Object.entries(def.bodyTypes)) {
    assert.deepEqual(Object.keys(actions), IDS);
    const used = new Set<string>();
    for (const id of IDS) {
      assert.equal(actions[id].loop, true, `${bt} ${id}`);
      assert.deepEqual(Object.keys(actions[id].directions), [...DIRS]);
      for (const d of DIRS) {
        const seq = frames(bt, id, d);
        assert.equal(seq.length, FRAMES[id], `${bt} ${id} ${d}`);
        for (const f of seq) {
          assert.ok(f.t > 0);
          for (const l of f.layers) {
            assert.ok(
              pieces[l.p] || def.props.pieces[l.p],
              `${bt} ${id} ${d}: ${l.p}`,
            );
            if (pieces[l.p]) used.add(l.p);
          }
        }
      }
    }
    assert.deepEqual(Object.keys(pieces).sort(), [...used].sort());
  }
});

test("carry_panic: cut pieces have their own names, frames share the others' recipes", () => {
  const others = readdirSync(DEFINITIONS)
    .filter((f) => f.endsWith(".json") && f !== "carry_panic.json")
    .map(load);
  for (const [bt, { pieces }] of Object.entries(def.bodyTypes)) {
    for (const [name, recipe] of Object.entries(pieces)) {
      if (recipe.kind === "frame") {
        assert.ok(!name.includes("."), name);
        for (const other of others) {
          const theirs = other.bodyTypes[bt]?.pieces[name];
          if (theirs) assert.deepEqual(recipe, theirs, `${name} (${other.id})`);
        }
        continue;
      }
      assert.match(name, /^[a-z0-9_]+\.(bag|panic|wound)-[a-z]+$/, name);
      const single = recipe.anim === "hurt" || recipe.anim === "climb";
      const frame = single
        ? `${recipe.anim}_${recipe.frame}`
        : `${recipe.anim}_${recipe.dir}_${recipe.frame}`;
      assert.ok(name.startsWith(`${frame}.`), name);
      for (const other of others)
        assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
    }
  }
  for (const other of others)
    for (const name of BAG)
      assert.equal(other.props.pieces[name], undefined, `${other.id} ${name}`);
});

test("carry_panic: one bag in every frame, held in the right hand", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    const { pieces } = def.bodyTypes[bt];
    for (const id of ["bag_walk", "bag_idle"]) {
      for (const d of DIRS) {
        for (const [i, f] of frames(bt, id, d).entries()) {
          const at = f.layers.findIndex((l) => BAG.has(l.p));
          const bags = f.layers.filter((l) => BAG.has(l.p));
          assert.equal(bags.length, 1, `${bt} ${id} ${d} ${i}`);
          // the broad side seen from the side (mirrored facing left), the gusset from the
          // front and back; still or swung a pixel under the handles
          const side = d === "left" || d === "right";
          assert.ok(
            bags[0].p.startsWith(
              side ? "shopping_bag_side" : "shopping_bag_front",
            ),
            bags[0].p,
          );
          assert.equal(bags[0].sx ?? 1, d === "left" ? -1 : 1);
          if (d === "left") {
            // the right hand is the far one: the bag goes behind the body
            assert.ok(at <= 2, `${bt} ${id} left ${i}: bag behind`);
            assert.ok(!f.layers.some((l) => l.p.endsWith(".bag-fist")));
          } else {
            // the fist is drawn again over the handles
            const fist = f.layers.findIndex((l) => l.p.endsWith(".bag-fist"));
            assert.ok(fist > at, `${bt} ${id} ${d} ${i}: fist over the bag`);
            assert.equal(pieces[f.layers[fist].p].kind, "arms");
          }
        }
      }
    }
  }
});

test("carry_panic: the bag walk is LPC's walk, the arm with the bag still", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    const { pieces } = def.bodyTypes[bt];
    for (const d of DIRS) {
      const seq = frames(bt, "bag_walk", d);
      seq.forEach((f, i) => assert.equal(f.t, 125, `${d} ${i}`));
      // the bag hangs from the same standing fist in every frame: the handles stay in it
      // (only bobbing with the walk), the bag swings under them on 4 frames
      const bags = seq.map((f) => f.layers.find((l) => BAG.has(l.p))!);
      assert.equal(new Set(bags.map((l) => l.x ?? 0)).size, 1, `${bt} ${d}`);
      const swung = bags.filter((l) => /_[lr]$/.test(l.p));
      assert.equal(swung.length, 4, `${bt} ${d} sway`);
      if (d === "left") continue;
      const fist = seq[0].layers.find((l) => l.p.endsWith(".bag-fist"))!;
      assert.deepEqual(
        [pieces[fist.p].anim, pieces[fist.p].frame],
        ["walk", 0],
        `${bt} ${d}`,
      );
    }
  }
});

test("carry_panic: the panic run is on the run's legs under raised arms", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    const { pieces } = def.bodyTypes[bt];
    for (const d of DIRS) {
      const seq = frames(bt, "panic_run", d);
      const poses = new Set<number>();
      seq.forEach((f, i) => {
        const legs = f.layers.find((l) => l.p.endsWith(".panic-lower"))!;
        assert.deepEqual(
          [pieces[legs.p].anim, pieces[legs.p].frame],
          ["run", i],
        );
        if (d === "left" || d === "right") {
          // spellcast 5's upper body (the far arm left out); the near arm waves high, up
          // and back as drawn or turned forward over the head
          const torso = f.layers.find((l) => l.p.endsWith(".panic-runtorso"))!;
          assert.deepEqual(
            [pieces[torso.p].anim, pieces[torso.p].frame],
            ["spellcast", 5],
          );
          const arm = f.layers.find((l) =>
            /\.panic-(left|right)arm/.test(l.p),
          )!;
          poses.add(Math.abs(arm.r ?? 0));
          return;
        }
        // from the front and the back both hands are simply raised and still: the hands-up
        // upper body (spellcast 5) as drawn, nothing turned
        const upper = f.layers.find((l) => l.p.endsWith(".panic-upper"))!;
        assert.deepEqual(
          [pieces[upper.p].anim, pieces[upper.p].frame],
          ["spellcast", 5],
        );
        assert.ok(
          f.layers.every((l) => !l.r),
          `${bt} ${d} ${i}`,
        );
      });
      if (d === "left" || d === "right")
        assert.deepEqual(
          [...poses].sort((a, b) => a - b),
          [0, 20],
        );
      // no frame rises more than 2 px above the one before
      const top = seq.map(
        (f) => f.layers.find((l) => l.p.endsWith(".panic-head"))!.y ?? 0,
      );
      for (let i = 0; i < 8; i++)
        assert.ok(top[(i + 7) % 8] - top[i] <= 2, `${bt} ${d} ${top}`);
    }
  }
});

test("carry_panic: cowering drops onto the knees, then trembles a pixel", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    for (const d of DIRS) {
      const seq = frames(bt, "cower", d);
      assert.deepEqual(seq[0].events, ["cower"]);
      const hold = seq.findIndex((f) => f.events?.includes("hold"));
      assert.equal(hold, 3, `${bt} ${d}`);
      // the way down plays once, the tremble loops
      assert.equal(def.bodyTypes[bt].actions.cower.loopFrom, hold);
      const torso = (f: ExtendedFrame): ExtendedLayer =>
        f.layers.find((l) => l.p.endsWith(".panic-torso"))!;
      // standing, crouching, then on the knees; the head sinks between the shoulders there
      const y = seq.map((f) => torso(f).y ?? 0);
      assert.ok(
        y[0] < y[1] && y[1] < y[2] && y[hold] === y[2],
        `${bt} ${d}: ${y}`,
      );
      assert.ok(y[2] - y[1] >= 2, `${bt} ${d}: ${y}`);
      const head = (f: ExtendedFrame): number =>
        f.layers.find((l) => /\.panic-(head|headk|crown)$/.test(l.p))!.y ?? 0;
      assert.ok(head(seq[hold]) > head(seq[2]), `${bt} ${d}: head`);
      // the held loop: the upper body shifts 1 px aside and back, the legs stay
      const xs = seq.slice(hold).map((f) => torso(f).x ?? 0);
      assert.deepEqual([...new Set(xs)].sort(), [0, 1], `${bt} ${d}`);
      // the hands over the head: the raised arms turned a quarter turn (exact, so their
      // outlines stay whole), drawn over the head
      const turnedArms = seq[hold].layers.filter(
        (l) => /armtop$/.test(l.p) && Math.abs(l.r ?? 0) === 90,
      );
      assert.equal(turnedArms.length, d === "left" || d === "right" ? 1 : 2);
      const last = seq[hold].layers.findIndex((l) =>
        /\.panic-(head|headk|crown)$/.test(l.p),
      );
      for (const l of turnedArms)
        assert.ok(seq[hold].layers.indexOf(l) > last, `${bt} ${d}`);
      // only quarter turns (exact): the hunch is pixel shifts, so the outlines stay whole
      for (const f of seq)
        for (const l of f.layers)
          assert.equal(Math.abs(l.r ?? 0) % 90, 0, `${bt} ${d} ${l.p}`);
    }
  }
});

test("carry_panic: only cowering has a way in before its loop", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    for (const id of IDS)
      if (id !== "cower")
        assert.equal(def.bodyTypes[bt].actions[id].loopFrom, undefined, id);
  }
});

test("carry_panic: the wounded walk limps, slower than LPC's walk", () => {
  for (const bt of Object.keys(def.bodyTypes)) {
    for (const d of DIRS) {
      const seq = frames(bt, "hurt_walk", d);
      const times = seq.map((f) => f.t);
      assert.ok(new Set(times).size > 1, "uneven steps");
      assert.ok(
        times.reduce((a, b) => a + b, 0) > 8 * 125,
        `${bt} ${d} slower`,
      );
      const legs = seq.map((f) =>
        f.layers.find((l) => l.p.endsWith(".wound-lower")),
      );
      legs.forEach((l, i) => assert.ok(l, `${bt} ${d} ${i}: walk legs`));
      if (d === "left" || d === "right") {
        // bent forward from the side by moving the head, nothing turned (no smeared pixels)
        for (const f of seq)
          assert.ok(
            f.layers.every((l) => !l.r),
            `${bt} ${d}`,
          );
        const head = seq[0].layers.find((l) => l.p.endsWith(".wound-head"))!;
        assert.equal(Math.sign(head.x ?? 0), d === "right" ? 1 : -1);
      }
    }
  }
});
