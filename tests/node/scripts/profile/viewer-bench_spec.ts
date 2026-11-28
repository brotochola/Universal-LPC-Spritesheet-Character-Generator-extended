import assert from "node:assert/strict";
import { test } from "node:test";

import {
  gcFromTrace,
  markdownTables,
  type MemoryResult,
  type ScenarioResult,
  type ViewerBenchFile,
} from "../../../../scripts/profile/viewer-bench.ts";
import {
  summarize,
  type BenchMode,
  type Stats,
} from "../../../../scripts/profile/viewer-bench-shared.ts";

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

function scenario(mode: BenchMode, count: number): ScenarioResult {
  return {
    mode,
    count,
    setup: {
      driver: "x",
      particles: count * 10,
      visibleParticles: count * 6,
      containers: 3,
      bakedSubstitutes: mode === "baked" ? { m16_walk: "walk" } : {},
      timings: { bakedTexturesMs: 1, createMs: 2, firstFrameMs: 30 },
    },
    heapAfterLoadBytes: 5 * 1048576,
    heapAfterSetupBytes: 6 * 1048576,
    timed: {
      frames: 300,
      update: stats(0.5),
      render: stats(1),
      gpu: stats(8.5),
      frame: stats(10),
      raf: stats(20),
      elapsedMs: 3000,
    },
    fps: 100,
    gl: {
      drawCalls: 3,
      bufferUploads: 3,
      bufferBytes: 2048,
      textureUploads: 0,
    },
    memory: memory(40),
    memoryUpdate: memory(4),
  };
}

test("markdownTables: rows by count then mode, renderer and substitutes noted", () => {
  const file = {
    reader: "/repo/tools/extended-viewer/index.html",
    options: {
      counts: [1, 10],
      modes: ["layered", "baked"],
      actions: ["walk", "m16_walk"],
      frames: 300,
      warmup: 60,
      memFrames: 300,
      seed: 1,
    },
    load: {
      pixiUrl: "pixi.mjs",
      readerHasPlay: true,
      renderer: {
        vendor: null,
        renderer: "WebGL",
        unmaskedVendor: null,
        unmaskedRenderer: "SwiftShader",
        webglVersion: null,
        timerQuery: false,
      },
      crossOriginIsolated: true,
      timings: {
        parseJsonMs: 6,
        decodeAtlasMs: 18,
        decodeSheetMs: 60,
        sheetMs: 5,
        prepareAllMs: 9,
      },
      types: [
        {
          name: "a",
          pieces: 100,
          actions: 3,
          maxLayers: 10,
          atlas: [1, 1],
          sheet: [1, 1],
        },
      ],
    },
    scenarios: [
      scenario("layered", 10),
      scenario("baked", 10),
      scenario("layered", 1),
    ],
  } as unknown as ViewerBenchFile;
  const md = markdownTables(file);
  assert.match(md, /^Renderer: SwiftShader/);
  assert.match(md, /\(play\/update\)/);
  const rows = md
    .split("\n")
    .filter((l) => /^\| (baked|layered) \|/.test(l))
    .slice(0, 3)
    .map((l) => l.split("|").slice(1, 3).join("|").trim());
  assert.deepEqual(rows, ["layered | 1", "baked | 10", "layered | 10"]);
  assert.match(
    md,
    /\| baked \| 10 \| 100 \(60\) \| 3 \| 2 \| 0\.50 \/ 1\.00 \| 1\.00 \/ 2\.00 \| 8\.50 \/ 17\.0 \| 10\.0 \/ 20\.0 \(30\.0\) \| 100 \| 50 \|/,
  );
  assert.match(md, /resolve every action 9\.00 ms/);
  assert.match(md, /Baked substitutes \(no baked rows\): m16_walk → walk\./);
});
