// Lighting maps of the atlas pieces (see relief.ts and tools/extended/README.md,
// "Lighting maps"). The relief is computed on the whole source frame of a piece (a
// frame of the standard sheet), then cut with the piece's own mask: a piece keeps
// the normals it had inside the character, without false bevels where it was cut.
// Pre-turned pieces turn their maps with them (prerotate.ts).

import type { Point } from "./format.ts";
import { makeRgba, type Rgba } from "./pixels.ts";
import {
  decodeUnit,
  encodeRelief,
  encodeUnit,
  nearestFill,
  relief,
  RELIEF_PROFILES,
  type Relief,
} from "./relief.ts";

/**
 * Maps of one piece, the size of its image: `normal` RGB the encoded card normal,
 * `height` R the relief byte; A = 255 where the piece has a pixel.
 */
export type PieceMaps = { normal: Rgba; height: Rgba };

/** Where a piece's pixels were in its source frame: `at` is the piece's top-left in it. */
export type MapSource = { frame: Rgba; relief: Relief; at: Point };

function writeTexel(maps: PieceMaps, i: number, rel: Relief, q: number): void {
  const n = maps.normal.data;
  const h = maps.height.data;
  n[i] = encodeUnit(rel.normal[q * 3]);
  n[i + 1] = encodeUnit(rel.normal[q * 3 + 1]);
  n[i + 2] = encodeUnit(rel.normal[q * 3 + 2]);
  n[i + 3] = 255;
  h[i] = h[i + 1] = h[i + 2] = encodeRelief(rel.depth[q]);
  h[i + 3] = 255;
}

/**
 * The maps of a piece image: each pixel takes the relief of the same pixel of its
 * source frame when the frame shows it there (same colour); pixels the frame does not
 * show (hidden under another part, moved by a recipe) take the nearest one that it
 * does. Without a source, or when no pixel matches, the piece's own relief.
 */
export function pieceMaps(img: Rgba, source: MapSource | null): PieceMaps {
  const { width: w, height: h, data } = img;
  const maps = { normal: makeRgba(w, h), height: makeRgba(w, h) };
  const matched = new Uint8Array(w * h);
  const from = new Int32Array(w * h).fill(-1);
  let any = false;
  if (source) {
    const { frame, relief: rel, at } = source;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (!data[i + 3]) continue;
        const fx = at[0] + x;
        const fy = at[1] + y;
        if (fx < 0 || fy < 0 || fx >= frame.width || fy >= frame.height)
          continue;
        const q = fy * frame.width + fx;
        const f = frame.data;
        if (
          rel.valid[q] &&
          f[q * 4] === data[i] &&
          f[q * 4 + 1] === data[i + 1] &&
          f[q * 4 + 2] === data[i + 2] &&
          f[q * 4 + 3] === data[i + 3]
        ) {
          matched[y * w + x] = 1;
          from[y * w + x] = q;
          any = true;
        }
      }
  }
  if (!any) {
    const own = relief(
      img,
      source ? RELIEF_PROFILES.character : RELIEF_PROFILES.prop,
    );
    for (let q = 0; q < w * h; q++)
      if (data[q * 4 + 3]) writeTexel(maps, q * 4, own, q);
    return maps;
  }
  const near = nearestFill(matched, w, h);
  for (let q = 0; q < w * h; q++) {
    if (!data[q * 4 + 3]) continue;
    writeTexel(maps, q * 4, source!.relief, from[near[q]]);
  }
  return maps;
}

/**
 * Turns the encoded normals of `normal` (in place) as a layer drawn with rotation
 * `angle` (degrees, clockwise on screen) after mirroring x (`mx`) and/or y (`my`).
 */
export function turnNormals(
  normal: Rgba,
  angle: number,
  mx: boolean,
  my: boolean,
): void {
  const th = (angle * Math.PI) / 180;
  const c = Math.cos(th);
  const s = Math.sin(th);
  const d = normal.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let x = decodeUnit(d[i]);
    let y = decodeUnit(d[i + 1]);
    const z = decodeUnit(d[i + 2]);
    if (mx) x = -x;
    if (my) y = -y;
    // clockwise on the y-down screen: by -angle in card space (y up)
    const tx = c * x + s * y;
    const ty = -s * x + c * y;
    x = tx;
    y = ty;
    const l = Math.hypot(x, y, z) || 1;
    d[i] = encodeUnit(x / l);
    d[i + 1] = encodeUnit(y / l);
    d[i + 2] = encodeUnit(z / l);
  }
}

/** The relief of every frame of a sheet, computed once per frame. */
export class FrameReliefs {
  private readonly cache = new Map<string, MapSource>();
  private readonly sheet: Rgba;
  private readonly cell: number;

  constructor(sheet: Rgba, cell: number) {
    this.sheet = sheet;
    this.cell = cell;
  }

  /** The frame whose top-left is (sx, sy) in the sheet, with `at` the piece's top-left in it. */
  source(sx: number, sy: number, at: Point): MapSource | null {
    if (sx + this.cell > this.sheet.width || sy + this.cell > this.sheet.height)
      return null;
    const key = `${sx},${sy}`;
    let s = this.cache.get(key);
    if (!s) {
      const frame = makeRgba(this.cell, this.cell);
      for (let y = 0; y < this.cell; y++) {
        const o = ((sy + y) * this.sheet.width + sx) * 4;
        frame.data.set(
          this.sheet.data.subarray(o, o + this.cell * 4),
          y * this.cell * 4,
        );
      }
      s = { frame, relief: relief(frame), at: [0, 0] };
      this.cache.set(key, s);
    }
    return { ...s, at };
  }
}

/**
 * Packs piece maps like the colour atlas: same size, same rects; A is the atlas's alpha
 * (a pixel without maps gets a flat normal facing the camera and no relief).
 */
export function packMaps(
  atlas: Rgba,
  placed: readonly { maps: PieceMaps | undefined; x: number; y: number }[],
): PieceMaps {
  const normal = makeRgba(atlas.width, atlas.height);
  const height = makeRgba(atlas.width, atlas.height);
  for (const { maps, x, y } of placed) {
    if (!maps) continue;
    const { width: w, height: h } = maps.normal;
    for (let row = 0; row < h; row++) {
      const s = row * w * 4;
      const d = ((y + row) * atlas.width + x) * 4;
      normal.data.set(maps.normal.data.subarray(s, s + w * 4), d);
      height.data.set(maps.height.data.subarray(s, s + w * 4), d);
    }
  }
  const a = atlas.data;
  for (let i = 0; i < a.length; i += 4) {
    if (!normal.data[i + 3] && a[i + 3]) {
      normal.data[i] = normal.data[i + 1] = 128;
      normal.data[i + 2] = 255;
    }
    normal.data[i + 3] = a[i + 3];
    height.data[i + 3] = a[i + 3];
  }
  return { normal, height };
}
