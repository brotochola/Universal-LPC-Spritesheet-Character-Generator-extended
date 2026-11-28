/**
 * Types and helpers shared by the Pixi reader benchmark page
 * (`scripts/profile/viewer-bench-page.ts` + `viewer-bench-ui.ts`, published as
 * `viewer-bench.html`) and its headless runner (`scripts/profile/viewer-bench.ts`).
 * No DOM, no Node APIs.
 */

/**
 * - `baked`: one Particle per character showing a 64x64 cell of the standard spritesheet.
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

export const DEFAULT_MODES: readonly BenchMode[] = ["baked", "layered"];
export const DEFAULT_COUNTS = [1, 10, 100, 500, 1000, 2000] as const;

/** LPC's walk plus two shotgun actions: all three have baked rows in the standard sheet. */
export const DEFAULT_ACTIONS = [
  "walk",
  "shotgun_walk",
  "shotgun_shoot",
] as const;

/**
 * Actions baked under the standard rows of the spritesheet, in build order
 * (`bakedRowLayout` in `sources/extended/layout.ts`; `shotgun.json` is the only
 * definition whose actions are not `bake: false`). Used when the page is not told.
 */
export const BAKED_EXTENDED_ACTIONS = [
  "shotgun_walk",
  "shotgun_run",
  "shotgun_shoot",
] as const;

/** Frames per scenario: warm-up (not timed), then timed. */
export const RUN_LENGTHS = {
  quick: { warmup: 30, frames: 120 },
  standard: { warmup: 60, frames: 300 },
  long: { warmup: 60, frames: 1200 },
} as const;
export type RunLength = keyof typeof RUN_LENGTHS;

export const FILTERS = ["nearest", "linear"] as const;
export type Filter = (typeof FILTERS)[number];

/**
 * How the page times the GPU:
 * - `timer`: `EXT_disjoint_timer_query_webgl2`, GPU time of `renderer.render()` (no waiting);
 * - `readpixels`: the CPU waits for the GPU by reading 1 pixel back (an upper bound);
 * - `finish`: the CPU waits in `gl.finish()` (Chrome often returns at once: read as a lower bound);
 * - `none`: no GPU number;
 * - `auto`: `timer` when the browser has it, else `readpixels`.
 */
export const GPU_METHODS = [
  "auto",
  "timer",
  "readpixels",
  "finish",
  "none",
] as const;
export type GpuMethod = (typeof GPU_METHODS)[number];
export type ResolvedGpuMethod = Exclude<GpuMethod, "auto">;

export const GPU_LABELS: Record<ResolvedGpuMethod, string> = {
  timer: "GPU time (timer query)",
  readpixels: "GPU wait (CPU blocked in a 1-pixel readPixels, upper bound)",
  finish: "GPU wait (CPU blocked in gl.finish(), may return early)",
  none: "GPU not measured",
};

// ---- the standard sheet ------------------------------------------------------
// Copies of `EXTENDED_DIRECTIONS` (sources/extended/format.ts), `CLASSIC_ROWS` and
// `bakedRowLayout` (sources/extended/layout.ts), checked against them by
// tests/node/scripts/profile/viewer-bench_spec.ts. Importing them would make the
// generator and this page share a chunk, one more request on the generator's first paint.

export const DIRECTIONS = ["up", "left", "down", "right"] as const;

/** First row of each animation of the standard sheet; `true` when it has 4 directions. */
export const STANDARD_ROWS: Readonly<Record<string, [number, boolean]>> = {
  spellcast: [0, true],
  thrust: [4, true],
  walk: [8, true],
  slash: [12, true],
  shoot: [16, true],
  hurt: [20, false],
  climb: [21, false],
  idle: [22, true],
  jump: [26, true],
  sit: [30, true],
  emote: [34, true],
  run: [38, true],
  combat: [42, true],
  "1h_slash": [46, true],
  "1h_halfslash": [50, true],
};

/** Height of the standard rows, in 64-pixel rows. */
export const STANDARD_ROW_COUNT = 54;

/** Baked rows (0-based, after the standard ones) of each action and direction, in order. */
export function bakedRows(
  ids: readonly string[],
): { id: string; dir: (typeof DIRECTIONS)[number]; row: number }[] {
  return ids.flatMap((id, i) =>
    DIRECTIONS.map((dir, d) => ({ id, dir, row: i * 4 + d })),
  );
}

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

