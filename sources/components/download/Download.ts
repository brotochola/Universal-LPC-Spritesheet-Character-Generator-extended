import m from "mithril";
import { CLASSIC_CHOICES } from "../../extended/classic-sheet.ts";
import { makeRgba, type Rgba } from "../../extended/pixels.ts";
import { rotateNearest, type RotationMethod } from "../../extended/rotate.ts";
import { ROTATORS } from "../../extended/rotators.ts";
import type {
  ClipboardCommandResult,
  DownloadModel,
} from "../../models/download.ts";
import { CollapsibleSection } from "../CollapsibleSection.ts";

function reportClipboardResult(
  result: ClipboardCommandResult,
  successMessage: string,
  errorLogMessage: string,
  failureMessage: string,
): void {
  if (result.kind === "success") {
    alert(successMessage);
  } else if (result.kind === "failure") {
    console.error(errorLogMessage, result.error);
    alert(failureMessage);
  }
}

// ---- styles: a dark panel, scoped to .dl-panel (inline, so no CSS bundle or PurgeCSS change)

const PANEL_CSS = `
.dl-panel {
  --dl-bg: #1b1f26; --dl-surface: #242a33; --dl-raised: #2c3440; --dl-line: #3a4352;
  --dl-text: #e6e8ec; --dl-muted: #a7b0bf;
  --dl-baked: #7fb2ff; --dl-layered: #8fd19e; --dl-light: #ffd166; --dl-view: #c9a8ff;
  --dl-other: #9aa4b2;
  background: var(--dl-bg); color: var(--dl-text); border-radius: 8px; padding: 10px;
  display: grid; gap: 10px;
}
.dl-panel .dl-section {
  background: var(--dl-surface); border: 1px solid var(--dl-line);
  border-left: 4px solid var(--dl-accent); border-radius: 6px; padding: 8px 10px;
}
.dl-panel .dl-baked { --dl-accent: var(--dl-baked); }
.dl-panel .dl-layered { --dl-accent: var(--dl-layered); }
.dl-panel .dl-light { --dl-accent: var(--dl-light); }
.dl-panel .dl-view { --dl-accent: var(--dl-view); }
.dl-panel .dl-other { --dl-accent: var(--dl-other); }
.dl-panel .dl-title { margin: 0; font-size: 0.95rem; font-weight: 700; color: var(--dl-accent); }
.dl-panel .dl-help { margin: 2px 0 8px; font-size: 0.8rem; color: var(--dl-muted); line-height: 1.35; }
.dl-panel .dl-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0; }
.dl-panel .button, .dl-panel .select select {
  background: var(--dl-raised); color: var(--dl-text); border: 1px solid var(--dl-line);
  font-size: 0.78rem; height: auto; min-height: 2em; white-space: normal; text-align: left;
}
.dl-panel .button:hover, .dl-panel .button:focus-visible, .dl-panel .select select:focus-visible {
  border-color: var(--dl-accent); color: #fff; outline: none;
}
.dl-panel .button.dl-main { background: var(--dl-accent); color: #10141a; border-color: var(--dl-accent); font-weight: 600; }
.dl-panel .button.dl-main:hover { filter: brightness(1.08); color: #10141a; }
.dl-panel .button[disabled] { opacity: 0.5; }
.dl-panel, .dl-panel .dl-section { min-width: 0; overflow-wrap: anywhere; }
.dl-panel .select.is-small select { font-size: 0.78rem !important; height: 2.2em !important; padding-top: 0; padding-bottom: 0; }
.dl-panel .select { max-width: 100%; }
.dl-panel .select select { max-width: 100%; }
.dl-panel .select:not(.is-multiple):not(.is-loading)::after { border-color: var(--dl-accent); }
.dl-panel .dl-list { margin: 0; padding-left: 1.1em; font-size: 0.8rem; color: var(--dl-muted); }
.dl-panel .dl-list b { color: var(--dl-text); }
.dl-panel .dl-rot { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 6px; margin-top: 6px; }
.dl-panel .dl-rot-card {
  display: grid; grid-template-columns: 48px 1fr; gap: 6px; align-items: center; cursor: pointer;
  background: var(--dl-raised); border: 1px solid var(--dl-line); border-radius: 5px; padding: 5px;
  font-size: 0.76rem; color: var(--dl-muted); text-align: left;
}
.dl-panel .dl-rot-card b { display: block; color: var(--dl-text); }
.dl-panel .dl-rot-card.is-picked { border-color: var(--dl-accent); box-shadow: 0 0 0 1px var(--dl-accent) inset; }
.dl-panel .dl-rot-card canvas { width: 48px; height: 48px; image-rendering: pixelated; background: #11151b; border-radius: 3px; }
`;

