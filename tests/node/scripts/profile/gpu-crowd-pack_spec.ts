// The tables of the WebGL2 crowd renderer (scripts/profile/gpu-crowd-pack.ts): the layer
// words, the clip table and LUT against the reader's frame-index rule, and the instance layout.

import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  ExtendedDocument,
  ExtendedFrame,
} from "../../../../sources/extended/format.ts";
import {
  CLIP_LOOP,
  CLIP_TRANSLUCENT,
  INSTANCE_BYTES,
  LAYER_GENERAL,
  LAYER_TRANSLUCENT,
  TABLE_WIDTH,
  areaByFirstLayer,
  depthBits,
  depthKey,
  dirtyRuns,
  elapsedMs,
  frameCount,
  frameFirst,
  frameWord,
  fromHalf,
  hasPartialAlpha,
  indexAt,
  layerCorner,
  lutFrame,
  packCharacter,
  packLayer,
  readAnim,
  tableBytes,
  tableSize,
  toHalf,
  writeAnim,
} from "../../../../scripts/profile/gpu-crowd-pack.ts";

type Doc = Pick<ExtendedDocument, "pieces" | "actions">;

const pieces: Doc["pieces"] = {
  body: { rect: [10, 20, 30, 40], at: [17, 14], pivot: [15, 30] },
  arm: { rect: [100, 0, 8, 12], at: [30, 30], pivot: [2, 1] },
  gun: { rect: [0, 200, 25, 6], at: [0, 0], pivot: [17, 3] },
  smear: { rect: [40, 40, 9, 9], at: [5, 5], pivot: [0, 0] },
};

const frame = (
  t: number,
  ...layers: ExtendedFrame["layers"]
): ExtendedFrame => ({
  t,
  layers,
});

function dirs(frames: ExtendedFrame[]): Doc["actions"][string]["directions"] {
  return { up: frames, left: frames, down: frames, right: frames };
}

const doc: Doc = {
  pieces,
  actions: {
    walk: {
      label: "Walk",
      loop: true,
      source: "lpc",
      directions: dirs([
        frame(100, { p: "body" }, { p: "arm", x: 1 }),
        frame(100, { p: "body", y: -1 }),
        frame(150, { p: "body" }, { p: "gun", x: 20, y: 30, r: 90 }),
      ]),
    },
    kneel: {
      label: "Kneel",
      loop: true,
      loopFrom: 2,
      source: "extended",
      directions: dirs([
        frame(60, { p: "body" }),
        frame(55, { p: "body", sx: -1 }),
        frame(200, { p: "body" }, { p: "smear", a: 0.45 }),
        frame(200, { p: "body", r: 30 }),
      ]),
    },
    shoot: {
      label: "Shoot",
      loop: false,
      source: "extended",
      directions: dirs([
        frame(80, { p: "body" }, { p: "missing" }),
        frame(90, { p: "body" }, { p: "gun", r: -90, sx: -1 }),
      ]),
    },
  },
};

test("frame words: first layer in 24 bits, count in 8", () => {
  const w = frameWord(0xabcdef, 12);
  assert.equal(frameFirst(w), 0xabcdef);
  assert.equal(frameCount(w), 12);
  assert.ok(w >= 0);
  assert.throws(() => frameWord(1 << 24, 1));
  assert.throws(() => frameWord(0, 256));
});

test("half floats round-trip what the shader reads", () => {
  for (const v of [0, 1, -1, 0.5, 2, 1.5, 65504, -0.25, 1 / 1024])
    assert.equal(fromHalf(toHalf(v)), v);
  assert.equal(toHalf(1), 0x3c00);
  assert.equal(toHalf(-2), 0xc000);
  assert.equal(fromHalf(toHalf(1e6)), Infinity);
  assert.ok(Math.abs(fromHalf(toHalf(1.1)) - 1.1) < 1e-3);
  assert.equal(fromHalf(toHalf(2 ** -24)), 2 ** -24); // subnormal
});

