// cleanEdge rotation: a CPU port of torcado's cleanEdge pixel-art shader, in its
// rotation mode (2:1 slopes on, CLEANUP defined).
//   https://torcado.com/cleanEdge/
//   https://gist.github.com/torcado194/e2794f5a4b22049ac0a41f972d14c329
//
// Every output pixel looks at the source pixel under its rotated centre and the 20
// around it, finds the edges that cross that pixel (45° and 2:1 slopes), and takes
// the colour of the side its centre falls on. The result keeps the palette, and
// outlines turn into clean diagonals instead of nearest-neighbour steps.
//
// The port follows the shader as the cleanEdge page runs it: the texture is
// premultiplied and clamped to its edge, `px = ceil(fragCoord)` and
// `local = fract(fragCoord)`, where fragCoord is the rotated source position in
// source pixels. The geometry is rotate.ts's (see `rotateNearest`).
//
// MIT License
//
// Copyright (c) 2022 torcado
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in
// the Software without restriction, including without limitation the rights to
// use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
// the Software, and to permit persons to whom the Software is furnished to do so,
// subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
// FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
// IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
// CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

import type { Point } from "./format.ts";
import type { Rgba } from "./pixels.ts";
import {
  eachOutputPixel,
  isQuarterTurn,
  quarterTurn,
  type Rotated,
} from "./rotate.ts";

export type CleanEdgeOptions = {
  /**
   * The colour that wins where two shapes overlap (RGB, 0-255); other colours rank
   * by their distance to it. torcado recommends the outline colour.
   */
  highestColor?: readonly [number, number, number];
  /** Width of the diagonal edges, clamped to 0.45-1.142 as the shader does. */
  lineWidth?: number;
  /** Colour distance (RGBA, 0-1 per channel) under which two colours count as one. */
  similarThreshold?: number;
};

/** A dark LPC outline: LPC art is outlined in dark colours. */
export const CLEAN_EDGE_HIGHEST_COLOR: readonly [number, number, number] = [
  31, 23, 28,
];

/**
 * Rotates `src` by `angle` degrees (clockwise) around `pivot` with cleanEdge. Same
 * frame and pivot as `rotateNearest`; quarter turns are exact copies.
 */
export function cleanEdge(
  src: Rgba,
  angle: number,
  pivot: Point,
  options: CleanEdgeOptions = {},
): Rotated {
  if (isQuarterTurn(angle)) return quarterTurn(src, angle, pivot);
  const sample = cleanEdgeSampler(src, options);
  return eachOutputPixel(src, angle, pivot, (out, u, v, i) => {
    const t = sample(u, v);
    if (t < 0) return;
    out.data.set(src.data.subarray(t * 4, t * 4 + 4), i);
  });
}

/**
 * The shader's fragment program over `src`: maps a source position (fragCoord, in
 * source pixels) to the index of the source pixel whose colour it draws, or -1
 * when that is transparent or outside the image.
 */
