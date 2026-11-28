import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanEdge,
  cleanEdgeSampler,
} from "../../../sources/extended/clean-edge.ts";
import {
  rotateNearest,
  rotSprite,
  type Rotated,
} from "../../../sources/extended/rotate.ts";
import { makeRgba, type Rgba } from "../../../sources/extended/pixels.ts";

const PALETTE: Record<string, number[]> = {
  "#": [20, 16, 24, 255], // outline
  s: [240, 200, 170, 255], // skin
  h: [200, 150, 120, 255], // shade
  r: [190, 40, 40, 255], // red
};
const OUTLINE = PALETTE["#"];

/** An image from rows of characters (see PALETTE), "." transparent. */
function art(rows: string[]): Rgba {
  const img = makeRgba(rows[0].length, rows.length);
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (PALETTE[ch]) img.data.set(PALETTE[ch], (y * img.width + x) * 4);
    }),
  );
  return img;
}

/** The rows of characters of an image ("?" for a colour not in PALETTE). */
function show(img: Rgba): string[] {
  const names = new Map(
    Object.entries(PALETTE).map(([ch, c]) => [c.join(), ch]),
  );
  const rows: string[] = [];
  for (let y = 0; y < img.height; y++) {
    let row = "";
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      row +=
        img.data[i + 3] === 0
          ? "."
          : (names.get(img.data.subarray(i, i + 4).join()) ?? "?");
    }
    rows.push(row);
  }
  return rows;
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

// a filled blob with a 1 px outline and long straight edges (like a torso)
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

// shading bands and a 2:1 slope inside an outline
const PATCH = art([
  "......####......",
  "....##ssss##....",
  "...#ssssssss#...",
  "..#sssshhssss#..",
  "..#ssshhhhsss#..",
  ".#ssshhhhhhsss#.",
  ".#sshhhrrhhhss#.",
  "#sshhhrrrrhhhss#",
  "#sshhrrrrrrhhss#",
  ".#shhhrrrrhhhs#.",
  ".#sshhhrrhhhss#.",
  "..#sshhhhhhss#..",
  "..##sssshhss##..",
  "....##ssssss#...",
  "......##ssss#...",
  "........####....",
]);

test("cleanEdge: quarter turns are exact copies", () => {
  // the pixel 5 px right of the pivot lands 5 px below it (its square turns too)
  const dot = makeRgba(8, 1);
  dot.data.set(PALETTE.s, 5 * 4);
  assert.deepEqual(opaqueAroundPivot(cleanEdge(dot, 90, [0, 0])), ["-1,5"]);
  assert.deepEqual(opaqueAroundPivot(cleanEdge(dot, -90, [0, 0])), ["0,-6"]);
  for (const angle of [90, 180, 270, -90, 360]) {
    const ce = cleanEdge(PATCH, angle, [8, 5]);
    const nn = rotateNearest(PATCH, angle, [8, 5]);
    assert.deepEqual(ce.pivot, nn.pivot);
    assert.deepEqual(show(ce.image), show(nn.image), `at ${angle}`);
  }
  const half = cleanEdge(BLOB, 180, [6, 6]);
  assert.deepEqual(px(half.image, 0, 2), px(BLOB, 11, 9));
});

// a red diagonal pair crossing a dark one, inside dark and at its edge
const KNOT = art([
  "##########",
  "####r#####",
  "###r######",
  "##########",
  "######r...",
  ".....r....",
  "..........",
]);

test("cleanEdge: adds no colour", () => {
  for (const angle of [10, 25, 30, 45, 55, 63, 80, -45, 133, 200])
    for (const src of [BLOB, PATCH, KNOT]) {
      const { image } = cleanEdge(src, angle, [5, 9]);
      const out = colours(image);
      for (const c of out) assert.ok(colours(src).has(c), `${c} at ${angle}`);
      assert.ok(out.size > 0);
    }
});

test("cleanEdge: a lone pixel lands where rotateNearest puts it", () => {
  const dot = makeRgba(9, 7);
  dot.data.set(PALETTE.s, (2 * 9 + 5) * 4);
  let seen = 0;
  for (const pivot of [
    [0, 0],
    [4.5, 3],
    [6, 2.5],
    [1.25, 6.75],
  ] as const)
    for (const angle of [10, 30, 45, 60, -33, 135, 200, 1, 89]) {
      const ce = cleanEdge(dot, angle, [pivot[0], pivot[1]]);
      const nn = rotateNearest(dot, angle, [pivot[0], pivot[1]]);
      assert.deepEqual(ce.pivot, nn.pivot);
      assert.deepEqual(
        opaqueAroundPivot(ce),
        opaqueAroundPivot(nn),
        `${angle} around ${pivot.join()}`,
      );
      seen += opaqueAroundPivot(ce).length;
    }
  // a turned pixel can miss every pixel centre, but most land on one
  assert.ok(seen > 30, `${seen}`);
});