/** Every corner of a layer, as Pixi places a Particle (anchor = pivot / size). */
function pixiCorners(
  layer: ExtendedFrame["layers"][number],
): [number, number][] {
  const p = pieces[layer.p];
  const [, , w, h] = p.rect;
  const px = p.at[0] + p.pivot[0] + (layer.x ?? 0);
  const py = p.at[1] + p.pivot[1] + (layer.y ?? 0);
  const r = ((layer.r ?? 0) * Math.PI) / 180;
  const sx = layer.sx ?? 1;
  const sy = layer.sy ?? 1;
  return [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([cx, cy]) => {
    const lx = (cx * w - p.pivot[0]) * sx;
    const ly = (cy * h - p.pivot[1]) * sy;
    return [
      lx * Math.cos(r) - ly * Math.sin(r) + px,
      lx * Math.sin(r) + ly * Math.cos(r) + py,
    ];
  });
}

test("packLayer: quarter turns and mirrors bake into an exact origin and edge codes", () => {
  const cases: ExtendedFrame["layers"] = [
    { p: "body" },
    { p: "body", x: 3, y: -2 },
    { p: "body", sx: -1 },
    { p: "gun", x: 20, y: 30, r: 90 },
    { p: "gun", r: -90, sx: -1 },
    { p: "arm", r: 180, sy: -1 },
    { p: "arm", r: 270 },
    { p: "arm", r: 450 },
  ];
  for (const layer of cases) {
    const packed = packLayer({ pieces }, layer, 0);
    assert.equal(packed.side, null, JSON.stringify(layer));
    assert.equal(packed.words[3] & LAYER_GENERAL, 0);
    const want = pixiCorners(layer);
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].forEach(([cx, cy], i) => {
      const [x, y] = layerCorner(packed.words, null, cx, cy);
      assert.ok(
        Math.abs(x - want[i][0]) < 1e-9 && Math.abs(y - want[i][1]) < 1e-9,
        `${JSON.stringify(layer)} corner ${cx},${cy}: ${x},${y} vs ${want[i].join(",")}`,
      );
      assert.ok(Number.isInteger(x) && Number.isInteger(y));
    });
  }
  const body = packLayer({ pieces }, { p: "body" }, 0).words;
  assert.equal(body[0], 10 | (20 << 16));
  assert.equal(body[1], (30 | (40 << 12) | (255 << 24)) >>> 0);
  // body at (17, 14): origin 17*16, 14*16; U = (1, 0), V = (0, 1)
  assert.equal(body[2], (17 * 16) | ((14 * 16) << 16));
  assert.equal(body[3], 2 | (1 << 2) | (1 << 4) | (2 << 6));
});

test("packLayer: any other angle or scale goes to the side table, Pixi's arithmetic", () => {
  for (const layer of [
    { p: "body", r: 30 },
    { p: "arm", sx: 2, sy: 0.5 },
    { p: "gun", r: 12.5, sx: -1, x: 4 },
  ]) {
    const packed = packLayer({ pieces }, layer, 7);
    assert.ok(packed.words[3] & LAYER_GENERAL);
    assert.equal(packed.words[3] >>> 12, 7);
    assert.ok(packed.side);
    const want = pixiCorners(layer);
    const [x, y] = layerCorner(packed.words, packed.side, 1, 1);
    assert.ok(
      Math.abs(x - want[3][0]) < 1e-9 && Math.abs(y - want[3][1]) < 1e-9,
    );
  }
});

test("packLayer: alpha as Pixi stores it, translucent flag, missing pieces draw nothing", () => {
  const smear = packLayer({ pieces }, { p: "smear", a: 0.45 }, 0);
  assert.equal(smear.words[1] >>> 24, 114); // (0.45 * 255) | 0
  assert.ok(smear.words[3] & LAYER_TRANSLUCENT);
  const soft = packLayer({ pieces }, { p: "body" }, 0, true);
  assert.ok(soft.words[3] & LAYER_TRANSLUCENT);
  assert.equal(
    packLayer({ pieces }, { p: "body" }, 0).words[3] & LAYER_TRANSLUCENT,
    0,
  );
  const missing = packLayer({ pieces }, { p: "nope" }, 0);
  assert.deepEqual(missing.words, [0, 0, 0, 0]);
  assert.equal(missing.area, 0);
  assert.equal(packLayer({ pieces }, { p: "arm", sx: -1 }, 0).area, 96);
});

