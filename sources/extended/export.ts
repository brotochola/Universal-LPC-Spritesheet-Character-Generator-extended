// Downloads of the extended export: the JSON alone, a ZIP with its atlas PNG,
// the JSON and the credits, or a single .lpc file with both and the editor
// configuration; and "View in Pixi", which opens the export in the reader.

import { downloadFile } from "../canvas/download.ts";
import { canvasToBlob } from "../canvas/canvas-utils.ts";
import type { CatalogReader } from "../state/catalog.ts";
import type { State } from "../state/state.ts";
import { creditsToCsv, creditsToTxt, getAllCredits } from "../utils/credits.ts";
import {
  downloadZipBlob,
  guardZipExportEnvironment,
  zipExportTimestamp,
  type ZipFolder,
} from "../utils/zip-helpers.ts";
import { exportStateAsJSON } from "../state/json.ts";
import { buildExtendedDocument } from "./document.ts";
import { encodeLpc, LPC_EXTENSION } from "./lpc-file.ts";
import { encodeIndexedPng } from "./png.ts";
import { extendedCredits, getExtendedRender } from "./state.ts";

export const EXTENDED_IMAGE_NAME = "character-extended.png";
export const EXTENDED_JSON_NAME = "character-extended.json";

export function isExtendedExportAvailable(bodyType: string): boolean {
  const render = getExtendedRender();
  return render?.region.bodyType === bodyType && render.region.atlas !== null;
}

/** The extended JSON for the current render, or null when there is none. */
export function currentExtendedJson(): string | null {
  const render = getExtendedRender();
  const doc = render && buildExtendedDocument(render, EXTENDED_IMAGE_NAME);
  return doc ? JSON.stringify(doc, null, 1) : null;
}

export function downloadExtendedJson(): void {
  const json = currentExtendedJson();
  if (!json) return;
  downloadFile(json, EXTENDED_JSON_NAME, "application/json");
}

/** All credits for the current character, extended props included. */
export function creditsWithExtended(
  catalog: CatalogReader,
  state: State,
): ReturnType<typeof getAllCredits> {
  const itemCredits = getAllCredits(catalog, state.selections, state.bodyType);
  return itemCredits.length
    ? [...itemCredits, ...extendedCredits(state.bodyType)]
    : itemCredits;
}

/**
 * The atlas as PNG bytes: an indexed PNG when the atlas has 256 colours or
 * fewer (exactly the same pixels, a third of the size), else the canvas PNG.
 */
export async function atlasPngBytes(
  canvas: HTMLCanvasElement,
): Promise<Uint8Array> {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const data = ctx?.getImageData(0, 0, canvas.width, canvas.height);
  const indexed = data
    ? await encodeIndexedPng({
        width: data.width,
        height: data.height,
        data: data.data,
      })
    : null;
  if (indexed) return indexed;
  return new Uint8Array(await (await canvasToBlob(canvas)).arrayBuffer());
}

/** The PNG and the JSON of the extended export, shared by the ZIP and the viewer. */
export async function extendedExportFiles(): Promise<{
  png: Blob;
  json: string;
} | null> {
  const json = currentExtendedJson();
  const atlas = getExtendedRender()?.region.atlas;
  if (!json || !atlas) return null;
  const png = await atlasPngBytes(atlas.canvas);
  return { png: new Blob([png as BlobPart], { type: "image/png" }), json };
}

/**
 * The current character as a .lpc file: the extended export (atlas PNG and
 * JSON) and the editor configuration that recreates it. Null when there is no
 * extended render.
 */
export async function currentLpcFile(
  catalog: CatalogReader,
  state: State,
): Promise<Uint8Array | null> {
  const render = getExtendedRender();
  const doc = render && buildExtendedDocument(render, EXTENDED_IMAGE_NAME);
  const atlas = render?.region.atlas;
  if (!doc || !atlas) return null;
  const character = JSON.parse(exportStateAsJSON(catalog, state, [])) as Record<
    string,
    unknown
  >;
  delete character.layers;
  return encodeLpc({
    doc: doc as unknown as Record<string, unknown>,
    png: await atlasPngBytes(atlas.canvas),
    character,
  });
}

export async function downloadLpc(
  catalog: CatalogReader,
  state: State,
): Promise<void> {
  const bytes = await currentLpcFile(catalog, state);
  if (!bytes) return;
  downloadZipBlob(
    new Blob([bytes as BlobPart], { type: "application/octet-stream" }),
    `character_${state.bodyType}_${zipExportTimestamp()}${LPC_EXTENSION}`,
  );
}

export async function exportExtendedZip(
  catalog: CatalogReader,
  state: State,
): Promise<void> {
  const files = await extendedExportFiles();
  if (!files) return;
  if (!guardZipExportEnvironment()) return;
  const JSZip = (window as Window & { JSZip?: new () => ZipFolder }).JSZip!;
  const zip = new JSZip();
  zip.file(EXTENDED_IMAGE_NAME, files.png);
  zip.file(EXTENDED_JSON_NAME, files.json);
  const credits = creditsWithExtended(catalog, state);
  zip.file("credits.txt", creditsToTxt(credits));
  zip.file("credits.csv", creditsToCsv(credits));
  const blob = await zip.generateAsync({ type: "blob" });
  downloadZipBlob(
    blob,
    `lpc-extended_${state.bodyType}_${zipExportTimestamp()}.zip`,
  );
}

/** The Pixi v8 reader page, published next to index.html (see vite/vite-plugin-extended-viewer.ts). */
export const EXTENDED_VIEWER_URL = "extended-viewer.html";
let viewerObjectUrls: string[] = [];

/** Viewer URL that loads the given PNG and JSON (blob: URLs work from the same origin). */
export function extendedViewerUrl(
  name: string,
  png: string,
  json: string,
): string {
  const query = new URLSearchParams({ name, png, json });
  return `${EXTENDED_VIEWER_URL}?${query.toString()}`;
}

/**
 * "View in Pixi": opens the reader page in a new tab with the current character already loaded.
 * The tab is opened before the PNG is encoded so popup blockers see it as part of the click.
 */
export async function openExtendedViewer(name: string): Promise<void> {
  const tab = window.open("", "_blank");
  const files = await extendedExportFiles();
  if (!files) {
    tab?.close();
    return;
  }
  for (const url of viewerObjectUrls) URL.revokeObjectURL(url);
  const png = URL.createObjectURL(files.png);
  const json = URL.createObjectURL(
    new Blob([files.json], { type: "application/json" }),
  );
  viewerObjectUrls = [png, json];
  const url = extendedViewerUrl(name, png, json);
  if (tab) tab.location.href = url;
  else window.open(url, "_blank");
}
