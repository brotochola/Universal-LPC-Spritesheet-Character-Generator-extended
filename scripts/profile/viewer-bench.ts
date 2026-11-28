/**
 * Benchmark the extended viewer's Pixi v8 reader (`tools/extended-viewer/index.html`)
 * headlessly: a crowd of exported characters animated baked (one 64x64 cell of the
 * classic spritesheet each) or layered (the lpc-extended JSON, one Particle per
 * layer slot), at several character counts, on a 1280x720 canvas at DPR 1.
 *
 * Starts a bare Vite server (no app plugins) for `scripts/profile/viewer-bench.html`
 * unless `--url`, hands the page the reader and the characters, and for every mode
 * and count opens a fresh page: load, create the crowd, warm up, time `--frames`
 * frames (our update, `renderer.render()`, the GPU wait), count WebGL calls, then
 * measure allocations and GCs over `--mem-frames` frames through CDP (heap usage +
 * a GC trace). Writes JSON and a Markdown table, and prints the table.
 *
 * Usage:
 *   node scripts/profile/viewer-bench.ts --data <dir>
 *   node scripts/profile/viewer-bench.ts --data <dir> --counts 1,100,1000 --modes baked,layered
 *   node scripts/profile/viewer-bench.ts --data <dir> --reader old-viewer.html --out tmp/before.json
 *   node scripts/profile/viewer-bench.ts --data <dir> --headed --channel chrome
 *
 * `--data` is a folder with, per character, `<name>.json` and `<name>.png` (Download →
 * ZIP: PNG + extended JSON) and `<name>.sheet.png` (the classic spritesheet).
 *
 * Environment:
 *   VIEWER_BENCH_PORT — port of the Vite server this script starts (default 5179).
 *
 * @see tools/extended/README.md#benchmark
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type LaunchOptions,
  type Page,
} from "playwright";
import { createServer, type ViteDevServer } from "vite";

import {
  BENCH_MODES,
  DEFAULT_ACTIONS,
  DEFAULT_COUNTS,
  type BenchMode,
  type FrameStats,
  type GlCounters,
  type LoadResult,
  type SetupResult,
  type Stats,
} from "./viewer-bench-shared.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..");
const DEFAULT_PORT = 5179;
const PAGE = "scripts/profile/viewer-bench.html";
const ROUTE = "__viewer-bench";
/** Cross-origin isolation: 5 µs `performance.now()` instead of 100 µs. */
const ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

type Opts = {
  dataDir: string;
  characters: string[] | null;
  counts: number[];
  modes: BenchMode[];
  actions: string[];
  frames: number;
  warmup: number;
  memFrames: number;
  seed: number;
  readerPath: string;
  url: string | null;
  outPath: string;
  headed: boolean;
  channel: string | null;
  executablePath: string | null;
};

export type MemoryResult = {
  frames: number;
  heapBeforeBytes: number;
  heapAfterBytes: number;
  /** Bytes freed by the GCs of the pass. */
  collectedBytes: number;
  /** Heap growth plus what the GCs freed: everything allocated on the JS heap. */
  allocatedBytes: number;
  bytesPerFrame: number;
  kbPer1000Frames: number;
  minorGc: number;
  majorGc: number;
  gcMs: number;
};

export type ScenarioResult = {
  mode: BenchMode;
  count: number;
  setup: SetupResult;
  heapAfterLoadBytes: number;
  heapAfterSetupBytes: number;
  timed: FrameStats;
  /** `1000 / median frame` (update + render + GPU wait, one after the other), not capped by the display. */
  fps: number;
  gl: GlCounters;
  /** Frames with rendering: our update plus Pixi. */
  memory: MemoryResult;
  /** Updates only: our own per-frame JS. */
  memoryUpdate: MemoryResult;
};

export type ViewerBenchFile = {
  generatedAt: string;
  reader: string;
  dataDir: string;
  userAgent: string;
  headed: boolean;
  channel: string | null;
  options: {
    counts: number[];
    modes: BenchMode[];
    actions: string[];
    frames: number;
    warmup: number;
    memFrames: number;
    seed: number;
  };
  load: LoadResult;
  scenarios: ScenarioResult[];
};

