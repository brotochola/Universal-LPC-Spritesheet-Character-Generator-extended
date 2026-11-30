// The classic spritesheet download ("ZIP: Spritesheet + JSON + maps"): every action of
// the extended export drawn frame by frame into a plain grid, one row per action and
// direction, with a game-friendly JSON (frames + animations, as Phaser / Pixi read them)
// and the same lighting maps as the .lpc (relief.ts, run on each drawn frame).
//
// Rows whose frames leave the 64 px cell (falls, deaths, the blast) use 128 px cells, the
// 64 px cell sitting at (32, 48) inside them, as the preview's slot for extended actions.

import { drawExtendedFrame, type PieceSource } from "./draw.ts";
import {
  EXTENDED_DIRECTIONS,
  type ExtendedDirection,
  type ExtendedDocument,
  type ExtendedFrame,
  type Point,
} from "./format.ts";
import { makeRgba, type Rgba } from "./pixels.ts";
import { encodeRelief, encodeUnit, relief, RELIEF_SCALE } from "./relief.ts";

/** What gets baked: LPC's own animations, or those plus every extended action. */
export type ClassicChoice = "lpc" | "all";
export const CLASSIC_CHOICES: readonly {
  value: ClassicChoice;
  label: string;
}[] = [
  { value: "all", label: "LPC + all extended actions" },
  { value: "lpc", label: "LPC only" },
];

export const CLASSIC_IMAGE = "spritesheet.png";
export const CLASSIC_JSON = "spritesheet.json";
export const CLASSIC_NORMAL = "spritesheet_n.png";
export const CLASSIC_HEIGHT = "spritesheet_h.png";

const SMALL = 64;
const LARGE = 128;
/** Where the 64 px cell sits inside a 128 px cell. */
const LARGE_OFFSET: Point = [32, 48];
/** Rows wrap into a new column below this height, so the sheet fits a 16384 px GPU texture. */
export const CLASSIC_MAX_HEIGHT = 8192;

export type ClassicRow = {
  action: string;
  dir: ExtendedDirection;
  /** Left and top of the row in the sheet (rows wrap into columns). */
  x: number;
  y: number;
  /** Cell size (square). */
  cell: number;
  /** Where the 64 px cell's top-left is inside this row's cells. */
  offset: Point;
  frames: ExtendedFrame[];
};

export type ClassicLayout = {
  width: number;
  height: number;
  rows: ClassicRow[];
};

/** Bounds (x0, y0, x1, y1) of a frame's layers in 64 px cell coordinates. */
function frameBounds(
  doc: Pick<ExtendedDocument, "pieces">,
  frame: ExtendedFrame,
): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const layer of frame.layers) {
    const piece = doc.pieces[layer.p];
    if (!piece) continue;
    const [, , w, h] = piece.rect;
    const [px, py] = piece.pivot;
    const ox = piece.at[0] + (layer.x ?? 0) + px;
    const oy = piece.at[1] + (layer.y ?? 0) + py;
    const th = ((layer.r ?? 0) * Math.PI) / 180;
    const c = Math.cos(th);
    const s = Math.sin(th);
    for (const [u, v] of [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ]) {
      const lx = (u - px) * (layer.sx ?? 1);
      const ly = (v - py) * (layer.sy ?? 1);
      const x = ox + lx * c - ly * s;
      const y = oy + lx * s + ly * c;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return [x0, y0, x1, y1];
}

/** The rows of the sheet: actions in the document's order, directions up, left, down, right. */
export function classicLayout(
  doc: Pick<ExtendedDocument, "pieces" | "actions">,
  choice: ClassicChoice,
): ClassicLayout {
  const rows: ClassicRow[] = [];
  let x = 0;
  let y = 0;
  let column = SMALL;
  let height = 1;
  for (const [action, def] of Object.entries(doc.actions)) {
    if (choice === "lpc" && def.source !== "lpc") continue;
    const all = EXTENDED_DIRECTIONS.flatMap((d) => def.directions[d] ?? []);
    const fits = all.every((f) => {
      const [x0, y0, x1, y1] = frameBounds(doc, f);
      return (
        x0 >= -0.01 && y0 >= -0.01 && x1 <= SMALL + 0.01 && y1 <= SMALL + 0.01
      );
    });
    const cell = fits ? SMALL : LARGE;
    const offset: Point = fits ? [0, 0] : [...LARGE_OFFSET];
    for (const dir of EXTENDED_DIRECTIONS) {
      const frames = def.directions[dir];
      if (!frames?.length) continue;
      if (y + cell > CLASSIC_MAX_HEIGHT) {
        x += column;
        y = 0;
        column = SMALL;
      }
      rows.push({ action, dir, x, y, cell, offset, frames });
      y += cell;
      height = Math.max(height, y);
      column = Math.max(column, frames.length * cell);
    }
  }
  return { width: x + column, height, rows };
}

const frameName = (row: ClassicRow, i: number): string =>
  `${row.action}_${row.dir}_${i}`;

const shift = (p: Point, o: Point): Point => [p[0] + o[0], p[1] + o[1]];

/** The JSON that describes the sheet (frames + animations). */
export function classicJson(
  doc: Pick<ExtendedDocument, "actions" | "meta" | "credits">,
  layout: ClassicLayout,
  choice: ClassicChoice,
): Record<string, unknown> {
  const frames: Record<string, unknown> = {};
  const animations: Record<string, Record<string, unknown>> = {};
  for (const row of layout.rows) {
    const def = doc.actions[row.action];
    const names = row.frames.map((f, i) => {
      const name = frameName(row, i);
      frames[name] = {
        frame: { x: row.x + i * row.cell, y: row.y, w: row.cell, h: row.cell },
        duration: Math.round(f.t),
        ...(f.events?.length && { events: f.events }),
        ...(f.points && {
          points: Object.fromEntries(
            Object.entries(f.points).map(([k, p]) => [k, shift(p, row.offset)]),
          ),
        }),
      };
      return name;
    });
    const anim = (animations[row.action] ??= {
      label: def.label,
      source: def.source,
      loop: def.loop,
      ...(def.loopFrom && { loopFrom: def.loopFrom }),
      cell: row.cell,
      ground: {},
      directions: {},
    });
    const ground = def.ground?.[row.dir];
    if (ground)
      (anim.ground as Record<string, Point>)[row.dir] = shift(
        ground,
        row.offset,
      );
    (anim.directions as Record<string, unknown>)[row.dir] = {
      x: row.x,
      y: row.y,
      frames: names,
    };
  }
  return {
    meta: {
      format: "lpc-classic-sheet",
      version: 1,
      image: CLASSIC_IMAGE,
      size: { w: layout.width, h: layout.height },
      cell: SMALL,
      bodyType: doc.meta.bodyType,
      generator: doc.meta.generator,
      baked: choice,
      camera: doc.meta.camera ?? { view: "lpc", yIsHeight: true },
      maps: {
        normal: CLASSIC_NORMAL,
        height: CLASSIC_HEIGHT,
        heightScale: RELIEF_SCALE,
        space: "card",
      },
    },
    frames,
    animations,
    credits: doc.credits,
  };
}

/** Draws every row of the layout from the atlas. */
export function renderClassic(
  ctx: CanvasRenderingContext2D,
  doc: Pick<ExtendedDocument, "pieces">,
  atlas: CanvasImageSource,
  layout: ClassicLayout,
): void {
  const pieces: Record<string, PieceSource> = {};
  for (const [name, p] of Object.entries(doc.pieces))
    pieces[name] = { image: atlas, rect: p.rect, at: p.at, pivot: p.pivot };
  for (const row of layout.rows)
    row.frames.forEach((f, i) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(row.x + i * row.cell, row.y, row.cell, row.cell);
      ctx.clip();
      drawExtendedFrame(
        ctx,
        f,
        pieces,
        row.x + i * row.cell + row.offset[0],
        row.y + row.offset[1],
      );
      ctx.restore();
    });
}

