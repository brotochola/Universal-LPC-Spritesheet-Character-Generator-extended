import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type {
  ExtendedDefinition,
  ExtendedFrame,
  PieceRecipe,
} from "../../../sources/extended/format.ts";

const DEFINITIONS = new URL(
  "../../../sources/extended/definitions/",
  import.meta.url,
);
const load = (name: string): ExtendedDefinition =>
  JSON.parse(
    readFileSync(new URL(name, DEFINITIONS), "utf8"),
  ) as ExtendedDefinition;
const melee = load("melee.json");

const DIRS = ["up", "left", "down", "right"] as const;
const IDS = ["guard", "jab", "cross", "kick", "shove", "baton_strike"];
/** The guard opens and closes these, so a game chains them. */
const FROM_GUARD = ["jab", "cross", "kick"];
/** LPC frame names of the rows whose sheet is named differently. */
const FRAME_OF: Record<string, string> = {
  halfslash: "1h_halfslash",
  backslash: "1h_slash",
  combat_idle: "combat",
};

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(url: URL): [number, number] {
  const bytes = readFileSync(url);
  assert.equal(bytes.toString("latin1", 12, 16), "IHDR");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const hitIndex = (frames: ExtendedFrame[]): number =>
  frames.findIndex((f) => f.events?.includes("hit"));

test("melee: six actions, labelled, not baked; the baton credited", () => {
  assert.equal(melee.id, "melee");
  assert.equal(melee.generatedBy, "tools/extended/build_melee.py");
  assert.deepEqual(melee.actions, [
    { id: "guard", label: "Guard", bake: false },
    { id: "jab", label: "Jab", bake: false },
    { id: "cross", label: "Cross", bake: false },
    { id: "kick", label: "Kick", bake: false },
    { id: "shove", label: "Shove", bake: false },
    { id: "baton_strike", label: "Baton strike", bake: false },
  ]);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(melee.maskReference, load("shotgun.json").maskReference);

  assert.equal(melee.props.image, "extended/melee.png");
  const [w, h] = pngSize(
    new URL(`../../../spritesheets/${melee.props.image}`, import.meta.url),
  );
  assert.deepEqual(Object.keys(melee.props.pieces), ["baton"]);
  const { rect, pivot } = melee.props.pieces.baton;
  const [x, y, rw, rh] = rect;
  assert.ok(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h);
  // a short stick: 12-16 px long with its outline, the grip (pivot) at one end
  assert.ok(rw >= 12 && rw <= 16 && rh <= 5, `${rw}x${rh}`);
  assert.ok(pivot[0] <= 4, `${pivot[0]}`);
  assert.equal(melee.props.credits.length, 1);
  const [credit] = melee.props.credits;
  assert.equal(credit.file, "extended/melee");
  assert.deepEqual(credit.authors, ["brotochola"]);
  assert.deepEqual(credit.licenses, ["CC-BY-SA 3.0", "GPL 3.0"]);
  assert.ok(credit.urls[0].includes("Character-Generator-extended"));
  assert.match(credit.notes, /baton/);
});

test("melee: every layer draws a piece of its body type, in 4 directions", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = melee.bodyTypes[bt];
    assert.deepEqual(Object.keys(actions), IDS);
    const used = new Set<string>();
    for (const id of IDS) {
      const action = actions[id];
      assert.equal(action.label, melee.actions.find((a) => a.id === id)?.label);
      assert.equal(action.loop, id === "guard", `${bt} ${id}`);
      assert.deepEqual(Object.keys(action.directions), [...DIRS]);
      for (const d of DIRS) {
        const frames = action.directions[d];
        assert.ok(frames.length >= 2 && frames.length <= 6, `${bt} ${id} ${d}`);
        for (const f of frames) {
          assert.ok(f.t > 0);
          for (const l of f.layers) {
            assert.ok(
              pieces[l.p] || melee.props.pieces[l.p],
              `${bt} ${id} ${d}: ${l.p}`,
            );
            if (pieces[l.p]) used.add(l.p);
          }
        }
      }
    }
    // no recipe left over
    assert.deepEqual(Object.keys(pieces).sort(), [...used].sort());
  }
});

test("melee: cut pieces have their own names, frames share the others' recipes", () => {
  const others = readdirSync(DEFINITIONS)
    .filter((f) => f.endsWith(".json") && f !== "melee.json")
    .map(load);
  for (const bt of ["male", "female"]) {
    for (const [name, recipe] of Object.entries(melee.bodyTypes[bt].pieces)) {
      const { anim, dir, frame } = recipe as PieceRecipe;
      const prefix = `${FRAME_OF[anim] ?? anim}_${dir}_${frame}`;
      if (recipe.kind === "frame") {
        assert.equal(name, prefix);
        // one name, one recipe: the build cuts a shared name once
        for (const other of others) {
          const theirs = other.bodyTypes[bt]?.pieces[name];
          if (theirs) assert.deepEqual(recipe, theirs, `${name} (${other.id})`);
        }
      } else {
        assert.match(name, /^[a-z0-9_]+\.melee-[a-z-]+$/, name);
        assert.ok(name.startsWith(`${prefix}.`), name);
        for (const other of others)
          assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
      }
    }
    for (const other of others)
      assert.equal(other.props.pieces.baton, undefined, other.id);
  }
});

