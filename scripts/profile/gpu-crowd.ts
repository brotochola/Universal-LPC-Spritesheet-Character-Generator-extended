/**
 * A raw WebGL2 crowd renderer for lpc-extended characters: many instances of the SAME
 * character file (a `.lpc`, or a PNG + JSON export), each in its own action, direction and
 * time, in one instanced draw call per file.
 *
 * - Static, once per character file (`GpuCharacter`): the atlas (RGBA8, NEAREST) and the
 *   tables of `gpu-crowd-pack.ts` (layers, side, clips, LUT) as data textures.
 * - Per character (`GpuCrowd`), written only when it changes, with `bufferSubData` on the
 *   changed ranges: `POS` (x, y), `ANIM` (start, clip, rate), and per variant `VEL` or `FRAME`.
 * - Per frame: the clock (`uTime`, one uniform) and `drawArraysInstanced(TRIANGLE_STRIP, 0, 4,
 *   characters × L)`, L the most layers a frame of the crowd's clips draws. Instance i is
 *   layer `i % L` of character `i / L`; per-character data comes in with
 *   `vertexAttribDivisor(L)`, or from a data texture (`instances: "texture"`); or, with
 *   `instances: "pull"`, no instancing: `drawArrays(TRIANGLES, 0, 6 × characters × L)`
 *   and the quad from `gl_VertexID / 6`.
 * - The vertex shader finds the frame (elapsed → loop / `loopFrom` / hold-last → LUT slot),
 *   fetches the layer and places its quad; a layer the frame does not have collapses to a
 *   point outside the view.
 * - Depth, not sorting: a 24-bit depth key per quad (ground y, then the character index
 *   modulo 2^charBits, then the layer index), `LEQUAL`. Pass 1 draws the opaque layers with
 *   depth writes and discards texels with alpha < 0.5 (the pixel art is binary). Pass 2, only
 *   while a character plays a clip that has one, blends the translucent layers (`a` < 1, or
 *   pieces with soft alpha) with the depth test and no depth writes: right against every
 *   opaque layer, in instance order against each other (two translucent layers of different
 *   characters that overlap are not sorted).
 *
 * In a game, with one `.lpc` file:
 *
 * ```ts
 * const stage = new GpuStage(canvas);
 * const { doc, png } = await readLpc(file); // the reader's .lpc loader
 * const image = await createImageBitmap(new Blob([png], { type: "image/png" }));
 * const guard = new GpuCharacter(stage, doc, image); // tables + atlas, uploaded once
 * const crowd = new GpuCrowd(guard, 5000); // up to 5000 guards
 * const i = crowd.add(100, 200, "walk", "down", now); // returns the guard's index
 * crowd.play(i, "shotgun_shoot", "left", now); // on an event: 8 bytes uploaded
 * // every frame:
 * crowd.flush(); // the changed ranges only
 * stage.render(now, [crowd]); // uTime + one draw call
 * ```
 *
 * @see tools/extended/README.md#gpu-crowd-renderer-webgl2
 */

import type {
  ExtendedDirection,
  ExtendedDocument,
} from "../../sources/extended/format.ts";
import {
  CELL,
  INSTANCE_BYTES,
  TABLE_WIDTH,
  areaByFirstLayer,
  depthBits,
  dirtyRuns,
  elapsedMs,
  frameCount,
  frameFirst,
  hasPartialAlpha,
  lutFrame,
  packCharacter,
  readAnim,
  tableBytes,
  tableSize,
  writeAnim,
  type PackedCharacter,
} from "./gpu-crowd-pack.ts";

/** How a crowd feeds the shader. */
export type GpuVariant = {
  /**
   * `attrib`: instanced quads, per-character data as attributes (`vertexAttribDivisor(L)`);
   * `texture`: instanced quads, per-character data by texelFetch at `gl_InstanceID / L`;
   * `pull`: no instancing, `drawArrays(TRIANGLES, 0, 6 × characters × L)`, the quad from
   * `gl_VertexID / 6` and per-character data by texelFetch (vertex pulling). Only with
   * `frame: "time"` and no `motion`.
   */
  instances: "attrib" | "texture" | "pull";
  /** `time`: the shader finds the frame from the clock; `cpu`: the CPU uploads each frame word. */
  frame: "time" | "cpu";
  /** Position = POS + VEL × elapsed: nothing to upload while a character walks straight. */
  motion: boolean;
};

