// Lossless palette PNG. A character's export atlas has far fewer than 256
// colours, so it can be written as an indexed PNG (colour type 3) holding
// exactly the same pixels in much less space than the RGBA PNG a canvas
// writes. When the image has more than 256 colours there is no exact palette
// and the caller keeps the RGBA PNG.

import type { Rgba } from "./pixels.ts";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 as PNG chunks use it. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const b of bytes) crc = CRC_TABLE[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * The exact palette of an image: every distinct RGBA colour (all fully
 * transparent pixels are one colour), the translucent ones first so the
 * transparency chunk stays short, and each pixel's index. Null when there are
 * more than `max` colours.
 */
export function paletteOf(
  img: Rgba,
  max: number = 256,
): { colors: Uint32Array; indices: Uint8Array } | null {
  const n = img.width * img.height;
  const keys = new Uint32Array(n);
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    const a = img.data[i * 4 + 3];
    const key =
      a === 0
        ? 0
        : ((img.data[i * 4] << 24) |
            (img.data[i * 4 + 1] << 16) |
            (img.data[i * 4 + 2] << 8) |
            a) >>>
          0;
    keys[i] = key;
    if (!seen.has(key)) {
      seen.add(key);
      if (seen.size > max) return null;
    }
  }
  const colors = Uint32Array.from(seen).sort(
    (p, q) => Number((p & 0xff) === 0xff) - Number((q & 0xff) === 0xff),
  );
  const index = new Map<number, number>();
  colors.forEach((c, i) => index.set(c, i));
  const indices = new Uint8Array(n);
  for (let i = 0; i < n; i++) indices[i] = index.get(keys[i])!;
  return { colors, indices };
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * The image as an indexed PNG with exactly the same pixels, or null when it
 * has more than 256 colours.
 */
export async function encodeIndexedPng(img: Rgba): Promise<Uint8Array | null> {
  const palette = paletteOf(img);
  if (!palette) return null;
  const { colors, indices } = palette;
  const header = new Uint8Array(13);
  const hv = new DataView(header.buffer);
  hv.setUint32(0, img.width);
  hv.setUint32(4, img.height);
  header[8] = 8; // bit depth
  header[9] = 3; // colour type: palette
  const plte = new Uint8Array(colors.length * 3);
  let translucent = 0;
  colors.forEach((c, i) => {
    plte[i * 3] = c >>> 24;
    plte[i * 3 + 1] = (c >>> 16) & 0xff;
    plte[i * 3 + 2] = (c >>> 8) & 0xff;
    if ((c & 0xff) !== 0xff) translucent = i + 1;
  });
  const trns = Uint8Array.from(
    colors.subarray(0, translucent),
    (c) => c & 0xff,
  );
  // every row unfiltered: palette images compress best that way
  const raw = new Uint8Array((img.width + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw.set(
      indices.subarray(y * img.width, (y + 1) * img.width),
      y * (img.width + 1) + 1,
    );
  }
  const parts = [
    Uint8Array.from(SIGNATURE),
    chunk("IHDR", header),
    chunk("PLTE", plte),
    ...(translucent ? [chunk("tRNS", trns)] : []),
    chunk("IDAT", await zlibDeflate(raw)),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
