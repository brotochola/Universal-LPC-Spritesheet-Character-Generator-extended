/**
 * The data side of the WebGL2 crowd renderer (`gpu-crowd.ts`): packs one lpc-extended
 * character (the JSON of a `.lpc` file or of a PNG + JSON export) into the static tables the
 * vertex shader reads, and lays out the per-character instance data. No DOM, no WebGL: the
 * Node spec (`tests/node/scripts/profile/gpu-crowd-pack_spec.ts`) tests every byte.
 *
 * Static tables (uploaded once per character file; textures `TABLE_WIDTH` texels wide, read
 * with `texelFetch(table, ivec2(i % TABLE_WIDTH, i / TABLE_WIDTH))`):
 *
 * - **layers**, RGBA32UI, 16 bytes per (clip, frame, layer), frames of a clip in a row:
 *   - `x` = atlas x | atlas y << 16 (u16 each)
 *   - `y` = w | h << 12 (u12 each, 0x0 for a piece the JSON does not have: nothing drawn)
 *          | alpha << 24 (u8, `(a * 255) | 0`, as Pixi's Particle stores it)
 *   - `z` = origin x | origin y << 16: where the piece's top-left lands in the 64x64 cell,
 *          rotation and pivot baked in (s16 each, in 1/16 px)
 *   - `w` = the quad's two edge directions, `U` = M·(1, 0) and `V` = M·(0, 1) for
 *          M = rotate(r)·scale(sx, sy), as 2-bit codes (value + 1) of Ux, Uy, Vx, Vy in bits
 *          0-7; bit 8 `GENERAL`; bit 9 `TRANSLUCENT`; bits 12-31 the GENERAL layer's row in
 *          the side table.
 *   A layer turned by quarter turns and mirrored by ±1 scales (every layer the generator
 *   writes: RotSprite pre-turns the other angles) has an integer M and an integer origin, so
 *   corner (cx, cy) of the piece is exactly `origin + U·cx + V·cy`.
 *   Any other `r`, `sx` or `sy` (or an origin off the 1/16 px grid) is `GENERAL`: the shader
 *   then places it from its side-table row with Pixi's own arithmetic.
 * - **side**, RGBA32F, 32 bytes (2 texels) per GENERAL layer: (px, py, pivot x, pivot y),
 *   (r in radians, sx, sy, 0) with (px, py) = at + (x, y) + pivot, the pivot in the cell.
 *   Empty for the generator's exports.
 * - **clips**, RGBA32UI, 16 bytes per clip (one action in one direction):
 *   `x` = first LUT slot, `y` = slot length q (ms, u16) | loop << 16 | translucent << 17,
 *   `z` = duration (ms), `w` = loop start (ms, the end of frame `loopFrom - 1`).
 * - **lut**, R32UI, 4 bytes per slot: the frame shown during [s·q, (s+1)·q) ms of the clip,
 *   as a frame word (first layer | layer count << 24), then one slot for the held last frame
 *   (`t >= duration` of a one-shot). q is the GCD of the clip's frame durations, so every
 *   frame boundary is a slot boundary and the lookup is exact: one fetch, no search.
 *
 * Per character (instance data, written only when it changes, `vertexAttribDivisor(L)`):
 * `POS` (8 B: x, y as f32, the top-left of the 64x64 cell in the world, like
 * `ExtendedCharacter.x`/`y`), `ANIM` (8 B: start ms as u32 | clip u16 | playback rate f16),
 * and for the variants: `VEL` (8 B: vx, vy f32 px/s, position from the clock) or
 * `FRAME` (4 B: the frame word the CPU computed).
 */

import type {
  ExtendedDirection,
  ExtendedDocument,
  ExtendedFrame,
  ExtendedLayer,
} from "../../sources/extended/format.ts";

/** Width of every data texture, in texels (WebGL2 guarantees 2048). */
export const TABLE_WIDTH = 2048;
export const CELL = 64;
export const DIRECTIONS: readonly ExtendedDirection[] = [
  "up",
  "left",
  "down",
  "right",
];

/** Layer word `w` flags. */
export const LAYER_GENERAL = 0x100;
export const LAYER_TRANSLUCENT = 0x200;
/** Clip word `y` flags. */
export const CLIP_LOOP = 0x10000;
export const CLIP_TRANSLUCENT = 0x20000;