export const GPU_VARIANTS = {
  gpu: { instances: "attrib", frame: "time", motion: false },
  "gpu-tex": { instances: "texture", frame: "time", motion: false },
  "gpu-cpuframe": { instances: "attrib", frame: "cpu", motion: false },
  "gpu-motion": { instances: "attrib", frame: "time", motion: true },
  "gpu-pull": { instances: "pull", frame: "time", motion: false },
} as const satisfies Record<string, GpuVariant>;

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

uniform usampler2D uLayers;
uniform sampler2D uSide;
uniform usampler2D uClips;
uniform usampler2D uLut;
#if INSTANCE_TEX
uniform sampler2D uPosTex;
uniform usampler2D uAnimTex;
#else
layout(location = 0) in vec2 aPos;
layout(location = 1) in uvec2 aAnim;
#endif
#if MOTION
layout(location = 2) in vec2 aVel;
#endif
#if CPU_FRAME
layout(location = 3) in uint aFrame;
#endif

uniform uint uTime;     // the clock, ms (wraps at 2^32)
uniform int uL;         // instances per character
uniform uint uPass;     // 0 opaque, 1 translucent
uniform vec4 uCamera;   // clip = world * xy + zw
uniform vec4 uDepth;    // ground y of depth 0, 1 / its range, y levels, 1 / 2^(key bits - 1)
uniform uvec2 uKey;     // layer bits, character mask
uniform vec2 uInvAtlas;

out vec2 vUV;
flat out float vAlpha;

ivec2 at(uint i) { return ivec2(int(i & ${TABLE_WIDTH - 1}u), int(i >> ${Math.log2(TABLE_WIDTH)}u)); }

