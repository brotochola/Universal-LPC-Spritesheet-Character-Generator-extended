// Normal and height maps for 2D lighting, from a sprite's colours and silhouette.
//
// A port of brotochola's normal map generator
// (https://github.com/brotochola/normal_map_generator), whose algorithms are based
// on Laigter by Pablo Ivan Fonovich (azagaya, https://github.com/azagaya/laigter),
// GPL-3.0. Both, like this repository, are distributed under the GPL 3.0.
//
// The height is the sum of two reliefs:
//   - emboss: the luminance (x 10 / 255, as Laigter) blurred, scaled by `depth`;
//   - bevel: from the silhouette (alpha 0 is outside): the distance to the edge,
//     clamped to `bevelDistance` px, through a round (or linear) profile, blurred,
//     scaled by `bevelDepth`.
// The normal map is the gradient of that height (central differences, one-sided at
// the image edges), encoded as RGB = normal * 0.5 + 0.5; the height map is the same
// height stretched to 0..255. Both keep the source's alpha. Transparent pixels take
// the mean luminance of the opaque ones, so the silhouette makes no false slope:
// the bevel draws the edge. Non-tileable only (sprites).

export type Rgba = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

export type NormalMapOptions = {
  /** Emboss strength (the generator's "Profundidad", 0-2000). */
  depth: number;
  /** Emboss blur radius in px (sigma = radius / 3). */
  blur: number;
  invertX: boolean;
  invertY: boolean;
  /** How far in from the silhouette the bevel rises, px (1-128). */
  bevelDistance: number;
  /** Bevel strength (0-400). */
  bevelDepth: number;
  /** Bevel blur radius in px. */
  bevelBlur: number;
  /** Round profile (true) or straight slope. */
  bevelSoft: boolean;
};

/** The generator's own defaults. */
export const NORMAL_MAP_DEFAULTS: NormalMapOptions = {
  depth: 400,
  blur: 5,
  invertX: false,
  invertY: false,
  bevelDistance: 10,
  bevelDepth: 50,
  bevelBlur: 6,
  bevelSoft: true,
};

/** Separable gaussian, edges replicated. */
export function gaussBlur(
  src: Float32Array,
  w: number,
  h: number,
  sigma: number,
): Float32Array {
  if (sigma <= 0) return src;
  const r = Math.max(1, Math.ceil(sigma * 3));
  const k = new Float32Array(2 * r + 1);
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
    sum += k[i + r];
  }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i < 0 ? 0 : x + i >= w ? w - 1 : x + i;
        a += src[row + xx] * k[i + r];
      }
      tmp[row + x] = a;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i < 0 ? 0 : y + i >= h ? h - 1 : y + i;
        a += tmp[yy * w + x] * k[i + r];
      }
      out[y * w + x] = a;
    }
  }
  return out;
}

/** 1D distance transform over squared distances (Felzenszwalb & Huttenlocher). */
function dt1d(
  f: Float64Array,
  n: number,
  d: Float64Array,
  v: Int32Array,
  z: Float64Array,
): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/** Euclidean distance (px) of every pixel to the nearest source pixel. */
export function distanceTransform(
  w: number,
  h: number,
  isSource: Uint8Array,
): Float32Array {
  const INF = 1e20;
  const g = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = isSource[i] ? 0 : INF;
  const m = Math.max(w, h);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = g[y * w + x];
    dt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) g[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = g[y * w + x];
    dt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) g[y * w + x] = d[x];
  }
  for (let i = 0; i < g.length; i++) g[i] = Math.sqrt(g[i]);
  return g;
}

/** Central-difference gradient of `g`, times `k`, added into gx / gy. */
function addGradient(
  g: Float32Array,
  w: number,
  h: number,
  k: number,
  gx: Float32Array,
  gy: Float32Array,
): void {
  if (!k) return;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let dx: number;
      let dy: number;
      if (w < 3) dx = 0;
      else if (x === 0) dx = -3 * g[i] + 4 * g[i + 1] - g[i + 2];
      else if (x === w - 1) dx = 3 * g[i] - 4 * g[i - 1] + g[i - 2];
      else dx = g[i + 1] - g[i - 1];
      if (h < 3) dy = 0;
      else if (y === 0) dy = -3 * g[i] + 4 * g[i + w] - g[i + 2 * w];
      else if (y === h - 1) dy = 3 * g[i] - 4 * g[i - w] + g[i - 2 * w];
      else dy = g[i + w] - g[i - w];
      gx[i] += dx * k;
      gy[i] += dy * k;
    }
  }
}

