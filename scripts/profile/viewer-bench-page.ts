/**
 * Browser half of `scripts/profile/viewer-bench.ts`. Animates a crowd of exported
 * characters at 1280x720 with the Pixi v8 reader of
 * `tools/extended-viewer/index.html`, either layered (the lpc-extended JSON, one
 * Particle per layer slot) or baked (one 64x64 cell of the classic spritesheet per
 * character), and times every frame: our update, `renderer.render()`, and the
 * wait for the GPU (a 1-pixel `readPixels`: Chrome's `gl.finish()` returns at once).
 *
 * The reader is not copied: the page fetches the viewer page (`readerUrl`), takes
 * its module script up to `// ===== READER END =====` and imports it from a Blob,
 * so the bench measures the code the viewer shows and publishes. Pixi comes from
 * the URL that script imports.
 *
 * Driven by the runner through `window.viewerBench`.
 *
 * @see scripts/profile/viewer-bench.ts
 */

import { STANDARD_SHEET_HEIGHT } from "../../sources/extended/atlas.ts";
import {
  EXTENDED_DIRECTIONS,
  type ExtendedDirection,
  type ExtendedDocument,
  type ExtendedFrame,
} from "../../sources/extended/format.ts";
import { CLASSIC_ROWS, bakedRowLayout } from "../../sources/extended/layout.ts";
import {
  BAKED_EXTENDED_ACTIONS,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  FRAME_DT_MS,
  summarize,
  type FrameOptions,
  type FrameStats,
  type GlCounters,
  type LoadOptions,
  type LoadResult,
  type RendererInfo,
  type ScenarioOptions,
  type SetupResult,
} from "./viewer-bench-shared.ts";

type Dir = ExtendedDirection;
const CELL = 64;

// ---- the parts of Pixi and of the reader this page uses ---------------------

type PixiTexture = object;
type PixiTextureSource = { scaleMode: string };
type PixiParticle = {
  texture: PixiTexture;
  x: number;
  y: number;
  alpha: number;
  scaleX: number;
  scaleY: number;
};
type PixiDisplay = {
  x: number;
  y: number;
  destroy(options?: unknown): void;
};
type PixiContainer = PixiDisplay & {
  addChild(...children: unknown[]): unknown;
};
type PixiParticleContainer = PixiDisplay & {
  particleChildren: PixiParticle[];
  addParticle(...particles: PixiParticle[]): unknown;
};
type PixiSprite = PixiDisplay & { texture: PixiTexture };
type PixiRenderer = {
  render(container: unknown): void;
  gl?: WebGL2RenderingContext;
};
type PixiApplication = {
  init(options: Record<string, unknown>): Promise<void>;
  renderer: PixiRenderer;
  stage: PixiContainer;
  canvas: HTMLCanvasElement;
  ticker: { stop(): void };
};
type PixiModule = {
  Application: new () => PixiApplication;
  Container: new () => PixiContainer;
  Particle: new (options: Record<string, unknown>) => PixiParticle;
  ParticleContainer: new (
    options?: Record<string, unknown>,
  ) => PixiParticleContainer;
  Rectangle: new (x: number, y: number, w: number, h: number) => object;
  Sprite: new (texture?: PixiTexture) => PixiSprite;
  Texture: {
    new (options: Record<string, unknown>): PixiTexture;
    from(source: unknown): PixiTexture & { source: PixiTextureSource };
  };
};

type ReaderClip = { readonly duration: number; readonly loop: boolean };
type ReaderSheet = {
  readonly doc: ExtendedDocument;
  readonly maxLayers: number;
  frames(action: string, dir: Dir): ExtendedFrame[];
  frameIndexAt(action: string, dir: Dir, ms: number): number;
  clip?: (action: string, dir: Dir) => ReaderClip;
  layersFor?: (...actions: string[]) => number;
};
type ReaderCharacter = {
  x: number;
  y: number;
  readonly particles: PixiParticle[];
  show(frame: ExtendedFrame): void;
  play?: (action: string, dir: Dir, ms?: number) => unknown;
  update?: (deltaMs: number) => boolean;
  time?: number;
};
type PlayingCharacter = ReaderCharacter & {
  play(action: string, dir: Dir, ms?: number): unknown;
  update(deltaMs: number): boolean;
  time: number;
};
type ReaderModule = {
  ExtendedSheet: new (doc: ExtendedDocument, image: ImageBitmap) => ReaderSheet;
  ExtendedCharacter: new (
    sheet: ReaderSheet,
    container: PixiParticleContainer,
    layers?: number,
  ) => ReaderCharacter;
  createLayerContainer(sheet?: ReaderSheet): PixiParticleContainer;
};

