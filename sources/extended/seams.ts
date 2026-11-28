// Seams between body pieces: where two pieces cut from different frames meet
// (hair from another frame next to the head, a torso next to legs), a gap of
// one or two transparent pixels can open. This finds those gaps in a composed
// frame and returns a patch that closes them with the colour next to the gap.
//
// Only gaps *between pieces that were not together* count: gaps inside one
// piece, or between pieces cut from the same frame and drawn the same way (an
// arm next to its torso), are the original LPC art and stay. Props (the
// weapons) do not count either, so a gun is never glued to the body.

import type { ExtendedLayer, Point } from "./format.ts";
import { CELL, makeRgba, type Rgba } from "./pixels.ts";

/**
 * A body piece as cut: its pixels, rest position in the cell, pivot, and the
 * frame it was cut from (`anim_dir_frame`).
 */
export type BodyPiece = {
  image: Rgba;
  at: Point;
  pivot: Point;
  source?: string;
};

/**
 * Which piece covers each pixel of the cell, for the body pieces: the index
 * into `layers` of the first layer that shows the same frame placed the same
 * way (pieces cut from one frame and drawn together keep its gaps), -1: none.
 * Every cell pixel centre is taken back through the layer's transform to the
 * piece, as a canvas without smoothing samples it, so turned and mirrored
 * pieces (an arm lifted to the grip) count too.
 */
export function layerMap(
  layers: readonly ExtendedLayer[],
  pieces: Readonly<Record<string, BodyPiece>>,
): Int16Array {
  const map = new Int16Array(CELL * CELL).fill(-1);
  const together = new Map<string, number>();
  layers.forEach((layer, i) => {
    const piece = pieces[layer.p];
    const sx = layer.sx ?? 1;
    const sy = layer.sy ?? 1;
    if (!piece || sx === 0 || sy === 0) return;
    const { image, pivot } = piece;
    const th = ((layer.r ?? 0) * Math.PI) / 180;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    // canvas order: translate(at + xy + pivot) rotate(r) scale(sx, sy)
    const ox = piece.at[0] + (layer.x ?? 0) + pivot[0];
    const oy = piece.at[1] + (layer.y ?? 0) + pivot[1];
    const toCell = (u: number, v: number): [number, number] => {
      const px = (u - pivot[0]) * sx;
      const py = (v - pivot[1]) * sy;
      return [ox + cos * px - sin * py, oy + sin * px + cos * py];
    };
    // where the frame the piece comes from lands: its origin and its axes
    const origin = toCell(-piece.at[0], -piece.at[1]);
    const axisX = toCell(1 - piece.at[0], -piece.at[1]);
    const axisY = toCell(-piece.at[0], 1 - piece.at[1]);
    const placed = [piece.source ?? `#${i}`, ...origin, ...axisX, ...axisY]
      .map((v) => (typeof v === "number" ? v.toFixed(3) : v))
      .join();
    if (!together.has(placed)) together.set(placed, i);
    const index = together.get(placed)!;
    const corners = [
      toCell(0, 0),
      toCell(image.width, 0),
      toCell(0, image.height),
      toCell(image.width, image.height),
    ];
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs)));
    const x1 = Math.min(CELL, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys)));
    const y1 = Math.min(CELL, Math.ceil(Math.max(...ys)));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const dx = x + 0.5 - ox;
        const dy = y + 0.5 - oy;
        const u = Math.floor(pivot[0] + (cos * dx + sin * dy) / sx);
        const v = Math.floor(pivot[1] + (-sin * dx + cos * dy) / sy);
        if (u < 0 || v < 0 || u >= image.width || v >= image.height) continue;
        if (image.data[(v * image.width + u) * 4 + 3] > 0) {
          map[y * CELL + x] = index;
        }
      }
    }
  });
  return map;
}

/**
 * The patch that closes the seams of one composed frame: transparent pixels
 * with body pixels of two different layers at most `maxGap` away on opposite
 * sides. Null when there is nothing to close.
 */
export function seamPatch(
  composite: Rgba,
  map: Int16Array,
  maxGap: number = 2,
): Rgba | null {
  const { data } = composite;
  // the body piece each opaque pixel belongs to: -1 transparent, -2 not body
  const owner = new Int16Array(CELL * CELL);
  for (let i = 0; i < CELL * CELL; i++) {
    owner[i] = data[i * 4 + 3] === 0 ? -1 : map[i] < 0 ? -2 : map[i];
  }
  // nearest opaque pixel from `i` stepping by (dx, dy) within maxGap: its
  // index if it is body, -1 otherwise; `dist` gets the steps taken
  let dist = 0;
  const near = (x: number, y: number, dx: number, dy: number): number => {
    for (let k = 1; k <= maxGap; k++) {
      const nx = x + dx * k;
      const ny = y + dy * k;
      if (nx < 0 || ny < 0 || nx >= CELL || ny >= CELL) return -1;
      const j = ny * CELL + nx;
      if (owner[j] !== -1) {
        dist = k;
        return owner[j] < 0 ? -1 : j;
      }
    }
    return -1;
  };
  let patch: Rgba | null = null;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const i = y * CELL + x;
      if (owner[i] !== -1) continue;
      let from = -1;
      for (let axis = 0; axis < 2 && from < 0; axis++) {
        const dx = axis === 0 ? 1 : 0;
        const dy = 1 - dx;
        const a = near(x, y, -dx, -dy);
        if (a < 0) continue;
        const da = dist;
        const b = near(x, y, dx, dy);
        if (b < 0 || owner[a] === owner[b]) continue;
        from = da <= dist ? a : b;
      }
      if (from < 0) continue;
      patch ??= makeRgba(CELL, CELL);
      patch.data.set(data.subarray(from * 4, from * 4 + 4), i * 4);
    }
  }
  return patch;
}
