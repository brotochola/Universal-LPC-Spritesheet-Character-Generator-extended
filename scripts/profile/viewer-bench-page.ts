/**
 * The benchmark engine of `viewer-bench.html` (UI: `viewer-bench-ui.ts`; headless runner:
 * `viewer-bench.ts`). Animates a crowd of exported characters at 1280x720 with the Pixi v8
 * reader of `tools/extended-viewer/index.html`, either layered (the lpc-extended JSON, one
 * Particle per layer slot) or baked (one 64x64 cell of the standard spritesheet per
 * character, or that cell trimmed to its opaque bounds), and times every frame: our update,
 * `renderer.render()`, and the GPU (timer queries when the browser has them, else the wait
 * for it). It also adds up the area of the quads each frame draws (the fill).
 *
 * The reader is not copied: the page fetches the viewer page (`readerUrl`), takes its module
 * script up to `// ===== READER END =====` and imports it from a Blob, so the benchmark
 * measures the code the viewer shows and publishes. Pixi comes from the URL that script
 * imports.
 *
 * @see tools/extended/README.md#benchmark
 */

// types only: a value imported from sources/ would be a chunk shared with the generator
import {
  ExtendedDirection,
  type ExtendedDocument,
  resolveExtendedDocument,
  ExtendedFrame,
} from "../../sources/extended/format.ts";
import {
  BAKED_EXTENDED_ACTIONS,
  DIRECTIONS,
  STANDARD_ROWS,
  STANDARD_ROW_COUNT,
  bakedRows,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FRAME_DT_MS,
  fpsEstimate,
  isBaked,
  isGpu,
  opaqueBounds,
  resolveGpuMethod,
  summarize,
  type BakedMode,
  type Bounds,
  type CharacterInfo,
  type Filter,
  type FrameOptions,
  type FrameStats,
  type GlCounters,
  type GpuMode,
  type GpuStaticInfo,
  type HeapResult,
  type LoadResult,
  type RendererInfo,
  type ResolvedGpuMethod,
  type ScenarioOptions,
  type ScenarioResult,
  type SetupResult,
} from "./viewer-bench-shared.ts";
import {
  importReader,
  type PixiApplication,
  type PixiContainer,
  type PixiDisplay,
  type PixiModule,
  type PixiParticle,
  type PixiParticleContainer,
  type PixiTexture,
  type PixiTextureSource,
  type PlayingCharacter,
  type ReaderCharacter,
  type ReaderModule,
  type ReaderSheet,
} from "./viewer-bench-reader.ts";
import { GPU_VARIANTS, GpuCharacter, GpuCrowd, GpuStage } from "./gpu-crowd.ts";
import { frameCount } from "./gpu-crowd-pack.ts";
import {
  DEFAULT_COMPARE_TIMES,
  compareWithPixi,
  type CompareResult,
} from "./gpu-crowd-compare.ts";

type Dir = ExtendedDirection;
const CELL = 64;
const STANDARD_HEIGHT = STANDARD_ROW_COUNT * CELL;

/** A file: a Blob (file picker, or a blob: URL already fetched) or a URL. */
export type FileSource = Blob | string;

export type CharacterInput = {
  name: string;
  /** The extended export: PNG + JSON, or one .lpc file. */
  png?: FileSource;
  json?: FileSource;
  lpc?: FileSource;
  /** The standard spritesheet (Download → Spritesheet), for the baked crowds. */
  sheet?: FileSource | null;
  /** Extended actions baked at the bottom of the sheet, in order (null: guess). */
  baked?: string[] | null;
  /** Y of the first baked row (null: the bottom rows of the sheet). */
  bakedY?: number | null;
};

type CharacterType = {
  info: CharacterInfo;
  doc: ExtendedDocument;
  sheet: ReaderSheet;
  /** The standard spritesheet, or null. */
  baked: (PixiTexture & { source: PixiTextureSource }) | null;
  /** The same, decoded: where `baked-trim` reads its pixels. */
  sheetImage: ImageBitmap | null;
  /** Baked cell textures by `row * 1000 + col`. */
  cells: Map<number, PixiTexture>;
  /** Opaque bounds of the cells trimmed so far, inside the cell, by `row * 1000 + col`. */
  bounds: Map<number, Bounds>;
  /** Textures of those bounds, by `row * 1000 + col`. */
  trimmed: Map<number, PixiTexture>;
  /** The decoded atlas, for the GPU crowd. */
  atlas: ImageBitmap;
  /** Its tables on the GPU crowd's canvas, built by the first GPU scenario. */
  gpu: GpuCharacter | null;
};

/** The cells `[col, row]` a baked animation shows, and the action it plays (or a stand-in). */
type BakedCells = { id: string; cells: [number, number][] };

/** A baked animation: when each frame ends, and the cell (or trimmed cell) it shows. */
type BakedClip = {
  duration: number;
  loop: boolean;
  /** Where a loop restarts (ms): the end of the frame before `loopFrom`. */
  loopStart: number;
  ends: Float64Array;
  textures: PixiTexture[];
};

type Scene = {
  driver: string;
  update(dt: number): void;
  /** Draws the frame (Pixi's `renderer.render`, or the GPU crowd's draw). */
  render(): void;
  /** The context it draws with: what countGl and the GPU timer watch. */
  gl: WebGL2RenderingContext;
  particles(): PixiParticle[];
  /** Area of the quads the next render draws, in pixels (no allocation). */
  fill(): number;
  holders: PixiDisplay[];
  /** GPU scenes: instances and the quads they draw now (Pixi scenes count particles). */
  instances?: () => { total: number; visible: number };
  gpu?: GpuStaticInfo[];
  dispose?: () => void;
};

type Bench = {
  pixi: PixiModule;
  reader: ReaderModule;
  app: PixiApplication;
  gl: WebGL2RenderingContext;
  started: Omit<LoadResult, "characters">;
  types: CharacterType[];
  scene: Scene | null;
  /** Where the canvases go. */
  parent: HTMLElement;
  /** The GPU crowd's own canvas, made by the first GPU scenario. */
  gpuStage: GpuStage | null;
};

let bench: Bench | null = null;
let stopping = false;

function ready(): Bench {
  if (!bench) throw new Error("viewerBench.start() first");
  return bench;
}

function playing(): { bench: Bench; scene: Scene } {
  const b = ready();
  if (!b.scene) throw new Error("viewerBench.setup() first");
  return { bench: b, scene: b.scene };
}

// ---- loading -----------------------------------------------------------------

function rendererInfo(gl: WebGL2RenderingContext): RendererInfo {
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const read = (p: number): string | null => {
    const v: unknown = gl.getParameter(p);
    return v == null ? null : String(v);
  };
  return {
    vendor: read(gl.VENDOR),
    renderer: read(gl.RENDERER),
    unmaskedVendor: debug ? read(debug.UNMASKED_VENDOR_WEBGL) : null,
    unmaskedRenderer: debug ? read(debug.UNMASKED_RENDERER_WEBGL) : null,
    webglVersion: read(gl.VERSION),
    timerQuery: gl.getExtension("EXT_disjoint_timer_query_webgl2") !== null,
  };
}

