import assert from "node:assert/strict";
import { test } from "node:test";

import {
  benchPageUrl,
  checkLines,
  findCharacters,
  gcFromTrace,
  parseArgs,
  runnerMarkdown,
  type MemoryResult,
  type RunnerScenario,
  type ViewerBenchFile,
} from "../../../../scripts/profile/viewer-bench.ts";
import { EXTENDED_DIRECTIONS } from "../../../../sources/extended/format.ts";
import {
  CLASSIC_ROWS,
  bakedRowLayout,
} from "../../../../sources/extended/layout.ts";
import { STANDARD_SHEET_HEIGHT } from "../../../../sources/extended/atlas.ts";
import {
  BENCH_MODES,
  DIRECTIONS,
  MODE_LABELS,
  STANDARD_ROWS,
  STANDARD_ROW_COUNT,
  bakedRows,
  bytes,
  charactersFromQuery,
  fpsEstimate,
  gpuStaticNotes,
  isBaked,
  isGpu,
  markdownTables,
  modeLabel,
  movesOf,
  opaqueBounds,
  resolveGpuMethod,
  resultHeadings,
  resultUnits,
  summarize,
  uploadBytes,
  type BenchMode,
  type BenchResults,
  type GpuStaticInfo,
  type FrameStats,
  type Stats,
} from "../../../../scripts/profile/viewer-bench-shared.ts";
import {
  VIEWER_BENCH_ENTRY,
  viewerBenchHtml,
} from "../../../../vite/vite-plugin-viewer-bench.ts";

test("summarize: nearest-rank median and p95, max, mean; ignores NaN", () => {
  const values = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.deepEqual(summarize(values), {
    median: 50,
    p95: 95,
    max: 100,
    mean: 50.5,
  });
  assert.deepEqual(summarize([NaN, 3, 1, 2]), {
    median: 2,
    p95: 3,
    max: 3,
    mean: 2,
  });
  assert.ok(Number.isNaN(summarize([]).median));
});

test("the page's copies of the standard rows match sources/extended", () => {
  assert.deepEqual(DIRECTIONS, EXTENDED_DIRECTIONS);
  assert.deepEqual(
    STANDARD_ROWS,
    Object.fromEntries(
      CLASSIC_ROWS.map((r) => [r.name, [r.row, r.directional]]),
    ),
  );
  assert.equal(STANDARD_ROW_COUNT * 64, STANDARD_SHEET_HEIGHT);
  const ids = ["shotgun_walk", "shotgun_run", "shotgun_shoot"];
  assert.deepEqual(bakedRows(ids), bakedRowLayout(ids));
});

/** RGBA pixels `width` wide, transparent but for `opaque` ([x, y, alpha]). */
function pixels(
  width: number,
  height: number,
  opaque: [number, number, number][],
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const [x, y, a] of opaque) {
    rgba.fill(200, (y * width + x) * 4, (y * width + x) * 4 + 3);
    rgba[(y * width + x) * 4 + 3] = a;
  }
  return rgba;
}

test("opaqueBounds: the box of the pixels with alpha > 0 inside one cell of a row", () => {
  // two 8x8 cells side by side; the first cell's box must ignore the second's pixels
  const row = pixels(16, 8, [
    [2, 3, 255],
    [5, 1, 1],
    [4, 6, 128],
    [9, 0, 255],
    [15, 7, 255],
  ]);
  assert.deepEqual(opaqueBounds(row, 16, 0, 0, 8, 8), {
    x: 2,
    y: 1,
    w: 4,
    h: 6,
  });
  assert.deepEqual(opaqueBounds(row, 16, 8, 0, 8, 8), {
    x: 1,
    y: 0,
    w: 7,
    h: 8,
  });
  assert.deepEqual(
    opaqueBounds(pixels(8, 8, [[3, 3, 0]]), 8, 0, 0, 8, 8),
    { x: 0, y: 0, w: 1, h: 1 },
    "no opaque pixel: one pixel, so the frame still has a texture",
  );
  // a rectangle lower in a taller image
  assert.deepEqual(opaqueBounds(pixels(8, 16, [[6, 12, 9]]), 8, 0, 8, 8, 8), {
    x: 6,
    y: 4,
    w: 1,
    h: 1,
  });
});

