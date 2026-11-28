import { test } from "node:test";
import assert from "node:assert/strict";
import {
  distanceTransform,
  gaussBlur,
  NORMAL_MAP_DEFAULTS,
  normalAndHeightMaps,
  type Rgba,
} from "../../../sources/canvas/normal-map.ts";

const C: Record<string, number[]> = {
  "#": [20, 16, 24, 255],
  s: [240, 200, 170, 255],
  e: [40, 60, 120, 255],
  m: [150, 60, 60, 255],
  b: [40, 90, 200, 255],
  l: [230, 230, 90, 255],
  p: [60, 40, 30, 255],
};

/** A 16x16 figure: head with eyes and mouth, body with a badge, two legs. */
const FIGURE = [
  "................",
  ".....######.....",
  "....#ssssss#....",
  "...#ssssssss#...",
  "...#sseesses#...",
  "...#ssssssss#...",
  "....#ssmmss#....",
  ".....#ssss#.....",
  "....##bbbb##....",
  "...#bbbbbbbb#...",
  "..#bbbbllbbbb#..",
  "..#bbbbllbbbb#..",
  "...#bbbbbbbb#...",
  "....#pp##pp#....",
  "....#pp#.#pp#...",
  "................",
];

function art(rows: string[]): Rgba {
  const w = rows[0].length;
  const img = {
    width: w,
    height: rows.length,
    data: new Uint8ClampedArray(w * rows.length * 4),
  };
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (C[ch]) img.data.set(C[ch], (y * w + x) * 4);
    }),
  );
  return img;
}

// The normal map brotochola's generator (index.html, default settings) makes of
// FIGURE: its own output, read from the page in a browser.
const GOLDEN = [
  "857cff007d7cff006b90fc0057c5e3005ae9bc0067f6a70071fa9e007afc9b0083fc9b008efb9e009af6a700a6e8bd00a8c1e500928dfd00817bff00797cff00",
  "937afd006b7efd0039a4e3002dcfb6003de7a00052f497ff65fb93ff76fd92ff86fe91ff9afb93ffb0f397ffc6e4a000d5cbb900c49ee700917bfe006b79fd00",
  "a779f9004c80f40016a0c00015bda10023d596ff3be992ff56f791ff6ffd90ff89fe90ffa9f790ffc8e791ffe0d096ffedb8a200e79bc400ab7cf7005778f800",
  "b77bf2003481e6000a91ae0007a198ff0db493ff1dcd93ff3ae896ff5ff898ff8ffc98ffc5e895ffe7c892fff4af92fff99d99fff48eb100c17ded00477af200",
  "bd7fef002c7ee000077ea800028096ff018492ff038e96ff0aa3a2ff29c8baffb2dbc9fff6a1a0fffd8c93fffe8491fffd8097fff77eac00c97ee800407fee00",
  "b980f1003674e7000b67ac00075e97ff095592ff0d4b93ff163d9cff3821aeffab12b1ffe73a9afff44f92fff85991fff96198fff369b000bf77ee004481f000",
  "b379f4005c5df5001f44ba00163d9b00193692ff1f2e91ff2c2194ff530b9bffa1089bffd11f93ffe23090ffe93a92ffeb419c00df47bf009b61f8004b7af400",
  "b768f0009943ed005920cb002e24a400242a9600232991ff2d2093ff550a99ffa60898ffd01f92ffdd2a91ffde2c9600d226a600a322ce006246ed004869f000",
  "c95ce100c13ed700961ecf00421eb5001f329eff183996ff1d3297ff4613a1ffb712a1ffe13197ffe73996ffe1349effbe1fb600671fcf003d3fd700365ce100",
  "dd61d000d54acd00b130d6003a35ccff0e55a7ff085c9bff0b559cff2931b2ffd630b2fff4549cfff75b9bfff155a7ffc434ccff4e30d600294acd002261d000",
  "e974c700e368cc00bc56e8ff2a58d6ff0a65a9ff07629cff0c529dff3127afffce27affff3529dfff8619cfff563a8ffd351d4ff434fe5ff1c65cb001673c600",
  "e98ac700e590cb00ca8ce6ff3b61e6ff144eaeff163f9eff26289bff570a9dffa90b9dffd9299affe93e9dffe949acffc14ee1ff3279e4ff1888c9001587c500",
  "dd9dd100dfabc800d8abd0009976fcff3a2dc3ff351ea4ff47119aff690498ff960498ffba129affcc20a2ffc729bbff6b52f5ff1f94d000199dc5001c96cc00",
  "c6a4e300d8b3cc00ddb5c300daa5d100a253f2ff5a19c2ff5a0daaff7006a2ff8f06a3ffab0fa9ffb51dbdff7f41efff2592d70018a5c1001ba5c500299bd900",
  "a89df500cdb1d800d9bcc300d8c2bf00c9c6ccff9eb6eeff6a77fdff6c4bf2ff8e4bf300a879f8ff89b9f1ff4ccfd5ff2bc5c1ff1fb7be0023aacc003b9ae800",
  "908efd00b8a7eb00c7c5cf00bfdcbb00abecb20093f5ae0082f6ad007df6ae0080f6ae0083f6ae007af6ad0065f3af004ae6b60037cfc30036b2db005295f500",
].join("");

