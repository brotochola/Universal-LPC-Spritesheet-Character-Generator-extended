// Builds the extended actions of a character:
//
// * the region below the standard sheet: pre-rendered ("baked") rows for the
//   extended actions that ask for them (only those rows go into the spritesheet);
// * the cut pieces those actions use, packed under the baked rows of `canvas`;
// * the atlas of the extended export (`atlas.ts`): every standard frame split into
//   parts and every drawing stored once, with all the actions as layers over it.
//
// Inputs are the character rendered by layer group (head, head layers behind
// the body, gear, body), one band of 4 rows per standard animation.

import { loadImage } from "../canvas/load-image.ts";
import { ANIMATION_OFFSETS } from "../state/constants.ts";
import {
  buildAtlas,
  STANDARD_SHEET_HEIGHT,
  type AtlasInput,
  type AtlasResult,
} from "./atlas.ts";
import { drawExtendedFrame, type PieceSource } from "./draw.ts";
import {
  EXTENDED_DIRECTIONS,
  type CreditEntry,
  type ExportedPiece,
  type ExtendedAction,
  type ExtendedDefinition,
  type ExtendedDirection,
  type ExtendedParts,
  type MaskReference,
  type Point,
  type RectXYWH,
} from "./format.ts";
import {
  EXTENDED_GROUPS,
  HEAD_PARTS,
  type ExtendedGroup,
  type HeadPart,
} from "./groups.ts";
import { layerMap, seamPatch, type BodyPiece } from "./seams.ts";
import type { PieceMaps } from "./piece-maps.ts";
import type { RotateFn } from "./prerotate.ts";
import type { RotationMethod } from "./rotate.ts";
import { APP_DEFAULT_ROTATION, ROTATORS } from "./rotators.ts";
import { actionFrameCount, bakedRowLayout, shelfPack } from "./layout.ts";
import {
  CELL,
  buildPiece,
  computeArmMask,
  cropRgba,
  extractCell,
  extractMaskCell,
  opaqueBounds,
  type Rgba,
} from "./pixels.ts";

type DefinitionEntry = {
  id: string;
  /** Body types authored in the definition (checked when it loads). */
  bodyTypes: readonly string[];
  load: () => Promise<ExtendedDefinition>;
};

/**
 * Extended action definitions. They are loaded lazily (they are large) the
 * first time a character with a supported body type is rendered.
 */
export const EXTENDED_DEFINITIONS: readonly DefinitionEntry[] = [
  {
    id: "shotgun",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/shotgun.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "m16",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/m16.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "ak47",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/ak47.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "pistol",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/pistol.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "revolver",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/revolver.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "fall",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/fall.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "death",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/death.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "look",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/look.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "phone",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/phone.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "gestures",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/gestures.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "social",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/social.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "melee",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/melee.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "carry_panic",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/carry_panic.json"))
        .default as unknown as ExtendedDefinition,
  },
  {
    id: "blast",
    bodyTypes: ["male", "female"],
    load: async () =>
      (await import("./definitions/blast.json"))
        .default as unknown as ExtendedDefinition,
  },
];

const loadedDefinitions = new Map<string, Promise<ExtendedDefinition>>();

function loadDefinition(entry: DefinitionEntry): Promise<ExtendedDefinition> {
  let p = loadedDefinitions.get(entry.id);
  if (!p) {
    p = entry.load();
    loadedDefinitions.set(entry.id, p);
    p.catch(() => loadedDefinitions.delete(entry.id));
  }
  return p;
}

/** Body types the extended actions are authored for. */
export function extendedBodyTypes(): string[] {
  return [...new Set(EXTENDED_DEFINITIONS.flatMap((d) => d.bodyTypes))];
}

export function supportsExtended(bodyType: string): boolean {
  return EXTENDED_DEFINITIONS.some((d) => d.bodyTypes.includes(bodyType));
}

export type ExtendedBaked = Record<
  ExtendedDirection,
  { y: number; frames: number }
>;

/** The extended export: one image with every drawing once, and the actions over it. */
export type ExtendedAtlas = Omit<AtlasResult, "image" | "maps"> & {
  canvas: HTMLCanvasElement;
  /**
   * The lighting maps (normal, relief) with the atlas's layout, made on the first call
   * (the atlas is built again with `maps`: the same layout, plus the reliefs).
   */
  maps: () => PieceMaps;
};

