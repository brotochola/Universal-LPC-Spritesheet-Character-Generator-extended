// Rotating pixel art. A layer turned by an angle that is not a quarter turn can be
// drawn three ways, and the generator offers them all:
//   - "nearest": the layer keeps its `r` and the canvas or the game rotates it with
//     nearest-neighbour sampling: crisp, but 1 px outlines break into steps;
//   - "bilinear": the piece is turned once, here, with bilinear filtering: smooth
//     but soft edges and blended colours;
//   - "rotsprite": the piece is turned once, here, with RotSprite (Xenowhirl): the
//     art is scaled 8x with Scale2x, sampled at the rotated position, and keeps its
//     palette and its outlines;
//   - "cleanedge": the piece is turned once with torcado's cleanEdge (clean-edge.ts).
// The turned pieces go into the atlas like any other piece, so every reader draws
// them without rotating anything.
//
// Geometry, the same as a canvas: `translate(pivot) rotate(angle) translate(-pivot)`,
// clockwise on screen (y grows down). `pivot` is in source pixels (pixel corners, as
// a layer's pivot). The result is the smallest image holding the turned rectangle,
// and `pivot` is where the source pivot lands in it, with the same fractional part,
// so a piece placed at `at + pivot - result.pivot` stays on the pixel grid. Every
// output pixel samples the source at its centre. Quarter turns are exact copies.

import type { Point } from "./format.ts";
import { makeRgba, type Rgba } from "./pixels.ts";

export const ROTATION_METHODS = [
  "nearest",
  "bilinear",
  "rotsprite",
  "cleanedge",
] as const;
export type RotationMethod = (typeof ROTATION_METHODS)[number];
export const DEFAULT_ROTATION: RotationMethod = "nearest";

export const isRotationMethod = (v: unknown): v is RotationMethod =>
  (ROTATION_METHODS as readonly unknown[]).includes(v);

/** A turned image and where the source pivot landed in it. */
export type Rotated = { image: Rgba; pivot: Point };

/** True when `angle` (degrees) is a whole number of quarter turns. */
export const isQuarterTurn = (angle: number): boolean =>
  Math.abs(angle / 90 - Math.round(angle / 90)) < 1e-9;

/** The output frame: size, and the pivot inside it. */
export function rotatedFrame(
  width: number,
  height: number,
  angle: number,
  pivot: Point,
): { width: number; height: number; pivot: Point } {
  const th = (angle * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [u, v] of [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ]) {
    const dx = u - pivot[0];
    const dy = v - pivot[1];
    xs.push(cos * dx - sin * dy);
    ys.push(sin * dx + cos * dy);
  }
  // keep the pivot's fractional part; snap corners that are a rounding error away
  const fx = pivot[0] - Math.floor(pivot[0]);
  const fy = pivot[1] - Math.floor(pivot[1]);
  const snap = (v: number) => Math.round(v * 1e6) / 1e6;
  const px = fx - Math.floor(snap(Math.min(...xs) + fx));
  const py = fy - Math.floor(snap(Math.min(...ys) + fy));
  return {
    width: Math.max(1, Math.ceil(snap(Math.max(...xs) + px))),
    height: Math.max(1, Math.ceil(snap(Math.max(...ys) + py))),
    pivot: [px, py],
  };
}

/**
 * Calls `sample(u, v, i)` for every output pixel with the source position (in
 * source pixels, continuous) its centre maps to; `i` is the output byte offset.
 */
export function eachOutputPixel(
  src: Rgba,
  angle: number,
  pivot: Point,
  sample: (out: Rgba, u: number, v: number, i: number) => void,
): Rotated {
  const frame = rotatedFrame(src.width, src.height, angle, pivot);
  const out = makeRgba(frame.width, frame.height);
  const th = (angle * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const dx = x + 0.5 - frame.pivot[0];
      const dy = y + 0.5 - frame.pivot[1];
      sample(
        out,
        cos * dx + sin * dy + pivot[0],
        -sin * dx + cos * dy + pivot[1],
        (y * out.width + x) * 4,
      );
    }
  }
  return { image: out, pivot: frame.pivot };
}

/** A quarter turn: an exact copy of every pixel. */
export function quarterTurn(src: Rgba, angle: number, pivot: Point): Rotated {
  const turns = ((Math.round(angle / 90) % 4) + 4) % 4;
  return eachOutputPixel(src, turns * 90, pivot, (out, u, v, i) => {
    const x = Math.floor(u + 1e-7);
    const y = Math.floor(v + 1e-7);
    if (x < 0 || y < 0 || x >= src.width || y >= src.height) return;
    const s = (y * src.width + x) * 4;
    out.data.set(src.data.subarray(s, s + 4), i);
  });
}