/** Largest layer count of one frame (8 bits of a frame word). */
export const MAX_FRAME_LAYERS = 255;
/** Largest number of layers in a character file (24 bits of a frame word). */
export const MAX_LAYERS = 0xffffff;
/** Origins are stored in 1/16 px. */
export const ORIGIN_UNIT = 16;
/** Where a frame without `points.ground` stands: the soles of LPC's standing frames. */
export const DEFAULT_GROUND: readonly [number, number] = [32, 62];

/** Bytes per character of each instance stream. */
export const INSTANCE_BYTES = {
  /** x, y (f32): the cell's top-left in the world. */
  pos: 8,
  /** start (u32 ms), clip (u16) | rate (f16). */
  anim: 8,
  /** vx, vy (f32, px/s): `gpu-motion`. */
  vel: 8,
  /** The frame word (u32): `gpu-cpuframe`. */
  frame: 4,
} as const;

// ---- frame words and the frame-index rule ------------------------------------------

/** A frame's layers: its first row in the layer table and how many layers it draws. */
export function frameWord(first: number, count: number): number {
  if (!Number.isInteger(first) || first < 0 || first > MAX_LAYERS)
    throw new Error(`Layer index ${first} out of range`);
  if (!Number.isInteger(count) || count < 0 || count > MAX_FRAME_LAYERS)
    throw new Error(`A frame of ${count} layers (at most ${MAX_FRAME_LAYERS})`);
  return (first | (count << 24)) >>> 0;
}

export function frameFirst(word: number): number {
  return word & 0xffffff;
}

export function frameCount(word: number): number {
  return word >>> 24;
}

/**
 * `ExtendedClip.indexAt` of the reader (tools/extended-viewer/index.html): the frame shown
 * `ms` after the start, from the frame end times; a loop restarts at `loopStart`, a one-shot
 * holds its last frame.
 */
export function indexAt(
  ends: ArrayLike<number>,
  loop: boolean,
  loopStart: number,
  ms: number,
): number {
  const last = ends.length - 1;
  const duration = ends[last];
  const t =
    loop && ms >= duration
      ? loopStart + ((ms - loopStart) % (duration - loopStart))
      : ms;
  let i = 0;
  while (i < last && t >= ends[i]) i++;
  return i;
}

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

// ---- half floats ---------------------------------------------------------------------

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** IEEE 754 half-float bits of `v`, rounded to nearest even (GLSL `unpackHalf2x16` reads them). */
export function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0); // inf / NaN
  const e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00; // overflow: inf
  if (e <= 0) {
    if (e < -10) return sign; // underflow: ±0
    mant |= 0x800000;
    const shift = 14 - e;
    let half = mant >>> shift;
    const rest = mant & ((1 << shift) - 1);
    const mid = 1 << (shift - 1);
    if (rest > mid || (rest === mid && half & 1)) half++;
    return sign | half;
  }
  let half = (e << 10) | (mant >>> 13);
  const rest = mant & 0x1fff;
  // a carry out of the mantissa bumps the exponent (up to inf), as it should
  if (rest > 0x1000 || (rest === 0x1000 && half & 1)) half++;
  return sign | half;
}

/** The number half-float bits stand for. */
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * mant * 2 ** -24;
  if (exp === 0x1f) return mant ? NaN : sign * Infinity;
  return sign * (1 + mant / 1024) * 2 ** (exp - 15);
}

// ---- layers --------------------------------------------------------------------------

/** Whether a layer is drawn in the opaque pass or blended in the second. */
export type LayerPlacement = {
  /** The four 32-bit words of the layer's texel. */
  words: [number, number, number, number];
  /** Side-table floats of a GENERAL layer (8), else null. */
  side: number[] | null;
  /** Area of the quad in pixels (what the GPU rasterizes). */
  area: number;
};

/** Rotation in quarter turns when `r` is a multiple of 90°, else -1. */
function quarterTurns(r: number): number {
  const q = r / 90;
  if (!Number.isInteger(q)) return -1;
  return ((q % 4) + 4) % 4;
}

const COS = [1, 0, -1, 0];
const SIN = [0, 1, 0, -1];

/**
 * Packs one layer. `partialAlpha` says whether its piece has pixels with 0 < alpha < 255
 * (then it is blended like a layer with `a` < 1). Pixi's reader draws the same layer as a
 * Particle: anchor = pivot / size, position = cell + at + (x, y) + pivot, rotation r·π/180,
 * scale (sx, sy), alpha a.
 */