// ---- rotation previews: one small outlined sample turned 30° with each method

const ROTATION_HELP: Record<RotationMethod, [string, string]> = {
  nearest: [
    "Nearest",
    "Nítido, pero los contornos girados se rompen en escalones.",
  ],
  bilinear: [
    "Bilinear",
    "Suave, pero borroso: suaviza los bordes y agrega colores nuevos.",
  ],
  rotsprite: [
    "RotSprite (default)",
    "Mantiene la paleta del pixel art y los contornos continuos. La mejor opción general.",
  ],
  cleanedge: [
    "cleanEdge",
    "Nítido, con contornos sólidos; un look apenas distinto.",
  ],
};

/** A 14×22 pixel-art capsule: dark outline, a lit side and a shaded side. */
function sampleSprite(): Rgba {
  const w = 14;
  const h = 22;
  const img = makeRgba(w, h);
  const inside = (x: number, y: number): boolean => {
    const cx = Math.min(Math.max(y, 6), h - 7);
    return Math.hypot(x + 0.5 - w / 2, y + 0.5 - cx) <= 6.2;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue;
      const edge =
        !inside(x - 1, y) ||
        !inside(x + 1, y) ||
        !inside(x, y - 1) ||
        !inside(x, y + 1);
      const c = edge
        ? [42, 29, 23]
        : x < 5
          ? [242, 196, 155]
          : x > 9
            ? [184, 122, 82]
            : [224, 164, 119];
      img.data.set([...c, 255], (y * w + x) * 4);
    }
  return img;
}

const previews = new Map<RotationMethod, Rgba>();

function preview(method: RotationMethod): Rgba {
  let img = previews.get(method);
  if (!img) {
    const src = sampleSprite();
    const fn = ROTATORS[method] ?? rotateNearest;
    img = fn(src, 30, [src.width / 2, src.height / 2]).image;
    previews.set(method, img);
  }
  return img;
}

/** Draws the preview of `method` centred in a 32×32 canvas (scaled up by CSS). */
function drawPreview(canvas: HTMLCanvasElement, method: RotationMethod): void {
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = preview(method);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(img.data), img.width, img.height),
      Math.floor((canvas.width - img.width) / 2),
      Math.floor((canvas.height - img.height) / 2),
    );
  } catch {
    // no canvas (tests): the sentence is enough
  }
}

// ---- building blocks

type ButtonOpts = {
  label: string;
  title: string;
  onclick: () => unknown;
  id?: string;
  main?: boolean;
  disabled?: boolean;
  loading?: boolean;
  describedBy: string;
};

function button(o: ButtonOpts): m.Vnode {
  return m(
    `button.button.is-small${o.main ? ".dl-main" : ""}${o.loading ? ".is-loading" : ""}`,
    {
      id: o.id,
      title: o.title,
      "aria-describedby": o.describedBy,
      disabled: o.disabled,
      onclick: o.onclick,
    },
    o.label,
  );
}

function section(
  kind: string,
  title: string,
  help: string,
  ...body: m.Children[]
): m.Vnode {
  return m(
    `section.dl-section.dl-${kind}`,
    { "aria-labelledby": `dl-${kind}-title` },
    m("h4.dl-title", { id: `dl-${kind}-title` }, title),
    m("p.dl-help", { id: `dl-${kind}-help` }, help),
    ...body,
  );
}

