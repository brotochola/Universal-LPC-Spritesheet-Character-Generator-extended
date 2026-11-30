// Relief of a sprite for 2.5D lighting: a card-space normal and how far each pixel
// bulges out of its card. A TypeScript port of the "relieve" mode of the "Luz 2.5D"
// scene (its `processRelieve`, `inflado` shape):
//
// - inflate: every opaque pixel gets the depth of a round part whose radius is the
//   local thickness of the silhouette (distance to its edge, max-filtered nearby), so
//   arms become cylinders and heads domes; the normal is the slope of that depth plus
//   the detail of the painted shading (a high-pass of the luminance);
// - shape from shading: the light the artist painted is estimated by least squares
//   (brightness ≈ v·N + c), and each normal is turned towards the angle with that
//   light that explains its brightness.
//
// Pure (no DOM), so Node specs can test it. See tools/extended/README.md ("Lighting maps").

import type { Rgba } from "./pixels.ts";

/** The world projection shared with the "Luz 2.5D" scene: screen_x = X, screen_y = A·Y − B·Z. */
export const PROJECTION_A = 0.7364193217154872;
export const PROJECTION_B = 0.7516549042792687;
/** Relief bytes are px × this (8 bits: up to 15.9 px, 1/16 px steps). */
export const RELIEF_SCALE = 16;

export type ReliefProfile = {
  /** Camera elevation (degrees) a standing card's normals are seen from. */
  elevation: number;
  /** Radius (px) of the max filter that gives a part its thickness. */
  neighbour: number;
  /** Largest part radius (px). */
  maxRadius: number;
  /** How round the parts are (depth = roundness × radius at the middle). */
  roundness: number;
  /** Weight of the painted detail in the normals. */
  detail: number;
  /** Weight of the shape from shading (0 = off). */
  sfs: number;
  /** Close gaps up to this many px before inflating (0 = off). */
  close: number;
  /** Blur sigma of the depth. */
  smooth: number;
};

/** The scene's `personaje` and `prop` profiles. */
export const RELIEF_PROFILES = {
  character: {
    elevation: 28,
    neighbour: 5,
    maxRadius: 9,
    roundness: 1,
    detail: 0.5,
    sfs: 0.3,
    close: 0,
    smooth: 1,
  },
  prop: {
    elevation: 35,
    neighbour: 14,
    maxRadius: 22,
    roundness: 0.9,
    detail: 0.15,
    sfs: 0.85,
    close: 1,
    smooth: 1.4,
  },
} as const satisfies Record<string, ReliefProfile>;

export type Relief = {
  width: number;
  height: number;
  /** Card-space normal, 3 floats per pixel: x right, y up the sprite, z out towards the camera. */
  normal: Float32Array;
  /** Bulge out of the card along the camera ray, px. */
  depth: Float32Array;
  /** 1 where the pixel has a value (alpha > 0). */
  valid: Uint8Array;
};

function gauss1d(sigma: number): { r: number; k: number[] } {
  const r = Math.ceil(4 * sigma);
  const k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp((-i * i) / (2 * sigma * sigma));
    k.push(v);
    sum += v;
  }
  return { r, k: k.map((v) => v / sum) };
}

/** Separable gaussian blur with mirrored edges. */
export function blur(
  src: Float32Array,
  w: number,
  h: number,
  sigma: number,
): Float32Array {
  const { r, k } = gauss1d(sigma);
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const refl = (i: number, n: number): number => {
    while (i < 0 || i >= n) i = i < 0 ? -i - 1 : 2 * n - i - 1;
    return i;
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let t = -r; t <= r; t++) s += k[t + r] * src[j * w + refl(i + t, w)];
      tmp[j * w + i] = s;
    }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let t = -r; t <= r; t++) s += k[t + r] * tmp[refl(j + t, h) * w + i];
      out[j * w + i] = s;
    }
  return out;
}

function erode(m: Uint8Array, w: number, h: number, it: number): Uint8Array {
  let a = m;
  for (let n = 0; n < it; n++) {
    const b = new Uint8Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const q = j * w + i;
        b[q] =
          a[q] &&
          i > 0 &&
          a[q - 1] &&
          i < w - 1 &&
          a[q + 1] &&
          j > 0 &&
          a[q - w] &&
          j < h - 1 &&
          a[q + w]
            ? 1
            : 0;
      }
    a = b;
  }
  return a;
}