function parsePort(): number {
  const raw = process.env.VIEWER_BENCH_PORT;
  if (raw === undefined || raw === "") return DEFAULT_PORT;
  const n = Number.parseInt(raw, 10);
  if (!Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(
      `VIEWER_BENCH_PORT must be an integer 1–65535, got: ${JSON.stringify(raw)}`,
    );
  return n;
}

function list(value: string): string[] {
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function positiveInt(flag: string, value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n < 1)
    throw new Error(`${flag} needs a positive integer, got ${value}`);
  return n;
}

const USAGE =
  "Usage: node scripts/profile/viewer-bench.ts --data <dir> [--characters a,b] [--counts 1,10,100] [--modes baked,baked-sprite,layered,layered-show] [--actions walk,shotgun_walk] [--frames 300] [--warmup 60] [--mem-frames 300] [--seed 1] [--reader <viewer.html>] [--url <origin>] [--out <path>] [--headed] [--channel chrome] [--executable-path <chromium>]\n";

function parseArgs(argv: string[]): Opts {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  const opts: Opts = {
    dataDir: "",
    characters: null,
    counts: [...DEFAULT_COUNTS],
    modes: [...BENCH_MODES],
    actions: [...DEFAULT_ACTIONS],
    frames: 300,
    warmup: 60,
    memFrames: 300,
    seed: 1,
    readerPath: path.join(REPO_ROOT, "tools", "extended-viewer", "index.html"),
    url: null,
    outPath: path.join(REPO_ROOT, "tmp", "viewer-bench.json"),
    headed: false,
    channel: null,
    executablePath: null,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    const value = (): string => {
      if (next === undefined || next.startsWith("--"))
        throw new Error(`${a} needs a value`);
      i++;
      return next;
    };
    if (a === "--data") opts.dataDir = path.resolve(value());
    else if (a === "--characters") opts.characters = list(value());
    else if (a === "--counts")
      opts.counts = list(value()).map((v) => positiveInt(a, v));
    else if (a === "--modes") {
      opts.modes = list(value()).map((m) => {
        if (!(BENCH_MODES as readonly string[]).includes(m))
          throw new Error(
            `--modes: ${m} is not one of ${BENCH_MODES.join(", ")}`,
          );
        return m as BenchMode;
      });
    } else if (a === "--actions") opts.actions = list(value());
    else if (a === "--frames") opts.frames = positiveInt(a, value());
    else if (a === "--warmup") opts.warmup = positiveInt(a, value());
    else if (a === "--mem-frames") opts.memFrames = positiveInt(a, value());
    else if (a === "--seed") opts.seed = positiveInt(a, value());
    else if (a === "--reader") opts.readerPath = path.resolve(value());
    else if (a === "--url") opts.url = value().replace(/\/?$/, "/");
    else if (a === "--out") opts.outPath = path.resolve(REPO_ROOT, value());
    else if (a === "--headed") opts.headed = true;
    else if (a === "--channel") opts.channel = value();
    else if (a === "--executable-path")
      opts.executablePath = path.resolve(value());
    else throw new Error(`Unknown argument: ${a}\n${USAGE}`);
  }
  if (!opts.dataDir) throw new Error(`--data is required\n${USAGE}`);
  return opts;
}

/** Characters of the data folder: every `<name>.json` with its `.png` and `.sheet.png`. */
function findCharacters(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .filter(
      (name) =>
        existsSync(path.join(dir, `${name}.png`)) &&
        existsSync(path.join(dir, `${name}.sheet.png`)),
    )
    .sort();
}

async function startVite(port: number): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: REPO_ROOT,
    logLevel: "warn",
    clearScreen: false,
    appType: "mpa",
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      hmr: false,
      watch: null,
      headers: ISOLATION_HEADERS,
    },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  return server;
}

/** The reader page and the characters, served to the bench page without touching the repo. */
async function serveInputs(
  context: BrowserContext,
  base: string,
  opts: Opts,
): Promise<void> {
  await context.route(`${base}${ROUTE}/**`, async (route) => {
    const rel = decodeURIComponent(
      new URL(route.request().url()).pathname.replace(
        /^.*?__viewer-bench\//,
        "",
      ),
    );
    if (rel === "reader.html") {
      await route.fulfill({
        path: opts.readerPath,
        contentType: "text/html; charset=utf-8",
      });
      return;
    }
    const file = path.join(opts.dataDir, path.basename(rel));
    if (rel.startsWith("data/") && existsSync(file)) {
      await route.fulfill({ path: file });
      return;
    }
    await route.fulfill({ status: 404, body: `not found: ${rel}` });
  });
}

