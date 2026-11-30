/**
 * The Pixi reader benchmark (`viewer-bench.html`, the page Download → Benchmark opens),
 * headless: crowds of exported characters animated baked (one 64x64 cell of the standard
 * spritesheet each, or that cell trimmed to its opaque bounds) or layered (the lpc-extended
 * JSON, one Particle per layer slot), at several character counts, on a 1280x720 canvas at
 * resolution 1.
 *
 * Starts a bare Vite server (only the viewer and benchmark plugins) unless `--url`, and for
 * every mode and count opens the published page in a fresh tab with the characters in its
 * URL, as the generator does: the page loads them, runs the scenario (warm-up, timed frames,
 * WebGL calls counted), then this script measures allocations and GCs over `--mem-frames`
 * frames through CDP (heap usage + a GC trace). Writes JSON and a Markdown table, and prints
 * the table.
 *
 * Usage:
 *   node scripts/profile/viewer-bench.ts --data <dir>
 *   node scripts/profile/viewer-bench.ts --data <dir> --counts 1,100,1000 --modes baked-trim,layered
 *   node scripts/profile/viewer-bench.ts --data <dir> --reader old-viewer.html --out tmp/before.json
 *   node scripts/profile/viewer-bench.ts --data <dir> --headed --channel chrome
 *   node scripts/profile/viewer-bench.ts --data <dir> --counts 1000,10000 --modes gpu,gpu-motion --move both
 *   node scripts/profile/viewer-bench.ts --data <dir> --check
 *
 * `--move moving` (or `both`) makes the crowd walk in every mode. `--check` runs no
 * scenario: it draws every action in every direction of each character with the Pixi reader
 * and with each GPU mode at several times, compares the pixels, and exits 1 if one differs.
 *
 * `--data` is a folder with, per character, `<name>.json` and `<name>.png` (Download → ZIP:
 * PNG + extended JSON) or `<name>.lpc`, and the spritesheet (Download → Spritesheet) as
 * `<name>.sheet.png`; the names the generator downloads (`character-extended.json`,
 * `character-extended.png`, `character-spritesheet.png`) work as they are.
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
import { createServer, type Plugin, type ViteDevServer } from "vite";

import { vitePluginExtendedViewer } from "../../vite/vite-plugin-extended-viewer.ts";
import {
  VIEWER_BENCH_URL,
  vitePluginViewerBench,
} from "../../vite/vite-plugin-viewer-bench.ts";
import {
  BENCH_MODES,
  DEFAULT_ACTIONS,
  DEFAULT_COUNTS,
  DEFAULT_MODES,
  FILTERS,
  GPU_METHODS,
  MOVEMENTS,
  RUN_LENGTHS,
  isGpu,
  list,
  markdownTables,
  modeLabel,
  movesOf,
  mb,
  ms,
  px,
  sortedScenarios,
  type BenchMode,
  type BenchResults,
  type Filter,
  type GpuMethod,
  type GpuMode,
  type LoadResult,
  type Movement,
  type RunLength,
  type ScenarioResult,
} from "./viewer-bench-shared.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, "..", "..");
const DEFAULT_PORT = 5179;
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
  warmup: number;
  frames: number;
  memFrames: number;
  filter: Filter;
  gpu: GpuMethod;
  seed: number;
  readerPath: string | null;
  url: string | null;
  outPath: string;
  headed: boolean;
  channel: string | null;
  executablePath: string | null;
  movement: Movement;
  check: boolean;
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

export type RunnerScenario = ScenarioResult & {
  /** CDP heap usage after a forced GC, once the crowd is up. */
  heapAfterSetupGcBytes: number;
  /** Frames with rendering: our update plus Pixi (null with --mem-frames 0). */
  memory: MemoryResult | null;
  /** Updates only: our own per-frame JS. */
  memoryUpdate: MemoryResult | null;
};

