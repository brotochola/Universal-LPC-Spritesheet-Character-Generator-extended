// Downloads of the extended export: the JSON alone, a ZIP with its atlas PNG,
// the JSON and the credits, or a single .lpc file with both and the editor
// configuration; "View in Pixi", which opens the export in the reader; and
// "Benchmark", which opens it with the spritesheet in the reader benchmark; and
// "Luz 2.5D", which opens it with its lighting maps in the lit WebGL2 viewer.

import { downloadFile } from "../canvas/download.ts";
import { canvasToBlob } from "../canvas/canvas-utils.ts";
import { getCanvas } from "../canvas/renderer.ts";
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
import { ZIP_BLOB_OPTIONS } from "../utils/zip-helpers.ts";
import {
  CLASSIC_HEIGHT,
  CLASSIC_IMAGE,
  CLASSIC_JSON,
  CLASSIC_NORMAL,
  cellMaps,
  classicJson,
  classicLayout,
  layoutCells,
  renderClassic,
  type ClassicChoice,
} from "./classic-sheet.ts";
import { buildExtendedDocument, toFileDocument } from "./document.ts";
import type { ExtendedMaps } from "./format.ts";
import { encodeLpc, LPC_EXTENSION } from "./lpc-file.ts";
import type { Rgba } from "./pixels.ts";
import { encodeIndexedPng } from "./png.ts";
import { RELIEF_SCALE } from "./relief.ts";
import { extendedCredits, getExtendedRender } from "./state.ts";

export const EXTENDED_IMAGE_NAME = "character-extended.png";
export const EXTENDED_JSON_NAME = "character-extended.json";
export const EXTENDED_NORMAL_NAME = "character-extended-normal.png";
export const EXTENDED_HEIGHT_NAME = "character-extended-height.png";

/** `meta.maps` of an export that ships the lighting maps. */
export const EXTENDED_MAPS: ExtendedMaps = {
  normal: EXTENDED_NORMAL_NAME,
  height: EXTENDED_HEIGHT_NAME,
  heightScale: RELIEF_SCALE,
  space: "card",
};

export function isExtendedExportAvailable(bodyType: string): boolean {
  const render = getExtendedRender();
  return render?.region.bodyType === bodyType && render.region.atlas !== null;
}

/** The extended JSON for the current render, or null when there is none. */
export function currentExtendedJson(withMaps = false): string | null {
  const render = getExtendedRender();
  const doc =
    render &&
    buildExtendedDocument(
      render,
      EXTENDED_IMAGE_NAME,
      withMaps ? EXTENDED_MAPS : undefined,
    );
  return doc ? JSON.stringify(toFileDocument(doc), null, 1) : null;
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

/** RGBA pixels as PNG bytes, unpremultiplied as they are (lighting maps). */
async function rgbaPngBytes(img: Rgba): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas");
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(img.data), img.width, img.height),
    0,
    0,
  );
  return new Uint8Array(await (await canvasToBlob(canvas)).arrayBuffer());
}

/** The lighting maps of the current render as PNG bytes (made on the first call). */
async function mapsPngBytes(): Promise<{
  normal: Uint8Array;
  height: Uint8Array;
} | null> {
  const atlas = getExtendedRender()?.region.atlas;
  if (!atlas) return null;
  const maps = atlas.maps();
  return {
    normal: await rgbaPngBytes(maps.normal),
    height: await rgbaPngBytes(maps.height),
  };
}

const pngBlob = (bytes: Uint8Array): Blob =>
  new Blob([bytes as BlobPart], { type: "image/png" });

/**
 * The PNG and the JSON of the extended export, shared by the ZIP and the viewers; with
 * `withMaps`, also the lighting maps (and `meta.maps` in the JSON).
 */
