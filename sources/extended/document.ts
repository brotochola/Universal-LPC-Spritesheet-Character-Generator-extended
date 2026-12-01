// Builds the extended JSON that ships next to the atlas PNG of the extended export.

import {
  EXTENDED_DIRECTIONS,
  EXTENDED_FORMAT,
  groundPoint,
  EXTENDED_FORMAT_VERSION,
  type ExtendedDocument,
  type ExtendedFileDocument,
  type ExtendedFileFrame,
  type ExtendedFileStep,
  type ExtendedLayer,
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

/** A layer with its keys in one order, so identical layers compare equal as JSON. */
function canonicalLayer(l: ExtendedLayer): ExtendedLayer {
  const out: ExtendedLayer = { p: l.p };
  for (const k of ["x", "y", "r", "sx", "sy", "a"] as const)
    if (l[k] !== undefined) out[k] = l[k];
  return out;
}

/**
 * The document as the file stores it (version 3): every frame once in `frames` (LPC's
 * standard frames by name, then the extended ones as `<action>_<dir>_<i>`; identical
 * frames shared, the first name kept), and actions as steps `{ f, t, events }`.
 */
export function toFileDocument(doc: ExtendedDocument): ExtendedFileDocument {
  const frames: Record<string, ExtendedFileFrame> = {};
  const byKey = new Map<string, string>();
  const add = (base: string, frame: ExtendedFileFrame): string => {
    const layers = frame.layers.map(canonicalLayer);
    const points = frame.points
      ? Object.fromEntries(
          Object.entries(frame.points).sort(([a], [b]) => a.localeCompare(b)),
        )
      : undefined;
    const key = JSON.stringify([layers, points ?? null]);
    const known = byKey.get(key);
    if (known) return known;
    let id = base;
    for (let k = 2; frames[id]; k++) id = `${base}#${k}`;
    frames[id] = { layers, ...(points && { points }) };
    byKey.set(key, id);
    return id;
  };
  for (const [name, layers] of Object.entries(doc.frames))
    add(name, { layers });
  const actions: ExtendedFileDocument["actions"] = {};
  for (const [id, action] of Object.entries(doc.actions)) {
    const directions = {} as Record<
      (typeof EXTENDED_DIRECTIONS)[number],
      ExtendedFileStep[]
    >;
    for (const dir of EXTENDED_DIRECTIONS) {
      directions[dir] = (action.directions[dir] ?? []).map((frame, i) => ({
        f: add(`${id}_${dir}_${i}`, frame),
        t: frame.t,
        ...(frame.events?.length && { events: frame.events }),
      }));
    }
    actions[id] = { ...action, directions };
  }
  return { ...doc, version: EXTENDED_FORMAT_VERSION, frames, actions };
}
