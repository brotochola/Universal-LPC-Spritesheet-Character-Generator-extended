import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeUnit,
  encodeRelief,
  relief,
  RELIEF_SCALE,
} from "../../../sources/extended/relief.ts";
import {
  FrameReliefs,
  packMaps,
  pieceMaps,
  turnNormals,
} from "../../../sources/extended/piece-maps.ts";
import { makeRgba, type Rgba } from "../../../sources/extended/pixels.ts";
import { preRotateActions } from "../../../sources/extended/prerotate.ts";
import { rotateNearest } from "../../../sources/extended/rotate.ts";
import { decodeLpc, encodeLpc } from "../../../sources/extended/lpc-file.ts";
import { packCharacter } from "../../../scripts/profile/gpu-crowd-pack.ts";

/** A flat-coloured disc of radius r in a size×size image. */
function disc(size: number, r: number): Rgba {
  const img = makeRgba(size, size);
  const c = size / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (Math.hypot(x + 0.5 - c, y + 0.5 - c) > r) continue;
      img.data.set([120, 90, 60, 255], (y * size + x) * 4);
    }
  return img;
}

const n = (rel: ReturnType<typeof relief>, x: number, y: number) => {
  const q = y * rel.width + x;
  return [...rel.normal.subarray(q * 3, q * 3 + 3)];
};

test("relief inflates a disc into a dome, card-space normals", () => {
  const rel = relief(disc(32, 10));
  const mid = 16 * 32 + 16;
  // deepest in the middle, flat-ish towards the edge, nothing outside
  assert.ok(rel.depth[mid] > 6, `middle depth ${rel.depth[mid]}`);
  assert.ok(rel.depth[16 * 32 + 7] < rel.depth[16 * 32 + 10]);
  assert.ok(rel.depth[16 * 32 + 10] < rel.depth[mid]);
  assert.equal(rel.valid[0], 0);
  const [cx, cy, cz] = n(rel, 16, 16);
  assert.ok(Math.abs(cx) < 0.1 && Math.abs(cy) < 0.1 && cz > 0.95);
  // x right, y up the sprite, z towards the camera
  assert.ok(n(rel, 7, 16)[0] < -0.3, "left edge faces left");
  assert.ok(n(rel, 24, 16)[0] > 0.3, "right edge faces right");
  assert.ok(n(rel, 16, 7)[1] > 0.3, "top edge faces up");
  assert.ok(n(rel, 16, 24)[1] < -0.3, "bottom edge faces down");
  for (let q = 0; q < 32 * 32; q++) {
    if (!rel.valid[q]) continue;
    const len = Math.hypot(...rel.normal.subarray(q * 3, q * 3 + 3));
    assert.ok(Math.abs(len - 1) < 1e-3);
  }
});

test("relief of nothing is empty, soft pixels copy the nearest opaque one", () => {
  const img = makeRgba(8, 8);
  img.data.set([255, 255, 255, 40], 0);
  const empty = relief(img);
  assert.equal(empty.valid[0], 1);
  assert.deepEqual([...empty.normal.subarray(0, 3)], [0, 0, 1]);
  const soft = disc(32, 10);
  soft.data.set([120, 90, 60, 50], (16 * 32 + 5) * 4); // a soft pixel left of the disc
  const rel = relief(soft);
  assert.equal(rel.valid[16 * 32 + 5], 1);
  assert.ok(n(rel, 5, 16)[0] < -0.3);
  assert.ok(rel.depth[16 * 32 + 5] > 0);
});

test("pieces take the relief of their source frame, unmatched pixels the nearest", () => {
  const frame = disc(64, 20);
  const reliefs = new FrameReliefs(frame, 64);
  // the left half of the disc, cut at (12, 12)
  const piece = makeRgba(20, 40);
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 20; x++) {
      const s = ((12 + y) * 64 + 12 + x) * 4;
      piece.data.set(frame.data.subarray(s, s + 4), (y * 20 + x) * 4);
    }
  piece.data.set([1, 2, 3, 255], (20 * 20 + 19) * 4); // not what the frame shows
  const maps = pieceMaps(piece, reliefs.source(0, 0, [12, 12]));
  const whole = relief(frame);
  // the cut edge (x = 19 of the piece) keeps the frame's normal: no false bevel
  const q = (20 * 20 + 18) * 4;
  const fq = (32 * 64 + 30) * 3;
  assert.ok(
    Math.abs(decodeUnit(maps.normal.data[q]) - whole.normal[fq]) < 0.01,
  );
  assert.equal(maps.height.data[q], encodeRelief(whole.depth[32 * 64 + 30]));
  // the odd pixel took its neighbour's values
  assert.deepEqual(
    [...maps.normal.data.subarray(q + 4, q + 8)],
    [...maps.normal.data.subarray(q, q + 4)],
  );
  // a prop without a source gets its own relief
  const own = pieceMaps(disc(16, 6), null);
  assert.equal(own.normal.data[(8 * 16 + 8) * 4 + 3], 255);
  assert.ok(own.height.data[(8 * 16 + 8) * 4] > 0);
  assert.equal(RELIEF_SCALE, 16);
});

