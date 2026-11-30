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
const SIDES = ["left", "right"] as const;
const IDS = ["blast_launch", "blast_fly", "blast_land"];
const BTS = ["male", "female"];
/** How high the flying body is above where it lies (px). */
const LIFT = 14;
/** Facing the camera or away from it the flying body (hurt 5) turns around its middle. */
const MIDDLE: Point = [32, 45];
/**
 * Most a piece of the flying body moves between the frames where the actions join (px): no
 * more than a step of the flight itself.
 */
const JOIN_STEP = 9;
/** Most the flying body turns between the frames where the actions join (degrees). */
const JOIN_TURN = 15;

const frames = (bt: string, id: string, d: Dir): ExtendedFrame[] =>
  def.bodyTypes[bt].actions[id].directions[d];
/** The layer drawing the body: hurt 5's core facing the camera or away, the jump's body. */
const body = (f: ExtendedFrame): ExtendedLayer => {
  const layer = f.layers.find(
    (l) => l.p.endsWith(".blast-core") || l.p.endsWith(".blast-body"),
  );
  assert.ok(layer, "a frame of the flying body draws its core or body");
  return layer;
};
/** The layers by piece. */
const pieces = (f: ExtendedFrame): Map<string, ExtendedLayer> =>
  new Map(f.layers.map((l) => [l.p, l]));
/** Facing the camera or away from it, the flying body's layers by part (`armlx`...). */
const parts = (f: ExtendedFrame): Map<string, ExtendedLayer> =>
  new Map(
    f.layers
      .filter((l) => l.p.startsWith("hurt_5.blast-"))
      .map((l) => [l.p.split(".blast-")[1], l]),
  );

/** Most a piece drawn in both frames moves from frame a to frame b (its turning point, px). */
function step(a: ExtendedFrame, b: ExtendedFrame): number {
  const pb = pieces(b);
  let most = 0;
  for (const [p, la] of pieces(a)) {
    const lb = pb.get(p);
    if (!lb) continue;
    most = Math.max(
      most,
      Math.hypot((lb.x ?? 0) - (la.x ?? 0), (lb.y ?? 0) - (la.y ?? 0)),
    );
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
    const { pieces: recipes } = def.bodyTypes[bt];
    const used = new Set<string>();
    for (const id of IDS)
      for (const d of DIRS)
        for (const f of frames(bt, id, d)) {
          // no more layers than other actions draw (the reader's particle pool)
          assert.ok(f.layers.length <= 12, `${bt} ${id} ${d}`);
          for (const l of f.layers) {
            assert.ok(recipes[l.p], `${bt} ${id} ${d}: ${l.p}`);
            used.add(l.p);
          }
        }
    assert.deepEqual(Object.keys(recipes).sort(), [...used].sort());
    for (const [name, recipe] of Object.entries(recipes)) {
      if (recipe.kind === "frame") {
        // whole frames keep the recipe the other definitions gave them
        assert.ok(!name.includes("."), name);
        for (const other of others) {
          const theirs = other.bodyTypes[bt]?.pieces[name];
          if (theirs) assert.deepEqual(recipe, theirs, `${name} (${other.id})`);
        }
        continue;
      }
      // cut pieces have names of their own; the flying hurt 5's turn around its middle
      assert.match(name, /^[a-z0-9_]+\.blast-[a-z0-9]+$/, name);
      for (const other of others)
        assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
      if (name.startsWith("hurt_5.")) assert.deepEqual(recipe.pivot, MIDDLE);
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
      const turn = (a: ExtendedFrame, b: ExtendedFrame): number =>
        Math.abs((body(b).r ?? 0) - (body(a).r ?? 0));
      // the launch ends one step before the flight's first frame
      assert.notDeepEqual(last.layers, fly[0].layers);
      assert.ok(step(last, fly[0]) <= JOIN_STEP, `${bt} ${d} launch -> fly`);
      assert.ok(turn(last, fly[0]) <= JOIN_TURN, `${bt} ${d} launch -> fly`);
      // the landing starts one step after any frame of the flight
      for (const [i, f] of fly.entries()) {
        assert.notDeepEqual(land[0].layers, f.layers);
        assert.ok(step(f, land[0]) <= JOIN_STEP, `${bt} ${d} fly ${i} -> land`);
        assert.ok(turn(f, land[0]) <= 2 * JOIN_TURN, `${bt} ${d} fly ${i}`);
      }
      // and it ends exactly as fall_forward does (facing away from the camera, as falling
      // left), held so a game can stop there
      const fallen = fall.bodyTypes[bt].actions.fall_forward.directions[d];
      const end = land[land.length - 1];
      const fallenEnd = fallen[fallen.length - 1];
      assert.deepEqual(end.layers, fallenEnd.layers, `${bt} ${d}`);
      assert.equal(end.t, fallenEnd.t);
      assert.ok(end.t >= 400);
      assert.deepEqual(end.events, fallenEnd.events);
    }
    const left = fall.bodyTypes[bt].actions.fall_forward.directions.left;
    const up = frames(bt, "blast_land", "up");
    assert.deepEqual(up[up.length - 1].layers, left[left.length - 1].layers);
  }
});

