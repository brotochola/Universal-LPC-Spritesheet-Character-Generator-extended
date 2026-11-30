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

const LIT_UNITS = { light: 7, normal: 8, height: 9, hf: 10, hc: 11 };
/** Highest point a character can reach (world px), where shadow rays stop looking. */
const HF_MAX = 120;
/** Floor rows kept above and below the view in the heightfield (lying bodies, tall shadows). */
const HF_MARGIN = 48;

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
  /** Shadows cast on the floor, and on the characters (marching towards the light). */
  floorShadows: boolean;
  spriteShadows: boolean;
  /** Penumbra of the floor shadows (world px, 0 = hard). */
  soft: number;
  /** Ray bias (world px). */
  eps: number;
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
  floorShadows: true,
  spriteShadows: true,
  soft: 1,
  eps: 1.2,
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
uniform sampler2D uHF, uHC;
uniform vec2 uHFo, uHFs;
uniform float uHFmax, uEps, uSoft;
uniform int uShadows; // 1 floor, 2 characters
float decZ(vec4 t) { return (t.r * 65280.0 + t.g * 255.0) / 32.0; }
float decId(vec4 t) { return t.b * 65280.0 + t.a * 255.0 - 1.0; }
// does the 3D point P see the light? walk the floor heightfield towards it (a character
// does not shadow itself: its own texels are skipped)
bool shadowed(vec3 P, float selfId) {
  vec2 L2 = uLight.xy - P.xy;
  float d2 = length(L2);
  if (d2 < 1e-3) return false;
  vec2 u = L2 / d2;
  float dz = (uLight.z - P.z) / d2;
  float sMax = d2;
  if (dz > 0.0) sMax = min(d2, (uHFmax - P.z) / dz + 1.0);
  float s = 1.5;
  vec2 o = P.xy - uHFo;
  for (int it = 0; it < 700; it++) {
    if (s >= sMax) break;
    vec2 q = o + u * s;
    if (q.x < 0.0 || q.y < 0.0 || q.x >= uHFs.x || q.y >= uHFs.y) break;
    float zr = P.z + dz * s + uEps;
    ivec2 qi = ivec2(q), ci = qi >> 3;
    if (decZ(texelFetch(uHC, ci, 0)) <= zr) { // the whole 8x8 block is under the ray
      vec2 cb = vec2(ci * 8);
      float bx = u.x > 0.0 ? (cb.x + 8.0 - q.x) / u.x : (u.x < 0.0 ? (q.x - cb.x) / -u.x : 1e9);
      float by = u.y > 0.0 ? (cb.y + 8.0 - q.y) / u.y : (u.y < 0.0 ? (q.y - cb.y) / -u.y : 1e9);
      s += max(0.5, min(bx, by) + 0.05);
      continue;
    }
    vec4 t = texelFetch(uHF, qi, 0);
    if (decZ(t) > zr && abs(decId(t) - selfId) > 0.5) return true;
    s += 1.25;
  }
  return false;
}
float cone(vec2 P2) {
  vec2 L = uLight.xy - P2;
  float d2 = length(L);
  if (d2 >= uRange) return 0.0;
  float cosA = d2 > 1e-4 ? -dot(L, uLd) / d2 : 1.0;
  return smoothstep(uCone.x, uCone.y, cosA) * pow(1.0 - d2 / uRange, 2.0) * uInt;
}
vec3 shade(vec3 albedo, vec3 P, vec3 n, float selfId) {
  vec3 L = uLight - P;
  vec3 Ln = L / max(length(L), 1e-6);
  float k = cone(P.xy);
  float ndl = max(0.0, dot(n, Ln));
  // biased 2.5 px out of the surface along the normal, as the scene does
  if ((uShadows & 2) != 0 && k > 0.0 && ndl > 0.0 && shadowed(P + n * 2.5, selfId)) k = 0.0;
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
flat out float vId;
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
  vId = float(c);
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
flat in float vId;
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
  } else rgb = shade(uView == 3 ? vec3(0.67) * c.a : c.rgb, P, n, vId);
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
  if (lit > 0.0 && (uShadows & 1) != 0) {
    float vis = 0.0;
    if (uSoft > 0.0) { // penumbra: four shifted tests
      for (int q = 0; q < 4; q++) {
        vec2 off = vec2(q == 0 ? 1.0 : q == 1 ? -1.0 : 0.0, q == 2 ? 1.0 : q == 3 ? -1.0 : 0.0) * uSoft;
        vis += shadowed(P + vec3(off, 0.0), -2.0) ? 0.0 : 0.25;
      }
    } else vis = shadowed(P, -2.0) ? 0.0 : 1.0;
    lit *= vis;
  }
  o = vec4(g * (uAmb + uLC * lit), 1.0);
}
`;

/**
 * The floor heightfield, one texel per floor px (X, Y), RGBA8: the highest Z over it in
 * 1/32 px (RG) and the character index + 1 (BA). Every opaque texel of every layer is a
 * line from its point on the card + relief (front) to the mirrored point behind the card
 * (card − relief): the volume of a standing card. Lying cards are flat on the floor.
 */
const HF_VS =
  HEAD +
  FIND +
  CARD +
  /* glsl */ `
