// The WebGL2 crowd renderer (scripts/profile/gpu-crowd.ts) against the Pixi reader of
// tools/extended-viewer/index.html, pixel for pixel, on a synthetic character that has every
// kind of layer: quarter turns, mirrors, other angles and scales, alpha, soft pieces, a
// missing piece, loops, a loopFrom loop and a one-shot. The reader imports Pixi from its CDN:
// without a network the spec is skipped.

import { expect } from "chai";
import { describe, it } from "mocha-globals";
import type {
  ExtendedDocument,
  ExtendedFrame,
} from "../../sources/extended/format.ts";
import { compareWithPixi } from "../../scripts/profile/gpu-crowd-compare.ts";
import {
  GPU_VARIANTS,
  GpuCharacter,
  GpuCrowd,
  GpuStage,
} from "../../scripts/profile/gpu-crowd.ts";
import {
  importReader,
  type PixiModule,
  type ReaderModule,
} from "../../scripts/profile/viewer-bench-reader.ts";

type SkipThis = { skip: () => void; timeout: (ms: number) => void };

const READER_URL = "/extended-viewer.html";

/** Pieces side by side in a 128x48 atlas, every pixel its own colour. */
const PIECES: Record<string, [number, number, number, number]> = {
  body: [0, 0, 20, 30],
  arm: [20, 0, 8, 14],
  gun: [28, 0, 25, 6],
  smear: [53, 0, 12, 12], // alpha 200: blended
  head: [65, 0, 16, 16],
  stripe: [81, 0, 40, 3],
};

function atlas(): OffscreenCanvas {
  const canvas = new OffscreenCanvas(128, 48);
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(128, 48);
  for (const [name, [x0, y0, w, h]] of Object.entries(PIECES))
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const o = (y * 128 + x) * 4;
        // holes in the body and the head: binary alpha
        const hole =
          (name === "body" || name === "head") && (x * 7 + y * 3) % 11 === 0;
        img.data[o] = (x * 37 + y * 11) & 255;
        img.data[o + 1] = (x * 13 + y * 71) & 255;
        img.data[o + 2] = (x * 5 + y * 29 + 90) & 255;
        img.data[o + 3] = hole ? 0 : name === "smear" ? 200 : 255;
      }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const f = (t: number, ...layers: ExtendedFrame["layers"]): ExtendedFrame => ({
  t,
  layers,
});

function doc(): ExtendedDocument {
  const pieces = Object.fromEntries(
    Object.entries(PIECES).map(([name, rect]) => [
      name,
      {
        rect,
        at: name === "gun" || name === "stripe" ? [0, 0] : [22, 20],
        pivot: [Math.floor(rect[2] / 2), Math.floor(rect[3] / 3)],
      },
    ]),
  ) as ExtendedDocument["pieces"];
  const walk = (dx: number): ExtendedFrame[] => [
    f(100, { p: "body", x: dx }, { p: "arm", x: 4 }, { p: "head", y: -14 }),
    f(120, { p: "body", y: -1 }, { p: "head", y: -15, sx: -1 }),
    f(
      100,
      { p: "body" },
      { p: "gun", x: 20 + dx, y: 30, r: 90 },
      { p: "head", y: -14, r: 180 },
    ),
    f(80, { p: "body", sx: -1 }, { p: "gun", x: 30, y: 20, r: -90, sy: -1 }),
  ];
  const kneel = (dx: number): ExtendedFrame[] => [
    f(60, { p: "body" }, { p: "head", y: -14 }),
    f(55, { p: "body", y: 4 }, { p: "stripe", x: 12 + dx, y: 40, r: 30 }),
    f(200, { p: "body", y: 6 }, { p: "arm", sx: 2, sy: 0.5, x: 3 }),
    f(200, { p: "body", y: 6, r: 270 }, { p: "gun", x: 10, y: 35, r: 12.5 }),
  ];
  const shoot = (dx: number): ExtendedFrame[] => [
    f(80, { p: "body" }, { p: "missing" }, { p: "gun", x: 30 + dx, y: 30 }),
    f(
      90,
      { p: "body" },
      { p: "smear", x: 8, y: 8 },
      { p: "gun", x: 32, y: 30, a: 0.45 },
      { p: "head", y: -14 },
    ),
    f(150, { p: "body", x: -2 }, { p: "arm", x: 6, r: 90 }),
  ];
  const dirs = (
    make: (dx: number) => ExtendedFrame[],
  ): ExtendedDocument["actions"][string]["directions"] => ({
    up: make(0),
    left: make(-3),
    down: make(2),
    right: make(5),
  });
  return {
    format: "lpc-extended",
    version: 2,
    meta: {
      image: "test.png",
      size: { w: 128, h: 48 },
      cell: 64,
      bodyType: "male",
      generator: "test",
    },
    pieces,
    frames: {},
    actions: {
      walk: {
        label: "Walk",
        loop: true,
        source: "lpc",
        directions: dirs(walk),
      },
      kneel: {
        label: "Kneel",
        loop: true,
        loopFrom: 2,
        source: "extended",
        directions: dirs(kneel),
      },
      shoot: {
        label: "Shoot",
        loop: false,
        source: "extended",
        directions: dirs(shoot),
      },
    },
    credits: [],
  };
}

