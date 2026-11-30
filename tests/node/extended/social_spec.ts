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
const social = load("social.json");
const DIRS = ["up", "left", "down", "right"] as const;
const IDS = ["thumbs_up", "flip_off", "talk"];
const GESTURES = ["thumbs_up", "flip_off"];
/** Piece names start with the frame's name: the sheet's name for these rows. */
const ROW_NAME: Record<string, string> = {
  backslash: "1h_slash",
  halfslash: "1h_halfslash",
  combat_idle: "combat",
};

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(url: URL): [number, number] {
  const bytes = readFileSync(url);
  assert.equal(bytes.toString("latin1", 12, 16), "IHDR");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const offset = (l: ExtendedLayer): [number, number] => [l.x ?? 0, l.y ?? 0];

test("social: three looping actions, no baked rows, the outlines credited", () => {
  assert.equal(social.id, "social");
  assert.equal(social.generatedBy, "tools/extended/build_social.py");
  assert.deepEqual(social.actions, [
    { id: "thumbs_up", label: "Thumbs up", bake: false },
    { id: "flip_off", label: "Middle finger", bake: false },
    // talking moves nothing away from where LPC draws it: no seams to close
    { id: "talk", label: "Talking", bake: false, seams: false },
  ]);
  // the arms are cut with the weapons' arm masks
  assert.deepEqual(social.maskReference, load("shotgun.json").maskReference);

  // the drawn outlines: inside the PNG, one dark colour, and a credit for them
  assert.equal(social.props.image, "extended/social.png");
  const [w, h] = pngSize(
    new URL(`../../../spritesheets/${social.props.image}`, import.meta.url),
  );
  const names = Object.keys(social.props.pieces);
  assert.ok(names.length > 0);
  for (const [name, { rect, pivot }] of Object.entries(social.props.pieces)) {
    assert.match(name, /^social_outline_\d+$/);
    const [x, y, rw, rh] = rect;
    assert.ok(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h, name);
    assert.deepEqual(pivot, [0, 0]);
  }
  assert.equal(social.props.credits.length, 1);
  const [credit] = social.props.credits;
  assert.equal(credit.file, "extended/social");
  assert.deepEqual(credit.authors, ["brotochola"]);
  assert.deepEqual(credit.licenses, ["CC-BY-SA 3.0", "GPL 3.0"]);
  assert.ok(credit.urls[0].includes("Character-Generator-extended"));
  assert.match(credit.notes, /extended social actions/);
});

test("social: every layer draws a piece of its body type or an outline, in 4 directions", () => {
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
            assert.ok(
              pieces[l.p] || social.props.pieces[l.p],
              `${bt} ${id} ${d}: ${l.p}`,
            );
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
  for (const name of Object.keys(social.props.pieces))
    for (const other of others)
      assert.equal(other.props.pieces[name], undefined, name);
});

/** The digit (thumb or middle finger) of a frame and the outline drawn just before it. */
function digit(
  frame: ExtendedFrame,
  pieces: ExtendedDefinition["bodyTypes"][string]["pieces"],
) {
  const i = frame.layers.findIndex((l) => l.p.includes(".social-digit"));
  if (i < 0) return null;
  const skin = frame.layers[i];
  const outline = frame.layers[i - 1];
  const recipe = pieces[skin.p];
  return { skin, outline, recipe };
}

test("social: the raise, then the gesture held, the digit jabbed a pixel with the hand", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = social.bodyTypes[bt];
    for (const id of GESTURES) {
      for (const d of DIRS) {
        const frames = actions[id].directions[d];
        assert.equal(frames.length, 6, `${bt} ${id} ${d}`);
        assert.deepEqual(frames[0].events, ["raise"]);
        assert.deepEqual(frames[1].events, ["hold"]);
        // the raise plays once: the loop restarts at the hold
        assert.equal(actions[id].loopFrom, 1, `${bt} ${id}`);
        for (const f of frames.slice(2)) assert.equal(f.events, undefined);
        // no digit while the arm comes up, one in every held frame
        assert.equal(digit(frames[0], pieces), null, `${bt} ${id} ${d}`);
        for (const f of frames.slice(1)) {
          const dg = digit(f, pieces);
          assert.ok(dg, `${bt} ${id} ${d}`);
          // one pixel wide, a column of the hand's own pixels, outlined by a drawn prop
          assert.equal(dg.recipe.kind, "arms");
          assert.deepEqual(dg.recipe.rects, []);
          const [[x0, y0, x1, y1]] = dg.recipe.whole ?? [];
          assert.equal(x1 - x0, 1);
          assert.ok(y1 - y0 >= 6, "under 6 pixels a piece is cleaned away");
          assert.match(dg.outline.p, /^social_outline_\d+$/);
        }
        // the jab: the hand, the digit and its outline move one pixel, nothing else
        const [held, jab] = [frames[1].layers, frames[2].layers];
        assert.equal(held.length, jab.length);
        const moved = held
          .map((l, k) => {
            const [ax, ay] = offset(l);
            const [bx, by] = offset(jab[k]);
            assert.equal(l.p, jab[k].p);
            return [bx - ax, by - ay];
          })
          .filter(([dx, dy]) => dx || dy);
        assert.ok(moved.length >= 3, `${bt} ${id} ${d}`);
        for (const [dx, dy] of moved)
          assert.equal(Math.abs(dx) + Math.abs(dy), 1, `${bt} ${id} ${d}`);
        assert.equal(new Set(moved.map((m) => m.join())).size, 1);
        // and back
        assert.deepEqual(frames[3].layers, frames[1].layers);
      }
    }
  }
});

