import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type {
  ExtendedDefinition,
  ExtendedFrame,
  ExtendedLayer,
  PieceRecipe,
} from "../../../sources/extended/format.ts";

const DEFINITIONS = new URL(
  "../../../sources/extended/definitions/",
  import.meta.url,
);
const phone = JSON.parse(
  readFileSync(new URL("phone.json", DEFINITIONS), "utf8"),
) as ExtendedDefinition;

const DIRS = ["up", "left", "down", "right"] as const;
const PAIRS = [
  ["phone_look_idle", "phone_idle"],
  ["phone_look_walk", "phone_walk"],
] as const;
/** Kinds that make up the head: the only layers a pair may differ in. */
const HEAD_KINDS = new Set(["head", "face", "hair", "headback"]);

/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(url: URL): [number, number] {
  const bytes = readFileSync(url);
  assert.equal(bytes.toString("latin1", 12, 16), "IHDR");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test("phone: four looping actions, no baked rows, the prop credited", () => {
  assert.equal(phone.id, "phone");
  assert.equal(phone.generatedBy, "tools/extended/build_phone.py");
  assert.deepEqual(phone.actions, [
    { id: "phone_look_idle", label: "Phone, looking at it", bake: false },
    { id: "phone_idle", label: "Phone, looking ahead", bake: false },
    {
      id: "phone_look_walk",
      label: "Phone, looking at it (walk)",
      bake: false,
    },
    { id: "phone_walk", label: "Phone, looking ahead (walk)", bake: false },
  ]);
  assert.deepEqual(Object.keys(phone.bodyTypes).sort(), ["female", "male"]);
  assert.deepEqual(Object.keys(phone.maskReference).sort(), ["female", "male"]);

  // the prop: every view inside the PNG, and a credit for it
  assert.equal(phone.props.image, "extended/phone.png");
  const [w, h] = pngSize(
    new URL(`../../../spritesheets/${phone.props.image}`, import.meta.url),
  );
  const views = Object.keys(phone.props.pieces).sort();
  assert.deepEqual(views, [
    "phone_back",
    "phone_screen_a",
    "phone_screen_b",
    "phone_side_a",
    "phone_side_b",
  ]);
  for (const [name, { rect }] of Object.entries(phone.props.pieces)) {
    const [x, y, rw, rh] = rect;
    assert.ok(x >= 0 && y >= 0 && x + rw <= w && y + rh <= h, name);
  }
  assert.equal(phone.props.credits.length, 1);
  const [credit] = phone.props.credits;
  assert.equal(credit.file, "extended/phone");
  assert.deepEqual(credit.authors, ["brotochola"]);
  assert.deepEqual(credit.licenses, ["CC-BY-SA 3.0", "GPL 3.0"]);
  assert.ok(credit.urls[0].includes("Character-Generator-extended"));
  assert.match(credit.notes, /extended actions/);
});

test("phone: every layer draws a known piece, cut from the right frames", () => {
  for (const [bt, { pieces, actions }] of Object.entries(phone.bodyTypes)) {
    for (const { id } of phone.actions) {
      const action = actions[id];
      assert.equal(action.loop, true, `${bt} ${id} loops`);
      assert.deepEqual(Object.keys(action.directions), [...DIRS]);
      for (const d of DIRS) {
        const frames = action.directions[d];
        assert.equal(frames.length, id.endsWith("_walk") ? 8 : 6);
        frames.forEach((frame: ExtendedFrame, i: number) => {
          assert.ok(frame.t > 0);
          for (const l of frame.layers) {
            assert.ok(
              pieces[l.p] || phone.props.pieces[l.p],
              `${bt} ${id} ${d} ${i}: unknown piece ${l.p}`,
            );
          }
          // one phone in every frame
          const props = frame.layers.filter((l) => phone.props.pieces[l.p]);
          assert.equal(props.length, 1, `${bt} ${id} ${d} ${i}`);
          // walking: LPC's walk legs, frames 1-8; standing: the pose's own
          const legs = frame.layers.filter((l) =>
            /\.phone-(lower|legs)$/.test(l.p),
          );
          assert.equal(legs.length, 1);
          const leg = pieces[legs[0].p];
          if (id.endsWith("_walk")) {
            assert.deepEqual([leg.anim, leg.frame], ["walk", i + 1]);
          } else {
            assert.deepEqual([leg.anim, leg.frame], ["spellcast", 2]);
          }
        });
      }
      // the phone's view: its back facing the camera, the lit screen from behind,
      // edge-on from the side (mirrored facing left)
      const view = (d: (typeof DIRS)[number]) =>
        action.directions[d][0].layers.find((l) => phone.props.pieces[l.p])!;
      assert.equal(view("down").p, "phone_back");
      assert.match(view("up").p, /^phone_screen_/);
      assert.match(view("right").p, /^phone_side_/);
      assert.equal(view("left").sx, -1);
    }
  }
});

test("phone: piece names are its own (one recipe per name across definitions)", () => {
  const others = readdirSync(DEFINITIONS).filter(
    (f) => f.endsWith(".json") && f !== "phone.json",
  );
  for (const [bt, { pieces }] of Object.entries(phone.bodyTypes)) {
    for (const [name, recipe] of Object.entries(pieces)) {
      const { anim, dir, frame } = recipe as PieceRecipe;
      assert.ok(name.startsWith(`${anim}_${dir}_${frame}.phone-`), name);
    }
    for (const file of others) {
      const def = JSON.parse(
        readFileSync(new URL(file, DEFINITIONS), "utf8"),
      ) as ExtendedDefinition;
      const theirs = def.bodyTypes[bt]?.pieces ?? {};
      const props = def.props.pieces;
      for (const name of Object.keys(pieces)) {
        assert.equal(theirs[name], undefined, `${file} ${bt} ${name}`);
      }
      for (const name of Object.keys(phone.props.pieces)) {
        assert.equal(props[name], undefined, `${file} prop ${name}`);
      }
    }
  }
});

test("phone: each pair differs only in the head, so a game can swap on any frame", () => {
  for (const [bt, { pieces, actions }] of Object.entries(phone.bodyTypes)) {
    const isHead = (l: ExtendedLayer) =>
      HEAD_KINDS.has(pieces[l.p]?.kind ?? "");
    for (const [look, ahead] of PAIRS) {
      for (const d of DIRS) {
        const a = actions[look].directions[d];
        const b = actions[ahead].directions[d];
        assert.equal(a.length, b.length, `${bt} ${look} ${d}`);
        a.forEach((fa: ExtendedFrame, i: number) => {
          const fb = b[i];
          assert.equal(fa.t, fb.t, `${bt} ${look} ${d} ${i}: timing`);
          assert.deepEqual(
            fa.layers.filter((l) => !isHead(l)),
            fb.layers.filter((l) => !isHead(l)),
            `${bt} ${look} ${d} ${i}: only the head changes`,
          );
          assert.notDeepEqual(
            fa.layers.filter(isHead),
            fb.layers.filter(isHead),
            `${bt} ${look} ${d} ${i}: the head looks down`,
          );
        });
      }
    }

    // how the head looks down
    const heads = (id: string, d: (typeof DIRS)[number]) =>
      actions[id].directions[d][0].layers.filter(isHead);
    // facing the camera: the eyes a pixel lower, the head (face and hair) 1 px lower
    const down = heads("phone_look_walk", "down");
    const face = down.find((l) => pieces[l.p].kind === "face")!;
    assert.equal(pieces[face.p].shift?.dy, 1);
    const aheadY = (d: (typeof DIRS)[number]) =>
      heads("phone_walk", d)[0].y ?? 0;
    assert.ok(down.every((l) => (l.y ?? 0) === aheadY("down") + 1));
    // from behind: the head 1 px lower
    assert.ok(
      heads("phone_look_walk", "up").every(
        (l) => (l.y ?? 0) === aheadY("up") + 1,
      ),
    );
    // from the side: face and hair tipped forward around the nape, the back hair
    // and the long hair below the chin not (turned, it would swing out behind)
    for (const [d, sign] of [
      ["right", 1],
      ["left", -1],
    ] as const) {
      for (const l of heads("phone_look_walk", d)) {
        const { kind, pivot } = pieces[l.p];
        if (kind === "headback" || l.p.endsWith(".phone-head-hang")) {
          assert.equal(l.r ?? 0, 0);
          continue;
        }
        assert.ok(pivot, `${bt} ${d} ${l.p} turns around the nape`);
        assert.ok(Math.sign(l.r ?? 0) === sign && Math.abs(l.r!) < 20);
      }
    }
  }
});

test("phone walk: the head stays on the shoulders, the same drawing every step", () => {
  for (const { pieces, actions } of Object.values(phone.bodyTypes)) {
    for (const id of ["phone_look_walk", "phone_walk"]) {
      for (const d of DIRS) {
        const heads = actions[id].directions[d].map((f: ExtendedFrame) =>
          f.layers
            .filter((l) => HEAD_KINDS.has(pieces[l.p]?.kind ?? ""))
            .map((l) => l.p)
            .join(),
        );
        assert.equal(new Set(heads).size, 1, `${id} ${d}`);
        // and it moves at most a pixel up or down with the walk
        const ys = actions[id].directions[d].map(
          (f: ExtendedFrame) =>
            f.layers.find((l) => HEAD_KINDS.has(pieces[l.p]?.kind ?? ""))?.y ??
            0,
        );
        assert.ok(Math.max(...ys) - Math.min(...ys) <= 1, `${id} ${d} bob`);
      }
    }
  }
});