export type ViewerBenchFile = BenchResults & {
  scenarios: RunnerScenario[];
  runner: {
    reader: string;
    dataDir: string;
    characters: string[];
    headed: boolean;
    channel: string | null;
    memFrames: number;
  };
};

/** A character of the data folder: the files of one export. */
export type DataCharacter = {
  name: string;
  json?: string;
  png?: string;
  lpc?: string;
  sheet: string | null;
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

function positiveInt(flag: string, value: string, min = 1): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isInteger(n) || n < min)
    throw new Error(`${flag} needs an integer >= ${min}, got ${value}`);
  return n;
}

function oneOf<T extends string>(
  flag: string,
  value: string,
  values: readonly T[],
): T {
  if (!(values as readonly string[]).includes(value))
    throw new Error(`${flag}: ${value} is not one of ${values.join(", ")}`);
  return value as T;
}

const USAGE = `Usage: node scripts/profile/viewer-bench.ts --data <dir> [--characters a,b] [--counts ${DEFAULT_COUNTS.join(",")}] [--modes ${BENCH_MODES.join(",")}] [--actions ${DEFAULT_ACTIONS.join(",")}] [--length quick|standard|long] [--warmup 60] [--frames 300] [--mem-frames 300] [--filter nearest|linear] [--gpu ${GPU_METHODS.join("|")}] [--seed 1] [--move still|moving|both] [--check] [--reader <viewer.html>] [--url <origin>] [--out <path>] [--headed] [--channel chrome] [--executable-path <chromium>]\n`;

export function parseArgs(argv: string[]): Opts {
  const args = argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(USAGE);
    process.exit(0);
  }
  const opts: Opts = {
    dataDir: "",
    characters: null,
    counts: [...DEFAULT_COUNTS],
    modes: [...DEFAULT_MODES],
    actions: [...DEFAULT_ACTIONS],
    ...RUN_LENGTHS.standard,
    memFrames: 300,
    filter: "nearest",
    gpu: "auto",
    seed: 1,
    readerPath: null,
    movement: "still",
    check: false,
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
    else if (a === "--modes")
      opts.modes = list(value()).map((m) => oneOf(a, m, BENCH_MODES));
    else if (a === "--actions") opts.actions = list(value());
    else if (a === "--length") {
      const length: RunLength = oneOf(a, value(), [
        "quick",
        "standard",
        "long",
      ]);
      Object.assign(opts, RUN_LENGTHS[length]);
    } else if (a === "--warmup") opts.warmup = positiveInt(a, value(), 0);
    else if (a === "--frames") opts.frames = positiveInt(a, value());
    else if (a === "--mem-frames") opts.memFrames = positiveInt(a, value(), 0);
    else if (a === "--filter") opts.filter = oneOf(a, value(), FILTERS);
    else if (a === "--gpu") opts.gpu = oneOf(a, value(), GPU_METHODS);
    else if (a === "--seed") opts.seed = positiveInt(a, value());
    else if (a === "--reader") opts.readerPath = path.resolve(value());
    else if (a === "--url") opts.url = value().replace(/\/?$/, "/");
    else if (a === "--out") opts.outPath = path.resolve(REPO_ROOT, value());
    else if (a === "--headed") opts.headed = true;
    else if (a === "--move") opts.movement = oneOf(a, value(), MOVEMENTS);
    else if (a === "--check") opts.check = true;
    else if (a === "--channel") opts.channel = value();
    else if (a === "--executable-path")
      opts.executablePath = path.resolve(value());
    else throw new Error(`Unknown argument: ${a}\n${USAGE}`);
  }
  if (!opts.dataDir) throw new Error(`--data is required\n${USAGE}`);
  return opts;
}

/** The spritesheet that goes with an export: `<name>.sheet.png`, or `X-spritesheet.png` for `X-extended`. */
function sheetFor(files: Set<string>, name: string): string | null {
  const candidates = [
    `${name}.sheet.png`,
    `${name.replace(/-extended$/, "")}-spritesheet.png`,
  ];
  return candidates.find((f) => files.has(f)) ?? null;
}