async function blobOf(source: FileSource): Promise<Blob> {
  if (source instanceof Blob) return source;
  const response = await fetch(source);
  if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
  return response.blob();
}

/** Where the baked rows of an extended action are, or none when the sheet cannot hold them. */
function bakedLayout(
  input: CharacterInput,
  doc: ExtendedDocument,
  sheetHeight: number,
): { baked: string[]; bakedY: number | null } {
  const ids =
    input.baked ?? BAKED_EXTENDED_ACTIONS.filter((id) => id in doc.actions);
  const height = bakedRows(ids).length * CELL;
  const bakedY = input.bakedY ?? sheetHeight - height;
  if (
    ids.length === 0 ||
    bakedY < STANDARD_HEIGHT ||
    bakedY + height > sheetHeight
  )
    return { baked: [], bakedY: null };
  return { baked: ids, bakedY };
}

async function loadCharacter(
  b: Pick<Bench, "pixi" | "reader" | "app" | "gl">,
  input: CharacterInput,
): Promise<CharacterType> {
  const { pixi, reader } = b;
  let t = performance.now();
  const lpc = input.lpc ? await blobOf(input.lpc) : null;
  const jsonBlob = !lpc && input.json ? await blobOf(input.json) : null;
  const pngBlob = !lpc && input.png ? await blobOf(input.png) : null;
  const sheetBlob = input.sheet ? await blobOf(input.sheet) : null;
  const jsonText = jsonBlob ? await jsonBlob.text() : "";
  const readMs = performance.now() - t;

  t = performance.now();
  let doc: ExtendedDocument;
  let atlasBlob: Blob;
  if (lpc) {
    if (!reader.readLpc) throw new Error("This reader has no .lpc loader");
    const file = await reader.readLpc(lpc);
    doc = resolveExtendedDocument(file.doc);
    atlasBlob = new Blob([file.png as BlobPart], { type: "image/png" });
  } else {
    if (!pngBlob || !jsonBlob)
      throw new Error(`${input.name}: a PNG and a JSON, or a .lpc file`);
    doc = resolveExtendedDocument(JSON.parse(jsonText));
    atlasBlob = pngBlob;
  }
  const parseMs = performance.now() - t;

  t = performance.now();
  const atlas = await createImageBitmap(atlasBlob);
  const decodeAtlasMs = performance.now() - t;
  t = performance.now();
  const sheetImage = sheetBlob ? await createImageBitmap(sheetBlob) : null;
  const decodeSheetMs = sheetImage ? performance.now() - t : 0;

  t = performance.now();
  const sheet = new reader.ExtendedSheet(doc, atlas);
  const sheetMs = performance.now() - t;
  let prepareAllMs: number | null = null;
  if (sheet.clip) {
    t = performance.now();
    for (const [id, action] of Object.entries(doc.actions))
      for (const dir of DIRECTIONS)
        if (action.directions[dir]) sheet.clip(id, dir);
    prepareAllMs = performance.now() - t;
  }
  let baked: CharacterType["baked"] = null;
  if (sheetImage) {
    baked = pixi.Texture.from(sheetImage);
    baked.source.scaleMode = "nearest";
  }
  t = performance.now();
  b.app.renderer.texture.initSource(sheet.source);
  if (baked) b.app.renderer.texture.initSource(baked.source);
  syncGpu(b.gl, "readpixels");
  const uploadMs = performance.now() - t;
  const layout = sheetImage
    ? bakedLayout(input, doc, sheetImage.height)
    : { baked: [], bakedY: null };
  return {
    doc,
    sheet,
    baked,
    sheetImage,
    atlas,
    gpu: null,
    cells: new Map(),
    bounds: new Map(),
    trimmed: new Map(),
    info: {
      name: input.name,
      pieces: Object.keys(doc.pieces).length,
      actions: Object.keys(doc.actions),
      maxLayers: sheet.maxLayers,
      atlas: [atlas.width, atlas.height],
      sheet: sheetImage ? [sheetImage.width, sheetImage.height] : null,
      ...layout,
      timings: {
        readMs,
        parseMs,
        decodeAtlasMs,
        decodeSheetMs,
        sheetMs,
        uploadMs,
        prepareAllMs,
      },
    },
  };
}

/**
 * Imports the reader and starts Pixi on a 1280x720 canvas (resolution 1, no ticker) inside
 * `parent`. Once per page.
 */
async function start(
  readerUrl: string,
  parent: HTMLElement = document.body,
): Promise<LoadResult> {
  if (bench) throw new Error("viewerBench.start() was already called");
  const { reader, pixi, pixiUrl } = await importReader(readerUrl);
  const app = new pixi.Application();
  await app.init({
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    resolution: 1,
    autoDensity: false,
    antialias: false,
    background: "#56625c",
    autoStart: false,
    sharedTicker: false,
    preference: "webgl",
  });
  app.ticker.stop();
  parent.appendChild(app.canvas);
  const gl = app.renderer.gl;
  if (!gl) throw new Error("The Pixi renderer is not WebGL");
  const started = {
    readerUrl,
    pixiUrl,
    readerHasPlay:
      typeof (reader.ExtendedCharacter.prototype as ReaderCharacter).play ===
      "function",
    renderer: rendererInfo(gl),
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    heap: await probeHeap(),
  };
  bench = {
    pixi,
    reader,
    app,
    gl,
    started,
    types: [],
    scene: null,
    parent,
    gpuStage: null,
  };
  app.renderer.render(app.stage);
  return info();
}

/** The reader, the renderer and the characters loaded so far. */
function info(): LoadResult {
  const b = ready();
  return { ...b.started, characters: b.types.map((t) => t.info) };
}

/** Loads one more character; every scenario spreads the crowd over all of them. */
async function addCharacter(input: CharacterInput): Promise<CharacterInfo> {
  const b = ready();
  const type = await loadCharacter(b, input);
  b.types.push(type);
  return type.info;
}

/** Forgets every character (and removes the crowd). */
function clearCharacters(): void {
  teardown();
  ready().types = [];
}

/** start() then addCharacter() for each input: what the runner calls. */
async function load(
  inputs: CharacterInput[],
  readerUrl: string,
  parent: HTMLElement = document.body,
): Promise<LoadResult> {
  await start(readerUrl, parent);
  for (const input of inputs) await addCharacter(input);
  return info();
}

/** Filtering of the atlases and the spritesheets: nearest (pixel art) or linear (bilinear). */
function setFilter(filter: Filter): void {
  for (const type of ready().types) {
    for (const source of [type.sheet.source, type.baked?.source]) {
      if (!source || source.scaleMode === filter) continue;
      source.scaleMode = filter;
      source.style.update(); // re-applies the sampler of a texture already uploaded
    }
  }
}

// ---- baked cells ---------------------------------------------------------------

/** Closest LPC animation for an extended action that has no baked rows. */
function classicSubstitute(action: string): string {
  if (action.endsWith("_walk")) return "walk";
  if (action.endsWith("_run")) return "run";
  if (action.endsWith("_shoot")) return "shoot";
  if (action.startsWith("fall_")) return "hurt";
  return "idle";
}

