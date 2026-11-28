// The .lpc file: one character in one file. The extended export (its atlas
// PNG and the JSON that rebuilds every animation from it) plus the editor
// configuration that recreates the character, so the same file is loaded by a
// game and opened again, editable, in the generator.
//
// Layout: the bytes "LPC" and a format version (1), then the gzip of a Pack2
// document (https://github.com/brotochola/json_binary_pack):
//   { format: "lpc", version: 1, doc, png, character? }
// `doc` is the extended JSON (format "lpc-extended", version 2) as an object,
// `png` the atlas PNG bytes, `character` the editor configuration (the JSON the
// editor exports: version 2, bodyType, selections, url...).

import Pack2 from "./pack2.ts";

export const LPC_EXTENSION = ".lpc";
export const LPC_VERSION = 1;
const MAGIC = [0x4c, 0x50, 0x43]; // "LPC"

/** What a .lpc file holds. */
export type LpcContents = {
  /** The extended JSON: pieces, standard frames and actions. */
  doc: Record<string, unknown>;
  /** The atlas the pieces are cut from, as PNG bytes. */
  png: Uint8Array;
  /** The editor configuration that recreates the character, when known. */
  character?: Record<string, unknown>;
};

/** A .lpc file for the given contents. */
export async function encodeLpc(contents: LpcContents): Promise<Uint8Array> {
  const packed = await Pack2.encodeCompressed({
    format: "lpc",
    version: LPC_VERSION,
    doc: contents.doc,
    png: contents.png,
    ...(contents.character ? { character: contents.character } : {}),
  });
  const out = new Uint8Array(4 + packed.length);
  out.set(MAGIC);
  out[3] = LPC_VERSION;
  out.set(packed, 4);
  return out;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The contents of a .lpc file. Throws on anything that is not one. */
export async function decodeLpc(
  bytes: Uint8Array | ArrayBuffer,
): Promise<LpcContents> {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 4 || MAGIC.some((b, i) => u8[i] !== b)) {
    throw new Error("Not a .lpc file");
  }
  if (u8[3] !== LPC_VERSION) {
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
  };
}