type CharacterType = {
  name: string;
  doc: ExtendedDocument;
  sheet: ReaderSheet;
  baked: PixiTexture & { source: PixiTextureSource };
  bakedSize: [number, number];
  /** Baked cell textures by `row * 1000 + col`. */
  cells: Map<number, PixiTexture>;
};

/** A baked animation: when each frame ends and the cell it shows. */
type BakedClip = {
  duration: number;
  loop: boolean;
  ends: Float64Array;
  textures: PixiTexture[];
};

type Scene = {
  driver: string;
  update(dt: number): void;
  particles(): PixiParticle[];
  containers: number;
};

type Bench = {
  pixi: PixiModule;
  reader: ReaderModule;
  app: PixiApplication;
  gl: WebGL2RenderingContext;
  types: CharacterType[];
  scene: Scene | null;
};

let bench: Bench | null = null;

function ready(): Bench {
  if (!bench) throw new Error("viewerBench.load() first");
  return bench;
}

// ---- loading -----------------------------------------------------------------

async function importReader(
  url: string,
): Promise<{ reader: ReaderModule; pixi: PixiModule; pixiUrl: string }> {
  const html = await (await fetch(url)).text();
  const open = html.indexOf('<script type="module" id="app">');
  const end = html.indexOf("// ===== READER END =====");
  if (open < 0 || end < open)
    throw new Error(`${url}: no reader block (READER END marker)`);
  const code = html.slice(html.indexOf(">", open) + 1, end);
  const pixiUrl = /from\s+"([^"]*pixi[^"]*)"/.exec(code)?.[1];
  if (!pixiUrl) throw new Error(`${url}: the reader imports no Pixi`);
  const blobUrl = URL.createObjectURL(
    new Blob(
      [
        code,
        "\nexport { ExtendedSheet, ExtendedCharacter, createLayerContainer };\n",
      ],
      { type: "text/javascript" },
    ),
  );
  try {
    const reader = (await import(/* @vite-ignore */ blobUrl)) as ReaderModule;
    const pixi = (await import(/* @vite-ignore */ pixiUrl)) as PixiModule;
    return { reader, pixi, pixiUrl };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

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

async function load(opts: LoadOptions): Promise<LoadResult> {
  const { reader, pixi, pixiUrl } = await importReader(opts.readerUrl);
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
  document.body.appendChild(app.canvas);
  const gl = app.renderer.gl;
  if (!gl) throw new Error("The Pixi renderer is not WebGL");

  const timings: LoadResult["timings"] = {
    parseJsonMs: 0,
    decodeAtlasMs: 0,
    decodeSheetMs: 0,
    sheetMs: 0,
    prepareAllMs: null,
  };
  const types: CharacterType[] = [];
  const info: LoadResult["types"] = [];
  for (const name of opts.characters) {
    const base = `${opts.dataUrl}/${name}`;
    const [jsonText, atlasBlob, sheetBlob] = await Promise.all([
      fetch(`${base}.json`).then((r) => r.text()),
      fetch(`${base}.png`).then((r) => r.blob()),
      fetch(`${base}.sheet.png`).then((r) => r.blob()),
    ]);
    let t = performance.now();
    const doc = JSON.parse(jsonText) as ExtendedDocument;
    timings.parseJsonMs += performance.now() - t;
    t = performance.now();
    const atlas = await createImageBitmap(atlasBlob);
    timings.decodeAtlasMs += performance.now() - t;
    t = performance.now();
    const sheetImage = await createImageBitmap(sheetBlob);
    timings.decodeSheetMs += performance.now() - t;
    t = performance.now();
    const sheet = new reader.ExtendedSheet(doc, atlas);
    timings.sheetMs += performance.now() - t;
    if (sheet.clip) {
      t = performance.now();
      for (const id of Object.keys(doc.actions))
        for (const dir of EXTENDED_DIRECTIONS) sheet.clip(id, dir);
      timings.prepareAllMs =
        (timings.prepareAllMs ?? 0) + performance.now() - t;
    }
    const baked = pixi.Texture.from(sheetImage);
    baked.source.scaleMode = "nearest";
    types.push({
      name,
      doc,
      sheet,
      baked,
      bakedSize: [sheetImage.width, sheetImage.height],
      cells: new Map(),
    });
    info.push({
      name,
      pieces: Object.keys(doc.pieces).length,
      actions: Object.keys(doc.actions).length,
      maxLayers: sheet.maxLayers,
      atlas: [atlas.width, atlas.height],
      sheet: [sheetImage.width, sheetImage.height],
    });
  }
  bench = { pixi, reader, app, gl, types, scene: null };
  return {
    pixiUrl,
    readerHasPlay:
      typeof reader.ExtendedCharacter.prototype.play === "function",
    renderer: rendererInfo(gl),
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    timings,
    types: info,
  };
}

// ---- baked cells ---------------------------------------------------------------

const STANDARD_ROWS = STANDARD_SHEET_HEIGHT / CELL;

/** Closest LPC animation for an extended action that has no baked rows. */
function classicSubstitute(action: string): string {
  if (action.endsWith("_walk")) return "walk";
  if (action.endsWith("_run")) return "run";
  if (action.endsWith("_shoot")) return "shoot";
  if (action.startsWith("fall_")) return "hurt";
  return "idle";
}

/** Cell `[col, row]` of the classic sheet a frame of LPC's own animations was cut from. */
function classicCell(frame: ExtendedFrame, dir: Dir): [number, number] {
  const p = frame.layers[0]?.p ?? "";
  const m =
    /^(.+)_(up|left|down|right)_(\d+)\./.exec(p) ?? /^(.+)_()(\d+)\./.exec(p);
  const row = m && CLASSIC_ROWS.find((r) => r.name === m[1]);
  if (!m || !row) throw new Error(`No classic cell for piece ${p}`);
  const dirRow = row.directional
    ? EXTENDED_DIRECTIONS.indexOf((m[2] || dir) as Dir)
    : 0;
  return [Number(m[3]), row.row + dirRow];
}

function bakedClip(
  type: CharacterType,
  action: string,
  dir: Dir,
  substitutes: Record<string, string>,
): BakedClip {
  const { pixi } = ready();
  const { doc } = type;
  let id = action;
  let cells: [number, number][];
  const bakedRow = bakedRowLayout(BAKED_EXTENDED_ACTIONS).find(
    (r) => r.id === action && r.dir === dir,
  );
  if (bakedRow) {
    const rows = STANDARD_ROWS + bakedRowLayout(BAKED_EXTENDED_ACTIONS).length;
    if (type.bakedSize[1] !== rows * CELL)
      throw new Error(
        `${type.name}.sheet.png is ${type.bakedSize[1]}px high, expected ${rows * CELL} (standard rows + baked ${BAKED_EXTENDED_ACTIONS.join(", ")})`,
      );
    cells = doc.actions[id].directions[dir].map((_, i) => [
      i,
      STANDARD_ROWS + bakedRow.row,
    ]);
  } else {
    if (doc.actions[id]?.source !== "lpc") {
      id = classicSubstitute(action);
      substitutes[action] = id;
    }
    cells = doc.actions[id].directions[dir].map((f) => classicCell(f, dir));
  }
  const frames = doc.actions[id].directions[dir];
  const ends = new Float64Array(frames.length);
  let t = 0;
  frames.forEach((f, i) => (ends[i] = t += f.t));
  const textures = cells.map(([col, row]) => {
    const key = row * 1000 + col;
    let texture = type.cells.get(key);
    if (!texture) {
      texture = new pixi.Texture({
        source: type.baked.source,
        frame: new pixi.Rectangle(col * CELL, row * CELL, CELL, CELL),
      });
      type.cells.set(key, texture);
    }
    return texture;
  });
  return { duration: t, loop: doc.actions[id].loop, ends, textures };
}

/** Same lookup as the reader's clips: loops, or holds the last frame. */
function bakedIndexAt(clip: BakedClip, ms: number): number {
  const ends = clip.ends;
  const last = ends.length - 1;
  const t = clip.loop ? ms % clip.duration : ms;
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
      dir: EXTENDED_DIRECTIONS[Math.floor(rnd() * 4)],
      phase: rnd(),
      x: Math.round(cols === 1 ? (CANVAS_WIDTH - CELL) / 2 : col * stepX),
      y: Math.round(rows === 1 ? (CANVAS_HEIGHT - CELL) / 2 : row * stepY),
    });
  }
  return out;
}