/**
 * Cell `[col, row]` of the standard sheet a frame of LPC's own animations was cut from: its
 * pieces are named after it (`walk_down_3.body`, `hurt_2.head`).
 */
function classicCell(frame: ExtendedFrame, dir: Dir): [number, number] {
  for (const { p } of frame.layers) {
    const m =
      /^(.+)_(up|left|down|right)_(\d+)\./.exec(p) ?? /^(.+)_()(\d+)\./.exec(p);
    const row = m && STANDARD_ROWS[m[1]];
    if (!m || !row) continue;
    const [first, directional] = row;
    return [
      Number(m[3]),
      first + (directional ? DIRECTIONS.indexOf((m[2] || dir) as Dir) : 0),
    ];
  }
  throw new Error(
    `No standard cell for a frame of ${frame.layers.map((l) => l.p).join(", ") || "no pieces"}`,
  );
}

/** The cells of the standard sheet an action shows in one direction (or its stand-in's). */
function bakedCells(
  type: CharacterType,
  action: string,
  dir: Dir,
  substitutes: Record<string, string>,
): BakedCells {
  const { doc, info } = type;
  const bakedRow = bakedRows(info.baked).find(
    (r) => r.id === action && r.dir === dir,
  );
  if (bakedRow && info.bakedY !== null) {
    const y = info.bakedY / CELL + bakedRow.row;
    return {
      id: action,
      cells: doc.actions[action].directions[dir].map((_, i) => [i, y]),
    };
  }
  let id = action;
  if (doc.actions[id]?.source !== "lpc") {
    id = classicSubstitute(action);
    substitutes[action] = id;
  }
  return {
    id,
    cells: doc.actions[id].directions[dir].map((f) => classicCell(f, dir)),
  };
}

const cellKey = (col: number, row: number): number => row * 1000 + col;

/**
 * Finds the opaque bounds of the cells `keys` (`row * 1000 + col`) of a character's
 * spritesheet that it has not trimmed yet: draws the span of each row they are on once into a
 * canvas one cell tall, reads its pixels back and scans their alpha. Returns how many it
 * trimmed. (Only the cells' span is read: the pixels read back stay on the JS heap until the
 * next GC, and the heap column compares modes.)
 */
function trimCells(type: CharacterType, keys: Iterable<number>): number {
  const image = type.sheetImage;
  if (!image) throw new Error(`${type.info.name}: no spritesheet to trim`);
  const rows = new Map<number, number[]>();
  for (const key of keys) {
    if (type.bounds.has(key)) continue;
    const row = Math.floor(key / 1000);
    const cols = rows.get(row) ?? [];
    cols.push(key % 1000);
    rows.set(row, cols);
  }
  if (rows.size === 0) return 0;
  const spans = [...rows.values()].map(
    (cols) => Math.max(...cols) - Math.min(...cols) + 1,
  );
  const canvas = new OffscreenCanvas(Math.max(...spans) * CELL, CELL);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D canvas to read the spritesheet with");
  let trimmed = 0;
  for (const [row, cols] of rows) {
    const first = Math.min(...cols);
    const width = (Math.max(...cols) - first + 1) * CELL;
    ctx.clearRect(0, 0, width, CELL);
    ctx.drawImage(
      image,
      first * CELL,
      row * CELL,
      width,
      CELL,
      0,
      0,
      width,
      CELL,
    );
    const { data } = ctx.getImageData(0, 0, width, CELL);
    for (const col of cols) {
      type.bounds.set(
        cellKey(col, row),
        opaqueBounds(data, width, (col - first) * CELL, 0, CELL, CELL),
      );
      trimmed++;
    }
  }
  return trimmed;
}

/**
 * Memoized texture of a cell of the spritesheet: the whole 64x64 cell, or (`bounds`) its
 * opaque bounds, trimmed the way Pixi draws a texture packer's trimmed frames: `frame` the
 * rectangle in the sheet, `orig` the cell, `trim` where the rectangle sits in the cell. A
 * particle at the cell's top-left then draws only that rectangle, at its offset.
 *
 * (Not a plain sub-rectangle with the particle moved by the offset: Pixi 8.6's particle
 * vertex code computes `-anchor * width`, -0 at anchor 0, and with dynamic vertices that
 * boxes numbers every frame, about 28 bytes per particle; its `trim` branch does not.)
 */
function cellTexture(
  type: CharacterType,
  col: number,
  row: number,
  bounds: Bounds | null,
): PixiTexture {
  const { pixi } = ready();
  const key = cellKey(col, row);
  const cache = bounds ? type.trimmed : type.cells;
  let texture = cache.get(key);
  if (texture) return texture;
  if (!type.baked)
    throw new Error(`${type.info.name}: no spritesheet to bake from`);
  const b = bounds ?? { x: 0, y: 0, w: CELL, h: CELL };
  texture = new pixi.Texture({
    source: type.baked.source,
    frame: new pixi.Rectangle(col * CELL + b.x, row * CELL + b.y, b.w, b.h),
    ...(bounds
      ? {
          orig: new pixi.Rectangle(0, 0, CELL, CELL),
          trim: new pixi.Rectangle(b.x, b.y, b.w, b.h),
        }
      : {}),
  });
  cache.set(key, texture);
  return texture;
}

/**
 * The textures of a baked animation: whole 64x64 cells, or (`trim`) the opaque bounds of
 * each cell, which `trimCells` found, at their offsets inside the cell.
 */
function bakedClip(
  type: CharacterType,
  { id, cells }: BakedCells,
  dir: Dir,
  trim: boolean,
): BakedClip {
  const { doc, info } = type;
  const frames = doc.actions[id].directions[dir];
  const ends = new Float64Array(frames.length);
  let t = 0;
  frames.forEach((f, i) => (ends[i] = t += f.t));
  const textures = cells.map(([col, row]) => {
    if (!trim) return cellTexture(type, col, row, null);
    const bounds = type.bounds.get(cellKey(col, row));
    if (!bounds)
      throw new Error(`${info.name}: cell ${col}, ${row} not trimmed`);
    return cellTexture(type, col, row, bounds);
  });
  const { loop, loopFrom = 0 } = doc.actions[id];
  const from = Math.min(Math.max(loopFrom, 0), frames.length - 1);
  const loopStart = loop && from > 0 ? ends[from - 1] : 0;
  return { duration: t, loop, loopStart, ends, textures };
}

/** Same lookup as the reader's clips: loops (from `loopFrom`), or holds the last frame. */
function bakedIndexAt(clip: BakedClip, ms: number): number {
  const ends = clip.ends;
  const last = ends.length - 1;
  const start = clip.loopStart;
  const t =
    clip.loop && ms >= clip.duration
      ? start + ((ms - start) % (clip.duration - start))
      : ms;
  let i = 0;
  while (i < last && t >= ends[i]) i++;
  return i;
}

// ---- scenarios ---------------------------------------------------------------

