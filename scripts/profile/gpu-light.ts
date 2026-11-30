/**
 * Lighting mode of the GPU crowd renderer (gpu-crowd.ts): the same tables, the same frame
 * lookup from the clock, plus the lighting maps of the export (`meta.maps`: card-space
 * normals and relief, same layout as the atlas) and each frame's card (`pitch`, `lift`,
 * `points.ground`, the pack's `frameLight` table). The model is the "Luz 2.5D" scene's:
 *
 * - world: X east, Y south (on the floor), Z up; screen_x = X, screen_y = A·Y − B·Z;
 * - a frame is a card hinged on its ground line (lifted `lift` screen px), leaning back
 *   `pitch` degrees (0 standing, 90 lying); a pixel `up` screen px above the hinge lies
 *   `d = up / (A·sin p + B·cos p)` along the card, then `relief` px towards the camera
 *   along the view ray (its screen position does not change);
 * - normals: card space (x right, y up the sprite, z out), through the layer's
 *   `rotate(r)·scale(sx, sy)` (inverse transpose), then onto the card, which faces the
 *   camera from `elevation` (28°) standing and the sky lying;
 * - light: Lambert, a flashlight cone with a soft edge, (1 − d/range)² attenuation,
 *   Blinn-Phong specular, ambient colour.
 *
 * @see tools/extended/README.md#lit-viewer-luz-25d
 */

import type { ExtendedDocument } from "../../sources/extended/format.ts";
import { PROJECTION_A, PROJECTION_B } from "../../sources/extended/relief.ts";
import { TABLE_WIDTH, depthBits } from "./gpu-crowd-pack.ts";
import {
  GpuCharacter,
  GpuCrowd,
  GpuStage,
  UNITS,
  compile,
  dataTexture,
} from "./gpu-crowd.ts";

const LIT_UNITS = { light: 7, normal: 8, height: 9 };

export type LightParams = {
  /** Light position: floor X, Y and height Z (world px). */
  x: number;
  y: number;
  z: number;
  /** Cone direction (radians, on the floor) and half aperture (radians). */
  dir: number;
  half: number;
  /** Soft edge of the cone, 0..1 of its aperture. */
  coneSoft: number;
  range: number;
  intensity: number;
  color: [number, number, number];
  ambient: [number, number, number];
  ambientLevel: number;
  spec: number;
  shininess: number;
  /** 0 lit, 1 normals (world: R east, G north, B up), 2 height, 3 light only. */
  view: number;
};

export const DEFAULT_LIGHT: LightParams = {
  x: 200,
  y: 200,
  z: 80,
  dir: 0,
  half: (37 * Math.PI) / 180,
  coneSoft: 0.2,
  range: 560,
  intensity: 2.4,
  color: [1, 0.87, 0.65],
  ambient: [0.1, 0.11, 0.17],
  ambientLevel: 1,
  spec: 0.35,
  shininess: 40,
  view: 0,
};

