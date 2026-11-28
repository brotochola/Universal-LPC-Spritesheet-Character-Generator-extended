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
  assert.deepEqual(death.actions, [
    { id: "die_blown", label: "Blown apart", bake: false, seams: false },
  ]);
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