/** Characters of the data folder: `<name>.json` + `<name>.png`, or `<name>.lpc`, and their sheet. */
export function findCharacters(files: string[]): DataCharacter[] {
  const have = new Set(files);
  const out: DataCharacter[] = [];
  for (const f of [...files].sort()) {
    const json = /^(.+)\.json$/.exec(f);
    if (json && have.has(`${json[1]}.png`)) {
      const name = json[1];
      out.push({
        name,
        json: f,
        png: `${name}.png`,
        sheet: sheetFor(have, name),
      });
    }
    const lpc = /^(.+)\.lpc$/.exec(f);
    if (lpc) out.push({ name: lpc[1], lpc: f, sheet: sheetFor(have, lpc[1]) });
  }
  return out;
}

/** The page URL for these characters, as the generator would open it (files under `ROUTE/data/`). */
export function benchPageUrl(
  base: string,
  characters: DataCharacter[],
  reader: boolean,
): string {
  const query = new URLSearchParams();
  const data = (file: string): string =>
    `${base}${ROUTE}/data/${encodeURIComponent(file)}`;
  const lpc = characters.some((c) => c.lpc);
  if (lpc && characters.some((c) => !c.lpc))
    throw new Error(
      "Both .lpc and PNG + JSON characters: pick one kind with --characters",
    );
  for (const c of characters) {
    query.append("name", c.name);
    if (c.lpc) query.append("lpc", data(c.lpc));
    else {
      query.append("png", data(c.png!));
      query.append("json", data(c.json!));
    }
    query.append("sheet", c.sheet ? data(c.sheet) : "");
  }
  if (reader) query.set("reader", `${base}${ROUTE}/reader.html`);
  return `${base}${VIEWER_BENCH_URL}?${query.toString()}`;
}

/** Isolation headers on every response, the pages the plugins serve included. */
function crossOriginIsolation(): Plugin {
  return {
    name: "viewer-bench-isolation",
    configureServer(server) {
      server.middlewares.use((_req, res, next) => {
        for (const [name, value] of Object.entries(ISOLATION_HEADERS))
          res.setHeader(name, value);
        next();
      });
    },
  };
}