type GcTraceEvent = {
  name?: string;
  ph?: string;
  dur?: number;
  ts?: number;
  args?: {
    usedHeapSizeBefore?: number;
    usedHeapSizeAfter?: number;
    data?: { usedHeapSizeBefore?: number; usedHeapSizeAfter?: number };
  };
};

/** MinorGC / MajorGC events of a Chromium trace: count, time, bytes freed. */
export function gcFromTrace(events: GcTraceEvent[]): {
  minorGc: number;
  majorGc: number;
  gcMs: number;
  collectedBytes: number;
} {
  let minorGc = 0;
  let majorGc = 0;
  let gcUs = 0;
  let collectedBytes = 0;
  const open = new Map<string, GcTraceEvent>();
  const sizes = (e: GcTraceEvent): number => {
    const a = e.args?.data ?? e.args;
    const before = a?.usedHeapSizeBefore;
    const after = a?.usedHeapSizeAfter;
    return typeof before === "number" && typeof after === "number"
      ? Math.max(0, before - after)
      : 0;
  };
  for (const e of events) {
    if (e.name !== "MinorGC" && e.name !== "MajorGC") continue;
    const count = (): void => {
      if (e.name === "MinorGC") minorGc++;
      else majorGc++;
    };
    if (e.ph === "X") {
      count();
      gcUs += e.dur ?? 0;
      collectedBytes += sizes(e);
    } else if (e.ph === "B") {
      open.set(e.name, e);
    } else if (e.ph === "E") {
      const begin = open.get(e.name);
      open.delete(e.name);
      count();
      if (begin?.ts !== undefined && e.ts !== undefined)
        gcUs += e.ts - begin.ts;
      collectedBytes += Math.max(sizes(e), begin ? sizes(begin) : 0);
    }
  }
  return { minorGc, majorGc, gcMs: gcUs / 1000, collectedBytes };
}

async function heapUsed(cdp: CDPSession): Promise<number> {
  const usage = await cdp.send("Runtime.getHeapUsage");
  return usage.usedSize;
}

async function collectedHeap(cdp: CDPSession): Promise<number> {
  await cdp.send("HeapProfiler.collectGarbage");
  return heapUsed(cdp);
}

async function memoryPass(
  browser: Browser,
  page: Page,
  cdp: CDPSession,
  frames: number,
  render: boolean,
): Promise<MemoryResult> {
  const heapBeforeBytes = await collectedHeap(cdp);
  await browser.startTracing(page, {
    categories: ["devtools.timeline", "disabled-by-default-v8.gc"],
  });
  if (render) {
    await page.evaluate(
      (n) =>
        window.viewerBench!.frames(n, {
          render: true,
          sync: true,
          collect: false,
        }),
      frames,
    );
  } else {
    await page.evaluate((n) => window.viewerBench!.updateOnly(n), frames);
  }
  const heapAfterBytes = await heapUsed(cdp);
  const trace = JSON.parse((await browser.stopTracing()).toString("utf8")) as {
    traceEvents?: GcTraceEvent[];
  };
  const gc = gcFromTrace(trace.traceEvents ?? []);
  const allocatedBytes = Math.max(
    0,
    heapAfterBytes - heapBeforeBytes + gc.collectedBytes,
  );
  return {
    frames,
    heapBeforeBytes,
    heapAfterBytes,
    collectedBytes: gc.collectedBytes,
    allocatedBytes,
    bytesPerFrame: allocatedBytes / frames,
    kbPer1000Frames: ((allocatedBytes / frames) * 1000) / 1024,
    minorGc: gc.minorGc,
    majorGc: gc.majorGc,
    gcMs: gc.gcMs,
  };
}

