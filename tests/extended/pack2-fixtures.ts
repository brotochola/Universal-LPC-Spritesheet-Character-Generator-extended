// Inputs for the Pack2 specs, each with the bytes the ORIGINAL pack2.js wrote
// for it (https://github.com/brotochola/json_binary_pack at commit
// 13f3e7de2863f1f9f0c5d7cb98c0e379c6264f2f). The port in
// sources/extended/pack2.ts must write exactly these bytes, because a reader
// page decodes our files with that original.
//
// EXPECTED was generated once by running the original in Node; the original is
// not part of this repo. After adding a case, regenerate it the same way: copy
// pack2.js from that commit to a scratch folder as pack2.mjs and, for every case,
// print expectedFor(Pack2.encode(make(), options)) with the original's Pack2.
// Never generate EXPECTED with the port itself.

import type { Pack2EncodeOptions } from "../../sources/extended/pack2.ts";

export interface Pack2Fixture {
  name: string;
  /** Builds a fresh input on every call. */
  make: () => unknown;
  options?: Pack2EncodeOptions;
  /** What decode returns, when it is not deep-equal to make() (lossy inputs). */
  decoded?: () => unknown;
  /** The original's output: hex when short, "length:fnv1a" otherwise. */
  expected: string;
}

type Row = Record<string, unknown>;

/** Outputs longer than this are pinned by length and FNV-1a instead of hex. */
export const HEX_LIMIT = 160;

export function toHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++)
    out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** 32-bit FNV-1a of the bytes, as 8 hex digits. */
export function fnv1a(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}

/** The form `expected` takes for these bytes. */
export function expectedFor(bytes: Uint8Array): string {
  return bytes.length <= HEX_LIMIT
    ? toHex(bytes)
    : `${bytes.length}:${fnv1a(bytes)}`;
}

/** An error with a stack that does not depend on where the test runs. */
function fixedError(
  C: ErrorConstructor,
  message: string,
  name?: string,
): Error {
  const e = new C(message);
  if (name !== undefined) e.name = name;
  e.stack = `${e.name}: ${message}\n    at fixture`;
  return e;
}

/** The chunk of an export that the brief asked to pin. */
function realisticChunk(): Row {
  return {
    pieces: { a: { rect: [1, 2, 3, 4], at: [0, 0], pivot: [5, 6] } },
    actions: {
      walk: {
        loop: true,
        directions: { down: [{ t: 100, layers: [{ p: "a", x: 1 }] }] },
      },
    },
  };
}

function strings(): Row {
  return {
    empty: "",
    short: "hi",
    ascii31: "a".repeat(31),
    ascii32: "b".repeat(32),
    ascii128: "c".repeat(128),
    ascii129: "d".repeat(129),
    nul: "a\u0000b",
    rep1: "repeat-me",
    rep2: "repeat-me",
    rep3: "repeat-me",
    // two short repeats cost the same inline as in the table: kept inline
    twice: ["xy", "xy"],
  };
}

function unicode(): Row {
  return {
    es: "ñandú",
    ja: "日本語",
    emoji: "😀👍",
    euro: "abc€",
    long: "é".repeat(20),
    loneHigh: "a\ud800b",
    loneLow: "\udc00",
    pair: "\ud83d\ude00", // a valid pair, written as escapes
    wideRepeat: ["\ud800x", "\ud800x", "\ud800x"],
    "\udc00key": 1,
  };
}

function enums(): Row {
  const dirs = ["up", "down", "left", "right"];
  const colors = ["red", "green", "blue", "cyan", "pink"];
  return {
    dirs: [...dirs, ...dirs, ...dirs], // 4 distinct: 2 bits each
    colors: [...colors, ...colors, ...colors], // 5 distinct: 3 bits, crossing bytes
    one: ["walk", "walk", "walk", "walk", "walk"], // 1 distinct: no bits at all
    pair: ["up", "down"], // packing would cost more than it saves
    notInTable: ["only-once", "up"],
    mixed: ["up", 1],
  };
}

