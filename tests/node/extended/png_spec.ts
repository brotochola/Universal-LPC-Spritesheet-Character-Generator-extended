import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import {
  crc32,
  encodeIndexedPng,
  paletteOf,
} from "../../../sources/extended/png.ts";
import { makeRgba, type Rgba } from "../../../sources/extended/pixels.ts";

function setPx(img: Rgba, x: number, y: number, rgba: number[]): void {
  img.data.set(rgba, (y * img.width + x) * 4);
}

/** Chunks of a PNG, checking the signature and every CRC on the way. */
function chunks(png: Uint8Array): Map<string, Uint8Array> {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out = new Map<string, Uint8Array>();
  let at = 8;
  while (at < png.length) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + len);
    assert.equal(
      view.getUint32(at + 8 + len),
      crc32(png.subarray(at + 4, at + 8 + len)),
      type,
    );
    out.set(type, data);
    at += 12 + len;
  }
  return out;
}

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test("paletteOf: exact colours, translucent first, one transparent colour", () => {
  const img = makeRgba(3, 2);
  setPx(img, 0, 0, [255, 0, 0, 255]);
  setPx(img, 1, 0, [255, 0, 0, 255]);
  setPx(img, 2, 0, [0, 0, 255, 128]);
  setPx(img, 0, 1, [9, 9, 9, 0]); // transparent with colour: same as plain transparent
  const pal = paletteOf(img)!;
  assert.equal(pal.colors.length, 3); // transparent, half blue, red
  assert.ok((pal.colors[pal.colors.length - 1] & 0xff) === 0xff, "opaque last");
  assert.equal(pal.indices[0], pal.indices[1]);
  assert.equal(pal.indices[3], pal.indices[4]);
  // more colours than allowed: no palette
  const many = makeRgba(17, 17);
  for (let i = 0; i < 17 * 17; i++)
    many.data.set([i & 0xff, i >> 8, 7, 255], i * 4);
  assert.equal(paletteOf(many), null);
  assert.ok(paletteOf(many, 300));
});

test("encodeIndexedPng writes the same pixels, smaller than RGBA", async () => {
  const img = makeRgba(64, 40);
  for (let y = 0; y < 40; y++) {
    for (let x = 10; x < 50; x++) {
      setPx(img, x, y, x < 30 ? [200, 150, 120, 255] : [20, 30, 160, 255]);
    }
  }
  setPx(img, 5, 5, [255, 255, 255, 100]); // a translucent pixel
  const png = (await encodeIndexedPng(img))!;
  const parts = chunks(png);
  const ihdr = new DataView(
    parts.get("IHDR")!.buffer,
    parts.get("IHDR")!.byteOffset,
  );
  assert.equal(ihdr.getUint32(0), 64);
  assert.equal(ihdr.getUint32(4), 40);
  assert.deepEqual([...parts.get("IHDR")!.subarray(8)], [8, 3, 0, 0, 0]);
  assert.ok(parts.has("IEND"));
  const plte = parts.get("PLTE")!;
  const trns = parts.get("tRNS")!;
  assert.equal(plte.length, 4 * 3); // transparent, translucent white, two opaque
  assert.equal(trns.length, 2); // only the translucent entries carry alpha
  // decode back: every row unfiltered, indices into the palette
  const raw = zlib.inflateSync(parts.get("IDAT")!);
  assert.equal(raw.length, 65 * 40);
  for (let y = 0; y < 40; y++) {
    assert.equal(raw[y * 65], 0, "filter none");
    for (let x = 0; x < 64; x++) {
      const i: number = raw[y * 65 + 1 + x];
      const a: number = i < trns.length ? trns[i] : 255;
      const want = img.data.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4);
      if (want[3] === 0) {
        assert.equal(a, 0);
        continue;
      }
      assert.deepEqual(
        [plte[i * 3], plte[i * 3 + 1], plte[i * 3 + 2], a],
        [...want],
      );
    }
  }
  assert.ok(png.length < (64 * 40 * 4) / 4, "well under a raw RGBA image");
});

test("encodeIndexedPng: no palette for too many colours, no tRNS when opaque", async () => {
  const many = makeRgba(20, 20);
  for (let i = 0; i < 400; i++)
    many.data.set([i & 0xff, i >> 8, 1, 255], i * 4);
  assert.equal(await encodeIndexedPng(many), null);
  const opaque = makeRgba(2, 2);
  opaque.data.fill(255);
  assert.equal(chunks((await encodeIndexedPng(opaque))!).has("tRNS"), false);
});