/** Deterministic PRNG (mulberry32): same seed, same crowd in every mode. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Placement = {
  type: number;
  action: string;
  dir: Dir;
  phase: number;
  x: number;
  y: number;
};

/** The crowd: character type, action, direction, phase and cell top-left of each one. */
function placements(opts: ScenarioOptions, types: number): Placement[] {
  const rnd = random(opts.seed);
  const cols = Math.max(
    1,
    Math.ceil(Math.sqrt((opts.count * CANVAS_WIDTH) / CANVAS_HEIGHT)),
  );
  const rows = Math.ceil(opts.count / cols);
  const stepX = (CANVAS_WIDTH - CELL) / Math.max(1, cols - 1);
  const stepY = (CANVAS_HEIGHT - CELL) / Math.max(1, rows - 1);
  const out: Placement[] = [];
  for (let i = 0; i < opts.count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.push({
      type: i % types,
      action: opts.actions[Math.floor(rnd() * opts.actions.length)],
      dir: DIRECTIONS[Math.floor(rnd() * 4)],
      phase: rnd(),
      x: Math.round(cols === 1 ? (CANVAS_WIDTH - CELL) / 2 : col * stepX),
      y: Math.round(rows === 1 ? (CANVAS_HEIGHT - CELL) / 2 : row * stepY),
    });
  }
  return out;
}

/** The crowd wraps one cell beyond each edge of the canvas. */
const WRAP = {
  x: -CELL,
  y: -CELL,
  w: CANVAS_WIDTH + CELL,
  h: CANVAS_HEIGHT + CELL,
};

const HEADING: Record<Dir, [number, number]> = {
  up: [0, -1],
  left: [-1, 0],
  down: [0, 1],
  right: [1, 0],
};

function wrapAround(v: number, lo: number, span: number): number {
  return v - Math.floor((v - lo) / span) * span;
}

/**
 * A walking crowd (`move`): each character goes the way it faces at 30-70 px/s (from the
 * seed, the same in every mode) and wraps around the screen. Positions are the top-left of
 * the cell, as `Placement.x`/`y`.
 */
class Motion {
  readonly x: Float64Array;
  readonly y: Float64Array;
  /** px/ms */
  readonly vx: Float64Array;
  readonly vy: Float64Array;

  constructor(crowd: Placement[], seed: number) {
    const rnd = random((seed ^ 0x5bd1e995) >>> 0);
    const n = crowd.length;
    this.x = Float64Array.from(crowd, (p) => p.x);
    this.y = Float64Array.from(crowd, (p) => p.y);
    this.vx = new Float64Array(n);
    this.vy = new Float64Array(n);
    crowd.forEach((p, i) => {
      const speed = (30 + rnd() * 40) / 1000;
      this.vx[i] = HEADING[p.dir][0] * speed;
      this.vy[i] = HEADING[p.dir][1] * speed;
    });
  }

  step(dt: number): void {
    const { x, y, vx, vy } = this;
    for (let i = 0; i < x.length; i++) {
      let px = x[i] + vx[i] * dt;
      let py = y[i] + vy[i] * dt;
      if (px < WRAP.x || px >= WRAP.x + WRAP.w)
        px = wrapAround(px, WRAP.x, WRAP.w);
      if (py < WRAP.y || py >= WRAP.y + WRAP.h)
        py = wrapAround(py, WRAP.y, WRAP.h);
      x[i] = px;
      y[i] = py;
    }
  }
}

function clipDuration(frames: ExtendedFrame[]): number {
  return frames.reduce((s, f) => s + f.t, 0);
}

/** Pixels of the quad Pixi draws a texture with: its size (its trim, when it has one) times the scale. */
function quadArea(texture: PixiTexture, scaleX = 1, scaleY = 1): number {
  const size = texture.trim ?? texture.orig;
  return Math.abs(size.width * scaleX * size.height * scaleY);
}

function particlesArea(particles: PixiParticle[]): number {
  let area = 0;
  for (const p of particles) area += quadArea(p.texture, p.scaleX, p.scaleY);
  return area;
}

function layeredScene(
  crowd: Placement[],
  forceShow: boolean,
  fitPools: boolean,
  motion: Motion | null,
): Scene {
  const { reader, app, types, gl } = ready();
  const containers = types.map((t) => {
    const c = reader.createLayerContainer(t.sheet);
    app.stage.addChild(c);
    return c;
  });
  const n = crowd.length;
  const chars: ReaderCharacter[] = [];
  const sheets: ReaderSheet[] = [];
  const actions: string[] = [];
  const dirs: Dir[] = [];
  /** Where one-shot actions start again (Infinity for loops). */
  const limits = new Float64Array(n);
  const times = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = crowd[i];
    const sheet = types[p.type].sheet;
    const c =
      fitPools && sheet.layersFor
        ? new reader.ExtendedCharacter(
            sheet,
            containers[p.type],
            sheet.layersFor(p.action),
          )
        : new reader.ExtendedCharacter(sheet, containers[p.type]);
    c.x = p.x;
    c.y = p.y;
    const duration = clipDuration(sheet.frames(p.action, p.dir));
    limits[i] = sheet.doc.actions[p.action].loop ? Infinity : duration;
    times[i] = p.phase * duration;
    chars.push(c);
    sheets.push(sheet);
    actions.push(p.action);
    dirs.push(p.dir);
  }
  const particles = (): PixiParticle[] =>
    containers.flatMap((c) => c.particleChildren);
  const fill = (): number => {
    let area = 0;
    for (const c of containers) area += particlesArea(c.particleChildren);
    return area;
  };

  const pool =
    fitPools && types[0]?.sheet.layersFor ? ", pool = layersFor(action)" : "";
  const render = (): void => app.renderer.render(app.stage);
  /** Moves the characters (the reader redraws a character whose x or y changed). */
  const walk = (dt: number): void => {
    if (!motion) return;
    motion.step(dt);
    for (let i = 0; i < n; i++) {
      chars[i].x = motion.x[i];
      chars[i].y = motion.y[i];
    }
  };
  const canPlay = !forceShow && typeof chars[0]?.play === "function";
  if (canPlay) {
    const crowdPlaying = chars as PlayingCharacter[];
    for (let i = 0; i < n; i++)
      crowdPlaying[i].play(actions[i], dirs[i], times[i]);
    return {
      driver: `play/update${pool}`,
      holders: containers,
      particles,
      fill,
      render,
      gl,
      update(dt) {
        walk(dt);
        for (let i = 0; i < n; i++) {
          const c = crowdPlaying[i];
          c.update(dt);
          if (c.time >= limits[i])
            c.play(actions[i], dirs[i], c.time - limits[i]);
        }
      },
    };
  }
  const show = (dt: number): void => {
    walk(dt);
    for (let i = 0; i < n; i++) {
      let t = times[i] + dt;
      if (t >= limits[i]) t -= limits[i];
      times[i] = t;
      const sheet = sheets[i];
      const action = actions[i];
      const dir = dirs[i];
      chars[i].show(
        sheet.frames(action, dir)[sheet.frameIndexAt(action, dir, t)],
      );
    }
  };
  show(0);
  return {
    driver: `show${pool}`,
    holders: containers,
    particles,
    fill,
    render,
    gl,
    update: show,
  };
}

type BakedBuild = {
  scene: Scene;
  trimMs: number;
  trimmedCells: number;
  texturesMs: number;
  createMs: number;
};

