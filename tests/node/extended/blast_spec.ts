import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type {
  ExtendedDefinition,
  ExtendedFrame,
  ExtendedLayer,
  Point,
} from "../../../sources/extended/format.ts";

const DEFINITIONS = new URL(
  "../../../sources/extended/definitions/",
  import.meta.url,
);
const load = (name: string): ExtendedDefinition =>
  JSON.parse(
    readFileSync(new URL(name, DEFINITIONS), "utf8"),
  ) as ExtendedDefinition;
const def = load("blast.json");
const fall = load("fall.json");

const DIRS = ["up", "left", "down", "right"] as const;
type Dir = (typeof DIRS)[number];
const IDS = ["blast_launch", "blast_fly", "blast_land"];
const BTS = ["male", "female"];
/** How high the flying body is above where it lies (px). */
const LIFT = 14;

const frames = (bt: string, id: string, d: Dir): ExtendedFrame[] =>
  def.bodyTypes[bt].actions[id].directions[d];
const core = (f: ExtendedFrame): ExtendedLayer => {
  const layer = f.layers.find((l) => l.p.endsWith(".blast-core"));
  assert.ok(layer, "a frame of the flying body draws its core");
  return layer;
};

test("blast: three actions, labelled, no baked rows, gaps left open", () => {
  assert.equal(def.id, "blast");
  assert.equal(def.generatedBy, "tools/extended/build_blast.py");
  assert.deepEqual(def.actions, [
    {
      id: "blast_launch",
      label: "Blast: thrown up",
      bake: false,
      seams: false,
    },
    { id: "blast_fly", label: "Blast: flying", bake: false, seams: false },
    { id: "blast_land", label: "Blast: landing", bake: false, seams: false },
  ]);
  assert.deepEqual(Object.keys(def.bodyTypes).sort(), ["female", "male"]);
  // no prop: everything is the character's own drawings
  assert.equal(def.props.image, "");
  assert.deepEqual(def.props.credits, []);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(def.maskReference, load("shotgun.json").maskReference);
  for (const bt of BTS) {
    const { actions } = def.bodyTypes[bt];
    assert.deepEqual(Object.keys(actions), IDS);
    assert.equal(actions.blast_launch.loop, false);
    assert.equal(actions.blast_fly.loop, true);
    assert.equal(actions.blast_fly.loopFrom, undefined);
    assert.equal(actions.blast_land.loop, false);
    for (const id of IDS)
      assert.deepEqual(Object.keys(actions[id].directions), [...DIRS]);
  }
});

test("blast: every layer draws a known piece, none left over", () => {
  const others = readdirSync(DEFINITIONS)
    .filter((f) => f.endsWith(".json") && f !== "blast.json")
    .map(load);
  for (const bt of BTS) {
    const { pieces } = def.bodyTypes[bt];
    const used = new Set<string>();
    for (const id of IDS)
      for (const d of DIRS)
        for (const f of frames(bt, id, d))
          for (const l of f.layers) {
            assert.ok(pieces[l.p], `${bt} ${id} ${d}: ${l.p}`);
            used.add(l.p);
          }
    assert.deepEqual(Object.keys(pieces).sort(), [...used].sort());
    for (const [name, recipe] of Object.entries(pieces)) {
      if (recipe.kind === "frame") {
        // whole frames keep the recipe the other definitions gave them
        assert.ok(!name.includes("."), name);
        for (const other of others) {
          const theirs = other.bodyTypes[bt]?.pieces[name];
          if (theirs) assert.deepEqual(recipe, theirs, `${name} (${other.id})`);
        }
        continue;
      }
      // cut pieces have names of their own, and all turn around the same point
      assert.match(name, /^[a-z0-9_]+\.blast-[a-z]+$/, name);
      for (const other of others)
        assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
      const src = name.split(".")[0];
      const q = src === "hurt_5" ? [32, 45] : [32, 44];
      assert.deepEqual(recipe.pivot, q, name);
    }
  }
});