test("packCharacter: layer rows, frame words, clip table and LUT agree with indexAt", () => {
  const packed = packCharacter(doc);
  assert.equal(packed.stats.clips, 12);
  assert.equal(packed.stats.frames, 4 * (3 + 4 + 2));
  assert.equal(packed.stats.layers, 4 * (5 + 5 + 4));
  assert.equal(packed.stats.generalLayers, 4); // kneel frame 3, r 30
  assert.equal(packed.stats.translucentLayers, 4);
  assert.equal(packed.stats.emptyLayers, 4);
  assert.equal(packed.stats.maxLayers, 2);
  assert.equal(packed.layers.length, packed.stats.layers * 4);
  assert.equal(packed.side.length, 4 * 8);

  const walk = packed.clips[packed.clipIndex.get("walk/down")!];
  assert.deepEqual([...walk.ends], [100, 200, 350]);
  assert.equal(walk.q, 50);
  assert.equal(walk.loop, true);
  const kneel = packed.clips[packed.clipIndex.get("kneel/left")!];
  assert.equal(kneel.loopStart, 115);
  assert.equal(kneel.q, 5);
  assert.ok(kneel.translucent);
  const ci = packed.clipIndex.get("kneel/left")!;
  assert.equal(packed.clipTable[ci * 4], kneel.lutBase);
  assert.equal(packed.clipTable[ci * 4 + 1], 5 | CLIP_LOOP | CLIP_TRANSLUCENT);
  assert.equal(packed.clipTable[ci * 4 + 2], 515);
  assert.equal(packed.clipTable[ci * 4 + 3], 115);
  const shoot = packed.clips[packed.clipIndex.get("shoot/up")!];
  assert.equal(shoot.loop, false);
  assert.equal(packed.clipTable[packed.clipIndex.get("shoot/up")! * 4 + 1], 10);
  // slots: duration / q, plus the held last frame
  assert.equal(
    packed.stats.lutSlots,
    4 * (350 / 50 + 1 + 515 / 5 + 1 + 170 / 10 + 1),
  );

  // the frame of every clip at every ms, through the LUT as the shader reads it
  packed.clips.forEach((c, i) => {
    for (let ms = 0; ms < 3000; ms++) {
      const want = indexAt(c.ends, c.loop, c.loopStart, ms);
      const word = lutFrame(packed, i, ms);
      assert.equal(
        word,
        packed.frameWords[c.frameBase + want],
        `${c.action}/${c.dir} at ${ms}`,
      );
    }
  });
  // first layers follow each other
  let next = 0;
  for (const w of packed.frameWords) {
    assert.equal(frameFirst(w), next);
    next += frameCount(w);
  }
  assert.equal(next, packed.stats.layers);
});

test("indexAt: loops from loopFrom, one-shots hold the last frame (the reader's rule)", () => {
  const ends = [60, 115, 315, 515];
  assert.equal(indexAt(ends, true, 115, 0), 0);
  assert.equal(indexAt(ends, true, 115, 60), 1);
  assert.equal(indexAt(ends, true, 115, 514), 3);
  assert.equal(indexAt(ends, true, 115, 515), 2); // back to loopFrom, not 0
  assert.equal(indexAt(ends, true, 115, 515 + 400), 2);
  assert.equal(indexAt(ends, false, 0, 99999), 3);
  assert.equal(indexAt([100, 200], true, 0, 250), 0);
});