/**
 * One Particle (or Sprite) per character showing its frame of the standard spritesheet: the
 * whole 64x64 cell, or (`baked-trim`) only the cell's opaque bounds, at their offset in the
 * cell. `baked-trim` first trims every frame of every direction of `actions`.
 */
function bakedScene(
  crowd: Placement[],
  actions: string[],
  mode: BakedMode,
  substitutes: Record<string, string>,
  motion: Motion | null,
): BakedBuild {
  const { pixi, app, types, gl } = ready();
  const sprites = mode === "baked-sprite";
  const trim = mode === "baked-trim";
  const n = crowd.length;
  const cellCache = new Map<string, BakedCells>();
  const cellsOf = (type: number, action: string, dir: Dir): BakedCells => {
    const key = `${type}/${action}/${dir}`;
    let cells = cellCache.get(key);
    if (!cells) {
      cells = bakedCells(types[type], action, dir, substitutes);
      cellCache.set(key, cells);
    }
    return cells;
  };

  let trimMs = 0;
  let trimmedCells = 0;
  if (trim) {
    const keys = types.map((_, type) => {
      const set = new Set<number>();
      for (const action of actions)
        for (const dir of DIRECTIONS)
          for (const [col, row] of cellsOf(type, action, dir).cells)
            set.add(cellKey(col, row));
      return set;
    });
    const t = performance.now();
    types.forEach((type, i) => (trimmedCells += trimCells(type, keys[i])));
    trimMs = performance.now() - t;
  }

  let t = performance.now();
  const clipCache = new Map<string, BakedClip>();
  const clips: BakedClip[] = crowd.map((p) => {
    const key = `${p.type}/${p.action}/${p.dir}`;
    let clip = clipCache.get(key);
    if (!clip) {
      clip = bakedClip(
        types[p.type],
        cellsOf(p.type, p.action, p.dir),
        p.dir,
        trim,
      );
      clipCache.set(key, clip);
    }
    return clip;
  });
  const texturesMs = performance.now() - t;

  t = performance.now();
  const targets: { texture: PixiTexture; x: number; y: number }[] = [];
  const particleList: PixiParticle[] = [];
  const holders = types.map((type) => {
    const holder = sprites
      ? new pixi.Container()
      : new pixi.ParticleContainer({
          texture: type.baked,
          // a baked frame is a 64x64 cell: only the UVs change (and the position, when it
          // walks); a trimmed frame also changes its quad's size and offset (vertex)
          dynamicProperties: {
            position: true,
            uvs: true,
            vertex: trim,
            rotation: false,
            color: false,
          },
        });
    app.stage.addChild(holder);
    return holder;
  });
  const times = new Float64Array(n);
  const limits = new Float64Array(n);
  const shown = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const p = crowd[i];
    const clip = clips[i];
    times[i] = p.phase * clip.duration;
    limits[i] = clip.loop ? Infinity : clip.duration;
    shown[i] = bakedIndexAt(clip, times[i]);
    const texture = clip.textures[shown[i]];
    if (sprites) {
      const s = new pixi.Sprite(texture);
      s.x = p.x;
      s.y = p.y;
      (holders[p.type] as PixiContainer).addChild(s);
      targets.push(s);
    } else {
      // at the cell's top-left: a trimmed texture puts its rectangle at its offset
      const particle = new pixi.Particle({ texture, x: p.x, y: p.y });
      (holders[p.type] as PixiParticleContainer).addParticle(particle);
      targets.push(particle);
      particleList.push(particle);
    }
  }
  const createMs = performance.now() - t;
  return {
    trimMs,
    trimmedCells,
    texturesMs,
    createMs,
    scene: {
      driver: sprites
        ? "baked Sprite"
        : trim
          ? "baked Particle, trimmed"
          : "baked Particle",
      holders,
      particles: () => particleList,
      fill() {
        // Sprites and baked particles keep scale 1
        let area = 0;
        for (const target of targets) area += quadArea(target.texture);
        return area;
      },
      render: () => app.renderer.render(app.stage),
      gl,
      update(dt) {
        if (motion) {
          motion.step(dt);
          for (let i = 0; i < n; i++) {
            targets[i].x = motion.x[i];
            targets[i].y = motion.y[i];
          }
        }
        for (let i = 0; i < n; i++) {
          let time = times[i] + dt;
          if (time >= limits[i]) time -= limits[i];
          times[i] = time;
          const clip = clips[i];
          const f = bakedIndexAt(clip, time);
          if (f !== shown[i]) {
            shown[i] = f;
            targets[i].texture = clip.textures[f];
          }
        }
      },
    },
  };
}

// ---- the WebGL2 crowd -----------------------------------------------------------

/** The GPU crowd's canvas, next to Pixi's, made once. */
function gpuStage(b: Bench): GpuStage {
  if (!b.gpuStage) {
    const canvas = document.createElement("canvas");
    canvas.width = CANVAS_WIDTH;
    canvas.height = CANVAS_HEIGHT;
    canvas.style.display = "none";
    b.parent.appendChild(canvas);
    b.gpuStage = new GpuStage(canvas);
  }
  return b.gpuStage;
}

/** Shows the canvas the scenario draws on. */
function showCanvas(b: Bench, gpu: boolean): void {
  b.app.canvas.style.display = gpu ? "none" : "";
  if (b.gpuStage)
    (b.gpuStage.canvas as HTMLCanvasElement).style.display = gpu ? "" : "none";
}

function gpuStatic(type: CharacterType, crowd: GpuCrowd): GpuStaticInfo {
  const g = crowd.character;
  const { emptyLayers: _empty, ...stats } = g.packed.stats;
  return {
    name: type.info.name,
    bytes: g.uploaded,
    stats,
    layersPerCharacter: crowd.layers,
    instanceBytes: crowd.bytesPerCharacter(),
    timings: g.timings,
  };
}

/**
 * The crowd drawn by `gpu-crowd.ts`: one GpuCrowd per character file, the clock in integer
 * ms. Like the Pixi scenes, a one-shot action starts again when it ends: the CPU finds those
 * characters (one compare each per frame) and rewrites their 8-byte ANIM record. Walking:
 * `gpu-motion` keeps a velocity on the GPU and only rewrites a character's POS when it wraps
 * (or restarts, which moves its start time); the other variants move the crowd on the CPU
 * (`Motion`) and upload every POS each frame.
 */
