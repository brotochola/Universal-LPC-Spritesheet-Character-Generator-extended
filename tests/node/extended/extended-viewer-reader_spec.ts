// The Pixi v8 reader of tools/extended-viewer/index.html (ExtendedSheet, ExtendedCharacter,
// createLayerContainer), run against a stand-in for the few Pixi classes it uses.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const VIEWER = fileURLToPath(
  new URL("../../../tools/extended-viewer/index.html", import.meta.url),
);

class Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
  constructor(x: number, y: number, width: number, height: number) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }
}
class TextureStyle {
  updates = 0;
  update(): void {
    this.updates++;
  }
}
class TextureSource {
  scaleMode = "linear";
  style = new TextureStyle();
}
class Texture {
  static EMPTY = new Texture({ source: new TextureSource() });
  source: TextureSource;
  frame: Rectangle | null;
  constructor(options: { source: TextureSource; frame?: Rectangle }) {
    this.source = options.source;
    this.frame = options.frame ?? null;
  }
  static from(_image: unknown): Texture {
    return new Texture({ source: new TextureSource() });
  }
}
class Particle {
  texture: Texture = Texture.EMPTY;
  anchorX = 0;
  anchorY = 0;
  x = 0;
  y = 0;
  scaleX = 1;
  scaleY = 1;
  rotation = 0;
  alphaWrites = 0;
  #alpha = 1;
  get alpha(): number {
    return this.#alpha;
  }
  set alpha(value: number) {
    this.alphaWrites++;
    this.#alpha = Math.min(Math.max(value, 0), 1);
  }
  constructor(options: Record<string, unknown>) {
    Object.assign(this, options);
  }
}
class ParticleContainer {
  texture: Texture | null;
  dynamicProperties: Record<string, boolean>;
  particleChildren: Particle[] = [];
  constructor(
    options: {
      texture?: Texture;
      dynamicProperties?: Record<string, boolean>;
    } = {},
  ) {
    this.texture = options.texture ?? null;
    this.dynamicProperties = options.dynamicProperties ?? {};
  }
  addParticle(...particles: Particle[]): void {
    this.particleChildren.push(...particles);
  }
}

type Frame = { t: number; layers: { p: string }[]; events?: string[] };
type Clip = { duration: number; loop: boolean; frames: Frame[] };
type Piece = { texture: Texture };
type Sheet = {
  scaleMode: string;
  texture: Texture;
  source: TextureSource;
  maxLayers: number;
  pieces: Record<string, Piece>;
  frames(action: string, dir: string): Frame[];
  frameIndexAt(action: string, dir: string, ms: number): number;
  clip(action: string, dir: string): Clip;
  layersFor(...actions: string[]): number;
};
type Character = {
  x: number;
  y: number;
  particles: Particle[];
  clip: Clip | null;
  time: number;
  index: number;
  readonly frame: Frame | null;
  show(frame: Frame): void;
  play(action: string, dir: string, ms?: number): Character;
  update(deltaMs: number): boolean;
};
type Reader = {
  ExtendedSheet: new (doc: unknown, image: unknown) => Sheet;
  ExtendedCharacter: new (
    sheet: Sheet,
    container: ParticleContainer,
    layers?: number,
  ) => Character;
  createLayerContainer(sheet?: Sheet): ParticleContainer;
};

/** The reader block of the viewer page, its imports replaced by the stand-ins above. */
function loadReader(): Reader {
  const html = fs.readFileSync(VIEWER, "utf8");
  const start = html.indexOf('<script type="module" id="app">');
  const end = html.indexOf("// ===== READER END =====");
  assert.ok(start > 0 && end > start, "reader block markers");
  const code = html
    .slice(html.indexOf(">", start) + 1, end)
    .replace(/^\s*import[\s\S]*?from\s+"[^"]+";/gm, "");
  const factory = new Function(
    "Particle",
    "ParticleContainer",
    "Rectangle",
    "Texture",
    `${code}\nreturn { ExtendedSheet, ExtendedCharacter, createLayerContainer };`,
  ) as (...pixi: unknown[]) => Reader;
  return factory(Particle, ParticleContainer, Rectangle, Texture);
}

const reader = loadReader();