export function packLayer(
  doc: Pick<ExtendedDocument, "pieces">,
  layer: ExtendedLayer,
  sideIndex: number,
  partialAlpha = false,
): LayerPlacement {
  const piece = doc.pieces[layer.p];
  if (!piece) return { words: [0, 0, 0, 0], side: null, area: 0 };
  const [ax, ay, w, h] = piece.rect;
  if (ax > 0xffff || ay > 0xffff || w > 0xfff || h > 0xfff)
    throw new Error(
      `Piece ${layer.p} is outside the 65536 px atlas or over 4095 px`,
    );
  const r = layer.r ?? 0;
  const sx = layer.sx ?? 1;
  const sy = layer.sy ?? 1;
  const a = Math.min(Math.max(layer.a ?? 1, 0), 1);
  const alpha = (a * 255) | 0;
  // the pivot's position in the cell
  const px = piece.at[0] + (layer.x ?? 0) + piece.pivot[0];
  const py = piece.at[1] + (layer.y ?? 0) + piece.pivot[1];
  let flags = alpha < 255 || partialAlpha ? LAYER_TRANSLUCENT : 0;
  const w0 = (ax | (ay << 16)) >>> 0;
  const w1 = (w | (h << 12) | (alpha << 24)) >>> 0;
  const area = Math.abs(w * sx * h * sy);

  const k = quarterTurns(r);
  if (k >= 0 && Math.abs(sx) === 1 && Math.abs(sy) === 1) {
    // M = rotate(r)·scale(sx, sy); U and V are its columns
    const ux = COS[k] * sx;
    const uy = SIN[k] * sx;
    const vx = -SIN[k] * sy;
    const vy = COS[k] * sy;
    // corner c of the piece lands at P + M·(c - pivot) = origin + M·c
    const ox = (px - (ux * piece.pivot[0] + vx * piece.pivot[1])) * ORIGIN_UNIT;
    const oy = (py - (uy * piece.pivot[0] + vy * piece.pivot[1])) * ORIGIN_UNIT;
    if (
      Number.isInteger(ox) &&
      Number.isInteger(oy) &&
      Math.abs(ox) < 0x8000 &&
      Math.abs(oy) < 0x8000
    ) {
      const codes =
        (ux + 1) | ((uy + 1) << 2) | ((vx + 1) << 4) | ((vy + 1) << 6);
      return {
        words: [w0, w1, ((ox & 0xffff) | (oy << 16)) >>> 0, codes | flags],
        side: null,
        area,
      };
    }
  }
  if (sideIndex > 0xfffff) throw new Error("Over 2^20 general layers");
  flags |= LAYER_GENERAL;
  return {
    words: [w0, w1, 0, (flags | (sideIndex << 12)) >>> 0],
    // f32 like Pixi's buffers: rotation as Pixi's Particle computes it
    side: [
      px,
      py,
      piece.pivot[0],
      piece.pivot[1],
      (r * Math.PI) / 180,
      sx,
      sy,
      0,
    ],
    area,
  };
}

/** Corner (cx, cy) (0 or 1) of a packed layer in the cell, as the shader computes it. */
export function layerCorner(
  words: readonly number[],
  side: ArrayLike<number> | null,
  cx: number,
  cy: number,
): [number, number] {
  const w = words[1] & 0xfff;
  const h = (words[1] >>> 12) & 0xfff;
  if (words[3] & LAYER_GENERAL) {
    if (!side) throw new Error("A general layer without its side row");
    const [px, py, pivotX, pivotY, r, sx, sy] = Array.from(side);
    const lx = (cx * w - pivotX) * sx;
    const ly = (cy * h - pivotY) * sy;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return [lx * c - ly * s + px, lx * s + ly * c + py];
  }
  const code = (shift: number): number => ((words[3] >>> shift) & 3) - 1;
  const ox = ((words[2] << 16) >> 16) / ORIGIN_UNIT;
  const oy = (words[2] >> 16) / ORIGIN_UNIT;
  return [
    ox + code(0) * cx * w + code(4) * cy * h,
    oy + code(2) * cx * w + code(6) * cy * h,
  ];
}

// ---- the whole character -------------------------------------------------------------