test("normal map: the same pixels as the original generator", () => {
  const { normal } = normalAndHeightMaps(art(FIGURE));
  const expected = Buffer.from(GOLDEN, "hex");
  let off = 0;
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(expected[i] - normal.data[i]) <= 1, `byte ${i}`);
    if (expected[i] !== normal.data[i]) off++;
  }
  assert.ok(off <= 4, `${off} bytes off by one`);
});

test("height map: grey, 0..255 over the figure, with its alpha", () => {
  const img = art(FIGURE);
  const { height } = normalAndHeightMaps(img);
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < 16 * 16; i++) {
    const p = i * 4;
    assert.equal(height.data[p + 3], img.data[p + 3]);
    assert.equal(height.data[p], height.data[p + 1]);
    assert.equal(height.data[p], height.data[p + 2]);
    if (img.data[p + 3]) {
      lo = Math.min(lo, height.data[p]);
      hi = Math.max(hi, height.data[p]);
    }
  }
  assert.equal(lo, 0);
  assert.equal(hi, 255);
});

test("a flat opaque image is flat: normals straight up, height mid grey", () => {
  const img = {
    width: 8,
    height: 8,
    data: new Uint8ClampedArray(8 * 8 * 4).fill(200),
  };
  const { normal, height } = normalAndHeightMaps(img);
  // no transparency: no bevel; one colour: no emboss
  assert.deepEqual([...normal.data.subarray(0, 4)], [128, 128, 255, 200]);
  assert.equal(height.data[0], 128);
});

test("the bevel tilts the edges outwards; inverting flips them", () => {
  const img = art(FIGURE);
  const { normal } = normalAndHeightMaps(img, { depth: 0 });
  // left edge of the body (x 3, y 10): the normal points left (red < 128)
  const left = (10 * 16 + 3) * 4;
  assert.ok(normal.data[left] < 128);
  const flipped = normalAndHeightMaps(img, { depth: 0, invertX: true }).normal;
  assert.ok(flipped.data[left] > 128);
  assert.equal(NORMAL_MAP_DEFAULTS.depth, 400);
});

test("helpers: distance transform and blur", () => {
  const src = new Uint8Array(5 * 5);
  src[12] = 1; // the centre
  const d = distanceTransform(5, 5, src);
  assert.equal(d[12], 0);
  assert.equal(d[0], Math.fround(Math.sqrt(8)));
  const flat = new Float32Array(9).fill(3);
  assert.deepEqual(
    [...gaussBlur(flat, 3, 3, 1)].map((v) => Math.round(v)),
    Array(9).fill(3),
  );
  assert.equal(gaussBlur(flat, 3, 3, 0), flat);
});
