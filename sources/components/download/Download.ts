import m from "mithril";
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

const DownloadContent: m.Component<{
  createModel: () => DownloadModel;
}> = {
  view(vnode) {
    const model = vnode.attrs.createModel();
    return m(
      "div.buttons.is-flex.is-flex-wrap-wrap",
      { id: "download-buttons" },
      [
        m(
          "button.button.is-small.is-primary",
          { onclick: model.saveSpritesheet },
          "Spritesheet (PNG)",
        ),
        m(
          `button.button.is-small.is-primary.is-light${model.normalMapsRunning ? ".is-loading" : ""}`,
          {
            id: "download-normal-maps",
            title:
              "Normal map (_n.png) and height map (_h.png) of the spritesheet, for 2D lighting (from the colours and the silhouette, as brotochola's normal map generator)",
            disabled: model.normalMapsRunning,
            onclick: async () => {
              await model.downloadNormalMaps();
              m.redraw();
            },
          },
          "Normal + height maps",
        ),
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                title:
                  "JSON with the standard frames plus the extended actions (pieces + frame-by-frame layers)",
                onclick: model.downloadExtendedJson,
              },
              "Extended JSON",
            )
          : null,
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                title:
                  "ZIP with the spritesheet PNG, the extended JSON and the credits",
                onclick: model.exportExtendedZip,
              },
              "ZIP: PNG + extended JSON",
            )
          : null,
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                id: "download-lpc",
                title:
                  "One .lpc file with the extended PNG and JSON (for games) and the configuration to open the character again here, editable",
                onclick: model.downloadLpc,
              },
              "Character file (.lpc)",
            )
          : null,
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                title:
                  "Open the extended JSON in a Pixi v8 reader (new tab): every action, its frame JSON and the pieces it uses",
                onclick: model.openExtendedViewer,
              },
              "View in Pixi",
            )
          : null,
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                id: "open-viewer-bench",
                title:
                  "Benchmark this character in the Pixi reader (new tab): crowds of 1 to 2000, baked vs layered, ms per stage on your GPU",
                onclick: model.openViewerBench,
              },
              "Benchmark",
            )
          : null,
        model.extendedAvailable
          ? m(
              "button.button.is-small.is-primary.is-light",
              {
                id: "open-light-viewer",
                title:
                  "Light this character in 2.5D (new tab): normal and relief maps, a light that follows the mouse, cast shadows",
                onclick: model.openLightViewer,
              },
              "Luz 2.5D",
            )
          : null,
        model.extendedAvailable
          ? m(
              "div.select.is-small",
              {
                title:
                  "How the extended actions draw body parts and guns turned by an angle (falls, aimed guns). RotSprite and cleanEdge keep the pixel art crisp; bilinear smooths it; nearest leaves the turning to the canvas or the game.",
              },
              m(
                "select",
                {
                  id: "extended-rotation",
                  "aria-label": "Rotation method",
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
            )
          : null,
        m(
          "button.button.is-small",
          { onclick: model.downloadCreditsTxt },
          "Credits (TXT)",
        ),
        m(
          "button.button.is-small",
          { onclick: model.downloadCreditsCsv },
          "Credits (CSV)",
        ),
        m(
          "button.button.is-small.is-info",
          {
            disabled: model.zipDisabled,
            title: model.zipTitle,
            onclick: model.exportZipByAnimation,
          },
          "ZIP: Split by animation",
        ),
        model.zipByAnimationRunning ? m("span.loading") : null,
        m(
          "button.button.is-small.is-info",
          {
            disabled: model.zipDisabled,
            title: model.zipTitle,
            onclick: model.exportZipByItem,
          },
          "ZIP: Split by item",
        ),
        model.zipByItemRunning ? m("span.loading") : null,
        m(
          "button.button.is-small.is-info",
          {
            disabled: model.zipDisabled,
            title: model.zipTitle,
            onclick: model.exportZipByAnimationAndItem,
          },
          "ZIP: Split by animation and item",
        ),
        model.zipByAnimationAndItemRunning ? m("span.loading") : null,
        m(
          "button.button.is-small.is-info",
          {
            disabled: model.zipDisabled,
            title: model.zipTitle,
            onclick: model.exportZipByAnimationAndFrame,
          },
          "ZIP: Split by animation and frame",
        ),
        model.zipIndividualFramesRunning ? m("span.loading") : null,
        m(
          "button.button.is-small.is-link",
          {
            onclick: async () =>
              reportClipboardResult(
                await model.exportJsonToClipboard(),
                "Exported to clipboard!",
                "Failed to copy to clipboard:",
                "Failed to copy to clipboard. Please check browser permissions.",
              ),
          },
          "Export to Clipboard (JSON)",
        ),
        m(
          "button.button.is-small.is-link",
          {
            onclick: async () =>
              reportClipboardResult(
                await model.importJsonFromClipboard(),
                "Imported successfully!",
                "Failed to import from clipboard:",
                "Failed to import. Please check clipboard content and browser permissions.",
              ),
          },
          "Import from Clipboard (JSON)",
        ),
        m(
          "label.button.is-small.is-link",
          { title: "Open a .lpc character file to edit it" },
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
      ],
    );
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
