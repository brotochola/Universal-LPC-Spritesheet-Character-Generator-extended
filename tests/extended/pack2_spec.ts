import { expect } from "chai";
import { describe, it } from "mocha-globals";
import Pack2, { Pack2 as NamedPack2 } from "../../sources/extended/pack2.ts";
import {
  PACK2_FIXTURES,
  expectedFor,
  fromHex,
  syntheticCharacter,
  toHex,
  type Pack2Fixture,
} from "./pack2-fixtures.ts";

type Row = Record<string, unknown>;

/** The bytes the original wrote for a fixture (re-encoded when only a digest is pinned). */
function originalBytes(f: Pack2Fixture): Uint8Array {
  return f.expected.includes(":")
    ? Pack2.encode(f.make(), f.options)
    : fromHex(f.expected);
}

/** What `fn` throws, or undefined when it returns. */
function thrownBy(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  return undefined;
}

describe("Pack2 (port of pack2.js)", () => {
  it("keeps the public API of pack2.js 2.1.0", () => {
    expect(NamedPack2).to.equal(Pack2);
    expect(Pack2.VERSION).to.equal("2.1.0");
    expect(Pack2.FORMAT).to.equal(3);
    expect(Pack2.MAGIC).to.equal(0xb3);
    expect(Pack2.TAG.OBJREF).to.equal(31);
    expect(Object.isFrozen(Pack2.defaults)).to.equal(true);
  });

  // Same bytes as the original pack2.js, which a reader page decodes our files with.
  for (const f of PACK2_FIXTURES) {
    it(`${f.name}: writes the original's bytes and reads them back`, () => {
      expect(expectedFor(Pack2.encode(f.make(), f.options))).to.equal(
        f.expected,
      );
      const original = originalBytes(f);
      for (const fastAscii of [true, false]) {
        const back = Pack2.decode(original, { fastAscii });
        if (f.decoded) expect(back).to.deep.equal(f.decoded());
        else
          expect(toHex(Pack2.encode(back, f.options))).to.equal(
            toHex(original),
          );
      }
    });
  }

  it("keeps an invalid Date invalid", () => {
    const bytes = Pack2.encode([new Date(NaN)]);
    expect(toHex(bytes)).to.equal("b3006116000000000000f87f");
    const [bad] = Pack2.decode(bytes) as Date[];
    expect(bad).to.be.instanceOf(Date);
    expect(Number.isNaN(bad.getTime())).to.equal(true);
  });

  it("keeps shared and circular references", () => {
    const shared = { s: 1 };
    const kinds = [[1, 2], new Map(), new Set(), new Date(1), {}];
    const root: Row = { a: shared, b: shared, kinds, again: [...kinds] };
    root.self = root;
    const out = Pack2.decode(Pack2.encode(root)) as Row;
    expect(out.self).to.equal(out);
    expect(out.a).to.equal(out.b);
    const again = out.again as unknown[];
    (out.kinds as unknown[]).forEach((k, i) => expect(again[i]).to.equal(k));
  });

  it("writes the same bytes without String.prototype.isWellFormed", () => {
    const unicode = PACK2_FIXTURES.find(
      (f) => f.name === "unicode and lone surrogates",
    )!;
    const strings = ["a\ud800b", "\udc00", "\ud83d\ude00", "x\u{10ffff}y"];
    const native = toHex(Pack2.encode(strings));
    const descriptor = Object.getOwnPropertyDescriptor(
      String.prototype,
      "isWellFormed",
    );
    Object.defineProperty(String.prototype, "isWellFormed", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      expect(toHex(Pack2.encode(strings))).to.equal(native);
      expect(expectedFor(Pack2.encode(unicode.make()))).to.equal(
        unicode.expected,
      );
    } finally {
      if (descriptor)
        Object.defineProperty(String.prototype, "isWellFormed", descriptor);
      else Reflect.deleteProperty(String.prototype, "isWellFormed");
    }
  });

  it("throws TypeError for values it cannot keep", () => {
    const cannot: unknown[] = [
      () => 1,
      Symbol("s"),
      { nested: [Symbol("s")] },
      new WeakMap(),
      new WeakSet(),
      Promise.resolve(),
      new WeakRef({}),
      new DataView(new ArrayBuffer(4)),
    ];
    if (typeof SharedArrayBuffer !== "undefined")
      cannot.push(new SharedArrayBuffer(4));
    for (const value of cannot) {
      const thrown = thrownBy(() => Pack2.encode(value));
      expect(thrown).to.be.instanceOf(TypeError);
      expect((thrown as Error).message).to.match(/^Pack2: /);
    }
  });

  it("refs:false: a cycle fails instead of hanging", () => {
    const cyc: Row = { a: 1 };
    cyc.self = cyc;
    const thrown = thrownBy(() => Pack2.encode(cyc, { refs: false }));
    expect(thrown).to.be.instanceOf(Error);
    // A RangeError stack overflow (V8, JavaScriptCore) becomes this TypeError;
    // Firefox overflows with InternalError, which passes through as in the original.
    if ((thrown as Error).name !== "InternalError") {
      expect(thrown).to.be.instanceOf(TypeError);
      expect((thrown as Error).message).to.match(/refs:true/);
    }
  });

  it("rejects bytes that are not Pack2", () => {
    const notPack2 = thrownBy(() => Pack2.decode(Uint8Array.of(0, 0, 0)));
    expect(notPack2).to.be.instanceOf(Error);
    expect((notPack2 as Error).message).to.match(/byte mágico incorrecto/);
    // truncated: past the end every read is undefined, as in the original
    expect(
      thrownBy(() => Pack2.decode(Uint8Array.of(0xb3, 0))),
    ).to.be.instanceOf(TypeError);
  });

  it("reads an ArrayBuffer and a view that does not start at offset 0", () => {
    const value = { f: 1.5, d: Math.PI, w: "\ud800", a: [0.5, NaN] };
    const bytes = Pack2.encode(value);
    expect(Pack2.decode(bytes.buffer)).to.deep.equal(value);
    const padded = new Uint8Array(bytes.length + 7);
    padded.set(bytes, 3);
    expect(Pack2.decode(padded.subarray(3, 3 + bytes.length))).to.deep.equal(
      value,
    );
  });

  it("reports stats about the last encode", () => {
    const bytes = Pack2.encode({ a: [1, 2], b: "x" });
    const stats = Pack2.stats!;
    expect(stats.tableEntries).to.equal(2);
    expect(stats.sharedObjects).to.equal(0);
    expect(stats.tableBytes + stats.valueBytes).to.equal(bytes.length);
  });

  it("grows its buffer past 64 KiB on every write path", () => {
    // three element widths shift the 64 KiB boundary onto each kind of write
    for (let pad = 0; pad < 3; pad++) {
      const value = [
        "x".repeat(pad),
        ...Array.from({ length: 30_000 }, (_, i) => ({ a: i % 100 })),
      ];
      const bytes = Pack2.encode(value, { columnar: false });
      const back = Pack2.decode(bytes) as unknown[];
      expect(back.length).to.equal(value.length);
      expect(back[29_999]).to.deep.equal(value[29_999]);
      expect(toHex(Pack2.encode(back, { columnar: false }))).to.equal(
        toHex(bytes),
      );
    }
    const big = new Uint8Array(300_000).fill(7);
    const back = Pack2.decode(Pack2.encode(big)) as Uint8Array;
    expect(back.length).to.equal(big.length);
    expect(back.every((b) => b === 7)).to.equal(true);
  });

  it("round trips through CompressionStream", async () => {
    const character = syntheticCharacter();
    const gz = await Pack2.encodeCompressed(character);
    expect([gz[0], gz[1]]).to.deep.equal([0x1f, 0x8b]);
    expect(await Pack2.decodeCompressed(gz)).to.deep.equal(character);
    for (const format of ["deflate", "deflate-raw"] as const) {
      const packed = await Pack2.encodeCompressed(character, { format });
      expect(await Pack2.decodeCompressed(packed, { format })).to.deep.equal(
        character,
      );
    }
    const bytes = Uint8Array.of(1, 2, 3);
    expect([
      ...(await Pack2.decompress(await Pack2.compress(bytes))),
    ]).to.deep.equal([1, 2, 3]);
  });
});