function doc(): unknown {
  const walk = [
    { t: 100, layers: [{ p: "a.body" }, { p: "a.head" }] },
    { t: 50, layers: [{ p: "a.body", y: 1 }, { p: "b.head" }] },
  ];
  return {
    format: "lpc-extended",
    version: 2,
    meta: { image: "x.png", size: { w: 80, h: 40 }, cell: 64 },
    pieces: {
      "a.body": { rect: [0, 0, 20, 30], at: [22, 30], pivot: [10, 30] },
      "a.head": { rect: [20, 0, 16, 16], at: [24, 14], pivot: [8, 16] },
      "b.head": { rect: [20, 0, 16, 16], at: [24, 15], pivot: [8, 16] },
      gun: { rect: [40, 0, 30, 6], at: [0, 0], pivot: [5, 3] },
    },
    frames: {},
    actions: {
      walk: {
        label: "Walk",
        loop: true,
        source: "lpc",
        directions: { up: walk, left: walk, down: walk, right: walk },
      },
      wave: {
        label: "Wave",
        loop: true,
        loopFrom: 1,
        source: "extended",
        directions: {
          down: [
            { t: 100, layers: [{ p: "a.body" }], events: ["raise"] },
            { t: 50, layers: [{ p: "a.head" }], events: ["hold"] },
            { t: 30, layers: [{ p: "b.head" }] },
          ],
        },
      },
      shoot: {
        label: "Shoot",
        loop: false,
        source: "extended",
        directions: {
          right: [
            {
              t: 60,
              layers: [
                { p: "a.body" },
                { p: "gun", x: 30, y: 20, r: -90, sx: -1, a: 0.5 },
                { p: "a.head" },
              ],
              events: ["fire"],
            },
            { t: 40, layers: [{ p: "a.body" }, { p: "missing" }] },
          ],
        },
      },
    },
    credits: [],
  };
}

function setup(): { sheet: Sheet; container: ParticleContainer; c: Character } {
  const sheet = new reader.ExtendedSheet(doc(), {});
  const container = reader.createLayerContainer(sheet);
  const c = new reader.ExtendedCharacter(sheet, container);
  c.x = 100;
  c.y = 40;
  return { sheet, container, c };
}

/** Collapsed (no pixels), anchored at 1 so Pixi's upload never sees -0 * width. */
const hidden = (p: Particle): boolean =>
  p.scaleX === 0 && p.scaleY === 0 && p.anchorX === 1 && p.anchorY === 1;

test("frameIndexAt loops, or holds the last frame of a one-shot action", () => {
  const { sheet } = setup();
  const walk = [0, 99, 100, 149, 150, 249, 250, 299, 300].map((ms) =>
    sheet.frameIndexAt("walk", "down", ms),
  );
  assert.deepEqual(walk, [0, 0, 1, 1, 0, 0, 1, 1, 0]);
  const shoot = [0, 59, 60, 99, 100, 5000].map((ms) =>
    sheet.frameIndexAt("shoot", "right", ms),
  );
  assert.deepEqual(shoot, [0, 0, 1, 1, 1, 1]);
  assert.equal(sheet.clip("walk", "down").duration, 150);
  assert.equal(sheet.clip("walk", "down"), sheet.clip("walk", "down"));
  assert.throws(
    () => sheet.clip("walk", "north"),
    /No action walk facing north/,
  );
});

test("a loop with loopFrom plays the frames before it once", () => {
  const { sheet } = setup();
  const wave = [0, 99, 100, 149, 150, 179, 180, 229, 230, 260].map((ms) =>
    sheet.frameIndexAt("wave", "down", ms),
  );
  assert.deepEqual(wave, [0, 0, 1, 1, 2, 2, 1, 1, 2, 1]);
});

test("pieces that share a rect share one Texture", () => {
  const { sheet } = setup();
  assert.equal(sheet.pieces["a.head"].texture, sheet.pieces["b.head"].texture);
  assert.notEqual(
    sheet.pieces["a.head"].texture,
    sheet.pieces["a.body"].texture,
  );
  assert.equal(sheet.pieces["gun"].texture.source, sheet.source);
});

test("pixel art by default; scaleMode switches the filter of a texture already uploaded", () => {
  const { sheet } = setup();
  assert.equal(sheet.scaleMode, "nearest");
  assert.equal(sheet.source.style.updates, 0);
  sheet.scaleMode = "linear";
  assert.equal(sheet.source.scaleMode, "linear");
  assert.equal(sheet.scaleMode, "linear");
  assert.equal(
    sheet.source.style.updates,
    1,
    "the style tells the GPU texture",
  );
});

