// Types for the extended actions format.
//
// Two documents share the same frame/layer vocabulary:
//
// * `ExtendedDefinition` — what lives in the repo (`definitions/*.json`). Character
//   pieces are *recipes* (cut this part out of that source frame); props come from
//   a small atlas PNG.
// * `ExtendedDocument` — what the app exports next to its own PNG, an atlas where
//   every drawing appears once. Every piece is a rectangle inside that PNG, and
//   every action (LPC's own and the extended ones) is layers over those pieces.
//
// Frames are explicit: no tweens and no keyframes. A frame lists layers in draw
// order; each layer draws one piece with its own position, rotation and scale.

export const EXTENDED_FORMAT = "lpc-extended";
export const EXTENDED_FORMAT_VERSION = 2;

export const EXTENDED_DIRECTIONS = ["up", "left", "down", "right"] as const;
export type ExtendedDirection = (typeof EXTENDED_DIRECTIONS)[number];

/** `[x, y]` in pixels. */
export type Point = [number, number];
/** `[x, y, width, height]` in pixels. */
export type RectXYWH = [number, number, number, number];
/** `[x0, y0, x1, y1]` (x1/y1 exclusive), in 64x64 cell coordinates. */
export type RectBounds = [number, number, number, number];

/**
 * One layer of a frame.
 *
 * The piece rests at `at` (its top-left inside the 64x64 cell). The layer draws it
 * with its top-left at `at + (x, y)`, rotated by `r` degrees (clockwise, screen
 * space) and scaled by `sx`/`sy` around the piece `pivot`. Negative scale mirrors.
 *
 * Canvas: `translate(at + xy + pivot) rotate(r) scale(sx, sy) drawImage(piece, -pivot)`.
 * Pixi: `anchor = pivot / size`, `position = origin + at + xy + pivot`.
 */
export type ExtendedLayer = {
  p: string;
  x?: number;
  y?: number;
  r?: number;
  sx?: number;
  sy?: number;
  /** Alpha 0..1 (default 1). */
  a?: number;
};

export type ExtendedFrame = {
  /** Duration in milliseconds. */
  t: number;
  layers: ExtendedLayer[];
  /**
   * Named points in cell coordinates (e.g. `muzzle`), for game logic. `ground`, when
   * present, overrides the action's `ground` for this frame (the blast writes it on
   * every frame, the same point).
   */
  points?: Record<string, Point>;
  /** Named events fired when the frame starts (e.g. `fire`). */
  events?: string[];
  /**
   * Card pitch in degrees, for lighting: how far the character's card leans back
   * around its ground line (the row of `points.ground`, default `[32, 62]`). 0 (the
   * default) stands, 90 lies on the floor (a body seen from above), in between while
   * it goes down.
   */
  pitch?: number;
  /** Screen px the card's ground line is drawn above `points.ground` (a body in the air). */
  lift?: number;
};

/** Where the soles of LPC's standing frames touch the floor, by direction (cell px). */
export function groundPoint(bodyType: string, dir: ExtendedDirection): Point {
  if (dir === "left") return [bodyType === "female" ? 35 : 34, 62];
  if (dir === "right") return [bodyType === "female" ? 29 : 30, 62];
  return [32, 62];
}

export type ExtendedAction = {
  label: string;
  /**
   * The floor point the character stands on, per direction (cell coordinates): the feet
   * standing, and where they stood while the body is in the air or lying. The export
   * writes it on every action (`groundPoint()` unless the definition sets it); a frame's
   * `points.ground` overrides it.
   */
  ground?: Partial<Record<ExtendedDirection, Point>>;
  loop: boolean;
  /**
   * Looping actions only: the frame the loop restarts at (default 0), the same
   * index in every direction. The frames before it (the way into a held pose)
   * play once.
   */
  loopFrom?: number;
  directions: Record<ExtendedDirection, ExtendedFrame[]>;
};

// ---------------------------------------------------------------------------
// Definition (repo side)
// ---------------------------------------------------------------------------

export type PieceKind =
  | "lower"
  | "upper"
  | "arms"
  | "head"
  | "headback"
  | "body"
  | "gear"
  | "gearback"
  | "hair"
  | "face"
  | "frame";

/**
 * How to cut a character piece out of the composited character.
 *
 * * `head`: the head group (head, face, hair, hats, glasses...) of the source frame.
 * * `headback`: head-group layers drawn behind the body (long hair, ponytails).
 * * `gear` / `gearback`: backpacks, capes and quivers (in front of / behind the body).
 * * `frame`: a whole frame that is already in the standard sheet. Nothing is cut
 *   or copied: the exported piece points at that frame (e.g. `hurt` frame 5).
 * * `body`: the body group of the source frame, minus arm pixels inside `erase`
 *   and every pixel inside `whole`.
 * * `lower`: body group rows `>= cut`, with the swinging arms removed and the
 *   holes they leave in the legs filled from the neighbouring pixels.
 * * `upper`: body group rows `< cut` plus the arms below it, minus arm pixels in `erase`.
 * * `arms`: only the arm pixels (whole arms), optionally limited to `rects`, plus
 *   every pixel inside `whole`, minus everything inside `erase`.
 *
 * On the group kinds (`head`, `headback`, `gear`, `gearback`, `hair`, `face`)
 * `erase` drops everything inside the rects: a head cut at the neck, or the
 * long hair below it.
 */