test("the trimmed mode is a baked mode with its own label; every mode has one", () => {
  assert.deepEqual(
    BENCH_MODES.filter((m) => isBaked(m)),
    ["baked", "baked-trim", "baked-sprite"],
  );
  assert.equal(MODE_LABELS["baked-trim"], "baked (trimmed)");
  assert.deepEqual(Object.keys(MODE_LABELS).sort(), [...BENCH_MODES].sort());
  assert.equal(resultUnits().length, resultHeadings([]).length);
});

test("gcFromTrace counts MinorGC / MajorGC, their time and the bytes they freed", () => {
  const gc = gcFromTrace([
    {
      name: "MinorGC",
      ph: "X",
      dur: 1500,
      args: { usedHeapSizeBefore: 9000, usedHeapSizeAfter: 4000 },
    },
    {
      name: "MajorGC",
      ph: "B",
      ts: 100,
      args: { data: { usedHeapSizeBefore: 20000 } },
    },
    {
      name: "MajorGC",
      ph: "E",
      ts: 2600,
      args: { data: { usedHeapSizeBefore: 20000, usedHeapSizeAfter: 15000 } },
    },
    { name: "FunctionCall", ph: "X", dur: 99999 },
  ]);
  assert.deepEqual(gc, {
    minorGc: 1,
    majorGc: 1,
    gcMs: 4,
    collectedBytes: 10000,
  });
});

test("the GPU method: timer queries when the browser has them, else the readPixels wait", () => {
  assert.equal(resolveGpuMethod("auto", true), "timer");
  assert.equal(resolveGpuMethod("auto", false), "readpixels");
  assert.equal(resolveGpuMethod("timer", false), "readpixels");
  assert.equal(resolveGpuMethod("finish", true), "finish");
  assert.equal(resolveGpuMethod("none", true), "none");
});

test("the page reads the characters from its URL as the generator writes them", () => {
  const fromApp = charactersFromQuery(
    new URLSearchParams(
      "name=male+character&png=blob:a/1&json=blob:a/2&sheet=blob:a/3&baked=shotgun_walk,shotgun_run&bakedY=3456",
    ),
  );
  assert.deepEqual(fromApp, {
    characters: [
      {
        name: "male character",
        sheet: "blob:a/3",
        png: "blob:a/1",
        json: "blob:a/2",
      },
    ],
    baked: ["shotgun_walk", "shotgun_run"],
    bakedY: 3456,
  });
  const lpc = charactersFromQuery(
    new URLSearchParams("lpc=a.lpc&lpc=b.lpc&sheet=a.png&baked="),
  );
  assert.deepEqual(lpc.characters, [
    { name: "character 1", sheet: "a.png", lpc: "a.lpc" },
    { name: "character 2", lpc: "b.lpc" },
  ]);
  assert.deepEqual(lpc.baked, [], "baked= means none are baked");
  assert.equal(lpc.bakedY, null);
  const unpaired = charactersFromQuery(
    new URLSearchParams("png=a.png&json=a.json&png=b.png"),
  );
  assert.equal(unpaired.characters.length, 1);
  assert.equal(unpaired.baked, null, "no baked= lets the page guess");
});