/** Result of {@link buildExtendedRegion}. Every `y` is relative to the region top. */
export type ExtendedRegion = {
  bodyType: string;
  /** Baked rows (`bakedHeight` px) followed by the cut pieces. */
  canvas: HTMLCanvasElement;
  /** Height of the baked rows: the only part that goes into the spritesheet. */
  bakedHeight: number;
  /** The extended export, built when the standard sheet was given. */
  atlas: ExtendedAtlas | null;
  /**
   * How turned layers are drawn: "nearest" keeps their angle; any other method
   * turned them once into pre-turned atlas pieces (and the baked rows use those).
   */
  rotation: RotationMethod;
  /** Action ids in display order. */
  order: string[];
  actions: Record<string, ExtendedAction>;
  /** Baked rows, only for the actions that are baked. */
  baked: Record<string, ExtendedBaked>;
  /** Pieces inside the region (rects relative to the region top). */
  pieces: Record<string, ExportedPiece>;
  /** Pieces that are frames of the standard sheet (absolute rects, nothing copied). */
  sheetPieces: Record<string, ExportedPiece>;
  /** Loose pieces no action plays (see `ExtendedParts`), only the non-empty ones. */
  parts: Record<string, ExtendedParts>;
  credits: CreditEntry[];
};

/**
 * The character drawn once per layer group: every standard animation, one band
 * of 4 directions each, stacked in `animations` order.
 */
export type GroupSheets = {
  canvases: Record<ExtendedGroup, HTMLCanvasElement>;
  /** The `head` group again, split into hair and face (see `HeadPart`). */
  parts: Record<HeadPart, HTMLCanvasElement>;
  animations: readonly string[];
};

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("extended: 2D context unavailable");
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

const BAND = 4 * CELL;

export function createGroupSheets(
  bodyType: string,
  width: number,
): GroupSheets {
  // the extended actions cut from their source animations; the export splits all of them
  const animations = supportsExtended(bodyType)
    ? Object.keys(ANIMATION_OFFSETS)
    : [];
  const height = Math.max(1, animations.length * BAND);
  const canvases = {} as Record<ExtendedGroup, HTMLCanvasElement>;
  for (const g of EXTENDED_GROUPS) canvases[g] = newCanvas(width, height);
  const parts = {} as Record<HeadPart, HTMLCanvasElement>;
  for (const p of HEAD_PARTS) parts[p] = newCanvas(width, height);
  return { canvases, parts, animations };
}

/** Y of an animation band inside the group sheets, or null if it is not kept. */
export function groupBandY(
  sheets: GroupSheets,
  animation: string,
): number | null {
  const i = sheets.animations.indexOf(animation);
  return i < 0 ? null : i * BAND;
}

/** Pixels of the top-left `width` x `height` of a canvas (all of it by default). */
function canvasToRgba(
  canvas: HTMLCanvasElement,
  width: number = canvas.width,
  height: number = canvas.height,
): Rgba {
  const data = context(canvas).getImageData(
    0,
    0,
    Math.min(width, canvas.width),
    Math.min(height, canvas.height),
  );
  return { width: data.width, height: data.height, data: data.data };
}

function imageToRgba(img: HTMLImageElement): Rgba {
  const c = newCanvas(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height,
  );
  context(c).drawImage(img, 0, 0);
  return canvasToRgba(c);
}

type ArmSheet = { mask: Uint8Array; width: number; height: number };
const armSheetCache = new Map<string, Promise<ArmSheet>>();

/** Arm mask of one animation sheet (4 directions), cached per body type and animation. */
function armSheet(ref: MaskReference, anim: string): Promise<ArmSheet> {
  const key = `${ref.body}|${ref.clothes.join(",")}|${anim}`;
  let cached = armSheetCache.get(key);
  if (!cached) {
    cached = (async () => {
      const body = imageToRgba(
        await loadImage(`spritesheets/${ref.body}${anim}.png`),
      );
      const clothes = await Promise.all(
        ref.clothes.map(async (c) => {
          try {
            return imageToRgba(await loadImage(`spritesheets/${c}${anim}.png`));
          } catch {
            return null;
          }
        }),
      );
      const mask = computeArmMask(
        body,
        clothes.filter((c): c is Rgba => c !== null),
        ref.rows,
      );
      return { mask, width: body.width, height: body.height };
    })();
    armSheetCache.set(key, cached);
    cached.catch(() => armSheetCache.delete(key));
  }
  return cached;
}