test("melee: the blows fire `hit` once, where they land, fast in and slower out", () => {
  for (const bt of ["male", "female"]) {
    const { actions } = melee.bodyTypes[bt];
    for (const id of IDS.filter((i) => i !== "guard")) {
      for (const d of DIRS) {
        const frames = actions[id].directions[d];
        const hit = hitIndex(frames);
        assert.ok(hit > 0 && hit < frames.length - 1, `${bt} ${id} ${d}`);
        const marked = frames.filter((f) => f.events);
        assert.equal(marked.length, 1, `${bt} ${id} ${d}`);
        assert.deepEqual(marked[0].events, ["hit"]);
        const [px, py] = frames[hit].points!.hit;
        assert.ok(px >= 0 && px < 64 && py >= 0 && py < 64, `${id} ${d}`);
        // the hit frame is held longer than the frames that lead into it
        assert.ok(frames[hit].t >= frames[hit - 1].t, `${bt} ${id} ${d}`);
        // the way in is quicker than the way back
        const into = frames.slice(0, hit).reduce((s, f) => s + f.t, 0);
        const back = frames.slice(hit + 1).reduce((s, f) => s + f.t, 0);
        assert.ok(into < back, `${bt} ${id} ${d}: ${into} / ${back}`);
      }
    }
    // from the side the blow lands ahead of the body: right of the cell's middle
    // facing right, left of it facing left
    for (const id of ["jab", "cross", "kick", "shove", "baton_strike"]) {
      const right = actions[id].directions.right;
      const left = actions[id].directions.left;
      assert.ok(right[hitIndex(right)].points!.hit[0] > 40, `${bt} ${id}`);
      assert.ok(left[hitIndex(left)].points!.hit[0] < 24, `${bt} ${id}`);
    }
  }
});

test("melee: the punches and the kick start and end on the guard", () => {
  for (const bt of ["male", "female"]) {
    const { actions, pieces } = melee.bodyTypes[bt];
    for (const d of DIRS) {
      const guard = actions.guard.directions[d];
      // the guard bounces: the second frame is the first a pixel lower, legs aside
      assert.equal(guard.length, 2);
      const [rest, sink] = guard;
      rest.layers.forEach((l, i) => {
        const lower = sink.layers[i];
        assert.equal(lower.p, l.p);
        const dy = (lower.y ?? 0) - (l.y ?? 0);
        assert.equal(dy, l.p.endsWith(".melee-lower") ? 0 : 1, `${d} ${l.p}`);
      });
      assert.equal(pieces[rest.layers[0].p].anim, "halfslash");
      for (const id of FROM_GUARD) {
        const frames = actions[id].directions[d];
        assert.deepEqual(frames[0].layers, rest.layers, `${bt} ${id} ${d}`);
        assert.deepEqual(
          frames.at(-1)!.layers,
          rest.layers,
          `${bt} ${id} ${d}`,
        );
      }
    }
  }
});

test("melee: how each blow is built", () => {
  for (const bt of ["male", "female"]) {
    const { actions, pieces } = melee.bodyTypes[bt];
    const src = (p: string) => {
      const r = pieces[p];
      return r ? `${r.anim} ${r.frame}` : p;
    };
    for (const [d, facing] of [
      ["right", 1],
      ["left", -1],
    ] as const) {
      // the jab: the archer's straight arm (shoot 10) behind the guard's upper body
      const jab = actions.jab.directions[d];
      const out = jab[hitIndex(jab)].layers;
      const arm = out.findIndex((l) => l.p.endsWith(".melee-jabarm"));
      const upper = out.findIndex((l) => l.p.endsWith(".melee-upper-noarm"));
      assert.ok(arm >= 0 && arm < upper, `${bt} ${d}`);
      assert.equal(src(out[arm].p), "shoot 10");
      // the cross: LPC's halfslash thrust
      const cross = actions.cross.directions[d];
      assert.deepEqual(
        cross.slice(1, 4).map((f) => src(f.layers[0].p)),
        ["halfslash 2", "halfslash 3", "halfslash 2"],
      );
      // the kick: the lead leg turned a quarter turn forward (exact, no smearing)
      const kick = actions.kick.directions[d];
      const leg = kick[hitIndex(kick)].layers.find((l) =>
        l.p.endsWith(".melee-leadleg"),
      )!;
      assert.equal(leg.r, -90 * facing, `${bt} ${d}`);
      // the baton: in the hand, turned with it, the fist over its grip
      for (const f of actions.baton_strike.directions[d]) {
        const i = f.layers.findIndex((l) => l.p === "baton");
        assert.ok(i >= 0);
        assert.equal(f.layers[i].sx ?? 1, facing);
        assert.match(f.layers[i + 1].p, /\.melee-batonfist$/);
      }
    }
    // facing the camera or away from it the baton strike uses LPC's slash (and the
    // backslash's wind-up facing the camera), one baton in every frame
    for (const d of ["up", "down"] as const) {
      for (const f of actions.baton_strike.directions[d]) {
        assert.equal(f.layers.filter((l) => l.p === "baton").length, 1);
        const frame = f.layers.find((l) => pieces[l.p]?.kind === "frame")!;
        assert.ok(
          ["slash", "backslash"].includes(pieces[frame.p].anim),
          `${bt} ${d} ${frame.p}`,
        );
      }
    }
  }
});