test("lutFrame: playback rate, start in the future, clock wrap", () => {
  const packed = packCharacter(doc);
  const walk = packed.clipIndex.get("walk/up")!;
  const c = packed.clips[walk];
  assert.equal(
    lutFrame(packed, walk, 120, 2),
    packed.frameWords[c.frameBase + 2],
  );
  assert.equal(
    lutFrame(packed, walk, 120, 0.5),
    packed.frameWords[c.frameBase],
  );
  assert.equal(elapsedMs(5, 10), 0);
  assert.equal(elapsedMs(5, 0xfffffff0), 21); // the clock wrapped after the start
  assert.equal(elapsedMs(1000, 400), 600);
});

test("instance layout: 8-byte ANIM record, documented sizes", () => {
  const anim = new Uint32Array(4);
  writeAnim(anim, 1, 123456, 345, 1.5);
  assert.deepEqual(readAnim(anim, 1), { start: 123456, clip: 345, rate: 1.5 });
  assert.equal(anim[3] >>> 16, toHalf(1.5));
  writeAnim(anim, 0, -5, 1);
  assert.equal(anim[0], 0xfffffffb); // wraps like the clock
  assert.equal(anim[1] >>> 16, 0x3c00);
  assert.deepEqual(INSTANCE_BYTES, { pos: 8, anim: 8, vel: 8, frame: 4 });
});

test("depth key: ground y first, then character, then layer; 23 bits", () => {
  assert.deepEqual(depthBits(12), { layerBits: 4, charBits: 4 });
  assert.deepEqual(depthBits(1), { layerBits: 1, charBits: 7 });
  assert.throws(() => depthBits(300));
  const k = (y: number, c: number, l: number): number => depthKey(y, c, l, 12);
  assert.ok(k(0.5, 0, 11) < k(0.6, 0, 0));
  assert.ok(k(0.5, 3, 0) > k(0.5, 2, 11));
  assert.ok(k(0.5, 2, 3) > k(0.5, 2, 2));
  assert.ok(k(1, 15, 15) < 2 ** 23);
});

test("dirtyRuns: merges near indices, one span when there are too many runs", () => {
  assert.deepEqual(dirtyRuns([1, 2, 3, 50, 51, 200], 6, 4), [
    [1, 4],
    [50, 52],
    [200, 201],
  ]);
  assert.deepEqual(dirtyRuns([1, 2, 3, 50, 51, 200], 3, 4), [[1, 4]]);
  assert.deepEqual(dirtyRuns([0, 10, 20, 30], 4, 1, 2), [[0, 31]]);
  assert.deepEqual(dirtyRuns([], 0), []);
});

test("table sizes: rows of TABLE_WIDTH texels", () => {
  assert.deepEqual(tableSize(0), [1, 1]);
  assert.deepEqual(tableSize(10), [10, 1]);
  assert.deepEqual(tableSize(TABLE_WIDTH + 1), [TABLE_WIDTH, 2]);
  const packed = packCharacter(doc);
  const bytes = tableBytes(packed);
  assert.equal(bytes.layers, packed.stats.layers * 16);
  assert.equal(bytes.clips, 12 * 16);
  assert.equal(bytes.lut, packed.stats.lutSlots * 4);
  assert.equal(bytes.side, 4 * 2 * 16);
});

test("hasPartialAlpha and the fill of each frame", () => {
  const rgba = new Uint8Array(4 * 4 * 4);
  rgba[3] = 255;
  assert.equal(hasPartialAlpha(rgba, 4, [0, 0, 4, 4]), false);
  rgba[(2 * 4 + 3) * 4 + 3] = 128;
  assert.equal(hasPartialAlpha(rgba, 4, [0, 0, 2, 2]), false);
  assert.equal(hasPartialAlpha(rgba, 4, [2, 1, 2, 2]), true);

  const packed = packCharacter(doc, {
    partialAlpha: (rect) => rect[0] === 100, // the arm
  });
  assert.equal(packed.stats.translucentLayers, 8);
  const areas = areaByFirstLayer(packed);
  const walk = packed.clips[packed.clipIndex.get("walk/up")!];
  assert.equal(
    areas[frameFirst(packed.frameWords[walk.frameBase])],
    30 * 40 + 8 * 12,
  );
});
