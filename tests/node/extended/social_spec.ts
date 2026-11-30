import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type {
  ExtendedDefinition,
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
const social = load("social.json");
const DIRS = ["up", "left", "down", "right"] as const;
const IDS = ["talk"];
/** Piece names start with the frame's name: the sheet's name for these rows. */
const ROW_NAME: Record<string, string> = {
  backslash: "1h_slash",
  halfslash: "1h_halfslash",
  combat_idle: "combat",
};

const offset = (l: ExtendedLayer): [number, number] => [l.x ?? 0, l.y ?? 0];

test("social: talking, looping, no baked rows, nothing drawn", () => {
  assert.equal(social.id, "social");
  assert.equal(social.generatedBy, "tools/extended/build_social.py");
  assert.deepEqual(social.actions, [
    // talking moves nothing away from where LPC draws it: no seams to close
    { id: "talk", label: "Talking", bake: false, seams: false },
  ]);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(social.maskReference, load("shotgun.json").maskReference);
  // every piece is cut from the character's own frames: no props, no image, no credit
  assert.deepEqual(social.props, { image: "", pieces: {}, credits: [] });
});

test("social: every layer draws a piece of its body type, in 4 directions", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = social.bodyTypes[bt];
    assert.deepEqual(Object.keys(actions), IDS);
    const used = new Set<string>();
    for (const id of IDS) {
      const action = actions[id];
      assert.equal(action.loop, true, `${bt} ${id}`);
      assert.equal(
        action.label,
        social.actions.find((a) => a.id === id)?.label,
      );
      assert.deepEqual(
        Object.keys(action.directions),
        [...DIRS],
        `${bt} ${id}`,
      );
      for (const [d, frames] of Object.entries(action.directions)) {
        assert.ok(frames.length >= 6, `${bt} ${id} ${d}: ${frames.length}`);
        for (const f of frames) {
          assert.ok(f.t > 0);
          for (const l of f.layers) {
            assert.ok(pieces[l.p], `${bt} ${id} ${d}: ${l.p}`);
            used.add(l.p);
          }
        }
      }
    }
    // no recipe left over
    for (const name of Object.keys(pieces)) assert.ok(used.has(name), name);
  }
});

test("social: cut pieces have their own names, never another definition's", () => {
  const others = readdirSync(DEFINITIONS)
    .filter((f) => f.endsWith(".json") && f !== "social.json")
    .map(load);
  for (const bt of ["male", "female"]) {
    for (const [name, recipe] of Object.entries(social.bodyTypes[bt].pieces)) {
      assert.notEqual(recipe.kind, "frame", name);
      assert.match(name, /^[a-z0-9_]+\.social-[a-z0-9]+$/, name);
      const row = ROW_NAME[recipe.anim] ?? recipe.anim;
      assert.ok(name.startsWith(`${row}_${recipe.dir}_${recipe.frame}.`), name);
      for (const other of others) {
        assert.equal(other.bodyTypes[bt]?.pieces[name], undefined, name);
        assert.equal(other.props.pieces[name], undefined, name);
      }
    }
  }
});

test("social: talking loops in about two seconds, the head nodding a pixel at most", () => {
  for (const bt of ["male", "female"]) {
    const { actions } = social.bodyTypes[bt];
    for (const d of DIRS) {
      const frames = actions.talk.directions[d];
      const total = frames.reduce((n, f) => n + f.t, 0);
      assert.ok(total >= 1500 && total <= 2500, `${bt} ${d}: ${total} ms`);
      for (const f of frames) {
        for (const l of f.layers) {
          if (
            l.p.endsWith(".social-head") ||
            l.p.endsWith(".social-headback")
          ) {
            assert.equal(l.x ?? 0, 0);
            assert.ok((l.y ?? 0) >= 0 && (l.y ?? 0) <= 1, `${bt} ${d}`);
          } else {
            // only the arms change; nothing else moves
            assert.deepEqual(offset(l), [0, 0], `${bt} ${d} ${l.p}`);
          }
        }
      }
      // the gestures change from frame to frame, and the loop never stands still
      const arms = new Set(frames.map((f) => f.layers.map((l) => l.p).join()));
      assert.ok(arms.size >= 4, `${bt} ${d}`);
      assert.notDeepEqual(frames[frames.length - 1].layers, frames[0].layers);
      for (let k = 1; k < frames.length; k++)
        assert.notDeepEqual(
          frames[k].layers,
          frames[k - 1].layers,
          `${bt} ${d} ${k}`,
        );
      assert.equal(actions.talk.loopFrom, undefined);
    }
  }
});