export type PackedClip = {
  action: string;
  dir: ExtendedDirection;
  /** Its first frame in `frameWords`. */
  frameBase: number;
  frameCount: number;
  /** Frame end times (ms), as the reader's `ExtendedClip.ends`. */
  ends: Uint32Array;
  duration: number;
  loop: boolean;
  loopStart: number;
  /** LUT slot length (ms) and first slot. */
  q: number;
  lutBase: number;
  /** Most layers a frame of the clip draws. */
  maxLayers: number;
  /** Whether a frame of the clip has a layer for the blended pass. */
  translucent: boolean;
};

export type PackOptions = {
  /** Whether a piece's rect has pixels with 0 < alpha < 255 (blended, like `a` < 1). */
  partialAlpha?: (rect: readonly number[]) => boolean;
};

export type PackedCharacter = {
  clips: PackedClip[];
  /** "action/dir" → clip index. */
  clipIndex: Map<string, number>;
  /** 4 words per layer (RGBA32UI). */
  layers: Uint32Array;
  /**
   * 4 floats per layer (RGBA32F), its frame's card for lighting: pitch (degrees), lift (px),
   * ground point x, y in the cell (`points.ground`, default `DEFAULT_GROUND`).
   */
  frameLight: Float32Array;
  /** 8 floats per GENERAL layer (2 RGBA32F texels). */
  side: Float32Array;
  /** 4 words per clip (RGBA32UI). */
  clipTable: Uint32Array;
  /** One frame word per LUT slot (R32UI). */
  lut: Uint32Array;
  /** One frame word per frame of every clip (CPU side: `gpu-cpuframe`, fill). */
  frameWords: Uint32Array;
  /** Quad area of each frame (pixels), by frame. */
  frameArea: Float64Array;
  stats: {
    clips: number;
    frames: number;
    layers: number;
    generalLayers: number;
    translucentLayers: number;
    emptyLayers: number;
    lutSlots: number;
    maxLayers: number;
  };
};

/** The integer ms the GPU counts in (the generator only writes integers). */
function ms(t: number): number {
  return Math.max(0, Math.round(t));
}

/**
 * Packs every action in the 4 directions of a document (the document's action order,
 * directions up, left, down, right).
 */
