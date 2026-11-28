// The rotation methods that bake turned pieces into the atlas (see prerotate.ts).
// "nearest" is not here: with it the layers keep their angle and the canvas or
// the game turns them while drawing.

import { cleanEdge } from "./clean-edge.ts";
import type { RotateFn } from "./prerotate.ts";
import {
  ROTATION_METHODS,
  rotateBilinear,
  rotSprite,
  type RotationMethod,
} from "./rotate.ts";

export const ROTATORS: Partial<Record<RotationMethod, RotateFn>> = {
  bilinear: rotateBilinear,
  rotsprite: rotSprite,
  // the dark highest colour: LPC art is outlined in near-black
  cleanedge: (src, angle, pivot) => cleanEdge(src, angle, pivot),
};

/** What a new character uses: pixel-art rotation baked into the atlas. */
export const APP_DEFAULT_ROTATION: RotationMethod = "rotsprite";

/** Methods the app offers: nearest, then every one with a baker. */
export const availableRotationMethods = (): RotationMethod[] =>
  ROTATION_METHODS.filter((m) => m === "nearest" || ROTATORS[m]);

/** `method` when the app can use it, else the default. */
export const usableRotation = (method: unknown): RotationMethod =>
  availableRotationMethods().find((m) => m === method) ?? APP_DEFAULT_ROTATION;

export const ROTATION_LABELS: Record<RotationMethod, string> = {
  nearest: "Nearest (turned while drawing)",
  bilinear: "Bilinear (smooth)",
  rotsprite: "RotSprite (pixel art)",
  cleanedge: "cleanEdge (pixel art)",
};
