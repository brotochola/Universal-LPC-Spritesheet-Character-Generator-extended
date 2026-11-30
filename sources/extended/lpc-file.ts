// The .lpc file: one character in one file. The extended export (its atlas
// PNG, the JSON that rebuilds every animation from it, the lighting maps) plus
// the editor configuration that recreates the character, so the same file is
// loaded by a game and opened again, editable, in the generator.
//
// A .lpc is a plain ZIP (DEFLATE), renamed: the files of "ZIP: PNG + extended JSON"
//   lpc.json                       { format: "lpc", version: 2, doc, character? }
//   character-extended.json        the extended JSON (meta.image, meta.maps name the rest)
//   character-extended.png         the atlas
//   character-extended-normal.png  } the lighting maps (meta.maps), same layout
//   character-extended-height.png  }
//   character.json                 the editor configuration (version 2, bodyType, selections, url...)
//   credits.txt, credits.csv
//
// Files from before the ZIP ("LPC", version byte 1, gzip of a Pack2 document
// { format: "lpc", version: 1, doc, png, character?, maps? }) are still read.

import Pack2 from "./pack2.ts";
import { readZip, writeZip } from "./zip.ts";

export const LPC_EXTENSION = ".lpc";
/** The ZIP layout's version (`lpc.json`). */
export const LPC_VERSION = 2;
/** The old "LPC" + gzip(Pack2) container's version byte. */
export const LPC_LEGACY_VERSION = 1;
const MAGIC = [0x4c, 0x50, 0x43]; // "LPC"
const MANIFEST = "lpc.json";
const DOC = "character-extended.json";
const CHARACTER = "character.json";

/** What a .lpc file holds. */
export type LpcContents = {
  /** The extended JSON: pieces, standard frames and actions. */
  doc: Record<string, unknown>;
  /** The atlas the pieces are cut from, as PNG bytes. */
  png: Uint8Array;
  /** The editor configuration that recreates the character, when known. */
  character?: Record<string, unknown>;
  /** The lighting maps (`doc.meta.maps`), PNG bytes with the atlas's layout; optional. */
  maps?: { normal: Uint8Array; height: Uint8Array };
  /** The credits files, when known. */
  credits?: { txt: string; csv: string };
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The file names the document gives (`meta.image`, `meta.maps`), or the export's. */
function names(doc: Record<string, unknown>): {
  image: string;
  normal: string;
  height: string;
} {
  const meta = isRecord(doc.meta) ? doc.meta : {};
  const maps = isRecord(meta.maps) ? meta.maps : {};
  const str = (v: unknown, d: string): string =>
    typeof v === "string" && v && !v.includes("/") ? v : d;
  return {
    image: str(meta.image, "character-extended.png"),
    normal: str(maps.normal, "character-extended-normal.png"),
    height: str(maps.height, "character-extended-height.png"),
  };
}

/** A .lpc file (a ZIP) for the given contents. */
export async function encodeLpc(contents: LpcContents): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const json = (v: unknown): Uint8Array =>
    enc.encode(JSON.stringify(v, null, 1));
  const n = names(contents.doc);
  const files: Record<string, Uint8Array> = {
    [MANIFEST]: json({
      format: "lpc",
      version: LPC_VERSION,
      doc: DOC,
      ...(contents.character ? { character: CHARACTER } : {}),
    }),
    [DOC]: json(contents.doc),
    [n.image]: contents.png,
  };
  if (contents.maps) {
    files[n.normal] = contents.maps.normal;
    files[n.height] = contents.maps.height;
  }
  if (contents.character) files[CHARACTER] = json(contents.character);
  if (contents.credits) {
    files["credits.txt"] = enc.encode(contents.credits.txt);
    files["credits.csv"] = enc.encode(contents.credits.csv);
  }
  return writeZip(files);
}

async function decodeZip(u8: Uint8Array): Promise<LpcContents> {
  const files = await readZip(u8);
  const dec = new TextDecoder();
  const parse = (name: string): unknown => {
    const f = files[name];
    return f ? JSON.parse(dec.decode(f)) : undefined;
  };
  const manifest = parse(MANIFEST);
  const m = isRecord(manifest) ? manifest : {};
  if (typeof m.version === "number" && m.version > LPC_VERSION)
    throw new Error(`Unsupported .lpc version ${m.version}`);
  const doc = parse(typeof m.doc === "string" ? m.doc : DOC);
  if (!isRecord(doc)) throw new Error("Malformed .lpc file");
  const n = names(doc);
  const png = files[n.image];
  if (!png) throw new Error("Malformed .lpc file");
  const character = parse(
    typeof m.character === "string" ? m.character : CHARACTER,
  );
  const txt = files["credits.txt"];
  const csv = files["credits.csv"];
  return {
    doc,
    png,
    ...(isRecord(character) ? { character } : {}),
    ...(files[n.normal] && files[n.height]
      ? { maps: { normal: files[n.normal], height: files[n.height] } }
      : {}),
    ...(txt && csv
      ? { credits: { txt: dec.decode(txt), csv: dec.decode(csv) } }
      : {}),
  };
}

async function decodeLegacy(u8: Uint8Array): Promise<LpcContents> {
  if (u8[3] !== LPC_LEGACY_VERSION) {
    throw new Error(`Unsupported .lpc version ${u8[3]}`);
  }
  const value = await Pack2.decodeCompressed(u8.slice(4));
  if (
    !isRecord(value) ||
    value.format !== "lpc" ||
    !isRecord(value.doc) ||
    !(value.png instanceof Uint8Array)
  ) {
    throw new Error("Malformed .lpc file");
  }
  return {
    doc: value.doc,
    png: value.png,
    ...(isRecord(value.character) ? { character: value.character } : {}),
    ...(isRecord(value.maps) &&
    value.maps.normal instanceof Uint8Array &&
    value.maps.height instanceof Uint8Array
      ? { maps: { normal: value.maps.normal, height: value.maps.height } }
      : {}),
  };
}

/** The contents of a .lpc file (a ZIP, or the old "LPC" container). Throws on anything else. */
export async function decodeLpc(
  bytes: Uint8Array | ArrayBuffer,
): Promise<LpcContents> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b) return decodeZip(u8);
  if (u8.length >= 4 && MAGIC.every((b, i) => u8[i] === b))
    return decodeLegacy(u8);
  throw new Error("Not a .lpc file");
}
