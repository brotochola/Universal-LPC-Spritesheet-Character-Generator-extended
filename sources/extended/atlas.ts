// The extended export without repeated drawings.
//
// Every frame of the standard sheet is split into parts by layer group (back hair,
// gear, body, head...); where the extended actions already cut the legs of that
// frame, the body is split into those legs plus the rest. Identical parts are
// stored once in a packed atlas (a head that only moves up and down is one image),
// and every action, LPC's own and the extended ones, becomes a list of layers
// over those parts. Each split is checked pixel by pixel against the original
// frame; a frame that cannot be rebuilt exactly is stored whole.

import { ANIMATION_CONFIGS, ANIMATION_OFFSETS } from "../state/constants.ts";
import {
  EXTENDED_DIRECTIONS,
  type ExportedPiece,
  type ExtendedAction,
  type ExtendedDirection,
  type ExtendedFrame,
  type ExtendedLayer,
  type Point,
  type RectXYWH,
} from "./format.ts";
import type { ExtendedGroup } from "./groups.ts";
import { CLASSIC_ROWS, shelfPack } from "./layout.ts";
import {
  FrameReliefs,
  packMaps,
  pieceMaps,
  type PieceMaps,
} from "./piece-maps.ts";
import { CELL, makeRgba, type Rgba } from "./pixels.ts";
import { preRotateActions, type RotateFn } from "./prerotate.ts";

/** LPC's own animations play at 8 FPS in the app preview. */
export const STANDARD_FRAME_MS = 125;

export type AtlasInput = {
  /** The composited spritesheet (standard rows at their usual place). */
  standard: Rgba;
  /** The character drawn once per layer group, one band per animation. */
  groups: Record<ExtendedGroup, Rgba>;
  /** Y of an animation band inside `groups` (`ANIMATION_OFFSETS` names), or null. */
  bandY: (animation: string) => number | null;
  /** Image holding the cut pieces of the extended actions. */
  regionImage: Rgba | null;
  /** Cut pieces of the extended actions (rects inside `regionImage`). */
  regionPieces: Record<string, ExportedPiece>;
  /** Extended pieces that are whole standard frames, by frame name (pivot in cell coordinates). */
  framePieces: Record<string, ExportedPiece>;
  /** Extended actions, in display order. */
  extendedActions: readonly { id: string; action: ExtendedAction }[];
  /** Atlas width (default: about square). */
  width?: number;
  /**
   * Bake turned layers of the extended actions as pre-turned pieces with this
   * function (see prerotate.ts); `tag` names the method in the piece names.
   * Without it the layers keep their angle.
   */
  rotate?: { tag: string; fn: RotateFn };
  /**
   * Also make the lighting maps (piece-maps.ts): the relief of every source frame,
   * cut like the pieces, packed with the same layout as the atlas.
   */
  maps?: boolean;
};

export type AtlasResult = {
  image: Rgba;
  /** The lighting maps, same size and rects as `image` (when `input.maps`). */
  maps?: PieceMaps;
  pieces: Record<string, ExportedPiece>;
  /** Every non-empty frame of the standard sheet (`walk_down_0`...) as its pieces, in draw order. */
  frames: Record<string, string[]>;
  actions: Record<string, ExtendedAction>;
  /** Extended actions first, then LPC's own. */
  order: string[];
  stats: {
    /** Non-empty standard frames. */
    frames: number;
    /** Standard frames that had to be stored whole. */
    whole: number;
    /** Distinct images in the atlas. */
    images: number;
  };
};

type StandardFrame = {
  name: string;
  /** `ANIMATION_OFFSETS` name of the band it belongs to. */
  band: string;
  x: number;
  y: number;
  dirRow: number;
};

type Part = { label: string; cell: Rgba };

const GROUP_PARTS: readonly [ExtendedGroup, string][] = [
  ["headBack", "headback"],
  ["gearBack", "gearback"],
  ["body", "body"],
  ["gear", "gear"],
  ["head", "head"],
];