function manyKeys(): Row {
  // 40 value strings used three times each fill table indexes 0..39, so the
  // ones past 31 need a REF tag; 41 keys make a non-fused object header
  const o: Row = {};
  const again: unknown[] = [0];
  for (let i = 0; i < 40; i++) {
    o[`k${i}`] = `s${i}`;
    again.push(`s${i}`, `s${i}`);
  }
  o.again = again;
  return o;
}

function scalars(): Row {
  return {
    zero: 0,
    one: 1,
    i127: 127,
    i128: 128,
    i300: 300,
    i16384: 16384,
    i2097152: 2097152,
    i2p31: 2 ** 31,
    maxSafe: 2 ** 53 - 1,
    n1: -1,
    n128: -128,
    n300: -300,
    minSafe: -(2 ** 53 - 1),
    p53: 2 ** 53,
    p60: 2 ** 60,
  };
}

function decimals(): Row {
  return {
    half: 0.5,
    quarter: -0.25,
    tenth: 1.1,
    pi5: 3.14159,
    f32Big: 1234567.25, // exact as float32 and shorter that way
    decBig: -1234567.89,
    f64Dec: 12345.123456789, // a scaled integer would not be shorter
    pi: Math.PI,
    f32: Math.fround(0.1),
    sum: 0.1 + 0.2,
    tiny: 1e-7,
    huge: 1e21,
    f32Half: 123456.5,
  };
}

function specialNumbers(): Row {
  return {
    nan: NaN,
    inf: Infinity,
    ninf: -Infinity,
    negz: -0,
    denormal: 5e-324,
  };
}

function numericArrays(): Row {
  return {
    ints: [1, 2, 3, 4, 5],
    ramp: [1000, 1001, 1003, 1006, 1010],
    dec: [0.5, 1.25, -3.75],
    negz: [0, -0, 1, -0],
    withNaN: [Math.fround(0.1), 1.5, NaN],
    f64: [Math.PI, 1],
    inf: [Infinity, -Infinity],
    rescale: [1e15, 0.5], // fits at scale 0, not at the scale 0.5 needs
    noDelta: [-1e15, 1e15], // the delta would not be exact
    mixed: [1, "a", 2],
    empty: [],
  };
}

function booleans(): Row {
  return {
    few: [true, false],
    many: [true, false, true, true, false, false, true, false, true, true],
    long: Array.from({ length: 20 }, (_, i) => i % 3 === 0),
    mixed: [true, 1],
  };
}

function columnarUniform(): unknown[] {
  return [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
    { x: 5, y: 6 },
    { x: 7, y: 8 },
  ];
}

function columnarOptional(): unknown[] {
  return [
    { p: "a", x: 1 },
    { p: "b" },
    { p: "c", x: 2, y: 3 },
    { p: "d", y: 4 },
    { p: "e" },
  ];
}

function columnarFallbacks(): Row {
  const r = { a: 1 };
  return {
    firstNull: [null, { a: 1 }, { a: 2 }, { a: 3 }],
    firstDate: [new Date(0), { a: 1 }, { a: 2 }, { a: 3 }],
    laterNumber: [{ a: 1 }, { a: 2 }, { a: 3 }, 4],
    laterMap: [{ a: 1 }, { a: 2 }, { a: 3 }, new Map()],
    sharedRow: [r, { a: 2 }, { a: 3 }, r],
    crossedOrder: [
      { a: 1, b: 2 },
      { b: 3, a: 4 },
      { a: 5, b: 6 },
      { a: 7, b: 8 },
    ],
    tooSparse: [{ a: 1 }, { b: 2 }, { c: 3 }, { d: 4 }],
    fewRows: [{ a: 1 }, { a: 2 }],
  };
}

