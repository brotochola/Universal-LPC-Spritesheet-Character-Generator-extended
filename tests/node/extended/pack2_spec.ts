import { test } from "node:test";
import assert from "node:assert/strict";
import Pack2, { Pack2 as NamedPack2 } from "../../../sources/extended/pack2.ts";
import {
  PACK2_FIXTURES,
  expectedFor,
  fromHex,
  syntheticCharacter,
  toHex,
  type Pack2Fixture,
} from "../../extended/pack2-fixtures.ts";

type Row = Record<string, unknown>;

/** The bytes the original wrote for a fixture (re-encoded when only a digest is pinned). */
function originalBytes(f: Pack2Fixture): Uint8Array {
  return f.expected.includes(":")
    ? Pack2.encode(f.make(), f.options)
    : fromHex(f.expected);
}

/** The tag of the root value, right after the string table. */
function rootTag(value: unknown): number {
  const bytes = Pack2.encode(value);
  return bytes[Pack2.stats!.tableBytes];
}

test("Pack2 keeps the public API of pack2.js 2.1.0", () => {
  assert.equal(NamedPack2, Pack2);
  assert.equal(Pack2.VERSION, "2.1.0");
  assert.equal(Pack2.FORMAT, 3);
  assert.equal(Pack2.MAGIC, 0xb3);
  assert.ok(Object.isFrozen(Pack2.TAG));
  assert.deepEqual(Object.entries(Pack2.TAG), [
    ["NULL", 0],
    ["FALSE", 1],
    ["TRUE", 2],
    ["UINT", 3],
    ["NINT", 4],
    ["F32", 5],
    ["F64", 6],
    ["STR", 7],
    ["REF", 8],
    ["ARR", 9],
    ["OBJ", 10],
    ["AINT", 11],
    ["ADELTA", 12],
    ["AF32", 13],
    ["AF64", 14],
    ["DEC", 15],
    ["COLS", 16],
    ["ABOOL", 17],
    ["AENUM", 18],
    ["UNDEF", 19],
    ["WSTR", 20],
    ["BIGINT", 21],
    ["DATE", 22],
    ["MAP", 23],
    ["SET", 24],
    ["TYPED", 25],
    ["ABUF", 26],
    ["REGEXP", 27],
    ["ERROR", 28],
    ["HOLE", 29],
    ["OBJDEF", 30],
    ["OBJREF", 31],
  ]);
  assert.ok(Object.isFrozen(Pack2.defaults));
  assert.deepEqual(Pack2.defaults, {
    fuse: true,
    columnar: true,
    packed: true,
    refs: true,
    fastAscii: true,
  });
  for (const name of [
    "encode",
    "decode",
    "compress",
    "decompress",
    "encodeCompressed",
    "decodeCompressed",
  ] as const)
    assert.equal(typeof Pack2[name], "function", name);
});

test("every fixture carries bytes from the original pack2.js", () => {
  const names = new Set<string>();
  for (const f of PACK2_FIXTURES) {
    assert.ok(!names.has(f.name), `duplicate fixture ${f.name}`);
    names.add(f.name);
    assert.match(
      f.expected ?? "",
      /^([0-9a-f]{2})+$|^\d+:[0-9a-f]{8}$/,
      f.name,
    );
  }
});

for (const f of PACK2_FIXTURES) {
  test(`${f.name}: the same bytes as the original, and they decode back`, () => {
    const bytes = Pack2.encode(f.make(), f.options);
    assert.equal(expectedFor(bytes), f.expected);
    const want = f.decoded ? f.decoded() : f.make();
    const original = originalBytes(f);
    assert.deepStrictEqual(Pack2.decode(original), want);
    assert.deepStrictEqual(Pack2.decode(original, { fastAscii: false }), want);
    if (!f.decoded)
      assert.equal(
        toHex(Pack2.encode(Pack2.decode(original), f.options)),
        toHex(bytes),
        "decode then encode gives the same bytes",
      );
  });
}