function maxFilter(
  src: Float32Array,
  w: number,
  h: number,
  r: number,
): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let m = 0;
      for (let t = Math.max(0, i - r); t <= Math.min(w - 1, i + r); t++)
        m = Math.max(m, src[j * w + t]);
      tmp[j * w + i] = m;
    }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      let m = 0;
      for (let t = Math.max(0, j - r); t <= Math.min(h - 1, j + r); t++)
        m = Math.max(m, tmp[t * w + i]);
      out[j * w + i] = m;
    }
  return out;
}

const dilate = (m: Uint8Array, w: number, h: number, r: number): Uint8Array =>
  Uint8Array.from(maxFilter(Float32Array.from(m), w, h, r), (v) =>
    v > 0 ? 1 : 0,
  );

const erodeBy = (m: Uint8Array, w: number, h: number, r: number): Uint8Array =>
  Uint8Array.from(
    dilate(
      Uint8Array.from(m, (v) => (v ? 0 : 1)),
      w,
      h,
      r,
    ),
    (v) => (v ? 0 : 1),
  );

function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = Uint8Array.from(m);
  const seen = new Uint8Array(w * h);
  const st: number[] = [];
  for (let i = 0; i < w; i++) st.push(i, (h - 1) * w + i);
  for (let j = 0; j < h; j++) st.push(j * w, j * w + w - 1);
  while (st.length) {
    const q = st.pop()!;
    if (seen[q] || m[q]) continue;
    seen[q] = 1;
    const i = q % w;
    const j = (q / w) | 0;
    if (i > 0) st.push(q - 1);
    if (i < w - 1) st.push(q + 1);
    if (j > 0) st.push(q - w);
    if (j < h - 1) st.push(q + w);
  }
  for (let q = 0; q < w * h; q++) if (!m[q] && !seen[q]) out[q] = 1;
  return out;
}

/** Exact euclidean distance to the nearest pixel outside `mask` (Felzenszwalb). */
export function edt(mask: Uint8Array, w: number, h: number): Float64Array {
  const INF = 1e20;
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const g = new Float64Array(w * h);
  for (let q = 0; q < w * h; q++) g[q] = mask[q] ? INF : 0;
  const pass = (
    len: number,
    get: (q: number) => number,
    set: (q: number, d: number) => void,
  ): void => {
    for (let q = 0; q < len; q++) f[q] = get(q);
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      set(q, (q - v[k]) * (q - v[k]) + f[v[k]]);
    }
  };
  for (let x = 0; x < w; x++)
    pass(
      h,
      (y) => g[y * w + x],
      (y, d) => (g[y * w + x] = d),
    );
  for (let y = 0; y < h; y++)
    pass(
      w,
      (x) => g[y * w + x],
      (x, d) => (g[y * w + x] = d),
    );
  for (let q = 0; q < w * h; q++) g[q] = Math.sqrt(g[q]);
  return g;
}

/** Normals of the painted detail: the gradient of a high-pass of the luminance. */
function detailNormals(
  rgba: Uint8ClampedArray,
  alpha: Uint8Array,
  w: number,
  h: number,
  strength: number,
): { gx: Float32Array; gy: Float32Array } {
  const n = w * h;
  const lum = new Float32Array(n);
  const al = new Float32Array(n);
  for (let q = 0; q < n; q++)
    if (alpha[q]) {
      lum[q] =
        (0.299 * rgba[q * 4] +
          0.587 * rgba[q * 4 + 1] +
          0.114 * rgba[q * 4 + 2]) /
        255;
      al[q] = 1;
    }
  const bl = blur(lum, w, h, 1.6);
  const wt = blur(al, w, h, 1.6);
  const inner = erode(alpha, w, h, 2);
  const raw = new Float32Array(n);
  for (let q = 0; q < n; q++)
    raw[q] = inner[q] ? lum[q] - bl[q] / (wt[q] + 1e-6) : 0;
  const hp = blur(raw, w, h, 0.5);
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const at = (i: number, j: number): number =>
    hp[Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const sx =
        at(i + 1, j - 1) +
        2 * at(i + 1, j) +
        at(i + 1, j + 1) -
        (at(i - 1, j - 1) + 2 * at(i - 1, j) + at(i - 1, j + 1));
      const sy =
        at(i - 1, j + 1) +
        2 * at(i, j + 1) +
        at(i + 1, j + 1) -
        (at(i - 1, j - 1) + 2 * at(i, j - 1) + at(i + 1, j - 1));
      gx[j * w + i] = (-sx / 8) * strength;
      gy[j * w + i] = (-sy / 8) * strength;
    }
  return { gx, gy };
}