/** Comma-separated list, trimmed, empty items dropped. */
export function list(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export type CharacterUrls = {
  name: string;
  /** The extended export (ZIP: PNG + extended JSON), or one `.lpc` file instead. */
  png?: string;
  json?: string;
  lpc?: string;
  /** The standard spritesheet (Download → Spritesheet), for the baked crowds. */
  sheet?: string;
};

/**
 * The characters a benchmark URL names: `png`+`json` pairs (or `lpc`), with `name` and
 * `sheet` at the same position. The generator also passes `baked`, the extended actions
 * baked at the bottom of the sheet in order (`baked=` when none are), and `bakedY`, the y of
 * the first baked row.
 */
export function charactersFromQuery(query: URLSearchParams): {
  characters: CharacterUrls[];
  baked: string[] | null;
  bakedY: number | null;
} {
  const names = query.getAll("name");
  const sheets = query.getAll("sheet");
  const lpcs = query.getAll("lpc");
  const pngs = query.getAll("png");
  const jsons = query.getAll("json");
  const at = (i: number, fallback: string): CharacterUrls => ({
    name: names[i] ?? fallback,
    ...(sheets[i] ? { sheet: sheets[i] } : {}),
  });
  const characters: CharacterUrls[] = lpcs.length
    ? lpcs.map((lpc, i) => ({ ...at(i, `character ${i + 1}`), lpc }))
    : pngs.flatMap((png, i) =>
        jsons[i]
          ? [{ ...at(i, `character ${i + 1}`), png, json: jsons[i] }]
          : [],
      );
  const bakedY = Number.parseInt(query.get("bakedY") ?? "", 10);
  return {
    characters,
    baked: query.has("baked") ? list(query.get("baked") ?? "") : null,
    bakedY: Number.isInteger(bakedY) ? bakedY : null,
  };
}

export type RendererInfo = {
  vendor: string | null;
  renderer: string | null;
  unmaskedVendor: string | null;
  unmaskedRenderer: string | null;
  webglVersion: string | null;
  timerQuery: boolean;
};

export type CharacterInfo = {
  name: string;
  pieces: number;
  /** Action ids, in the document's order. */
  actions: string[];
  maxLayers: number;
  atlas: [number, number];
  /** Size of the standard spritesheet, or null without one (no baked crowds). */
  sheet: [number, number] | null;
  /** Extended actions with baked rows in the sheet, and the y of the first one. */
  baked: string[];
  bakedY: number | null;
  /** In ms. */
  timings: {
    /** Fetching or reading the files (blob: URLs are memory reads). */
    readMs: number;
    /** `JSON.parse`, or decoding the `.lpc` file. */
    parseMs: number;
    decodeAtlasMs: number;
    decodeSheetMs: number;
    /** `new ExtendedSheet(doc, image)`: the piece textures. */
    sheetMs: number;
    /** Uploading the atlas and the spritesheet to the GPU, and waiting for it. */
    uploadMs: number;
    /** Every action and direction resolved ahead of time (`sheet.clip`), when the reader has it. */
    prepareAllMs: number | null;
  };
};

export type LoadResult = {
  readerUrl: string;
  pixiUrl: string;
  /** Whether the reader has `play()` / `update()` (the optimized reader does). */
  readerHasPlay: boolean;
  renderer: RendererInfo;
  crossOriginIsolated: boolean;
  /**
   * `performance.memory` (Chromium only): `precise` when it follows allocations, `cached`
   * when the browser rounds it and refreshes it rarely (then the page reports no heap).
   */
  heap: "precise" | "cached" | "none";
  characters: CharacterInfo[];
};

export type ScenarioOptions = {
  mode: BenchMode;
  count: number;
  actions: string[];
  seed: number;
  filter: Filter;
  gpu: GpuMethod;
  warmup: number;
  frames: number;
};

export type SetupResult = {
  driver: string;
  particles: number;
  visibleParticles: number;
  containers: number;
  /** Baked action used in place of an extended action that has no baked rows. */
  bakedSubstitutes: Record<string, string>;
  /** In ms. */
  timings: {
    /** Textures for the baked cells the scenario uses (baked modes). */
    bakedTexturesMs: number;
    /** Creating the N characters, their particles or sprites, and starting their actions. */
    createMs: number;
    /** First update + render + GPU wait: buffer uploads and shader compiles. */
    firstFrameMs: number;
  };
};

export type FrameOptions = {
  render: boolean;
  gpu: ResolvedGpuMethod;
  /** Keep per-frame samples (off for allocation passes, so they allocate nothing). */
  collect: boolean;
};

export type FrameStats = {
  frames: number;
  /** Our JS: animation and particle writes. */
  update: Stats;
  /** `renderer.render()`: Pixi building and submitting the frame (CPU). */
  render: Stats;
  /** The CPU waiting for the GPU (`readpixels` / `finish`), 0 otherwise. */
  gpuWait: Stats;
  /** GPU time from timer queries (`timer`), else null. */
  gpuTime: Stats | null;
  /** Timer-query samples kept (some are lost to disjoint events). */
  gpuSamples: number;
  /** update + render + GPU wait, one after the other. */
  frame: Stats;
  /** requestAnimationFrame interval (capped by the display rate). */
  raf: Stats;
  elapsedMs: number;
  /** Stopped early (Stop button). */
  aborted: boolean;
};

export type GlCounters = {
  drawCalls: number;
  bufferUploads: number;
  bufferBytes: number;
  textureUploads: number;
};

export type HeapResult = {
  /** `performance.memory.usedJSHeapSize` after creating the crowd, bytes. */
  afterSetupBytes: number;
  /** Before and after the timed frames. */
  beforeFramesBytes: number;
  afterFramesBytes: number;
  /** Growth over the timed frames (GCs make it go down too). */
  growthBytes: number;
};

export type ScenarioResult = {
  mode: BenchMode;
  count: number;
  filter: Filter;
  gpuMethod: ResolvedGpuMethod;
  setup: SetupResult;
  timed: FrameStats;
  gl: GlCounters;
  heap: HeapResult | null;
  /** 1000 / median rAF interval: what was on screen, capped by the display. */
  fpsRaf: number;
  /** 1000 / the larger of the median frame and the median GPU time: headroom, uncapped. */
  fpsEstimate: number;
};

export type BenchResults = {
  generatedAt: string;
  userAgent: string;
  devicePixelRatio: number;
  canvas: [number, number];
  options: {
    counts: number[];
    modes: BenchMode[];
    actions: string[];
    warmup: number;
    frames: number;
    seed: number;
    filter: Filter;
    gpu: GpuMethod;
  };
  load: LoadResult;
  scenarios: ScenarioResult[];
};

/** Resolves `auto`, and `timer` on a browser without timer queries. */
export function resolveGpuMethod(
  method: GpuMethod,
  timerQuery: boolean,
): ResolvedGpuMethod {
  if (method === "auto" || method === "timer")
    return timerQuery ? "timer" : "readpixels";
  return method;
}

/** 1000 / the slower of the CPU frame and the GPU time (medians). */
export function fpsEstimate(timed: FrameStats): number {
  const gpu = timed.gpuTime?.median ?? 0;
  return 1000 / Math.max(timed.frame.median, Number.isFinite(gpu) ? gpu : 0);
}

// ---- report -------------------------------------------------------------------

export function ms(v: number): string {
  if (!Number.isFinite(v)) return "–";
  if (v >= 100) return v.toFixed(0);
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

/** `median / p95 / max`. */
export function triple(s: Stats | null): string {
  return s ? `${ms(s.median)} / ${ms(s.p95)} / ${ms(s.max)}` : "–";
}

export function mb(bytes: number): string {
  return (bytes / 1048576).toFixed(1);
}

/** Heap after setup and its growth over the timed frames, in MB. */
export function heapCell(heap: HeapResult | null): string {
  if (!heap) return "–";
  const sign = heap.growthBytes >= 0 ? "+" : "−";
  return `${mb(heap.afterSetupBytes)} (${sign}${mb(Math.abs(heap.growthBytes))})`;
}

export function rendererName(r: RendererInfo): string {
  return r.unmaskedRenderer ?? r.renderer ?? "(unknown)";
}

/** The GPU column's heading for the methods used. */
export function gpuHeading(scenarios: ScenarioResult[]): string {
  const methods = [...new Set(scenarios.map((s) => s.gpuMethod))];
  if (methods.length === 1 && methods[0] === "timer") return "GPU time";
  if (methods.every((m) => m === "readpixels" || m === "finish"))
    return "GPU wait";
  return "GPU";
}

/** Scenarios by character count, then mode. */
export function sortedScenarios(scenarios: ScenarioResult[]): ScenarioResult[] {
  return [...scenarios].sort(
    (a, b) =>
      a.count - b.count ||
      BENCH_MODES.indexOf(a.mode) - BENCH_MODES.indexOf(b.mode),
  );
}

/** One row of the results table (the page shows the same cells). */
export function resultCells(s: ScenarioResult): string[] {
  const particles =
    s.mode === "baked-sprite"
      ? `${s.count} sprites`
      : `${s.setup.particles} (${s.setup.visibleParticles})`;
  return [
    s.mode,
    String(s.count),
    particles,
    String(s.gl.drawCalls),
    triple(s.timed.update),
    triple(s.timed.render),
    s.gpuMethod === "timer"
      ? triple(s.timed.gpuTime)
      : s.gpuMethod === "none"
        ? "–"
        : triple(s.timed.gpuWait),
    triple(s.timed.frame),
    `${s.fpsRaf.toFixed(0)} (${s.fpsEstimate.toFixed(0)})`,
    heapCell(s.heap),
    `${ms(s.setup.timings.createMs + s.setup.timings.bakedTexturesMs)} / ${ms(s.setup.timings.firstFrameMs)}`,
  ];
}

export function resultHeadings(scenarios: ScenarioResult[]): string[] {
  return [
    "mode",
    "chars",
    "particles (visible)",
    "draws",
    "update",
    "render",
    gpuHeading(scenarios),
    "frame",
    "FPS (est.)",
    "heap MB (Δ)",
    "create / 1st frame",
  ];
}

/** The results as Markdown: what the page copies and the runner prints. */
export function markdownTables(results: BenchResults): string {
  const r = results.load.renderer;
  const o = results.options;
  const scenarios = sortedScenarios(results.scenarios);
  const methods = [...new Set(scenarios.map((s) => s.gpuMethod))];
  const lines = [
    `Renderer: ${rendererName(r)} · ${r.webglVersion ?? "WebGL ?"} · timer query ${r.timerQuery ? "yes" : "no"}`,
    `${results.load.characters.map((c) => c.name).join(", ")} · ${o.frames} frames after ${o.warmup} warm-up · ` +
      `actions ${o.actions.join(", ")} · filter ${o.filter} · ${results.canvas.join("x")} at resolution 1 · ` +
      `timer ${results.load.crossOriginIsolated ? "fine (cross-origin isolated)" : "coarse (~0.1 ms)"}`,
    "",
    "Times in ms per frame, median / p95 / max. update = our JS (animation + particle writes);",
    "render = `renderer.render()` CPU time; " +
      methods.map((m) => GPU_LABELS[m]).join("; ") +
      "; frame = update + render + GPU wait; FPS = from requestAnimationFrame (display-capped), " +
      "est. = 1000 / max(frame, GPU time); heap = `performance.memory` after creating the crowd " +
      "(growth over the timed frames); create = N characters, 1st frame = first render (uploads, shaders).",
    "",
    `| ${resultHeadings(scenarios).join(" | ")} |`,
    `| --- | ${resultHeadings(scenarios)
      .slice(1)
      .map(() => "---:")
      .join(" | ")} |`,
    ...scenarios.map((s) => `| ${resultCells(s).join(" | ")} |`),
    "",
    ...results.load.characters.map((c) => {
      const t = c.timings;
      return (
        `Setup, ${c.name} (${c.pieces} pieces, ${c.maxLayers} layers max, atlas ${c.atlas.join("x")}` +
        `${c.sheet ? `, sheet ${c.sheet.join("x")}` : ", no sheet"}): ` +
        `read ${ms(t.readMs)} ms, parse ${ms(t.parseMs)} ms, decode atlas ${ms(t.decodeAtlasMs)} ms, ` +
        `decode sheet ${ms(t.decodeSheetMs)} ms, textures (\`new ExtendedSheet\`) ${ms(t.sheetMs)} ms, ` +
        `GPU upload ${ms(t.uploadMs)} ms, ` +
        `pre-resolve every action ${t.prepareAllMs === null ? "n/a" : `${ms(t.prepareAllMs)} ms`}.`
      );
    }),
  ];
  const substitutes = Object.entries(
    Object.assign({}, ...scenarios.map((s) => s.setup.bakedSubstitutes)),
  );
  if (substitutes.length)
    lines.push(
      "",
      `Baked substitutes (no baked rows): ${substitutes.map(([a, b]) => `${a} → ${b}`).join(", ")}.`,
    );
  return `${lines.join("\n")}\n`;
}
