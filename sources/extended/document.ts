// Builds the extended JSON that ships next to the atlas PNG of the extended export.

import {
  EXTENDED_FORMAT,
  EXTENDED_FORMAT_VERSION,
  type ExtendedDocument,
} from "./format.ts";
import { CELL } from "./pixels.ts";
import type { ExtendedRenderState } from "./state.ts";

export const EXTENDED_GENERATOR =
  "Universal-LPC-Spritesheet-Character-Generator-extended";

/** The document for the current render, or null when its atlas could not be built. */
export function buildExtendedDocument(
  render: ExtendedRenderState,
  imageName: string,
): ExtendedDocument | null {
  const { region } = render;
  const atlas = region.atlas;
  if (!atlas) return null;
  const actions: ExtendedDocument["actions"] = {};
  for (const id of atlas.order) {
    actions[id] = {
      ...atlas.actions[id],
      source: region.actions[id] ? "extended" : "lpc",
    };
  }
  return {
    format: EXTENDED_FORMAT,
    version: EXTENDED_FORMAT_VERSION,
    meta: {
      image: imageName,
      size: { w: atlas.canvas.width, h: atlas.canvas.height },
      cell: CELL,
      bodyType: region.bodyType,
      generator: EXTENDED_GENERATOR,
      rotation: region.rotation,
    },
    pieces: atlas.pieces,
    frames: Object.fromEntries(
      Object.entries(atlas.frames).map(([name, parts]) => [
        name,
        parts.map((p) => ({ p })),
      ]),
    ),
    actions,
    credits: region.credits,
  };
}