uniform sampler2D uAtlas, uHeight;
uniform float uReliefScale;
uniform vec2 uHFo, uHFs;
out float vZ;
flat out float vId;
void main() {
  int c = gl_InstanceID / uL;
  int k = gl_InstanceID - c * uL;
  Layer y = findLayer(c, k);
  int t = gl_VertexID >> 1, e = gl_VertexID & 1;
  int w = int(y.size.x);
  int i = w > 0 ? t % w : 0, j = w > 0 ? t / w : 0;
  ivec2 tc = ivec2(int(y.L.x & 0xffffu) + i, int(y.L.x >> 16) + j);
  if (!y.ok || j >= int(y.size.y) || texelFetch(uAtlas, tc, 0).a < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float relief = max(texelFetch(uHeight, tc, 0).r * 255.0 / uReliefScale, 0.75);
  vec2 cell = y.o + y.u * (float(i) + 0.5) + y.w * (float(j) + 0.5);
  vec3 P = cardPoint(y.light, y.pos, cell, e == 1 ? relief : -relief);
  P.y += e == 1 ? 0.75 : -0.75; // cover the floor rows between card rows
  vZ = P.z;
  vId = float(c);
  vec2 q = (P.xy - uHFo) / uHFs * 2.0 - 1.0;
  gl_Position = vec4(q, 0.0, 1.0);
}
`;

const HF_FS =
  HEAD +
  /* glsl */ `
in float vZ;
flat in float vId;
out vec4 o;
void main() {
  float Z = clamp(vZ, 0.0, 2047.0);
  if (Z < 0.5) discard; // flat on the floor: hides nothing
  gl_FragDepth = 1.0 - Z / 2048.0;
  float zq = floor(Z * 32.0 + 0.5), id = vId + 1.0;
  o = vec4(floor(zq / 256.0), mod(zq, 256.0), floor(id / 256.0), mod(id, 256.0)) / 255.0;
}
`;

/** The highest texel of each 8x8 block of the heightfield. */
const COARSE_FS =
  HEAD +
  /* glsl */ `
uniform sampler2D uHF;
uniform vec2 uHFs;
out vec4 o;
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float m = 0.0;
  for (int dy = 0; dy < 8; dy++) for (int dx = 0; dx < 8; dx++) {
    ivec2 p = c * 8 + ivec2(dx, dy);
    if (p.x >= int(uHFs.x) || p.y >= int(uHFs.y)) continue;
    vec4 t = texelFetch(uHF, p, 0);
    m = max(m, (t.r * 65280.0 + t.g * 255.0) / 32.0);
  }
  float zq = clamp(floor(m * 32.0 + 1.0), 0.0, 65535.0);
  o = vec4(floor(zq / 256.0), mod(zq, 256.0), 0.0, 0.0) / 255.0;
}
`;

type Target = {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  rb: WebGLRenderbuffer | null;
  w: number;
  h: number;
};

function target(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  depth: boolean,
): Target {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  for (const [p, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, p, v);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    tex,
    0,
  );
  let rb: WebGLRenderbuffer | null = null;
  if (depth) {
    rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      rb,
    );
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, tex, rb, w, h };
}

function freeTarget(gl: WebGL2RenderingContext, t: Target | null): void {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
  if (t.rb) gl.deleteRenderbuffer(t.rb);
}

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
  /** Texels of the largest piece: vertices per layer in the heightfield pass (× 2). */
  readonly maxPieceArea: number;
  private textures: WebGLTexture[];

  constructor(
    stage: GpuStage,
    doc: Pick<ExtendedDocument, "pieces" | "actions" | "meta">,
    image: ImageBitmap,
    maps: { normal: ImageBitmap; height: ImageBitmap },
  ) {
    this.base = new GpuCharacter(stage, doc, image);
    this.reliefScale = doc.meta.maps?.heightScale ?? 16;
    this.maxPieceArea = Math.max(
      1,
      ...Object.values(doc.pieces).map((p) => p.rect[2] * p.rect[3]),
    );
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
  private hf: Prog;
  private coarse: Prog;
  private vao: WebGLVertexArrayObject;
  private hfTarget: Target | null = null;
  private hcTarget: Target | null = null;

  constructor(stage: GpuStage) {
    this.stage = stage;
    const gl = stage.gl;
    this.sprite = link(gl, SPRITE_VS, SPRITE_FS);
    this.ground = link(gl, GROUND_VS, GROUND_FS);
    this.hf = link(gl, HF_VS, HF_FS);
    this.coarse = link(gl, GROUND_VS, COARSE_FS);
    this.vao = gl.createVertexArray();
  }

  /** The heightfield's floor rectangle: origin (X, Y) and size, from the view. */
  private hfRect(): { x: number; y: number; w: number; h: number } {
    const v = this.view;
    const A = PROJECTION_A;
    return {
      x: Math.floor(v.x),
      y: Math.floor(v.y / A) - HF_MARGIN,
      w: Math.ceil(v.w),
      h: Math.ceil(v.h / A) + 2 * HF_MARGIN,
    };
  }

  /** Builds the floor heightfield and its 8x8 maxima from the crowd at `time`. */
  private buildHeightfield(
    time: number,
    character: LitCharacter,
    crowd: GpuCrowd,
  ): void {
    const gl = this.stage.gl;
    const r = this.hfRect();
    if (!this.hfTarget || this.hfTarget.w !== r.w || this.hfTarget.h !== r.h) {
      freeTarget(gl, this.hfTarget);
      freeTarget(gl, this.hcTarget);
      this.hfTarget = target(gl, r.w, r.h, true);
      this.hcTarget = target(gl, (r.w >> 3) + 1, (r.h >> 3) + 1, false);
    }
    const hf = this.hfTarget;
    const hc = this.hcTarget!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, hf.fb);
    gl.viewport(0, 0, hf.w, hf.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    const p = this.hf;
    gl.useProgram(p.program);
    this.tableUniforms(p, time, character, crowd);
    gl.uniform2f(p.u("uHFo"), r.x, r.y);
    gl.uniform2f(p.u("uHFs"), r.w, r.h);
    gl.drawArraysInstanced(
      gl.LINES,
      0,
      2 * character.maxPieceArea,
      crowd.count * crowd.layers,
    );
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, hc.fb);
    gl.viewport(0, 0, hc.w, hc.h);
    gl.useProgram(this.coarse.program);
    gl.activeTexture(gl.TEXTURE0 + LIT_UNITS.hf);
    gl.bindTexture(gl.TEXTURE_2D, hf.tex);
    gl.uniform1i(this.coarse.u("uHF"), LIT_UNITS.hf);
    gl.uniform2f(this.coarse.u("uHFs"), r.w, r.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The tables, the clock and the maps, for the programs that place layers. */
  private tableUniforms(
    p: Prog,
    time: number,
    character: LitCharacter,
    crowd: GpuCrowd,
  ): void {
    const gl = this.stage.gl;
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
    gl.uniform1ui(p.u("uTime"), time);
    gl.uniform1i(p.u("uL"), crowd.layers);
    gl.uniform1f(p.u("uElev"), this.elevation);
    gl.uniform1f(p.u("uReliefScale"), character.reliefScale);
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
    const r = this.hfRect();
    gl.uniform1i(p.u("uHF"), LIT_UNITS.hf);
    gl.uniform1i(p.u("uHC"), LIT_UNITS.hc);
    gl.uniform2f(p.u("uHFo"), r.x, r.y);
    gl.uniform2f(p.u("uHFs"), r.w, r.h);
    gl.uniform1f(p.u("uHFmax"), HF_MAX);
    gl.uniform1f(p.u("uEps"), L.eps);
    gl.uniform1f(p.u("uSoft"), L.soft);
    gl.uniform1i(
      p.u("uShadows"),
      (L.floorShadows && this.hfTarget ? 1 : 0) |
        (L.spriteShadows && this.hfTarget ? 2 : 0),
    );
  }

  render(
    timeMs: number,
    character: LitCharacter,
    crowd: GpuCrowd,
    light: LightParams,
  ): void {
    const gl = this.stage.gl;
    const time = Math.floor(timeMs) >>> 0;
    gl.bindVertexArray(this.vao);
    character.bind();
    crowd.bindInstances();
    const shadows =
      crowd.count > 0 && (light.floorShadows || light.spriteShadows);
    if (shadows) this.buildHeightfield(time, character, crowd);
    gl.activeTexture(gl.TEXTURE0 + LIT_UNITS.hf);
    gl.bindTexture(gl.TEXTURE_2D, shadows ? this.hfTarget!.tex : null);
    gl.activeTexture(gl.TEXTURE0 + LIT_UNITS.hc);
    gl.bindTexture(gl.TEXTURE_2D, shadows ? this.hcTarget!.tex : null);
    const lit = { ...light, floorShadows: shadows && light.floorShadows };
    lit.spriteShadows = shadows && light.spriteShadows;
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
    this.lightUniforms(this.ground, lit);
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
    this.tableUniforms(p, time, character, crowd);
    this.lightUniforms(p, lit);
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