test("the brief's chunk of an export, pinned byte for byte", () => {
  const chunk = {
    pieces: { a: { rect: [1, 2, 3, 4], at: [0, 0], pivot: [5, 6] } },
    actions: {
      walk: {
        loop: true,
        directions: { down: [{ t: 100, layers: [{ p: "a", x: 1 }] }] },
      },
    },
  };
  assert.equal(
    toHex(Pack2.encode(chunk)),
    "b30e02610c70696563657308726563740461740a7069766f740e616374696f6e730877616c6b086c6f6f7014646972656374696f6e7308646f776e02740c6c6179657273027002787201710073020b040002040608030b02000000040b02000a0c05710672070208710961720ae40b61720c400d81",
  );
  assert.equal(
    toHex(Pack2.encode(Uint8Array.of(0, 1, 127, 128, 255))),
    "b30019010500017f80ff",
  );
});

test("picks the layout the original picks for each kind of array", () => {
  const { TAG } = Pack2;
  const rows = [{ x: 1 }, { x: 2 }, { x: 3 }, { x: 4 }];
  assert.equal(rootTag(rows), TAG.COLS);
  assert.equal(rootTag(rows.slice(0, 3)), 0x63, "under 4 rows: a plain array");
  assert.equal(rootTag([1, 2, 3, 4, 5]), TAG.AINT);
  assert.equal(rootTag([1000, 1001, 1003, 1006, 1010]), TAG.ADELTA);
  assert.equal(rootTag([0.5, NaN]), TAG.AF32);
  assert.equal(rootTag([Math.PI]), TAG.AF64);
  assert.equal(
    rootTag(Array.from({ length: 10 }, (_, i) => i % 2 === 0)),
    TAG.ABOOL,
  );
  assert.equal(rootTag(["up", "up", "up", "up"]), TAG.AENUM);
  assert.equal(rootTag(0.5), TAG.DEC);
  assert.equal(rootTag(Math.PI), TAG.F64);
  assert.equal(rootTag(-0), TAG.F64);
  assert.equal(rootTag(Infinity), TAG.F32);
  assert.equal(rootTag(127), 0xff);
  assert.equal(rootTag(128), TAG.UINT);
  assert.equal(rootTag(-1), TAG.NINT);
});

test("special values come back with their types", () => {
  const big = -(2n ** 70n);
  const holes: unknown[] = [];
  holes[0] = 1;
  holes[2] = 3;
  const custom = new Error("custom");
  custom.name = "BoomError";
  const view = new Uint16Array(Uint16Array.of(9, 8, 7, 6).buffer, 2, 2);
  const out = Pack2.decode(
    Pack2.encode({
      negz: -0,
      nums: [0, -0],
      nan: NaN,
      inf: [Infinity, -Infinity],
      big,
      date: new Date(1700000000000),
      re: /a+b/gi,
      err: new RangeError("range"),
      custom,
      holes,
      u: undefined,
      view,
      buf: Uint8Array.of(1, 2).buffer,
      map: new Map([[1, "a"]]),
      set: new Set(["s"]),
    }),
  ) as Row;
  assert.ok(Object.is(out.negz, -0));
  assert.ok(Object.is((out.nums as number[])[1], -0));
  assert.ok(Number.isNaN(out.nan));
  assert.deepEqual(out.inf, [Infinity, -Infinity]);
  assert.equal(out.big, big);
  assert.ok(out.date instanceof Date);
  assert.equal(out.date.getTime(), 1700000000000);
  assert.ok(out.re instanceof RegExp);
  assert.equal(out.re.source, "a+b");
  assert.equal(out.re.flags, "gi");
  assert.ok(out.err instanceof RangeError);
  assert.equal(out.err.message, "range");
  assert.ok(out.custom instanceof Error);
  assert.equal(out.custom.name, "BoomError");
  assert.equal(out.custom.stack, custom.stack);
  assert.ok(!(1 in (out.holes as unknown[])));
  assert.equal((out.holes as unknown[]).length, 3);
  assert.ok("u" in out);
  assert.equal(out.u, undefined);
  assert.ok(out.view instanceof Uint16Array);
  assert.deepEqual([...out.view], [8, 7], "only the view's bytes, at offset 0");
  assert.equal(out.view.byteOffset, 0);
  assert.ok(out.buf instanceof ArrayBuffer);
  assert.deepEqual([...new Uint8Array(out.buf)], [1, 2]);
  assert.ok(out.map instanceof Map);
  assert.equal(out.map.get(1), "a");
  assert.ok(out.set instanceof Set);
  assert.ok(out.set.has("s"));
});

