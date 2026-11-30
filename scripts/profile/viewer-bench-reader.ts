/**
 * The parts of Pixi v8 and of the lpc-extended reader (`tools/extended-viewer/index.html`) that
 * the benchmark page (`viewer-bench-page.ts`) and the GPU crowd check (`gpu-crowd-compare.ts`)
 * use, and `importReader`, which loads the reader out of the viewer page.
 */

// types only: a value imported from sources/ would be a chunk shared with the generator
import type {
  ExtendedDirection,
  ExtendedDocument,
  ExtendedFrame,
} from "../../sources/extended/format.ts";

type Dir = ExtendedDirection;

export type PixiSize = { width: number; height: number };
/** A frame of a texture source: `orig` is its size, `trim` the part drawn when it is trimmed. */
export type PixiTexture = { orig: PixiSize; trim?: PixiSize | null };
export type PixiTextureSource = {
  scaleMode: string;
  style: { update(): void };
};
export type PixiParticle = {
  texture: PixiTexture;
  x: number;
  y: number;
  alpha: number;
  scaleX: number;
  scaleY: number;
};
export type PixiDisplay = {
  x: number;
  y: number;
  destroy(options?: unknown): void;
};
export type PixiContainer = PixiDisplay & {
  addChild(...children: unknown[]): unknown;
  removeChild(...children: unknown[]): unknown;
};
export type PixiParticleContainer = PixiDisplay & {
  particleChildren: PixiParticle[];
  addParticle(...particles: PixiParticle[]): unknown;
};
export type PixiSprite = PixiDisplay & { texture: PixiTexture };
export type PixiRenderer = {
  render(container: unknown): void;
  gl?: WebGL2RenderingContext;
  texture: { initSource(source: PixiTextureSource): void };
};
export type PixiApplication = {
  init(options: Record<string, unknown>): Promise<void>;
  renderer: PixiRenderer;
  stage: PixiContainer;
  canvas: HTMLCanvasElement;
  ticker: { stop(): void };
  destroy(rendererOptions?: unknown, options?: unknown): void;
};
export type PixiModule = {
  Application: new () => PixiApplication;
  Container: new () => PixiContainer;
  Particle: new (options: Record<string, unknown>) => PixiParticle;
  ParticleContainer: new (
    options?: Record<string, unknown>,
  ) => PixiParticleContainer;
  Rectangle: new (x: number, y: number, w: number, h: number) => object;
  Sprite: new (texture?: PixiTexture) => PixiSprite;
  Texture: {
    new (options: Record<string, unknown>): PixiTexture;
    from(source: unknown): PixiTexture & { source: PixiTextureSource };
  };
};

export type ReaderSheet = {
  readonly doc: ExtendedDocument;
  readonly maxLayers: number;
  readonly source: PixiTextureSource;
  frames(action: string, dir: Dir): ExtendedFrame[];
  frameIndexAt(action: string, dir: Dir, ms: number): number;
  clip?: (action: string, dir: Dir) => unknown;
  layersFor?: (...actions: string[]) => number;
};
export type ReaderCharacter = {
  x: number;
  y: number;
  readonly particles: PixiParticle[];
  show(frame: ExtendedFrame): void;
  play?: (action: string, dir: Dir, ms?: number) => unknown;
  update?: (deltaMs: number) => boolean;
  time?: number;
};
export type PlayingCharacter = ReaderCharacter & {
  play(action: string, dir: Dir, ms?: number): unknown;
  update(deltaMs: number): boolean;
  time: number;
};
export type ReaderModule = {
  ExtendedSheet: new (doc: ExtendedDocument, image: ImageBitmap) => ReaderSheet;
  ExtendedCharacter: new (
    sheet: ReaderSheet,
    container: PixiParticleContainer,
    layers?: number,
  ) => ReaderCharacter;
  createLayerContainer(sheet?: ReaderSheet): PixiParticleContainer;
  /** The .lpc loader (readers from before it have none). */
  readLpc?: (
    source: Blob | ArrayBuffer | string,
  ) => Promise<{ doc: ExtendedDocument; png: Uint8Array }>;
};

export async function importReader(
  url: string,
): Promise<{ reader: ReaderModule; pixi: PixiModule; pixiUrl: string }> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const html = await response.text();
  const open = html.indexOf('<script type="module" id="app">');
  const end = html.indexOf("// ===== READER END =====");
  if (open < 0 || end < open)
    throw new Error(`${url}: no reader block (READER END marker)`);
  const code = html.slice(html.indexOf(">", open) + 1, end);
  const pixiUrl = /from\s+"([^"]*pixi[^"]*)"/.exec(code)?.[1];
  if (!pixiUrl) throw new Error(`${url}: the reader imports no Pixi`);
  const names = ["ExtendedSheet", "ExtendedCharacter", "createLayerContainer"];
  if (/function readLpc\b/.test(code)) names.push("readLpc");
  // A module script, not import(): Vite would wrap import() in its preload helper, a chunk
  // shared with the generator. The script hands its classes over through a global.
  const key = "__viewerBenchReader";
  const blobUrl = URL.createObjectURL(
    new Blob(
      [
        code,
        `\nimport * as __pixi from ${JSON.stringify(pixiUrl)};\n`,
        `globalThis.${key} = { reader: { ${names.join(", ")} }, pixi: __pixi };\n`,
      ],
      { type: "text/javascript" },
    ),
  );
  try {
    await new Promise<void>((resolve, reject) => {
      const script = Object.assign(document.createElement("script"), {
        type: "module",
        src: blobUrl,
      });
      script.onload = () => resolve();
      script.onerror = () =>
        reject(new Error(`${url}: the reader did not load`));
      document.head.appendChild(script);
    });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
  const scope = globalThis as unknown as Record<
    string,
    { reader: ReaderModule; pixi: PixiModule } | undefined
  >;
  const loaded = scope[key];
  delete scope[key];
  if (!loaded) throw new Error(`${url}: the reader failed (see the console)`);
  return { ...loaded, pixiUrl };
}