/** @internal Test helper */
export function resetExtendedCachesForTests(): void {
  armSheetCache.clear();
}

type BuiltPiece = {
  rgba: Rgba | null;
  image: CanvasImageSource | null;
  src: RectXYWH;
  at: Point;
  pivot: Point;
  /** Frame the piece was cut from (`anim_dir_frame`), for body pieces. */
  source?: string;
};

function rowOf(
  sheets: GroupSheets,
  anim: string,
  dir: ExtendedDirection,
): number {
  const band = groupBandY(sheets, anim);
  if (band === null)
    throw new Error(`extended: source animation ${anim} not kept`);
  return band + directionRow(anim, dir) * CELL;
}

/** Standard-sheet animations with a single row (no directions). */
const SINGLE_ROW_ANIMATIONS = new Set(["hurt", "climb"]);

/** Where a standard frame sits in the spritesheet. */
export function standardFrameRect(
  anim: string,
  dir: ExtendedDirection,
  frame: number,
): RectXYWH {
  const offset = (ANIMATION_OFFSETS as Record<string, number | undefined>)[
    anim
  ];
  if (offset === undefined)
    throw new Error(`extended: unknown standard animation ${anim}`);
  return [frame * CELL, offset + directionRow(anim, dir) * CELL, CELL, CELL];
}

/** Row of a direction inside an animation (0 for single-row animations such as hurt). */
function directionRow(anim: string, dir: ExtendedDirection): number {
  return SINGLE_ROW_ANIMATIONS.has(anim) ? 0 : EXTENDED_DIRECTIONS.indexOf(dir);
}

/** Remove layers whose piece came out empty (nothing to draw for this character). */
function pruneAction(
  action: ExtendedAction,
  known: ReadonlySet<string>,
): ExtendedAction {
  const directions = {} as Record<
    ExtendedDirection,
    ExtendedAction["directions"][ExtendedDirection]
  >;
  for (const d of EXTENDED_DIRECTIONS) {
    directions[d] = action.directions[d].map((f) => ({
      ...f,
      layers: f.layers.filter((l) => known.has(l.p)),
    }));
  }
  return { ...action, directions };
}

/** Loose piece sets without the pieces that came out empty (and empty fragments). */
function pruneParts(
  sets: Record<string, ExtendedParts>,
  known: ReadonlySet<string>,
): Record<string, ExtendedParts> {
  const out: Record<string, ExtendedParts> = {};
  for (const [set, byDir] of Object.entries(sets)) {
    const dirs = {} as ExtendedParts;
    for (const d of EXTENDED_DIRECTIONS) {
      dirs[d] = {};
      for (const [name, pieces] of Object.entries(byDir[d])) {
        const kept = pieces.filter((p) => known.has(p));
        if (kept.length) dirs[d][name] = kept;
      }
    }
    out[set] = dirs;
  }
  return out;
}

/** Pack the built pieces in a canvas of `width`. */
function packPieces(
  built: ReadonlyMap<string, BuiltPiece>,
  width: number,
): { packed: ReturnType<typeof shelfPack>; atlas: HTMLCanvasElement } {
  const packed = shelfPack(
    [...built.entries()].map(([name, p]) => ({
      name,
      w: p.src[2],
      h: p.src[3],
    })),
    width,
  );
  const atlas = newCanvas(width, Math.max(1, packed.height));
  const atlasCtx = context(atlas);
  for (const [name, p] of built) {
    const [dx, dy] = packed.rects[name];
    if (p.rgba) {
      const data = new ImageData(
        new Uint8ClampedArray(p.rgba.data),
        p.rgba.width,
        p.rgba.height,
      );
      atlasCtx.putImageData(data, dx, dy);
    } else if (p.image) {
      const [sx, sy, w, h] = p.src;
      atlasCtx.drawImage(p.image, sx, sy, w, h, dx, dy, w, h);
    }
  }
  return { packed, atlas };
}