/** Every cell of the standard sheet, named like the universal-sheet JSONs (`walk_up_3`, `hurt_2`). */
export function standardFrames(): StandardFrame[] {
  const bandOfRow = new Map<number, string>();
  for (const [name, y] of Object.entries(ANIMATION_OFFSETS)) {
    bandOfRow.set(y / CELL, name);
  }
  const frames: StandardFrame[] = [];
  for (const row of CLASSIC_ROWS) {
    // a row without a drawn band is still exported, as whole frames
    const band = bandOfRow.get(row.row) ?? row.name;
    const dirs = row.directional ? EXTENDED_DIRECTIONS : [null];
    dirs.forEach((dir, dirRow) => {
      for (let i = 0; i < row.frames; i++) {
        frames.push({
          name: dir ? `${row.name}_${dir}_${i}` : `${row.name}_${i}`,
          band,
          x: i * CELL,
          y: (row.row + dirRow) * CELL,
          dirRow,
        });
      }
    });
  }
  return frames;
}

/** Height of the standard rows (the last one is `1h_halfslash`, rows 50..53). */
export const STANDARD_SHEET_HEIGHT = Math.max(
  ...CLASSIC_ROWS.map((r) => (r.row + (r.directional ? 4 : 1)) * CELL),
);

// ---- pixels ------------------------------------------------------------------

/** Copy of `[x, y, w, h]` of `src` (transparent outside it), a row at a time. */
function crop(src: Rgba, x: number, y: number, w: number, h: number): Rgba {
  const out = makeRgba(w, h);
  const x0 = Math.max(0, x);
  const x1 = Math.min(src.width, x + w);
  if (x1 <= x0) return out;
  for (let j = 0; j < h; j++) {
    const sy = y + j;
    if (sy < 0 || sy >= src.height) continue;
    const s = (sy * src.width + x0) * 4;
    out.data.set(src.data.subarray(s, s + (x1 - x0) * 4), (j * w + x0 - x) * 4);
  }
  return out;
}

const cropRect = (src: Rgba, [x, y, w, h]: RectXYWH): Rgba =>
  crop(src, x, y, w, h);

/** The pixels as 32-bit words (one per pixel), for fast compares and copies. */
const words = (img: Rgba): Uint32Array =>
  new Uint32Array(img.data.buffer, img.data.byteOffset, img.data.length >> 2);

/** Alpha of a pixel word (byte order is RGBA in memory on every platform we run). */
const ALPHA_SHIFT =
  new Uint8Array(new Uint32Array([1]).buffer)[0] === 1 ? 24 : 0;
const alphaOf = (word: number): number => (word >>> ALPHA_SHIFT) & 0xff;

function isEmpty(img: Rgba): boolean {
  const w = words(img);
  for (let i = 0; i < w.length; i++) if (alphaOf(w[i]) !== 0) return false;
  return true;
}

/** Source-over of `src` onto `dst` (same size, straight alpha). */
function drawOver(dst: Rgba, src: Rgba): void {
  const d = dst.data;
  const s = src.data;
  const dw = words(dst);
  const sw = words(src);
  for (let i = 0; i < s.length; i += 4) {
    const sa = s[i + 3];
    if (sa === 0) continue;
    const da = d[i + 3];
    if (sa === 255 || da === 0) {
      dw[i >> 2] = sw[i >> 2];
      continue;
    }
    const a = sa / 255;
    const b = (da / 255) * (1 - a);
    const out = a + b;
    for (let c = 0; c < 3; c++) {
      d[i + c] = Math.round((s[i + c] * a + d[i + c] * b) / out);
    }
    d[i + 3] = Math.round(out * 255);
  }
}

/** Copy the 64x64 cell at `x, y` of `src` into `into` (transparent outside `src`). */
function copyCell(src: Rgba, x: number, y: number, into: Rgba): Rgba {
  const s = words(src);
  const d = words(into);
  d.fill(0);
  const i0 = Math.max(0, -x);
  const i1 = Math.min(CELL, src.width - x);
  const j0 = Math.max(0, -y);
  const j1 = Math.min(CELL, src.height - y);
  for (let j = j0; j < j1; j++) {
    const from = (y + j) * src.width + x;
    const to = j * CELL;
    for (let i = i0; i < i1; i++) d[to + i] = s[from + i];
  }
  return into;
}

/** `img` placed with its top-left at `at` inside the cell `into`. */
function placeInCell(img: Rgba, at: Point, into: Rgba): Rgba {
  const s = words(img);
  const d = words(into);
  d.fill(0);
  for (let y = 0; y < img.height; y++) {
    const cy = at[1] + y;
    if (cy < 0 || cy >= CELL) continue;
    for (let x = 0; x < img.width; x++) {
      const cx = at[0] + x;
      if (cx >= 0 && cx < CELL) d[cy * CELL + cx] = s[y * img.width + x];
    }
  }
  return into;
}

