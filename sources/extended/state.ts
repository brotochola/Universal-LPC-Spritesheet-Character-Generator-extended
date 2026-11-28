// The extended region of the last main-canvas render: where it sits in the
// spritesheet and what it contains. Read by the preview and the exporters.

import type { ExtendedRegion } from "./build.ts";
import type { PieceSource } from "./draw.ts";
import type { CreditEntry, ExtendedAction } from "./format.ts";

export type ExtendedRenderState = {
  region: ExtendedRegion;
  /** Y of the region's top inside the full spritesheet. */
  offsetY: number;
  sheetWidth: number;
  sheetHeight: number;
};

let current: ExtendedRenderState | null = null;

/**
 * Off until the app bootstrap (`main.ts`) turns it on, so specs that render
 * the standard sheet are not affected by the extended region.
 */
let enabled = false;

export function setExtendedActionsEnabled(value: boolean): void {
  enabled = value;
  if (!value) current = null;
}

export function isExtendedActionsEnabled(): boolean {
  return enabled;
}

export function setExtendedRender(state: ExtendedRenderState | null): void {
  current = state;
}

export function getExtendedRender(): ExtendedRenderState | null {
  return current;
}

/** Credits for the extended props, shaped like `getAllCredits` entries. */
export function extendedCredits(
  bodyType: string,
): (CreditEntry & { fileName: string })[] {
  if (!current || current.region.bodyType !== bodyType) return [];
  return current.region.credits.map((c) => ({
    ...c,
    fileName: `${c.file}.png`,
  }));
}

/**
 * An extended action of the current render as exported: layers over the atlas
 * pieces (frames of the standard sheet already split into parts).
 */
export function extendedAction(
  render: ExtendedRenderState,
  id: string,
): ExtendedAction | null {
  return render.region.atlas?.actions[id] ?? null;
}

/** Every piece of the extended export as a drawable source inside the atlas canvas. */
export function extendedPieceSources(
  render: ExtendedRenderState,
): Record<string, PieceSource> {
  const atlas = render.region.atlas;
  const sources: Record<string, PieceSource> = {};
  if (!atlas) return sources;
  for (const [name, p] of Object.entries(atlas.pieces)) {
    sources[name] = { image: atlas.canvas, ...p };
  }
  return sources;
}