test("social: the middle finger is raised high, the thumb held out", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = social.bodyTypes[bt];
    for (const d of DIRS) {
      const thumb = digit(actions.thumbs_up.directions[d][1], pieces)!;
      const finger = digit(actions.flip_off.directions[d][1], pieces)!;
      // the tip of each digit, in the cell
      const tip = (dg: typeof thumb) =>
        dg.recipe.whole![0][1] + (dg.skin.y ?? 0);
      assert.ok(tip(finger) < tip(thumb), `${bt} ${d}`);
      // the middle finger is the open hand's (spellcast 5): longer than a fist's columns
      assert.equal(finger.recipe.anim, "spellcast");
      assert.equal(finger.recipe.frame, 5);
      const height = (dg: typeof thumb) =>
        dg.recipe.whole![0][3] - dg.recipe.whole![0][1];
      assert.ok(height(finger) > height(thumb), `${bt} ${d}`);
    }
    // the thumb is held at about shoulder height every way the character faces
    const tips = DIRS.map((d) => {
      const dg = digit(actions.thumbs_up.directions[d][1], pieces)!;
      return dg.recipe.whole![0][1] + (dg.skin.y ?? 0);
    });
    assert.ok(Math.max(...tips) - Math.min(...tips) <= 6, `${bt} ${tips}`);
    // from behind the thumb stands at the fist's outer end, not its middle (a middle
    // finger's place): right of the arm piece's centre
    const back = actions.thumbs_up.directions.up[1].layers;
    const arm = back.find((l) => l.p.endsWith(".social-thumbarm"))!;
    const fist = pieces[arm.p].rects![0] as number[];
    const dg = digit(actions.thumbs_up.directions.up[1], pieces)!;
    const x = dg.recipe.whole![0][0] + (dg.skin.x ?? 0);
    assert.ok(x >= fist[2] - 4, `${bt} thumb at ${x}, arm ends at ${fist[2]}`);
  }
});

test("social: from the side the middle finger's forearm stands up, its arm whole", () => {
  for (const bt of ["male", "female"]) {
    const { pieces, actions } = social.bodyTypes[bt];
    for (const [d, s] of [
      ["right", 1],
      ["left", -1],
    ] as const) {
      const layers = actions.flip_off.directions[d][1].layers;
      // the forearm turned a quarter up (exact: no turned copy of the pixels)
      const fore = layers.find((l) => l.p.endsWith(".social-flipfore"))!;
      assert.equal(fore.r, -90 * s, `${bt} ${d}`);
      assert.equal(pieces[fore.p].pivot?.length, 2);
      // the upper arm, lengthened by copies of its last column, one a pixel further each,
      // out to the elbow
      const ext = layers.filter((l) => l.p.endsWith(".social-flipext"));
      assert.ok(ext.length >= 1, `${bt} ${d}`);
      assert.deepEqual(
        ext.map((l) => l.x),
        ext.map((_, i) => s * (i + 1)),
        `${bt} ${d}`,
      );
      // on it the back of the fist, turned three-quarters to the camera (the same as
      // facing it), mirrored facing right so it reaches forwards
      const fist = layers.find((l) => l.p.endsWith(".social-flipfist"))!;
      assert.equal(fist.sx ?? 1, s > 0 ? -1 : 1, `${bt} ${d}`);
      assert.ok(
        actions.flip_off.directions.down[1].layers.some((l) => l.p === fist.p),
      );
      // the hand in front of the face: drawn after the head
      const head = layers.findIndex((l) => l.p.endsWith(".social-head"));
      assert.ok(layers.indexOf(fist) > head, `${bt} ${d}`);
    }
    // the same place both ways, mirrored (LPC's left and right frames are mirrors)
    const fore = (d: "left" | "right") =>
      actions.flip_off.directions[d][1].layers.find((l) =>
        l.p.endsWith(".social-flipfore"),
      )!;
    assert.equal(fore("left").x, -(fore("right").x ?? 0), bt);
    assert.equal(fore("left").y ?? 0, fore("right").y ?? 0, bt);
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