void main() {
#if VERTEX_PULL
  int quad = gl_VertexID / 6;
  int vertex = gl_VertexID - quad * 6;
  int id = vertex < 3 ? vertex : vertex - 2; // triangles 0 1 2 and 1 2 3
  int c = quad / uL;
  int k = quad - c * uL;
#else
  int id = gl_VertexID;
  int c = gl_InstanceID / uL;
  int k = gl_InstanceID - c * uL;
#endif
#if INSTANCE_TEX
  vec2 pos = texelFetch(uPosTex, at(uint(c)), 0).xy;
  uvec2 anim = texelFetch(uAnimTex, at(uint(c)), 0).xy;
#else
  vec2 pos = aPos;
  uvec2 anim = aAnim;
#endif
  int elapsed = max(int(uTime - anim.x), 0);
#if MOTION
  pos += aVel * (float(elapsed) * 0.001);
#endif
#if CPU_FRAME
  uint word = aFrame;
#else
  uvec4 clip = texelFetch(uClips, at(anim.y & 0xffffu), 0);
  float rate = unpackHalf2x16(anim.y >> 16).x;
  uint t = rate == 1.0 ? uint(elapsed) : uint(float(elapsed) * rate);
  if ((clip.y & 0x10000u) != 0u && t >= clip.z)
    t = clip.w + (t - clip.w) % (clip.z - clip.w);
  uint word = texelFetch(uLut, at(clip.x + min(t, clip.z) / (clip.y & 0xffffu)), 0).x;
#endif
  uvec4 L = texelFetch(uLayers, at((word & 0xffffffu) + uint(k)), 0);
  if (uint(k) >= (word >> 24) || ((L.w >> 9) & 1u) != uPass) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // every corner on one point: no area
    vUV = vec2(0.0);
    vAlpha = 0.0;
    return;
  }
  vec2 size = vec2(float(L.y & 0xfffu), float((L.y >> 12) & 0xfffu));
  vec2 corner = vec2(float(id & 1), float(id >> 1));
  vec2 v;
  if ((L.w & 0x100u) == 0u) {
    // quarter turns and ±1 scales: an integer origin and edge directions
    vec2 o = vec2(float(int(L.z << 16) >> 16), float(int(L.z) >> 16)) * 0.0625;
    vec2 u = vec2(float(L.w & 3u), float((L.w >> 2) & 3u)) - 1.0;
    vec2 w = vec2(float((L.w >> 4) & 3u), float((L.w >> 6) & 3u)) - 1.0;
    v = pos + (o + u * (corner.x * size.x) + w * (corner.y * size.y));
  } else {
    // anything else, as Pixi's particle shader: rotate(scale(corner - pivot)) + position
    uint row = (L.w >> 12) * 2u;
    vec4 s0 = texelFetch(uSide, at(row), 0);
    vec4 s1 = texelFetch(uSide, at(row + 1u), 0);
    vec2 l = (corner * size - s0.zw) * s1.yz;
    float cr = cos(s1.x);
    float sr = sin(s1.x);
    v = vec2(l.x * cr - l.y * sr, l.x * sr + l.y * cr) + (pos + s0.xy);
  }
  uint yq = uint(clamp((pos.y - uDepth.x) * uDepth.y, 0.0, 1.0) * uDepth.z);
  uint key = (yq << 8) | ((uint(c) & uKey.y) << uKey.x) | uint(k);
  gl_Position = vec4(v * uCamera.xy + uCamera.zw, 1.0 - float(key) * uDepth.w, 1.0);
  vUV = (vec2(float(L.x & 0xffffu), float(L.x >> 16)) + corner * size) * uInvAtlas;
  vAlpha = float(L.y >> 24) / 255.0;
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uAtlas;
uniform uint uPass;
in vec2 vUV;
flat in float vAlpha;
out vec4 outColor;
void main() {
  vec4 c = texture(uAtlas, vUV); // premultiplied on upload, as Pixi's
  if (uPass == 0u) {
    if (c.a < 0.5) discard;
    outColor = c;
  } else {
    outColor = c * vAlpha; // Pixi: texture * vec4(rgb * a, a), rgb white
  }
}
`;

type Uniforms = Record<
  | "uLayers"
  | "uSide"
  | "uClips"
  | "uLut"
  | "uPosTex"
  | "uAnimTex"
  | "uAtlas"
  | "uTime"
  | "uL"
  | "uPass"
  | "uCamera"
  | "uDepth"
  | "uKey"
  | "uInvAtlas",
  WebGLUniformLocation | null
>;

type Program = {
  program: WebGLProgram;
  u: Uniforms;
  /** Last values set, to skip uniforms that did not change. */
  last: {
    time: number;
    l: number;
    pass: number;
    camera: number;
    atlas: string;
  };
};

export const UNITS = {
  atlas: 0,
  layers: 1,
  side: 2,
  clips: 3,
  lut: 4,
  pos: 5,
  anim: 6,
};

export function compile(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("createShader failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
    throw new Error(`Shader: ${gl.getShaderInfoLog(shader) ?? "?"}`);
  return shader;
}

/** One WebGL2 canvas: the context, the programs, the camera and the clock. */
export class GpuStage {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  readonly gl: WebGL2RenderingContext;
  /** Bits of the depth buffer (24 on desktop GPUs). */
  readonly depthBufferBits: number;
  background: [number, number, number] = [0x56 / 255, 0x62 / 255, 0x5c / 255];
  private programs = new Map<string, Program>();
  private cameraVersion = 0;
  private camera = new Float32Array(4);
  private depth = new Float32Array(4);

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      depth: true,
      stencil: false,
      alpha: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    }) as WebGL2RenderingContext | null;
    if (!gl) throw new Error("No WebGL2");
    this.gl = gl;
    this.depthBufferBits = Number(gl.getParameter(gl.DEPTH_BITS));
    if (this.depthBufferBits < 16)
      throw new Error(`A ${this.depthBufferBits}-bit depth buffer`);
    this.setView(0, 0, canvas.width, canvas.height);
  }

  /** The world rectangle the canvas shows (pixels: width and height of the canvas at zoom 1). */
  setView(x: number, y: number, width: number, height: number): void {
    // as Pixi's projection: x * 2 / width - 1, 1 - y * 2 / height
    this.camera.set([
      2 / width,
      -2 / height,
      -1 - (2 * x) / width,
      1 + (2 * y) / height,
    ]);
    // ground y from a cell above the view to the bottom: 0 (far) .. 1 (near)
    const keyBits = Math.min(24, this.depthBufferBits) - 1;
    this.depth.set([
      y - CELL,
      1 / (height + CELL),
      2 ** (keyBits - 8) - 1,
      2 ** -(keyBits - 1),
    ]);
    this.cameraVersion++;
  }

  program(variant: GpuVariant): Program {
    const key = `${variant.instances}/${variant.frame}/${variant.motion}`;
    let p = this.programs.get(key);
    if (p) return p;
    const gl = this.gl;
    const defines =
      `#version 300 es\n#define INSTANCE_TEX ${variant.instances === "attrib" ? 0 : 1}\n` +
      `#define VERTEX_PULL ${variant.instances === "pull" ? 1 : 0}\n` +
      `#define CPU_FRAME ${variant.frame === "cpu" ? 1 : 0}\n#define MOTION ${variant.motion ? 1 : 0}\n`;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, defines + VERTEX));
    gl.attachShader(
      program,
      compile(gl, gl.FRAGMENT_SHADER, "#version 300 es\n" + FRAGMENT),
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(`Program: ${gl.getProgramInfoLog(program) ?? "?"}`);
    const names: (keyof Uniforms)[] = [
      "uLayers",
      "uSide",
      "uClips",
      "uLut",
      "uPosTex",
      "uAnimTex",
      "uAtlas",
      "uTime",
      "uL",
      "uPass",
      "uCamera",
      "uDepth",
      "uKey",
      "uInvAtlas",
    ];
    const u = Object.fromEntries(
      names.map((n) => [n, gl.getUniformLocation(program, n)]),
    ) as Uniforms;
    gl.useProgram(program);
    gl.uniform1i(u.uAtlas, UNITS.atlas);
    gl.uniform1i(u.uLayers, UNITS.layers);
    gl.uniform1i(u.uSide, UNITS.side);
    gl.uniform1i(u.uClips, UNITS.clips);
    gl.uniform1i(u.uLut, UNITS.lut);
    gl.uniform1i(u.uPosTex, UNITS.pos);
    gl.uniform1i(u.uAnimTex, UNITS.anim);
    p = {
      program,
      u,
      last: { time: NaN, l: -1, pass: -1, camera: -1, atlas: "" },
    };
    this.programs.set(key, p);
    return p;
  }

  /**
   * Draws the crowds at `timeMs` (integer ms of the clock their start times count in): the
   * opaque pass of each, then the translucent pass of those that need one.
   */
  render(timeMs: number, crowds: readonly GpuCrowd[]): void {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const [r, g, b] = this.background;
    gl.clearColor(r, g, b, 1);
    gl.clearDepth(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const time = Math.floor(timeMs) >>> 0;
    for (const crowd of crowds) crowd.draw(time, 0);
    if (crowds.some((c) => c.needsTranslucentPass())) {
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const crowd of crowds)
        if (crowd.needsTranslucentPass()) crowd.draw(time, 1);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  /** Sets the per-draw uniforms of `p` that changed. */
  uniforms(
    p: Program,
    time: number,
    l: number,
    pass: number,
    character: GpuCharacter,
  ): void {
    const { gl } = this;
    const { u, last } = p;
    if (last.time !== time) gl.uniform1ui(u.uTime, (last.time = time));
    if (last.l !== l) {
      gl.uniform1i(u.uL, (last.l = l));
      const { layerBits, charBits } = depthBits(l);
      gl.uniform2ui(u.uKey, layerBits, (1 << charBits) - 1);
    }
    if (last.pass !== pass) gl.uniform1ui(u.uPass, (last.pass = pass));
    if (last.camera !== this.cameraVersion) {
      last.camera = this.cameraVersion;
      gl.uniform4fv(u.uCamera, this.camera);
      gl.uniform4fv(u.uDepth, this.depth);
    }
    if (last.atlas !== character.id) {
      last.atlas = character.id;
      gl.uniform2f(u.uInvAtlas, 1 / character.width, 1 / character.height);
    }
  }

  dispose(): void {
    for (const p of this.programs.values()) this.gl.deleteProgram(p.program);
    this.programs.clear();
  }
}

export function dataTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  internal: number,
  format: number,
  type: number,
  data: ArrayBufferView,
  texels: number,
  components: number,
): WebGLTexture {
  const texture = gl.createTexture();
  const [w, h] = tableSize(texels);
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
  // rows padded with zeros
  const Ctor = data.constructor as new (n: number) => ArrayBufferView & {
    set(a: ArrayLike<number>): void;
    length: number;
  };
  const padded = new Ctor(w * h * components);
  padded.set(data as unknown as ArrayLike<number>);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, padded);
  return texture;
}