export function packCharacter(
  doc: Pick<ExtendedDocument, "pieces" | "actions">,
  options: PackOptions = {},
): PackedCharacter {
  const partial = new Map<string, boolean>();
  const partialAlpha = (name: string): boolean => {
    const piece = doc.pieces[name];
    if (!piece || !options.partialAlpha) return false;
    const key = piece.rect.join(",");
    let v = partial.get(key);
    if (v === undefined) {
      v = options.partialAlpha(piece.rect);
      partial.set(key, v);
    }
    return v;
  };
  const clips: PackedClip[] = [];
  const clipIndex = new Map<string, number>();
  const layerWords: number[] = [];
  const frameLight: number[] = [];
  const sideFloats: number[] = [];
  const lut: number[] = [];
  const frameWords: number[] = [];
  const frameArea: number[] = [];
  let generalLayers = 0;
  let translucentLayers = 0;
  let emptyLayers = 0;
  let maxLayers = 1;

  for (const [action, def] of Object.entries(doc.actions)) {
    for (const dir of DIRECTIONS) {
      const frames: ExtendedFrame[] | undefined = def.directions[dir];
      if (!frames?.length) continue;
      const frameBase = frameWords.length;
      const ends = new Uint32Array(frames.length);
      let t = 0;
      let q = 0;
      let clipMax = 0;
      let translucent = false;
      frames.forEach((frame, i) => {
        const pitch = frame.pitch ?? 0;
        const ground =
          frame.points?.ground ?? def.ground?.[dir] ?? DEFAULT_GROUND;
        const first = layerWords.length / 4;
        let area = 0;
        for (const layer of frame.layers) {
          const packed = packLayer(
            doc,
            layer,
            sideFloats.length / 8,
            partialAlpha(layer.p),
          );
          layerWords.push(...packed.words);
          frameLight.push(pitch, frame.lift ?? 0, ground[0], ground[1]);
          if (packed.side) {
            sideFloats.push(...packed.side);
            generalLayers++;
          }
          if (packed.words[3] & LAYER_TRANSLUCENT) {
            translucentLayers++;
            translucent = true;
          }
          if (packed.words[1] === 0) emptyLayers++;
          area += packed.area;
        }
        frameWords.push(frameWord(first, frame.layers.length));
        frameArea.push(area);
        clipMax = Math.max(clipMax, frame.layers.length);
        const d = ms(frame.t);
        ends[i] = t += d;
        if (d > 0) q = gcd(q, d);
      });
      const duration = t;
      const from = Math.min(
        Math.max((def.loopFrom ?? 0) | 0, 0),
        frames.length - 1,
      );
      const loopStart = def.loop && from > 0 ? ends[from - 1] : 0;
      // a loop whose looping part lasts 0 ms holds its last frame instead
      const loop = def.loop && duration - loopStart > 0;
      q = q || 1;
      if (q > 0xffff) q = gcd(q, 0xffff) || 1;
      const lutBase = lut.length;
      for (let s = 0; s * q < duration; s++)
        lut.push(frameWords[frameBase + indexAt(ends, false, 0, s * q)]);
      lut.push(frameWords[frameBase + frames.length - 1]); // held after the end
      clipIndex.set(`${action}/${dir}`, clips.length);
      clips.push({
        action,
        dir,
        frameBase,
        frameCount: frames.length,
        ends,
        duration,
        loop,
        loopStart,
        q,
        lutBase,
        maxLayers: clipMax,
        translucent,
      });
      maxLayers = Math.max(maxLayers, clipMax);
    }
  }
  if (layerWords.length / 4 > MAX_LAYERS)
    throw new Error(`${layerWords.length / 4} layers: at most ${MAX_LAYERS}`);
  if (clips.length > 0xffff) throw new Error("Over 65535 clips");
  const clipTable = new Uint32Array(clips.length * 4);
  clips.forEach((c, i) => {
    clipTable[i * 4] = c.lutBase;
    clipTable[i * 4 + 1] =
      c.q | (c.loop ? CLIP_LOOP : 0) | (c.translucent ? CLIP_TRANSLUCENT : 0);
    clipTable[i * 4 + 2] = c.duration;
    clipTable[i * 4 + 3] = c.loopStart;
  });
  return {
    clips,
    clipIndex,
    layers: Uint32Array.from(layerWords),
    frameLight: Float32Array.from(frameLight),
    side: Float32Array.from(sideFloats),
    clipTable,
    lut: Uint32Array.from(lut),
    frameWords: Uint32Array.from(frameWords),
    frameArea: Float64Array.from(frameArea),
    stats: {
      clips: clips.length,
      frames: frameWords.length,
      layers: layerWords.length / 4,
      generalLayers,
      translucentLayers,
      emptyLayers,
      lutSlots: lut.length,
      maxLayers,
    },
  };
}

/**
 * The frame word a clip shows `elapsed` ms after its start (at `rate` times the speed), as
 * the vertex shader computes it from the clip table and the LUT (all integers).
 */
export function lutFrame(
  packed: Pick<PackedCharacter, "clipTable" | "lut">,
  clip: number,
  elapsed: number,
  rate = 1,
): number {
  const c = packed.clipTable;
  const lutBase = c[clip * 4];
  const q = c[clip * 4 + 1] & 0xffff;
  const loop = (c[clip * 4 + 1] & CLIP_LOOP) !== 0;
  const duration = c[clip * 4 + 2];
  const loopStart = c[clip * 4 + 3];
  const e = Math.max(0, elapsed | 0);
  let t = rate === 1 ? e : Math.trunc(Math.fround(e * Math.fround(rate)));
  if (loop && t >= duration)
    t = loopStart + ((t - loopStart) % (duration - loopStart));
  return packed.lut[lutBase + Math.floor(Math.min(t, duration) / q)];
}

/** Bytes of each static table as uploaded (rows padded to `TABLE_WIDTH` texels). */
export function tableBytes(packed: PackedCharacter): {
  layers: number;
  side: number;
  clips: number;
  lut: number;
} {
  const rows = (texels: number): number =>
    Math.max(1, Math.ceil(texels / TABLE_WIDTH));
  const padded = (texels: number, bytes: number): number =>
    texels <= TABLE_WIDTH
      ? Math.max(1, texels) * bytes
      : rows(texels) * TABLE_WIDTH * bytes;
  return {
    layers: padded(packed.stats.layers, 16),
    side: padded(packed.side.length / 4, 16),
    clips: padded(packed.stats.clips, 16),
    lut: padded(packed.stats.lutSlots, 4),
  };
}