function webgl2(): boolean {
  return document.createElement("canvas").getContext("webgl2") !== null;
}

/** The reader and Pixi, or null when the CDN Pixi comes from cannot be reached. */
async function reader(): Promise<{
  reader: ReaderModule;
  pixi: PixiModule;
} | null> {
  const html = await (await fetch(READER_URL)).text();
  const pixiUrl = /from\s+"([^"]*pixi[^"]*)"/.exec(html)?.[1];
  if (!pixiUrl) throw new Error("The viewer imports no Pixi");
  try {
    await fetch(pixiUrl, { method: "HEAD", mode: "no-cors" });
  } catch {
    return null; // offline
  }
  return importReader(READER_URL);
}

describe("GPU crowd renderer", () => {
  it("draws exactly what the Pixi reader draws, in every variant", async function (this: SkipThis) {
    this.timeout(120000);
    if (!webgl2()) return this.skip();
    const loaded = await reader();
    if (!loaded) return this.skip();
    const image = await createImageBitmap(atlas());
    const times = [0, 1, 59, 60, 99, 100, 250, 333, 640, 1000, 2500, 10007];
    for (const [name, variant] of Object.entries(GPU_VARIANTS)) {
      const result = await compareWithPixi({
        ...loaded,
        doc: doc(),
        image,
        times,
        variant,
      });
      const { clips, mismatched, worst } = result;
      expect({ name, clips, mismatched, worst }).to.deep.equal({
        name,
        clips: 12,
        mismatched: 0,
        worst: [],
      });
      expect(result.drawn).to.be.greaterThan(10000);
    }
  });

  it("uploads only what changed, and nothing per frame for a still crowd", function (this: SkipThis) {
    if (!webgl2()) return this.skip();
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 200;
    const stage = new GpuStage(canvas);
    const character = new GpuCharacter(stage, doc(), atlas());
    expect(character.packed.stats.translucentLayers).to.equal(8); // smear + a 0.45
    expect(character.uploaded.atlas).to.equal(128 * 48 * 4);
    const crowd = new GpuCrowd(character, 100, GPU_VARIANTS.gpu);
    for (let i = 0; i < 100; i++)
      crowd.add(i * 3, i, i % 2 ? "walk" : "kneel", "down", -i * 7);
    crowd.flush();
    expect(crowd.takeUploads()).to.deep.equal({ calls: 2, bytes: 1600 });
    stage.render(1000, [crowd]);
    crowd.flush();
    expect(crowd.takeUploads()).to.deep.equal({ calls: 0, bytes: 0 });
    crowd.play(5, character.clip("shoot", "left"), 900);
    crowd.play(7, character.clip("shoot", "left"), 900);
    crowd.set(90, 1, 2);
    crowd.flush();
    // characters 5 and 7 in one run (anim), 90 alone (pos)
    expect(crowd.takeUploads()).to.deep.equal({ calls: 2, bytes: 24 + 8 });
    expect(crowd.needsTranslucentPass()).to.equal(true);
    expect(crowd.layers).to.equal(4);
    expect(stage.gl.getError()).to.equal(stage.gl.NO_ERROR);
    stage.render(1000, [crowd]);
    expect(stage.gl.getError()).to.equal(stage.gl.NO_ERROR);
    crowd.dispose();
    character.dispose();
    stage.dispose();
  });
});