/**
 * Compose every frame and close the gaps that open where body pieces of
 * different frames meet (see `seams.ts`): each frame that needs it gets a small
 * patch piece, drawn last. Returns whether any patch was added.
 */
function closeSeams(
  built: Map<string, BuiltPiece>,
  order: readonly string[],
  actions: Record<string, ExtendedAction>,
  sources: Record<string, PieceSource>,
): boolean {
  const body: Record<string, BodyPiece> = {};
  for (const [name, p] of built) {
    if (p.rgba) {
      body[name] = {
        image: p.rgba,
        at: p.at,
        pivot: p.pivot,
        source: p.source,
      };
    }
  }
  const probe = newCanvas(CELL, CELL);
  const ctx = context(probe);
  let added = false;
  for (const id of order) {
    for (const dir of EXTENDED_DIRECTIONS) {
      actions[id].directions[dir].forEach((frame, i) => {
        // a seam needs two pieces that were not together in one frame
        const map = layerMap(frame.layers, body);
        const first = map.find((v) => v >= 0);
        if (first === undefined || map.every((v) => v < 0 || v === first)) {
          return;
        }
        ctx.clearRect(0, 0, CELL, CELL);
        drawExtendedFrame(ctx, frame, sources, 0, 0);
        const patch = seamPatch(canvasToRgba(probe), map);
        const bounds = patch && opaqueBounds(patch);
        if (!patch || !bounds) return;
        const name = `${id}_${dir}_${i}.seam`;
        built.set(name, {
          rgba: cropRgba(patch, bounds),
          image: null,
          src: [0, 0, bounds[2], bounds[3]],
          at: [bounds[0], bounds[1]],
          pivot: [CELL / 2 - bounds[0], CELL / 2 - bounds[1]],
        });
        frame.layers.push({ p: name });
        added = true;
      });
    }
  }
  return added;
}

/**
 * Cut the pieces, pack them, and bake every action row.
 * Returns null when no extended action is authored for `bodyType`.
 */
