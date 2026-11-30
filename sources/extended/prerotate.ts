// Pre-turned pieces: every layer drawn at an angle that is not a quarter turn
// becomes a piece already turned with the chosen method (rotate.ts), and the layer
// loses its `r` (and its mirroring), so readers draw it as it is.
//
// The layers of one frame that turn together (same angle, mirroring and offset,
// and the same pivot in the cell: the parts of one LPC frame in a fall) are turned
// as one image, so their edges match, and the result is split back into one piece
// per layer: each pixel goes to the layer that showed it before turning (the top
// one where they overlap). The layers keep their places in the frame, so the
// drawing order does not change.

import type { ExtendedAction, ExtendedLayer, Point } from "./format.ts";
import { turnNormals, type PieceMaps } from "./piece-maps.ts";
import { makeRgba, type Rgba } from "./pixels.ts";
import { isQuarterTurn, rotateNearest, type Rotated } from "./rotate.ts";

/**
 * A piece as the atlas stores it: pixels, rest position in the cell, pivot, and its
 * lighting maps when the atlas makes them (turned with the piece).
 */
export type RestingPiece = {
  image: Rgba;
  at: Point;
  pivot: Point;
  maps?: PieceMaps;
};

export type RotateFn = (src: Rgba, angle: number, pivot: Point) => Rotated;

type Turning = { layer: ExtendedLayer; index: number; piece: RestingPiece };

const turns = (layer: ExtendedLayer): boolean =>
  !!layer.r &&
  !isQuarterTurn(layer.r) &&
  Math.abs(layer.sx ?? 1) === 1 &&
  Math.abs(layer.sy ?? 1) === 1;

/** Mirror `img` around `pivot` (in its own pixels) along x and/or y. */
function mirror(img: Rgba, pivot: Point, mx: boolean, my: boolean): Rotated {
  if (!mx && !my) return { image: img, pivot };
  const { width: w, height: h } = img;
  const out = makeRgba(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = ((my ? h - 1 - y : y) * w + (mx ? w - 1 - x : x)) * 4;
      out.data.set(img.data.subarray(s, s + 4), d);
    }
  }
  return {
    image: out,
    pivot: [mx ? w - pivot[0] : pivot[0], my ? h - pivot[1] : pivot[1]],
  };
}

/** The group drawn unturned in one image, and which layer shows each pixel. */
function compose(group: readonly Turning[]): {
  image: Rgba;
  owner: Rgba;
  pivot: Point;
  maps: PieceMaps | null;
} {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const { piece } of group) {
    x0 = Math.min(x0, piece.at[0]);
    y0 = Math.min(y0, piece.at[1]);
    x1 = Math.max(x1, piece.at[0] + piece.image.width);
    y1 = Math.max(y1, piece.at[1] + piece.image.height);
  }
  const image = makeRgba(x1 - x0, y1 - y0);
  const owner = makeRgba(x1 - x0, y1 - y0);
  const maps = group.every((g) => g.piece.maps)
    ? { normal: makeRgba(x1 - x0, y1 - y0), height: makeRgba(x1 - x0, y1 - y0) }
    : null;
  group.forEach(({ piece }, k) => {
    const { image: src, at } = piece;
    for (let y = 0; y < src.height; y++) {
      for (let x = 0; x < src.width; x++) {
        const s = (y * src.width + x) * 4;
        if (src.data[s + 3] === 0) continue;
        const d = ((at[1] - y0 + y) * image.width + at[0] - x0 + x) * 4;
        image.data.set(src.data.subarray(s, s + 4), d);
        owner.data[d] = k + 1; // the later layer is drawn on top
        owner.data[d + 3] = 255;
        if (maps && piece.maps) {
          maps.normal.data.set(piece.maps.normal.data.subarray(s, s + 4), d);
          maps.height.data.set(piece.maps.height.data.subarray(s, s + 4), d);
        }
      }
    }
  });
  const p = group[0].piece;
  return {
    image,
    owner,
    pivot: [p.at[0] + p.pivot[0] - x0, p.at[1] + p.pivot[1] - y0],
    maps,
  };
}

