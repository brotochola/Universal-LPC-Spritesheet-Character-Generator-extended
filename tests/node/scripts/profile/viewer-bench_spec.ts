import assert from "node:assert/strict";
import { test } from "node:test";

import {
  benchPageUrl,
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
  DIRECTIONS,
  STANDARD_ROWS,
  STANDARD_ROW_COUNT,
  bakedRows,
  charactersFromQuery,
  fpsEstimate,
  resolveGpuMethod,
  summarize,
  type BenchMode,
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
      ["baked", "layered"],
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
    raf: stats(20),
    elapsedMs: 3000,
    aborted: false,
  };
}

test("fpsEstimate: the slower of the CPU frame and the GPU time", () => {
  assert.equal(fpsEstimate(timed(null)), 100);
  assert.equal(fpsEstimate(timed(stats(20))), 50);
});

function scenario(mode: BenchMode, count: number): RunnerScenario {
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
      timings: { bakedTexturesMs: 1, createMs: 2, firstFrameMs: 30 },
    },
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
      scenario("baked", 10),
      scenario("layered", 1),
    ],
    runner: { memFrames: 300 },
  } as unknown as ViewerBenchFile;
  const md = runnerMarkdown(file);
  assert.match(md, /^Renderer: SwiftShader · WebGL 2\.0 · timer query no/);
  const rows = md
    .split("\n")
    .filter((l) => /^\| (baked|layered) \| \d+ \| \d+ \(/.test(l))
    .map((l) => l.split("|").slice(1, 3).join("|").trim());
  assert.deepEqual(rows, ["layered | 1", "baked | 10", "layered | 10"]);
  assert.match(
    md,
    /\| baked \| 10 \| 100 \(60\) \| 3 \| 0\.50 \/ 1\.00 \/ 1\.50 \| 1\.00 \/ 2\.00 \/ 3\.00 \| 8\.50 \/ 17\.0 \/ 25\.5 \| 10\.0 \/ 20\.0 \/ 30\.0 \| 50 \(100\) \| 6\.0 \(\+0\.5\) \| 3\.00 \/ 30\.0 \|/,
  );
  assert.match(
    md,
    /\| mode \| chars \| particles \(visible\) \| draws \| update \| render \| GPU wait \|/,
  );
  assert.match(md, /GPU upload 12\.0 ms, pre-resolve every action 9\.00 ms/);
  assert.match(md, /Baked substitutes \(no baked rows\): m16_walk → walk\./);
  assert.match(md, /\| baked \| 10 \| 5\.0 \| 40 \(4\) \| 2\/0 \(1\.50\) \|/);
});