function gpuScene(
  crowd: Placement[],
  actions: string[],
  mode: GpuMode,
  motion: Motion | null,
): Scene {
  const b = ready();
  const stage = gpuStage(b);
  const variant = GPU_VARIANTS[mode];
  const n = crowd.length;
  const sizes = b.types.map((_, t) => crowd.filter((p) => p.type === t).length);
  const crowds = b.types.map((type, t) => {
    type.gpu ??= new GpuCharacter(stage, type.doc, type.atlas);
    const c = new GpuCrowd(type.gpu, Math.max(1, sizes[t]), variant);
    const g = type.gpu;
    c.fitLayers(
      actions.flatMap((id) =>
        DIRECTIONS.filter((d) => g.packed.clipIndex.has(`${id}/${d}`)).map(
          (d) => g.clip(id, d),
        ),
      ),
    );
    return c;
  });
  const owner = new Int32Array(n);
  const slot = new Int32Array(n);
  const clipOf = new Int32Array(n);
  const duration = new Float64Array(n);
  const oneShot = new Uint8Array(n);
  /** Start times, ms, not wrapped (the ANIM record keeps them modulo 2^32). */
  const start = new Float64Array(n);
  /** The next time a character needs the CPU: its one-shot ends, or it wraps (gpu-motion). */
  const next = new Float64Array(n);
  const onGpu = motion !== null && variant.motion;
  /** gpu-motion: position at the start time, px; velocity, px/ms. */
  const ax = new Float64Array(n);
  const ay = new Float64Array(n);
  let time = 0;

  const nextEvent = (i: number): number => {
    let t = oneShot[i] ? start[i] + duration[i] : Infinity;
    if (onGpu) {
      const vx = motion.vx[i];
      const vy = motion.vy[i];
      // when x or y leaves the wrap area (one of them is 0)
      if (vx > 0) t = Math.min(t, start[i] + (WRAP.x + WRAP.w - ax[i]) / vx);
      if (vx < 0) t = Math.min(t, start[i] + (WRAP.x - ax[i]) / vx);
      if (vy > 0) t = Math.min(t, start[i] + (WRAP.y + WRAP.h - ay[i]) / vy);
      if (vy < 0) t = Math.min(t, start[i] + (WRAP.y - ay[i]) / vy);
    }
    return t;
  };

  for (let i = 0; i < n; i++) {
    const p = crowd[i];
    const c = crowds[p.type];
    const g = c.character;
    const clip = g.clip(p.action, p.dir);
    const info = g.packed.clips[clip];
    owner[i] = p.type;
    clipOf[i] = clip;
    duration[i] = info.duration;
    oneShot[i] = info.loop ? 0 : 1;
    start[i] = -Math.round(p.phase * info.duration);
    ax[i] = p.x;
    ay[i] = p.y;
    if (onGpu) {
      // the position at the start time, so that it is at (x, y) at time 0
      ax[i] = p.x + motion.vx[i] * start[i];
      ay[i] = p.y + motion.vy[i] * start[i];
    }
    slot[i] = c.add(ax[i], ay[i], p.action, p.dir, start[i]);
    if (onGpu) c.setVelocity(slot[i], motion.vx[i] * 1000, motion.vy[i] * 1000);
    next[i] = nextEvent(i);
  }

  /** A one-shot ended or a walker left the screen: rewrite its records. */
  const handle = (i: number): void => {
    const c = crowds[owner[i]];
    const k = slot[i];
    if (oneShot[i] && time >= start[i] + duration[i]) {
      const d = Math.floor((time - start[i]) / duration[i]) * duration[i];
      start[i] += d;
      if (onGpu) {
        ax[i] += motion.vx[i] * d;
        ay[i] += motion.vy[i] * d;
      }
      c.play(k, clipOf[i], start[i]);
    }
    if (onGpu) {
      const x = ax[i] + motion.vx[i] * (time - start[i]);
      const y = ay[i] + motion.vy[i] * (time - start[i]);
      ax[i] += wrapAround(x, WRAP.x, WRAP.w) - x;
      ay[i] += wrapAround(y, WRAP.y, WRAP.h) - y;
    }
    if (onGpu) c.set(k, ax[i], ay[i]);
    next[i] = nextEvent(i);
  };

  return {
    driver: `WebGL2 ${variant.instances}/${variant.frame}${variant.motion ? "/motion" : ""}`,
    holders: [],
    gl: stage.gl,
    particles: () => [],
    instances() {
      let total = 0;
      let visible = 0;
      for (const c of crowds) {
        total += c.count * c.layers;
        for (let k = 0; k < c.count; k++)
          visible += Math.min(c.layers, frameCount(c.frameAt(k, time)));
      }
      return { total, visible };
    },
    gpu: b.types.map((type, t) => gpuStatic(type, crowds[t])),
    update(dt) {
      time += dt;
      for (let i = 0; i < n; i++) if (time >= next[i]) handle(i);
      if (motion && !variant.motion) {
        motion.step(dt);
        for (let i = 0; i < n; i++) {
          const pos = crowds[owner[i]].pos;
          pos[slot[i] * 2] = motion.x[i];
          pos[slot[i] * 2 + 1] = motion.y[i];
        }
        for (const c of crowds) c.touchAll("pos");
      }
      if (variant.frame === "cpu") for (const c of crowds) c.updateFrames(time);
    },
    render() {
      for (const c of crowds) c.flush();
      stage.render(time, crowds);
    },
    fill() {
      let area = 0;
      for (const c of crowds) area += c.fill(time);
      return area;
    },
    dispose() {
      for (const c of crowds) c.dispose();
    },
  };
}

function visible(particles: PixiParticle[]): number {
  let v = 0;
  for (const p of particles)
    if (p.alpha > 0 && p.scaleX !== 0 && p.scaleY !== 0) v++;
  return v;
}

/** The actions of `wanted` every character has (the crowd plays the same ones in every mode). */
function commonActions(wanted: string[]): string[] {
  const { types } = ready();
  const actions = wanted.filter((id) =>
    types.every((t) => id in t.doc.actions),
  );
  if (actions.length === 0)
    throw new Error(
      `No character has all of ${wanted.join(", ")}: pick actions they share`,
    );
  return actions;
}

/** Builds the crowd of one scenario and draws its first frame. */
function setup(opts: ScenarioOptions): SetupResult {
  const b = ready();
  if (b.scene) teardown();
  setFilter(opts.filter);
  const actions = commonActions(opts.actions);
  const crowd = placements({ ...opts, actions }, b.types.length);
  const motion = opts.move ? new Motion(crowd, opts.seed) : null;
  const substitutes: Record<string, string> = {};
  let scene: Scene;
  let trimMs = 0;
  let trimmedCells = 0;
  let bakedTexturesMs = 0;
  let createMs: number;
  if (isBaked(opts.mode)) {
    const built = bakedScene(crowd, actions, opts.mode, substitutes, motion);
    scene = built.scene;
    trimMs = built.trimMs;
    trimmedCells = built.trimmedCells;
    bakedTexturesMs = built.texturesMs;
    createMs = built.createMs;
  } else if (isGpu(opts.mode)) {
    const t = performance.now();
    scene = gpuScene(crowd, actions, opts.mode, motion);
    createMs = performance.now() - t;
  } else {
    const t = performance.now();
    scene = layeredScene(
      crowd,
      opts.mode === "layered-show",
      opts.mode === "layered-fit",
      motion,
    );
    createMs = performance.now() - t;
  }
  b.scene = scene;
  showCanvas(b, isGpu(opts.mode));
  const t = performance.now();
  scene.update(0);
  scene.render();
  syncGpu(scene.gl, "readpixels");
  const firstFrameMs = performance.now() - t;
  const particles = scene.particles();
  const instances = scene.instances?.();
  return {
    driver: scene.driver,
    particles: instances
      ? instances.total
      : opts.mode === "baked-sprite"
        ? 0
        : particles.length,
    visibleParticles: instances ? instances.visible : visible(particles),
    containers: instances ? (scene.gpu?.length ?? 0) : scene.holders.length,
    bakedSubstitutes: substitutes,
    trimmedCells,
    gpu: scene.gpu ?? null,
    timings: { trimMs, bakedTexturesMs, createMs, firstFrameMs },
  };
}

