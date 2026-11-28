/**
 * Types and helpers shared by the extended-viewer benchmark runner
 * (`scripts/profile/viewer-bench.ts`, Node) and its page
 * (`scripts/profile/viewer-bench-page.ts`, browser). No DOM, no Node APIs.
 */

/**
 * - `baked`: one Particle per character showing a 64x64 cell of the classic sheet.
 * - `baked-sprite`: the same with one Sprite per character (the usual AnimatedSprite setup).
 * - `layered`: the lpc-extended reader, `play()` once then `update(dt)` every frame.
 * - `layered-fit`: the same, each character's particle pool sized to its action
 *   (`sheet.layersFor(action)`) instead of the sheet's widest frame.
 * - `layered-show`: the reader through its original per-frame calls,
 *   `show(sheet.frames(action, dir)[sheet.frameIndexAt(action, dir, ms)])`.
 */
export const BENCH_MODES = [
  "baked",
  "baked-sprite",
  "layered",
  "layered-fit",
  "layered-show",
] as const;
export type BenchMode = (typeof BENCH_MODES)[number];

export const DEFAULT_COUNTS = [1, 10, 100, 500, 1000, 2000, 5000] as const;

/** LPC's walk plus two shotgun actions: all three have baked rows in the classic sheet. */
export const DEFAULT_ACTIONS = [
  "walk",
  "shotgun_walk",
  "shotgun_shoot",
] as const;

/**
 * Actions baked under the standard rows of the classic sheet, in build order
 * (`bakedRowLayout` in `sources/extended/layout.ts`; `shotgun.json` is the only
 * definition whose actions are not `bake: false`).
 */
export const BAKED_EXTENDED_ACTIONS = [
  "shotgun_walk",
  "shotgun_run",
  "shotgun_shoot",
] as const;

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
/** Animation time advanced per frame, whatever the frame really took (60 FPS). */
export const FRAME_DT_MS = 1000 / 60;

export type Stats = {
  median: number;
  p95: number;
  max: number;
  mean: number;
};

/** Median, 95th percentile, max and mean of a sample (nearest-rank percentiles). */
export function summarize(values: ArrayLike<number>): Stats {
  const sorted = Array.from(values)
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (sorted.length === 0)
    return { median: NaN, p95: NaN, max: NaN, mean: NaN };
  const at = (q: number): number =>
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  const sum = sorted.reduce((s, v) => s + v, 0);
  return {
    median: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1],
    mean: sum / sorted.length,
  };
}

export type LoadOptions = {
  /** URL of the viewer page whose reader is benchmarked. */
  readerUrl: string;
  /** URL of the folder with `<name>.json`, `<name>.png` and `<name>.sheet.png`. */
  dataUrl: string;
  characters: string[];
};

export type RendererInfo = {
  vendor: string | null;
  renderer: string | null;
  unmaskedVendor: string | null;
  unmaskedRenderer: string | null;
  webglVersion: string | null;
  timerQuery: boolean;
};

export type LoadResult = {
  pixiUrl: string;
  /** Whether the reader has `play()` / `update()` (the optimized reader does). */
  readerHasPlay: boolean;
  renderer: RendererInfo;
  crossOriginIsolated: boolean;
  /** Summed over the character types, in ms. */
  timings: {
    parseJsonMs: number;
    decodeAtlasMs: number;
    decodeSheetMs: number;
    /** `new ExtendedSheet(doc, image)`: piece textures (+ anything else the constructor does). */
    sheetMs: number;
    /** Resolving every action and direction ahead of time (`sheet.clip`), when the reader has it. */
    prepareAllMs: number | null;
  };
  types: {
    name: string;
    pieces: number;
    actions: number;
    maxLayers: number;
    atlas: [number, number];
    sheet: [number, number];
  }[];
};

export type ScenarioOptions = {
  mode: BenchMode;
  count: number;
  actions: string[];
  seed: number;
};

export type SetupResult = {
  driver: string;
  particles: number;
  visibleParticles: number;
  containers: number;
  /** Baked action used in place of an extended action that has no baked rows. */
  bakedSubstitutes: Record<string, string>;
  timings: {
    /** Textures for the baked cells the scenario uses (baked modes). */
    bakedTexturesMs: number;
    /** Creating the N characters, their particles or sprites, and starting their actions. */
    createMs: number;
    /** First update + render + GPU wait: texture uploads and shader compiles. */
    firstFrameMs: number;
  };
};

export type FrameOptions = {
  render: boolean;
  /** Wait for the GPU after rendering (1-pixel readPixels), timed as `gpu`. */
  sync: boolean;
  /** Keep per-frame samples (off for the allocation passes, so they allocate nothing). */
  collect: boolean;
};

export type FrameStats = {
  frames: number;
  update: Stats;
  render: Stats;
  gpu: Stats;
  frame: Stats;
  /** requestAnimationFrame interval (capped by the display rate, 60 Hz headless). */
  raf: Stats;
  elapsedMs: number;
};

export type GlCounters = {
  drawCalls: number;
  bufferUploads: number;
  bufferBytes: number;
  textureUploads: number;
};
