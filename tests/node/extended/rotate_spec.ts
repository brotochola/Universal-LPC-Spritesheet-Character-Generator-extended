import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isQuarterTurn,
  isRotationMethod,
  rotatedFrame,
  rotateBilinear,
  rotateNearest,
  rotSprite,
  scale2x,
  type Rotated,
} from "../../../sources/extended/rotate.ts";
import { makeRgba, type Rgba } from "../../../sources/extended/pixels.ts";

const OUTLINE = [20, 16, 24, 255];
const SKIN = [240, 200, 170, 255];

/** An image from rows of characters: "#" outline, "s" skin, "." transparent. */
function art(rows: string[]): Rgba {
  const img = makeRgba(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c = ch === "#" ? OUTLINE : ch === "s" ? SKIN : null;
      if (c) img.data.set(c, (y * img.width + x) * 4);
    }),
  );
  return img;
}

const px = (img: Rgba, x: number, y: number) => [
  ...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4),
];

/** Where the opaque pixels are, relative to the pivot. */
function opaqueAroundPivot({ image, pivot }: Rotated): string[] {
  const out: string[] = [];
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++)
      if (image.data[(y * image.width + x) * 4 + 3] > 0)
        out.push(`${x - pivot[0]},${y - pivot[1]}`);
  return out.sort();
}

function colours(img: Rgba): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < img.data.length; i += 4)
    if (img.data[i + 3] > 0) out.add(img.data.subarray(i, i + 4).join());
  return out;
}

/** 8-connected groups of outline pixels: a broken outline has more of them. */
function outlinePieces(img: Rgba): number {
  const seen = new Uint8Array(img.width * img.height);
  const isOutline = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < img.width &&
    y < img.height &&
    px(img, x, y).join() === OUTLINE.join();
  let groups = 0;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      if (!isOutline(x, y) || seen[y * img.width + x]) continue;
      groups++;
      const stack = [[x, y]];
      seen[y * img.width + x] = 1;
      while (stack.length) {
        const [cx, cy] = stack.pop()!;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (isOutline(nx, ny) && !seen[ny * img.width + nx]) {
              seen[ny * img.width + nx] = 1;
              stack.push([nx, ny]);
            }
          }
      }
    }
  return groups;
}

// a filled, outlined blob with a long straight edge (like a torso)
const BLOB = art([
  "..########..",
  ".#ssssssss#.",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  "#ssssssssss#",
  ".#ssssssss#.",
  "..########..",
]);

test("rotation methods: the names the app accepts", () => {
  for (const m of ["nearest", "bilinear", "rotsprite", "cleanedge"])
    assert.equal(isRotationMethod(m), true);
  assert.equal(isRotationMethod("smooth"), false);
  assert.equal(isQuarterTurn(-90), true);
  assert.equal(isQuarterTurn(180), true);
  assert.equal(isQuarterTurn(45), false);
});

test("rotatedFrame: holds the turned rectangle, pivot keeps its fraction", () => {
  assert.deepEqual(rotatedFrame(10, 4, 0, [0, 0]), {
    width: 10,
    height: 4,
    pivot: [0, 0],
  });
  // a quarter turn clockwise: x goes down, y goes left
  assert.deepEqual(rotatedFrame(10, 4, 90, [0, 0]), {
    width: 4,
    height: 10,
    pivot: [4, 0],
  });
  const f = rotatedFrame(9, 30, 45, [4.5, 29]);
  assert.equal(f.pivot[0] % 1, 0.5);
  assert.equal(f.pivot[1] % 1, 0);
  assert.ok(f.width >= 27 && f.height >= 24);
});

test("quarter turns are exact in every method", () => {
  // the pixel 5 px right of the pivot lands 5 px below it (its square turns too)
  const dot = makeRgba(8, 1);
  dot.data.set(SKIN, 5 * 4);
  for (const rotate of [rotateNearest, rotateBilinear, rotSprite]) {
    assert.deepEqual(opaqueAroundPivot(rotate(dot, 90, [0, 0])), ["-1,5"]);
    assert.deepEqual(opaqueAroundPivot(rotate(dot, -90, [0, 0])), ["0,-6"]);
    const half = rotate(BLOB, 180, [6, 6]);
    assert.deepEqual(px(half.image, 0, 2), px(BLOB, 11, 9));
  }
});

test("scale2x: doubles, rounds corners, adds no colour", () => {
  const big = scale2x(BLOB);
  assert.equal(big.width, 24);
  assert.equal(big.height, 24);
  assert.deepEqual(colours(big), colours(BLOB));
  // the outline's corner pixel at (1, 1) gets rounded: its outer quarter turns
  // transparent and its inner quarter skin
  assert.deepEqual(px(big, 2, 2), [0, 0, 0, 0]);
  assert.deepEqual(px(big, 3, 3), SKIN);
  assert.deepEqual(px(big, 3, 2), OUTLINE);
  // a flat edge stays as it was
  assert.deepEqual(px(big, 0, 10), OUTLINE);
  assert.deepEqual(px(big, 2, 10), SKIN);
});

test("RotSprite keeps the palette and the outline whole; nearest breaks it", () => {
  for (const angle of [20, 25, 45, 55, 70, 80, -45]) {
    const rs = rotSprite(BLOB, angle, [6, 11]);
    const nn = rotateNearest(BLOB, angle, [6, 11]);
    assert.deepEqual(colours(rs.image), colours(BLOB), `palette at ${angle}`);
    assert.deepEqual(colours(nn.image), colours(BLOB));
    assert.ok(
      outlinePieces(rs.image) <= outlinePieces(nn.image),
      `outline at ${angle}: ${outlinePieces(rs.image)} vs ${outlinePieces(nn.image)}`,
    );
    // at 45° a 1 px outline is only 0.7 px wide on the pixel grid: a few gaps stay
    if (Math.abs(angle) !== 45)
      assert.equal(
        outlinePieces(rs.image),
        1,
        `one closed outline at ${angle}`,
      );
  }
});

test("bilinear blends: new colours and soft alpha at the edges", () => {
  const bl = rotateBilinear(BLOB, 30, [6, 6]);
  assert.ok(colours(bl.image).size > colours(BLOB).size);
  let soft = 0;
  for (let i = 3; i < bl.image.data.length; i += 4)
    if (bl.image.data[i] > 0 && bl.image.data[i] < 255) soft++;
  assert.ok(soft > 0);
});

test("the turned image lands where a canvas would draw it", () => {
  // nearest must match the canvas transform: a pixel's centre maps through it
  const r = rotateNearest(BLOB, 30, [6, 11]);
  const th = (30 * Math.PI) / 180;
  // the source pixel (6, 0) (top outline) goes to pivot + R(30) * (6.5 - 6, 0.5 - 11)
  const dx = 0.5;
  const dy = -10.5;
  const x = Math.floor(r.pivot[0] + Math.cos(th) * dx - Math.sin(th) * dy);
  const y = Math.floor(r.pivot[1] + Math.sin(th) * dx + Math.cos(th) * dy);
  assert.deepEqual(px(r.image, x, y), OUTLINE);
});