test("blast: from the side it flies on LPC's jump frames, tipped towards horizontal", () => {
  for (const bt of BTS) {
    for (const d of SIDES) {
      const s = d === "right" ? 1 : -1;
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      assert.equal(launch.length, 4);
      for (const f of launch) assert.ok(f.t >= 60 && f.t <= 90);
      for (const l of launch[0].layers) {
        assert.equal(l.y ?? 0, 0);
        assert.equal(l.r ?? 0, 0);
      }
      // whipped back off the feet, then tipping over forwards on the jump frames
      assert.ok((body(launch[1]).r ?? 0) * s < 0);
      for (const f of [...launch.slice(2), ...fly, ...land.slice(0, 2)])
        assert.match(body(f).p, new RegExp(`^jump_${d}_[234]\\.blast-body$`));
      assert.equal(fly.length, 6);
      for (const f of fly) {
        assert.ok(f.t >= 90 && f.t <= 120);
        const r = (body(f).r ?? 0) * s;
        assert.ok(r >= 65 && r <= 85, `${bt} ${d} ${r}`);
      }
      for (const [i, f] of fly.entries())
        for (const g of fly.slice(i + 1))
          assert.notDeepEqual(f.layers, g.layers, `${bt} ${d} fly ${i}`);
      // the jump frames' own variety: rising, at the top, coming down
      assert.equal(new Set(fly.map((f) => body(f).p)).size, 3);
      // the drop, the hit (a pixel into the ground, lower), then fall_forward's last frames
      assert.ok((body(land[1]).y ?? 0) > (body(land[0]).y ?? 0));
      assert.equal(Math.abs(body(land[1]).r ?? 0), 90);
    }
  }
});

test("blast: lying, the body rises LIFT px, flails at that height, drops faster", () => {
  for (const bt of BTS) {
    for (const d of ["up", "down"] as const) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      assert.equal(launch.length, 4, `${bt} ${d}`);
      for (const f of launch) assert.ok(f.t >= 60 && f.t <= 90);
      for (const l of launch[0].layers) {
        assert.equal(l.y ?? 0, 0);
        assert.equal(l.r ?? 0, 0);
      }
      // heights against the launch's last frame, LIFT px up (y grows downwards)
      const top = body(launch[launch.length - 1]);
      const height = (f: ExtendedFrame): number =>
        LIFT + (top.y ?? 0) - (body(f).y ?? 0);
      // the flight: six different poses, the body bobbing 2 px and wobbling 5°
      assert.equal(fly.length, 6);
      for (const f of fly) assert.ok(f.t >= 90 && f.t <= 120);
      for (const [i, f] of fly.entries())
        for (const g of fly.slice(i + 1))
          assert.notDeepEqual(f.layers, g.layers, `${bt} ${d} fly ${i}`);
      const heights = fly.map(height);
      assert.equal(Math.min(...heights), LIFT - 2);
      assert.equal(Math.max(...heights), LIFT + 2);
      const base = body(fly[0]).r ?? 0;
      const wobble = fly.map((f) => (body(f).r ?? 0) - base);
      assert.ok(Math.max(...wobble) >= 4 && Math.max(...wobble) <= 10);
      // the limbs flail: each turns tens of degrees against the body over the loop
      for (const limb of ["arml", "armr", "legl", "legr"]) {
        const turns = fly.map(
          (f) => (parts(f).get(limb)!.r ?? 0) - (body(f).r ?? 0),
        );
        assert.ok(
          Math.max(...turns) - Math.min(...turns) >= 30,
          `${bt} ${d} ${limb}: ${turns}`,
        );
      }
      // landing: dropping faster and faster, then the hit
      assert.ok(height(land[0]) >= 9 && height(land[0]) <= 11);
      if (d === "down") {
        assert.equal(height(land[1]), -1);
        assert.equal(height(land[2]), 3);
      }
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

test("blast: the shadow moves from the feet to under the body", () => {
  for (const bt of BTS) {
    for (const d of DIRS) {
      const launch = frames(bt, "blast_launch", d);
      const fly = frames(bt, "blast_fly", d);
      const land = frames(bt, "blast_land", d);
      const ground = launch[0].points!.ground;
      const flying = fly[0].points!.shadow;
      const rest = land[land.length - 1].points!.shadow;
      assert.ok(flying && rest);
      // standing, under the feet; off them, moving out to under the flying body
      assert.deepEqual(launch[0].points!.shadow, ground);
      for (const f of fly) assert.deepEqual(f.points!.shadow, flying);
      const far = (p: Point): number =>
        Math.hypot(p[0] - ground[0], p[1] - ground[1]);
      const out = launch.map((f) => far(f.points!.shadow));
      for (let i = 1; i < out.length; i++) assert.ok(out[i] >= out[i - 1]);
      assert.ok(out[out.length - 1] <= far(flying));
      // under the lying body at the end: ahead of the feet from the side (and facing away,
      // as falling left), behind them towards the camera (LPC's hurt lies with its head
      // where the feet stood)
      if (d !== "up") assert.deepEqual(flying, rest);
      const [dx, dy] = [rest[0] - ground[0], rest[1] - ground[1]];
      if (d === "right") assert.ok(dx > 20 && Math.abs(dy) < 12);
      if (d === "left" || d === "up") assert.ok(dx < -20 && Math.abs(dy) < 12);
      if (d === "down") assert.ok(dy < -10 && Math.abs(dx) < 6);
      // facing away it flies over hurt 5 turned round, ahead of the feet
      if (d === "up") assert.ok(flying[1] < ground[1] - 12);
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
      // facing away from the camera it turns over on two frames before the hit
      assert.deepEqual(events[d === "up" ? 2 : 1], ["land"]);
      assert.deepEqual(events[events.length - 1], ["down"]);
      assert.equal(events.flat().length, 2);
    }
  }
});