async function runScenario(
  browser: Browser,
  context: BrowserContext,
  base: string,
  opts: Opts,
  characters: string[],
  mode: BenchMode,
  count: number,
): Promise<{ load: LoadResult; result: ScenarioResult }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(`${base}${PAGE}`, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.viewerBench !== undefined);
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    const load = await page.evaluate((o) => window.viewerBench!.load(o), {
      readerUrl: `${base}${ROUTE}/reader.html`,
      dataUrl: `${base}${ROUTE}/data`,
      characters,
    });
    const heapAfterLoadBytes = await collectedHeap(cdp);
    const setup = await page.evaluate((o) => window.viewerBench!.setup(o), {
      mode,
      count,
      actions: opts.actions,
      seed: opts.seed,
    });
    const heapAfterSetupBytes = await collectedHeap(cdp);
    const frameOpts = { render: true, sync: true, collect: true };
    await page.evaluate(([n, o]) => window.viewerBench!.frames(n, o), [
      opts.warmup,
      frameOpts,
    ] as const);
    const timed = await page.evaluate(
      ([n, o]) => window.viewerBench!.frames(n, o),
      [opts.frames, frameOpts] as const,
    );
    const gl = await page.evaluate(() => window.viewerBench!.countGl());
    const memory = await memoryPass(browser, page, cdp, opts.memFrames, true);
    const memoryUpdate = await memoryPass(
      browser,
      page,
      cdp,
      opts.memFrames,
      false,
    );
    if (errors.length) throw new Error(`Page errors: ${errors.join("; ")}`);
    return {
      load,
      result: {
        mode,
        count,
        setup,
        heapAfterLoadBytes,
        heapAfterSetupBytes,
        timed,
        fps: 1000 / timed.frame.median,
        gl,
        memory,
        memoryUpdate,
      },
    };
  } finally {
    await page.close();
  }
}

// ---- report ----------------------------------------------------------------------

const ms = (v: number): string =>
  !Number.isFinite(v)
    ? "–"
    : v >= 100
      ? v.toFixed(0)
      : v >= 10
        ? v.toFixed(1)
        : v.toFixed(2);
const mp = (s: Stats): string => `${ms(s.median)} / ${ms(s.p95)}`;
const kb = (bytes: number): string => (bytes / 1024).toFixed(0);
const mb = (bytes: number): string => (bytes / 1048576).toFixed(1);