/** Removes the crowd (the sheets, their clips and textures stay). */
function teardown(): void {
  const b = ready();
  const scene = b.scene;
  if (!scene) return;
  for (const holder of scene.holders) {
    b.app.stage.removeChild(holder);
    holder.destroy({ children: true });
  }
  scene.dispose?.();
  b.scene = null;
  showCanvas(b, false);
  b.app.renderer.render(b.app.stage);
}

// ---- frames --------------------------------------------------------------------

const PIXEL = new Uint8Array(4);

/**
 * Waits until the GPU has drawn everything submitted. Reading one pixel back waits for the
 * frame; Chrome's `gl.finish()` often returns at once (0 ms even when SwiftShader takes
 * 100 ms to draw), so it is offered but not the default.
 */
function syncGpu(gl: WebGL2RenderingContext, method: ResolvedGpuMethod): void {
  if (method === "readpixels")
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PIXEL);
  else if (method === "finish") gl.finish();
}

type TimerExt = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

/** GPU time of each frame's render from `EXT_disjoint_timer_query_webgl2`; results come in late. */
class GpuTimer {
  readonly samples: Float64Array;
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerExt;
  private pending: { query: WebGLQuery; index: number }[] = [];
  private free: WebGLQuery[] = [];

  constructor(gl: WebGL2RenderingContext, ext: TimerExt, frames: number) {
    this.gl = gl;
    this.ext = ext;
    this.samples = new Float64Array(frames).fill(NaN);
  }

  begin(): void {
    const query = this.free.pop() ?? this.gl.createQuery();
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    this.pending.push({ query, index: -1 });
  }

  end(index: number): void {
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending[this.pending.length - 1].index = index;
  }

  /** Reads the queries that are done; a disjoint event (GPU reset, power change) voids them. */
  poll(): void {
    const { gl } = this;
    const disjoint = Boolean(gl.getParameter(this.ext.GPU_DISJOINT_EXT));
    while (this.pending.length) {
      const { query, index } = this.pending[0];
      if (!disjoint && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE))
        break;
      this.pending.shift();
      if (!disjoint && index >= 0 && index < this.samples.length)
        this.samples[index] =
          Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      this.free.push(query);
    }
  }

  /** Waits a few frames for the last results. */
  async drain(): Promise<void> {
    for (let i = 0; i < 30 && this.pending.length; i++) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      this.poll();
    }
    for (const { query } of this.pending) this.gl.deleteQuery(query);
    for (const query of this.free) this.gl.deleteQuery(query);
    this.pending = [];
    this.free = [];
  }
}

