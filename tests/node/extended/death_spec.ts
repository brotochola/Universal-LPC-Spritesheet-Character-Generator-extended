import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Layer = { p: string; x?: number; y?: number; r?: number };
type Frame = {
  t: number;
  layers: Layer[];
  events?: string[];
  points?: Record<string, [number, number]>;
};

const death = JSON.parse(
  readFileSync(
    new URL(
      "../../../sources/extended/definitions/death.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

const fall = JSON.parse(
  readFileSync(
    new URL("../../../sources/extended/definitions/fall.json", import.meta.url),
    "utf8",
  ),
);

test("blown apart: loose parts of the standing frame, no action", () => {
  assert.ok(!death.actions.some((a: { id: string }) => a.id === "die_blown"));
  for (const bt of ["male", "female"]) {
    const { pieces, parts, actions } = death.bodyTypes[bt];
    assert.equal(actions.die_blown, undefined);
    assert.deepEqual(Object.keys(parts), ["blown"]);
    const dirs = parts.blown as Record<string, Record<string, string[]>>;
    assert.deepEqual(Object.keys(dirs), ["up", "left", "down", "right"]);
    for (const [d, frags] of Object.entries(dirs)) {
      // 9 to 11 fragments (one arm from the side), the head with its back hair, the
      // chest with the gear
      const n = d === "left" || d === "right" ? 9 : 11;
      assert.equal(Object.keys(frags).length, n, `${bt} ${d}`);
      assert.deepEqual(frags.head, [
        `walk_${d}_0.blown-headback`,
        `walk_${d}_0.blown-head`,
      ]);
      assert.deepEqual(frags.chest, [
        `walk_${d}_0.blown-gearback`,
        `walk_${d}_0.blown-chest`,
        `walk_${d}_0.blown-gear`,
      ]);
      // every piece cut from the standing frame of that direction, pivot inside the cell
      for (const n of Object.values(frags).flat()) {
        assert.ok(n.startsWith(`walk_${d}_0.blown-`), n);
        assert.equal(pieces[n].anim, "walk");
        assert.equal(pieces[n].dir, d);
        assert.equal(pieces[n].frame, 0);
        const [x, y] = pieces[n].pivot;
        assert.ok(x >= 0 && x < 64 && y >= 0 && y < 64, n);
      }
    }
    // no layer carries a floor point of its own any more
    for (const a of Object.values(actions) as {
      directions: Record<string, Frame[]>;
    }[])
      for (const frames of Object.values(a.directions))
        for (const f of frames)
          for (const l of f.layers) assert.equal("g" in l, false);
  }
});

test("gunshot deaths: hit, then down, made of frames the sheet has", () => {
  const ids = death.actions.map((a: { id: string }) => a.id);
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
    // the knockback falls in place: fall_backward's own frames, no floor point of its
    // own (the game carries the character, see tools/extended/README.md)
    for (const d of ["up", "left", "down", "right"]) {
      const knocked = actions.die_shot_knockback.directions[d] as Frame[];
      const fallen = fall.bodyTypes[bt].actions.fall_backward.directions[
        d
      ] as Frame[];
      assert.deepEqual(
        knocked.map((f) => f.layers),
        fallen.map((f) => f.layers),
        `${bt} ${d}`,
      );
      for (const f of knocked) assert.equal(f.points, undefined, `${bt} ${d}`);
    }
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