test("the runner finds exports in a folder and builds the page URL for them", () => {
  const characters = findCharacters([
    "guard.json",
    "guard.png",
    "guard.sheet.png",
    "character-extended.json",
    "character-extended.png",
    "character-spritesheet.png",
    "lonely.json",
    "notes.txt",
  ]);
  assert.deepEqual(characters, [
    {
      name: "character-extended",
      json: "character-extended.json",
      png: "character-extended.png",
      sheet: "character-spritesheet.png",
    },
    {
      name: "guard",
      json: "guard.json",
      png: "guard.png",
      sheet: "guard.sheet.png",
    },
  ]);
  const url = new URL(benchPageUrl("http://127.0.0.1:5179/", characters, true));
  assert.equal(url.pathname, "/viewer-bench.html");
  const back = charactersFromQuery(url.searchParams);
  assert.deepEqual(
    back.characters.map((c) => [c.name, c.json, c.sheet]),
    [
      [
        "character-extended",
        "http://127.0.0.1:5179/__viewer-bench/data/character-extended.json",
        "http://127.0.0.1:5179/__viewer-bench/data/character-spritesheet.png",
      ],
      [
        "guard",
        "http://127.0.0.1:5179/__viewer-bench/data/guard.json",
        "http://127.0.0.1:5179/__viewer-bench/data/guard.sheet.png",
      ],
    ],
  );
  assert.equal(
    url.searchParams.get("reader"),
    "http://127.0.0.1:5179/__viewer-bench/reader.html",
  );
  const lpc = findCharacters(["a.lpc", "a.sheet.png", "b.lpc"]);
  assert.deepEqual(lpc, [
    { name: "a", lpc: "a.lpc", sheet: "a.sheet.png" },
    { name: "b", lpc: "b.lpc", sheet: null },
  ]);
  assert.throws(
    () => benchPageUrl("http://x/", [...lpc, ...characters], false),
    /pick one kind/,
  );
});

test("parseArgs: short defaults, run lengths, and checked values", () => {
  const opts = parseArgs(["node", "bench", "--data", "/d"]);
  assert.deepEqual(
    [opts.counts, opts.modes, opts.warmup, opts.frames, opts.gpu, opts.filter],
    [
      [1, 10, 100, 500, 1000, 2000],
      [
        "baked",
        "baked-trim",
        "layered",
        "gpu",
        "gpu-pull",
        "gpu-cpuframe",
        "gpu-motion",
      ],
      60,
      300,
      "auto",
      "nearest",
    ],
  );
  const quick = parseArgs([
    "node",
    "bench",
    "--data",
    "/d",
    "--length",
    "quick",
    "--mem-frames",
    "0",
    "--filter",
    "linear",
  ]);
  assert.deepEqual(
    [quick.warmup, quick.frames, quick.memFrames, quick.filter],
    [30, 120, 0, "linear"],
  );
  assert.deepEqual(
    parseArgs([
      "node",
      "bench",
      "--data",
      "/d",
      "--modes",
      "baked-trim,layered",
    ]).modes,
    ["baked-trim", "layered"],
  );
  assert.throws(
    () => parseArgs(["node", "bench", "--data", "/d", "--modes", "fast"]),
    /fast is not one of/,
  );
  assert.throws(() => parseArgs(["node", "bench"]), /--data is required/);
});

test("the plugin points the published page at its bundled module", () => {
  const html = `<body><script type="module" src="${VIEWER_BENCH_ENTRY}"></script></body>`;
  assert.equal(
    viewerBenchHtml(html, "./assets/viewer-bench-abc.js"),
    '<body><script type="module" src="./assets/viewer-bench-abc.js"></script></body>',
  );
  assert.throws(() => viewerBenchHtml("<body></body>", "x.js"), /has no/);
});

const stats = (median: number): Stats => ({
  median,
  p95: median * 2,
  max: median * 3,
  mean: median,
});

const memory = (kb: number): MemoryResult => ({
  frames: 300,
  heapBeforeBytes: 0,
  heapAfterBytes: 0,
  collectedBytes: 0,
  allocatedBytes: kb * 300,
  bytesPerFrame: kb,
  kbPer1000Frames: kb,
  minorGc: 2,
  majorGc: 0,
  gcMs: 1.5,
});

function timed(gpuTime: Stats | null): FrameStats {
  return {
    frames: 300,
    update: stats(0.5),
    render: stats(1),
    gpuWait: stats(8.5),
    gpuTime,
    gpuSamples: gpuTime ? 300 : 0,
    frame: stats(10),
    fillPx: 40960,
    raf: stats(20),
    elapsedMs: 3000,
    aborted: false,
  };
}

