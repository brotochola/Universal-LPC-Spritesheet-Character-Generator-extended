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
/** The flying body's pieces turn around the middle of the body. */
const MIDDLE: Record<string, Point> = {
  spellcast_up_4: [32, 44],
  idle_up_0: [32, 44],
  hurt_5: [32, 45],
};
/**
 * Most a piece of the flying body moves between the frames where the actions join (px): no
 * more than a step of the flight itself (an arm drawn differently is not compared).
 */
const JOIN_STEP = 9;

const frames = (bt: string, id: string, d: Dir): ExtendedFrame[] =>
  def.bodyTypes[bt].actions[id].directions[d];
const core = (f: ExtendedFrame): ExtendedLayer => {
  const layer = f.layers.find((l) => l.p.endsWith(".blast-core"));
  assert.ok(layer, "a frame of the flying body draws its core");
  return layer;
};
/** The flying body's layers by piece. */
const pieces = (f: ExtendedFrame): Map<string, ExtendedLayer> =>
  new Map(
    f.layers.filter((l) => l.p.split(".")[0] in MIDDLE).map((l) => [l.p, l]),
  );
/** The flying body's layers by part (`core`, `arml`, `armlx`, `legl`...). */
const parts = (f: ExtendedFrame): Map<string, ExtendedLayer> =>
  new Map([...pieces(f)].map(([p, l]) => [p.split(".blast-")[1], l]));

/** Most a piece of the flying body moves from frame a to frame b (its turning point, px). */
function step(a: ExtendedFrame, b: ExtendedFrame): number {
  const pa = pieces(a);
  const pb = pieces(b);
  let most = 0;
  for (const [part, la] of pa) {
    const lb = pb.get(part);
    if (!lb) continue;
    const dx = (lb.x ?? 0) - (la.x ?? 0);
    const dy = (lb.y ?? 0) - (la.y ?? 0);
    most = Math.max(most, Math.hypot(dx, dy));
  }
  return most;
}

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
        for (const f of frames(bt, id, d)) {
          // no more layers than other actions draw (the reader's particle pool)
          assert.ok(f.layers.length <= 12, `${bt} ${id} ${d}`);
          for (const l of f.layers) {
            assert.ok(pieces[l.p], `${bt} ${id} ${d}: ${l.p}`);
            used.add(l.p);
          }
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
      // cut pieces have names of their own; the flying body's turn around its middle
      assert.match(name, /^[a-z0-9_]+\.blast-[a-z]+$/, name);
      for (const other of others)
        assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
      const src = name.split(".")[0];
      if (src in MIDDLE) assert.deepEqual(recipe.pivot, MIDDLE[src], name);
    }
  }
});

test("blast: the actions join one step apart, never on a repeated frame", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      const last = launch[launch.length - 1];
      // the launch ends one step before the flight's first frame
      assert.notDeepEqual(last.layers, fly[0].layers);
      assert.ok(step(last, fly[0]) <= JOIN_STEP, `${bt} ${d} launch -> fly`);
      assert.ok(Math.abs((core(fly[0]).r ?? 0) - (core(last).r ?? 0)) <= 15);
      // the landing starts one step after any frame of the flight
      for (const [i, f] of fly.entries()) {
        assert.notDeepEqual(land[0].layers, f.layers);
        assert.ok(step(f, land[0]) <= JOIN_STEP, `${bt} ${d} fly ${i} -> land`);
      }
      // and it ends exactly as fall_forward does, held so a game can stop there
      const fallen = fall.bodyTypes[bt].actions.fall_forward.directions[d];
      const end = land[land.length - 1];
      const fallenEnd = fallen[fallen.length - 1];
      assert.deepEqual(end.layers, fallenEnd.layers, `${bt} ${d}`);
      assert.equal(end.t, fallenEnd.t);
      assert.ok(end.t >= 400);
      assert.deepEqual(end.events, fallenEnd.events);
    }
  }
});