function hashCell(img: Rgba, x: number, y: number, size: number): string {
  let h = 2166136261;
  for (let r = 0; r < size; r++) {
    const o = ((y + r) * img.width + x) * 4;
    for (let k = 0; k < size * 4; k++) {
      h ^= img.data[o + k];
      h = Math.imul(h, 16777619);
    }
  }
  return `${size}:${h >>> 0}`;
}

/**
 * Normal and relief maps of a sheet, cell by cell (`cells`: x, y, size of each drawn
 * frame), with relief.ts: the encodings of the .lpc maps (card-space normal, relief × 16,
 * A = the sheet's alpha). Identical cells are computed once.
 */
export function cellMaps(
  sheet: Rgba,
  cells: readonly [number, number, number][],
): { normal: Rgba; height: Rgba } {
  const normal = makeRgba(sheet.width, sheet.height);
  const height = makeRgba(sheet.width, sheet.height);
  const done = new Map<string, ReturnType<typeof relief>>();
  for (const [x, y, size] of cells) {
    const key = hashCell(sheet, x, y, size);
    let rel = done.get(key);
    if (!rel) {
      const cell = makeRgba(size, size);
      for (let r = 0; r < size; r++) {
        const o = ((y + r) * sheet.width + x) * 4;
        cell.data.set(sheet.data.subarray(o, o + size * 4), r * size * 4);
      }
      rel = relief(cell);
      done.set(key, rel);
    }
    for (let r = 0; r < size; r++)
      for (let c = 0; c < size; c++) {
        const q = r * size + c;
        const i = ((y + r) * sheet.width + x + c) * 4;
        const a = sheet.data[i + 3];
        if (!a) continue;
        normal.data[i] = encodeUnit(rel.normal[q * 3]);
        normal.data[i + 1] = encodeUnit(rel.normal[q * 3 + 1]);
        normal.data[i + 2] = encodeUnit(rel.normal[q * 3 + 2]);
        normal.data[i + 3] = a;
        height.data[i] =
          height.data[i + 1] =
          height.data[i + 2] =
            encodeRelief(rel.depth[q]);
        height.data[i + 3] = a;
      }
  }
  return { normal, height };
}

/** The cells of a layout, for `cellMaps`. */
export const layoutCells = (
  layout: ClassicLayout,
): [number, number, number][] =>
  layout.rows.flatMap((row) =>
    row.frames.map(
      (_, i) =>
        [row.x + i * row.cell, row.y, row.cell] as [number, number, number],
    ),
  );

/** The cells of a plain grid of `size` px (the standard spritesheet). */
export function gridCells(
  width: number,
  height: number,
  size = SMALL,
): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let y = 0; y + size <= height; y += size)
    for (let x = 0; x + size <= width; x += size) out.push([x, y, size]);
  return out;
}