export function markdownTables(file: ViewerBenchFile): string {
  const rows = [...file.scenarios].sort(
    (a, b) =>
      a.count - b.count ||
      BENCH_MODES.indexOf(a.mode) - BENCH_MODES.indexOf(b.mode),
  );
  const r = file.load.renderer;
  const lines = [
    `Renderer: ${r.unmaskedRenderer ?? r.renderer ?? "(unknown)"}`,
    `Reader: ${path.relative(REPO_ROOT, file.reader) || file.reader}` +
      ` (${file.load.readerHasPlay ? "play/update" : "show only"}) · ` +
      `${file.options.frames} frames after ${file.options.warmup} warm-up · ` +
      `actions ${file.options.actions.join(", ")} · ` +
      `timer ${file.load.crossOriginIsolated ? "5 µs" : "100 µs"}`,
    "",
    "Times in ms, median / p95 per frame. update = our JS; render = `renderer.render()` CPU time;",
    "gpu = waiting for the GPU after it (1-pixel readPixels); frame = the three in a row (max in",
    "brackets); FPS = 1000 / median frame; rAF FPS = from the requestAnimationFrame interval (60 Hz cap).",
    "",
    "| mode | chars | particles (visible) | draws | upload KB | update | render | gpu | frame | FPS | rAF FPS |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  for (const s of rows) {
    const particles =
      s.mode === "baked-sprite"
        ? `${s.count} sprites`
        : `${s.setup.particles} (${s.setup.visibleParticles})`;
    lines.push(
      `| ${s.mode} | ${s.count} | ${particles} | ${s.gl.drawCalls} | ${kb(s.gl.bufferBytes)} | ${mp(s.timed.update)} | ${mp(s.timed.render)} | ${mp(s.timed.gpu)} | ${mp(s.timed.frame)} (${ms(s.timed.frame.max)}) | ${s.fps.toFixed(0)} | ${(1000 / s.timed.raf.median).toFixed(0)} |`,
    );
  }
  lines.push(
    "",
    `Memory: heap after creating the crowd (GC'd); JS allocated per 1000 frames, measured over ${file.options.memFrames} frames (heap growth + bytes freed by GC); GCs in that pass. Setup in ms.`,
    "",
    "| mode | chars | heap MB | alloc KB/1000 frames (update only) | GCs minor/major (ms) | create | first frame |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  );
  for (const s of rows) {
    lines.push(
      `| ${s.mode} | ${s.count} | ${mb(s.heapAfterSetupBytes)} | ${s.memory.kbPer1000Frames.toFixed(0)} (${s.memoryUpdate.kbPer1000Frames.toFixed(0)}) | ${s.memory.minorGc}/${s.memory.majorGc} (${ms(s.memory.gcMs)}) | ${ms(s.setup.timings.createMs + s.setup.timings.bakedTexturesMs)} | ${ms(s.setup.timings.firstFrameMs)} |`,
    );
  }
  const t = file.load.timings;
  lines.push(
    "",
    `Load (${file.load.types.length} characters: ${file.load.types.map((c) => `${c.name} ${c.pieces} pieces, ${c.maxLayers} layers max`).join("; ")}): ` +
      `parse JSON ${ms(t.parseJsonMs)} ms, decode atlases ${ms(t.decodeAtlasMs)} ms, decode classic sheets ${ms(t.decodeSheetMs)} ms, ` +
      `\`new ExtendedSheet\` ${ms(t.sheetMs)} ms, resolve every action ${t.prepareAllMs === null ? "n/a" : `${ms(t.prepareAllMs)} ms`}.`,
  );
  const substitutes = Object.entries(
    Object.assign({}, ...file.scenarios.map((s) => s.setup.bakedSubstitutes)),
  );
  if (substitutes.length)
    lines.push(
      "",
      `Baked substitutes (no baked rows): ${substitutes.map(([a, b]) => `${a} → ${b}`).join(", ")}.`,
    );
  return `${lines.join("\n")}\n`;
}

function hardwareGpuArgs(): string[] {
  const args = ["--ignore-gpu-blocklist"];
  if (process.platform === "darwin") args.push("--use-angle=metal");
  else if (process.platform === "win32") args.push("--use-angle=d3d11");
  return args;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);
  const characters = opts.characters ?? findCharacters(opts.dataDir);
  if (characters.length === 0)
    throw new Error(
      `${opts.dataDir}: no <name>.json + <name>.png + <name>.sheet.png characters`,
    );
  let vite: ViteDevServer | undefined;
  let browser: Browser | undefined;
  try {
    let base = opts.url;
    if (!base) {
      const port = parsePort();
      vite = await startVite(port);
      base = `http://127.0.0.1:${port}/`;
    }
    const launch: LaunchOptions = { headless: !opts.headed };
    if (opts.channel) launch.channel = opts.channel;
    if (opts.executablePath) launch.executablePath = opts.executablePath;
    if (opts.headed || opts.channel) launch.args = hardwareGpuArgs();
    browser = await chromium.launch(launch);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    await serveInputs(context, base, opts);

    let load: LoadResult | null = null;
    const scenarios: ScenarioResult[] = [];
    for (const mode of opts.modes) {
      for (const count of opts.counts) {
        process.stderr.write(`${mode} × ${count}… `);
        const ran = await runScenario(
          browser,
          context,
          base,
          opts,
          characters,
          mode,
          count,
        );
        load ??= ran.load;
        scenarios.push(ran.result);
        process.stderr.write(
          `frame ${ms(ran.result.timed.frame.median)} ms (update ${ms(ran.result.timed.update.median)}, render ${ms(ran.result.timed.render.median)}, gpu ${ms(ran.result.timed.gpu.median)})\n`,
        );
      }
    }
    if (!load) throw new Error("No scenario ran");
    const probe = await context.newPage();
    const userAgent = await probe.evaluate(() => navigator.userAgent);
    await probe.close();

    const file: ViewerBenchFile = {
      generatedAt: new Date().toISOString(),
      reader: opts.readerPath,
      dataDir: opts.dataDir,
      userAgent,
      headed: opts.headed,
      channel: opts.channel,
      options: {
        counts: opts.counts,
        modes: opts.modes,
        actions: opts.actions,
        frames: opts.frames,
        warmup: opts.warmup,
        memFrames: opts.memFrames,
        seed: opts.seed,
      },
      load,
      scenarios,
    };
    const markdown = markdownTables(file);
    mkdirSync(path.dirname(opts.outPath), { recursive: true });
    writeFileSync(opts.outPath, JSON.stringify(file, null, 2), "utf8");
    const mdPath = opts.outPath.replace(/\.json$/, "") + ".md";
    writeFileSync(mdPath, markdown, "utf8");
    process.stderr.write(
      `Wrote ${path.relative(REPO_ROOT, opts.outPath)} and ${path.relative(REPO_ROOT, mdPath)}\n`,
    );
    process.stdout.write(markdown);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (vite) await vite.close();
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