export async function buildExtendedRegion(
  bodyType: string,
  groups: GroupSheets,
  width: number,
  /** The canvas holding the standard sheet (source of `frame` pieces when baking). */
  standard: CanvasImageSource | null = null,
  /** How layers turned by other than quarter turns are drawn (see rotate.ts). */
  rotation: RotationMethod = APP_DEFAULT_ROTATION,
): Promise<ExtendedRegion | null> {
  const defs = (
    await Promise.all(
      EXTENDED_DEFINITIONS.filter((d) => d.bodyTypes.includes(bodyType)).map(
        loadDefinition,
      ),
    )
  ).filter((d) => d.bodyTypes[bodyType]);
  if (defs.length === 0) return null;

  const sheets = {} as Record<ExtendedGroup, Rgba>;
  for (const g of EXTENDED_GROUPS) sheets[g] = canvasToRgba(groups.canvases[g]);
  // the hair / face sheets are only read when a piece needs them
  const partSheets = new Map<HeadPart, Rgba>();
  const partSheet = (p: HeadPart): Rgba => {
    let sheet = partSheets.get(p);
    if (!sheet) partSheets.set(p, (sheet = canvasToRgba(groups.parts[p])));
    return sheet;
  };

  const built = new Map<string, BuiltPiece>();
  // the weapons share most body pieces (same poses): a piece already cut from
  // the same recipe is not cut again, and a source cell is copied out once
  const cutFrom = new Map<string, string>();
  const cells = new Map<string, Rgba>();
  const cellOf = (g: ExtendedGroup, x: number, y: number): Rgba => {
    const key = `${g}:${x}:${y}`;
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = extractCell(sheets[g], x, y)));
    return cell;
  };
  const sheetPieces: Record<string, ExportedPiece> = {};
  const bakeIds: string[] = [];
  /** Actions whose pieces fly apart on purpose: their gaps are not seams. */
  const apart = new Set<string>();
  const order: string[] = [];
  const actions: Record<string, ExtendedAction> = {};
  const parts: Record<string, ExtendedParts> = {};
  const credits: CreditEntry[] = [];

  for (const def of defs) {
    const bt = def.bodyTypes[bodyType];
    const ref = def.maskReference[bodyType];
    const cutRecipes = Object.values(bt.pieces).filter(
      (r) => r.kind !== "frame",
    );
    const anims = [...new Set(cutRecipes.map((r) => r.anim))];
    const masks = new Map<string, ArmSheet>();
    if (ref) {
      await Promise.all(
        anims.map(async (a) => {
          masks.set(a, await armSheet(ref, a));
        }),
      );
    }

    for (const [name, recipe] of Object.entries(bt.pieces)) {
      if (recipe.kind === "frame") {
        sheetPieces[name] = {
          rect: standardFrameRect(recipe.anim, recipe.dir, recipe.frame),
          at: [0, 0],
          pivot: recipe.pivot ?? [CELL / 2, CELL / 2],
        };
        continue;
      }
      const recipeKey = JSON.stringify(recipe);
      if (cutFrom.get(name) === recipeKey) continue;
      cutFrom.set(name, recipeKey);
      const y = rowOf(groups, recipe.anim, recipe.dir);
      const x = recipe.frame * CELL;
      const m = masks.get(recipe.anim) ?? {
        mask: new Uint8Array(0),
        width: 0,
        height: 0,
      };
      const piece = buildPiece(recipe, {
        body: cellOf("body", x, y),
        head: cellOf("head", x, y),
        headBack: cellOf("headBack", x, y),
        gear: cellOf("gear", x, y),
        gearBack: cellOf("gearBack", x, y),
        ...(recipe.kind === "hair" || recipe.kind === "face"
          ? { [recipe.kind]: extractCell(partSheet(recipe.kind), x, y) }
          : {}),
        arm: extractMaskCell(
          m.mask,
          m.width,
          m.height,
          x,
          directionRow(recipe.anim, recipe.dir) * CELL,
        ),
      });
      const bounds = opaqueBounds(piece);
      if (!bounds) continue;
      const pivotCell = recipe.pivot ?? [CELL / 2, CELL / 2];
      built.set(name, {
        rgba: cropRgba(piece, bounds),
        image: null,
        src: [0, 0, bounds[2], bounds[3]],
        at: [bounds[0], bounds[1]],
        pivot: [pivotCell[0] - bounds[0], pivotCell[1] - bounds[1]],
        source: `${recipe.anim}_${recipe.dir}_${recipe.frame}`,
      });
    }

    if (def.props.image) {
      const propsImage = await loadImage(`spritesheets/${def.props.image}`);
      for (const [name, prop] of Object.entries(def.props.pieces)) {
        built.set(name, {
          rgba: null,
          image: propsImage,
          src: prop.rect,
          at: [0, 0],
          pivot: prop.pivot,
        });
      }
    }

    const known = new Set([...built.keys(), ...Object.keys(sheetPieces)]);
    for (const { id, bake, seams } of def.actions) {
      const action = bt.actions[id];
      if (!action) continue;
      order.push(id);
      if (bake !== false) bakeIds.push(id);
      if (seams === false) apart.add(id);
      actions[id] = pruneAction(action, known);
    }
    Object.assign(parts, pruneParts(bt.parts ?? {}, known));
    credits.push(...def.props.credits);
  }

  // ---- pack the atlas ------------------------------------------------------
  let { packed, atlas } = packPieces(built, width);
  const sourcesOn = (image: HTMLCanvasElement): Record<string, PieceSource> => {
    const out: Record<string, PieceSource> = {};
    if (standard) {
      for (const [name, p] of Object.entries(sheetPieces)) {
        out[name] = { image: standard, ...p };
      }
    }
    for (const [name, p] of built) {
      const rect = packed.rects[name];
      if (rect) out[name] = { image, rect, at: p.at, pivot: p.pivot };
    }
    return out;
  };

  // ---- close the seams where body pieces of different frames meet ----------
  if (
    closeSeams(
      built,
      order.filter((id) => !apart.has(id)),
      actions,
      sourcesOn(atlas),
    )
  ) {
    ({ packed, atlas } = packPieces(built, width));
  }

  // ---- bake rows -----------------------------------------------------------
  const rows = bakedRowLayout(bakeIds);
  const bakedHeight = rows.length * CELL;
  const region = newCanvas(width, bakedHeight + packed.height);
  const ctx = context(region);
  ctx.drawImage(atlas, 0, bakedHeight);

  const sources = sourcesOn(atlas);
  const pieces: Record<string, ExportedPiece> = {};
  for (const [name, p] of built) {
    const rect = packed.rects[name];
    pieces[name] = {
      rect: [rect[0], rect[1] + bakedHeight, rect[2], rect[3]],
      at: p.at,
      pivot: p.pivot,
    };
  }

  const baked: Record<string, ExtendedBaked> = {};
  for (const { id, dir, row } of rows) {
    const frames = actions[id].directions[dir];
    baked[id] ??= {} as ExtendedBaked;
    baked[id][dir] = { y: row * CELL, frames: frames.length };
    frames.forEach((frame, i) => {
      if ((i + 1) * CELL > width) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * CELL, row * CELL, CELL, CELL);
      ctx.clip();
      drawExtendedFrame(ctx, frame, sources, i * CELL, row * CELL);
      ctx.restore();
    });
  }

  const baker = rotation === "nearest" ? undefined : ROTATORS[rotation];
  const exported =
    standard instanceof HTMLCanvasElement
      ? exportAtlas(
          standard,
          sheets,
          groups,
          region,
          { order, actions, pieces, sheetPieces },
          baker && { tag: rotation, fn: baker },
        )
      : null;
  // the baked rows show the turned layers the way the export draws them
  if (exported && baker) {
    const turned: Record<string, PieceSource> = {};
    for (const [name, p] of Object.entries(exported.pieces)) {
      turned[name] = { image: exported.canvas, ...p };
    }
    for (const { id, dir, row } of rows) {
      exported.actions[id].directions[dir].forEach((frame, i) => {
        if ((i + 1) * CELL > width) return;
        ctx.clearRect(i * CELL, row * CELL, CELL, CELL);
        ctx.save();
        ctx.beginPath();
        ctx.rect(i * CELL, row * CELL, CELL, CELL);
        ctx.clip();
        drawExtendedFrame(ctx, frame, turned, i * CELL, row * CELL);
        ctx.restore();
      });
    }
  }

  return {
    bodyType,
    canvas: region,
    bakedHeight,
    atlas: exported,
    rotation: baker ? rotation : "nearest",
    order,
    actions,
    baked,
    pieces,
    sheetPieces,
    parts,
    credits,
  };
}