const DownloadContent: m.Component<{
  createModel: () => DownloadModel;
}> = {
  view(vnode) {
    const model = vnode.attrs.createModel();
    const ext = model.extendedAvailable;
    return m("div.dl-panel", { id: "download-buttons" }, [
      m("style", PANEL_CSS),

      section(
        "baked",
        "Spritesheet (baked)",
        "Una sola imagen con cada cuadro ya dibujado en una grilla: para motores que solo leen grillas. " +
          "«LPC only» es mucho más liviano que «LPC + all extended actions» (unos 10 MB con todo).",
        m("div.dl-row", [
          button({
            label: "Spritesheet (PNG)",
            title:
              "The standard LPC spritesheet as a PNG (832 px wide, 64 px cells), as the preview shows it",
            onclick: model.saveSpritesheet,
            describedBy: "dl-baked-help",
          }),
          ext
            ? button({
                id: "download-classic-zip",
                label: "ZIP: Spritesheet + JSON + maps",
                title:
                  "spritesheet.png (one row per action and direction; 128 px cells where frames leave the 64 px cell), spritesheet.json (frames + animations: durations, loops, events, points, ground, camera), spritesheet_n.png and spritesheet_h.png (the .lpc's normal and relief maps), credits. About 10 MB with every action, 30 s to make",
                onclick: model.exportClassicZip,
                main: true,
                describedBy: "dl-baked-help",
              })
            : null,
          ext
            ? m(
                "div.select.is-small",
                {
                  title:
                    "What the baked ZIP draws: every LPC animation plus every extended action (default), or LPC's animations only (much smaller)",
                },
                m(
                  "select",
                  {
                    id: "classic-sheet-choice",
                    "aria-label": "Baked into the spritesheet",
                    "aria-describedby": "dl-baked-help",
                    value: model.classicChoice,
                    onchange: (event: Event) =>
                      model.setClassicChoice(
                        (event.target as HTMLSelectElement).value,
                      ),
                  },
                  CLASSIC_CHOICES.map(({ value, label }) =>
                    m("option", { value }, label),
                  ),
                ),
              )
            : null,
        ]),
      ),

      ext
        ? section(
            "layered",
            "Layered (small atlas)",
            "Cada dibujo una sola vez en un atlas chico (~0,1 MB) y un JSON que arma cada cuadro por capas: " +
              "mucho más liviano, para motores que componen piezas (Pixi, WeedJS GPU). " +
              "El .lpc es un ZIP con todo eso, los mapas de luz y la configuración para reabrirlo acá.",
            m("div.dl-row", [
              button({
                id: "download-lpc",
                label: "Character file (.lpc)",
                title:
                  "character.lpc, a ZIP: character-extended.png + .json, the normal and relief maps, character.json (to open it again here, editable) and the credits. About 1.6 MB",
                onclick: model.downloadLpc,
                main: true,
                describedBy: "dl-layered-help",
              }),
              button({
                label: "ZIP: PNG + extended JSON",
                title:
                  "character-extended.png (the atlas), character-extended.json (pieces + frame-by-frame layers), character-extended-normal.png and -height.png, credits",
                onclick: model.exportExtendedZip,
                describedBy: "dl-layered-help",
              }),
              button({
                label: "Extended JSON",
                title:
                  "character-extended.json alone: pieces, every standard frame and every action, frame by frame (no images)",
                onclick: model.downloadExtendedJson,
                describedBy: "dl-layered-help",
              }),
            ]),
            m(
              "div",
              {
                role: "group",
                "aria-labelledby": "dl-rot-label",
                "aria-describedby": "dl-rot-help",
              },
              [
                m(
                  "p.dl-help",
                  { id: "dl-rot-help", style: "margin: 8px 0 4px" },
                  [
                    m("b", { id: "dl-rot-label" }, "Rotation: "),
                    "cómo se dibujan las piezas giradas en ángulos que no son de 90° (caídas, muertes, algunas vistas de armas). Solo afecta a esas piezas, en las dos familias.",
                  ],
                ),
                m(
                  "div.select.is-small",
                  {
                    title:
                      "How turned pieces are drawn. RotSprite (default) and cleanEdge keep the pixel art crisp; bilinear smooths it; nearest leaves the turning to the canvas or the game",
                  },
                  m(
                    "select",
                    {
                      id: "extended-rotation",
                      "aria-label": "Rotation method",
                      "aria-describedby": "dl-rot-help",
                      value: model.rotation,
                      onchange: (event: Event) =>
                        model.setRotation(
                          (event.target as HTMLSelectElement).value,
                        ),
                    },
                    model.rotationOptions.map(({ value, label }) =>
                      m("option", { value }, `Rotation: ${label}`),
                    ),
                  ),
                ),
                m(
                  "div.dl-rot",
                  model.rotationOptions.map(({ value }) => {
                    const [name, text] = ROTATION_HELP[value];
                    return m(
                      `button.dl-rot-card${model.rotation === value ? ".is-picked" : ""}`,
                      {
                        type: "button",
                        title: `${name}: ${text}`,
                        "aria-pressed": String(model.rotation === value),
                        onclick: () => model.setRotation(value),
                      },
                      [
                        m("canvas", {
                          width: 32,
                          height: 32,
                          "aria-hidden": "true",
                          oncreate: ({ dom }) =>
                            drawPreview(dom as HTMLCanvasElement, value),
                        }),
                        m("span", [m("b", name), text]),
                      ],
                    );
                  }),
                ),
              ],
            ),
          )
        : null,

      section(
        "light",
        "Lighting maps",
        "Normal (hacia dónde mira cada píxel) y relieve (cuánto sobresale), para iluminar en 2D/2.5D. " +
          "El ZIP horneado y los archivos en capas ya los traen; este botón los hace para la spritesheet estándar.",
        m("div.dl-row", [
          button({
            id: "download-normal-maps",
            label: "Normal + height maps",
            title:
              "character-spritesheet_n.png (card-space normal) and character-spritesheet_h.png (relief × 16) of the standard spritesheet, frame by frame, with the .lpc maps' generator",
            disabled: model.normalMapsRunning,
            loading: model.normalMapsRunning,
            onclick: async () => {
              await model.downloadNormalMaps();
              m.redraw();
            },
            describedBy: "dl-light-help",
          }),
        ]),
      ),

      ext
        ? section(
            "view",
            "Viewers",
            "Abren el personaje actual en una pestaña nueva, sin descargar nada.",
            m("div.dl-row", [
              button({
                label: "View in Pixi",
                title:
                  "The Pixi v8 reader (new tab): every action in the 4 directions, its frame JSON and the pieces it uses",
                onclick: model.openExtendedViewer,
                describedBy: "dl-view-help",
              }),
              button({
                id: "open-light-viewer",
                label: "Luz 2.5D",
                title:
                  "The lit 2.5D viewer (new tab): normal and relief maps, a flashlight that follows the mouse, cast shadows",
                onclick: model.openLightViewer,
                describedBy: "dl-view-help",
              }),
              button({
                id: "open-viewer-bench",
                label: "Benchmark",
                title:
                  "The reader benchmark (new tab): crowds of 1 to 2000, baked vs layered vs GPU, ms per stage on your GPU",
                onclick: model.openViewerBench,
                describedBy: "dl-view-help",
              }),
            ]),
            m("ul.dl-list", [
              m("li", [
                m("b", "View in Pixi"),
                ": cada acción, cuadro por cuadro, como la lee un juego.",
              ]),
              m("li", [
                m("b", "Luz 2.5D"),
                ": el personaje iluminado con una linterna y sombras.",
              ]),
              m("li", [
                m("b", "Benchmark"),
                ": cuántos personajes aguanta tu placa de video.",
              ]),
            ]),
          )
        : null,

      section(
        "other",
        "Credits and other",
        "Créditos de los artistas (obligatorios al publicar), ZIPs partidos por animación o ítem, y copiar o abrir la configuración del personaje.",
        m("div.dl-row", [
          button({
            label: "Credits (TXT)",
            title:
              "credits.txt: every artist and licence of the selected items",
            onclick: model.downloadCreditsTxt,
            describedBy: "dl-other-help",
          }),
          button({
            label: "Credits (CSV)",
            title: "credits.csv: the same credits as a table",
            onclick: model.downloadCreditsCsv,
            describedBy: "dl-other-help",
          }),
          button({
            label: "ZIP: Split by animation",
            title: model.zipTitle || "One PNG per animation, plus credits",
            disabled: model.zipDisabled,
            onclick: model.exportZipByAnimation,
            describedBy: "dl-other-help",
          }),
          model.zipByAnimationRunning ? m("span.loading") : null,
          button({
            label: "ZIP: Split by item",
            title:
              model.zipTitle ||
              "One spritesheet per item (layer), plus credits",
            disabled: model.zipDisabled,
            onclick: model.exportZipByItem,
            describedBy: "dl-other-help",
          }),
          model.zipByItemRunning ? m("span.loading") : null,
          button({
            label: "ZIP: Split by animation and item",
            title:
              model.zipTitle || "One PNG per animation and item, plus credits",
            disabled: model.zipDisabled,
            onclick: model.exportZipByAnimationAndItem,
            describedBy: "dl-other-help",
          }),
          model.zipByAnimationAndItemRunning ? m("span.loading") : null,
          button({
            label: "ZIP: Split by animation and frame",
            title:
              model.zipTitle ||
              "One PNG per frame of every animation, plus credits",
            disabled: model.zipDisabled,
            onclick: model.exportZipByAnimationAndFrame,
            describedBy: "dl-other-help",
          }),
          model.zipIndividualFramesRunning ? m("span.loading") : null,
          button({
            label: "Export to Clipboard (JSON)",
            title:
              "Copies the character's configuration (body type, selections, URL) as JSON",
            onclick: async () =>
              reportClipboardResult(
                await model.exportJsonToClipboard(),
                "Exported to clipboard!",
                "Failed to copy to clipboard:",
                "Failed to copy to clipboard. Please check browser permissions.",
              ),
            describedBy: "dl-other-help",
          }),
          button({
            label: "Import from Clipboard (JSON)",
            title: "Loads a character configuration JSON from the clipboard",
            onclick: async () =>
              reportClipboardResult(
                await model.importJsonFromClipboard(),
                "Imported successfully!",
                "Failed to import from clipboard:",
                "Failed to import. Please check clipboard content and browser permissions.",
              ),
            describedBy: "dl-other-help",
          }),
          m(
            "label.button.is-small",
            {
              title:
                "Opens a .lpc character file (new ZIP or old format) to edit it here",
              "aria-describedby": "dl-other-help",
            },
            [
              "Open .lpc",
              m("input[type=file]", {
                id: "open-lpc",
                accept: ".lpc",
                style: "display: none",
                onchange: async (event: Event) => {
                  const input = event.target as HTMLInputElement;
                  const file = input.files?.[0];
                  input.value = "";
                  if (!file) return;
                  const result = await model.openLpc(file);
                  m.redraw(); // the character changed after the click returned
                  reportClipboardResult(
                    result,
                    "Character loaded!",
                    "Failed to open the .lpc file:",
                    "Failed to open the .lpc file. Is it a character file from this generator?",
                  );
                },
              }),
            ],
          ),
        ]),
      ),
    ]);
  },
};

export const Download: m.Component<{
  createModel: () => DownloadModel;
}> = {
  view(vnode) {
    return m(
      CollapsibleSection,
      { title: "Download", defaultOpen: true },
      m(DownloadContent, { createModel: vnode.attrs.createModel }),
    );
  },
};
