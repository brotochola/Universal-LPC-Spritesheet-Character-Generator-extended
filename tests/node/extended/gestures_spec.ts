import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

type Layer = {
  p: string;
  x?: number;
  y?: number;
  r?: number;
  sx?: number;
  sy?: number;
};
type Frame = { t: number; layers: Layer[]; events?: string[] };
type Recipe = {
  kind: string;
  anim: string;
  dir: string;
  frame: number;
  pivot?: [number, number];
};
type Definition = {
  id: string;
  actions: { id: string; label: string; bake?: boolean }[];
  maskReference: Record<string, unknown>;
  bodyTypes: Record<
    string,
    {
      pieces: Record<string, Recipe>;
      actions: Record<
        string,
        {
          label: string;
          loop: boolean;
          loopFrom?: number;
          directions: Record<string, Frame[]>;
        }
      >;
    }
  >;
};

const DIR = new URL("../../../sources/extended/definitions/", import.meta.url);
const load = (name: string): Definition =>
  JSON.parse(readFileSync(new URL(name, DIR), "utf8")) as Definition;
const gestures = load("gestures.json");
const DIRS = ["up", "left", "down", "right"];
const IDS = [
  "hands_up",
  "kneel_hands_up",
  "radio",
  "point",
  "hit_front",
  "hit_back",
];

test("gestures: six actions, labelled, not baked", () => {
  assert.equal(gestures.id, "gestures");
  assert.deepEqual(gestures.actions, [
    { id: "hands_up", label: "Hands up", bake: false },
    { id: "kneel_hands_up", label: "Kneeling, hands up", bake: false },
    { id: "radio", label: "Radio", bake: false },
    { id: "point", label: "Point / stop", bake: false },
    { id: "hit_front", label: "Hit from the front", bake: false },
    { id: "hit_back", label: "Hit from behind", bake: false },
  ]);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(gestures.maskReference, load("shotgun.json").maskReference);
});

test("gestures: every layer draws a piece of its body type, in 4 directions", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = gestures.bodyTypes[bt];
    assert.deepEqual(Object.keys(actions), IDS);
    const used = new Set<string>();
    for (const id of IDS) {
      const action = actions[id];
      assert.equal(
        action.label,
        gestures.actions.find((a) => a.id === id)?.label,
      );
      assert.deepEqual(Object.keys(action.directions), DIRS, `${bt} ${id}`);
      for (const [d, frames] of Object.entries(action.directions)) {
        assert.ok(frames.length >= 3, `${bt} ${id} ${d}: ${frames.length}`);
        for (const f of frames) {
          assert.ok(f.t > 0);
          assert.ok(f.layers.length > 0);
          for (const l of f.layers) {
            assert.ok(pieces[l.p], `${bt} ${id} ${d}: ${l.p}`);
            used.add(l.p);
          }
        }
      }
    }
    // no recipe left over
    assert.deepEqual(Object.keys(pieces).sort(), [...used].sort());
  }
});

test("gestures: cut pieces have their own names, frames share the others' recipes", () => {
  const others = readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && f !== "gestures.json")
    .map(load);
  for (const bt of ["male", "female"]) {
    const { pieces } = gestures.bodyTypes[bt];
    for (const [name, recipe] of Object.entries(pieces)) {
      if (recipe.kind === "frame") {
        assert.ok(!name.includes("."), name);
        // one name, one recipe: the build cuts a shared name once
        for (const other of others) {
          const theirs = other.bodyTypes[bt]?.pieces[name];
          if (theirs) assert.deepEqual(recipe, theirs, `${name} (${other.id})`);
        }
      } else {
        assert.match(name, /^[a-z0-9_]+\.gesture-[a-z]+$/, name);
        assert.ok(
          name.startsWith(
            recipe.anim === "hurt"
              ? `hurt_${recipe.frame}.`
              : `${recipe.anim}_${recipe.dir}_${recipe.frame}.`,
          ),
          name,
        );
        for (const other of others)
          assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
      }
    }
  }
});

test("gestures: the held poses loop, the hits do not and fire `hit` first", () => {
  for (const bt of ["male", "female"]) {
    const { actions } = gestures.bodyTypes[bt];
    for (const id of ["hands_up", "kneel_hands_up", "radio", "point"])
      assert.equal(actions[id].loop, true, id);
    for (const id of ["hit_front", "hit_back"]) {
      assert.equal(actions[id].loop, false, id);
      for (const [d, frames] of Object.entries(actions[id].directions)) {
        assert.ok(frames.length >= 3 && frames.length <= 5, `${id} ${d}`);
        assert.deepEqual(frames[0].events, ["hit"], `${id} ${d}`);
        for (const f of frames.slice(1)) assert.equal(f.events, undefined);
        // and back to standing
        const last = frames[frames.length - 1].layers;
        assert.deepEqual(last, [{ p: `idle_${d}_0` }], `${id} ${d}`);
      }
    }
    // the raise (or the kneel) plays first, the loop holds the pose
    for (const id of ["hands_up", "kneel_hands_up"]) {
      for (const [d, frames] of Object.entries(actions[id].directions)) {
        assert.ok(frames[0].events?.length === 1, `${id} ${d}`);
        const hold = frames.findIndex((f) => f.events?.includes("hold"));
        assert.ok(hold > 0, `${id} ${d}`);
        // readers loop from the hold frame: the way into the pose plays once
        assert.equal(actions[id].loopFrom, hold, `${id} ${d}`);
      }
    }
    for (const id of ["radio", "point"])
      assert.equal(actions[id].loopFrom, undefined, id);
  }
});

test("gestures: the side hits tip around the feet, back from the front and forward from behind", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = gestures.bodyTypes[bt];
    for (const [d, facing] of [
      ["right", 1],
      ["left", -1],
    ] as const) {
      const front = actions.hit_front.directions[d][1].layers[0];
      const back = actions.hit_back.directions[d][1].layers[0];
      assert.equal(front.p, `idle_${d}_0`);
      // the pivot is on the ground line, at the feet
      assert.equal(pieces[front.p].pivot?.[1], 62);
      // r > 0 turns clockwise: facing right, leaning back turns the head left
      assert.ok(Math.sign(front.r ?? 0) === -facing, `${bt} ${d} front`);
      assert.ok(Math.sign(back.r ?? 0) === facing, `${bt} ${d} back`);
      assert.ok(Math.abs(front.r ?? 0) <= 12);
      assert.ok(Math.sign(front.x ?? 0) === -facing);
    }
  }
});

test("gestures: kneeling lowers the raised-arms upper body onto kneeling legs", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = gestures.bodyTypes[bt];
    for (const d of DIRS) {
      const frames = actions.kneel_hands_up.directions[d];
      // standing with the hands up first
      assert.deepEqual(frames[0].layers, [{ p: `spellcast_${d}_5` }]);
      const held = frames[2].layers;
      const upper = held.find((l) => l.p === `spellcast_${d}_5.gesture-upper`);
      assert.ok(upper && (upper.y ?? 0) >= 4, `${bt} ${d}`);
      const legs = held.find((l) => l.p.endsWith(".gesture-kneel"));
      assert.ok(legs, `${bt} ${d}`);
      const source = pieces[legs.p];
      assert.equal(
        source.anim,
        { down: "hurt", up: "sit", left: "idle", right: "idle" }[d],
      );
      // breathing: the next frame sinks a pixel
      const next = frames[3].layers.find((l) => l.p === upper.p);
      assert.equal((next?.y ?? 0) - (upper.y ?? 0), 1);
    }
  }
});