export async function extendedExportFiles(withMaps = false): Promise<{
  png: Blob;
  json: string;
  maps?: { normal: Blob; height: Blob };
} | null> {
  const json = currentExtendedJson(withMaps);
  const atlas = getExtendedRender()?.region.atlas;
  if (!json || !atlas) return null;
  const png = pngBlob(await atlasPngBytes(atlas.canvas));
  if (!withMaps) return { png, json };
  const maps = await mapsPngBytes();
  if (!maps) return null;
  return {
    png,
    json,
    maps: { normal: pngBlob(maps.normal), height: pngBlob(maps.height) },
  };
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
  const doc =
    render && buildExtendedDocument(render, EXTENDED_IMAGE_NAME, EXTENDED_MAPS);
  const atlas = render?.region.atlas;
  const maps = await mapsPngBytes();
  if (!doc || !atlas || !maps) return null;
  const character = JSON.parse(exportStateAsJSON(catalog, state, [])) as Record<
    string,
    unknown
  >;
  delete character.layers;
  const credits = creditsWithExtended(catalog, state);
  return encodeLpc({
    doc: toFileDocument(doc) as unknown as Record<string, unknown>,
    png: await atlasPngBytes(atlas.canvas),
    character,
    maps,
    credits: { txt: creditsToTxt(credits), csv: creditsToCsv(credits) },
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
  const files = await extendedExportFiles(true);
  if (!files) return;
  if (!guardZipExportEnvironment()) return;
  const JSZip = (window as Window & { JSZip?: new () => ZipFolder }).JSZip!;
  const zip = new JSZip();
  zip.file(EXTENDED_IMAGE_NAME, files.png);
  zip.file(EXTENDED_JSON_NAME, files.json);
  if (files.maps) {
    zip.file(EXTENDED_NORMAL_NAME, files.maps.normal);
    zip.file(EXTENDED_HEIGHT_NAME, files.maps.height);
  }
  const credits = creditsWithExtended(catalog, state);
  zip.file("credits.txt", creditsToTxt(credits));
  zip.file("credits.csv", creditsToCsv(credits));
  const blob = await zip.generateAsync(ZIP_BLOB_OPTIONS);
  downloadZipBlob(
    blob,
    `lpc-extended_${state.bodyType}_${zipExportTimestamp()}.zip`,
  );
}

/** What "ZIP: Spritesheet + JSON + maps" bakes (the select next to it). */
let classicChoice: ClassicChoice = "all";
export const getClassicChoice = (): ClassicChoice => classicChoice;
export function setClassicChoice(v: string): void {
  if (v === "lpc" || v === "all") classicChoice = v;
}

/**
 * "ZIP: Spritesheet + JSON + maps": every action (LPC's own, plus the extended ones with
 * "all") drawn frame by frame into a plain sheet, its JSON, and its normal and relief maps
 * made with the .lpc maps' generator, plus the credits.
 */
export async function exportClassicZip(
  catalog: CatalogReader,
  state: State,
  choice: ClassicChoice = classicChoice,
): Promise<void> {
  const render = getExtendedRender();
  const doc = render && buildExtendedDocument(render, EXTENDED_IMAGE_NAME);
  const atlas = render?.region.atlas;
  if (!doc || !atlas) return;
  if (!guardZipExportEnvironment()) return;
  const layout = classicLayout(doc, choice);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  renderClassic(ctx, doc, atlas.canvas, layout);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // let the page breathe before the reliefs
  await new Promise((resolve) => setTimeout(resolve, 0));
  const maps = cellMaps(pixels, layoutCells(layout));
  const JSZip = (window as Window & { JSZip?: new () => ZipFolder }).JSZip!;
  const zip = new JSZip();
  zip.file(CLASSIC_IMAGE, pngBlob(await atlasPngBytes(canvas)));
  zip.file(
    CLASSIC_JSON,
    JSON.stringify(classicJson(doc, layout, choice), null, 1),
  );
  zip.file(CLASSIC_NORMAL, pngBlob(await rgbaPngBytes(maps.normal)));
  zip.file(CLASSIC_HEIGHT, pngBlob(await rgbaPngBytes(maps.height)));
  const credits = creditsWithExtended(catalog, state);
  zip.file("credits.txt", creditsToTxt(credits));
  zip.file("credits.csv", creditsToCsv(credits));
  const blob = await zip.generateAsync(ZIP_BLOB_OPTIONS);
  downloadZipBlob(
    blob,
    `lpc-spritesheet_${state.bodyType}_${choice}_${zipExportTimestamp()}.zip`,
  );
}

/** The Pixi v8 reader page, published next to index.html (see vite/vite-plugin-extended-viewer.ts). */
export const EXTENDED_VIEWER_URL = "extended-viewer.html";
/** The reader benchmark page, published next to index.html (see vite/vite-plugin-viewer-bench.ts). */
export const VIEWER_BENCH_URL = "viewer-bench.html";
/** The lit viewer page, published next to index.html (see vite/vite-plugin-light-viewer.ts). */
export const LIGHT_VIEWER_URL = "light-viewer.html";

/** Blob URLs handed to each page, released when that page is opened again. */
const tabObjectUrls = new Map<string, string[]>();

/**
 * Opens `page` in a new tab with the files `build` makes as blob URLs (they work from the
 * same origin). The tab is opened before the files are encoded so popup blockers see it as
 * part of the click; it is closed again when there is nothing to show.
 */
async function openWithFiles(
  page: string,
  build: () => Promise<{
    files: Record<string, Blob>;
    url: (urls: Record<string, string>) => string;
  } | null>,
): Promise<void> {
  const tab = window.open("", "_blank");
  const made = await build();
  if (!made) {
    tab?.close();
    return;
  }
  for (const url of tabObjectUrls.get(page) ?? []) URL.revokeObjectURL(url);
  const urls = Object.fromEntries(
    Object.entries(made.files).map(([key, blob]) => [
      key,
      URL.createObjectURL(blob),
    ]),
  );
  tabObjectUrls.set(page, Object.values(urls));
  const url = made.url(urls);
  if (tab) tab.location.href = url;
  else window.open(url, "_blank");
}

/** Viewer URL that loads the given PNG and JSON (blob: URLs work from the same origin). */
export function extendedViewerUrl(
  name: string,
  png: string,
  json: string,
): string {
  const query = new URLSearchParams({ name, png, json });
  return `${EXTENDED_VIEWER_URL}?${query.toString()}`;
}

/** "View in Pixi": opens the reader page in a new tab with the current character already loaded. */
export async function openExtendedViewer(name: string): Promise<void> {
  await openWithFiles(EXTENDED_VIEWER_URL, async () => {
    const files = await extendedExportFiles();
    return (
      files && {
        files: {
          png: files.png,
          json: new Blob([files.json], { type: "application/json" }),
        },
        url: (urls) => extendedViewerUrl(name, urls.png, urls.json),
      }
    );
  });
}

/**
 * Benchmark URL for the character: the extended PNG and JSON (layered crowds), the standard
 * spritesheet (baked crowds), and where the extended actions are baked in that sheet
 * (`baked`: their ids in row order, `bakedY`: the first row's y; `baked=` when none are).
 */
export function viewerBenchUrl(
  name: string,
  files: { png: string; json: string; sheet: string },
  baked: { ids: readonly string[]; y: number },
): string {
  const query = new URLSearchParams({
    name,
    png: files.png,
    json: files.json,
    sheet: files.sheet,
    baked: baked.ids.join(","),
    bakedY: String(baked.y),
  });
  return `${VIEWER_BENCH_URL}?${query.toString()}`;
}

/**
 * "Benchmark": opens the reader benchmark in a new tab with the current character, as the
 * extended export and as the spritesheet the "Spritesheet" button saves.
 */
export async function openViewerBench(name: string): Promise<void> {
  await openWithFiles(VIEWER_BENCH_URL, async () => {
    const files = await extendedExportFiles();
    const render = getExtendedRender();
    const sheet = await getCanvas().asyncMap(canvasToBlob);
    if (!files || !render || sheet.isErr()) return null;
    const baked = {
      ids: Object.keys(render.region.baked),
      y: render.offsetY,
    };
    return {
      files: {
        png: files.png,
        json: new Blob([files.json], { type: "application/json" }),
        sheet: sheet.value,
      },
      url: (urls) =>
        viewerBenchUrl(
          name,
          { png: urls.png, json: urls.json, sheet: urls.sheet },
          baked,
        ),
    };
  });
}

/** Lit viewer URL that loads the given PNG, JSON and lighting maps. */
export function lightViewerUrl(
  name: string,
  files: { png: string; json: string; normal: string; height: string },
): string {
  const query = new URLSearchParams({ name, ...files });
  return `${LIGHT_VIEWER_URL}?${query.toString()}`;
}

/**
 * "Luz 2.5D": opens the lit WebGL2 viewer in a new tab with the current character, its
 * lighting maps included.
 */
export async function openLightViewer(name: string): Promise<void> {
  await openWithFiles(LIGHT_VIEWER_URL, async () => {
    const files = await extendedExportFiles(true);
    if (!files?.maps) return null;
    return {
      files: {
        png: files.png,
        json: new Blob([files.json], { type: "application/json" }),
        normal: files.maps.normal,
        height: files.maps.height,
      },
      url: (urls) =>
        lightViewerUrl(name, {
          png: urls.png,
          json: urls.json,
          normal: urls.normal,
          height: urls.height,
        }),
    };
  });
}