test("show() places every layer as the format says and collapses the spare particles", () => {
  const { sheet, c } = setup();
  assert.equal(sheet.maxLayers, 3);
  assert.equal(c.particles.length, 3);
  c.show(sheet.frames("shoot", "right")[0]);
  const [body, gun, head] = c.particles;
  assert.equal(body.texture, sheet.pieces["a.body"].texture);
  assert.deepEqual(
    [body.anchorX, body.anchorY, body.x, body.y, body.rotation],
    [0.5, 1, 100 + 22 + 10, 40 + 30 + 30, 0],
  );
  assert.deepEqual(
    [
      gun.anchorX,
      gun.anchorY,
      gun.x,
      gun.y,
      gun.rotation,
      gun.scaleX,
      gun.scaleY,
      gun.alpha,
    ],
    [5 / 30, 0.5, 100 + 5 + 30, 40 + 3 + 20, (-90 * Math.PI) / 180, -1, 1, 0.5],
  );
  assert.equal(head.texture, sheet.pieces["a.head"].texture);

  c.show(sheet.frames("shoot", "right")[1]); // two layers, the second has no piece
  assert.ok(!hidden(body));
  assert.ok(hidden(gun), "a layer without a piece is hidden");
  assert.ok(hidden(head), "particles past the frame's layers are hidden");

  c.show(sheet.frames("walk", "down")[1]);
  assert.equal(body.y, 40 + 30 + 30 + 1);
  assert.equal(gun.texture, sheet.pieces["b.head"].texture);
  assert.equal(gun.y, 40 + 15 + 16);
  assert.equal(gun.alpha, 1);
});

test("play() and update() advance the action and only redraw on a new frame or a move", () => {
  const { c } = setup();
  // a getter: read it through a function so the assertion below does not narrow it
  const frame = (): Frame | null => c.frame;
  assert.equal(frame(), null);
  assert.equal(c.update(16), false, "nothing to play yet");
  c.play("walk", "down", 90);
  assert.equal(c.index, 0);
  const [body] = c.particles;
  body.x = -1; // a redraw would put it back
  assert.equal(c.update(5), false);
  assert.equal(body.x, -1, "same frame, same place: no writes");
  assert.equal(c.update(5), true, "frame 1 starts at 100 ms");
  assert.equal(c.index, 1);
  assert.equal(frame(), c.clip?.frames[1]);
  assert.equal(body.x, 132);
  c.x += 10;
  assert.equal(c.update(0), false);
  assert.equal(body.x, 142, "moving the character redraws it");
  const writes = body.alphaWrites;
  c.update(50);
  assert.equal(c.index, 0);
  assert.equal(body.alphaWrites, writes, "alpha is only set when it changes");

  c.play("shoot", "right");
  assert.deepEqual(frame()?.events, ["fire"]);
  c.update(10_000);
  assert.equal(c.index, 1, "one-shot actions hold their last frame");
});

test("the container binds the sheet's texture; one container per PNG", () => {
  const { sheet, container } = setup();
  assert.equal(container.texture, sheet.texture);
  assert.deepEqual(container.dynamicProperties, {
    position: true,
    rotation: true,
    vertex: true,
    uvs: true,
    color: true,
  });
  const bare = reader.createLayerContainer();
  assert.equal(bare.texture, null);
  new reader.ExtendedCharacter(sheet, bare);
  assert.equal(bare.texture, sheet.texture, "set by the first character");
  for (const p of bare.particleChildren) {
    assert.equal(p.texture, sheet.texture);
    assert.ok(hidden(p));
  }
  const other = new reader.ExtendedSheet(doc(), {});
  assert.throws(
    () => new reader.ExtendedCharacter(other, container),
    /One ParticleContainer per PNG/,
  );
});

test("a pool sized to the actions a character plays", () => {
  const { sheet, container } = setup();
  assert.equal(sheet.layersFor("walk"), 2);
  assert.equal(sheet.layersFor("walk", "shoot"), 3);
  const walker = new reader.ExtendedCharacter(
    sheet,
    container,
    sheet.layersFor("walk"),
  );
  assert.equal(walker.particles.length, 2);
  assert.equal(container.particleChildren.length, 3 + 2);
  walker.play("walk", "down");
  assert.ok(walker.particles.every((p) => !hidden(p)));
  walker.show(sheet.frames("shoot", "right")[0]); // 3 layers: the last one is dropped
  assert.equal(walker.particles[1].texture, sheet.pieces["gun"].texture);
});