export type PieceRecipe = {
  kind: PieceKind;
  anim: string;
  dir: ExtendedDirection;
  frame: number;
  cut?: number;
  erase?: RectBounds[];
  rects?: RectBounds[] | "all";
  /**
   * Areas taken (or removed) as a whole, not only the arm pixels: clothes such
   * as coat sleeves are wider than the bare arm the mask comes from.
   */
  whole?: RectBounds[];
  /** Pivot in cell coordinates (default: centre of the cell). */
  pivot?: Point;
  /**
   * Close gaps up to this many pixels wide inside the piece (see `fillGaps`):
   * holes LPC leaves in back hair or backpacks where an arm covered them, or
   * that a cut-out arm leaves in the torso (`body`/`upper`/`lower` only fill
   * where the arm was, so the gap between the legs stays).
   */
  fill?: number;
  /**
   * Move the pixels inside `rect` by `dy` rows; the rows they leave take the
   * row next to the rect (a face's eyes moved up, the cheek below fills in).
   */
  shift?: { rect: RectBounds; dy: number };
  /**
   * Drop the pixels the head covers in the source frame (the neck under the
   * chin): for a body drawn in front of its head (a head thrown back).
   */
  dropUnderHead?: boolean;
  /**
   * From this row down, keep only the pixels drawn over the body group of the
   * source frame: locks of long hair that LPC lets hang in the air beside a
   * pose (meant to lie over an arm or a weapon) are dropped.
   */
  onBody?: number;
};

export type PropPiece = { rect: RectXYWH; pivot: Point };

export type CreditEntry = {
  file: string;
  notes: string;
  authors: string[];
  licenses: string[];
  urls: string[];
};

export type MaskReference = {
  /** Base body folder (unrecoloured), e.g. `body/bodies/male/`. */
  body: string;
  /** Reference clothes that cover the torso, legs and feet but leave forearms bare. */
  clothes: string[];
  /** Rows of each cell where arm pixels can appear: `[from, to)`. */
  rows: [number, number];
};

/**
 * Pieces no action plays, for the game to move itself (a particle system): per
 * direction, the fragments by name (`head`, `lforearm`...), each the pieces drawn
 * together, in draw order. Drawn where they rest (no transform) the fragments, in
 * their order, are the frame they were cut from.
 */
export type ExtendedParts = Record<ExtendedDirection, Record<string, string[]>>;

export type ExtendedBodyTypeDefinition = {
  pieces: Record<string, PieceRecipe>;
  /** Sets of loose pieces by name (`blown`: the character blown apart). */
  parts?: Record<string, ExtendedParts>;
  actions: Record<string, ExtendedAction>;
};

export type ExtendedDefinition = {
  id: string;
  generatedBy?: string;
  props: {
    image: string;
    pieces: Record<string, PropPiece>;
    credits: CreditEntry[];
  };
  maskReference: Record<string, MaskReference>;
  /** Actions in display order. `bake: false` = described by the JSON only, no baked rows. */
  /**
   * `bake: false`: no rows in the spritesheet. `seams: false`: the gaps between
   * pieces are meant (a character blown apart): they are not closed.
   */
  actions: { id: string; label: string; bake?: boolean; seams?: boolean }[];
  bodyTypes: Record<string, ExtendedBodyTypeDefinition>;
};

// ---------------------------------------------------------------------------
// Exported document (game side)
// ---------------------------------------------------------------------------

/** A piece inside the exported PNG. Several pieces can share a rect (same drawing). */
export type ExportedPiece = {
  rect: RectXYWH;
  /** Rest position of the piece's top-left inside the 64x64 cell. */
  at: Point;
  pivot: Point;
};

export type ExportedAction = ExtendedAction & {
  /** `lpc`: an animation of the standard sheet; `extended`: one of this fork's. */
  source: "lpc" | "extended";
};

/**
 * Lighting maps of the atlas: two PNGs with the same size and rects as it, so a piece's
 * UVs read its normal and relief too.
 *
 * - `normal`: RGB the card-space normal (x along the sprite's width, y up the sprite,
 *   z out of the sprite towards the camera), each 0..255 = -1..+1; A the atlas alpha.
 * - `height`: R = G = B the relief, how far the pixel bulges out of its card along the
 *   camera ray, in px × `heightScale` (8 bits); A the atlas alpha.
 *
 * Pre-turned pieces have their normals turned with them; a layer's own `r`, `sx`, `sy`
 * and the frame's `pitch` are applied by the reader.
 */
export type ExtendedMaps = {
  normal: string;
  height: string;
  heightScale: number;
  space: "card";
};

export type ExtendedDocument = {
  format: typeof EXTENDED_FORMAT;
  version: typeof EXTENDED_FORMAT_VERSION;
  meta: {
    image: string;
    size: { w: number; h: number };
    cell: number;
    bodyType: string;
    generator: string;
    /**
     * How layers turned by other than quarter turns were drawn: "nearest" (they
     * keep `r`), or the method that pre-turned them into pieces ("rotsprite"...).
     */
    rotation?: string;
    /** Lighting maps with the same layout as the atlas (optional; see `ExtendedMaps`). */
    maps?: ExtendedMaps;
  };
  /** Every piece, by name: `walk_up_3.head`, `run_left_2.lower`, `shotgun`... */
  pieces: Record<string, ExportedPiece>;
  /**
   * Every frame of the standard sheet by its usual name (`walk_down_0`, `hurt_3`...),
   * as layers: also the ones no action plays (the standing `walk_*_0`).
   */
  frames: Record<string, ExtendedLayer[]>;
  /** Every action, frame by frame: the extended ones first, then LPC's own. */
  actions: Record<string, ExportedAction>;
  /**
   * Loose pieces no action plays, by set (`blown`: the standing character cut into a
   * dozen fragments, for a particle system); see `ExtendedParts`. Their pieces are in
   * `pieces` (and in the lighting maps) like any other.
   */
  parts?: Record<string, ExtendedParts>;
  credits: CreditEntry[];
};