/** Pixels of `whole` that `part` does not already draw identically, into `into`. */
function minus(whole: Rgba, part: Rgba, into: Rgba): Rgba {
  const w = words(whole);
  const p = words(part);
  const o = words(into);
  for (let i = 0; i < w.length; i++) {
    o[i] = alphaOf(w[i]) !== 0 && w[i] !== p[i] ? w[i] : 0;
  }
  return into;
}

/** Bounds of the non-transparent pixels of a cell, or null when it is empty. */
function cellBounds(img: Rgba): RectXYWH | null {
  const w = words(img);
  let y0 = -1;
  let y1 = -1;
  let x0 = CELL;
  let x1 = -1;
  for (let y = 0; y < CELL; y++) {
    const row = y * CELL;
    let first = -1;
    let last = -1;
    for (let x = 0; x < CELL; x++) {
      if (alphaOf(w[row + x]) === 0) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first < 0) continue;
    if (y0 < 0) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  return y0 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/**
 * Draw `parts` in order and compare with `original`. Pixels that differ are
 * returned as a `rest` part drawn on top; null when that cannot reproduce them
 * (a translucent pixel over something else).
 */
function restAfter(
  parts: readonly Part[],
  original: Rgba,
  scratch: Scratch,
): Rgba | null {
  const composite = scratch.cell("composite");
  composite.data.fill(0);
  for (const p of parts) drawOver(composite, p.cell);
  const rest = scratch.cell("rest");
  const c = words(composite);
  const o = words(original);
  const r = words(rest);
  r.fill(0);
  for (let i = 0; i < o.length; i++) {
    if (c[i] === o[i]) continue;
    if (alphaOf(o[i]) === 255 || alphaOf(c[i]) === 0) r[i] = o[i];
    else return null;
  }
  return rest;
}

function hashRgba(img: Rgba): number {
  const w = words(img);
  let h = (2166136261 ^ img.width ^ (img.height << 16)) >>> 0;
  for (let i = 0; i < w.length; i++) {
    h ^= w[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/** Hash of the `[x, y, w, h]` region of a cell, equal to `hashRgba` of its crop. */
function hashRegion(cell: Rgba, [x, y, w, h]: RectXYWH): number {
  const c = words(cell);
  let hash = (2166136261 ^ w ^ (h << 16)) >>> 0;
  for (let j = 0; j < h; j++) {
    const row = (y + j) * cell.width + x;
    for (let i = 0; i < w; i++) {
      hash ^= c[row + i];
      hash = Math.imul(hash, 16777619) >>> 0;
    }
  }
  return hash;
}

function sameRegion(img: Rgba, cell: Rgba, [x, y, w, h]: RectXYWH): boolean {
  if (img.width !== w || img.height !== h) return false;
  const a = words(img);
  const c = words(cell);
  for (let j = 0; j < h; j++) {
    const row = (y + j) * cell.width + x;
    for (let i = 0; i < w; i++) if (a[j * w + i] !== c[row + i]) return false;
  }
  return true;
}

function sameImage(a: Rgba, b: Rgba): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const x = words(a);
  const y = words(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

// ---- splitting a standard frame ------------------------------------------------

/** Reusable 64x64 cells: splitting ~350 frames does not allocate per frame. */
class Scratch {
  private readonly cells = new Map<string, Rgba>();

  cell(name: string): Rgba {
    let c = this.cells.get(name);
    if (!c) {
      c = makeRgba(CELL, CELL);
      this.cells.set(name, c);
    }
    return c;
  }
}

/**
 * The parts of a standard frame, in draw order, with their bounds. Cells are
 * scratch buffers: use them before splitting the next frame.
 */
function splitFrame(
  input: AtlasInput,
  frame: StandardFrame,
  original: Rgba,
  scratch: Scratch,
  /** The groups with something drawn (a character without a backpack skips those). */
  groups: readonly (readonly [ExtendedGroup, string])[],
): { parts: (Part & { bounds: RectXYWH })[]; whole: boolean } {
  const band = input.bandY(frame.band);
  const candidates: Part[][] = [];
  if (band !== null) {
    const y = band + frame.dirRow * CELL;
    const byGroup = groups.map(([g, label]) => ({
      label,
      cell: copyCell(input.groups[g], frame.x, y, scratch.cell(g)),
    }));

    // legs already cut for an extended action: the body becomes those legs + the rest
    const lower = input.regionPieces[`${frame.name}.lower`];
    if (lower && input.regionImage) {
      const legs = placeInCell(
        cropRect(input.regionImage, lower.rect),
        lower.at,
        scratch.cell("lower"),
      );
      const bodyAt = byGroup.findIndex((p) => p.label === "body");
      const body = bodyAt >= 0 ? byGroup[bodyAt].cell : scratch.cell("body");
      candidates.push([
        ...byGroup.slice(0, bodyAt),
        { label: "lower", cell: legs },
        { label: "upper", cell: minus(body, legs, scratch.cell("upper")) },
        ...byGroup.slice(bodyAt + 1),
      ]);
    }
    candidates.push(byGroup);
  }
  for (const candidate of candidates) {
    const parts = candidate
      .map((p) => ({ ...p, bounds: cellBounds(p.cell) }))
      .filter((p): p is Part & { bounds: RectXYWH } => p.bounds !== null);
    const rest = restAfter(parts, original, scratch);
    if (!rest) continue;
    const restBounds = cellBounds(rest);
    if (restBounds)
      parts.push({ label: "rest", cell: rest, bounds: restBounds });
    return { parts, whole: false };
  }
  return {
    parts: [{ label: "", cell: original, bounds: cellBounds(original)! }],
    whole: true,
  };
}

// ---- the atlas ---------------------------------------------------------------------

/** Distinct images, each stored once. */
class ImageSet {
  readonly images: Rgba[] = [];
  private readonly byHash = new Map<number, number[]>();

  add(img: Rgba): number {
    const h = hashRgba(img);
    const ids = this.byHash.get(h) ?? [];
    for (const id of ids) if (sameImage(this.images[id], img)) return id;
    return this.store(h, ids, img);
  }

  /** Like `add(crop(cell, bounds))`, copying the pixels only when they are new. */
  addRegion(cell: Rgba, bounds: RectXYWH): number {
    const h = hashRegion(cell, bounds);
    const ids = this.byHash.get(h) ?? [];
    for (const id of ids)
      if (sameRegion(this.images[id], cell, bounds)) return id;
    return this.store(h, ids, cropRect(cell, bounds));
  }

  private store(hash: number, ids: number[], img: Rgba): number {
    this.images.push(img);
    ids.push(this.images.length - 1);
    this.byHash.set(hash, ids);
    return this.images.length - 1;
  }
}

type PieceDef = { image: number; at: Point; pivot: Point };

const samePoint = (a: Point, b: Point): boolean =>
  a[0] === b[0] && a[1] === b[1];

/** Pieces by name; a name taken by a different piece gets a `#2`, `#3`... suffix. */
class PieceSet {
  readonly defs: Record<string, PieceDef> = {};

  add(base: string, def: PieceDef, strictPivot: boolean): string {
    for (let k = 1; ; k++) {
      const name = k === 1 ? base : `${base}#${k}`;
      const existing = this.defs[name];
      if (!existing) {
        this.defs[name] = def;
        return name;
      }
      if (
        existing.image === def.image &&
        samePoint(existing.at, def.at) &&
        (!strictPivot || samePoint(existing.pivot, def.pivot))
      ) {
        return name;
      }
    }
  }
}

/** Runs of a frame cycle: `[0, 0, 1]` → frame 0 for 2 ticks, frame 1 for 1. */
function cycleRuns(
  cycle: readonly number[],
): { frame: number; ticks: number }[] {
  const runs: { frame: number; ticks: number }[] = [];
  for (const frame of cycle) {
    const last = runs[runs.length - 1];
    if (last && last.frame === frame) last.ticks++;
    else runs.push({ frame, ticks: 1 });
  }
  return runs;
}

function labelOf(id: string): string {
  const text = id.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function standardActions(
  frameLayers: ReadonlyMap<string, string[]>,
): Record<string, ExtendedAction> {
  const actions: Record<string, ExtendedAction> = {};
  for (const [id, config] of Object.entries(ANIMATION_CONFIGS)) {
    const row = CLASSIC_ROWS.find((r) => r.row === config.row);
    if (!row) continue;
    const runs = cycleRuns(config.cycle);
    const directions = {} as Record<ExtendedDirection, ExtendedFrame[]>;
    let drawn = false;
    for (const dir of EXTENDED_DIRECTIONS) {
      directions[dir] = runs.map(({ frame, ticks }) => {
        const name = row.directional
          ? `${row.name}_${dir}_${frame}`
          : `${row.name}_${frame}`;
        const layers = (frameLayers.get(name) ?? []).map((p) => ({ p }));
        if (layers.length) drawn = true;
        return { t: ticks * STANDARD_FRAME_MS, layers };
      });
    }
    if (drawn)
      actions[id] = { label: labelOf(id), loop: id !== "hurt", directions };
  }
  return actions;
}

/** A layer that draws a whole standard frame becomes one layer per part, same transform. */
function expandFrameLayers(
  action: ExtendedAction,
  frameLayers: ReadonlyMap<string, string[]>,
  framePieces: Record<string, string[]>,
  known: Record<string, PieceDef>,
): ExtendedAction {
  const directions = {} as Record<ExtendedDirection, ExtendedFrame[]>;
  for (const dir of EXTENDED_DIRECTIONS) {
    directions[dir] = action.directions[dir].map((frame) => ({
      ...frame,
      layers: frame.layers.flatMap((layer): ExtendedLayer[] => {
        const parts = framePieces[layer.p];
        if (parts) return parts.map((p) => ({ ...layer, p }));
        if (frameLayers.has(layer.p) || !known[layer.p]) return [];
        return [layer];
      }),
    }));
  }
  return { ...action, directions };
}

const SOURCE_NAME = /^(.+)_(up|left|down|right)_(\d+)$/;

/** Top-left in the standard sheet of the frame a piece was cut from (its name's prefix). */
function sourceCell(
  name: string,
  byName: ReadonlyMap<string, StandardFrame>,
): [number, number] | null {
  const prefix = name.split(".")[0].split("#")[0];
  const frame = byName.get(prefix);
  if (frame) return [frame.x, frame.y];
  const m = SOURCE_NAME.exec(prefix);
  const offset = m
    ? (ANIMATION_OFFSETS as Record<string, number | undefined>)[m[1]]
    : undefined;
  if (!m || offset === undefined) return null;
  const row =
    m[1] === "hurt" || m[1] === "climb"
      ? 0
      : EXTENDED_DIRECTIONS.indexOf(m[2] as ExtendedDirection);
  return [Number(m[3]) * CELL, offset + row * CELL];
}

export function buildAtlas(input: AtlasInput): AtlasResult {
  const images = new ImageSet();
  const pieces = new PieceSet();
  /** Where each image's pixels were in the standard sheet (the first piece that drew it). */
  const sources: ({ cell: [number, number]; at: Point } | null)[] = [];
  const allFrames = standardFrames();
  const byName = new Map(allFrames.map((f) => [f.name, f]));

  // 1. pieces cut for the extended actions keep their names
  if (input.regionImage) {
    for (const [name, p] of Object.entries(input.regionPieces)) {
      const image = images.add(cropRect(input.regionImage, p.rect));
      if (sources.length === image) {
        const cell = sourceCell(name, byName);
        sources.push(cell && { cell, at: p.at });
      }
      pieces.add(name, { image, at: p.at, pivot: p.pivot }, true);
    }
  }

  // 2. every standard frame, split into parts
  const frameLayers = new Map<string, string[]>();
  /** Parts of the frames the extended actions draw whole, with the pivot they rotate around. */
  const framePieces: Record<string, string[]> = {};
  let frames = 0;
  let whole = 0;
  const scratch = new Scratch();
  const drawnGroups = GROUP_PARTS.filter(([g]) => !isEmpty(input.groups[g]));
  for (const frame of allFrames) {
    const original = copyCell(
      input.standard,
      frame.x,
      frame.y,
      scratch.cell("original"),
    );
    if (isEmpty(original)) continue;
    frames++;
    const split = splitFrame(input, frame, original, scratch, drawnGroups);
    if (split.whole) whole++;
    const asPiece = input.framePieces[frame.name];
    const pivotCell: Point = asPiece?.pivot ?? [CELL / 2, CELL / 2];
    // LPC's own actions draw the parts untransformed, so any piece with the same
    // drawing and position will do; a frame the extended actions rotate needs
    // parts that turn around that frame's pivot.
    const names: string[] = [];
    const turning: string[] = [];
    for (const part of split.parts) {
      const { bounds } = part;
      const at: Point = [bounds[0], bounds[1]];
      const image = images.addRegion(part.cell, bounds);
      if (sources.length === image)
        sources.push({ cell: [frame.x, frame.y], at });
      const base = part.label ? `${frame.name}.${part.label}` : frame.name;
      const def = {
        image,
        at,
        pivot: [pivotCell[0] - at[0], pivotCell[1] - at[1]] as Point,
      };
      names.push(pieces.add(base, def, false));
      if (asPiece) turning.push(pieces.add(base, def, true));
    }
    frameLayers.set(frame.name, names);
    if (asPiece) framePieces[frame.name] = turning;
  }

  // the lighting maps of every image so far (the pre-turned ones turn theirs)
  const maps: (PieceMaps | undefined)[] = [];
  if (input.maps) {
    const reliefs = new FrameReliefs(input.standard, CELL);
    images.images.forEach((img, i) => {
      const s = sources[i];
      maps.push(
        pieceMaps(img, s ? reliefs.source(s.cell[0], s.cell[1], s.at) : null),
      );
    });
  }

  // 3. actions: the extended ones (frame layers expanded into parts), then LPC's own
  const actions: Record<string, ExtendedAction> = {};
  const order: string[] = [];
  for (const { id, action } of input.extendedActions) {
    actions[id] = expandFrameLayers(
      action,
      frameLayers,
      framePieces,
      pieces.defs,
    );
    order.push(id);
  }
  if (input.rotate) {
    const { tag, fn } = input.rotate;
    preRotateActions(
      actions,
      [...order],
      (name) => {
        const def = pieces.defs[name];
        return def
          ? {
              image: images.images[def.image],
              at: def.at,
              pivot: def.pivot,
              maps: maps[def.image],
            }
          : null;
      },
      (base, piece) => {
        const image = images.add(piece.image);
        if (input.maps && maps.length === image) maps.push(piece.maps);
        return pieces.add(
          base,
          { image, at: piece.at, pivot: piece.pivot },
          true,
        );
      },
      fn,
      tag,
    );
  }
  for (const [id, action] of Object.entries(standardActions(frameLayers))) {
    if (actions[id]) continue;
    actions[id] = action;
    order.push(id);
  }

  // 4. pack every distinct image once
  const list = images.images.map((img, i) => ({
    name: String(i),
    w: img.width,
    h: img.height,
  }));
  const area = list.reduce((sum, p) => sum + (p.w + 1) * (p.h + 1), 0);
  const widest = list.reduce((w, p) => Math.max(w, p.w + 2), 1);
  const width =
    input.width ??
    Math.max(widest, Math.ceil(Math.sqrt(area * 1.15) / 16) * 16);
  const sorted = [...list].sort((a, b) => b.h - a.h || b.w - a.w);
  const packed = shelfPack(sorted, width);
  const atlas = makeRgba(width, Math.max(1, packed.height));
  images.images.forEach((img, i) => {
    const [x, y] = packed.rects[String(i)];
    for (let row = 0; row < img.height; row++) {
      const s = row * img.width * 4;
      atlas.data.set(
        img.data.subarray(s, s + img.width * 4),
        ((y + row) * width + x) * 4,
      );
    }
  });

  const mapsAtlas = input.maps
    ? packMaps(
        atlas,
        maps.map((m, i) => {
          const [x, y] = packed.rects[String(i)];
          return { maps: m, x, y };
        }),
      )
    : undefined;

  const exported: Record<string, ExportedPiece> = {};
  for (const [name, def] of Object.entries(pieces.defs)) {
    exported[name] = {
      rect: packed.rects[String(def.image)],
      at: def.at,
      pivot: def.pivot,
    };
  }
  return {
    image: atlas,
    ...(mapsAtlas && { maps: mapsAtlas }),
    pieces: exported,
    frames: Object.fromEntries(frameLayers),
    actions,
    order,
    stats: { frames, whole, images: images.images.length },
  };
}
