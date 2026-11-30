import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Layer = { p: string; x?: number; y?: number; r?: number };
type Frame = { t: number; layers: Layer[]; events?: string[] };

const death = JSON.parse(
  readFileSync(
    new URL(
      "../../../sources/extended/definitions/death.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

test("die_blown: pieces fly apart in 4 directions, gaps left open", () => {
  assert.deepEqual(death.actions[0], {
    id: "die_blown",
    label: "Blown apart",
    bake: false,
    seams: false,
  });
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = death.bodyTypes[bt];
    const dirs = actions.die_blown.directions;
    assert.deepEqual(Object.keys(dirs), ["up", "left", "down", "right"]);
    for (const [d, frames] of Object.entries(dirs) as [string, Frame[]][]) {
      // standing first: every piece where the frame has it, nothing turned
      for (const l of frames[0].layers) {
        assert.equal(l.x ?? 0, 0);
        assert.equal(l.y ?? 0, 0);
        assert.equal(l.r ?? 0, 0);
      }
      assert.deepEqual(frames[1].events, ["blast"]);
      assert.deepEqual(frames[frames.length - 1].events, ["down"]);
      // on the floor the pieces are spread out, and turned
      const last = frames[frames.length - 1].layers;
      const xs = last.map((l: Layer) => l.x ?? 0);
      assert.ok(Math.max(...xs) - Math.min(...xs) > 20, `${bt} ${d} spread`);
      assert.ok(last.some((l: Layer) => Math.abs(l.r ?? 0) >= 45));
      // a dozen pieces, all cut from the standing frame of that direction
      const names = new Set(
        frames.flatMap((f) => f.layers.map((l: Layer) => l.p)),
      );
      assert.ok(names.size >= 12, `${bt} ${d}: ${names.size} pieces`);
      for (const n of names) {
        assert.ok(n.startsWith(`walk_${d}_0.blown-`), n);
        assert.equal(pieces[n].anim, "walk");
        assert.equal(pieces[n].frame, 0);
      }
    }
  }
});

test("gunshot deaths: hit, then down, made of frames the sheet has", () => {
  const ids = death.actions.slice(1).map((a: { id: string }) => a.id);
  assert.deepEqual(ids, [
    "die_shot_gut",
    "die_shot_knockback",
    "die_shot_spin",
  ]);
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = death.bodyTypes[bt];
    for (const id of ids) {
      for (const [d, frames] of Object.entries(
        actions[id].directions as Record<string, Frame[]>,
      )) {
        assert.equal(frames[0].layers[0].p, `idle_${d}_0`, `${id} ${d}`);
        assert.deepEqual(frames[1].events, ["hit"]);
        assert.deepEqual(frames[frames.length - 1].events, ["down"]);
        for (const f of frames)
          for (const l of f.layers) assert.ok(pieces[l.p], `${id} ${d} ${l.p}`);
      }
    }
    // the gut shot clutches the belly (spellcast 2) before going down
    assert.equal(
      actions.die_shot_gut.directions.down[1].layers[0].p,
      "spellcast_down_2",
    );
    // the knockback ends away from the shot: facing right, carried to the left
    const knocked = actions.die_shot_knockback.directions.right;
    const xs = knocked[knocked.length - 1].layers.map((l: Layer) => l.x ?? 0);
    assert.ok(Math.max(...xs) <= -15);
    // the spin: a quarter turn round (clockwise seen from above) and back before dropping
    const spun = actions.die_shot_spin.directions.down
      .slice(1, 3)
      .map((f: Frame) => f.layers[0].p);
    assert.deepEqual(spun, ["spellcast_left_4", "spellcast_down_4"]);
    assert.equal(
      actions.die_shot_spin.directions.down[3].layers[0].p,
      "hurt_2",
    );
  }
});