test("an invalid Date stays invalid, with the original's bytes", () => {
  // kept out of the fixtures: deepStrictEqual never matches two NaN times
  const bytes = Pack2.encode([new Date(NaN), new Date(-1)]);
  assert.equal(toHex(bytes), "b3006216000000000000f87f16000000000000f0bf");
  const [bad, before] = Pack2.decode(bytes) as Date[];
  assert.ok(bad instanceof Date);
  assert.ok(Number.isNaN(bad.getTime()));
  assert.equal(before.getTime(), -1);
});

test("shared and circular references keep their identity", () => {
  const shared = { s: 1 };
  const list: unknown[] = [shared];
  list.push(list);
  const map = new Map<string, unknown>([["shared", shared]]);
  map.set("self", map);
  const kinds = [
    [1, 2, 3],
    [true, false],
    new Set([1]),
    new Date(1),
    Uint8Array.of(1),
    {},
  ];
  const root: Row = {
    a: shared,
    b: shared,
    list,
    map,
    kinds,
    again: [...kinds],
  };
  root.self = root;

  const out = Pack2.decode(Pack2.encode(root)) as Row;
  assert.equal(Pack2.stats!.sharedObjects, 10);
  assert.equal(out.self, out);
  assert.equal(out.a, out.b);
  const outList = out.list as unknown[];
  assert.equal(outList[0], out.a);
  assert.equal(outList[1], outList);
  const outMap = out.map as Map<string, unknown>;
  assert.equal(outMap.get("self"), outMap);
  assert.equal(outMap.get("shared"), out.a);
  const again = out.again as unknown[];
  (out.kinds as unknown[]).forEach((k, i) =>
    assert.equal(again[i], k, `kind ${i}`),
  );
});

test("a row shared with another place is not folded into columns", () => {
  const row = { a: 1 };
  const out = Pack2.decode(
    Pack2.encode({ rows: [row, { a: 2 }, { a: 3 }, { a: 4 }], row }),
  ) as Row;
  assert.equal((out.rows as unknown[])[0], out.row);
});

test("lone surrogates survive, also without String.prototype.isWellFormed", () => {
  const strings = [
    "a\ud800b",
    "\udc00",
    "\ud83d\ude00",
    "ok",
    "x\u{10ffff}y",
    "\ud800\ud800",
  ];
  const native = Pack2.encode(strings);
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
    const fallback = Pack2.encode(strings);
    assert.equal(toHex(fallback), toHex(native));
    const unicode = PACK2_FIXTURES.find(
      (f) => f.name === "unicode and lone surrogates",
    )!;
    assert.equal(expectedFor(Pack2.encode(unicode.make())), unicode.expected);
  } finally {
    if (descriptor)
      Object.defineProperty(String.prototype, "isWellFormed", descriptor);
    else Reflect.deleteProperty(String.prototype, "isWellFormed");
  }
  assert.deepEqual(Pack2.decode(native), strings);
});

test("throws TypeError for values it cannot keep, as the original does", () => {
  const cannot: [unknown, RegExp][] = [
    [() => 1, /valor de tipo function/],
    [Symbol("s"), /valor de tipo symbol/],
    [{ nested: [Symbol("s")] }, /valor de tipo symbol/],
    [new WeakMap(), /\[object WeakMap\]/],
    [new WeakSet(), /\[object WeakSet\]/],
    [Promise.resolve(), /\[object Promise\]/],
    [new WeakRef({}), /\[object WeakRef\]/],
    [new SharedArrayBuffer(4), /\[object SharedArrayBuffer\]/],
    [new DataView(new ArrayBuffer(4)), /DataView no está soportado/],
  ];
  for (const [value, message] of cannot)
    assert.throws(
      () => Pack2.encode(value),
      (err: unknown) => {
        assert.ok(err instanceof TypeError);
        assert.match(err.message, message);
        return true;
      },
    );
});