export function cleanEdgeSampler(
  src: Rgba,
  options: CleanEdgeOptions = {},
): (u: number, v: number) => number {
  const { width: w, height: h, data } = src;
  const n = w * h;
  const [hr, hg, hb] = (options.highestColor ?? CLEAN_EDGE_HIGHEST_COLOR).map(
    (c) => c / 255,
  );
  const threshold = Math.max(0, options.similarThreshold ?? 0);
  // SLOPE is always on in rotation mode
  const lineWidth = Math.max(0.45, Math.min(1.142, options.lineWidth ?? 1));
  const halfWidth = lineWidth / 2;

  // the texture, premultiplied on upload; `id` is the same for equal texels
  const col = new Float64Array(n * 4);
  const alpha = new Float64Array(n);
  const toHighest = new Float64Array(n);
  const id = new Int32Array(n);
  const ids = new Map<number, number>();
  for (let t = 0; t < n; t++) {
    const s = t * 4;
    const a = data[s + 3];
    const r = Math.round((data[s] * a) / 255);
    const g = Math.round((data[s + 1] * a) / 255);
    const b = Math.round((data[s + 2] * a) / 255);
    col[s] = r / 255;
    col[s + 1] = g / 255;
    col[s + 2] = b / 255;
    col[s + 3] = alpha[t] = a / 255;
    toHighest[t] = Math.hypot(col[s] - hr, col[s + 1] - hg, col[s + 2] - hb);
    const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    let k = ids.get(key);
    if (k === undefined) ids.set(key, (k = ids.size));
    id[t] = k;
  }
  // texels whose 5x5 block (clamped) is one colour: every texel the shader reads
  // there is that colour, so it draws it
  const flat = new Uint8Array(n);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = id[y * w + x];
      let same = true;
      for (let dy = -2; dy <= 2 && same; dy++) {
        const row = Math.min(h - 1, Math.max(0, y + dy)) * w;
        for (let dx = -2; dx <= 2 && same; dx++)
          same = id[row + Math.min(w - 1, Math.max(0, x + dx))] === k;
      }
      flat[y * w + x] = same ? 1 : 0;
    }

  /** Colour distance (RGBA). */
  const cd = (p: number, q: number): number => {
    if (id[p] === id[q]) return 0;
    const i = p * 4;
    const j = q * 4;
    const dr = col[i] - col[j];
    const dg = col[i + 1] - col[j + 1];
    const db = col[i + 2] - col[j + 2];
    const da = col[i + 3] - col[j + 3];
    return Math.sqrt(dr * dr + dg * dg + db * db + da * da);
  };
  // equal premultiplied texels (all transparent ones among them) are similar
  const similar = (p: number, q: number): boolean =>
    id[p] === id[q] || (threshold > 0 && cd(p, q) <= threshold);
  const similar3 = (p: number, q: number, r: number): boolean =>
    similar(p, q) && similar(q, r);
  const similar4 = (p: number, q: number, r: number, s: number): boolean =>
    similar(p, q) && similar(q, r) && similar(r, s);
  const higher = (p: number, q: number): boolean => {
    if (similar(p, q)) return false;
    if (alpha[p] === alpha[q]) return toHighest[p] < toHighest[q];
    return alpha[p] > alpha[q];
  };

  // the current pixel: where in it (local), its quadrant (pointDir), and the
  // point as the current slice flips it
  let lx = 0;
  let ly = 0;
  let pdx = 1;
  let pdy = 1;
  let ptX = 0;
  let ptY = 0;

  /**
   * distToLine(point, center + (ax, ay) * pointDir, center + (bx, by) * pointDir,
   * sign * pointDir): signed distance from the point to that line.
   */
  const line = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    sign: number,
  ): number => {
    const p1x = 0.5 + ax * pdx;
    const p1y = 0.5 + ay * pdy;
    const perpX = (by - ay) * pdy;
    const perpY = -(bx - ax) * pdx;
    const side = perpX * sign * pdx + perpY * sign * pdy > 0 ? 1 : -1;
    return (
      (side * (perpX * (p1x - ptX) + perpY * (p1y - ptY))) /
      Math.hypot(perpX, perpY)
    );
  };

  /** The shader's sliceDist, based on the down-forward direction. */
  const slice = (
    mx: number,
    my: number,
    ub: number,
    u: number,
    uf: number,
    uff: number,
    b: number,
    c: number,
    f: number,
    ff: number,
    db: number,
    d: number,
    df: number,
    dff: number,
    ddb: number,
    dd: number,
    ddf: number,
  ): number => {
    ptX = mx * (lx - 0.5) + 0.5; // flip point
    ptY = my * (ly - 0.5) + 0.5;

    // edge detection
    const distAgainst =
      4 * cd(f, d) + cd(uf, c) + cd(c, db) + cd(ff, df) + cd(df, dd);
    const distTowards =
      4 * cd(c, df) + cd(u, f) + cd(f, dff) + cd(b, d) + cd(d, ddf);
    let shouldSlice =
      distAgainst < distTowards ||
      (distAgainst < distTowards + 0.001 && !higher(c, f)); // equivalent edges
    if (similar4(f, d, b, u) && similar4(uf, df, db, ub) && !similar(c, f))
      shouldSlice = false; // checkerboard
    if (!shouldSlice) return -1;

    let dist: number;
    let flip = false;
    if (similar3(f, d, db) && !similar3(f, d, b) && !similar(uf, db)) {
      // lower shallow 2:1 slant
      if (!(similar(c, df) && higher(c, f))) {
        if (higher(c, f)) flip = true;
        if (similar(u, f) && !similar(c, df) && !higher(c, u)) flip = true;
      }
      dist = flip
        ? lineWidth - line(1.5, -1, -0.5, 0, -1)
        : line(1.5, 0, -0.5, 1, 1);
      // CLEANUP: slant transitions
      if (
        !flip &&
        similar(c, uf) &&
        !(similar3(c, uf, uff) && !similar3(c, uf, ff) && !similar(d, uff))
      )
        dist = Math.min(dist, line(2, -1, 0, 1, 1));
      dist -= halfWidth;
      return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
    }
    if (similar3(uf, f, d) && !similar3(u, f, d) && !similar(uf, db)) {
      // forward steep 2:1 slant
      if (!(similar(c, df) && higher(c, d))) {
        if (higher(c, d)) flip = true;
        if (similar(b, d) && !similar(c, df) && !higher(c, d)) flip = true;
      }
      dist = flip
        ? lineWidth - line(0, -0.5, -1, 1.5, -1)
        : line(1, -0.5, 0, 1.5, 1);
      // CLEANUP: slant transitions
      if (
        !flip &&
        similar(c, db) &&
        !(similar3(c, db, ddb) && !similar3(c, db, dd) && !similar(f, ddb))
      )
        dist = Math.min(dist, line(1, 0, -1, 2, 1));
      dist -= halfWidth;
      return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
    }
    if (similar(f, d)) {
      // 45° diagonal
      if (similar(c, df) && higher(c, f)) {
        // a line against a triple colour stripe
        if (!similar(c, dd) && !similar(c, ff)) flip = true;
      } else {
        if (higher(c, f)) flip = true;
        if (!similar(c, b) && similar4(b, f, d, u)) flip = true;
      }
      // a single pixel 2:1 slope
      if (
        ((similar(f, db) && similar3(u, f, df)) ||
          (similar(uf, d) && similar3(b, d, df))) &&
        !similar(c, df)
      )
        flip = true;
      dist = flip ? lineWidth - line(1, -1, -1, 1, -1) : line(1, 0, 0, 1, 1);
      // CLEANUP: slant transitions (SLOPE is on)
      if (
        !flip &&
        similar3(c, uf, uff) &&
        !similar3(c, uf, ff) &&
        !similar(d, uff)
      )
        dist = Math.max(dist, line(1.5, 0, -0.5, 1, 1)); // shallow
      if (
        !flip &&
        similar3(ddb, db, c) &&
        !similar3(dd, db, c) &&
        !similar(ddb, f)
      )
        dist = Math.max(dist, line(1, -0.5, 0, 1.5, 1)); // steep
      dist -= halfWidth;
      return dist <= 0 ? (cd(c, f) <= cd(c, d) ? f : d) : -1;
    }
    if (similar3(ff, df, d) && !similar3(ff, df, c) && !similar(uff, d)) {
      // far corner of a shallow slant
      if (!(similar(f, dff) && higher(f, ff))) {
        if (higher(f, ff)) flip = true;
        if (similar(uf, ff) && !similar(f, dff) && !higher(f, uf)) flip = true;
      }
      dist = flip
        ? lineWidth - line(2.5, -1, 0.5, 0, -1)
        : line(2.5, 0, 0.5, 1, 1);
      dist -= halfWidth;
      return dist <= 0 ? (cd(f, ff) <= cd(f, df) ? ff : df) : -1;
    }
    if (similar3(f, df, dd) && !similar3(c, df, dd) && !similar(f, ddb)) {
      // far corner of a steep slant
      if (!(similar(d, ddf) && higher(d, dd))) {
        if (higher(d, dd)) flip = true;
        if (similar(db, dd) && !similar(d, ddf) && !higher(d, dd)) flip = true;
      }
      dist = flip
        ? lineWidth - line(0, 0.5, -1, 2.5, -1)
        : line(1, 0.5, 0, 2.5, 1);
      dist -= halfWidth;
      return dist <= 0 ? (cd(d, df) <= cd(d, dd) ? df : dd) : -1;
    }
    return -1;
  };

  return (fx: number, fy: number): number => {
    if (!(fx > 0 && fy > 0 && fx <= w && fy <= h)) return -1;
    // texture((px + o * pointDir) / (iResolution + 0.5)) with px = ceil(fragCoord),
    // NEAREST and CLAMP_TO_EDGE is the texel px - 1 + o * pointDir, clamped to the
    // image, and local = fract(fragCoord). On a whole number (at 45° with a
    // whole-pixel pivot, a row of output pixels lands on one) px - 1 is the pixel
    // before it but fract is 0, a whole pixel off: local is 1 there instead
    const cx = Math.ceil(fx) - 1;
    const cy = Math.ceil(fy) - 1;
    if (flat[cy * w + cx]) return alpha[cy * w + cx] === 0 ? -1 : cy * w + cx;
    lx = fx - cx;
    ly = fy - cy;
    pdx = lx >= 0.5 ? 1 : -1; // round(local) * 2 - 1
    pdy = ly >= 0.5 ? 1 : -1;
    const tx = (o: number) => Math.min(w - 1, Math.max(0, cx + o * pdx));
    const ty = (o: number) => Math.min(h - 1, Math.max(0, cy + o * pdy)) * w;
    const xb2 = tx(-2);
    const xb = tx(-1);
    const x0 = tx(0);
    const xf = tx(1);
    const xf2 = tx(2);
    const yu2 = ty(-2);
    const yu = ty(-1);
    const y0 = ty(0);
    const yd = ty(1);
    const yd2 = ty(2);

    const uub = yu2 + xb;
    const uu = yu2 + x0;
    const uuf = yu2 + xf;
    const ubb = yu + xb2;
    const ub = yu + xb;
    const u = yu + x0;
    const uf = yu + xf;
    const uff = yu + xf2;
    const bb = y0 + xb2;
    const b = y0 + xb;
    const c = y0 + x0;
    const f = y0 + xf;
    const ff = y0 + xf2;
    const dbb = yd + xb2;
    const db = yd + xb;
    const d = yd + x0;
    const df = yd + xf;
    const dff = yd + xf2;
    const ddb = yd2 + xb;
    const dd = yd2 + x0;
    const ddf = yd2 + xf;

    // corner, back and up slices: slices from the neighbours only reach these
    // three quadrants
    let t = c;
    const cCol = slice(
      1,
      1,
      ub,
      u,
      uf,
      uff,
      b,
      c,
      f,
      ff,
      db,
      d,
      df,
      dff,
      ddb,
      dd,
      ddf,
    );
    if (cCol >= 0) t = cCol;
    const bCol = slice(
      -1,
      1,
      uf,
      u,
      ub,
      ubb,
      f,
      c,
      b,
      bb,
      df,
      d,
      db,
      dbb,
      ddf,
      dd,
      ddb,
    );
    if (bCol >= 0) t = bCol;
    const uCol = slice(
      1,
      -1,
      db,
      d,
      df,
      dff,
      b,
      c,
      f,
      ff,
      ub,
      u,
      uf,
      uff,
      uub,
      uu,
      uuf,
    );
    if (uCol >= 0) t = uCol;
    return alpha[t] === 0 ? -1 : t;
  };
}