function frames(count: number, opts: FrameOptions): Promise<FrameStats> {
  const { scene } = playing();
  const gl = scene.gl;
  const keep = opts.collect ? count : 0;
  const update = new Float64Array(keep);
  const render = new Float64Array(keep);
  const gpuWait = new Float64Array(keep);
  const frame = new Float64Array(keep);
  const raf = new Float64Array(keep);
  const ext =
    opts.gpu === "timer" && opts.render
      ? (gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null)
      : null;
  const timer = ext && keep ? new GpuTimer(gl, ext, keep) : null;
  const sync = opts.render && opts.gpu !== "timer" ? opts.gpu : "none";
  const started = performance.now();
  return new Promise((resolve, reject) => {
    let i = 0;
    let last = -1;
    let fillSum = 0;
    const finish = async (): Promise<void> => {
      await timer?.drain();
      const filled = Math.min(i, keep);
      resolve({
        frames: Math.min(i, count),
        update: summarize(update.subarray(0, i)),
        render: summarize(render.subarray(0, i)),
        gpuWait: summarize(gpuWait.subarray(0, i)),
        gpuTime: timer ? summarize(timer.samples.subarray(0, i)) : null,
        gpuSamples: timer
          ? timer.samples.subarray(0, i).filter((v) => Number.isFinite(v))
              .length
          : 0,
        frame: summarize(frame.subarray(0, i)),
        fillPx: filled && opts.render ? fillSum / filled : NaN,
        raf: summarize(raf.subarray(0, i)),
        elapsedMs: performance.now() - started,
        aborted: i < count,
      });
    };
    const step = (now: number): void => {
      try {
        const t0 = performance.now();
        scene.update(FRAME_DT_MS);
        const t1 = performance.now();
        if (opts.render) {
          if (timer) timer.begin();
          try {
            scene.render();
          } finally {
            if (timer) timer.end(i);
          }
        }
        const t2 = performance.now();
        syncGpu(gl, sync);
        const t3 = performance.now();
        if (i < keep) {
          update[i] = t1 - t0;
          render[i] = t2 - t1;
          gpuWait[i] = t3 - t2;
          frame[i] = t3 - t0;
          raf[i] = last < 0 ? NaN : now - last;
          // after the timed spans: the quads this frame drew
          if (opts.render) fillSum += scene.fill();
        }
        timer?.poll();
        last = now;
        if (++i < count && !stopping) {
          requestAnimationFrame(step);
          return;
        }
        void finish();
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    requestAnimationFrame(step);
  });
}

/** `count` updates in a row, no rendering: what our own per-frame JS costs and allocates. */
function updateOnly(count: number): number {
  const { scene } = playing();
  const t = performance.now();
  for (let i = 0; i < count; i++) scene.update(FRAME_DT_MS);
  return performance.now() - t;
}

function byteLength(data: unknown, elements?: unknown): number {
  if (!ArrayBuffer.isView(data)) return typeof data === "number" ? data : 0;
  const per = "BYTES_PER_ELEMENT" in data ? Number(data.BYTES_PER_ELEMENT) : 1;
  return typeof elements === "number" && elements > 0
    ? elements * per
    : data.byteLength;
}

/** Bytes of one texel of a `format` / `type` pair (0 for the ones this page does not upload). */
function texelBytes(
  gl: WebGL2RenderingContext,
  format: unknown,
  type: unknown,
): number {
  const components =
    {
      [gl.RED]: 1,
      [gl.RED_INTEGER]: 1,
      [gl.RG]: 2,
      [gl.RG_INTEGER]: 2,
      [gl.RGB]: 3,
      [gl.RGBA]: 4,
      [gl.RGBA_INTEGER]: 4,
    }[Number(format)] ?? 0;
  const size =
    {
      [gl.UNSIGNED_BYTE]: 1,
      [gl.UNSIGNED_SHORT]: 2,
      [gl.HALF_FLOAT]: 2,
      [gl.FLOAT]: 4,
      [gl.UNSIGNED_INT]: 4,
      [gl.INT]: 4,
    }[Number(type)] ?? 0;
  return components * size;
}

/** Bytes a `texImage2D` / `texSubImage2D` call sends (an image source: its pixels, RGBA8). */
function textureCallBytes(
  gl: WebGL2RenderingContext,
  name: string,
  a: unknown[],
): number {
  const sub = name === "texSubImage2D";
  // (target, level, [x, y,] internal?, w, h, ...) with an array, or (…, format, type, source)
  const last = a[a.length - 1];
  const source = typeof last === "number" ? a[a.length - 2] : last;
  if (!ArrayBuffer.isView(source) && source && typeof source === "object") {
    const image = source as { width?: number; height?: number };
    return (image.width ?? 0) * (image.height ?? 0) * 4;
  }
  if (!ArrayBuffer.isView(source)) return 0;
  const [w, h, format, type] = sub
    ? [a[4], a[5], a[6], a[7]]
    : [a[3], a[4], a[6], a[7]];
  return Number(w) * Number(h) * texelBytes(gl, format, type);
}

/** Frames counted by `countGl`: WebGL calls per frame are their mean. */
const COUNT_FRAMES = 30;

/**
 * `COUNT_FRAMES` frames in a row (update + render, no timing) with the WebGL calls of the
 * context the scene draws with counted: draws, buffer and texture uploads and their bytes,
 * uniforms. Per frame, mean over the frames.
 */
function countGl(): GlCounters {
  const { scene } = playing();
  const gl = scene.gl;
  const counters = {
    frames: COUNT_FRAMES,
    drawCalls: 0,
    bufferUploads: 0,
    bufferBytes: 0,
    textureUploads: 0,
    textureBytes: 0,
    uniformCalls: 0,
  } satisfies GlCounters;
  const target = gl as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const restore: (() => void)[] = [];
  const wrap = (name: string, count: (args: unknown[]) => void): void => {
    const original = target[name];
    if (typeof original !== "function") return;
    target[name] = (...args: unknown[]) => {
      count(args);
      return original.apply(gl, args);
    };
    restore.push(() => (target[name] = original));
  };
  for (const name of [
    "drawElements",
    "drawArrays",
    "drawElementsInstanced",
    "drawArraysInstanced",
  ])
    wrap(name, () => counters.drawCalls++);
  wrap("bufferData", (a) => {
    counters.bufferUploads++;
    counters.bufferBytes += byteLength(a[1]);
  });
  wrap("bufferSubData", (a) => {
    counters.bufferUploads++;
    counters.bufferBytes += byteLength(a[2], a[4]);
  });
  for (const name of ["texImage2D", "texSubImage2D"])
    wrap(name, (a) => {
      counters.textureUploads++;
      counters.textureBytes += textureCallBytes(gl, name, a);
    });
  for (const name of Object.getOwnPropertyNames(
    Object.getPrototypeOf(gl) as object,
  ))
    if (/^uniform(Matrix)?[1-4]/.test(name))
      wrap(name, () => counters.uniformCalls++);
  try {
    for (let i = 0; i < COUNT_FRAMES; i++) {
      scene.update(FRAME_DT_MS);
      scene.render();
    }
    syncGpu(gl, "readpixels");
  } finally {
    for (const undo of restore) undo();
  }
  const mean = (v: number): number => v / COUNT_FRAMES;
  return {
    frames: COUNT_FRAMES,
    drawCalls: mean(counters.drawCalls),
    bufferUploads: mean(counters.bufferUploads),
    bufferBytes: mean(counters.bufferBytes),
    textureUploads: mean(counters.textureUploads),
    textureBytes: mean(counters.textureBytes),
    uniformCalls: mean(counters.uniformCalls),
  };
}

/** `performance.memory.usedJSHeapSize` (Chromium; precise on desktop, where tabs are site-isolated). */
function heapUsed(): number | null {
  const memory = (
    performance as Performance & { memory?: { usedJSHeapSize: number } }
  ).memory;
  return memory ? memory.usedJSHeapSize : null;
}

/**
 * Whether `performance.memory` follows allocations. Chrome refreshes it every 50 ms when the
 * tab is site-isolated (desktop) or launched with --enable-precise-memory-info; otherwise it
 * rounds it and keeps the same value for 20 minutes.
 */
async function probeHeap(): Promise<LoadResult["heap"]> {
  const before = heapUsed();
  if (before === null) return "none";
  const junk = Array.from({ length: 200_000 }, (_, i) => ({ i }));
  await new Promise((resolve) => setTimeout(resolve, 120));
  const changed = heapUsed() !== before;
  junk.length = 0;
  return changed ? "precise" : "cached";
}

/**
 * One scenario, start to end: the crowd, `warmup` untimed frames, `frames` timed ones, one
 * frame with WebGL calls counted. `keep` leaves the crowd up for more passes (the runner's
 * allocation passes); the next setup() removes it.
 */
async function runScenario(
  opts: ScenarioOptions,
  keep = false,
): Promise<ScenarioResult> {
  const b = ready();
  const gpu = resolveGpuMethod(opts.gpu, b.started.renderer.timerQuery);
  const heap = (): number | null =>
    b.started.heap === "precise" ? heapUsed() : null;
  const setupResult = setup(opts);
  const afterSetup = heap();
  await frames(opts.warmup, { render: true, gpu, collect: false });
  const before = heap();
  const timed = await frames(opts.frames, { render: true, gpu, collect: true });
  const after = heap();
  const gl = countGl();
  if (!keep) teardown();
  const heapResult: HeapResult | null =
    afterSetup !== null && before !== null && after !== null
      ? {
          afterSetupBytes: afterSetup,
          beforeFramesBytes: before,
          afterFramesBytes: after,
          growthBytes: after - before,
        }
      : null;
  return {
    mode: opts.mode,
    count: opts.count,
    move: opts.move,
    filter: opts.filter,
    gpuMethod: gpu,
    setup: setupResult,
    timed,
    gl,
    heap: heapResult,
    fpsRaf: 1000 / timed.raf.median,
    fpsEstimate: fpsEstimate(timed),
    fillPerCharacter: timed.fillPx / opts.count,
  };
}

/**
 * Pixel check of the GPU crowd against this reader for every loaded character: every action
 * in every direction at `times`, drawn both ways and compared (`gpu-crowd-compare.ts`).
 */
async function checkGpu(
  options: { times?: number[]; modes?: GpuMode[] } = {},
): Promise<{ name: string; mode: GpuMode; result: CompareResult }[]> {
  const b = ready();
  if (b.scene) teardown();
  const out: { name: string; mode: GpuMode; result: CompareResult }[] = [];
  for (const type of b.types)
    for (const mode of options.modes ?? ["gpu"]) {
      const result = await compareWithPixi({
        pixi: b.pixi,
        reader: b.reader,
        doc: type.doc,
        image: type.atlas,
        times: options.times ?? DEFAULT_COMPARE_TIMES,
        variant: GPU_VARIANTS[mode],
      });
      out.push({ name: type.info.name, mode, result });
    }
  return out;
}

/** Ends the frames under way at the next frame (they return what they have) until resume(). */
function stop(): void {
  stopping = true;
}

function resume(): void {
  stopping = false;
}

function stopped(): boolean {
  return stopping;
}

export const viewerBench = {
  start,
  info,
  addCharacter,
  clearCharacters,
  load,
  setFilter,
  setup,
  frames,
  updateOnly,
  countGl,
  teardown,
  runScenario,
  checkGpu,
  stop,
  resume,
  stopped,
};
export type ViewerBenchEngine = typeof viewerBench;