let nextId = 0;

/** One character file on the GPU: its atlas and its tables, uploaded once. */
export class GpuCharacter {
  readonly stage: GpuStage;
  readonly id = `c${nextId++}`;
  readonly packed: PackedCharacter;
  readonly width: number;
  readonly height: number;
  /** Quad area of the frame that starts at each layer row (for the bench's fill column). */
  readonly areaByFirst: Float64Array;
  /** What went to the GPU, bytes. */
  readonly uploaded: {
    atlas: number;
    layers: number;
    side: number;
    clips: number;
    lut: number;
    total: number;
  };
  /** In ms. */
  readonly timings: { scanMs: number; packMs: number; uploadMs: number };
  private textures: WebGLTexture[];

  /**
   * `image`: the atlas, as decoded for Pixi (the same pixels and premultiplication).
   * `scanAlpha` (default true) reads its pixels once to find pieces with soft alpha.
   */
  constructor(
    stage: GpuStage,
    doc: Pick<ExtendedDocument, "pieces" | "actions">,
    image: ImageBitmap | HTMLCanvasElement | OffscreenCanvas,
    options: { scanAlpha?: boolean } = {},
  ) {
    this.stage = stage;
    const gl = stage.gl;
    this.width = image.width;
    this.height = image.height;
    let t = performance.now();
    let rgba: Uint8ClampedArray | null = null;
    if (options.scanAlpha ?? true) {
      const canvas = new OffscreenCanvas(image.width, image.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("No 2D canvas to read the atlas with");
      ctx.drawImage(image, 0, 0);
      rgba = ctx.getImageData(0, 0, image.width, image.height).data;
    }
    const scanMs = performance.now() - t;
    t = performance.now();
    const pixels = rgba;
    this.packed = packCharacter(doc, {
      partialAlpha: pixels
        ? (rect) => hasPartialAlpha(pixels, image.width, rect)
        : undefined,
    });
    this.areaByFirst = areaByFirstLayer(this.packed);
    const packMs = performance.now() - t;

    t = performance.now();
    const atlas = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNITS.atlas);
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      image as TexImageSource,
    );
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [p, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, p, v);
    const p = this.packed;
    this.textures = [
      atlas,
      dataTexture(
        gl,
        UNITS.layers,
        gl.RGBA32UI,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_INT,
        p.layers,
        p.stats.layers,
        4,
      ),
      dataTexture(
        gl,
        UNITS.side,
        gl.RGBA32F,
        gl.RGBA,
        gl.FLOAT,
        p.side,
        p.side.length / 4,
        4,
      ),
      dataTexture(
        gl,
        UNITS.clips,
        gl.RGBA32UI,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_INT,
        p.clipTable,
        p.stats.clips,
        4,
      ),
      dataTexture(
        gl,
        UNITS.lut,
        gl.R32UI,
        gl.RED_INTEGER,
        gl.UNSIGNED_INT,
        p.lut,
        p.stats.lutSlots,
        1,
      ),
    ];
    const tables = tableBytes(p);
    const atlasBytes = image.width * image.height * 4;
    this.uploaded = {
      atlas: atlasBytes,
      ...tables,
      total:
        atlasBytes + tables.layers + tables.side + tables.clips + tables.lut,
    };
    this.timings = { scanMs, packMs, uploadMs: performance.now() - t };
  }

  /** The clip index of an action in one direction. */
  clip(action: string, dir: ExtendedDirection): number {
    const i = this.packed.clipIndex.get(`${action}/${dir}`);
    if (i === undefined) throw new Error(`No action ${action} facing ${dir}`);
    return i;
  }

  /** Binds the atlas and the tables to their texture units. */
  bind(): void {
    const gl = this.stage.gl;
    const units = [
      UNITS.atlas,
      UNITS.layers,
      UNITS.side,
      UNITS.clips,
      UNITS.lut,
    ];
    this.textures.forEach((t, i) => {
      gl.activeTexture(gl.TEXTURE0 + units[i]);
      gl.bindTexture(gl.TEXTURE_2D, t);
    });
  }

  dispose(): void {
    for (const t of this.textures) this.stage.gl.deleteTexture(t);
    this.textures = [];
  }
}