test("refs:false turns a cycle into a TypeError instead of a stack overflow", () => {
  const cyc: Row = { a: 1 };
  cyc.self = cyc;
  assert.throws(() => Pack2.encode(cyc, { refs: false }), {
    name: "TypeError",
    message: /referencia circular \(probá con refs:true\)/,
  });
  assert.deepStrictEqual(
    Pack2.decode(Pack2.encode({ a: [1] }, { refs: false })),
    { a: [1] },
  );
});

test("decode rejects bytes that are not Pack2", () => {
  assert.throws(() => Pack2.decode(Uint8Array.of(0x00, 0x00, 0x00)), {
    message: "Pack2: no es un archivo Pack2 (byte mágico incorrecto)",
  });
  // Every byte value is a known tag, so a truncated file is the only way to
  // reach the unknown-tag branch; like the original, it fails with a TypeError.
  assert.throws(() => Pack2.decode(Uint8Array.of(0xb3, 0x00)), TypeError);
});

test("decode reads an ArrayBuffer and a view that does not start at offset 0", () => {
  const value = {
    f: 1.5,
    d: Math.PI,
    w: "\ud800",
    a: [0.5, NaN],
    t: Float64Array.of(2.5),
  };
  const bytes = Pack2.encode(value);
  assert.deepStrictEqual(Pack2.decode(bytes.buffer), value);
  const padded = new Uint8Array(bytes.length + 7);
  padded.set(bytes, 3);
  assert.deepStrictEqual(
    Pack2.decode(padded.subarray(3, 3 + bytes.length)),
    value,
  );
});

test("encode reports stats about the last call", () => {
  const shared = { s: 1 };
  const bytes = Pack2.encode({ a: shared, b: shared, c: "x" });
  const stats = Pack2.stats!;
  assert.equal(
    stats.tableEntries,
    4,
    "keys a, b, s, c; a single 'x' stays inline",
  );
  assert.equal(stats.sharedObjects, 1);
  assert.equal(stats.tableBytes + stats.valueBytes, bytes.length);
  Pack2.encode(1);
  assert.deepEqual(Pack2.stats, {
    tableBytes: 2,
    tableEntries: 0,
    valueBytes: 1,
    sharedObjects: 0,
  });
});

test("grows its buffer past 64 KiB on every write path", () => {
  // three element widths shift the 64 KiB boundary onto each kind of write
  for (let pad = 0; pad < 3; pad++) {
    const value = [
      "x".repeat(pad),
      ...Array.from({ length: 30_000 }, (_, i) => ({ a: i % 100 })),
    ];
    const out = Pack2.decode(Pack2.encode(value, { columnar: false }));
    assert.deepStrictEqual(out, value);
  }
  const big = new Uint8Array(300_000).fill(7);
  assert.deepStrictEqual(Pack2.decode(Pack2.encode(big)), big);
});

test("compress / decompress and the *Compressed helpers round trip", async () => {
  const character = syntheticCharacter();
  const gz = await Pack2.encodeCompressed(character);
  assert.deepEqual([gz[0], gz[1]], [0x1f, 0x8b], "gzip by default");
  assert.ok(gz.length < Pack2.encode(character).length);
  assert.deepStrictEqual(await Pack2.decodeCompressed(gz), character);

  for (const format of ["deflate", "deflate-raw"] as const) {
    const packed = await Pack2.encodeCompressed(character, {
      format,
      fuse: false,
    });
    assert.deepStrictEqual(
      await Pack2.decodeCompressed(packed, { format, fastAscii: false }),
      character,
    );
  }
  const bytes = Uint8Array.of(1, 2, 3, 2, 1);
  assert.deepEqual(await Pack2.decompress(await Pack2.compress(bytes)), bytes);
});

test("a synthetic exported character is much smaller than its JSON", () => {
  const character = syntheticCharacter();
  const json = new TextEncoder().encode(JSON.stringify(character));
  const bytes = Pack2.encode(character);
  assert.ok(
    bytes.length * 2 < json.length,
    `${bytes.length} vs ${json.length}`,
  );
});
