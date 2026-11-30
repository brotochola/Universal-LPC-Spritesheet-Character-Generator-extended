import {
  downloadAsPNG,
  downloadFile,
  downloadNormalMaps,
} from "../canvas/download.ts";
import { drawCalls } from "../canvas/renderer.ts";
import type { CatalogReader } from "../state/catalog.ts";
import {
  exportStateAsJSON,
  importStateFromJSON,
  serializeLayersForJson,
} from "../state/json.ts";
import type { State } from "../state/state.ts";
import {
  exportIndividualFrames,
  exportSplitAnimations,
  exportSplitItemAnimations,
  exportSplitItemSheets,
} from "../state/zip.ts";
import { creditsToCsv, creditsToTxt } from "../utils/credits.ts";
import {
  creditsWithExtended,
  downloadExtendedJson,
  downloadLpc,
  exportExtendedZip,
  isExtendedExportAvailable,
  exportClassicZip,
  getClassicChoice,
  openExtendedViewer,
  openLightViewer,
  setClassicChoice,
  openViewerBench,
} from "../extended/export.ts";
import { debugLog } from "../utils/debug.ts";
import { decodeLpc } from "../extended/lpc-file.ts";
import type { RotationMethod } from "../extended/rotate.ts";
import {
  availableRotationMethods,
  ROTATION_LABELS,
  usableRotation,
} from "../extended/rotators.ts";

export type ClipboardCommandResult =
  | { readonly kind: "success" }
  | { readonly kind: "failure"; readonly error: unknown }
  | { readonly kind: "unavailable" };

export type DownloadModel = {
  readonly zipDisabled: boolean;
  readonly zipTitle?: string;
  readonly zipByAnimationRunning: boolean;
  readonly zipByItemRunning: boolean;
  readonly zipByAnimationAndItemRunning: boolean;
  readonly zipIndividualFramesRunning: boolean;
  /** True when the current render has the extended actions region. */
  readonly extendedAvailable: boolean;
  /** How the extended actions draw layers turned by an angle (see `rotate.ts`). */
  readonly rotation: RotationMethod;
  readonly rotationOptions: readonly { value: RotationMethod; label: string }[];
  /** Pick a rotation method; the character is drawn again with it. */
  setRotation(method: string): void;
  saveSpritesheet(): void;
  /** True while the normal and height maps are being made. */
  readonly normalMapsRunning: boolean;
  /** The spritesheet's normal map and height map (`_n.png`, `_h.png`). */
  downloadNormalMaps(): Promise<void>;
  downloadExtendedJson(): void;
  exportExtendedZip(): Promise<void>;
  /** Opens the Pixi v8 reader in a new tab with the current character. */
  openExtendedViewer(): Promise<void>;
  /** Opens the reader benchmark (baked vs layered crowds) in a new tab with the current character. */
  openViewerBench(): Promise<void>;
  /** What the classic ZIP bakes: "lpc" or "all" (LPC + every extended action). */
  readonly classicChoice: string;
  setClassicChoice(value: string): void;
  /** "ZIP: Spritesheet + JSON + maps" (spritesheet, JSON, normal and relief maps). */
  exportClassicZip(): Promise<void>;
  /** Opens the lit 2.5D viewer (normal and relief maps, a light, shadows) in a new tab. */
  openLightViewer(): Promise<void>;
  downloadCreditsTxt(): void;
  downloadCreditsCsv(): void;
  exportZipByAnimation(): Promise<void>;
  exportZipByItem(): Promise<void>;
  exportZipByAnimationAndItem(): Promise<void>;
  exportZipByAnimationAndFrame(): Promise<void>;
  exportJsonToClipboard(): Promise<ClipboardCommandResult>;
  importJsonFromClipboard(): Promise<ClipboardCommandResult>;
  /** One .lpc file: the extended export and the configuration to edit it again. */
  downloadLpc(): Promise<void>;
  /** Opens a .lpc file in the editor: its character, editable. */
  openLpc(file: Blob): Promise<ClipboardCommandResult>;
};