test("fpsEstimate: the slower of the CPU frame and the GPU time", () => {
  assert.equal(fpsEstimate(timed(null)), 100);
  assert.equal(fpsEstimate(timed(stats(20))), 50);
});

/** Fill per character in the fake scenarios: a whole cell, a trimmed one, layers. */
const FILL: Partial<Record<BenchMode, number>> = {
  baked: 4096,
  "baked-trim": 1351.6,
  layered: 1820.4,
};

function scenario(mode: BenchMode, count: number): RunnerScenario {
  const trim = mode === "baked-trim";
  return {
    mode,
    count,
    filter: "nearest",
    gpuMethod: "readpixels",
    setup: {
      driver: "x",
      particles: count * 10,
      visibleParticles: count * 6,
      containers: 3,
      bakedSubstitutes: mode === "baked" ? { m16_walk: "walk" } : {},
      trimmedCells: trim ? 104 : 0,
      timings: {
        trimMs: trim ? (count === 1 ? 6 : 4) : 0,
        bakedTexturesMs: 1,
        createMs: 2,
        firstFrameMs: 30,
      },
    },
    fillPerCharacter: FILL[mode] ?? NaN,
    timed: timed(null),
    gl: {
      drawCalls: 3,
      bufferUploads: 3,
      bufferBytes: 2048,
      textureUploads: 0,
    },
    heap: {
      afterSetupBytes: 6 * 1048576,
      beforeFramesBytes: 6 * 1048576,
      afterFramesBytes: 6.5 * 1048576,
      growthBytes: 0.5 * 1048576,
    },
    fpsRaf: 50,
    fpsEstimate: 100,
    heapAfterSetupGcBytes: 5 * 1048576,
    memory: memory(40),
    memoryUpdate: memory(4),
  };
}