/** The bevel's height: 0 on the silhouette's edge, 1 `distance` px inside. */
function bevelHeight(img: Rgba, o: NormalMapOptions): Float32Array | null {
  const { width: w, height: h, data } = img;
  const flag = new Uint8Array(w * h);
  let any = false;
  for (let i = 0; i < flag.length; i++) {
    if (data[i * 4 + 3] === 0) {
      flag[i] = 1;
      any = true;
    }
  }
  if (!any) return null; // no transparency: no silhouette, no bevel
  // the image's border counts as an edge too (as Laigter)
  for (let x = 0; x < w; x++) flag[x] = flag[(h - 1) * w + x] = 1;
  for (let y = 0; y < h; y++) flag[y * w] = flag[y * w + w - 1] = 1;
  const dist = distanceTransform(w, h, flag);
  const D = Math.max(1, o.bevelDistance);
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) {
    const s = Math.min(dist[i] / D, 1);
    out[i] = o.bevelSoft ? Math.sqrt(1 - (s - 1) * (s - 1)) : s;
  }
  return gaussBlur(out, w, h, o.bevelBlur / 3);
}

/** The normal map and the height map of an RGBA image. */
export function normalAndHeightMaps(
  img: Rgba,
  options: Partial<NormalMapOptions> = {},
): { normal: Rgba; height: Rgba } {
  const o = { ...NORMAL_MAP_DEFAULTS, ...options };
  const { width: w, height: h, data } = img;
  const n = w * h;
  // luminance; transparent pixels take the mean of the opaque ones
  const lum = new Float32Array(n);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    lum[i] =
      0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    if (data[i * 4 + 3] > 0) {
      sum += lum[i];
      count++;
    }
  }
  const fill = count ? sum / count : 0;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gray[i] = ((data[i * 4 + 3] === 0 ? fill : lum[i]) * 10) / 255;
  }
  const emboss = gaussBlur(gray, w, h, o.blur / 3);
  const bevel = bevelHeight(img, o);
  const embossK = o.depth / 100;
  const bevelK = (o.bevelDepth / 100) * Math.max(1, o.bevelDistance);

  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  addGradient(emboss, w, h, embossK, gx, gy);
  if (bevel) addGradient(bevel, w, h, bevelK, gx, gy);

  const normal = { width: w, height: h, data: new Uint8ClampedArray(n * 4) };
  const sx = o.invertX ? -1 : 1;
  const sy = o.invertY ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const nx = -gx[i] * sx;
    const ny = gy[i] * sy;
    const len = Math.hypot(nx, ny, 1);
    const p = i * 4;
    normal.data[p] = ((nx / len) * 0.5 + 0.5) * 255;
    normal.data[p + 1] = ((ny / len) * 0.5 + 0.5) * 255;
    normal.data[p + 2] = ((1 / len) * 0.5 + 0.5) * 255;
    normal.data[p + 3] = data[p + 3];
  }

  // the height whose gradient the normals are, stretched to 0..255 over the
  // opaque pixels
  const relief = new Float32Array(n);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < n; i++) {
    relief[i] = embossK * emboss[i] + (bevel ? bevelK * bevel[i] : 0);
    if (data[i * 4 + 3] > 0) {
      if (relief[i] < lo) lo = relief[i];
      if (relief[i] > hi) hi = relief[i];
    }
  }
  const scale = hi > lo ? 255 / (hi - lo) : 0;
  const height = { width: w, height: h, data: new Uint8ClampedArray(n * 4) };
  for (let i = 0; i < n; i++) {
    const v = scale ? (relief[i] - lo) * scale : 128;
    const p = i * 4;
    height.data[p] = height.data[p + 1] = height.data[p + 2] = v;
    height.data[p + 3] = data[p + 3];
  }
  return { normal, height };
}