function clipDuration(frames: ExtendedFrame[]): number {
  return frames.reduce((s, f) => s + f.t, 0);
}

function layeredScene(
  crowd: Placement[],
  forceShow: boolean,
  fitPools: boolean,
): Scene {
  const { reader, app, types } = ready();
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

  const pool =
    fitPools && types[0]?.sheet.layersFor ? ", pool = layersFor(action)" : "";
  const canPlay = !forceShow && typeof chars[0]?.play === "function";
  if (canPlay) {
    const playing = chars as PlayingCharacter[];
    for (let i = 0; i < n; i++) playing[i].play(actions[i], dirs[i], times[i]);
    return {
      driver: `play/update${pool}`,
      containers: containers.length,
      particles,
      update(dt) {
        for (let i = 0; i < n; i++) {
          const c = playing[i];
          c.update(dt);
          if (c.time >= limits[i])
            c.play(actions[i], dirs[i], c.time - limits[i]);
        }
      },
    };
  }
  const show = (dt: number): void => {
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
    containers: containers.length,
    particles,
    update: show,
  };
}

function bakedScene(
  crowd: Placement[],
  sprites: boolean,
  substitutes: Record<string, string>,
): { scene: Scene; texturesMs: number; createMs: number } {
  const { pixi, app, types } = ready();
  const n = crowd.length;
  let t = performance.now();
  const clipCache = new Map<string, BakedClip>();
  const clips: BakedClip[] = crowd.map((p) => {
    const key = `${p.type}/${p.action}/${p.dir}`;
    let clip = clipCache.get(key);
    if (!clip) {
      clip = bakedClip(types[p.type], p.action, p.dir, substitutes);
      clipCache.set(key, clip);
    }
    return clip;
  });
  const texturesMs = performance.now() - t;

  t = performance.now();
  const targets: { texture: PixiTexture }[] = [];
  const particleList: PixiParticle[] = [];
  const holders = types.map((type) => {
    const holder = sprites
      ? new pixi.Container()
      : new pixi.ParticleContainer({
          texture: type.baked,
          // a baked frame is a 64x64 cell: only the UVs change (and the position, when it walks)
          dynamicProperties: {
            position: true,
            uvs: true,
            vertex: false,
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
      const particle = new pixi.Particle({ texture, x: p.x, y: p.y });
      (holders[p.type] as PixiParticleContainer).addParticle(particle);
      targets.push(particle);
      particleList.push(particle);
    }
  }
  const createMs = performance.now() - t;
  return {
    texturesMs,
    createMs,
    scene: {
      driver: sprites ? "baked Sprite" : "baked Particle",
      containers: holders.length,
      particles: () => particleList,
      update(dt) {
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

function visible(particles: PixiParticle[]): number {
  let v = 0;
  for (const p of particles)
    if (p.alpha > 0 && p.scaleX !== 0 && p.scaleY !== 0) v++;
  return v;
}

function setup(opts: ScenarioOptions): SetupResult {
  const b = ready();
  if (b.scene)
    throw new Error("One scenario per page: reload for the next one");
  const crowd = placements(opts, b.types.length);
  const substitutes: Record<string, string> = {};
  let scene: Scene;
  let bakedTexturesMs = 0;
  let createMs: number;
  if (opts.mode === "baked" || opts.mode === "baked-sprite") {
    const built = bakedScene(crowd, opts.mode === "baked-sprite", substitutes);
    scene = built.scene;
    bakedTexturesMs = built.texturesMs;
    createMs = built.createMs;
  } else {
    const t = performance.now();
    scene = layeredScene(
      crowd,
      opts.mode === "layered-show",
      opts.mode === "layered-fit",
    );
    createMs = performance.now() - t;
  }
  b.scene = scene;
  const t = performance.now();
  scene.update(0);
  b.app.renderer.render(b.app.stage);
  syncGpu(b.gl);
  const firstFrameMs = performance.now() - t;
  const particles = scene.particles();
  return {
    driver: scene.driver,
    particles: opts.mode === "baked-sprite" ? 0 : particles.length,
    visibleParticles: visible(particles),
    containers: scene.containers,
    bakedSubstitutes: substitutes,
    timings: { bakedTexturesMs, createMs, firstFrameMs },
  };
}

// ---- frames --------------------------------------------------------------------

const PIXEL = new Uint8Array(4);

/**
 * Waits until the GPU has drawn everything submitted. Chrome's `gl.finish()` does not
 * wait (it measures 0 ms even when SwiftShader takes 100 ms to draw the frame), so
 * read one pixel back.
 */
function syncGpu(gl: WebGL2RenderingContext): void {
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, PIXEL);
}

function frames(count: number, opts: FrameOptions): Promise<FrameStats> {
  const b = ready();
  const scene = b.scene;
  if (!scene) throw new Error("viewerBench.setup() first");
  const { app, gl } = b;
  const keep = opts.collect ? count : 0;
  const update = new Float64Array(keep);
  const render = new Float64Array(keep);
  const gpu = new Float64Array(keep);
  const frame = new Float64Array(keep);
  const raf = new Float64Array(keep);
  const started = performance.now();
  return new Promise((resolve) => {
    let i = 0;
    let last = -1;
    const step = (now: number): void => {
      const t0 = performance.now();
      scene.update(FRAME_DT_MS);
      const t1 = performance.now();
      if (opts.render) app.renderer.render(app.stage);
      const t2 = performance.now();
      if (opts.sync) syncGpu(gl);
      const t3 = performance.now();
      if (i < keep) {
        update[i] = t1 - t0;
        render[i] = t2 - t1;
        gpu[i] = t3 - t2;
        frame[i] = t3 - t0;
        raf[i] = last < 0 ? NaN : now - last;
      }
      last = now;
      if (++i < count) {
        requestAnimationFrame(step);
        return;
      }
      resolve({
        frames: count,
        update: summarize(update),
        render: summarize(render),
        gpu: summarize(gpu),
        frame: summarize(frame),
        raf: summarize(raf),
        elapsedMs: performance.now() - started,
      });
    };
    requestAnimationFrame(step);
  });
}

/** `count` updates in a row, no rendering: what our own per-frame JS costs and allocates. */
function updateOnly(count: number): number {
  const scene = ready().scene;
  if (!scene) throw new Error("viewerBench.setup() first");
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

/** One frame with WebGL draw calls and uploads counted. */
function countGl(): GlCounters {
  const { app, gl, scene } = ready();
  if (!scene) throw new Error("viewerBench.setup() first");
  const counters: GlCounters = {
    drawCalls: 0,
    bufferUploads: 0,
    bufferBytes: 0,
    textureUploads: 0,
  };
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
    wrap(name, () => counters.textureUploads++);
  try {
    scene.update(FRAME_DT_MS);
    app.renderer.render(app.stage);
    syncGpu(gl);
  } finally {
    for (const undo of restore) undo();
  }
  return counters;
}

const api = { load, setup, frames, updateOnly, countGl };
export type ViewerBenchApi = typeof api;

declare global {
  interface Window {
    viewerBench?: ViewerBenchApi;
  }
}

window.viewerBench = api;