function tooManyColumns(): unknown[] {
  // 66 distinct keys over four rows: past the 64-column limit
  const rows: Row[] = [];
  for (let r = 0; r < 4; r++) {
    const row: Row = {};
    for (let k = 0; k < 17; k++) if (r * 17 + k < 66) row[`c${r * 17 + k}`] = k;
    rows.push(row);
  }
  return rows;
}

function manyDistinctStrings(): unknown[] {
  // 300 distinct table strings: more than an enum array can index
  const out: string[] = [];
  for (let i = 0; i < 300; i++) out.push(`w${i}`);
  return [...out, ...out];
}

function specials(): Row {
  const noStack = new Error("no stack");
  noStack.stack = undefined;
  return {
    u: undefined,
    big: 12345678901234567890n,
    nbig: -255n,
    zbig: 0n,
    oddHex: 4095n,
    hugeNeg: -(2n ** 70n),
    // an invalid Date is pinned in the specs: deep-equal never matches NaN times
    date: new Date(1700000000000),
    re: /a+b/gi,
    re2: /^\d{2}$/my,
    err: fixedError(Error, "boom"),
    typeErr: fixedError(TypeError, "bad type"),
    custom: fixedError(Error, "custom", "BoomError"),
    noStack,
    map: new Map<unknown, unknown>([
      ["k", 1],
      [2, "v"],
      [{ o: 1 }, [1, 2]],
    ]),
    set: new Set<unknown>([1, "a", null, undefined, { s: true }]),
    abuf: Uint8Array.of(1, 2, 3, 250).buffer,
  };
}

function typedArrays(): Row {
  return {
    i8: Int8Array.of(-1, 2),
    u8: Uint8Array.of(1, 2, 255),
    clamped: Uint8ClampedArray.of(0, 255),
    i16: Int16Array.of(-1, 300),
    u16: Uint16Array.of(65535),
    i32: Int32Array.of(-70000),
    u32: Uint32Array.of(4000000000),
    f32: Float32Array.of(1.5, -2),
    f64: Float64Array.of(Math.PI),
    i64: BigInt64Array.of(-1n),
    u64: BigUint64Array.of(2n ** 64n - 1n),
    view: new Uint16Array(Uint16Array.of(9, 8, 7, 6).buffer, 2, 2),
  };
}

function holes(): Row {
  const a: unknown[] = [];
  a[0] = 1;
  a[2] = 3;
  const b: unknown[] = [];
  b.length = 3;
  return { a, b, explicit: [undefined, 1] };
}

/** One shared instance of every kind the decoder registers. */
function sharedKinds(): Row {
  const kinds: unknown[] = [
    { o: 1 },
    [1, "a"],
    [1, 2, 3],
    [true, false, true, true, false, false, true, false, true, true],
    ["up", "up", "up", "up"],
    [{ x: 1 }, { x: 2 }, { x: 3 }, { x: 4 }],
    [0.5, NaN],
    [Math.PI],
    new Map([["m", 1]]),
    new Set([1]),
    new Date(5),
    /r/g,
    fixedError(TypeError, "t"),
    Uint8Array.of(1),
    Uint8Array.of(2).buffer,
    {},
    [],
  ];
  return { first: kinds, second: [...kinds] };
}

function circular(): Row {
  const root: Row = { name: "root" };
  const list: unknown[] = [1];
  list.push(list);
  const map = new Map<string, unknown>();
  map.set("self", map);
  const shared = { s: 1 };
  root.self = root;
  root.list = list;
  root.map = map;
  root.a = shared;
  root.b = shared;
  return root;
}

class Point {
  x = 1;
  y = 2;
}

function instances(): Row {
  const bare = Object.create(null) as Row;
  bare.k = "v";
  return {
    point: new Point(),
    bare,
    num: new Number(5),
    str: new String("s"),
    bool: new Boolean(false),
  };
}