test("blast: the body rises LIFT px, flails at that height, drops faster and bounces", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      assert.equal(launch.length, 4, `${bt} ${d}`);
      for (const f of launch) assert.ok(f.t >= 60 && f.t <= 90);
      // the first frame stands on the ground, unturned
      for (const l of launch[0].layers) {
        assert.equal(l.y ?? 0, 0);
        assert.equal(l.r ?? 0, 0);
      }
      // heights against the hit, a pixel into the ground (y grows downwards)
      const hit = land.findIndex((f) => f.events?.includes("land"));
      const height = (f: ExtendedFrame): number =>
        (core(land[hit]).y ?? 0) - (core(f).y ?? 0) - 1;
      assert.equal(height(launch[launch.length - 1]), LIFT);
      // the flight: six different poses, the body bobbing 2 px and wobbling 5-6°
      assert.equal(fly.length, 6);
      for (const f of fly) assert.ok(f.t >= 90 && f.t <= 120);
      for (const [i, f] of fly.entries())
        for (const g of fly.slice(i + 1))
          assert.notDeepEqual(f.layers, g.layers, `${bt} ${d} fly ${i}`);
      const heights = fly.map(height);
      assert.equal(Math.min(...heights), LIFT - 2);
      assert.equal(Math.max(...heights), LIFT + 2);
      const base = core(fly[0]).r ?? 0;
      const wobble = fly.map((f) => (core(f).r ?? 0) - base);
      assert.ok(Math.max(...wobble) >= 4 && Math.max(...wobble) <= 10);
      assert.equal(Math.min(...wobble), -Math.max(...wobble));
      // the limbs flail: each turns tens of degrees against the body over the loop
      for (const limb of ["arml", "armr", "legl", "legr"]) {
        const turns = fly.map(
          (f) => (parts(f).get(limb)!.r ?? 0) - (core(f).r ?? 0),
        );
        assert.ok(
          Math.max(...turns) - Math.min(...turns) >= 30,
          `${bt} ${d} ${limb}: ${turns}`,
        );
      }
      // landing: dropping faster and faster (4 px then 11), the hit, a 3 px bounce
      assert.equal(hit, 1);
      assert.ok(height(land[0]) >= 10 && height(land[0]) <= 11);
      assert.equal(height(land[hit]), -1);
      assert.equal(height(land[hit + 1]), 3);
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

test("blast: the shadow moves from the feet to under the lying body", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      const ground = launch[0].points!.ground;
      const rest = land[land.length - 1].points!.shadow;
      assert.ok(rest);
      // standing, under the feet; off them, under the middle of the body as it will lie
      assert.deepEqual(launch[0].points!.shadow, ground);
      for (const f of [...fly, ...land])
        assert.deepEqual(f.points!.shadow, rest);
      const far = (p: Point): number =>
        Math.hypot(p[0] - ground[0], p[1] - ground[1]);
      const out = launch.map((f) => far(f.points!.shadow));
      for (let i = 1; i < out.length; i++) assert.ok(out[i] >= out[i - 1]);
      assert.ok(out[out.length - 1] <= far(rest));
      // where the lying body is: ahead of the feet from the side and away from the camera,
      // behind them towards it (LPC's hurt lies with its head where the feet stood)
      const [dx, dy] = [rest[0] - ground[0], rest[1] - ground[1]];
      if (d === "right") assert.ok(dx > 20 && Math.abs(dy) < 12);
      if (d === "left") assert.ok(dx < -20 && Math.abs(dy) < 12);
      if (d === "up") assert.ok(dy < -12 && Math.abs(dx) < 6);
      if (d === "down") assert.ok(dy < -10 && Math.abs(dx) < 6);
    }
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
      assert.deepEqual(events[1], ["land"]);
      assert.deepEqual(events[events.length - 1], ["down"]);
      assert.equal(events.flat().length, 2);
    }
  }
});