/** For every pixel, the nearest pixel where `valid` is set (-1 when none), by BFS. */
export function nearestFill(
  valid: Uint8Array,
  w: number,
  h: number,
): Int32Array {
  const src = new Int32Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;
  for (let k = 0; k < w * h; k++)
    if (valid[k]) {
      src[k] = k;
      queue[tail++] = k;
    }
  const steps = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
  ];
  while (head < tail) {
    const k = queue[head++];
    const i = k % w;
    const j = (k / w) | 0;
    for (const [di, dj] of steps) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
      const nk = nj * w + ni;
      if (src[nk] < 0) {
        src[nk] = src[k];
        queue[tail++] = nk;
      }
    }
  }
  return src;
}

/** Small linear system by gaussian elimination (null when singular). */
function solve(M: number[][], v: number[]): number[] | null {
  const n = v.length;
  const a = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    if (Math.abs(a[c][c]) < 1e-9) return null;
    for (let r = 0; r < n; r++)
      if (r !== c) {
        const f = a[r][c] / a[c][c];
        for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k];
      }
  }
  return a.map((r, i) => r[n] / r[i]);
}

const clamp = (x: number, a: number, b: number): number =>
  x < a ? a : x > b ? b : x;

/**
 * The relief of one sprite (a whole character frame, or a prop). Pixels with alpha below
 * `alphaMin` take the values of the nearest opaque one.
 */