test("turnNormals turns and mirrors the vectors like the layer", () => {
  const img = makeRgba(1, 1);
  img.data.set([255, 128, 128, 255]); // +x
  turnNormals(img, 90, false, false); // clockwise on screen: +x points down
  assert.ok(decodeUnit(img.data[1]) < -0.95);
  const m = makeRgba(1, 1);
  m.data.set([255, 128, 128, 255]);
  turnNormals(m, 0, true, false);
  assert.ok(decodeUnit(m.data[0]) < -0.95);
});

test("pre-turned pieces turn their maps with them", () => {
  const image = disc(16, 6);
  const maps = pieceMaps(image, null);
  // mark the right edge's normal
  const actions = {
    fall: {
      label: "Fall",
      loop: false,
      directions: {
        right: [{ t: 100, layers: [{ p: "body", r: 90 + 0.5 }] }],
        up: [],
        left: [],
        down: [],
      },
    },
  };
  let added: { image: Rgba; maps?: { normal: Rgba } } | null = null;
  preRotateActions(
    actions,
    ["fall"],
    () => ({ image, at: [0, 0], pivot: [8, 8], maps }),
    (base, piece) => {
      added = piece;
      return base;
    },
    rotateNearest,
    "nn",
  );
  assert.ok(added);
  const turned = added as { image: Rgba; maps?: { normal: Rgba } };
  assert.ok(turned.maps);
  const { width: w, height: h, data } = turned.image;
  assert.equal(turned.maps.normal.width, w);
  // every drawn pixel has a normal; the bottom edge now faces right... (was the right edge: down)
  let bottom = -1;
  for (let y = h - 1; y >= 0 && bottom < 0; y--)
    if (data[(y * w + Math.floor(w / 2)) * 4 + 3]) bottom = y;
  const q = (bottom * w + Math.floor(w / 2)) * 4;
  assert.equal(turned.maps.normal.data[q + 3], 255);
  assert.ok(decodeUnit(turned.maps.normal.data[q + 1]) < -0.1, "faces down");
});

test("packMaps uses the atlas layout and alpha", () => {
  const atlas = makeRgba(4, 2);
  atlas.data.set([9, 9, 9, 255], 0);
  atlas.data.set([9, 9, 9, 200], 4 * 4);
  const maps = { normal: makeRgba(1, 1), height: makeRgba(1, 1) };
  maps.normal.data.set([10, 20, 30, 255]);
  maps.height.data.set([40, 40, 40, 255]);
  const out = packMaps(atlas, [{ maps, x: 0, y: 0 }]);
  assert.deepEqual([...out.normal.data.subarray(0, 4)], [10, 20, 30, 255]);
  assert.equal(out.height.data[0], 40);
  // a drawn pixel without maps faces the camera, flat; alpha follows the atlas
  assert.deepEqual([...out.normal.data.subarray(16, 20)], [128, 128, 255, 200]);
  assert.equal(out.height.data[19], 200);
});

test(".lpc keeps the maps; packCharacter carries pitch, lift and ground", async () => {
  const doc = { format: "lpc-extended" };
  const png = new Uint8Array([1, 2]);
  const back = await decodeLpc(
    await encodeLpc({
      doc,
      png,
      maps: { normal: new Uint8Array([3]), height: new Uint8Array([4]) },
    }),
  );
  assert.deepEqual([...back.maps!.normal], [3]);
  assert.deepEqual([...back.maps!.height], [4]);
  assert.equal(
    (await decodeLpc(await encodeLpc({ doc, png }))).maps,
    undefined,
  );

  const packed = packCharacter({
    pieces: { a: { rect: [0, 0, 2, 2], at: [0, 0], pivot: [1, 1] } },
    actions: {
      fall: {
        label: "Fall",
        loop: false,
        source: "extended",
        directions: {
          down: [
            { t: 100, layers: [{ p: "a" }] },
            {
              t: 100,
              layers: [{ p: "a" }, { p: "a" }],
              pitch: 90,
              lift: 3,
              points: { ground: [30, 60] },
            },
          ],
          up: [],
          left: [],
          right: [],
        },
      },
    },
  });
  assert.deepEqual(
    [...packed.frameLight],
    [0, 0, 32, 62, 90, 3, 30, 60, 90, 3, 30, 60],
  );
});