const HEAD = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
const float A = ${PROJECTION_A.toFixed(10)}, B = ${PROJECTION_B.toFixed(10)};
const vec3 VIEW = vec3(0.0, B, A) / ${Math.hypot(PROJECTION_A, PROJECTION_B).toFixed(10)};
`;

/** Frame lookup and layer placement, as gpu-crowd.ts's vertex shader. */
const FIND = /* glsl */ `
uniform usampler2D uLayers;
uniform sampler2D uSide;
uniform usampler2D uClips;
uniform usampler2D uLut;
uniform sampler2D uPosTex;
uniform usampler2D uAnimTex;
uniform sampler2D uFrameLight;
uniform uint uTime;
uniform int uL;
ivec2 at(uint i) { return ivec2(int(i & ${TABLE_WIDTH - 1}u), int(i >> ${Math.log2(TABLE_WIDTH)}u)); }
struct Layer { bool ok; vec2 pos; uvec4 L; vec2 size; vec2 o; vec2 u; vec2 w; vec4 light; };
Layer findLayer(int c, int k) {
  Layer y;
  y.pos = texelFetch(uPosTex, at(uint(c)), 0).xy;
  uvec2 anim = texelFetch(uAnimTex, at(uint(c)), 0).xy;
  int elapsed = max(int(uTime - anim.x), 0);
  uvec4 clip = texelFetch(uClips, at(anim.y & 0xffffu), 0);
  float rate = unpackHalf2x16(anim.y >> 16).x;
  uint t = rate == 1.0 ? uint(elapsed) : uint(float(elapsed) * rate);
  if ((clip.y & 0x10000u) != 0u && t >= clip.z)
    t = clip.w + (t - clip.w) % (clip.z - clip.w);
  uint word = texelFetch(uLut, at(clip.x + min(t, clip.z) / (clip.y & 0xffffu)), 0).x;
  uint row = (word & 0xffffffu) + uint(k);
  y.L = texelFetch(uLayers, at(row), 0);
  y.size = vec2(float(y.L.y & 0xfffu), float((y.L.y >> 12) & 0xfffu));
  y.ok = uint(k) < (word >> 24) && y.size.x > 0.0;
  y.light = texelFetch(uFrameLight, at(row), 0);
  if ((y.L.w & 0x100u) == 0u) {
    y.o = vec2(float(int(y.L.z << 16) >> 16), float(int(y.L.z) >> 16)) * 0.0625;
    y.u = vec2(float(y.L.w & 3u), float((y.L.w >> 2) & 3u)) - 1.0;
    y.w = vec2(float((y.L.w >> 4) & 3u), float((y.L.w >> 6) & 3u)) - 1.0;
  } else {
    uint r = (y.L.w >> 12) * 2u;
    vec4 s0 = texelFetch(uSide, at(r), 0);
    vec4 s1 = texelFetch(uSide, at(r + 1u), 0);
    float cr = cos(s1.x), sr = sin(s1.x);
    y.u = vec2(cr, sr) * s1.y;
    y.w = vec2(-sr, cr) * s1.z;
    y.o = s0.xy - (y.u * s0.z + y.w * s0.w);
  }
  return y;
}
`;

/** World position and normal of a sprite pixel on its card. */
const CARD = /* glsl */ `
uniform float uElev;
// light: (pitch°, lift px, ground x, ground y); cell: the pixel in the cell; pos: the cell's top-left
vec3 cardPoint(vec4 light, vec2 pos, vec2 cell, float relief) {
  float p = radians(light.x);
  float up = light.w - light.y - cell.y;
  float d = up / (A * sin(p) + B * cos(p));
  vec3 P = vec3(pos.x + cell.x, (pos.y + light.w) / A - d * sin(p), light.y / B + d * cos(p));
  return P + relief * VIEW;
}
vec3 cardNormal(vec4 light, mat2 M, vec3 nc) {
  vec2 s = transpose(inverse(M)) * vec2(nc.x, -nc.y);
  vec3 n = normalize(vec3(s.x, -s.y, nc.z));
  float tau = uElev + (1.5707963 - uElev) * clamp(light.x / 90.0, 0.0, 1.0);
  vec3 outv = vec3(0.0, cos(tau), sin(tau));
  vec3 upv = vec3(0.0, -sin(tau), cos(tau));
  return normalize(vec3(n.x, 0.0, 0.0) + n.y * upv + n.z * outv);
}
`;

const LIGHT = /* glsl */ `
uniform vec3 uLight;
uniform vec2 uLd, uCone;
uniform float uRange, uInt, uSpec, uShin;
uniform vec3 uLC, uAmb;
uniform int uView;
float cone(vec2 P2) {
  vec2 L = uLight.xy - P2;
  float d2 = length(L);
  if (d2 >= uRange) return 0.0;
  float cosA = d2 > 1e-4 ? -dot(L, uLd) / d2 : 1.0;
  return smoothstep(uCone.x, uCone.y, cosA) * pow(1.0 - d2 / uRange, 2.0) * uInt;
}
vec3 shade(vec3 albedo, vec3 P, vec3 n) {
  vec3 L = uLight - P;
  vec3 Ln = L / max(length(L), 1e-6);
  float k = cone(P.xy);
  float ndl = max(0.0, dot(n, Ln));
  vec3 H = normalize(Ln + VIEW);
  float spec = ndl > 0.0 ? pow(max(0.0, dot(n, H)), uShin) * uSpec * k : 0.0;
  return albedo * (uAmb + uLC * ndl * k) + spec * uLC;
}
`;

const SPRITE_VS =
  HEAD +
  FIND +
  /* glsl */ `
uniform uint uPass;
uniform vec4 uCamera;
uniform vec4 uDepth;
uniform uvec2 uKey;
uniform vec2 uInvAtlas;
out vec2 vUV;
out vec2 vCell;
flat out vec2 vPos;
flat out vec4 vLight;
flat out vec4 vM;
flat out float vAlpha;
void main() {
  int c = gl_InstanceID / uL;
  int k = gl_InstanceID - c * uL;
  Layer y = findLayer(c, k);
  if (!y.ok || ((y.L.w >> 9) & 1u) != uPass) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 cell = y.o + y.u * (corner.x * y.size.x) + y.w * (corner.y * y.size.y);
  vec2 v = y.pos + cell;
  uint yq = uint(clamp((y.pos.y - uDepth.x) * uDepth.y, 0.0, 1.0) * uDepth.z);
  uint key = (yq << 8) | ((uint(c) & uKey.y) << uKey.x) | uint(k);
  gl_Position = vec4(v * uCamera.xy + uCamera.zw, 1.0 - float(key) * uDepth.w, 1.0);
  vUV = (vec2(float(y.L.x & 0xffffu), float(y.L.x >> 16)) + corner * y.size) * uInvAtlas;
  vCell = cell;
  vPos = y.pos;
  vLight = y.light;
  vM = vec4(y.u, y.w);
  vAlpha = float(y.L.y >> 24) / 255.0;
}
`;

const SPRITE_FS =
  HEAD +
  CARD +
  LIGHT +
  /* glsl */ `
