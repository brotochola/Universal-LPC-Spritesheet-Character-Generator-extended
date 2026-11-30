/**
 * Pixel check of the WebGL2 crowd renderer (`gpu-crowd.ts`) against the Pixi reader it
 * replaces (`tools/extended-viewer/index.html`, `ExtendedCharacter.play()`): a grid of
 * characters, one clip (action and direction) each, at several times, drawn both ways on
 * 1280x720 canvases and read back with `readPixels`. The grid keeps characters apart, so the
 * only difference allowed is none: every pixel must match.
 *
 * Used by the benchmark page (`viewerBench.checkGpu()`, `npm run bench:viewer -- --check`)
 * on the real character, and by `tests/profile/gpu-crowd_spec.ts` on a synthetic one.
 */

import type {
  ExtendedDirection,
  ExtendedDocument,
} from "../../sources/extended/format.ts";
import {
  GPU_VARIANTS,
  GpuCharacter,
  GpuCrowd,
  GpuStage,
  type GpuVariant,
} from "./gpu-crowd.ts";
import { DIRECTIONS, layerCorner } from "./gpu-crowd-pack.ts";
import type {
  PixiApplication,
  PixiModule,
  ReaderModule,
} from "./viewer-bench-reader.ts";

export type CompareOptions = {
  pixi: PixiModule;
  reader: ReaderModule;
  doc: ExtendedDocument;
  /** The atlas, decoded once and given to both renderers. */
  image: ImageBitmap;
  /** Clips to draw (default: every action in every direction). */
  clips?: [string, ExtendedDirection][];
  /** Times since each clip started, ms (integers: the GPU clock counts whole ms). */
  times?: number[];
  variant?: GpuVariant;
  width?: number;
  height?: number;
};

export type CompareMismatch = {
  clip: string;
  time: number;
  pixels: number;
};

export type CompareResult = {
  renderer: string;
  variant: GpuVariant;
  clips: number;
  times: number[];
  /** Characters per grid and grid cell size. */
  perGrid: number;
  cell: [number, number];
  /** Grids drawn by each renderer. */
  renders: number;
  pixels: number;
  /** Pixels Pixi drew a character on (not the background): what the check covers. */
  drawn: number;
  /** Pixels whose RGB differ. */
  mismatched: number;
  maxChannelDiff: number;
  /** The clips and times with differing pixels, most first (up to 20). */
  worst: CompareMismatch[];
  depthBufferBits: number;
};

/** Loops, `loopFrom` restarts, one-shots held, frame boundaries. */
export const DEFAULT_COMPARE_TIMES = [
  0, 1, 99, 100, 101, 250, 333, 640, 1000, 1499, 2500, 4321, 10007,
];

function readRgb(gl: WebGL2RenderingContext, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
  return out;
}

