import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeLpc,
  encodeLpc,
  LPC_EXTENSION,
  LPC_VERSION,
} from "../../../sources/extended/lpc-file.ts";
import Pack2 from "../../../sources/extended/pack2.ts";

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

test(".lpc: magic and version, then the gzip of a Pack2 document", async () => {
  const bytes = await encodeLpc({ doc, png, character });
  assert.deepEqual([...bytes.subarray(0, 4)], [0x4c, 0x50, 0x43, LPC_VERSION]);
  assert.deepEqual([...bytes.subarray(4, 6)], [0x1f, 0x8b], "gzip");
  const inner = (await Pack2.decodeCompressed(bytes.slice(4))) as Record<
    string,
    unknown
  >;
  assert.equal(inner.format, "lpc");
  assert.equal(inner.version, LPC_VERSION);
  assert.equal(LPC_EXTENSION, ".lpc");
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
  const good = await encodeLpc({ doc, png });
  const future = good.slice();
  future[3] = 9;
  await assert.rejects(decodeLpc(future), /Unsupported \.lpc version 9/);
  // a well-formed container with the wrong document inside
  const packed = await Pack2.encodeCompressed({ format: "zip", doc, png });
  const wrong = new Uint8Array(4 + packed.length);
  wrong.set([0x4c, 0x50, 0x43, LPC_VERSION]);
  wrong.set(packed, 4);
  await assert.rejects(decodeLpc(wrong), /Malformed \.lpc file/);
});
