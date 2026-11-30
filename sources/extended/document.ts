// Builds the extended JSON that ships next to the atlas PNG of the extended export.

import {
  EXTENDED_DIRECTIONS,
  EXTENDED_FORMAT,
  groundPoint,
  EXTENDED_FORMAT_VERSION,
  type ExtendedDocument,
  type ExtendedMaps,
} from "./format.ts";
import { CELL } from "./pixels.ts";
import type { ExtendedRenderState } from "./state.ts";

export const EXTENDED_GENERATOR =
  "Universal-LPC-Spritesheet-Character-Generator-extended";

/** The document for the current render, or null when its atlas could not be built. */
export function buildExtendedDocument(
  render: ExtendedRenderState,
  imageName: string,
  /** The lighting maps that go with the atlas (their names and scale), when exported. */
  maps?: ExtendedMaps,
): ExtendedDocument | null {
  const { region } = render;
  const atlas = region.atlas;
  if (!atlas) return null;
  const actions: ExtendedDocument["actions"] = {};
  for (const id of atlas.order) {
    const action = atlas.actions[id];
    // every action says where the floor is, per direction (a frame's `points.ground`
    // overrides it)
    actions[id] = {
      ...action,
      ground: Object.fromEntries(
        EXTENDED_DIRECTIONS.map((dir) => [
          dir,
          action.ground?.[dir] ?? groundPoint(region.bodyType, dir),
        ]),
      ),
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
      camera: { view: "lpc", yIsHeight: true },
      ...(maps && { maps }),
    },
    pieces: atlas.pieces,
    frames: Object.fromEntries(
      Object.entries(atlas.frames).map(([name, parts]) => [
        name,
        parts.map((p) => ({ p })),
      ]),
    ),
    actions,
    ...(Object.keys(region.parts).length > 0 && { parts: region.parts }),
    credits: region.credits,
  };
}