test("blast: the three actions chain without a pop", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      // the launch ends on the flight's first frame, the landing starts on it
      assert.deepEqual(launch[launch.length - 1].layers, fly[0].layers);
      assert.deepEqual(land[0].layers, fly[0].layers);
      // and the landing ends exactly as fall_forward does, held so a game can stop there
      const fallen = fall.bodyTypes[bt].actions.fall_forward.directions[d];
      const last = land[land.length - 1];
      const end = fallen[fallen.length - 1];
      assert.deepEqual(last.layers, end.layers, `${bt} ${d}`);
      assert.equal(last.t, end.t);
      assert.ok(last.t >= 400);
      assert.deepEqual(last.events, end.events);
    }
  }
});

test("blast: the body rises LIFT px, flails at that height, drops and bounces", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      assert.ok(launch.length >= 4 && launch.length <= 5, `${bt} ${d}`);
      for (const f of launch) assert.ok(f.t >= 60 && f.t <= 90);
      assert.equal(fly.length, 4);
      for (const f of fly) assert.ok(f.t >= 90 && f.t <= 120);
      // the first frame stands on the ground, unturned
      for (const l of launch[0].layers) {
        assert.equal(l.y ?? 0, 0);
        assert.equal(l.r ?? 0, 0);
      }
      // flying: a pixel of bob and a few degrees of wobble around the launch's height
      const top = core(fly[0]);
      for (const f of fly) {
        const c = core(f);
        assert.equal(c.x ?? 0, top.x ?? 0);
        assert.ok(Math.abs((c.y ?? 0) - (top.y ?? 0)) <= 1);
        const wobble = Math.abs((c.r ?? 0) - (top.r ?? 0));
        assert.ok(wobble === 0 || (wobble >= 5 && wobble <= 10), `${wobble}`);
      }
      assert.ok(fly.some((f) => core(f).r !== top.r));
      // the limbs swing against the body on some frames
      assert.ok(
        fly.some((f) =>
          f.layers.some(
            (l) => /\.blast-(arm|leg)[lr]$/.test(l.p) && l.r !== core(f).r,
          ),
        ),
      );
      // landing: the hit is LIFT + 1 px below the flight (a pixel into the ground),
      // the bounce 3 px over the ground
      const hit = land.findIndex((f) => f.events?.includes("land"));
      assert.equal((core(land[hit]).y ?? 0) - (top.y ?? 0), LIFT + 1);
      assert.equal((core(land[hit + 1]).y ?? 0) - (top.y ?? 0), LIFT - 3);
    }
  }
});

test("blast: a fixed ground point where the feet stood, in every frame", () => {
  for (const bt of BTS) {
    const grounds: Partial<Record<Dir, Point>> = {};
    for (const d of DIRS) {
      for (const id of IDS) {
        for (const f of frames(bt, id, d)) {
          const g = f.points?.ground;
          assert.ok(g, `${bt} ${id} ${d}`);
          grounds[d] ??= g;
          assert.deepEqual(g, grounds[d], `${bt} ${id} ${d}`);
        }
      }
    }
    // the standing frames' soles: the middle of the cell facing the camera or away from it,
    // a little behind it from the side (LPC's side frames are mirrors of each other)
    assert.deepEqual(grounds.up, [32, 62]);
    assert.deepEqual(grounds.down, [32, 62]);
    assert.equal(grounds.left![1], 62);
    assert.equal(grounds.right![1], 62);
    assert.equal(grounds.left![0] + grounds.right![0], 64);
    assert.ok(grounds.right![0] < 32);
  }
});

test("blast: launch on the jolt, land on the hit, down when it lies still", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      assert.deepEqual(launch[0].events, ["launch"]);
      for (const f of launch.slice(1)) assert.equal(f.events, undefined);
      for (const f of fly) assert.equal(f.events, undefined);
      const events = land.map((f) => f.events ?? []);
      assert.deepEqual(events[2], ["land"]);
      assert.deepEqual(events[events.length - 1], ["down"]);
      assert.equal(events.flat().length, 2);
    }
  }
});
