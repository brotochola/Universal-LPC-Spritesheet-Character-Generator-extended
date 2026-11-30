import type { Result, ResultAsync } from "neverthrow";
import { canvasToBlob } from "./canvas-utils.ts";
import type { Rgba } from "./normal-map.ts";
import { cellMaps, gridCells } from "../extended/classic-sheet.ts";
import { getCanvas, type CanvasNotInitialized } from "./renderer.ts";

type GetCanvasBlobFn = () => ResultAsync<Blob, CanvasNotInitialized>;

/**
 * Download canvas as PNG (exports the offscreen canvas directly).
 * `getCanvasBlobFunc` defaults to the real renderer canvas; tests inject a stub.
 */
export async function downloadAsPNG(
  filename: string = "character-spritesheet.png",
  getCanvasBlobFunc: GetCanvasBlobFn = () => getCanvas().asyncMap(canvasToBlob),
): Promise<void> {
  const blobResult = await getCanvasBlobFunc();
  if (blobResult.isErr()) {
    console.error("Error downloading PNG:", blobResult.error);
    return;
  }
  const url = URL.createObjectURL(blobResult.value);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadFile(
  content: string,
  filename: string,
  type: string = "text/plain",
): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function rgbaToPngBlob(img: Rgba): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas
    .getContext("2d")!
    .putImageData(
      new ImageData(new Uint8ClampedArray(img.data), img.width, img.height),
      0,
      0,
    );
  return canvasToBlob(canvas);
}

/**
 * Normal map and height map of the spritesheet, for 2D lighting (see
 * `normal-map.ts`): downloads `<basename>_n.png` and `<basename>_h.png`.
 * `getCanvasFunc` defaults to the real renderer canvas; tests inject one.
 */
export async function downloadNormalMaps(
  basename: string = "character-spritesheet",
  getCanvasFunc: () => Result<
    HTMLCanvasElement,
    CanvasNotInitialized
  > = getCanvas,
): Promise<void> {
  const result = getCanvasFunc();
  if (result.isErr()) {
    console.error("Error making the normal maps:", result.error);
    return;
  }
  const canvas = result.value;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || !canvas.width || !canvas.height) return;
  // let the button show that it is working before the long computation
  await new Promise((resolve) => setTimeout(resolve, 0));
  // the relief generator of the .lpc maps (extended/relief.ts), cell by cell
  const { normal, height } = cellMaps(
    ctx.getImageData(0, 0, canvas.width, canvas.height),
    gridCells(canvas.width, canvas.height),
  );
  for (const [suffix, img] of [
    ["n", normal],
    ["h", height],
  ] as const) {
    const url = URL.createObjectURL(await rgbaToPngBlob(img));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${basename}_${suffix}.png`;
    a.click();
    URL.revokeObjectURL(url);
  }
}