const zipExportTitle = "Wait for layer data to finish loading";

export const downloadModelFactory = {
  create(catalog: CatalogReader, state: State): DownloadModel {
    const zipDisabled = !catalog.isLayersReady();
    return {
      zipDisabled,
      zipTitle: zipDisabled ? zipExportTitle : undefined,
      zipByAnimationRunning: state.zipByAnimation.isRunning,
      zipByItemRunning: state.zipByItem.isRunning,
      zipByAnimationAndItemRunning: state.zipByAnimationAndItem.isRunning,
      zipIndividualFramesRunning: state.zipIndividualFrames.isRunning,
      extendedAvailable: isExtendedExportAvailable(state.bodyType),
      rotation: state.extendedRotation,
      rotationOptions: availableRotationMethods().map((value) => ({
        value,
        label: ROTATION_LABELS[value],
      })),
      setRotation(method) {
        state.extendedRotation = usableRotation(method);
      },
      saveSpritesheet() {
        if (!window.canvasRenderer) return;
        downloadAsPNG("character-spritesheet.png");
      },
      normalMapsRunning: state.normalMaps.isRunning,
      async downloadNormalMaps() {
        if (!window.canvasRenderer || state.normalMaps.isRunning) return;
        state.normalMaps.isRunning = true;
        try {
          await downloadNormalMaps("character-spritesheet");
        } finally {
          state.normalMaps.isRunning = false;
        }
      },
      downloadExtendedJson() {
        if (!window.canvasRenderer) return;
        downloadExtendedJson();
      },
      exportExtendedZip: () => exportExtendedZip(catalog, state),
      openExtendedViewer: () =>
        openExtendedViewer(`${state.bodyType} character`),
      openViewerBench: () => openViewerBench(`${state.bodyType} character`),
      openLightViewer: () => openLightViewer(`${state.bodyType} character`),
      classicChoice: getClassicChoice(),
      setClassicChoice,
      exportClassicZip: () => exportClassicZip(catalog, state),
      downloadCreditsTxt() {
        const credits = creditsWithExtended(catalog, state);
        downloadFile(creditsToTxt(credits), "credits.txt", "text/plain");
      },
      downloadCreditsCsv() {
        const credits = creditsWithExtended(catalog, state);
        downloadFile(creditsToCsv(credits), "credits.csv", "text/csv");
      },
      exportZipByAnimation: () => exportSplitAnimations(catalog, state),
      exportZipByItem: () => exportSplitItemSheets(catalog, state),
      exportZipByAnimationAndItem: () =>
        exportSplitItemAnimations(catalog, state),
      exportZipByAnimationAndFrame: () =>
        exportIndividualFrames(catalog, state),
      async exportJsonToClipboard() {
        if (!window.canvasRenderer) return { kind: "unavailable" };
        try {
          const json = exportStateAsJSON(
            catalog,
            state,
            serializeLayersForJson(drawCalls),
          );
          debugLog(json);
          await navigator.clipboard.writeText(json);
          return { kind: "success" };
        } catch (error) {
          return { kind: "failure", error };
        }
      },
      async importJsonFromClipboard() {
        if (!window.canvasRenderer) return { kind: "unavailable" };
        try {
          const json = await navigator.clipboard.readText();
          debugLog(json);
          Object.assign(state, importStateFromJSON(catalog, state, json));
          return { kind: "success" };
        } catch (error) {
          return { kind: "failure", error };
        }
      },
      downloadLpc: () => downloadLpc(catalog, state),
      async openLpc(file) {
        try {
          const { character } = await decodeLpc(await file.arrayBuffer());
          if (!character) throw new Error("This .lpc file has no character");
          Object.assign(
            state,
            importStateFromJSON(catalog, state, JSON.stringify(character)),
          );
          return { kind: "success" };
        } catch (error) {
          return { kind: "failure", error };
        }
      },
    };
  },
};