type Stream = "pos" | "anim" | "vel" | "frame";

/** Upload statistics since the last `takeUploads()`. */
export type UploadCount = { calls: number; bytes: number };

/**
 * Up to `capacity` characters of one `GpuCharacter`. Write them with `add` / `set` /
 * `play` / `setVelocity` (or straight into `pos`, `anim`, `vel` then `touch`), then `flush()`
 * uploads the changed ranges; `stage.render()` draws them.
 */
export class GpuCrowd {
  readonly character: GpuCharacter;
  readonly variant: GpuVariant;
  readonly capacity: number;
  count = 0;
  /** x, y per character: the top-left of its 64x64 cell. */
  readonly pos: Float32Array;
  /** start (u32 ms), clip | rate << 16, per character (`writeAnim`). */
  readonly anim: Uint32Array;
  /** vx, vy (px/s) per character (`motion` only). */
  readonly vel: Float32Array | null;
  /** The frame word per character (`frame: "cpu"` only). */
  readonly frame: Uint32Array | null;
  /** Instances per character: the most layers a frame of the clips played so far draws. */
  layers = 1;
  private translucentPlaying = 0;
  private readonly buffers = new Map<Stream, WebGLBuffer>();
  private readonly instanceTextures = new Map<Stream, WebGLTexture>();
  private readonly vao: WebGLVertexArrayObject;
  private readonly dirty = new Map<
    Stream,
    { flags: Uint8Array; list: Int32Array; count: number; all: boolean }
  >();
  private divisor = -1;
  private uploads: UploadCount = { calls: 0, bytes: 0 };
  /**
   * How `flush()` trades bytes for calls: changed records at most `mergeGap` records apart
   * go up in one `bufferSubData`, and more than `maxRuns` runs become one span from the
   * first to the last. A call costs the CPU about what a few KB of upload does, so
   * scattered changes (a one-shot ending here and there in a big crowd) upload a span.
   * `maxRuns: Infinity` sends exactly the changed records.
   */
  readonly upload: { mergeGap: number; maxRuns: number };