test("runnerMarkdown: rows by count then mode, renderer, setup costs and substitutes noted", () => {
  const file = {
    canvas: [1280, 720],
    options: {
      counts: [1, 10],
      modes: ["layered", "baked"],
      actions: ["walk", "m16_walk"],
      warmup: 60,
      frames: 300,
      seed: 1,
      filter: "nearest",
      gpu: "auto",
    },
    load: {
      readerUrl: "extended-viewer.html",
      pixiUrl: "pixi.mjs",
      readerHasPlay: true,
      renderer: {
        vendor: null,
        renderer: "WebGL",
        unmaskedVendor: null,
        unmaskedRenderer: "SwiftShader",
        webglVersion: "WebGL 2.0",
        timerQuery: false,
      },
      crossOriginIsolated: true,
      heap: "precise",
      characters: [
        {
          name: "guard",
          pieces: 100,
          actions: ["walk"],
          maxLayers: 10,
          atlas: [1, 1],
          sheet: [832, 4224],
          baked: [],
          bakedY: null,
          timings: {
            readMs: 1,
            parseMs: 6,
            decodeAtlasMs: 18,
            decodeSheetMs: 60,
            sheetMs: 5,
            uploadMs: 12,
            prepareAllMs: 9,
          },
        },
      ],
    },
    scenarios: [
      scenario("layered", 10),
      scenario("baked-trim", 10),
      scenario("baked", 10),
      scenario("layered", 1),
      scenario("baked-trim", 1),
    ],
    runner: { memFrames: 300 },
  } as unknown as ViewerBenchFile;
  const md = runnerMarkdown(file);
  assert.match(md, /^Renderer: SwiftShader · WebGL 2\.0 · timer query no/);
  const rows = md
    .split("\n")
    .filter((l) =>
      /^\| (baked|baked \(trimmed\)|layered) \| \d+ \| \d+ \(/.test(l),
    )
    .map((l) => l.split("|").slice(1, 3).join("|").trim());
  assert.deepEqual(rows, [
    "baked (trimmed) | 1",
    "layered | 1",
    "baked | 10",
    "baked (trimmed) | 10",
    "layered | 10",
  ]);
  assert.match(
    md,
    /\| baked \| 10 \| 100 \(60\) \| 3 \| 2\.0 KB \| 4096 \| 0\.50 \/ 1\.00 \/ 1\.50 \| 1\.00 \/ 2\.00 \/ 3\.00 \| 8\.50 \/ 17\.0 \/ 25\.5 \| 10\.0 \/ 20\.0 \/ 30\.0 \| 50 \(100\) \| 6\.0 \(\+0\.5\) \| 3\.00 \/ 30\.0 \|/,
  );
  // fill rounded; create includes the trimming
  assert.match(
    md,
    /\| baked \(trimmed\) \| 10 \| 100 \(60\) \| 3 \| 2\.0 KB \| 1352 \| .* \| 7\.00 \/ 30\.0 \|/,
  );
  assert.match(md, /\| layered \| 1 \| 10 \(6\) \| 3 \| 2\.0 KB \| 1820 \|/);
  assert.match(
    md,
    /\| mode \| chars \| particles \(visible\) \| draws \| upload\/frame \| fill px\/char \| update \| render \| GPU wait \|/,
  );
  assert.match(md, /fill = pixels of the quads drawn per character per frame/);
  assert.match(md, /GPU upload 12\.0 ms, pre-resolve every action 9\.00 ms/);
  assert.match(
    md,
    /Trimming, baked \(trimmed\): 104 cells .* in 4\.00 ms \(median of 2 scenarios, max 6\.00 ms\)/,
  );
  assert.match(md, /Baked substitutes \(no baked rows\): m16_walk → walk\./);
  assert.match(md, /\| baked \| 10 \| 5\.0 \| 40 \(4\) \| 2\/0 \(1\.50\) \|/);
  assert.match(md, /\| baked \(trimmed\) \| 1 \| 5\.0 \| 40 \(4\) \|/);
});

test("runnerMarkdown: no trimming line without a scenario that trimmed", () => {
  const file = {
    canvas: [1280, 720],
    options: { frames: 300, warmup: 60, actions: ["walk"], filter: "nearest" },
    load: {
      renderer: { renderer: "WebGL", webglVersion: null, timerQuery: true },
      crossOriginIsolated: false,
      characters: [],
    },
    scenarios: [scenario("baked", 1), scenario("layered", 1)],
    runner: { memFrames: 0 },
  } as unknown as ViewerBenchFile;
  assert.doesNotMatch(runnerMarkdown(file), /Trimming/);
});

test("GPU modes, movement and the upload column", () => {
  assert.deepEqual(BENCH_MODES.filter(isGpu), [
    "gpu",
    "gpu-tex",
    "gpu-cpuframe",
    "gpu-motion",
    "gpu-pull",
  ]);
  assert.deepEqual(movesOf("still"), [false]);
  assert.deepEqual(movesOf("moving"), [true]);
  assert.deepEqual(movesOf("both"), [false, true]);
  assert.equal(
    modeLabel({ mode: "gpu-motion", move: true }),
    "gpu-motion · moving",
  );
  assert.equal(modeLabel({ mode: "baked" }), "baked");
  assert.equal(bytes(18), "18 B");
  assert.equal(bytes(2048), "2.0 KB");
  assert.equal(bytes(3 * 1048576), "3.00 MB");
  assert.equal(bytes(NaN), "–");
  assert.equal(
    uploadBytes({
      drawCalls: 1,
      bufferUploads: 1,
      bufferBytes: 800,
      textureUploads: 1,
      textureBytes: 16,
    }),
    816,
  );
  assert.equal(
    uploadBytes({
      drawCalls: 1,
      bufferUploads: 0,
      bufferBytes: 5,
      textureUploads: 0,
    }),
    5,
  );
  const opts = parseArgs([
    "node",
    "bench",
    "--data",
    "/d",
    "--move",
    "both",
    "--check",
    "--counts",
    "1000,50000",
  ]);
  assert.deepEqual(
    [opts.movement, opts.check, opts.counts],
    ["both", true, [1000, 50000]],
  );
  assert.deepEqual(
    [parseArgs(["node", "bench", "--data", "/d"]).movement],
    ["still"],
  );
  assert.throws(
    () => parseArgs(["node", "bench", "--data", "/d", "--move", "fly"]),
    /fly is not one of/,
  );
});

const GPU_INFO: GpuStaticInfo = {
  name: "male",
  bytes: {
    atlas: 2940288,
    layers: 196608,
    side: 16,
    clips: 6208,
    lut: 65536,
    total: 3208656,
  },
  stats: {
    clips: 388,
    frames: 2476,
    layers: 12043,
    generalLayers: 0,
    translucentLayers: 89,
    lutSlots: 16007,
    maxLayers: 12,
  },
  layersPerCharacter: 12,
  instanceBytes: 16,
  timings: { scanMs: 5, packMs: 20, uploadMs: 4 },
};

test("markdownTables: moving rows after still ones, upload column, the GPU static upload once", () => {
  const gpu = (mode: BenchMode, move: boolean): RunnerScenario => ({
    ...scenario(mode, 10),
    move,
    gl: {
      frames: 30,
      drawCalls: 1,
      bufferUploads: 1.5,
      bufferBytes: move ? 80 : 18,
      textureUploads: 0,
      textureBytes: 0,
      uniformCalls: 1,
    },
    setup: {
      ...scenario(mode, 10).setup,
      gpu: [{ ...GPU_INFO, instanceBytes: mode === "gpu-motion" ? 24 : 16 }],
    },
  });
  const results = {
    canvas: [1280, 720],
    options: { frames: 300, warmup: 60, actions: ["walk"], filter: "nearest" },
    load: {
      renderer: { renderer: "WebGL", webglVersion: null, timerQuery: true },
      crossOriginIsolated: false,
      characters: [],
    },
    scenarios: [
      gpu("gpu-motion", true),
      gpu("gpu", true),
      gpu("gpu", false),
      { ...scenario("layered", 10), move: true },
    ],
  } as unknown as BenchResults;
  const md = markdownTables(results);
  const rows = md
    .split("\n")
    .filter((l) => /^\| (gpu|layered)/.test(l))
    .map((l) =>
      l
        .split("|")
        .slice(1, 6)
        .map((c) => c.trim())
        .join(" | "),
    );
  assert.deepEqual(rows, [
    "gpu | 10 | 100 (60) | 1 | 18 B",
    "layered · moving | 10 | 100 (60) | 3 | 2.0 KB",
    "gpu · moving | 10 | 100 (60) | 1 | 80 B",
    "gpu-motion · moving | 10 | 100 (60) | 1 | 80 B",
  ]);
  const notes = md.split("\n").filter((l) => l.startsWith("GPU static upload"));
  assert.equal(notes.length, 1);
  assert.match(
    notes[0],
    /male \(once per character file\): 3\.06 MB = atlas 2\.80 MB \+ layer table 192\.0 KB \(12043 layers, 16 B each\)/,
  );
  assert.match(
    notes[0],
    /L = 12; per-character record: gpu 16 B, gpu-motion 24 B\./,
  );
  assert.deepEqual(gpuStaticNotes([scenario("baked", 1)]), []);
});

test("checkLines: one line per character and GPU mode", () => {
  const result = {
    renderer: "SwiftShader",
    clips: 388,
    times: [0, 100],
    pixels: 1000,
    drawn: 400,
    mismatched: 0,
    maxChannelDiff: 0,
    worst: [],
  };
  assert.deepEqual(checkLines([{ name: "male", mode: "gpu", result }]), [
    "Pixel check, male, gpu vs layered (Pixi): 388 clips × 2 times (0, 100 ms), 400 character pixels of 1000 compared: all identical.",
  ]);
  const [bad] = checkLines([
    {
      name: "male",
      mode: "gpu-tex",
      result: {
        ...result,
        mismatched: 3,
        maxChannelDiff: 40,
        worst: [{ clip: "walk/up", time: 100, pixels: 3 }],
      },
    },
  ]);
  assert.match(
    bad,
    /3 differ \(max channel difference 40; walk\/up at 100 ms: 3\)\.$/,
  );
});