export function relief(
  img: Rgba,
  profile: ReliefProfile = RELIEF_PROFILES.character,
  alphaMin = 100,
): Relief {
  const { width: w, height: h, data: rgba } = img;
  const n = w * h;
  const normal = new Float32Array(n * 3);
  const depth = new Float32Array(n);
  const valid = new Uint8Array(n);
  const alpha = new Uint8Array(n);
  let any = false;
  for (let q = 0; q < n; q++) {
    const a = rgba[q * 4 + 3];
    if (a) valid[q] = 1;
    if (a >= alphaMin) {
      alpha[q] = 1;
      any = true;
    }
  }
  if (!any) {
    for (let q = 0; q < n; q++) if (valid[q]) normal[q * 3 + 2] = 1;
    return { width: w, height: h, normal, depth, valid };
  }
  const P = profile;
  const e = (P.elevation * Math.PI) / 180;
  const ce = Math.cos(e);
  const se = Math.sin(e);
  const A = PROJECTION_A;
  const B = PROJECTION_B;
  // world normals while estimating (X east, Y south, Z up), as the scene does
  const NX = new Float32Array(n);
  const NY = new Float32Array(n);
  const NZ = new Float32Array(n);
  const det = detailNormals(rgba, alpha, w, h, P.detail);

  // ---- inflate: each part rounded by its thickness
  const m =
    P.close > 0
      ? fillHoles(erodeBy(dilate(alpha, w, h, P.close), w, h, P.close), w, h)
      : alpha;
  const d = edt(m, w, h);
  const T = maxFilter(Float32Array.from(d), w, h, P.neighbour);
  const D = new Float32Array(n);
  const al = new Float32Array(n);
  for (let q = 0; q < n; q++) {
    if (!m[q]) continue;
    const t = Math.min(Math.max(T[q], 1), P.maxRadius);
    const x = Math.min(d[q], t) / t;
    D[q] = P.roundness * t * Math.sqrt(Math.max(0, 1 - (1 - x) * (1 - x)));
    al[q] = 1;
  }
  const Db = blur(D, w, h, P.smooth);
  const Wb = blur(al, w, h, P.smooth);
  for (let q = 0; q < n; q++) D[q] = m[q] ? Db[q] / Math.max(Wb[q], 1e-3) : 0;
  const Dat = (i: number, j: number, q0: number): number =>
    i < 0 || j < 0 || i >= w || j >= h || !m[j * w + i] ? D[q0] : D[j * w + i];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const q = j * w + i;
      if (!alpha[q]) continue;
      const gx = (Dat(i + 1, j, q) - Dat(i - 1, j, q)) * 0.5;
      const gy = (Dat(i, j + 1, q) - Dat(i, j - 1, q)) * 0.5;
      let sx = -gx + det.gx[q];
      let sy = -gy + det.gy[q];
      let sz = 1;
      const l = Math.hypot(sx, sy, sz);
      sx /= l;
      sy /= l;
      sz /= l;
      NX[q] = sx; // screen (right, down, out) -> world
      NY[q] = sy * se + sz * ce;
      NZ[q] = -sy * ce + sz * se;
    }

  // ---- shape from the painted shading
  if (P.sfs > 0) {
    const I = new Float32Array(n);
    for (let q = 0; q < n; q++)
      if (alpha[q])
        I[q] = Math.max(rgba[q * 4], rgba[q * 4 + 1], rgba[q * 4 + 2]) / 255;
    const Is = new Float32Array(n);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const q = j * w + i;
        if (!alpha[q]) continue;
        let s = 0;
        let c = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const a = i + di;
            const b = j + dj;
            if (a < 0 || b < 0 || a >= w || b >= h) continue;
            const k = b * w + a;
            if (alpha[k] && Math.abs(I[k] - I[q]) < 0.1) {
              s += I[k];
              c++;
            }
          }
        Is[q] = s / c;
      }
    const inner = erode(alpha, w, h, 1);
    const M = [0, 1, 2, 3].map(() => [0, 0, 0, 0]);
    const rhs = [0, 0, 0, 0];
    for (let q = 0; q < n; q++) {
      if (!inner[q] || Is[q] < 0.08) continue;
      const F = [NX[q], NY[q], NZ[q], 1];
      for (let a = 0; a < 4; a++) {
        rhs[a] += F[a] * Is[q];
        for (let b = 0; b < 4; b++) M[a][b] += F[a] * F[b];
      }
    }
    for (let a = 0; a < 4; a++) M[a][a] += 1e-3;
    const sol = solve(M, rhs);
    const k = sol ? Math.hypot(sol[0], sol[1], sol[2]) : 0;
    if (sol && k > 0.05) {
      const L = [sol[0] / k, sol[1] / k, sol[2] / k];
      for (let q = 0; q < n; q++) {
        if (!alpha[q] || !inner[q] || Is[q] < 0.08) continue;
        const ct = clamp((Is[q] - sol[3]) / k, -0.98, 0.98);
        const nd = NX[q] * L[0] + NY[q] * L[1] + NZ[q] * L[2];
        let ux = NX[q] - nd * L[0];
        let uy = NY[q] - nd * L[1];
        let uz = NZ[q] - nd * L[2];
        const ul = Math.hypot(ux, uy, uz);
        if (ul < 1e-4) continue;
        ux /= ul;
        uy /= ul;
        uz /= ul;
        const st = Math.sqrt(1 - ct * ct);
        const sx = ct * L[0] + st * ux;
        const sy = ct * L[1] + st * uy;
        const sz = ct * L[2] + st * uz;
        if (sy * B + sz * A < 0.05) continue; // it must still face the camera
        const nx = NX[q] + (sx - NX[q]) * P.sfs;
        const ny = NY[q] + (sy - NY[q]) * P.sfs;
        const nz = NZ[q] + (sz - NZ[q]) * P.sfs;
        const l = Math.hypot(nx, ny, nz);
        NX[q] = nx / l;
        NY[q] = ny / l;
        NZ[q] = nz / l;
      }
    }
  }

  // ---- world back to card space (the inverse of the standing card's tilt), soft
  //      pixels copy the nearest opaque one
  const src = nearestFill(alpha, w, h);
  for (let q = 0; q < n; q++) {
    if (!valid[q]) continue;
    const s = alpha[q] ? q : src[q];
    if (s < 0) continue;
    normal[q * 3] = NX[s];
    normal[q * 3 + 1] = -se * NY[s] + ce * NZ[s];
    normal[q * 3 + 2] = ce * NY[s] + se * NZ[s];
    depth[q] = D[s];
  }
  return { width: w, height: h, normal, depth, valid };
}

/** 0..255 for a component in -1..+1. */
export const encodeUnit = (v: number): number =>
  Math.round((clamp(v, -1, 1) * 0.5 + 0.5) * 255);
export const decodeUnit = (b: number): number => (b / 255) * 2 - 1;

/** A relief byte for `px` of depth. */
export const encodeRelief = (px: number): number =>
  Math.round(clamp(px * RELIEF_SCALE, 0, 255));