/** Nearest-neighbour rotation: what a canvas without smoothing draws. */
export function rotateNearest(src: Rgba, angle: number, pivot: Point): Rotated {
  if (isQuarterTurn(angle)) return quarterTurn(src, angle, pivot);
  return eachOutputPixel(src, angle, pivot, (out, u, v, i) => {
    const x = Math.floor(u);
    const y = Math.floor(v);
    if (x < 0 || y < 0 || x >= src.width || y >= src.height) return;
    const s = (y * src.width + x) * 4;
    out.data.set(src.data.subarray(s, s + 4), i);
  });
}

/**
 * Bilinear rotation, the way a GPU filters a premultiplied texture: the four
 * nearest texels weighted by distance, transparent outside the image.
 */
export function rotateBilinear(
  src: Rgba,
  angle: number,
  pivot: Point,
): Rotated {
  if (isQuarterTurn(angle)) return quarterTurn(src, angle, pivot);
  const d = src.data;
  const acc = [0, 0, 0, 0];
  const add = (x: number, y: number, w: number) => {
    if (w === 0 || x < 0 || y < 0 || x >= src.width || y >= src.height) return;
    const s = (y * src.width + x) * 4;
    const a = (d[s + 3] / 255) * w;
    acc[0] += d[s] * a;
    acc[1] += d[s + 1] * a;
    acc[2] += d[s + 2] * a;
    acc[3] += a;
  };
  return eachOutputPixel(src, angle, pivot, (out, u, v, i) => {
    const fu = u - 0.5;
    const fv = v - 0.5;
    const x0 = Math.floor(fu);
    const y0 = Math.floor(fv);
    const tx = fu - x0;
    const ty = fv - y0;
    acc[0] = acc[1] = acc[2] = acc[3] = 0;
    add(x0, y0, (1 - tx) * (1 - ty));
    add(x0 + 1, y0, tx * (1 - ty));
    add(x0, y0 + 1, (1 - tx) * ty);
    add(x0 + 1, y0 + 1, tx * ty);
    const alpha = acc[3];
    if (alpha <= 0) return;
    out.data[i] = Math.round(acc[0] / alpha);
    out.data[i + 1] = Math.round(acc[1] / alpha);
    out.data[i + 2] = Math.round(acc[2] / alpha);
    out.data[i + 3] = Math.round(alpha * 255);
  });
}

/** The pixels as 32-bit words, every transparent pixel the same word (0). */
function words(img: Rgba): Uint32Array {
  const out = new Uint32Array(img.width * img.height);
  const d = img.data;
  for (let i = 0; i < out.length; i++) {
    const s = i * 4;
    out[i] =
      d[s + 3] === 0
        ? 0
        : ((d[s] << 24) | (d[s + 1] << 16) | (d[s + 2] << 8) | d[s + 3]) >>> 0;
  }
  return out;
}

/**
 * Scale2x (EPX): every pixel becomes 2x2, and a corner takes the colour of its two
 * neighbours when they agree and the other two do not. No new colours.
 */
export function scale2x(src: Rgba): Rgba {
  const { width: w, height: h } = src;
  const out = makeRgba(w * 2, h * 2);
  const v = words(src);
  const at = (x: number, y: number) =>
    v[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const put = (x: number, y: number, fromX: number, fromY: number) => {
    const sx = Math.min(w - 1, Math.max(0, fromX));
    const sy = Math.min(h - 1, Math.max(0, fromY));
    const s = (sy * w + sx) * 4;
    out.data.set(src.data.subarray(s, s + 4), (y * w * 2 + x) * 4);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const A = at(x, y - 1); // up
      const B = at(x + 1, y); // right
      const C = at(x - 1, y); // left
      const D = at(x, y + 1); // down
      const ox = x * 2;
      const oy = y * 2;
      if (C === A && C !== D && A !== B) put(ox, oy, x, y - 1);
      else put(ox, oy, x, y);
      if (A === B && A !== C && B !== D) put(ox + 1, oy, x + 1, y);
      else put(ox + 1, oy, x, y);
      if (D === C && D !== B && C !== A) put(ox, oy + 1, x - 1, y);
      else put(ox, oy + 1, x, y);
      if (B === D && B !== A && D !== C) put(ox + 1, oy + 1, x, y + 1);
      else put(ox + 1, oy + 1, x, y);
    }
  }
  return out;
}

/**
 * RotSprite: Scale2x three times (8x), then every output pixel takes the 8x pixel
 * under its rotated centre. Keeps the palette; outlines stay continuous.
 */
export function rotSprite(src: Rgba, angle: number, pivot: Point): Rotated {
  if (isQuarterTurn(angle)) return quarterTurn(src, angle, pivot);
  const big = scale2x(scale2x(scale2x(src)));
  return eachOutputPixel(src, angle, pivot, (out, u, v, i) => {
    const x = Math.floor(u * 8);
    const y = Math.floor(v * 8);
    if (x < 0 || y < 0 || x >= big.width || y >= big.height) return;
    const s = (y * big.width + x) * 4;
    out.data.set(big.data.subarray(s, s + 4), i);
  });
}
