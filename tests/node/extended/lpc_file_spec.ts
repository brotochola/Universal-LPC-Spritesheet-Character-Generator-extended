import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeLpc,
  encodeLpc,
  LPC_EXTENSION,
  LPC_LEGACY_VERSION,
  LPC_VERSION,
} from "../../../sources/extended/lpc-file.ts";
import Pack2 from "../../../sources/extended/pack2.ts";
import { readZip, writeZip } from "../../../sources/extended/zip.ts";

const doc = {
  format: "lpc-extended",
  version: 2,
  pieces: {
    "walk_down_1.head": { rect: [0, 0, 20, 22], at: [22, 10], pivot: [10, 22] },
  },
  actions: {
    walk: {
      loop: true,
      directions: { down: [{ t: 100, layers: [{ p: "walk_down_1.head" }] }] },
    },
  },
};
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const character = {
  version: 2,
  bodyType: "female",
  selections: { hair: { itemId: "hair_ponytail" } },
};

test(".lpc: a plain ZIP with the export's files, the character and a manifest", async () => {
  const maps = { normal: Uint8Array.from([1]), height: Uint8Array.from([2]) };
  const bytes = await encodeLpc({
    doc,
    png,
    character,
    maps,
    credits: { txt: "t", csv: "c" },
  });
  assert.deepEqual([...bytes.subarray(0, 2)], [0x50, 0x4b], "PK");
  const files = await readZip(bytes);
  assert.deepEqual(Object.keys(files).sort(), [
    "character-extended-height.png",
    "character-extended-normal.png",
    "character-extended.json",
    "character-extended.png",
    "character.json",
    "credits.csv",
    "credits.txt",
    "lpc.json",
  ]);
  const manifest = JSON.parse(new TextDecoder().decode(files["lpc.json"]));
  assert.deepEqual(manifest, {
    format: "lpc",
    version: LPC_VERSION,
    doc: "character-extended.json",
    character: "character.json",
  });
  const back = await decodeLpc(bytes);
  assert.deepEqual([...back.maps!.normal], [1]);
  assert.deepEqual(back.credits, { txt: "t", csv: "c" });
  assert.equal(LPC_EXTENSION, ".lpc");
});

test('.lpc: the old "LPC" + gzip(Pack2) container still opens', async () => {
  const packed = await Pack2.encodeCompressed({
    format: "lpc",
    version: LPC_LEGACY_VERSION,
    doc,
    png,
    character,
  });
  const old = new Uint8Array(4 + packed.length);
  old.set([0x4c, 0x50, 0x43, LPC_LEGACY_VERSION]);
  old.set(packed, 4);
  const back = await decodeLpc(old);
  assert.deepEqual(back.doc, doc);
  assert.deepEqual([...back.png], [...png]);
  assert.deepEqual(back.character, character);
});

test(".lpc: round trip of the export and the character", async () => {
  const back = await decodeLpc(await encodeLpc({ doc, png, character }));
  assert.deepEqual(back.doc, doc);
  assert.deepEqual([...back.png], [...png]);
  assert.deepEqual(back.character, character);
  // an ArrayBuffer works too, and the character is optional
  const bare = await encodeLpc({ doc, png });
  const fromBuffer = await decodeLpc(bare.slice().buffer);
  assert.equal("character" in fromBuffer, false);
  assert.deepEqual(fromBuffer.doc, doc);
});

test(".lpc: anything else is refused", async () => {
  await assert.rejects(
    decodeLpc(new Uint8Array([1, 2, 3])),
    /Not a \.lpc file/,
  );
  await assert.rejects(decodeLpc(png), /Not a \.lpc file/);
  const future = await writeZip({
    "lpc.json": new TextEncoder().encode('{"format":"lpc","version":9}'),
  });
  await assert.rejects(decodeLpc(future), /Unsupported \.lpc version 9/);
  // a ZIP without the document, and an old container with the wrong document inside
  await assert.rejects(
    decodeLpc(await writeZip({ "a.txt": Uint8Array.from([1]) })),
    /Malformed \.lpc file/,
  );
  const packed = await Pack2.encodeCompressed({ format: "zip", doc, png });
  const wrong = new Uint8Array(4 + packed.length);
  wrong.set([0x4c, 0x50, 0x43, LPC_LEGACY_VERSION]);
  wrong.set(packed, 4);
  await assert.rejects(decodeLpc(wrong), /Malformed \.lpc file/);
});