/** The box every layer of every frame of the clips covers, relative to the cell's top-left. */
function extent(character: GpuCharacter, clips: number[]): number[] {
  const p = character.packed;
  let [x0, y0, x1, y1] = [0, 0, 64, 64];
  for (const ci of clips) {
    const c = p.clips[ci];
    for (let f = 0; f < c.frameCount; f++) {
      const word = p.frameWords[c.frameBase + f];
      const first = word & 0xffffff;
      for (let k = 0; k < word >>> 24; k++) {
        const words = Array.from(
          p.layers.subarray((first + k) * 4, (first + k) * 4 + 4),
        );
        const row = words[3] >>> 12;
        const side = p.side.subarray(row * 8, row * 8 + 8);
        for (const [cx, cy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const [x, y] = layerCorner(words, side, cx, cy);
          x0 = Math.min(x0, Math.floor(x));
          y0 = Math.min(y0, Math.floor(y));
          x1 = Math.max(x1, Math.ceil(x));
          y1 = Math.max(y1, Math.ceil(y));
        }
      }
    }
  }
  return [x0, y0, x1, y1];
}

export async function compareWithPixi(
  options: CompareOptions,
): Promise<CompareResult> {
  const { pixi, reader, doc, image } = options;
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  const times = options.times ?? DEFAULT_COMPARE_TIMES;
  const variant = options.variant ?? GPU_VARIANTS.gpu;
  const clips =
    options.clips ??
    Object.keys(doc.actions).flatMap((id) =>
      DIRECTIONS.filter((d) => doc.actions[id].directions[d]?.length).map(
        (d): [string, ExtendedDirection] => [id, d],
      ),
    );

  const app: PixiApplication = new pixi.Application();
  await app.init({
    width,
    height,
    resolution: 1,
    autoDensity: false,
    antialias: false,
    background: "#56625c",
    autoStart: false,
    sharedTicker: false,
    preference: "webgl",
  });
  app.ticker.stop();
  const pgl = app.renderer.gl;
  if (!pgl) throw new Error("The Pixi renderer is not WebGL");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const stage = new GpuStage(canvas);
  const character = new GpuCharacter(stage, doc, image);
  const sheet = new reader.ExtendedSheet(doc, image);
  const clipIds = clips.map(([a, d]) => character.clip(a, d));

  // a grid whose cells hold every layer of every frame: no two characters overlap
  const [x0, y0, x1, y1] = extent(character, clipIds);
  const cell: [number, number] = [x1 - x0 + 2, y1 - y0 + 2];
  const cols = Math.max(1, Math.floor(width / cell[0]));
  const rows = Math.max(1, Math.floor(height / cell[1]));
  const perGrid = cols * rows;
  const clock = 10_000_000;

  let renders = 0;
  let pixels = 0;
  let mismatched = 0;
  let drawn = 0;
  let maxChannelDiff = 0;
  const byClip = new Map<string, CompareMismatch>();
  const debug = stage.gl.getExtension("WEBGL_debug_renderer_info");
  const rendererName = String(
    stage.gl.getParameter(
      debug ? debug.UNMASKED_RENDERER_WEBGL : stage.gl.RENDERER,
    ),
  );
  try {
    for (let from = 0; from < clips.length; from += perGrid) {
      const batch = clips.slice(from, from + perGrid);
      const container = reader.createLayerContainer(sheet);
      app.stage.addChild(container);
      const crowd = new GpuCrowd(character, batch.length, variant);
      const at = batch.map((_, i): [number, number] => [
        (i % cols) * cell[0] + 1 - x0,
        Math.floor(i / cols) * cell[1] + 1 - y0,
      ]);
      const chars = batch.map(([action, dir], i) => {
        const c = new reader.ExtendedCharacter(sheet, container);
        c.x = at[i][0];
        c.y = at[i][1];
        crowd.add(at[i][0], at[i][1], action, dir, clock);
        return c;
      });
      try {
        for (const t of times) {
          batch.forEach(([action, dir], i) => {
            const c = chars[i];
            if (!c.play) throw new Error("This reader has no play()");
            c.play(action, dir, t);
            crowd.play(i, clipIds[from + i], clock - t);
          });
          app.renderer.render(app.stage);
          const want = readRgb(pgl, width, height);
          if (variant.frame === "cpu") crowd.updateFrames(clock);
          crowd.flush();
          stage.render(clock, [crowd]);
          const got = readRgb(stage.gl, width, height);
          renders++;
          for (let p = 0; p < width * height; p++) {
            const o = p * 4;
            const d = Math.max(
              Math.abs(want[o] - got[o]),
              Math.abs(want[o + 1] - got[o + 1]),
              Math.abs(want[o + 2] - got[o + 2]),
            );
            pixels++;
            if (
              want[o] !== 0x56 ||
              want[o + 1] !== 0x62 ||
              want[o + 2] !== 0x5c
            )
              drawn++;
            if (d === 0) continue;
            mismatched++;
            maxChannelDiff = Math.max(maxChannelDiff, d);
            // readPixels rows go bottom-up
            const x = p % width;
            const y = height - 1 - Math.floor(p / width);
            const i =
              Math.min(rows - 1, Math.floor(y / cell[1])) * cols +
              Math.min(cols - 1, Math.floor(x / cell[0]));
            const [action, dir] = batch[i] ?? ["(outside)", "down"];
            const key = `${action}/${dir}@${t}`;
            const m = byClip.get(key) ?? {
              clip: `${action}/${dir}`,
              time: t,
              pixels: 0,
            };
            m.pixels++;
            byClip.set(key, m);
          }
        }
      } finally {
        app.stage.removeChild(container);
        container.destroy({ children: true });
        crowd.dispose();
      }
    }
  } finally {
    character.dispose();
    stage.dispose();
    app.destroy(true);
  }
  return {
    renderer: rendererName,
    variant,
    clips: clips.length,
    times,
    perGrid,
    cell,
    renders,
    pixels,
    drawn,
    mismatched,
    maxChannelDiff,
    worst: [...byClip.values()]
      .sort((a, b) => b.pixels - a.pixels)
      .slice(0, 20),
    depthBufferBits: stage.depthBufferBits,
  };
}