/** Turn a group of layers; one piece per layer (null when it shows nothing). */
function turnGroup(
  group: readonly Turning[],
  rotate: RotateFn,
): (RestingPiece | null)[] {
  const { layer } = group[0];
  const angle = layer.r!;
  const mx = (layer.sx ?? 1) < 0;
  const my = (layer.sy ?? 1) < 0;
  const composed = compose(group);
  const art = mirror(composed.image, composed.pivot, mx, my);
  const owners = mirror(composed.owner, composed.pivot, mx, my);
  const turned = rotate(art.image, angle, art.pivot);
  const who = rotateNearest(owners.image, angle, owners.pivot);
  const out = turned.image;
  // the two frames match when the pivots do (same source size and pivot)
  const dx = Math.round(who.pivot[0] - turned.pivot[0]);
  const dy = Math.round(who.pivot[1] - turned.pivot[1]);
  const ownerAt = (x: number, y: number): number => {
    const ox = x + dx;
    const oy = y + dy;
    if (ox < 0 || oy < 0 || ox >= who.image.width || oy >= who.image.height)
      return 0;
    return who.image.data[(oy * who.image.width + ox) * 4];
  };
  const parts = group.map(() => makeRgba(out.width, out.height));
  // the maps turn nearest-neighbour, in the owners' frame; then their vectors turn
  let maps: { src: PieceMaps; out: PieceMaps } | null = null;
  if (composed.maps) {
    const n = mirror(composed.maps.normal, composed.pivot, mx, my).image;
    const h = mirror(composed.maps.height, composed.pivot, mx, my).image;
    maps = {
      src: {
        normal: rotateNearest(n, angle, owners.pivot).image,
        height: rotateNearest(h, angle, owners.pivot).image,
      },
      out: {
        normal: makeRgba(out.width, out.height),
        height: makeRgba(out.width, out.height),
      },
    };
  }
  /** Offset into the turned owners (and maps) of the nearest pixel a layer covered. */
  const covered = (x: number, y: number): Point | null => {
    for (let r = 0; r <= 2; r++) {
      for (let j = -r; j <= r; j++) {
        for (let l = -r; l <= r; l++) if (ownerAt(x + l, y + j)) return [l, j];
      }
    }
    return null;
  };
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const i = (y * out.width + x) * 4;
      if (out.data[i + 3] === 0) continue;
      // smoothing can reach a pixel no layer covered: take the nearest owner
      const off = covered(x, y);
      const [ox, oy] = off ?? [0, 0];
      const k = off ? ownerAt(x + ox, y + oy) : group.length;
      parts[k - 1].data.set(out.data.subarray(i, i + 4), i);
      if (maps && off) {
        const s = ((y + oy + dy) * who.image.width + x + ox + dx) * 4;
        maps.out.normal.data.set(maps.src.normal.data.subarray(s, s + 4), i);
        maps.out.height.data.set(maps.src.height.data.subarray(s, s + 4), i);
      }
    }
  }
  if (maps) turnNormals(maps.out.normal, angle, mx, my);
  const pivotCell: Point = [
    group[0].piece.at[0] + group[0].piece.pivot[0],
    group[0].piece.at[1] + group[0].piece.pivot[1],
  ];
  return parts.map((img) => {
    let bx0 = img.width;
    let by0 = img.height;
    let bx1 = -1;
    let by1 = -1;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (img.data[(y * img.width + x) * 4 + 3] === 0) continue;
        bx0 = Math.min(bx0, x);
        by0 = Math.min(by0, y);
        bx1 = Math.max(bx1, x);
        by1 = Math.max(by1, y);
      }
    }
    if (bx1 < 0) return null;
    const w = bx1 - bx0 + 1;
    const h = by1 - by0 + 1;
    const image = makeRgba(w, h);
    for (let y = 0; y < h; y++) {
      const s = ((by0 + y) * img.width + bx0) * 4;
      image.data.set(img.data.subarray(s, s + w * 4), y * w * 4);
    }
    const pivot: Point = [turned.pivot[0] - bx0, turned.pivot[1] - by0];
    const cut = (from: Rgba): Rgba => {
      const c = makeRgba(w, h);
      for (let y = 0; y < h; y++) {
        const s = ((by0 + y) * from.width + bx0) * 4;
        c.data.set(from.data.subarray(s, s + w * 4), y * w * 4);
      }
      return c;
    };
    return {
      image,
      pivot,
      at: [pivotCell[0] - pivot[0], pivotCell[1] - pivot[1]],
      ...(maps && {
        maps: { normal: cut(maps.out.normal), height: cut(maps.out.height) },
      }),
    };
  });
}

/** The layer without its turn and mirroring, drawing `p`. */
function unturned(layer: ExtendedLayer, p: string): ExtendedLayer {
  const out: ExtendedLayer = { ...layer, p };
  delete out.r;
  delete out.sx;
  delete out.sy;
  return out;
}

/**
 * Replace, in the actions `ids`, every turned layer by a pre-turned piece.
 * `addPiece(base, piece)` stores a piece and returns its name. Returns how many
 * distinct groups were turned (a group used again is turned once).
 */
export function preRotateActions(
  actions: Record<string, ExtendedAction>,
  ids: readonly string[],
  getPiece: (name: string) => RestingPiece | null,
  addPiece: (base: string, piece: RestingPiece) => string,
  rotate: RotateFn,
  tag: string,
): number {
  const done = new Map<string, (string | null)[]>();
  for (const id of ids) {
    const action = actions[id];
    if (!action) continue;
    for (const frames of Object.values(action.directions)) {
      frames.forEach((frame, f) => {
        const groups = new Map<string, Turning[]>();
        frame.layers.forEach((layer, index) => {
          if (!turns(layer)) return;
          const piece = getPiece(layer.p);
          if (!piece) return;
          const key = [
            layer.r,
            layer.sx ?? 1,
            layer.sy ?? 1,
            layer.x ?? 0,
            layer.y ?? 0,
            piece.at[0] + piece.pivot[0],
            piece.at[1] + piece.pivot[1],
          ].join();
          const list = groups.get(key) ?? [];
          list.push({ layer, index, piece });
          groups.set(key, list);
        });
        if (!groups.size) return;
        const layers: (ExtendedLayer | null)[] = [...frame.layers];
        for (const group of groups.values()) {
          const l = group[0].layer;
          const signature = [
            l.r,
            l.sx ?? 1,
            l.sy ?? 1,
            ...group.map((g) => g.layer.p),
          ].join("|");
          let names = done.get(signature);
          if (!names) {
            const suffix = `@${tag}${Math.round(l.r!)}${(l.sx ?? 1) < 0 ? "x" : ""}${(l.sy ?? 1) < 0 ? "y" : ""}`;
            names = turnGroup(group, rotate).map((piece, k) =>
              piece ? addPiece(`${group[k].layer.p}${suffix}`, piece) : null,
            );
            done.set(signature, names);
          }
          group.forEach((g, k) => {
            const name = names[k];
            layers[g.index] = name ? unturned(g.layer, name) : null;
          });
        }
        frames[f] = {
          ...frame,
          layers: layers.filter((l): l is ExtendedLayer => l !== null),
        };
      });
    }
  }
  return done.size;
}