  constructor(
    character: GpuCharacter,
    capacity: number,
    variant: GpuVariant = GPU_VARIANTS.gpu,
    upload: { mergeGap?: number; maxRuns?: number } = {},
  ) {
    this.character = character;
    this.variant = variant;
    this.capacity = capacity;
    this.upload = {
      mergeGap: upload.mergeGap ?? 32,
      maxRuns: upload.maxRuns ?? 16,
    };
    const gl = character.stage.gl;
    const rows = Math.ceil(capacity / TABLE_WIDTH);
    // texture instances read whole rows: keep the arrays a whole number of rows long
    const n = variant.instances === "attrib" ? capacity : rows * TABLE_WIDTH;
    if (
      variant.instances === "pull" &&
      (variant.motion || variant.frame === "cpu")
    )
      throw new Error(
        "Vertex pulling reads the frame from the clock, without motion",
      );
    this.pos = new Float32Array(n * 2);
    this.anim = new Uint32Array(n * 2);
    this.vel = variant.motion ? new Float32Array(n * 2) : null;
    this.frame = variant.frame === "cpu" ? new Uint32Array(n) : null;
    const streams: Stream[] = ["pos", "anim"];
    if (this.vel) streams.push("vel");
    if (this.frame) streams.push("frame");
    for (const s of streams)
      this.dirty.set(s, {
        flags: new Uint8Array(capacity),
        list: new Int32Array(capacity),
        count: 0,
        all: false,
      });

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const buffer = (
      stream: Stream,
      data: ArrayBufferView & { byteLength: number },
    ): WebGLBuffer => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      this.buffers.set(stream, b);
      return b;
    };
    if (variant.instances === "attrib") {
      buffer("pos", this.pos);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      buffer("anim", this.anim);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribIPointer(1, 2, gl.UNSIGNED_INT, 0, 0);
    } else {
      this.instanceTextures.set(
        "pos",
        dataTexture(gl, UNITS.pos, gl.RG32F, gl.RG, gl.FLOAT, this.pos, n, 2),
      );
      this.instanceTextures.set(
        "anim",
        dataTexture(
          gl,
          UNITS.anim,
          gl.RG32UI,
          gl.RG_INTEGER,
          gl.UNSIGNED_INT,
          this.anim,
          n,
          2,
        ),
      );
    }
    if (this.vel) {
      buffer("vel", this.vel);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
    }
    if (this.frame) {
      buffer("frame", this.frame);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_INT, 0, 0);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Adds a character; returns its index. */
  add(
    x: number,
    y: number,
    action: string,
    dir: ExtendedDirection,
    startMs: number,
    rate = 1,
  ): number {
    if (this.count >= this.capacity)
      throw new Error(`The crowd is full (${this.capacity})`);
    const i = this.count++;
    this.set(i, x, y);
    writeAnim(this.anim, i, 0, 0, 1); // so play() sees no clip played yet
    this.anim[i * 2 + 1] = 0xffff;
    this.play(i, this.character.clip(action, dir), startMs, rate);
    return i;
  }