function protoKeys(): unknown[] {
  return JSON.parse(
    '[{"__proto__":{"polluted":1},"a":2},[{"__proto__":1,"k":1},{"__proto__":2,"k":2},{"__proto__":3,"k":3},{"__proto__":4,"k":4}]]',
  ) as unknown[];
}

function longLoneSurrogates(): string {
  // more than 4096 UTF-16 units: the decoder flushes its buffer
  return "\ud800x".repeat(2500);
}

function largeValues(): Row {
  const bytes = new Uint8Array(200_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
  return {
    series: Array.from({ length: 3000 }, (_, i) => i * 3 + (i % 7)),
    bytes,
  };
}

/** A deterministic stand-in for an exported character (format lpc-extended). */
export function syntheticCharacter(): Row {
  let seed = 7;
  const rnd = (n: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const dirs = ["up", "left", "down", "right"];
  const pieces: Row = {};
  const frames: Row = {};
  for (const anim of ["walk", "run", "slash", "thrust", "spellcast", "hurt"])
    for (const dir of dirs)
      for (let f = 0; f < 6; f++) {
        const frame = `${anim}_${dir}_${f}`;
        const layers: Row[] = [];
        for (const part of ["body", "head", "gear", "lower", "upper", "rest"]) {
          if (rnd(4) === 0) continue;
          const id = `${frame}.${part}`;
          pieces[id] = {
            rect: [rnd(640), rnd(580), 8 + rnd(30), 8 + rnd(40)],
            at: [16 + rnd(16), 8 + rnd(40)],
            pivot: [rnd(20) - 4, rnd(40) - 12],
          };
          layers.push({ p: id });
        }
        frames[frame] = layers;
      }
  const actions: Row = {};
  for (const gun of ["shotgun", "m16", "ak47"])
    for (const verb of ["walk", "run", "shoot"]) {
      const directions: Row = {};
      for (const dir of dirs) {
        const list: Row[] = [];
        for (let f = 0; f < (verb === "shoot" ? 4 : 8); f++) {
          const layers: Row[] = [
            {
              p: `${gun}_rn${rnd(4) * 15}`,
              x: rnd(20),
              y: 20 + rnd(15),
              sx: -1,
            },
          ];
          for (const part of ["lower", "upper", "gear", "head"]) {
            const base = verb === "shoot" ? "thrust" : "walk";
            const layer: Row = { p: `${base}_${dir}_${1 + rnd(8)}.${part}` };
            if (rnd(3) === 0) layer.x = rnd(5) - 2;
            if (rnd(3) === 0) layer.y = rnd(5) - 2;
            if (rnd(9) === 0) layer.r = 90 * rnd(4);
            layers.push(layer);
          }
          const frame: Row = { t: verb === "run" ? 80 : 100, layers };
          if (verb === "shoot") frame.points = { muzzle: [rnd(64), rnd(64)] };
          list.push(frame);
        }
        directions[dir] = list;
      }
      actions[`${gun}_${verb}`] = {
        label: `${gun} ${verb}`,
        loop: verb !== "shoot",
        directions,
      };
    }
  return {
    format: "lpc-extended",
    version: 2,
    meta: {
      image: "character-extended.png",
      size: { w: 640, h: 580 },
      cell: 64,
      bodyType: "male",
      generator: "Universal-LPC-Spritesheet-Character-Generator-extended",
    },
    pieces,
    frames,
    actions,
    credits: ["shotgun", "m16", "ak47"].map((gun) => ({
      file: `extended/${gun}`,
      notes: `${gun} drawn for the extended actions.`,
      authors: ["brotochola"],
      licenses: ["CC-BY-SA 3.0", "GPL 3.0"],
      urls: [
        "https://github.com/brotochola/Universal-LPC-Spritesheet-Character-Generator-extended",
      ],
    })),
  };
}

const CASES: Omit<Pack2Fixture, "expected">[] = [
  { name: "realistic chunk", make: realisticChunk },
  {
    name: "realistic chunk, fuse off",
    make: realisticChunk,
    options: { fuse: false },
  },
  {
    name: "realistic chunk, refs off",
    make: realisticChunk,
    options: { refs: false },
  },
  { name: "Uint8Array", make: () => Uint8Array.of(0, 1, 127, 128, 255) },
  { name: "null", make: () => null },
  { name: "true", make: () => true },
  { name: "string", make: () => "hello" },
  { name: "strings", make: strings },
  { name: "strings, fuse off", make: strings, options: { fuse: false } },
  { name: "unicode and lone surrogates", make: unicode },
  { name: "string enums", make: enums },
  { name: "string enums, fuse off", make: enums, options: { fuse: false } },
  { name: "string enums, packed off", make: enums, options: { packed: false } },
  { name: "many keys", make: manyKeys },
  { name: "many keys, fuse off", make: manyKeys, options: { fuse: false } },
  { name: "integers", make: scalars },
  { name: "decimals", make: decimals },
  { name: "special numbers", make: specialNumbers },
  { name: "numeric arrays", make: numericArrays },
  { name: "boolean arrays", make: booleans },
  {
    name: "boolean arrays, fuse off",
    make: booleans,
    options: { fuse: false },
  },
  {
    name: "boolean arrays, packed off",
    make: booleans,
    options: { packed: false },
  },
  { name: "columnar, uniform rows", make: columnarUniform },
  { name: "columnar, optional keys", make: columnarOptional },
  {
    name: "columnar off",
    make: columnarOptional,
    options: { columnar: false },
  },
  { name: "columnar fallbacks", make: columnarFallbacks },
  { name: "more than 64 columns", make: tooManyColumns },
  { name: "more than 256 distinct strings", make: manyDistinctStrings },
  { name: "special values", make: specials },
  { name: "typed arrays", make: typedArrays },
  { name: "holes", make: holes },
  { name: "shared kinds", make: sharedKinds },
  { name: "circular", make: circular },
  {
    name: "instances and boxed primitives",
    make: instances,
    decoded: () => ({
      point: { x: 1, y: 2 },
      bare: { k: "v" },
      num: 5,
      str: "s",
      bool: false,
    }),
  },
  { name: "__proto__ keys", make: protoKeys },
  { name: "long lone-surrogate string", make: longLoneSurrogates },
  { name: "large values", make: largeValues },
  { name: "synthetic character", make: syntheticCharacter },
];

// Generated with the original pack2.js; see the header comment.
const EXPECTED: Record<string, string> = {
  "realistic chunk":
    "b30e02610c70696563657308726563740461740a7069766f740e616374696f6e730877616c6b086c6f6f7014646972656374696f6e7308646f776e02740c6c6179657273027002787201710073020b040002040608030b02000000040b02000a0c05710672070208710961720ae40b61720c400d81",
  "realistic chunk, fuse off":
    "b30e02610c70696563657308726563740461740a7069766f740e616374696f6e730877616c6b086c6f6f7014646972656374696f6e7308646f776e02740c6c6179657273027002780a02010a01000a03020b040002040608030b02000000040b02000a0c050a01060a020702080a010909010a020ae40b09010a020c08000d81",
  "realistic chunk, refs off":
    "b30e02610c70696563657308726563740461740a7069766f740e616374696f6e730877616c6b086c6f6f7014646972656374696f6e7308646f776e02740c6c6179657273027002787201710073020b040002040608030b02000000040b02000a0c05710672070208710961720ae40b61720c400d81",
  Uint8Array: "b30019010500017f80ff",
  null: "b30000",
  true: "b30002",
  string: "b3002568656c6c6f",
  strings: "442:46a72eab",
  "strings, fuse off": "453:ac0ce322",
  "unicode and lone surrogates": "180:27f1d588",
  "string enums":
    "b3100475700877616c6b08646f776e086c6566740a7269676874067265640a677265656e08626c7565086379616e0870696e6b08646972730c636f6c6f7273066f6e650870616972146e6f74496e5461626c650a6d69786564760a120c0400020304e4e4e40b120f05050607080988464423a2110c120501010d6240420e62296f6e6c792d6f6e6365400f624081",
  "string enums, fuse off":
    "b3100475700877616c6b08646f776e086c6566740a7269676874067265640a677265656e08626c7565086379616e0870696e6b08646972730c636f6c6f7273066f6e650870616972146e6f74496e5461626c650a6d697865640a060a120c0400020304e4e4e40b120f05050607080988464423a2110c120501010d0902080008020e090207096f6e6c792d6f6e636508000f0902080081",
  "string enums, packed off":
    "b3100475700877616c6b08646f776e086c6566740a7269676874067265640a677265656e08626c7565086379616e0870696e6b08646972730c636f6c6f7273066f6e650870616972146e6f74496e5461626c650a6d69786564760a6c4042434440424344404243440b6f4546474849454647484945464748490c6541414141410d6240420e62296f6e6c792d6f6e6365400f624081",
  "many keys": "498:c1af0724",
  "many keys, fuse off": "624:2dc9e771",
  integers: "161:a627eb8c",
  decimals: "163:58cabd07",
  "special numbers":
    "b305066e616e06696e66086e696e66086e65677a1064656e6f726d616c750006000000000000f87f01050000807f0205000080ff0306000000000000008004060100000000000000",
  "numeric arrays": "197:139a16c0",
  "boolean arrays":
    "b30406666577086d616e79086c6f6e670a6d69786564740062020101110a4d0302111449920403620281",
  "boolean arrays, fuse off":
    "b30406666577086d616e79086c6f6e670a6d697865640a040011020101110a4d030211144992040309020281",
  "boolean arrays, packed off":
    "b30406666577086d616e79086c6f6e670a6d697865647400620201016a02010202010102010202020914020101020101020101020101020101020101020103620281",
  "columnar, uniform rows":
    "b3020278027910040200020b040002060a0e0b040004080c10",
  "columnar, optional keys":
    "b3030270027802791005030003056521612162216321642165050b020002040c0b02000608",
  "columnar off":
    "b3030270027802796572002161018171002162730021630182028372002164028471002165",
  "columnar fallbacks": "208:7a0335d3",
  "more than 64 columns": "396:442b8439",
  "more than 256 distinct strings": "2846:1ed1f610",
  "special values": "363:943baf6b",
  "typed arrays":
    "b30c0469380475380e636c616d706564066931360675313606693332067533320666333206663634066936340675363408766965777c00190002ff02011901030102ff0219020200ff03190304ffff2c0104190402ffff0519050490eefeff0619060400286bee071907080000c03f000000c008190808182d4454fb21094009190908ffffffffffffffff0a190a08ffffffffffffffff0b19040408000700",
  holes: "b30302610262106578706c69636974730063811d8301631d1d1d02621381",
  "shared kinds": "204:0bd03c1f",
  circular:
    "b3070873656c66086e616d65086c697374066d61700261027302621e760124726f6f74001f00021e62811f01031e1701401f02041e710581061f03",
  "instances and boxed primitives":
    "b3090a706f696e74027802790862617265026b066e756d06737472023008626f6f6c75007201810282037104217605850621730801",
  "__proto__ keys":
    "b304125f5f70726f746f5f5f026b10706f6c6c757465640261627200710281038210040200020b0400020406080b040002040608",
  "long lone-surrogate string": "10005:be569dd4",
  "large values": "203027:9c6a1e50",
  "synthetic character": "46172:1c19d27f",
};

export const PACK2_FIXTURES: Pack2Fixture[] = CASES.map((c) => ({
  ...c,
  expected: EXPECTED[c.name],
}));