uniform sampler2D uAtlas, uNormal, uHeight;
uniform uint uPass;
uniform float uReliefScale;
in vec2 vUV;
in vec2 vCell;
flat in vec2 vPos;
flat in vec4 vLight;
flat in vec4 vM;
flat in float vAlpha;
out vec4 o;
void main() {
  vec4 c = texture(uAtlas, vUV); // premultiplied
  if (uPass == 0u && c.a < 0.5) discard;
  vec3 nc = texture(uNormal, vUV).rgb * 2.0 - 1.0;
  float relief = texture(uHeight, vUV).r * 255.0 / uReliefScale;
  vec3 P = cardPoint(vLight, vPos, vCell, relief);
  vec3 n = cardNormal(vLight, mat2(vM.xy, vM.zw), nc);
  vec3 rgb;
  if (uView == 1) rgb = vec3(n.x * 0.5 + 0.5, -n.y * 0.5 + 0.5, n.z * 0.5 + 0.5) * c.a;
  else if (uView == 2) {
    float h = clamp(P.z / 64.0, 0.0, 1.0);
    rgb = vec3(0.16 + 0.84 * h, 0.31 + 0.69 * h * h, 1.0 - 0.75 * h) * c.a;
  } else rgb = shade(uView == 3 ? vec3(0.67) * c.a : c.rgb, P, n);
  o = uPass == 0u ? vec4(rgb, c.a) : vec4(rgb, c.a) * vAlpha;
}
`;

const GROUND_VS = /* glsl */ `#version 300 es
void main() {
  vec2 p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const GROUND_FS =
  HEAD +
  LIGHT +
  /* glsl */ `
uniform vec4 uScreen; // view x, y, world px per canvas px, canvas height
out vec4 o;
void main() {
  vec2 w = vec2(uScreen.x + gl_FragCoord.x * uScreen.z, uScreen.y + (uScreen.w - gl_FragCoord.y) * uScreen.z);
  vec3 P = vec3(w.x, w.y / A, 0.0);
  ivec2 tile = ivec2(floor(P.xy / 32.0));
  vec3 g = vec3(0.34, 0.37, 0.35) * (((tile.x + tile.y) & 1) == 0 ? 1.0 : 0.92);
  if (uView == 1) { o = vec4(0.5, 0.5, 1.0, 1.0); return; }
  if (uView == 2) { o = vec4(0.16, 0.31, 1.0, 1.0); return; }
  if (uView == 3) g = vec3(0.67);
  vec3 L = uLight - P;
  float lit = max(0.0, L.z / length(L)) * cone(P.xy);
  o = vec4(g * (uAmb + uLC * lit), 1.0);
}
`;

type Prog = {
  program: WebGLProgram;
  u: (name: string) => WebGLUniformLocation | null;
};

function link(gl: WebGL2RenderingContext, vs: string, fs: string): Prog {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`Program: ${gl.getProgramInfoLog(program) ?? "?"}`);
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    program,
    u: (name) => {
      if (!cache.has(name))
        cache.set(name, gl.getUniformLocation(program, name));
      return cache.get(name)!;
    },
  };
}

function imageTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  image: TexImageSource,
): WebGLTexture {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.pixelStorei(
    gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,
    gl.BROWSER_DEFAULT_WEBGL,
  );
  for (const [p, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, p, v);
  return t;
}

/** A character file with its lighting maps, on the GPU. */
export class LitCharacter {
  readonly base: GpuCharacter;
  readonly reliefScale: number;
  private textures: WebGLTexture[];

  constructor(
    stage: GpuStage,
    doc: Pick<ExtendedDocument, "pieces" | "actions" | "meta">,
    image: ImageBitmap,
    maps: { normal: ImageBitmap; height: ImageBitmap },
  ) {
    this.base = new GpuCharacter(stage, doc, image);
    this.reliefScale = doc.meta.maps?.heightScale ?? 16;
    const gl = stage.gl;
    const light = this.base.packed.frameLight;
    this.textures = [
      dataTexture(
        gl,
        LIT_UNITS.light,
        gl.RGBA32F,
        gl.RGBA,
        gl.FLOAT,
        light,
        light.length / 4,
        4,
      ),
      imageTexture(gl, LIT_UNITS.normal, maps.normal),
      imageTexture(gl, LIT_UNITS.height, maps.height),
    ];
  }

  bind(): void {
    this.base.bind();
    const gl = this.base.stage.gl;
    [LIT_UNITS.light, LIT_UNITS.normal, LIT_UNITS.height].forEach((u, i) => {
      gl.activeTexture(gl.TEXTURE0 + u);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
    });
  }
}

/** Draws lit crowds (`instances: "texture"`) on a floor, in the world projection. */
export class LitRenderer {
  readonly stage: GpuStage;
  /** The world rectangle the canvas shows (screen px). */
  view = { x: 0, y: 0, w: 1, h: 1 };
  elevation = (28 * Math.PI) / 180;
  private sprite: Prog;
  private ground: Prog;
  private vao: WebGLVertexArrayObject;

  constructor(stage: GpuStage) {
    this.stage = stage;
    const gl = stage.gl;
    this.sprite = link(gl, SPRITE_VS, SPRITE_FS);
    this.ground = link(gl, GROUND_VS, GROUND_FS);
    this.vao = gl.createVertexArray();
  }

  setView(x: number, y: number, w: number, h: number): void {
    this.view = { x, y, w, h };
    this.stage.setView(x, y, w, h);
  }

  private lightUniforms(p: Prog, L: LightParams): void {
    const gl = this.stage.gl;
    gl.uniform3f(p.u("uLight"), L.x, L.y, L.z);
    gl.uniform2f(p.u("uLd"), Math.cos(L.dir), Math.sin(L.dir));
    gl.uniform2f(
      p.u("uCone"),
      Math.cos(L.half),
      Math.cos(L.half * (1 - L.coneSoft) - 1e-4),
    );
    gl.uniform1f(p.u("uRange"), L.range);
    gl.uniform1f(p.u("uInt"), L.intensity);
    gl.uniform1f(p.u("uSpec"), L.spec);
    gl.uniform1f(p.u("uShin"), L.shininess);
    gl.uniform3f(p.u("uLC"), ...L.color);
    gl.uniform3f(
      p.u("uAmb"),
      L.ambient[0] * L.ambientLevel,
      L.ambient[1] * L.ambientLevel,
      L.ambient[2] * L.ambientLevel,
    );
    gl.uniform1i(p.u("uView"), L.view);
  }

  render(
    timeMs: number,
    character: LitCharacter,
    crowd: GpuCrowd,
    light: LightParams,
  ): void {
    const gl = this.stage.gl;
    const time = Math.floor(timeMs) >>> 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(this.vao);

    // the floor
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.ground.program);
    this.lightUniforms(this.ground, light);
    gl.uniform4f(
      this.ground.u("uScreen"),
      this.view.x,
      this.view.y,
      this.view.w / gl.drawingBufferWidth,
      gl.drawingBufferHeight,
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (crowd.count === 0) return;

    // the characters: opaque, then translucent
    const p = this.sprite;
    gl.useProgram(p.program);
    character.bind();
    crowd.bindInstances();
    for (const [name, unit] of [
      ["uLayers", UNITS.layers],
      ["uSide", UNITS.side],
      ["uClips", UNITS.clips],
      ["uLut", UNITS.lut],
      ["uPosTex", UNITS.pos],
      ["uAnimTex", UNITS.anim],
      ["uAtlas", UNITS.atlas],
      ["uFrameLight", LIT_UNITS.light],
      ["uNormal", LIT_UNITS.normal],
      ["uHeight", LIT_UNITS.height],
    ] as const)
      gl.uniform1i(p.u(name), unit);
    this.lightUniforms(p, light);
    const v = this.view;
    gl.uniform4f(
      p.u("uCamera"),
      2 / v.w,
      -2 / v.h,
      -1 - (2 * v.x) / v.w,
      1 + (2 * v.y) / v.h,
    );
    const keyBits = Math.min(24, this.stage.depthBufferBits) - 1;
    gl.uniform4f(
      p.u("uDepth"),
      v.y - 64,
      1 / (v.h + 64),
      2 ** (keyBits - 8) - 1,
      2 ** -(keyBits - 1),
    );
    const { layerBits, charBits } = depthBits(crowd.layers);
    gl.uniform2ui(p.u("uKey"), layerBits, (1 << charBits) - 1);
    gl.uniform2f(
      p.u("uInvAtlas"),
      1 / character.base.width,
      1 / character.base.height,
    );
    gl.uniform1ui(p.u("uTime"), time);
    gl.uniform1i(p.u("uL"), crowd.layers);
    gl.uniform1f(p.u("uElev"), this.elevation);
    gl.uniform1f(p.u("uReliefScale"), character.reliefScale);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const n = crowd.count * crowd.layers;
    gl.uniform1ui(p.u("uPass"), 0);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.uniform1ui(p.u("uPass"), 1);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