  /** Moves character `i` (the top-left of its cell; with `motion`, its position at its start time). */
  set(i: number, x: number, y: number): void {
    this.pos[i * 2] = x;
    this.pos[i * 2 + 1] = y;
    this.touch("pos", i);
  }

  /** Starts clip `clip` (`character.clip(action, dir)`) at `startMs` on the clock. */
  play(i: number, clip: number, startMs: number, rate = 1): void {
    const before = this.anim[i * 2 + 1] & 0xffff;
    const clips = this.character.packed.clips;
    if (before !== 0xffff && clips[before]?.translucent)
      this.translucentPlaying--;
    if (clips[clip].translucent) this.translucentPlaying++;
    this.layers = Math.max(this.layers, clips[clip].maxLayers);
    writeAnim(this.anim, i, startMs, clip, rate);
    this.touch("anim", i);
  }

  /** Walking velocity (px/s) from the start time (`motion` only). */
  setVelocity(i: number, vx: number, vy: number): void {
    if (!this.vel) throw new Error("Not a motion crowd");
    this.vel[i * 2] = vx;
    this.vel[i * 2 + 1] = vy;
    this.touch("vel", i);
  }

  /** Sizes L to the given clips (instances per character), e.g. the actions a crowd plays. */
  fitLayers(clips: Iterable<number>): void {
    let l = 1;
    for (const c of clips)
      l = Math.max(l, this.character.packed.clips[c].maxLayers);
    this.layers = l;
  }

  /** Marks character `i`'s record of `stream` for the next flush (after writing the arrays). */
  touch(stream: Stream, i: number): void {
    const d = this.dirty.get(stream);
    if (!d || d.all || d.flags[i]) return;
    d.flags[i] = 1;
    d.list[d.count++] = i;
  }

  /** Marks every character's record of `stream` (one upload of the whole stream). */
  touchAll(stream: Stream): void {
    const d = this.dirty.get(stream);
    if (d) d.all = true;
  }

  /** `frame: "cpu"`: computes every character's frame word at `timeMs` and marks them all. */
  updateFrames(timeMs: number): void {
    const frame = this.frame;
    if (!frame) throw new Error("Not a CPU-frame crowd");
    const packed = this.character.packed;
    const anim = this.anim;
    const time = Math.floor(timeMs) >>> 0;
    for (let i = 0; i < this.count; i++) {
      const a = anim[i * 2 + 1];
      const rate = a >>> 16 === 0x3c00 ? 1 : readAnim(anim, i).rate;
      frame[i] = lutFrame(
        packed,
        a & 0xffff,
        elapsedMs(time, anim[i * 2]),
        rate,
      );
    }
    this.touchAll("frame");
  }

  /** The frame word character `i` shows at `timeMs` (what the shader computes). */
  frameAt(i: number, timeMs: number): number {
    const a = this.anim[i * 2 + 1];
    // rate 1 (half 0x3c00) without reading it back: no allocation per call
    const rate = a >>> 16 === 0x3c00 ? 1 : readAnim(this.anim, i).rate;
    return lutFrame(
      this.character.packed,
      a & 0xffff,
      elapsedMs(Math.floor(timeMs) >>> 0, this.anim[i * 2]),
      rate,
    );
  }