test("cleanEdge: a 1 px outline stays in one piece; nearest breaks it", () => {
  let nearestPieces = 0;
  for (const pivot of [
    [6, 11],
    [6, 6],
    [3.5, 2],
  ] as const)
    for (const angle of [20, 25, 30, 45, 55, 70, 80, -30, -45, 133]) {
      const ce = cleanEdge(BLOB, angle, [pivot[0], pivot[1]]);
      const nn = rotateNearest(BLOB, angle, [pivot[0], pivot[1]]);
      const rs = rotSprite(BLOB, angle, [pivot[0], pivot[1]]);
      assert.equal(
        outlinePieces(ce.image),
        1,
        `${angle} around ${pivot.join()}`,
      );
      assert.ok(outlinePieces(ce.image) <= outlinePieces(rs.image));
      nearestPieces += outlinePieces(nn.image);
    }
  assert.ok(nearestPieces > 30 * 2, `nearest: ${nearestPieces} pieces`);
  // a 1 px diagonal line (on nothing, and over skin)
  const diagonal = art(
    Array.from({ length: 10 }, (_, y) =>
      Array.from({ length: 10 }, (_, x) => (x === y ? "#" : ".")).join(""),
    ),
  );
  const overSkin = art(show(diagonal).map((row) => row.replaceAll(".", "s")));
  for (const angle of [10, 20, 30, -25, 60])
    for (const line of [diagonal, overSkin])
      assert.equal(outlinePieces(cleanEdge(line, angle, [5, 5]).image), 1);
  // where a red diagonal crosses it, the dark one (the highest colour) goes on top
  const cross = art(
    show(overSkin).map((row, y) =>
      [...row].map((ch, x) => (x === 9 - y ? "r" : ch)).join(""),
    ),
  );
  for (const angle of [0.5, 10, 20, 30, -25, 60]) {
    const turned = cleanEdge(cross, angle, [5, 5]).image;
    assert.equal(outlinePieces(turned), 1, `${angle}`);
  }
});

// The real shader (torcado's cleanEdge page, rotation mode, highest colour
// [31, 23, 28] / 255, line width 1) on BLOB at 30° and PATCH at 63° around their
// centres, cut to the frame `rotatedFrame` gives.
test("cleanEdge: reproduces the shader", () => {
  const blob = cleanEdge(BLOB, 30, [6, 6]);
  assert.deepEqual(blob.pivot, [9, 9]);
  assert.deepEqual(show(blob.image), [
    "..................",
    "..................",
    ".......###........",
    ".....##ss##.......",
    ".....#sssss##.....",
    "....#ssssssss##...",
    "....#sssssssss#...",
    "...#sssssssssss#..",
    "..##sssssssssss#..",
    "..#sssssssssss##..",
    "..#sssssssssss#...",
    "...#sssssssss#....",
    "...##ssssssss#....",
    ".....##sssss#.....",
    ".......##ss##.....",
    "........###.......",
    "..................",
    "..................",
  ]);
  const patch = cleanEdge(PATCH, 63, [8, 8]);
  assert.deepEqual(patch.pivot, [11, 11]);
  assert.deepEqual(show(patch.image), [
    "......................",
    "......................",
    "......................",
    "......................",
    ".......########.......",
    "......#ssssssss#......",
    ".....##sshssssss##....",
    ".....#shhhhhhssss#....",
    "....##shhrhhhhhsss#...",
    "....#sshhrrrhhhhss#...",
    "....#shhrrrrrhhsss#...",
    "....#sshrrrrrhhsss#...",
    "....#sshrrrrrhhss#....",
    "....#sshhhrrhhsss#....",
    "....#sshhhhhhhss#.....",
    "....#ssssshhhss##.....",
    ".....#sssssssss#......",
    ".....##########.......",
    "......................",
    "......................",
    "......................",
    "......................",
  ]);
  // nearest differs from the shader on both
  assert.notDeepEqual(
    show(rotateNearest(BLOB, 30, [6, 6]).image),
    show(blob.image),
  );
  assert.notDeepEqual(
    show(rotateNearest(PATCH, 63, [8, 8]).image),
    show(patch.image),
  );
});

test("cleanEdge: options", () => {
  // the default highest colour is the dark outline: it wins a 1 px diagonal
  // against skin; with white highest the skin does
  const stairs = art(["ss##", "s##s", "##ss", "#sss"]);
  const outline = (o: Parameters<typeof cleanEdge>[3]) =>
    show(cleanEdge(stairs, 20, [2, 2], o).image)
      .join("")
      .split("#").length;
  assert.ok(outline({}) > outline({ highestColor: [255, 255, 255] }));
  // line width is clamped to the shader's 0.45-1.142 range
  const wide = cleanEdge(PATCH, 37, [8, 8], { lineWidth: 1.142 });
  assert.deepEqual(cleanEdge(PATCH, 37, [8, 8], { lineWidth: 5 }), wide);
  assert.notDeepEqual(cleanEdge(PATCH, 37, [8, 8], { lineWidth: 0.45 }), wide);
  // a similarity threshold merges skin and shade into one shape
  assert.notDeepEqual(
    cleanEdge(PATCH, 37, [8, 8], { similarThreshold: 0.4 }),
    cleanEdge(PATCH, 37, [8, 8]),
  );
});

test("cleanEdgeSampler: the texture clamps to its edge, nothing outside", () => {
  const sample = cleanEdgeSampler(PATCH);
  assert.equal(sample(-0.5, 3), -1);
  assert.equal(sample(3, 16.5), -1);
  assert.equal(sample(0, 8), -1); // a whole number belongs to the pixel before
  assert.equal(sample(0.5, 7.5), 7 * 16); // outline at the left edge
  assert.equal(sample(16, 8), 7 * 16 + 15); // the corner of pixel (15, 7)
});

test("cleanEdge: a 30x40 piece turns in well under 20 ms", () => {
  const piece = makeRgba(30, 40);
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 30; x++)
      piece.data.set(
        PATCH.data.subarray(
          ((y % 16) * 16 + (x % 16)) * 4,
          ((y % 16) * 16 + (x % 16)) * 4 + 4,
        ),
        (y * 30 + x) * 4,
      );
  cleanEdge(piece, 17, [15, 38]); // warm up
  const t0 = performance.now();
  for (let i = 0; i < 10; i++) cleanEdge(piece, 25 + i, [15, 38]);
  const ms = (performance.now() - t0) / 10;
  assert.ok(ms < 20, `${ms.toFixed(1)} ms`);
});