async function startVite(port: number): Promise<ViteDevServer> {
  const server = await createServer({
    configFile: false,
    root: REPO_ROOT,
    logLevel: "warn",
    clearScreen: false,
    appType: "mpa",
    plugins: [
      crossOriginIsolation(),
      vitePluginExtendedViewer(),
      vitePluginViewerBench(),
    ],
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      hmr: false,
      watch: null,
    },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  return server;
}

/** The characters (and `--reader`), served to the page without touching the repo. */
async function serveInputs(
  context: BrowserContext,
  base: string,
  opts: Opts,
): Promise<void> {
  await context.route(`${base}${ROUTE}/**`, async (route) => {
    const rel = decodeURIComponent(
      new URL(route.request().url()).pathname.replace(
        new RegExp(`^.*?${ROUTE}/`),
        "",
      ),
    );
    if (rel === "reader.html" && opts.readerPath) {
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
  gpu: ScenarioResult["gpuMethod"],
  render: boolean,
): Promise<MemoryResult> {
  const heapBeforeBytes = await collectedHeap(cdp);
  await browser.startTracing(page, {
    categories: ["devtools.timeline", "disabled-by-default-v8.gc"],
  });
  if (render) {
    await page.evaluate(
      ([n, method]) =>
        window.viewerBench!.frames(n, {
          render: true,
          gpu: method,
          collect: false,
        }),
      [frames, gpu] as const,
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
  pageUrl: string,
  opts: Opts,
  mode: BenchMode,
  count: number,
  move: boolean,
): Promise<{ load: LoadResult; result: RunnerScenario }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  try {
    await page.goto(pageUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.viewerBench !== undefined);
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    const load = await page.evaluate(() => window.viewerBench!.ready);
    const result = await page.evaluate(
      (o) => window.viewerBench!.runScenario(o, true),
      {
        mode,
        count,
        actions: opts.actions,
        seed: opts.seed,
        filter: opts.filter,
        gpu: opts.gpu,
        warmup: opts.warmup,
        frames: opts.frames,
        move,
      },
    );
    const heapAfterSetupGcBytes = await collectedHeap(cdp);
    const memory = opts.memFrames
      ? await memoryPass(
          browser,
          page,
          cdp,
          opts.memFrames,
          result.gpuMethod,
          true,
        )
      : null;
    const memoryUpdate = opts.memFrames
      ? await memoryPass(
          browser,
          page,
          cdp,
          opts.memFrames,
          result.gpuMethod,
          false,
        )
      : null;
    if (errors.length) throw new Error(`Page errors: ${errors.join("; ")}`);
    return {
      load,
      result: { ...result, heapAfterSetupGcBytes, memory, memoryUpdate },
    };
  } finally {
    await page.close();
  }
}

// ---- report ----------------------------------------------------------------------

/** The page's tables, then allocations and GCs from CDP. */
export function runnerMarkdown(file: ViewerBenchFile): string {
  const rows = sortedScenarios(file.scenarios) as RunnerScenario[];
  const lines = [markdownTables(file).trimEnd()];
  if (rows.some((s) => s.memory)) {
    lines.push(
      "",
      `Memory (CDP): heap after creating the crowd and a forced GC; JS allocated per 1000 frames over ${file.runner.memFrames} frames (heap growth + bytes freed by GC), with rendering and, in brackets, updates only; GCs in the rendering pass.`,
      "",
      "| mode | chars | heap MB | alloc KB/1000 frames (update only) | GCs minor/major (ms) |",
      "| --- | ---: | ---: | ---: | ---: |",
    );
    for (const s of rows) {
      if (!s.memory || !s.memoryUpdate) continue;
      lines.push(
        `| ${modeLabel(s)} | ${s.count} | ${mb(s.heapAfterSetupGcBytes)} | ${s.memory.kbPer1000Frames.toFixed(0)} (${s.memoryUpdate.kbPer1000Frames.toFixed(0)}) | ${s.memory.minorGc}/${s.memory.majorGc} (${ms(s.memory.gcMs)}) |`,
      );
    }
  }
  return `${lines.join("\n")}\n`;
}

/** One line per character and GPU mode of `viewerBench.checkGpu()`. */
export function checkLines(
  results: {
    name: string;
    mode: string;
    result: {
      renderer: string;
      clips: number;
      times: number[];
      pixels: number;
      drawn: number;
      mismatched: number;
      maxChannelDiff: number;
      worst: { clip: string; time: number; pixels: number }[];
    };
  }[],
): string[] {
  return results.map(({ name, mode, result: r }) => {
    const worst = r.worst
      .slice(0, 5)
      .map((w) => `${w.clip} at ${w.time} ms: ${w.pixels}`)
      .join(", ");
    return (
      `Pixel check, ${name}, ${mode} vs layered (Pixi): ${r.clips} clips × ${r.times.length} times ` +
      `(${r.times.join(", ")} ms), ${r.drawn} character pixels of ${r.pixels} compared: ` +
      (r.mismatched === 0
        ? "all identical."
        : `${r.mismatched} differ (max channel difference ${r.maxChannelDiff}; ${worst}).`)
    );
  });
}

/** `--check`: the pixel check of every GPU mode against the reader, on every character. */
async function runCheck(
  context: BrowserContext,
  pageUrl: string,
  opts: Opts,
): Promise<boolean> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  try {
    await page.goto(pageUrl, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => window.viewerBench !== undefined);
    await page.evaluate(() => window.viewerBench!.ready);
    const modes: GpuMode[] = opts.modes.filter(isGpu);
    if (modes.length === 0) modes.push("gpu");
    const results = await page.evaluate(
      (m) => window.viewerBench!.checkGpu({ modes: m }),
      modes,
    );
    if (errors.length) throw new Error(`Page errors: ${errors.join("; ")}`);
    const lines = checkLines(results);
    process.stdout.write(
      `Renderer: ${results[0]?.result.renderer ?? "?"}\n${lines.join("\n")}\n`,
    );
    mkdirSync(path.dirname(opts.outPath), { recursive: true });
    const out = opts.outPath.replace(/\.json$/, "") + "-check.json";
    writeFileSync(out, JSON.stringify(results, null, 2), "utf8");
    process.stderr.write(`Wrote ${path.relative(REPO_ROOT, out)}\n`);
    return results.some((r) => r.result.mismatched > 0);
  } finally {
    await page.close();
  }
}

function hardwareGpuArgs(): string[] {
  const args = ["--ignore-gpu-blocklist"];
  if (process.platform === "darwin") args.push("--use-angle=metal");
  else if (process.platform === "win32") args.push("--use-angle=d3d11");
  return args;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv);
  let characters = findCharacters(readdirSync(opts.dataDir));
  if (opts.characters) {
    const wanted = opts.characters;
    characters = characters.filter((c) => wanted.includes(c.name));
  }
  if (characters.length === 0)
    throw new Error(
      `${opts.dataDir}: no <name>.json + <name>.png (or <name>.lpc) characters`,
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
    const pageUrl = benchPageUrl(base, characters, opts.readerPath !== null);
    const launch: LaunchOptions = {
      headless: !opts.headed,
      // performance.memory: exact numbers, updated every 50 ms
      args: ["--enable-precise-memory-info"],
    };
    if (opts.channel) launch.channel = opts.channel;
    if (opts.executablePath) launch.executablePath = opts.executablePath;
    if (opts.headed || opts.channel) launch.args!.push(...hardwareGpuArgs());
    browser = await chromium.launch(launch);
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });
    await serveInputs(context, base, opts);

    if (opts.check) {
      const failed = await runCheck(context, pageUrl, opts);
      process.exitCode = failed ? 1 : 0;
      return;
    }
    let load: LoadResult | null = null;
    const scenarios: RunnerScenario[] = [];
    for (const count of opts.counts) {
      for (const move of movesOf(opts.movement))
        for (const mode of opts.modes) {
          process.stderr.write(`${mode}${move ? " moving" : ""} × ${count}… `);
          const ran = await runScenario(
            browser,
            context,
            pageUrl,
            opts,
            mode,
            count,
            move,
          );
          load ??= ran.load;
          scenarios.push(ran.result);
          const t = ran.result.timed;
          process.stderr.write(
            `frame ${ms(t.frame.median)} ms (update ${ms(t.update.median)}, render ${ms(t.render.median)}, gpu ${ms((t.gpuTime ?? t.gpuWait).median)}), fill ${px(ran.result.fillPerCharacter)} px/char\n`,
          );
        }
    }
    if (!load) throw new Error("No scenario ran");
    const probe = await context.newPage();
    const userAgent = await probe.evaluate(() => navigator.userAgent);
    await probe.close();

    const file: ViewerBenchFile = {
      generatedAt: new Date().toISOString(),
      userAgent,
      devicePixelRatio: 1,
      canvas: [1280, 720],
      options: {
        counts: opts.counts,
        modes: opts.modes,
        actions: opts.actions,
        warmup: opts.warmup,
        frames: opts.frames,
        seed: opts.seed,
        filter: opts.filter,
        gpu: opts.gpu,
        movement: opts.movement,
      },
      load,
      scenarios,
      runner: {
        reader: opts.readerPath ?? "tools/extended-viewer/index.html",
        dataDir: opts.dataDir,
        characters: characters.map((c) => c.name),
        headed: opts.headed,
        channel: opts.channel,
        memFrames: opts.memFrames,
      },
    };
    const markdown = runnerMarkdown(file);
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