  /** Uploads the changed ranges of every stream. */
  flush(): void {
    const gl = this.character.stage.gl;
    for (const [stream, d] of this.dirty) {
      if (!d.all && d.count === 0) continue;
      const data = this[stream] as Float32Array | Uint32Array;
      const per = stream === "frame" ? 1 : 2;
      let runs: [number, number][];
      if (d.all) runs = [[0, this.count]];
      else {
        const list = d.list.subarray(0, d.count);
        list.sort();
        runs = dirtyRuns(
          list,
          d.count,
          this.upload.mergeGap,
          this.upload.maxRuns,
        );
      }
      const texture = this.instanceTextures.get(stream);
      if (texture) {
        // the run's part of each row it covers; whole rows in one call
        gl.activeTexture(
          gl.TEXTURE0 + (stream === "pos" ? UNITS.pos : UNITS.anim),
        );
        gl.bindTexture(gl.TEXTURE_2D, texture);
        const W = TABLE_WIDTH;
        const upload = (
          x: number,
          y: number,
          w: number,
          h: number,
          from: number,
        ): void => {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            x,
            y,
            w,
            h,
            stream === "pos" ? gl.RG : gl.RG_INTEGER,
            stream === "pos" ? gl.FLOAT : gl.UNSIGNED_INT,
            data,
            from * per,
          );
          this.uploads.calls++;
          this.uploads.bytes += w * h * per * 4;
        };
        for (const [a, b] of runs) {
          let i = a;
          while (i < b) {
            const row = Math.floor(i / W);
            const x = i - row * W;
            if (x === 0 && b - i >= W) {
              const rows = Math.floor((b - i) / W);
              upload(0, row, W, rows, i);
              i += rows * W;
            } else {
              const end = Math.min(b, (row + 1) * W);
              upload(x, row, end - i, 1, i);
              i = end;
            }
          }
        }
      } else {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.get(stream)!);
        for (const [a, b] of runs) {
          if (b <= a) continue;
          gl.bufferSubData(
            gl.ARRAY_BUFFER,
            a * per * 4,
            data,
            a * per,
            (b - a) * per,
          );
          this.uploads.calls++;
          this.uploads.bytes += (b - a) * per * 4;
        }
      }
      for (let k = 0; k < d.count; k++) d.flags[d.list[k]] = 0;
      d.count = 0;
      d.all = false;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Uploads made by `flush()` since the last call. */
  takeUploads(): UploadCount {
    const u = this.uploads;
    this.uploads = { calls: 0, bytes: 0 };
    return u;
  }

  needsTranslucentPass(): boolean {
    return this.translucentPlaying > 0 && this.count > 0;
  }

  /** Binds the per-character textures (`instances: "texture"` or `"pull"`) to their units. */
  bindInstances(): void {
    const gl = this.character.stage.gl;
    for (const [stream, t] of this.instanceTextures) {
      gl.activeTexture(
        gl.TEXTURE0 + (stream === "pos" ? UNITS.pos : UNITS.anim),
      );
      gl.bindTexture(gl.TEXTURE_2D, t);
    }
  }

  /** One pass of the crowd (`GpuStage.render` calls it). */
  draw(time: number, pass: number): void {
    if (this.count === 0) return;
    const stage = this.character.stage;
    const gl = stage.gl;
    const p = stage.program(this.variant);
    gl.useProgram(p.program);
    this.character.bind();
    this.bindInstances();
    stage.uniforms(p, time, this.layers, pass, this.character);
    gl.bindVertexArray(this.vao);
    if (this.divisor !== this.layers) {
      // one record per character: L instances each
      for (const loc of [0, 1, 2, 3]) gl.vertexAttribDivisor(loc, this.layers);
      this.divisor = this.layers;
    }
    if (this.variant.instances === "pull")
      gl.drawArrays(gl.TRIANGLES, 0, 6 * this.count * this.layers);
    else
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count * this.layers);
    gl.bindVertexArray(null);
  }

  /** Quad area (pixels) the crowd draws at `timeMs`. */
  fill(timeMs: number): number {
    let area = 0;
    for (let i = 0; i < this.count; i++) {
      const word = this.frame ? this.frame[i] : this.frameAt(i, timeMs);
      if (frameCount(word) > 0)
        area += this.character.areaByFirst[frameFirst(word)];
    }
    return area;
  }

  /** Bytes of instance data per character (all streams). */
  bytesPerCharacter(): number {
    return (
      INSTANCE_BYTES.pos +
      INSTANCE_BYTES.anim +
      (this.vel ? INSTANCE_BYTES.vel : 0) +
      (this.frame ? INSTANCE_BYTES.frame : 0)
    );
  }

  dispose(): void {
    const gl = this.character.stage.gl;
    for (const b of this.buffers.values()) gl.deleteBuffer(b);
    for (const t of this.instanceTextures.values()) gl.deleteTexture(t);
    gl.deleteVertexArray(this.vao);
  }
}