/** The extended export of this character (see `atlas.ts`). */
function exportAtlas(
  standard: HTMLCanvasElement,
  sheets: Record<ExtendedGroup, Rgba>,
  groups: GroupSheets,
  region: HTMLCanvasElement,
  built: Pick<ExtendedRegion, "order" | "actions" | "pieces" | "sheetPieces">,
  rotate?: { tag: string; fn: RotateFn },
): ExtendedAtlas {
  const input: AtlasInput = {
    // only the standard rows: custom animations below them are not split
    standard: canvasToRgba(
      standard,
      groups.canvases.body.width,
      STANDARD_SHEET_HEIGHT,
    ),
    groups: sheets,
    bandY: (animation) => groupBandY(groups, animation),
    regionImage: canvasToRgba(region),
    regionPieces: built.pieces,
    framePieces: built.sheetPieces,
    extendedActions: built.order.map((id) => ({
      id,
      action: built.actions[id],
    })),
    rotate,
  };
  const { image, ...result } = buildAtlas(input);
  let maps: PieceMaps | undefined;
  const canvas = newCanvas(image.width, image.height);
  context(canvas).putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  return {
    ...result,
    canvas,
    maps: () => (maps ??= buildAtlas({ ...input, maps: true }).maps!),
  };
}

/** Frame durations of an action (all directions share the same timing). */
export function actionDurations(action: ExtendedAction): number[] {
  const longest = EXTENDED_DIRECTIONS.reduce<ExtendedDirection>(
    (best, d) =>
      action.directions[d].length > action.directions[best].length ? d : best,
    "down",
  );
  return action.directions[longest].map((f) => f.t);
}

export { actionFrameCount };