/** Width and height of the data texture that holds `texels` texels. */
export function tableSize(texels: number): [number, number] {
  if (texels <= TABLE_WIDTH) return [Math.max(1, texels), 1];
  return [TABLE_WIDTH, Math.ceil(texels / TABLE_WIDTH)];
}

// ---- instance data -------------------------------------------------------------------

/** Writes character `i`'s `ANIM` record: start time (ms, wraps at 2^32), clip, rate. */
export function writeAnim(
  anim: Uint32Array,
  i: number,
  startMs: number,
  clip: number,
  rate = 1,
): void {
  anim[i * 2] = Math.round(startMs) >>> 0;
  anim[i * 2 + 1] = ((clip & 0xffff) | (toHalf(rate) << 16)) >>> 0;
}

/** Reads `writeAnim` back. */
export function readAnim(
  anim: Uint32Array,
  i: number,
): { start: number; clip: number; rate: number } {
  return {
    start: anim[i * 2],
    clip: anim[i * 2 + 1] & 0xffff,
    rate: fromHalf(anim[i * 2 + 1] >>> 16),
  };
}

/** Elapsed ms from a start time to a clock, both u32 that wrap (negative: not started, 0). */
export function elapsedMs(time: number, start: number): number {
  return Math.max(0, ((time >>> 0) - (start >>> 0)) | 0);
}

/**
 * The bits of the depth key: ground y (15 bits, nearer = larger), then the character index
 * modulo 2^charBits (later = nearer, as Pixi draws in order), then the layer index (later =
 * nearer). 23 bits in all, exact in the vertex shader's float and in a 24-bit depth buffer.
 */
export function depthBits(maxLayers: number): {
  layerBits: number;
  charBits: number;
} {
  const layerBits = Math.max(1, Math.ceil(Math.log2(Math.max(2, maxLayers))));
  if (layerBits > 8) throw new Error(`${maxLayers} layers: at most 256`);
  return { layerBits, charBits: 8 - layerBits };
}

/** The depth key of layer `k` of character `index` at normalized ground y `y01` (0 far, 1 near). */
export function depthKey(
  y01: number,
  index: number,
  k: number,
  maxLayers: number,
): number {
  const { layerBits, charBits } = depthBits(maxLayers);
  const yq = Math.floor(Math.min(Math.max(y01, 0), 1) * 32767);
  return yq * 256 + (index & ((1 << charBits) - 1)) * (1 << layerBits) + k;
}

/**
 * Index runs to upload: dirty indices (ascending) merged when they are at most `gap` apart,
 * and everything from the first to the last when more than `maxRuns` runs remain.
 */
export function dirtyRuns(
  dirty: ArrayLike<number>,
  count: number,
  gap = 32,
  maxRuns = 16,
): [number, number][] {
  const runs: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const d = dirty[i];
    const last = runs[runs.length - 1];
    if (last && d - last[1] <= gap) last[1] = d + 1;
    else runs.push([d, d + 1]);
  }
  if (runs.length > maxRuns) return [[runs[0][0], runs[runs.length - 1][1]]];
  return runs;
}

/**
 * Whether the `[x, y, w, h]` rectangle of RGBA pixels `width` wide has a pixel with
 * 0 < alpha < 255: such a piece cannot go through the opaque pass (alpha test at 0.5).
 */
export function hasPartialAlpha(
  rgba: ArrayLike<number>,
  width: number,
  rect: readonly number[],
): boolean {
  const [x, y, w, h] = rect;
  for (let j = 0; j < h; j++) {
    let i = ((y + j) * width + x) * 4 + 3;
    for (let k = 0; k < w; k++, i += 4) {
      const a = rgba[i];
      if (a !== 0 && a !== 255) return true;
    }
  }
  return false;
}

/** Quad area (pixels) of the frame that starts at each layer row (0 for frames of no layers). */
export function areaByFirstLayer(packed: PackedCharacter): Float64Array {
  const out = new Float64Array(packed.stats.layers + 1);
  packed.frameWords.forEach((word, i) => {
    if (frameCount(word) > 0) out[frameFirst(word)] = packed.frameArea[i];
  });
  return out;
}
